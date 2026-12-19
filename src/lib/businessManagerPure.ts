export type TaskCategory =
  | 'operations'
  | 'finance'
  | 'compliance'
  | 'people'
  | 'sales'
  | 'property';

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'todo' | 'in_progress' | 'blocked' | 'done';

export interface BusinessTask {
  id: number;
  organizationId: number;
  title: string;
  category: TaskCategory;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string | null;
  assignedToName: string;
  linkedModule: string;
  notes: string;
  createdByUserId: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ComplianceFrequency = 'monthly' | 'quarterly' | 'annual' | 'one_time';
export type ComplianceStatus = 'upcoming' | 'due_soon' | 'overdue' | 'completed';
export type ComplianceCategory =
  | 'tax'
  | 'corporate'
  | 'payroll'
  | 'superannuation'
  | 'licensing';

export interface ComplianceItem {
  id: number;
  organizationId: number;
  title: string;
  authority: string;
  category: ComplianceCategory;
  frequency: ComplianceFrequency;
  dueDate: string;
  status: ComplianceStatus;
  referenceNumber: string;
  notes: string;
  reminderEmail?: string;
  reminderDays?: number;
  reminderSentAt?: string | null;
  createdByUserId: number;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type ManagerPillar =
  | 'operations'
  | 'finance'
  | 'people'
  | 'compliance'
  | 'growth';

export interface ManagerActionAlert {
  id: string;
  pillar: ManagerPillar;
  severity: 'urgent' | 'warning' | 'info';
  title: string;
  detail: string;
  targetModule: string;
  amountCents?: number;
  dueDate?: string;
}

export interface BusinessManagerPulse {
  openTasksCount: number;
  overdueTasksCount: number;
  urgentTasksCount: number;
  completedTasksCount: number;
  openComplianceCount: number;
  overdueComplianceCount: number;
  dueSoonComplianceCount: number;
  overdueReceivablesCount: number;
  overdueReceivablesCents: number;
  overduePayablesCount: number;
  overduePayablesCents: number;
  unreconciledBankCount: number;
  lowStockCount: number;
  draftJournalsCount: number;
  draftPayrollCount: number;
  activeEmployeesCount: number;
  monthlyPayrollEstimateCents: number;
  customersCount: number;
  suppliersCount: number;
  totalBudgetedCents: number;
  actionAlerts: ManagerActionAlert[];
}

export interface ComplianceTemplate {
  title: string;
  authority: string;
  category: ComplianceCategory;
  frequency: ComplianceFrequency;
  dueDate: string;
  notes: string;
}

function addDaysIso(isoDate: string, days: number): string {
  const base = new Date(`${isoDate.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(base.valueOf())) return new Date().toISOString().slice(0, 10);
  base.setUTCDate(base.getUTCDate() + days);
  return base.toISOString().slice(0, 10);
}

function nextMonthDayIso(referenceDate: string, dayOfMonth: number): string {
  const clean = /^\d{4}-\d{2}-\d{2}$/.test(referenceDate)
    ? referenceDate
    : new Date().toISOString().slice(0, 10);
  const year = Number(clean.slice(0, 4));
  const month = Number(clean.slice(5, 7)); // 1..12
  const currentDay = Number(clean.slice(8, 10));
  let targetYear = year;
  let targetMonth = month;
  if (currentDay > dayOfMonth) {
    targetMonth += 1;
    if (targetMonth > 12) {
      targetMonth = 1;
      targetYear += 1;
    }
  }
  const mm = String(targetMonth).padStart(2, '0');
  const dd = String(Math.min(28, Math.max(1, dayOfMonth))).padStart(2, '0');
  return `${targetYear}-${mm}-${dd}`;
}

export function computeEffectiveComplianceStatus(
  item: Pick<ComplianceItem, 'status' | 'dueDate'>,
  today = new Date().toISOString().slice(0, 10)
): ComplianceStatus {
  if (item.status === 'completed') return 'completed';
  const due = String(item.dueDate || '').slice(0, 10);
  if (!due) return item.status || 'upcoming';
  if (due < today) return 'overdue';
  if (due <= addDaysIso(today, 14)) return 'due_soon';
  return 'upcoming';
}

export function buildDefaultComplianceTemplates(params: {
  gstRegistered: boolean;
  country?: string;
  referenceDate?: string;
}): ComplianceTemplate[] {
  const today = params.referenceDate || new Date().toISOString().slice(0, 10);
  const isPng = !params.country || /papua new guinea|png/i.test(params.country);
  const nextYear = Number(today.slice(0, 4)) + 1;

  const templates: ComplianceTemplate[] = [];

  if (params.gstRegistered) {
    templates.push({
      title: isPng ? 'IRC Monthly GST Return (G1)' : 'Monthly GST / Sales Tax Return',
      authority: isPng ? 'Internal Revenue Commission (IRC)' : 'Tax Authority',
      category: 'tax',
      frequency: 'monthly',
      dueDate: nextMonthDayIso(today, 21),
      notes: 'Verify output and input GST in MyBUK Taxation against source invoices before lodging.',
    });
  }

  templates.push(
    {
      title: isPng
        ? 'Salary & Wages Tax (PAYE) Remittance'
        : 'Monthly Payroll Withholding Remittance',
      authority: isPng ? 'Internal Revenue Commission (IRC)' : 'Tax Authority',
      category: 'payroll',
      frequency: 'monthly',
      dueDate: nextMonthDayIso(today, 7),
      notes: 'Confirm posted payroll runs and remit employee PAYE deductions on time.',
    },
    {
      title: isPng
        ? 'Superannuation Contribution (NASFUND / Nambawan Super)'
        : 'Monthly Superannuation / Pension Contribution',
      authority: isPng ? 'Authorized Superannuation Fund' : 'Pension Fund',
      category: 'superannuation',
      frequency: 'monthly',
      dueDate: nextMonthDayIso(today, 14),
      notes: 'Reconcile employer and employee superannuation from posted Payroll Runs.',
    },
    {
      title: isPng
        ? 'IPA Annual Return & Company Particulars Review'
        : 'Corporate Registry Annual Return',
      authority: isPng ? 'Investment Promotion Authority (IPA)' : 'Corporate Registry',
      category: 'corporate',
      frequency: 'annual',
      dueDate: `${nextYear}-03-31`,
      notes: 'Confirm directors, shareholders, registered address, and annual return filing window with IPA.',
    },
    {
      title: 'Monthly Bank Reconciliation & Period Close Check',
      authority: 'Internal Finance Control',
      category: 'licensing',
      frequency: 'monthly',
      dueDate: nextMonthDayIso(today, 5),
      notes: 'Reconcile bank feeds, verify Trial Balance debits = credits, and close completed periods.',
    }
  );

  return templates;
}

export function computeBusinessManagerPulse(input: {
  tasks: BusinessTask[];
  complianceItems: ComplianceItem[];
  arAgeing?: {
    buckets?: { totalOutstandingCents?: number };
    items?: Array<{ daysOverdue: number; outstandingCents: number; invoiceNumber?: string; contactName?: string; dueDate?: string }>;
  } | null;
  apAgeing?: {
    buckets?: { totalOutstandingCents?: number };
    items?: Array<{ daysOverdue: number; outstandingCents: number; invoiceNumber?: string; contactName?: string; dueDate?: string }>;
  } | null;
  bankTransactions?: Array<{ status: string }>;
  inventoryItems?: Array<{ name: string; sku?: string; quantityOnHand: number }>;
  journals?: Array<{ status: string }>;
  employees?: Array<{ status: string; baseSalaryCents?: number; allowancesCents?: number; payFrequency?: string }>;
  payrollRuns?: Array<{ status: string }>;
  contacts?: Array<{ contactType: string }>;
  taxFilings?: Array<{ status: string; periodLabel?: string }>;
  budgets?: Array<{ budgetCents: number }>;
  statements?: { trialBalance?: { isBalanced?: boolean; differenceCents?: number } } | null;
  today?: string;
}): BusinessManagerPulse {
  const today = input.today || new Date().toISOString().slice(0, 10);

  const openTasks = input.tasks.filter((t) => t.status !== 'done');
  const completedTasks = input.tasks.filter((t) => t.status === 'done');
  const overdueTasks = openTasks.filter(
    (t) => Boolean(t.dueDate) && String(t.dueDate).slice(0, 10) < today
  );
  const urgentTasks = openTasks.filter(
    (t) => t.priority === 'urgent' || t.priority === 'high' || t.status === 'blocked'
  );

  const complianceWithEffective = input.complianceItems.map((item) => ({
    ...item,
    effectiveStatus: computeEffectiveComplianceStatus(item, today),
  }));
  const openCompliance = complianceWithEffective.filter(
    (c) => c.effectiveStatus !== 'completed'
  );
  const overdueCompliance = complianceWithEffective.filter(
    (c) => c.effectiveStatus === 'overdue'
  );
  const dueSoonCompliance = complianceWithEffective.filter(
    (c) => c.effectiveStatus === 'due_soon'
  );

  const arOverdueItems = (input.arAgeing?.items || []).filter((i) => i.daysOverdue > 0);
  const apOverdueItems = (input.apAgeing?.items || []).filter((i) => i.daysOverdue > 0);

  const overdueReceivablesCents = arOverdueItems.reduce(
    (s, i) => s + (Number(i.outstandingCents) || 0),
    0
  );
  const overduePayablesCents = apOverdueItems.reduce(
    (s, i) => s + (Number(i.outstandingCents) || 0),
    0
  );

  const unreconciledBankCount = (input.bankTransactions || []).filter(
    (t) => t.status !== 'reconciled'
  ).length;
  const lowStockItems = (input.inventoryItems || []).filter(
    (item) => (Number(item.quantityOnHand) || 0) <= 5
  );
  const draftJournalsCount = (input.journals || []).filter(
    (j) => j.status === 'draft'
  ).length;
  const draftPayrollCount = (input.payrollRuns || []).filter(
    (r) => r.status === 'draft'
  ).length;

  const activeEmployees = (input.employees || []).filter((e) => e.status === 'active');
  const monthlyPayrollEstimateCents = activeEmployees.reduce((sum, emp) => {
    const basePlusAllow =
      (Number(emp.baseSalaryCents) || 0) + (Number(emp.allowancesCents) || 0);
    if (emp.payFrequency === 'weekly') return sum + Math.round((basePlusAllow * 52) / 12);
    if (emp.payFrequency === 'fortnightly') return sum + Math.round((basePlusAllow * 26) / 12);
    return sum + basePlusAllow;
  }, 0);

  const contacts = input.contacts || [];
  const customersCount = contacts.filter(
    (c) => c.contactType === 'customer' || c.contactType === 'both'
  ).length;
  const suppliersCount = contacts.filter(
    (c) => c.contactType === 'supplier' || c.contactType === 'both'
  ).length;
  const totalBudgetedCents = (input.budgets || []).reduce(
    (s, b) => s + (Number(b.budgetCents) || 0),
    0
  );

  const alerts: ManagerActionAlert[] = [];

  if (input.statements?.trialBalance && !input.statements.trialBalance.isBalanced) {
    alerts.push({
      id: 'tb-unbalanced',
      pillar: 'finance',
      severity: 'urgent',
      title: 'Trial Balance out of balance',
      detail: `Closing debits and credits differ by ${((Number(input.statements.trialBalance.differenceCents) || 0) / 100).toFixed(2)}. Review before issuing financial statements.`,
      targetModule: 'trial_balance',
      amountCents: Math.abs(Number(input.statements.trialBalance.differenceCents) || 0),
    });
  }

  for (const c of overdueCompliance) {
    alerts.push({
      id: `compliance-overdue-${c.id}`,
      pillar: 'compliance',
      severity: 'urgent',
      title: `Overdue obligation: ${c.title}`,
      detail: `${c.authority} · Due ${c.dueDate}`,
      targetModule: 'manager',
      dueDate: c.dueDate,
    });
  }

  if (arOverdueItems.length > 0) {
    alerts.push({
      id: 'ar-overdue',
      pillar: 'growth',
      severity: arOverdueItems.some((i) => i.daysOverdue > 30) ? 'urgent' : 'warning',
      title: `${arOverdueItems.length} overdue customer invoice${arOverdueItems.length === 1 ? '' : 's'}`,
      detail: `Follow up collections on unpaid receivables past due date.`,
      targetModule: 'sales',
      amountCents: overdueReceivablesCents,
    });
  }

  if (apOverdueItems.length > 0) {
    alerts.push({
      id: 'ap-overdue',
      pillar: 'finance',
      severity: 'warning',
      title: `${apOverdueItems.length} overdue supplier bill${apOverdueItems.length === 1 ? '' : 's'}`,
      detail: `Schedule supplier payments to protect vendor credit terms.`,
      targetModule: 'purchases',
      amountCents: overduePayablesCents,
    });
  }

  for (const t of overdueTasks.slice(0, 5)) {
    alerts.push({
      id: `task-overdue-${t.id}`,
      pillar: t.category === 'people' ? 'people' : t.category === 'compliance' ? 'compliance' : 'operations',
      severity: 'urgent',
      title: `Overdue task: ${t.title}`,
      detail: `${t.assignedToName ? `Assigned to ${t.assignedToName} · ` : ''}Due ${t.dueDate}`,
      targetModule: 'manager',
      dueDate: t.dueDate || undefined,
    });
  }

  for (const c of dueSoonCompliance) {
    alerts.push({
      id: `compliance-soon-${c.id}`,
      pillar: 'compliance',
      severity: 'warning',
      title: `Compliance due soon: ${c.title}`,
      detail: `${c.authority} · Due ${c.dueDate}`,
      targetModule: 'manager',
      dueDate: c.dueDate,
    });
  }

  if (unreconciledBankCount > 0) {
    alerts.push({
      id: 'bank-unreconciled',
      pillar: 'finance',
      severity: 'warning',
      title: `${unreconciledBankCount} unreconciled bank transaction${unreconciledBankCount === 1 ? '' : 's'}`,
      detail: 'Match imported bank statement lines to General Ledger accounts.',
      targetModule: 'banking',
    });
  }

  if (lowStockItems.length > 0) {
    alerts.push({
      id: 'inventory-low',
      pillar: 'operations',
      severity: 'warning',
      title: `${lowStockItems.length} inventory item${lowStockItems.length === 1 ? '' : 's'} low or out of stock`,
      detail: lowStockItems
        .slice(0, 3)
        .map((i) => `${i.name} (${i.quantityOnHand})`)
        .join(', '),
      targetModule: 'inventory',
    });
  }

  if (draftPayrollCount > 0) {
    alerts.push({
      id: 'payroll-draft',
      pillar: 'people',
      severity: 'info',
      title: `${draftPayrollCount} draft payroll run${draftPayrollCount === 1 ? '' : 's'} awaiting approval`,
      detail: 'Review payslips, PAYE, and superannuation before posting.',
      targetModule: 'payroll',
    });
  }

  if (draftJournalsCount > 0) {
    alerts.push({
      id: 'journals-draft',
      pillar: 'finance',
      severity: 'info',
      title: `${draftJournalsCount} draft journal${draftJournalsCount === 1 ? '' : 's'} pending posting`,
      detail: 'Approve and post pending journal entries to update financial statements.',
      targetModule: 'journals',
    });
  }

  const estimatedTaxFilings = (input.taxFilings || []).filter(
    (f) => f.status === 'estimated'
  );
  if (estimatedTaxFilings.length > 0) {
    alerts.push({
      id: 'tax-estimated',
      pillar: 'compliance',
      severity: 'info',
      title: `${estimatedTaxFilings.length} prepared tax return${estimatedTaxFilings.length === 1 ? '' : 's'} awaiting review`,
      detail: 'Verify GST / PAYE return figures before marking approved for filing.',
      targetModule: 'taxation',
    });
  }

  const severityOrder = { urgent: 0, warning: 1, info: 2 } as const;
  alerts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return {
    openTasksCount: openTasks.length,
    overdueTasksCount: overdueTasks.length,
    urgentTasksCount: urgentTasks.length,
    completedTasksCount: completedTasks.length,
    openComplianceCount: openCompliance.length,
    overdueComplianceCount: overdueCompliance.length,
    dueSoonComplianceCount: dueSoonCompliance.length,
    overdueReceivablesCount: arOverdueItems.length,
    overdueReceivablesCents,
    overduePayablesCount: apOverdueItems.length,
    overduePayablesCents,
    unreconciledBankCount,
    lowStockCount: lowStockItems.length,
    draftJournalsCount,
    draftPayrollCount,
    activeEmployeesCount: activeEmployees.length,
    monthlyPayrollEstimateCents,
    customersCount,
    suppliersCount,
    totalBudgetedCents,
    actionAlerts: alerts,
  };
}
