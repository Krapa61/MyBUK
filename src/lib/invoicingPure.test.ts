import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIsoDate,
  calculateInvoiceLines,
  computePurchaseHubSummary,
  computeSalesHubSummary,
  getDaysOverdue,
  getEffectiveSalesStatus,
  nextSequenceNumber,
  suggestBankMatches,
} from './invoicingPure.ts';

test('calculateInvoiceLines computes tax-exclusive totals with line discounts accurately', () => {
  const res = calculateInvoiceLines(
    [
      {
        itemCode: 'SRV-01',
        description: 'Consulting',
        accountId: 10,
        quantity: 2,
        unitPrice: 500,
        discountPct: 10,
        taxRate: 10,
      },
    ],
    'exclusive'
  );

  // Gross 1,000.00 -> 10% discount = 100.00 -> Net 900.00 -> GST 10% = 90.00 -> Total 990.00
  assert.equal(res.lines[0].discountCents, 10000);
  assert.equal(res.lines[0].netCents, 90000);
  assert.equal(res.lines[0].taxCents, 9000);
  assert.equal(res.lines[0].lineTotalCents, 99000);
  assert.equal(res.subtotalCents, 90000);
  assert.equal(res.taxCents, 9000);
  assert.equal(res.totalCents, 99000);
});

test('calculateInvoiceLines backs out GST cleanly in tax-inclusive mode with zero cent drift', () => {
  const res = calculateInvoiceLines(
    [
      {
        description: 'Retail Package',
        accountId: 10,
        quantity: 1,
        unitPrice: 110,
        discountPct: 0,
        taxRate: 10,
      },
      {
        description: 'Odd Price Item',
        accountId: 10,
        quantity: 3,
        unitPrice: 33.33,
        discountPct: 0,
        taxRate: 10,
      },
    ],
    'inclusive'
  );

  assert.equal(res.lines[0].lineTotalCents, 11000);
  assert.equal(res.lines[0].netCents, 10000);
  assert.equal(res.lines[0].taxCents, 1000);
  assert.equal(res.lines[1].netCents + res.lines[1].taxCents, res.lines[1].lineTotalCents);
  assert.equal(res.subtotalCents + res.taxCents, res.totalCents);
});

test('calculateInvoiceLines strips tax in no_tax mode', () => {
  const res = calculateInvoiceLines(
    [
      {
        description: 'Exempt Export Service',
        accountId: 10,
        quantity: 1,
        unitPrice: 250,
        taxRate: 10,
      },
    ],
    'no_tax'
  );

  assert.equal(res.taxCents, 0);
  assert.equal(res.subtotalCents, 25000);
  assert.equal(res.totalCents, 25000);
});

test('addDaysToIsoDate calculates due and expiry dates accurately across month boundaries', () => {
  assert.equal(addDaysToIsoDate('2026-01-20', 14), '2026-02-03');
  assert.equal(addDaysToIsoDate('2026-02-25', 7), '2026-03-04');
});

test('getEffectiveSalesStatus detects overdue invoices and invoiced quotes', () => {
  assert.equal(
    getEffectiveSalesStatus(
      { docKind: 'invoice', status: 'sent', dueDate: '2026-05-01', totalCents: 10000, paidCents: 0 },
      '2026-05-10'
    ),
    'overdue'
  );
  assert.equal(
    getEffectiveSalesStatus(
      { docKind: 'invoice', status: 'paid', dueDate: '2026-05-01', totalCents: 10000, paidCents: 10000 },
      '2026-05-10'
    ),
    'paid'
  );
  assert.equal(
    getEffectiveSalesStatus(
      { docKind: 'quotation', status: 'accepted', dueDate: '2026-05-01', totalCents: 10000, paidCents: 0, convertedInvoiceId: 99 },
      '2026-05-10'
    ),
    'invoiced'
  );
  assert.equal(getDaysOverdue('2026-05-01', '2026-05-10'), 9);
});

test('nextSequenceNumber increments highest sequence cleanly without collisions', () => {
  assert.equal(nextSequenceNumber([], 'QUO', '2026'), 'QUO-2026-0001');
  assert.equal(
    nextSequenceNumber(['QUO-2026-0001', 'QUO-2026-0004', 'INV-2026-0010'], 'QUO', '2026'),
    'QUO-2026-0005'
  );
});

test('computeSalesHubSummary aggregates invoice and quote status buckets accurately', () => {
  const summary = computeSalesHubSummary(
    [
      { docKind: 'invoice', status: 'draft', dueDate: '2026-06-01', totalCents: 5000, paidCents: 0 },
      { docKind: 'invoice', status: 'sent', dueDate: '2026-05-01', totalCents: 12000, paidCents: 2000 },
      { docKind: 'invoice', status: 'paid', dueDate: '2026-05-01', totalCents: 8000, paidCents: 8000 },
      { docKind: 'quotation', status: 'sent', dueDate: '2026-06-15', totalCents: 15000, paidCents: 0 },
      { docKind: 'quotation', status: 'accepted', dueDate: '2026-06-15', totalCents: 22000, paidCents: 0, convertedInvoiceId: 101 },
    ],
    '2026-05-10'
  );

  assert.equal(summary.invoices.draft.count, 1);
  assert.equal(summary.invoices.draft.cents, 5000);
  assert.equal(summary.invoices.overdue.count, 1);
  assert.equal(summary.invoices.overdue.cents, 10000);
  assert.equal(summary.invoices.awaitingPayment.cents, 10000);
  assert.equal(summary.invoices.paid.cents, 8000);
  assert.equal(summary.quotes.sent.count, 1);
  assert.equal(summary.quotes.invoiced.count, 1);
  assert.equal(summary.quotes.invoiced.cents, 22000);
});

test('computePurchaseHubSummary aggregates bills, expenses, and purchase orders', () => {
  const summary = computePurchaseHubSummary(
    [
      { docKind: 'bill', status: 'draft', dueDate: '2026-06-01', totalCents: 4000, paidCents: 0 },
      { docKind: 'bill', status: 'approved', dueDate: '2026-05-01', totalCents: 15000, paidCents: 5000 },
      { docKind: 'expense', status: 'paid', dueDate: '2026-05-05', totalCents: 3000, paidCents: 3000 },
      { docKind: 'purchase_order', status: 'sent', dueDate: '2026-06-15', totalCents: 25000, paidCents: 0 },
      { docKind: 'purchase_order', status: 'accepted', dueDate: '2026-06-15', totalCents: 31000, paidCents: 0, convertedInvoiceId: 202 },
    ],
    '2026-05-10'
  );

  assert.equal(summary.billCount, 2);
  assert.equal(summary.expenseCount, 1);
  assert.equal(summary.purchaseOrderCount, 2);
  assert.equal(summary.bills.draft.count, 1);
  assert.equal(summary.bills.overdue.count, 1);
  assert.equal(summary.bills.overdue.cents, 10000);
  assert.equal(summary.bills.paid.cents, 3000);
  assert.equal(summary.purchaseOrders.sent.count, 1);
  assert.equal(summary.purchaseOrders.billed.count, 1);
  assert.equal(summary.purchaseOrders.billed.cents, 31000);
});

test('suggestBankMatches ranks matching customer receipts and supplier bill payments', () => {
  const invoices = [
    { id: 1, direction: 'sales', docKind: 'invoice', invoiceNumber: 'INV-2026-0001', contactName: 'Steamships Trading', dueDate: '2026-05-01', totalCents: 350000, paidCents: 0, status: 'approved' },
    { id: 2, direction: 'purchase', docKind: 'bill', invoiceNumber: 'BILL-2026-0002', contactName: 'PNG Power Ltd', dueDate: '2026-05-02', totalCents: 42050, paidCents: 0, status: 'approved' },
    { id: 3, direction: 'sales', docKind: 'invoice', invoiceNumber: 'INV-2026-0003', contactName: 'Brian Bell', dueDate: '2026-05-03', totalCents: 350000, paidCents: 0, status: 'paid' },
  ];

  const inflowMatches = suggestBankMatches(
    { amountCents: 350000, description: 'Deposit Steamships INV-2026-0001', reference: 'DEP-1' },
    invoices
  );
  assert.equal(inflowMatches.length, 1);
  assert.equal(inflowMatches[0].invoiceId, 1);
  assert.ok(inflowMatches[0].score >= 100);

  const outflowMatches = suggestBankMatches(
    { amountCents: -42050, description: 'PNG Power Electricity', reference: 'PWR-22' },
    invoices
  );
  assert.equal(outflowMatches.length, 1);
  assert.equal(outflowMatches[0].invoiceId, 2);
});

