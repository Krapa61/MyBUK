import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { calculateScenario, compareScenarioForecast, parseScenarioAmount, percentChange } from './advisory';

test('scenario amounts parse exactly to cents and reject missing or malformed input', () => {
  assert.equal(parseScenarioAmount('12.3'), 1230);
  assert.equal(parseScenarioAmount('0'), 0);
  assert.equal(parseScenarioAmount('12.05'), 1205);
  for (const input of ['', '-1', '1.234', '1e3', '9007199254740992']) {
    assert.equal(parseScenarioAmount(input), null);
  }
});

test('scenario calculates investment, recurring impact and one, three and five year outcomes', () => {
  const result = calculateScenario({ investment: 100000, installation: 20000, additionalRevenue: 5000, savings: 40000, annualCosts: 10000 });
  assert.equal(result.upfront, 120000);
  assert.equal(result.annualChange, 35000);
  assert.deepEqual(result.outcomes.map((item) => item.cumulativeImpact), [-85000, -15000, 55000]);
});

test('scenario rejects negative and unsafe inputs or arithmetic', () => {
  assert.throws(() => calculateScenario({ investment: -1, installation: 0, additionalRevenue: 0, savings: 0, annualCosts: 0 }));
  assert.throws(() => calculateScenario({ investment: 0, installation: 0, additionalRevenue: 0.1, savings: 0, annualCosts: 0 }));
  assert.throws(() => calculateScenario({ investment: 0, installation: 0, additionalRevenue: Number.MAX_SAFE_INTEGER, savings: 1, annualCosts: 1 }));
  assert.throws(() => calculateScenario({ investment: 0, installation: 0, additionalRevenue: Number.MAX_SAFE_INTEGER, savings: 0, annualCosts: 0 }));
});

test('scenario comparison preserves the historical baseline and adds the recurring change', () => {
  const rows = compareScenarioForecast(
    { year: 2024, income: 1000, expenditure: 500, profit: 500 },
    { year: 2025, income: 2000, expenditure: 750, profit: 1250 },
    100,
    2,
  );
  assert.ok(rows);
  assert.equal(rows[0].profit, 13468.75);
  assert.equal(rows[0].scenarioProfit, 13568.75);
  assert.equal(rows[0].value, 26937.5);
  assert.equal(rows[0].scenarioValue, 27137.5);
  assert.equal(compareScenarioForecast(
    { year: 2024, income: 0, expenditure: 0, profit: 0 },
    { year: 2025, income: 100, expenditure: 0, profit: 100 }, 100, 2,
  ), null);
});

test('percentage comparisons avoid meaningless zero or negative prior baselines', () => {
  assert.equal(percentChange(100, 125), 25);
  assert.equal(percentChange(100, -25), -125);
  assert.equal(percentChange(0, 100), null);
  assert.equal(percentChange(-100, 100), null);
});
