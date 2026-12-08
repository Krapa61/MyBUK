import React, { useEffect, useState } from 'react';
import { getAnnualReportPeriod } from '../lib/reportPeriods';
import { annualPerformance, indicativeValue, projectPerformance, type AnnualPerformance } from '../lib/valuation';
import { mybukApi, type Organization } from '../services/mybukApi';
import { formatMoney } from './Formatters';

export function BusinessValuationView({ org }: { org: Organization }) {
  const latestYear = new Date().getUTCFullYear() - 1;
  const [multiple, setMultiple] = useState('');
  const [data, setData] = useState<{ previous: AnnualPerformance | null; latest: AnnualPerformance | null } | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setData(null);
    setError('');
    setLoading(true);
    const loadYear = async (year: number) => {
      const period = getAnnualReportPeriod(String(year));
      const result = await mybukApi.getStatements(org.id, period.start, period.end);
      return annualPerformance(year, result.statements);
    };
    Promise.all([loadYear(latestYear - 1), loadYear(latestYear)])
      .then(([previous, latest]) => {
        if (active) setData({ previous, latest });
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load financial statements.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [org.id, latestYear]);

  const multiplier = multiple.trim() === '' ? NaN : Number(multiple);
  const validMultiple = Number.isFinite(multiplier) && multiplier > 0;
  const projection = data?.previous && data.latest
    ? projectPerformance(data.previous, data.latest, multiplier)
    : null;
  const money = (amount: number) => formatMoney(amount, org.currency);
  const value = (profit: number) => {
    const estimate = indicativeValue(profit, multiplier);
    return estimate === null ? 'Unavailable' : money(estimate);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">My Business Valuation</h1>
        <p className="text-sm text-gray-400 mt-1">Indicative valuation and historical-trend forecasts for {org.name}</p>
      </div>
      <div className="rounded-xl border border-amber-700 bg-amber-950/30 p-4 text-sm text-amber-200">
        This is not a certified or professional valuation. Profit × your multiple is a simplified estimate, not a market price.
        It does not separately account for assets, liabilities, cash flow, occupancy, risk or market conditions. Review your
        records and obtain professional advice before making decisions.
      </div>
      <div className="rounded-xl border border-gray-700 bg-[#22262c] p-4">
        <label htmlFor="valuation-multiple" className="block text-sm font-medium text-gray-200">Your profit multiple</label>
        <p className="text-xs text-gray-400 mt-1">Enter a positive multiple appropriate to your business; MyBUK does not recommend one.</p>
        <input id="valuation-multiple" type="number" min="0" step="any" value={multiple}
          onChange={(event) => setMultiple(event.target.value)} placeholder="e.g. 3"
          className="mt-3 w-40 rounded-xl border border-gray-700 bg-[#1c1f24] px-3 py-2 text-sm text-white" />
        {multiple !== '' && !validMultiple && <p className="mt-2 text-xs text-red-400">Enter a positive finite multiple.</p>}
      </div>
      {loading && <p className="text-sm text-gray-400">Loading annual financial statements…</p>}
      {error && <p role="alert" className="text-sm text-red-400">Could not load valuation data: {error}</p>}
      {data && (
        <>
          <p className="text-xs text-gray-400">
            Calendar years {latestYear - 1} and {latestYear}; latest completed year is the valuation and forecast baseline,
            not today&apos;s valuation. Income includes other income; expenditure includes tax. A balanced ledger does not
            guarantee complete or accurate records. Confirm both years are complete before relying on these results.
          </p>
          <div className="grid gap-4 md:grid-cols-2">
            {[data.previous, data.latest].map((annual, index) => (
              <div key={index} className="rounded-xl border border-gray-700 bg-[#22262c] p-4 space-y-2 text-sm">
                <h2 className="font-semibold text-white">{index === 0 ? latestYear - 1 : latestYear} actuals</h2>
                {!annual ? <p className="text-amber-300">Unavailable: no period activity or accounting checks failed.</p> : (
                  <>
                    <p className="text-gray-300">Income: {money(annual.income)}</p>
                    <p className="text-gray-300">Expenditure: {money(annual.expenditure)}</p>
                    <p className="text-gray-300">Net profit after tax: {money(annual.profit)}</p>
                    <p className="font-semibold text-amber-300">Indicative value: {validMultiple ? value(annual.profit) : 'Enter a multiple'}</p>
                    {annual.profit <= 0 && <p className="text-xs text-gray-400">Profit-multiple valuation is unavailable for zero or negative profit.</p>}
                  </>
                )}
              </div>
            ))}
          </div>
          <section className="rounded-xl border border-gray-700 bg-[#22262c] p-4 space-y-3">
            <h2 className="font-semibold text-white">Historical-trend projections</h2>
            <p className="text-xs text-gray-400">
              Income and expenditure each grow at their observed one-year rate, compounded from the end of {latestYear}.
              Projected profit is income less expenditure; projected value uses the same multiple. These are illustrative
              trend projections, not predictions or a recommendation. No inflation or future changes are included.
            </p>
            {!projection ? (
              <p className="text-sm text-amber-300">Projections unavailable: two consecutive usable years and non-negative income and expenditure with a usable prior-year baseline are required.</p>
            ) : (
              <>
                <p className="text-xs text-gray-300">Annual change: income {((projection.incomeFactor - 1) * 100).toFixed(1)}%; expenditure {((projection.expenditureFactor - 1) * 100).toFixed(1)}%.</p>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm text-gray-300">
                    <thead className="text-xs text-gray-400"><tr><th className="py-2 pr-4">Horizon</th><th className="pr-4">Income</th><th className="pr-4">Expenditure</th><th className="pr-4">Profit</th><th>Indicative value</th></tr></thead>
                    <tbody>{projection.projections.map((p) => (
                      <tr key={p.years} className="border-t border-gray-700">
                        <td className="py-2 pr-4">{p.years} years ({p.year})</td><td className="pr-4">{money(p.income)}</td>
                        <td className="pr-4">{money(p.expenditure)}</td><td className="pr-4">{money(p.profit)}</td>
                        <td>{!validMultiple ? 'Enter a multiple' : p.value === null ? 'Unavailable' : money(p.value)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
                <p className="text-xs text-gray-400">A value is unavailable when projected profit is not positive or the result exceeds safe calculation limits.</p>
              </>
            )}
          </section>
        </>
      )}
    </div>
  );
}
