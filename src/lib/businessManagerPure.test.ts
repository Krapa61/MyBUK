import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultComplianceTemplates,
  computeBusinessManagerPulse,
  computeEffectiveComplianceStatus,
  type BusinessTask,
  type ComplianceItem,
} from './businessManagerPure.ts';

test('computeEffectiveComplianceStatus classifies overdue, due_soon, upcoming, and completed accurately', () => {
  const today = '2026-12-07';
  assert.equal(
    computeEffectiveComplianceStatus({ status: 'completed', dueDate: '2026-11-01' }, today),
    'completed'
  );
  assert.equal(
    computeEffectiveComplianceStatus({ status: 'upcoming', dueDate: '2026-12-01' }, today),
    'overdue'
  );
  assert.equal(
    computeEffectiveComplianceStatus({ status: 'upcoming', dueDate: '2026-12-15' }, today),
    'due_soon'
  );
  assert.equal(
    computeEffectiveComplianceStatus({ status: 'upcoming', dueDate: '2027-01-15' }, today),
    'upcoming'
  );
});

test('buildDefaultComplianceTemplates includes GST return only when gstRegistered is true', () => {
  const gstTemplates = buildDefaultComplianceTemplates({
    gstRegistered: true,
    country: 'Papua New Guinea',
    referenceDate: '2026-12-07',
  });
  assert.equal(
    gstTemplates.some((t) => /GST/i.test(t.title) && t.dueDate === '2026-12-21'),
    true
  );
  assert.equal(
    gstTemplates.some((t) => /PAYE/i.test(t.title) && t.dueDate === '2026-12-07'),
    true
  );

  const rolloverTemplates = buildDefaultComplianceTemplates({
    gstRegistered: true,
    country: 'Papua New Guinea',
    referenceDate: '2026-12-08',
  });
  assert.equal(
    rolloverTemplates.some((t) => /PAYE/i.test(t.title) && t.dueDate === '2027-01-07'),
    true
  );

  const nonGstTemplates = buildDefaultComplianceTemplates({
    gstRegistered: false,
    country: 'Papua New Guinea',
    referenceDate: '2026-12-07',
  });
  assert.equal(
    nonGstTemplates.some((t) => /Monthly GST/i.test(t.title)),
    false
  );
});

test('computeBusinessManagerPulse aggregates tasks, compliance, receivables, banking, stock, and payroll alerts', () => {
  const tasks: BusinessTask[] = [
    {
      id: 1,
      organizationId: 10,
      title: 'Follow up PNG Power deposit',
      category: 'operations',
      priority: 'urgent',
      status: 'todo',
      dueDate: '2026-12-01',
      assignedToName: 'Kila',
      linkedModule: 'purchases',
      notes: '',
      createdByUserId: 1,
      completedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
    {
      id: 2,
      organizationId: 10,
      title: 'Completed task',
      category: 'finance',
      priority: 'low',
      status: 'done',
      dueDate: '2026-12-02',
      assignedToName: '',
      linkedModule: 'journals',
      notes: '',
      createdByUserId: 1,
      completedAt: '2026-12-02T00:00:00Z',
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-02T00:00:00Z',
    },
  ];

  const complianceItems: ComplianceItem[] = [
    {
      id: 100,
      organizationId: 10,
      title: 'IRC PAYE Remittance',
      authority: 'IRC',
      category: 'payroll',
      frequency: 'monthly',
      dueDate: '2026-12-05',
      status: 'upcoming',
      referenceNumber: '',
      notes: '',
      createdByUserId: 1,
      completedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    },
  ];

  const pulse = computeBusinessManagerPulse({
    tasks,
    complianceItems,
    arAgeing: {
      items: [{ daysOverdue: 45, outstandingCents: 250000 }],
    },
    apAgeing: {
      items: [{ daysOverdue: 10, outstandingCents: 90000 }],
    },
    bankTransactions: [{ status: 'unmatched' }, { status: 'reconciled' }],
    inventoryItems: [{ name: 'Diesel Drum', quantityOnHand: 2 }],
    employees: [
      { status: 'active', baseSalaryCents: 100000, allowancesCents: 20000, payFrequency: 'fortnightly' },
    ],
    payrollRuns: [{ status: 'draft' }],
    journals: [{ status: 'draft' }],
    contacts: [{ contactType: 'customer' }, { contactType: 'both' }],
    budgets: [{ budgetCents: 500000 }],
    today: '2026-12-07',
  });

  assert.equal(pulse.openTasksCount, 1);
  assert.equal(pulse.overdueTasksCount, 1);
  assert.equal(pulse.completedTasksCount, 1);
  assert.equal(pulse.overdueComplianceCount, 1);
  assert.equal(pulse.overdueReceivablesCents, 250000);
  assert.equal(pulse.overduePayablesCents, 90000);
  assert.equal(pulse.unreconciledBankCount, 1);
  assert.equal(pulse.lowStockCount, 1);
  assert.equal(pulse.activeEmployeesCount, 1);
  assert.equal(pulse.monthlyPayrollEstimateCents, 260000);
  assert.equal(pulse.customersCount, 2);
  assert.equal(pulse.suppliersCount, 1);
  assert.equal(pulse.totalBudgetedCents, 500000);
  assert.equal(pulse.actionAlerts[0].severity, 'urgent');
  assert.equal(pulse.actionAlerts.some((a) => a.id === 'bank-unreconciled'), true);
  assert.equal(pulse.actionAlerts.some((a) => a.id === 'inventory-low'), true);
});
