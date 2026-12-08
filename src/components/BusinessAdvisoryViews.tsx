import React, { useEffect, useState } from 'react';
import { calculateScenario, compareScenarioForecast, parseScenarioAmount, percentChange, type ScenarioInputs } from '../lib/advisory';
import { getMonthlyReportPeriod } from '../lib/reportPeriods';
import { useAnnualPerformance } from '../lib/useAnnualPerformance';
import { periodPerformance } from '../lib/valuation';
import { mybukApi, type Organization } from '../services/mybukApi';
import { formatMoney } from './Formatters';

type Performance = { income: number; expenditure: number; profit: number };
type Period = { label: string; performance: Performance | null };
const panel = 'rounded-xl border border-gray-700 bg-[#22262c] p-4';

function PerformanceComparison({ title, periods, currency }: { title: string; periods: [Period, Period]; currency: string }) {
  const [previous, current] = periods;
  const metrics = [
    { key: 'income' as const, label: 'Income' },
    { key: 'expenditure' as const, label: 'Expenditure' },
    { key: 'profit' as const, label: 'Net profit after tax' },
  ];
  return (
    <section className={`${panel} space-y-4`}>
      <h2 className="font-semibold text-white">{title}</h2>
      {(!previous.performance || !current.performance) && (
        <p className="text-sm text-amber-300">A period is unavailable because it has no ledger activity or its accounting checks failed. Check that the selected periods contain complete records.</p>
      )}
      <div className="grid gap-4 md:grid-cols-3">
        {metrics.map(({ key, label }) => {
          const before = previous.performance?.[key];
          const after = current.performance?.[key];
          const max = Math.max(Math.abs(before ?? 0), Math.abs(after ?? 0));
          const change = before !== undefined && after !== undefined ? percentChange(before, after) : null;
          return (
            <div key={key} className="rounded-lg bg-[#1c1f24] p-3 text-sm">
              <h3 className="font-medium text-white">{label}</h3>
              {[{ label: previous.label, amount: before }, { label: current.label, amount: after }].map(({ label: period, amount }) => (
                <div key={period} className="mt-3">
                  <div className="flex justify-between gap-2 text-xs text-gray-300"><span>{period}</span><span>{amount === undefined ? 'Unavailable' : formatMoney(amount, currency)}</span></div>
                  {amount !== undefined && <div className="mt-1 h-2 rounded bg-gray-700" aria-hidden="true"><div className={`h-2 rounded ${amount < 0 ? 'bg-rose-400' : 'bg-amber-400'}`} style={{ width: `${max ? Math.abs(amount) / max * 100 : 0}%` }} /></div>}
                </div>
              ))}
              <p className="mt-3 text-xs text-gray-400">Change: {change === null ? 'Unavailable (requires positive prior value)' : `${change >= 0 ? '+' : ''}${change.toFixed(1)}%`}</p>
            </div>
          );
        })}
      </div>
      {previous.performance && current.performance && (() => {
        const revenueChange = percentChange(previous.performance.income, current.performance.income);
        const expenseChange = percentChange(previous.performance.expenditure, current.performance.expenditure);
        return (
          <div className="text-sm text-gray-300 space-y-1">
            {revenueChange !== null && expenseChange !== null && expenseChange > revenueChange &&
              <p>The percentage change in expenditure exceeded the change in income. Review major costs and the completeness of both periods.</p>}
            {current.performance.profit < 0 && <p>The latest period shows a net loss. Review income, expenses and any unusual entries.</p>}
          </div>
        );
      })()}
    </section>
  );
}

export function BusinessPerformanceView({ org, onAskJasper }: { org: Organization; onAskJasper: () => void }) {
  const { latestYear, data, error, loading } = useAnnualPerformance(org.id);
  const [months, setMonths] = useState<[Period, Period] | null>(null);
  const [monthError, setMonthError] = useState('');
  const [monthLoading, setMonthLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const now = new Date();
    const monthKeys = [2, 1].map((offset) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - offset, 1)).toISOString().slice(0, 7));
    setMonths(null);
    setMonthError('');
    setMonthLoading(true);
    Promise.all(monthKeys.map(async (month) => {
      const period = getMonthlyReportPeriod(month);
      const result = await mybukApi.getStatements(org.id, period.start, period.end);
      return { label: month, performance: periodPerformance(period.start, period.end, result.statements) };
    })).then(([previous, latest]) => {
      if (active) setMonths([previous, latest]);
    }).catch((err: unknown) => {
      if (active) setMonthError(err instanceof Error ? err.message : 'Unable to load monthly statements.');
    }).finally(() => {
      if (active) setMonthLoading(false);
    });
    return () => { active = false; };
  }, [org.id]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap justify-between gap-3">
        <div><h1 className="font-display text-2xl font-bold text-white">Business Performance</h1><p className="mt-1 text-sm text-gray-400">Financial trends for {org.name}</p></div>
        <button type="button" onClick={onAskJasper} className="rounded-xl bg-[#f5a623] px-4 py-2 text-sm font-bold text-gray-950">Ask Jasper</button>
      </div>
      <p className="text-sm text-gray-400">These are ledger-based comparisons, not proof that records are complete. Income includes other income; expenditure includes tax. Bars show absolute amounts; red indicates a negative amount. Jasper does not automatically receive the comparison figures.</p>
      {monthLoading && <p className="text-sm text-gray-400">Loading monthly performance…</p>}
      {monthError && <p role="alert" className="text-sm text-red-400">Could not load monthly performance: {monthError}</p>}
      {months && <PerformanceComparison title="Latest completed months" periods={months} currency={org.currency} />}
      {loading && <p className="text-sm text-gray-400">Loading annual performance…</p>}
      {error && <p role="alert" className="text-sm text-red-400">Could not load annual performance: {error}</p>}
      {data && <PerformanceComparison title="Latest completed calendar years" currency={org.currency} periods={[
        { label: String(latestYear - 1), performance: data.previous },
        { label: String(latestYear), performance: data.latest },
      ]} />}
    </div>
  );
}

const scenarioFields: Array<{ key: keyof ScenarioInputs; label: string }> = [
  { key: 'investment', label: 'Initial investment' },
  { key: 'installation', label: 'Installation or other upfront costs' },
  { key: 'additionalRevenue', label: 'Additional annual revenue' },
  { key: 'savings', label: 'Annual expense savings' },
  { key: 'annualCosts', label: 'Additional annual operating costs' },
];

export function BusinessScenariosView({ org }: { org: Organization }) {
  const { latestYear, data, error, loading } = useAnnualPerformance(org.id);
  const [amounts, setAmounts] = useState<Record<keyof ScenarioInputs, string>>({
    investment: '', installation: '', additionalRevenue: '', savings: '', annualCosts: '',
  });
  const [multiple, setMultiple] = useState('');
  const [result, setResult] = useState<ReturnType<typeof calculateScenario> | null>(null);
  const [formError, setFormError] = useState('');
  const parsedMultiple = multiple.trim() === '' ? NaN : Number(multiple);
  const validMultiple = Number.isFinite(parsedMultiple) && parsedMultiple > 0;
  const comparisons = result && data?.previous && data.latest
    ? compareScenarioForecast(data.previous, data.latest, result.annualChange, parsedMultiple)
    : null;

  const updateAmount = (key: keyof ScenarioInputs, value: string) => {
    setAmounts((previous) => ({ ...previous, [key]: value }));
    setResult(null);
    setFormError('');
  };
  const simulate = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = {
      investment: parseScenarioAmount(amounts.investment),
      installation: parseScenarioAmount(amounts.installation),
      additionalRevenue: parseScenarioAmount(amounts.additionalRevenue),
      savings: parseScenarioAmount(amounts.savings),
      annualCosts: parseScenarioAmount(amounts.annualCosts),
    };
    if (parsed.investment === null || parsed.installation === null || parsed.additionalRevenue === null || parsed.savings === null || parsed.annualCosts === null) {
      setResult(null);
      setFormError('Enter every amount as a non-negative number with at most two decimal places. Enter 0 when not applicable.');
      return;
    }
    try {
      setResult(calculateScenario({
        investment: parsed.investment,
        installation: parsed.installation,
        additionalRevenue: parsed.additionalRevenue,
        savings: parsed.savings,
        annualCosts: parsed.annualCosts,
      }));
      setFormError('');
    } catch (err: unknown) {
      setResult(null);
      setFormError(err instanceof Error ? err.message : 'Unable to calculate this scenario.');
    }
  };
  const money = (amount: number) => formatMoney(amount, org.currency);
  return (
    <div className="space-y-6">
      <div><h1 className="font-display text-2xl font-bold text-white">What-If Scenarios</h1><p className="mt-1 text-sm text-gray-400">Explore a solar investment, cost saving or business expansion.</p></div>
      <div className="rounded-xl border border-amber-700 bg-amber-950/30 p-4 text-sm text-amber-200">
        Illustrative only: recurring amounts are constant and start immediately. No tax, financing, depreciation, inflation, discounting or implementation delay is included. This does not save a scenario or post transactions.
      </div>
      <form onSubmit={simulate} className={`${panel} space-y-4`}>
        <p className="text-sm text-gray-300">Enter amounts in {org.currency}; use 0 for amounts that do not apply.</p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {scenarioFields.map(({ key, label }) => (
            <label key={key} className="block text-sm text-gray-300">{label}
              <input type="number" min="0" step="0.01" value={amounts[key]} onChange={(event) => updateAmount(key, event.target.value)}
                className="mt-1 block w-full rounded-xl border border-gray-700 bg-[#1c1f24] px-3 py-2 text-white" />
            </label>
          ))}
        </div>
        <button type="submit" className="rounded-xl bg-[#f5a623] px-4 py-2 text-sm font-bold text-gray-950">Calculate scenario</button>
        {formError && <p role="alert" className="text-sm text-red-400">{formError}</p>}
      </form>
      {result && (
        <>
          <section className={`${panel} space-y-2`}>
            <h2 className="font-semibold text-white">Scenario impact</h2>
            <p className="text-sm text-gray-300">Upfront cost: {money(result.upfront)} · Annual operating change before incremental tax: {money(result.annualChange)}</p>
            <p className="text-xs text-gray-400">Cumulative impact = annual change × years − upfront cost. This is an undiscounted estimate, not accounting profit, cash flow or return on investment.</p>
            <div className="grid gap-3 sm:grid-cols-3">{result.outcomes.map((item) => <div key={item.years} className="rounded-lg bg-[#1c1f24] p-3 text-sm text-gray-300">{item.years} year{item.years === 1 ? '' : 's'}: <strong className="text-white">{money(item.cumulativeImpact)}</strong></div>)}</div>
          </section>
          <section className={`${panel} space-y-3`}>
            <h2 className="font-semibold text-white">Baseline versus scenario forecast</h2>
            <p className="text-xs text-gray-400">The baseline continues the historical trend from the end of {latestYear}; the scenario adds the same annual operating change in each forecast year. Baseline profit is after tax, but no additional tax is modeled for the change. Upfront investment is excluded from profit and valuation; neither valuation accounts for assets, debt or market conditions. Results are not professional valuations.</p>
            <label className="block text-sm text-gray-300">Optional profit multiple for indicative values
              <input type="number" min="0" step="any" value={multiple} onChange={(event) => setMultiple(event.target.value)} placeholder="Enter your own multiple"
                className="mt-1 block w-52 rounded-xl border border-gray-700 bg-[#1c1f24] px-3 py-2 text-white" />
            </label>
            {multiple !== '' && !validMultiple && <p className="text-xs text-red-400">Enter a positive finite multiple.</p>}
            {loading && <p className="text-sm text-gray-400">Loading historical data…</p>}
            {error && <p role="alert" className="text-sm text-red-400">Could not load forecast data: {error}</p>}
            {!loading && !error && !comparisons && <p className="text-sm text-amber-300">Historical forecast unavailable: two consecutive usable years and suitable income and expenditure baselines are required.</p>}
            {comparisons && <div className="overflow-x-auto"><table className="w-full text-left text-sm text-gray-300">
              <thead className="text-xs text-gray-400"><tr><th className="py-2 pr-4">Horizon</th><th className="pr-4">Baseline profit</th><th className="pr-4">Scenario profit</th><th className="pr-4">Baseline value</th><th>Scenario value</th></tr></thead>
              <tbody>{comparisons.map((row) => <tr key={row.years} className="border-t border-gray-700"><td className="py-2 pr-4">{row.years} years ({row.year})</td><td className="pr-4">{money(row.profit)}</td><td className="pr-4">{money(row.scenarioProfit)}</td><td className="pr-4">{!validMultiple ? 'Enter a multiple' : row.value === null ? 'Unavailable' : money(row.value)}</td><td>{!validMultiple ? 'Enter a multiple' : row.scenarioValue === null ? 'Unavailable' : money(row.scenarioValue)}</td></tr>)}</tbody>
            </table></div>}
            <p className="text-xs text-gray-400">Valuations require positive projected profit and results within safe calculation limits.</p>
          </section>
        </>
      )}
    </div>
  );
}
