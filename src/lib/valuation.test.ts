import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { computeFinancialStatementsFromTb, computeTrialBalanceFromRecords } from './accountingPure';
import { annualPerformance, indicativeValue, projectPerformance } from './valuation';

function report() {
  const accounts = [
    { id: 1, code: '1000', name: 'Cash', accountType: 'asset', subType: 'cash_bank', normalBalance: 'debit' },
    { id: 2, code: '4000', name: 'Sales', accountType: 'revenue', subType: 'sales', normalBalance: 'credit' },
    { id: 3, code: '5000', name: 'Costs', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit' },
  ];
  const tb = computeTrialBalanceFromRecords({
    accounts,
    postedJournals: [{ id: 1, status: 'posted', entryDate: '2025-05-01' }],
    allLines: [
      { journalId: 1, accountId: 1, debitCents: 800, creditCents: 0 },
      { journalId: 1, accountId: 3, debitCents: 200, creditCents: 0 },
      { journalId: 1, accountId: 2, debitCents: 0, creditCents: 1000 },
    ],
    startDate: '2025-01-01',
    endDate: '2025-12-31',
  });
  return computeFinancialStatementsFromTb(tb);
}

test('annual performance uses actual income and after-tax profit and rejects failed or empty records', () => {
  const statements = report();
  assert.deepEqual(annualPerformance(2025, statements), { year: 2025, income: 1000, expenditure: 200, profit: 800 });
  assert.equal(annualPerformance(2024, statements), null);
  assert.equal(annualPerformance(2025, { ...statements, verified: false }), null);
  assert.equal(annualPerformance(2025, {
    ...statements,
    trialBalance: { ...statements.trialBalance, totals: { ...statements.trialBalance.totals, periodDebitCents: 0 } },
  }), null);
  assert.equal(annualPerformance(2025, {
    ...statements,
    trialBalance: { ...statements.trialBalance, controls: [{ code: 'test', label: 'test', status: 'fail', detail: 'failed' }] },
  }), null);
});

test('profit multiples require positive profits and a positive finite user-selected multiple', () => {
  assert.equal(indicativeValue(1000, 2.5), 2500);
  for (const [profit, multiple] of [[0, 2], [-1, 2], [1, 0], [1, Infinity], [Number.MAX_SAFE_INTEGER, 2]]) {
    assert.equal(indicativeValue(profit, multiple), null);
  }
});

test('projections compound independent income and expense trends from the last completed year', () => {
  const result = projectPerformance(
    { year: 2024, income: 1000, expenditure: 500, profit: 500 },
    { year: 2025, income: 2000, expenditure: 750, profit: 1250 },
    2,
  );
  assert.ok(result);
  assert.deepEqual(result.projections.map((p) => p.year), [2028, 2030, 2035]);
  assert.equal(result.projections[0].income, 16000);
  assert.equal(result.projections[0].expenditure, 2531.25);
  assert.equal(result.projections[0].value, 26937.5);
});

test('projections reject unusable baselines, nonconsecutive years and overflow', () => {
  const a = { year: 2024, income: 0, expenditure: 100, profit: -100 };
  const b = { year: 2025, income: 100, expenditure: 100, profit: 0 };
  assert.equal(projectPerformance(a, b, 2), null);
  assert.equal(projectPerformance({ ...a, income: 1 }, { ...b, year: 2026 }, 2), null);
  assert.equal(projectPerformance({ ...a, income: 1 }, { ...b, income: Number.MAX_SAFE_INTEGER }, 2), null);
  const zeroExpenses = projectPerformance(
    { year: 2024, income: 100, expenditure: 0, profit: 100 },
    { year: 2025, income: 100, expenditure: 0, profit: 100 },
    1,
  );
  assert.equal(zeroExpenses?.projections[0].expenditure, 0);
});
