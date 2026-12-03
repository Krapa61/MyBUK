export type RentalBillingFrequency = 'monthly' | 'quarterly' | 'annually';
export type RentalGstTreatment = 'GST_10' | 'EXEMPT' | 'NONE';

export type RentalUnit = {
  id: number | string;
  propertyId: number | string;
  propertyName: string;
  label: string;
  marketRentCents?: number;
};

export type RentalLease = {
  id: number | string;
  unitId: number | string;
  propertyId: number | string;
  propertyName: string;
  unitLabel: string;
  tenantName: string;
  tenantEmail?: string;
  startDate: string;
  endDate?: string;
  rentCents: number;
  frequency: RentalBillingFrequency;
  invoiceDay: number;
  dueDays: number;
  gstTreatment: RentalGstTreatment;
  securityDepositCents?: number;
  paymentInstructions?: string;
  status: 'active' | 'paused' | 'terminated';
};

export type RentalInvoice = {
  id: number | string;
  invoiceNumber: string;
  rentalLeaseId?: number | string | null;
  rentalPeriodKey?: string;
  contactName: string;
  issueDate: string;
  dueDate: string;
  status: string;
  totalCents: number;
  paidCents: number;
  remindersSent?: string[];
};

export type RentalPayment = {
  invoiceId: number | string;
  amountCents: number;
  paidDate: string;
};

const FREQUENCY_MONTHS: Record<RentalBillingFrequency, number> = {
  monthly: 1,
  quarterly: 3,
  annually: 12,
};

const GST_RATE_BPS = 1000;
const NON_COLLECTABLE_STATUSES = new Set(['draft', 'void', 'cancelled', 'paid']);

function parseDate(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00Z`);
}

function formatDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addMonths(date: Date, months: number): Date {
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return result;
}

export function addDays(value: string, days: number): string {
  const date = parseDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return formatDate(date);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to).getTime() - parseDate(from).getTime()) / 86400000);
}

export function outstandingCents(invoice: Pick<RentalInvoice, 'totalCents' | 'paidCents'>): number {
  return Math.max(0, (Number(invoice.totalCents) || 0) - (Number(invoice.paidCents) || 0));
}

export function monthlyEquivalentRentCents(lease: Pick<RentalLease, 'rentCents' | 'frequency'>): number {
  return Math.round((Number(lease.rentCents) || 0) / FREQUENCY_MONTHS[lease.frequency]);
}

export function rentalInvoiceTotalCents(lease: Pick<RentalLease, 'rentCents' | 'gstTreatment'>): {
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
} {
  const subtotalCents = Number(lease.rentCents) || 0;
  const taxCents = lease.gstTreatment === 'GST_10' ? Math.round((subtotalCents * GST_RATE_BPS) / 10000) : 0;
  return { subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
}

export type DraftRentalInvoice = {
  rentalLeaseId: number | string;
  rentalPeriodKey: string;
  contactName: string;
  tenantEmail: string;
  description: string;
  issueDate: string;
  dueDate: string;
  subtotalCents: number;
  taxCents: number;
  totalCents: number;
  paymentInstructions: string;
};

/**
 * Returns invoices that are due to be generated as of `today`. Each billing period has a
 * deterministic key (leaseId:periodStart), so a period that already has an invoice is never
 * generated twice, even if this runs repeatedly.
 */
export function generateDueRentalInvoices(params: {
  leases: RentalLease[];
  existingInvoices: Pick<RentalInvoice, 'rentalLeaseId' | 'rentalPeriodKey' | 'status'>[];
  today: string;
  maxCatchUpPeriods?: number;
}): DraftRentalInvoice[] {
  const existingKeys = new Set(
    params.existingInvoices
      .filter((invoice) => invoice.status !== 'void' && invoice.status !== 'cancelled' && invoice.rentalPeriodKey)
      .map((invoice) => String(invoice.rentalPeriodKey))
  );
  const maxCatchUp = params.maxCatchUpPeriods ?? 3;
  const drafts: DraftRentalInvoice[] = [];

  for (const lease of params.leases) {
    if (lease.status !== 'active' || !(lease.rentCents > 0) || !lease.startDate) continue;
    const stepMonths = FREQUENCY_MONTHS[lease.frequency] || 1;
    const start = parseDate(lease.startDate);
    const invoiceDay = Math.min(28, Math.max(1, Math.trunc(lease.invoiceDay) || 1));
    const dueDays = Math.max(0, Math.trunc(lease.dueDays) || 0);
    const candidates: DraftRentalInvoice[] = [];

    for (let index = 0; index < 1200; index++) {
      const periodStart = formatDate(addMonths(start, index * stepMonths));
      if (lease.endDate && periodStart > lease.endDate.slice(0, 10)) break;
      const issue = parseDate(periodStart);
      issue.setUTCDate(invoiceDay);
      let issueDate = formatDate(issue);
      if (issueDate > periodStart) issueDate = periodStart;
      if (issueDate > params.today) break;

      const rentalPeriodKey = `${lease.id}:${periodStart}`;
      if (existingKeys.has(rentalPeriodKey)) continue;
      const totals = rentalInvoiceTotalCents(lease);
      candidates.push({
        rentalLeaseId: lease.id,
        rentalPeriodKey,
        contactName: lease.tenantName,
        tenantEmail: lease.tenantEmail || '',
        description: `Rent for ${lease.propertyName} - ${lease.unitLabel} from ${periodStart}`,
        issueDate,
        dueDate: addDays(issueDate, dueDays),
        ...totals,
        paymentInstructions: lease.paymentInstructions || '',
      });
    }
    drafts.push(...candidates.slice(-maxCatchUp));
  }
  return drafts;
}

export type ReminderStage = {
  id: string;
  offsetDays: number;
  label: string;
};

// offsetDays is relative to the due date; negative values are before it.
export const DEFAULT_REMINDER_SCHEDULE: readonly ReminderStage[] = [
  { id: 'courtesy', offsetDays: -3, label: 'Courtesy reminder' },
  { id: 'due', offsetDays: 0, label: 'Payment due' },
  { id: 'overdue_3', offsetDays: 3, label: 'First reminder' },
  { id: 'overdue_7', offsetDays: 7, label: 'Second reminder' },
  { id: 'overdue_14', offsetDays: 14, label: 'Overdue payment notice' },
  { id: 'escalation', offsetDays: 30, label: 'Escalation per lease and management policy' },
];

export type PendingReminder = {
  invoiceId: number | string;
  invoiceNumber: string;
  tenantName: string;
  propertyOrUnit: string;
  amountOutstandingCents: number;
  dueDate: string;
  paymentInstructions: string;
  stage: ReminderStage;
};

/**
 * Picks the single most advanced reminder stage that is due and not yet sent per invoice.
 * Paid, draft, void and disputed invoices are never reminded; disputed ones need manual review.
 */
export function getPendingReminders(params: {
  invoices: RentalInvoice[];
  leases: RentalLease[];
  today: string;
  schedule?: readonly ReminderStage[];
}): PendingReminder[] {
  const schedule = [...(params.schedule || DEFAULT_REMINDER_SCHEDULE)].sort((a, b) => a.offsetDays - b.offsetDays);
  const leasesById = new Map(params.leases.map((lease) => [String(lease.id), lease] as const));
  const reminders: PendingReminder[] = [];

  for (const invoice of params.invoices) {
    if (NON_COLLECTABLE_STATUSES.has(invoice.status) || invoice.status === 'disputed') continue;
    const amount = outstandingCents(invoice);
    if (amount <= 0) continue;
    const daysFromDue = daysBetween(invoice.dueDate, params.today);
    const sent = new Set(invoice.remindersSent || []);
    const dueStages = schedule.filter((stage) => stage.offsetDays <= daysFromDue);
    const stage = dueStages[dueStages.length - 1];
    if (!stage || sent.has(stage.id)) continue;

    const lease = invoice.rentalLeaseId != null ? leasesById.get(String(invoice.rentalLeaseId)) : undefined;
    reminders.push({
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      tenantName: lease?.tenantName || invoice.contactName,
      propertyOrUnit: lease ? `${lease.propertyName} - ${lease.unitLabel}` : '',
      amountOutstandingCents: amount,
      dueDate: invoice.dueDate,
      paymentInstructions: lease?.paymentInstructions || '',
      stage,
    });
  }
  return reminders;
}

export type PaymentMatch = {
  status: 'matched' | 'partial' | 'overpayment' | 'uncertain' | 'unmatched';
  invoiceId: number | string | null;
  candidateInvoiceIds: Array<number | string>;
  differenceCents: number;
  requiresApproval: boolean;
};

function normalizeText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/**
 * Matches an incoming bank amount to an outstanding rental invoice. Only an exact amount match
 * to a single, clearly identified invoice is auto-matchable; everything else needs approval.
 */
export function matchRentalPayment(params: {
  amountCents: number;
  reference: string;
  invoices: RentalInvoice[];
  leases: RentalLease[];
}): PaymentMatch {
  const reference = normalizeText(params.reference || '');
  const leasesById = new Map(params.leases.map((lease) => [String(lease.id), lease] as const));
  const open = params.invoices.filter(
    (invoice) => !NON_COLLECTABLE_STATUSES.has(invoice.status) && outstandingCents(invoice) > 0
  );

  const byInvoiceNumber = open.filter(
    (invoice) => invoice.invoiceNumber && reference.includes(normalizeText(invoice.invoiceNumber))
  );
  const byTenant = open.filter((invoice) => {
    const lease = invoice.rentalLeaseId != null ? leasesById.get(String(invoice.rentalLeaseId)) : undefined;
    const name = normalizeText(lease?.tenantName || invoice.contactName || '');
    return name.length > 2 && reference.includes(name);
  });
  const candidates = byInvoiceNumber.length ? byInvoiceNumber : byTenant;

  if (!candidates.length) {
    return { status: 'unmatched', invoiceId: null, candidateInvoiceIds: [], differenceCents: 0, requiresApproval: true };
  }

  const candidateInvoiceIds = candidates.map((invoice) => invoice.id);
  const exact = candidates.filter((invoice) => outstandingCents(invoice) === params.amountCents);
  if (exact.length === 1) {
    return { status: 'matched', invoiceId: exact[0].id, candidateInvoiceIds, differenceCents: 0, requiresApproval: false };
  }
  if (candidates.length > 1) {
    return { status: 'uncertain', invoiceId: null, candidateInvoiceIds, differenceCents: 0, requiresApproval: true };
  }

  const invoice = candidates[0];
  const differenceCents = params.amountCents - outstandingCents(invoice);
  return {
    status: differenceCents < 0 ? 'partial' : 'overpayment',
    invoiceId: invoice.id,
    candidateInvoiceIds,
    differenceCents,
    requiresApproval: true,
  };
}

export type RentalDashboard = {
  asOf: string;
  expectedMonthlyRentCents: number;
  invoicedThisMonthCents: number;
  collectedThisMonthCents: number;
  collectedThisYearCents: number;
  totalInvoicedCents: number;
  totalCollectedCents: number;
  outstandingCents: number;
  partiallyPaidCents: number;
  overdueCents: number;
  collectionRatePercent: number | null;
  occupancyRatePercent: number | null;
  vacancyRatePercent: number | null;
  totalUnits: number;
  occupiedUnits: number;
  collectedThisMonthVsExpectedCents: number;
  expectedNextMonthCents: number;
  tenantsWithArrears: Array<{ tenantName: string; outstandingCents: number; oldestDaysOverdue: number }>;
  revenueByProperty: Array<{ propertyName: string; invoicedCents: number; collectedCents: number; outstandingCents: number }>;
  leasesExpiringWithin90Days: Array<{ tenantName: string; propertyName: string; unitLabel: string; endDate: string; daysRemaining: number }>;
};

function percent(numerator: number, denominator: number): number | null {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null;
}

export function computeRentalDashboard(params: {
  units: RentalUnit[];
  leases: RentalLease[];
  invoices: RentalInvoice[];
  payments: RentalPayment[];
  today: string;
}): RentalDashboard {
  const monthPrefix = params.today.slice(0, 7);
  const yearPrefix = params.today.slice(0, 4);
  const activeLeases = params.leases.filter(
    (lease) =>
      lease.status === 'active' &&
      lease.startDate.slice(0, 10) <= params.today &&
      (!lease.endDate || lease.endDate.slice(0, 10) >= params.today)
  );
  const leasesById = new Map(params.leases.map((lease) => [String(lease.id), lease] as const));
  const rentalInvoices = params.invoices.filter(
    (invoice) => invoice.rentalLeaseId != null && invoice.status !== 'void' && invoice.status !== 'cancelled' && invoice.status !== 'draft'
  );
  const invoiceIds = new Set(rentalInvoices.map((invoice) => String(invoice.id)));
  const rentalPayments = params.payments.filter((payment) => invoiceIds.has(String(payment.invoiceId)));

  const sum = <T,>(items: T[], pick: (item: T) => number) => items.reduce((total, item) => total + pick(item), 0);
  const overdueInvoices = rentalInvoices.filter((invoice) => outstandingCents(invoice) > 0 && invoice.dueDate < params.today);
  const expectedMonthlyRentCents = sum(activeLeases, monthlyEquivalentRentCents);
  const collectedThisMonthCents = sum(
    rentalPayments.filter((payment) => payment.paidDate.startsWith(monthPrefix)),
    (payment) => payment.amountCents
  );

  const arrears = new Map<string, { tenantName: string; outstandingCents: number; oldestDaysOverdue: number }>();
  for (const invoice of overdueInvoices) {
    const lease = leasesById.get(String(invoice.rentalLeaseId));
    const tenantName = lease?.tenantName || invoice.contactName;
    const entry = arrears.get(tenantName) || { tenantName, outstandingCents: 0, oldestDaysOverdue: 0 };
    entry.outstandingCents += outstandingCents(invoice);
    entry.oldestDaysOverdue = Math.max(entry.oldestDaysOverdue, daysBetween(invoice.dueDate, params.today));
    arrears.set(tenantName, entry);
  }

  const byProperty = new Map<string, { propertyName: string; invoicedCents: number; collectedCents: number; outstandingCents: number }>();
  for (const invoice of rentalInvoices) {
    const propertyName = leasesById.get(String(invoice.rentalLeaseId))?.propertyName || 'Unassigned';
    const entry = byProperty.get(propertyName) || { propertyName, invoicedCents: 0, collectedCents: 0, outstandingCents: 0 };
    entry.invoicedCents += Number(invoice.totalCents) || 0;
    entry.collectedCents += Number(invoice.paidCents) || 0;
    entry.outstandingCents += outstandingCents(invoice);
    byProperty.set(propertyName, entry);
  }

  const occupiedUnitIds = new Set(activeLeases.map((lease) => String(lease.unitId)));
  const totalUnits = params.units.length;
  const occupiedUnits = params.units.filter((unit) => occupiedUnitIds.has(String(unit.id))).length;
  const nextMonthStart = formatDate(addMonths(parseDate(`${monthPrefix}-01`), 1));
  const expectedNextMonthCents = sum(
    params.leases.filter(
      (lease) =>
        lease.status === 'active' &&
        lease.startDate.slice(0, 10) <= nextMonthStart &&
        (!lease.endDate || lease.endDate.slice(0, 10) >= nextMonthStart)
    ),
    monthlyEquivalentRentCents
  );
  const totalInvoicedCents = sum(rentalInvoices, (invoice) => Number(invoice.totalCents) || 0);
  const totalCollectedCents = sum(rentalInvoices, (invoice) => Number(invoice.paidCents) || 0);

  return {
    asOf: params.today,
    expectedMonthlyRentCents,
    invoicedThisMonthCents: sum(
      rentalInvoices.filter((invoice) => invoice.issueDate.startsWith(monthPrefix)),
      (invoice) => Number(invoice.totalCents) || 0
    ),
    collectedThisMonthCents,
    collectedThisYearCents: sum(
      rentalPayments.filter((payment) => payment.paidDate.startsWith(yearPrefix)),
      (payment) => payment.amountCents
    ),
    totalInvoicedCents,
    totalCollectedCents,
    outstandingCents: sum(rentalInvoices, outstandingCents),
    partiallyPaidCents: sum(
      rentalInvoices.filter((invoice) => (Number(invoice.paidCents) || 0) > 0 && outstandingCents(invoice) > 0),
      outstandingCents
    ),
    overdueCents: sum(overdueInvoices, outstandingCents),
    collectionRatePercent: percent(totalCollectedCents, totalInvoicedCents),
    occupancyRatePercent: percent(occupiedUnits, totalUnits),
    vacancyRatePercent: totalUnits > 0 ? percent(totalUnits - occupiedUnits, totalUnits) : null,
    totalUnits,
    occupiedUnits,
    collectedThisMonthVsExpectedCents: collectedThisMonthCents - expectedMonthlyRentCents,
    expectedNextMonthCents,
    tenantsWithArrears: [...arrears.values()].sort((a, b) => b.outstandingCents - a.outstandingCents),
    revenueByProperty: [...byProperty.values()].sort((a, b) => b.collectedCents - a.collectedCents),
    leasesExpiringWithin90Days: activeLeases
      .filter((lease) => lease.endDate && daysBetween(params.today, lease.endDate.slice(0, 10)) <= 90)
      .map((lease) => ({
        tenantName: lease.tenantName,
        propertyName: lease.propertyName,
        unitLabel: lease.unitLabel,
        endDate: lease.endDate!.slice(0, 10),
        daysRemaining: daysBetween(params.today, lease.endDate!.slice(0, 10)),
      }))
      .sort((a, b) => a.daysRemaining - b.daysRemaining),
  };
}
