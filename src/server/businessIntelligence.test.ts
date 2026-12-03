import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeRentalDashboard,
  generateDueRentalInvoices,
  getPendingReminders,
  matchRentalPayment,
  type RentalInvoice,
  type RentalLease,
} from '../lib/rentalPure.ts';
import { buildBusinessProfile, getActiveCapabilities } from '../lib/businessIntelligence.ts';
import { INDUSTRY_AI_GUIDANCE } from '../lib/industryGuidance.ts';
import { INDUSTRY_PROFILES } from '../lib/industryProfiles.ts';

const lease: RentalLease = {
  id: 1,
  unitId: 10,
  propertyId: 100,
  propertyName: 'Waigani Block A',
  unitLabel: 'Unit 2',
  tenantName: 'Pacific Traders',
  tenantEmail: 'ap@pacific.example',
  startDate: '2026-01-01',
  rentCents: 200000,
  frequency: 'monthly',
  invoiceDay: 1,
  dueDays: 14,
  gstTreatment: 'GST_10',
  status: 'active',
};

const invoice = (overrides: Partial<RentalInvoice>): RentalInvoice => ({
  id: 1,
  invoiceNumber: 'INV-0001',
  rentalLeaseId: 1,
  contactName: 'Pacific Traders',
  issueDate: '2026-03-01',
  dueDate: '2026-03-15',
  status: 'sent',
  totalCents: 220000,
  paidCents: 0,
  ...overrides,
});

test('rental invoices are generated once per period and add GST', () => {
  const first = generateDueRentalInvoices({ leases: [lease], existingInvoices: [], today: '2026-03-02', maxCatchUpPeriods: 12 });
  assert.deepEqual(first.map((d) => d.rentalPeriodKey), ['1:2026-01-01', '1:2026-02-01', '1:2026-03-01']);
  assert.equal(first[0].totalCents, 220000);
  assert.equal(first[0].dueDate, '2026-01-15');

  const second = generateDueRentalInvoices({
    leases: [lease],
    existingInvoices: first.map((d) => ({ rentalLeaseId: d.rentalLeaseId, rentalPeriodKey: d.rentalPeriodKey, status: 'sent' })),
    today: '2026-03-02',
  });
  assert.equal(second.length, 0);
});

test('paused leases do not generate invoices', () => {
  assert.equal(generateDueRentalInvoices({ leases: [{ ...lease, status: 'paused' }], existingInvoices: [], today: '2026-03-02' }).length, 0);
});

test('reminders pick the most advanced unsent stage and skip paid or disputed invoices', () => {
  const reminders = getPendingReminders({
    invoices: [
      invoice({ id: 1 }),
      invoice({ id: 2, invoiceNumber: 'INV-2', status: 'disputed' }),
      invoice({ id: 3, invoiceNumber: 'INV-3', paidCents: 220000 }),
      invoice({ id: 4, invoiceNumber: 'INV-4', remindersSent: ['overdue_7'] }),
    ],
    leases: [lease],
    today: '2026-03-23',
  });
  assert.deepEqual(reminders.map((r) => [r.invoiceId, r.stage.id]), [[1, 'overdue_7']]);
  assert.equal(reminders[0].propertyOrUnit, 'Waigani Block A - Unit 2');
});

test('payment matching requires approval unless one invoice matches exactly', () => {
  const invoices = [invoice({ id: 1 }), invoice({ id: 2, invoiceNumber: 'INV-0002', totalCents: 220000 })];
  assert.equal(matchRentalPayment({ amountCents: 220000, reference: 'Rent INV-0001', invoices, leases: [lease] }).status, 'matched');
  assert.equal(matchRentalPayment({ amountCents: 220000, reference: 'Pacific Traders', invoices, leases: [lease] }).status, 'uncertain');
  const partial = matchRentalPayment({ amountCents: 100000, reference: 'INV-0001', invoices, leases: [lease] });
  assert.equal(partial.status, 'partial');
  assert.equal(partial.requiresApproval, true);
  assert.equal(matchRentalPayment({ amountCents: 5, reference: 'unknown', invoices, leases: [lease] }).status, 'unmatched');
});

test('rental dashboard derives collection, arrears and occupancy from records', () => {
  const dashboard = computeRentalDashboard({
    units: [
      { id: 10, propertyId: 100, propertyName: 'Waigani Block A', label: 'Unit 2' },
      { id: 11, propertyId: 100, propertyName: 'Waigani Block A', label: 'Unit 3' },
    ],
    leases: [{ ...lease, endDate: '2026-04-30' }],
    invoices: [
      invoice({ id: 1, issueDate: '2026-02-01', dueDate: '2026-02-15', paidCents: 220000 }),
      invoice({ id: 2, invoiceNumber: 'INV-2', paidCents: 20000 }),
    ],
    payments: [
      { invoiceId: 1, amountCents: 220000, paidDate: '2026-02-10' },
      { invoiceId: 2, amountCents: 20000, paidDate: '2026-03-05' },
    ],
    today: '2026-03-20',
  });
  assert.equal(dashboard.outstandingCents, 200000);
  assert.equal(dashboard.overdueCents, 200000);
  assert.equal(dashboard.partiallyPaidCents, 200000);
  assert.equal(dashboard.collectedThisMonthCents, 20000);
  assert.equal(dashboard.collectedThisYearCents, 240000);
  assert.equal(dashboard.occupancyRatePercent, 50);
  assert.equal(dashboard.vacancyRatePercent, 50);
  assert.equal(dashboard.tenantsWithArrears[0].oldestDaysOverdue, 5);
  assert.equal(dashboard.leasesExpiringWithin90Days.length, 1);
});

test('every selectable industry has AI guidance that reaches the business profile', () => {
  for (const industry of INDUSTRY_PROFILES) {
    const guidance = INDUSTRY_AI_GUIDANCE[industry.id];
    assert.ok(guidance && guidance.focusAreas.length > 0, `${industry.id} needs focus areas`);
    assert.ok(guidance.exampleQuestions.length > 0, `${industry.id} needs example questions`);
    const profile = buildBusinessProfile({ name: 'Acme', industries: [industry.id] });
    assert.equal(profile.industryGuidance[0].industry, industry.label);
  }
  const mixed = buildBusinessProfile({ name: 'Acme', industries: ['mining', 'education'] });
  assert.equal(mixed.industryGuidance.length, 2);
});

test('business capabilities follow registered industries and profile gaps are reported', () => {
  assert.deepEqual(getActiveCapabilities(['property_services', 'construction']).map((c) => c.id), ['rental_management', 'construction_projects']);
  const profile = buildBusinessProfile({ name: 'Acme', industries: ['property_services'], fiscalYearStartMonth: 7 });
  assert.equal(profile.financialYear, 'July to June');
  assert.ok(profile.missingProfileFields.includes('Tax Identification Number (TIN)'));
});
