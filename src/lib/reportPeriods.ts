export function getMonthlyReportPeriod(month: string): { start: string; end: string } {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match || Number(match[1]) < 1000 || Number(match[2]) < 1 || Number(match[2]) > 12) {
    throw new Error('Choose a valid month.');
  }
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const lastDay = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(lastDay).padStart(2, '0')}` };
}

export function getAnnualReportPeriod(year: string): { start: string; end: string } {
  if (!/^\d{4}$/.test(year) || Number(year) < 1000) {
    throw new Error('Enter a valid four-digit year.');
  }
  return { start: `${year}-01-01`, end: `${year}-12-31` };
}
