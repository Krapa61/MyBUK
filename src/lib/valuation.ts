import type { FinancialStatementsReport } from '../services/mybukApi';

export type AnnualPerformance = {
  year: number;
  income: number;
  expenditure: number;
  profit: number;
};

export function periodPerformance(start: string, end: string, report: FinancialStatementsReport) {
  if (report.startDate !== start || report.endDate !== end ||
      !report.verified || report.trialBalance.controls.some((control) => control.status === 'fail') ||
      report.trialBalance.totals.periodDebitCents === 0) return null;
  const pnl = report.profitAndLoss;
  const income = pnl.totalRevenueCents + pnl.totalOtherIncomeCents;
  const profit = pnl.netProfitAfterTaxCents;
  const expenditure = income - profit;
  if (![income, profit, expenditure].every(Number.isFinite)) return null;
  return { income, expenditure, profit };
}

export function annualPerformance(year: number, report: FinancialStatementsReport): AnnualPerformance | null {
  const performance = periodPerformance(`${year}-01-01`, `${year}-12-31`, report);
  return performance ? { year, ...performance } : null;
}

export function indicativeValue(profit: number, multiple: number): number | null {
  if (!Number.isFinite(profit) || profit <= 0 || !Number.isFinite(multiple) || multiple <= 0) return null;
  const value = profit * multiple;
  return Number.isSafeInteger(Math.round(value)) ? value : null;
}

function growthFactor(previous: number, current: number): number | null {
  if (previous === 0 && current === 0) return 1;
  if (previous <= 0 || current < 0) return null;
  const factor = current / previous;
  return Number.isFinite(factor) ? factor : null;
}

export function projectPerformance(previous: AnnualPerformance, current: AnnualPerformance, multiple: number) {
  if (current.year !== previous.year + 1) return null;
  const incomeFactor = growthFactor(previous.income, current.income);
  const expenditureFactor = growthFactor(previous.expenditure, current.expenditure);
  if (incomeFactor === null || expenditureFactor === null) return null;
  const projections = [3, 5, 10].map((years) => {
    const income = current.income * incomeFactor ** years;
    const expenditure = current.expenditure * expenditureFactor ** years;
    const profit = income - expenditure;
    return { years, year: current.year + years, income, expenditure, profit, value: indicativeValue(profit, multiple) };
  });
  if (projections.some((p) => ![p.income, p.expenditure, p.profit].every((n) => Number.isSafeInteger(Math.round(n))))) return null;
  return { incomeFactor, expenditureFactor, projections };
}
