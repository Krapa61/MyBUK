import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getAnnualReportPeriod, getMonthlyReportPeriod } from './reportPeriods';

test('monthly report periods include the actual final day of the month', () => {
  assert.deepEqual(getMonthlyReportPeriod('2024-02'), { start: '2024-02-01', end: '2024-02-29' });
  assert.deepEqual(getMonthlyReportPeriod('2025-02'), { start: '2025-02-01', end: '2025-02-28' });
  assert.deepEqual(getMonthlyReportPeriod('2025-12'), { start: '2025-12-01', end: '2025-12-31' });
});

test('annual reports use the full calendar year', () => {
  assert.deepEqual(getAnnualReportPeriod('2026'), { start: '2026-01-01', end: '2026-12-31' });
});

test('invalid report periods are rejected', () => {
  for (const month of ['', '2026-00', '2026-13', '0999-01']) {
    assert.throws(() => getMonthlyReportPeriod(month), /valid month/);
  }
  for (const year of ['', '99', '0999', '20260']) {
    assert.throws(() => getAnnualReportPeriod(year), /four-digit year/);
  }
});
