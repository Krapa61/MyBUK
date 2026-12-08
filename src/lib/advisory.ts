import { indicativeValue, projectPerformance, type AnnualPerformance } from './valuation';

export type ScenarioInputs = {
  investment: number;
  installation: number;
  additionalRevenue: number;
  savings: number;
  annualCosts: number;
};

export function parseScenarioAmount(raw: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function calculateScenario(inputs: ScenarioInputs) {
  const amounts = Object.values(inputs);
  if (amounts.some((amount) => !Number.isSafeInteger(amount) || amount < 0)) {
    throw new Error('All amounts must be non-negative amounts in whole cents.');
  }
  const upfront = inputs.investment + inputs.installation;
  const annualBenefits = inputs.additionalRevenue + inputs.savings;
  const annualChange = annualBenefits - inputs.annualCosts;
  const outcomes = [1, 3, 5].map((years) => ({
    years,
    cumulativeImpact: annualChange * years - upfront,
  }));
  if (![upfront, annualBenefits, annualChange, ...outcomes.map((item) => item.cumulativeImpact)].every(Number.isSafeInteger)) {
    throw new Error('Scenario amounts are too large to calculate safely.');
  }
  return { upfront, annualChange, outcomes };
}

export function compareScenarioForecast(
  previous: AnnualPerformance,
  latest: AnnualPerformance,
  annualChange: number,
  multiple: number,
) {
  const baseline = projectPerformance(previous, latest, multiple);
  if (!baseline || !Number.isSafeInteger(annualChange)) return null;
  const rows = baseline.projections.map((projection) => {
    const scenarioProfit = projection.profit + annualChange;
    return {
      ...projection,
      scenarioProfit,
      scenarioValue: indicativeValue(scenarioProfit, multiple),
    };
  });
  return rows.every((row) => Number.isSafeInteger(Math.round(row.scenarioProfit))) ? rows : null;
}

export function percentChange(previous: number, current: number): number | null {
  if (previous <= 0 || !Number.isFinite(previous) || !Number.isFinite(current)) return null;
  const result = ((current - previous) / previous) * 100;
  return Number.isFinite(result) ? result : null;
}
