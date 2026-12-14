import test from 'node:test';
import assert from 'node:assert/strict';
import {
  amountToCents,
  buildLoanSchedule,
  calculateAnnualDepreciationCents,
  calculatePngPayeForPeriodCents,
  calculatePngSuperContributionsCents,
  validateJournalLines,
} from './accountingEngine.ts';

test('amountToCents converts floating currency accurately without rounding drift', () => {
  assert.equal(amountToCents(19.99), 1999);
  assert.equal(amountToCents('1250.55'), 125055);
  assert.equal(amountToCents(0), 0);
  assert.equal(amountToCents('invalid'), 0);
});

test('validateJournalLines enforces strict double-entry Debits = Credits', () => {
  const validRes = validateJournalLines([
    { accountId: 1, debitCents: 110000, creditCents: 0 },
    { accountId: 2, debitCents: 0, creditCents: 100000 },
    { accountId: 3, debitCents: 0, creditCents: 10000 },
  ]);
  assert.equal(validRes.valid, true);
  assert.equal(validRes.totalDebitCents, 110000);
  assert.equal(validRes.totalCreditCents, 110000);

  const unbalancedRes = validateJournalLines([
    { accountId: 1, debitCents: 50000, creditCents: 0 },
    { accountId: 2, debitCents: 0, creditCents: 49900 },
  ]);
  assert.equal(unbalancedRes.valid, false);
  assert.match(unbalancedRes.error || '', /out of balance/i);

  const singleLineRes = validateJournalLines([
    { accountId: 1, debitCents: 10000, creditCents: 0 },
  ]);
  assert.equal(singleLineRes.valid, false);

  const bothSidesRes = validateJournalLines([
    { accountId: 1, debitCents: 1000, creditCents: 1000 },
    { accountId: 2, debitCents: 0, creditCents: 0 },
  ]);
  assert.equal(bothSidesRes.valid, false);
});

test('calculatePngPayeForPeriodCents matches PNG IRC tax-free threshold & brackets', () => {
  // Annualized PGK 15,600 (600/fortnight) <= PGK 20,000 => 0 tax
  assert.equal(calculatePngPayeForPeriodCents(60000, 'fortnightly'), 0);

  // Annualized PGK 52,000 (2,000/fortnight):
  // First 20,000 = 0; next 13,000 @30% = 3,900; remaining 19,000 @35% = 6,650 -> annual 10,550 / 26 = 405.77
  const paye = calculatePngPayeForPeriodCents(200000, 'fortnightly');
  assert.equal(paye, 40577);
});

test('calculatePngPayeForPeriodCents applies the PNG IRC non-resident 30% starting band', () => {
  const paye = calculatePngPayeForPeriodCents(200000, 'fortnightly', {
    taxResidency: 'non_resident',
  });
  assert.equal(paye, 63654);
});

test('calculatePngPayeForPeriodCents applies resident dependant rebates', () => {
  const paye = calculatePngPayeForPeriodCents(200000, 'fortnightly', {
    taxResidency: 'resident',
    dependantCount: 3,
  });
  assert.equal(paye, 36538);
});

test('superannuation is optional and omitted for casual or trainee employees', () => {
  assert.deepEqual(calculatePngSuperContributionsCents(100000, false), {
    employerCents: 0,
    employeeCents: 0,
  });
  assert.deepEqual(calculatePngSuperContributionsCents(100000, true), {
    employerCents: 8400,
    employeeCents: 6000,
  });
});

test('calculateAnnualDepreciationCents calculates straight-line and diminishing value capped at depreciable base', () => {
  const slMonthly = calculateAnnualDepreciationCents({
    purchaseCostCents: 1200000,
    residualValueCents: 0,
    usefulLifeYears: 5,
    accumulatedDepCents: 0,
    method: 'straight_line',
    periodsPerYear: 12,
  });
  assert.equal(slMonthly, 20000);

  const dvMonthly = calculateAnnualDepreciationCents({
    purchaseCostCents: 1200000,
    residualValueCents: 100000,
    usefulLifeYears: 5,
    accumulatedDepCents: 0,
    method: 'diminishing_value',
    periodsPerYear: 12,
  });
  // Double declining rate = 2 / 5 = 40% of 12,000 = 4,800/yr => 400/mo = 40000 cents
  assert.equal(dvMonthly, 40000);

  const capped = calculateAnnualDepreciationCents({
    purchaseCostCents: 100000,
    residualValueCents: 10000,
    usefulLifeYears: 5,
    accumulatedDepCents: 89500,
    method: 'straight_line',
    periodsPerYear: 12,
  });
  assert.equal(capped, 500);
});

test('buildLoanSchedule amortizes principal fully down to zero', () => {
  const schedule = buildLoanSchedule({
    principalCents: 1200000,
    interestRateBps: 1200, // 12% p.a.
    months: 12,
    startDate: '2026-01-01',
  });
  assert.equal(schedule.length, 12);
  const totalPrincipal = schedule.reduce((acc, r) => acc + r.principalPortionCents, 0);
  assert.equal(totalPrincipal, 1200000);
  assert.equal(schedule[schedule.length - 1].remainingBalanceCents, 0);
});
