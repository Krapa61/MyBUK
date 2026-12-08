import { useEffect, useState } from 'react';
import { mybukApi } from '../services/mybukApi';
import { getAnnualReportPeriod } from './reportPeriods';
import { annualPerformance, type AnnualPerformance } from './valuation';

export function useAnnualPerformance(orgId: number) {
  const latestYear = new Date().getUTCFullYear() - 1;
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
      const result = await mybukApi.getStatements(orgId, period.start, period.end);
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
  }, [orgId, latestYear]);

  return { latestYear, data, error, loading };
}
