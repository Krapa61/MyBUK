export type JournalLineInput = {
  accountId: number;
  description?: string;
  debitCents: number;
  creditCents: number;
  taxAmountCents?: number;
  taxCode?: string;
  contactId?: number | null;
};

export type TrialBalanceRow = {
  accountId: number;
  code: string;
  name: string;
  accountType: string;
  subType: string;
  normalBalance: string;
  openingDebitCents: number;
  openingCreditCents: number;
  periodDebitCents: number;
  periodCreditCents: number;
  closingDebitCents: number;
  closingCreditCents: number;
  netBalanceCents: number;
  isSuspense: boolean;
  unusualBalance: boolean;
};

export type TrialBalanceValidationControl = {
  code: string;
  label: string;
  status: 'pass' | 'warn' | 'fail';
  detail: string;
};

export function amountToCents(amount: number | string): number {
  const num = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function centsToAmount(cents: number): number {
  return Math.round(cents) / 100;
}

export function validateJournalLines(lines: JournalLineInput[]): {
  valid: boolean;
  error?: string;
  totalDebitCents: number;
  totalCreditCents: number;
} {
  if (!Array.isArray(lines) || lines.length < 2) {
    return {
      valid: false,
      error: 'A double-entry journal must contain at least two lines.',
      totalDebitCents: 0,
      totalCreditCents: 0,
    };
  }

  let totalDebitCents = 0;
  let totalCreditCents = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const debit = Math.trunc(Number(line.debitCents) || 0);
    const credit = Math.trunc(Number(line.creditCents) || 0);

    if (!Number.isInteger(line.accountId) || line.accountId <= 0) {
      return {
        valid: false,
        error: `Line ${i + 1} is missing a valid Chart of Accounts selection.`,
        totalDebitCents: 0,
        totalCreditCents: 0,
      };
    }
    if (debit < 0 || credit < 0) {
      return {
        valid: false,
        error: `Line ${i + 1} contains negative debit or credit amounts.`,
        totalDebitCents: 0,
        totalCreditCents: 0,
      };
    }
    if (debit > 0 && credit > 0) {
      return {
        valid: false,
        error: `Line ${i + 1} cannot have both a debit and a credit amount.`,
        totalDebitCents: 0,
        totalCreditCents: 0,
      };
    }
    if (debit === 0 && credit === 0) {
      return {
        valid: false,
        error: `Line ${i + 1} must have either a positive debit or positive credit amount.`,
        totalDebitCents: 0,
        totalCreditCents: 0,
      };
    }
    totalDebitCents += debit;
    totalCreditCents += credit;
  }

  if (totalDebitCents <= 0) {
    return {
      valid: false,
      error: 'Journal total must be greater than zero.',
      totalDebitCents,
      totalCreditCents,
    };
  }

  if (totalDebitCents !== totalCreditCents) {
    return {
      valid: false,
      error: `Journal is out of balance: Total Debits (${(totalDebitCents / 100).toFixed(2)}) do not equal Total Credits (${(totalCreditCents / 100).toFixed(2)}). Difference: ${((totalDebitCents - totalCreditCents) / 100).toFixed(2)}.`,
      totalDebitCents,
      totalCreditCents,
    };
  }

  return { valid: true, totalDebitCents, totalCreditCents };
}

export function calculatePngPayeForPeriodCents(
  grossPeriodCents: number,
  frequency: 'weekly' | 'fortnightly' | 'monthly',
  options?: {
    taxResidency?: 'resident' | 'non_resident';
    dependantCount?: number;
  }
): number {
  const periodsPerYear = frequency === 'weekly' ? 52 : frequency === 'monthly' ? 12 : 26;
  const annualPgk = (grossPeriodCents / 100) * periodsPerYear;
  let annualTaxPgk = 0;

  if (options?.taxResidency === 'non_resident') {
    annualTaxPgk =
      annualPgk <= 33000
        ? annualPgk * 0.30
        : annualPgk <= 70000
          ? 9900 + (annualPgk - 33000) * 0.35
          : annualPgk <= 250000
            ? 22850 + (annualPgk - 70000) * 0.40
            : 94850 + (annualPgk - 250000) * 0.42;
  } else if (annualPgk <= 20000) {
    annualTaxPgk = 0;
  } else if (annualPgk <= 33000) {
    annualTaxPgk = (annualPgk - 20000) * 0.30;
  } else if (annualPgk <= 70000) {
    annualTaxPgk = 3900 + (annualPgk - 33000) * 0.35;
  } else if (annualPgk <= 250000) {
    annualTaxPgk = 16850 + (annualPgk - 70000) * 0.40;
  } else {
    annualTaxPgk = 88850 + (annualPgk - 250000) * 0.42;
  }

  if (options?.taxResidency !== 'non_resident') {
    const dependantCount = Math.max(0, Math.min(3, Math.trunc(options?.dependantCount ?? 0)));
    if (dependantCount >= 1) {
      const firstRebate = Math.min(450, annualTaxPgk * 0.15);
      const secondRebate = dependantCount >= 2 ? Math.min(300, annualTaxPgk * 0.10) : 0;
      const thirdRebate = dependantCount >= 3 ? Math.min(300, annualTaxPgk * 0.10) : 0;
      annualTaxPgk = Math.max(0, annualTaxPgk - firstRebate - secondRebate - thirdRebate);
    }
  }

  return Math.max(0, Math.round((annualTaxPgk / periodsPerYear) * 100));
}

export function calculatePngSuperContributionsCents(
  grossPeriodCents: number,
  contributing: boolean
): { employerCents: number; employeeCents: number } {
  if (!contributing) {
    return { employerCents: 0, employeeCents: 0 };
  }

  return {
    employerCents: Math.round((grossPeriodCents * 840) / 10000),
    employeeCents: Math.round((grossPeriodCents * 600) / 10000),
  };
}

export function calculateAnnualDepreciationCents(params: {
  purchaseCostCents: number;
  residualValueCents: number;
  usefulLifeYears: number;
  accumulatedDepCents: number;
  method: 'straight_line' | 'diminishing_value' | 'none';
  periodsPerYear?: number;
}): number {
  const {
    purchaseCostCents,
    residualValueCents,
    usefulLifeYears,
    accumulatedDepCents,
    method,
    periodsPerYear = 12,
  } = params;
  if (method === 'none' || usefulLifeYears <= 0) return 0;
  const depreciableCap = Math.max(0, purchaseCostCents - residualValueCents - accumulatedDepCents);
  if (depreciableCap <= 0) return 0;

  let annualDep = 0;
  if (method === 'straight_line') {
    annualDep = Math.round((purchaseCostCents - residualValueCents) / usefulLifeYears);
  } else {
    const nbv = Math.max(0, purchaseCostCents - accumulatedDepCents);
    const rate = Math.min(1, 2 / usefulLifeYears);
    annualDep = Math.round(nbv * rate);
  }

  const periodDep = Math.round(annualDep / periodsPerYear);
  return Math.min(depreciableCap, Math.max(0, periodDep));
}

export function buildLoanSchedule(params: {
  principalCents: number;
  interestRateBps: number;
  months: number;
  startDate: string;
}) {
  const { principalCents, interestRateBps, months, startDate } = params;
  const count = Math.max(1, Math.min(360, months));
  const monthlyRate = interestRateBps / 10000 / 12;
  let paymentCents = 0;

  if (monthlyRate === 0) {
    paymentCents = Math.round(principalCents / count);
  } else {
    const factor = Math.pow(1 + monthlyRate, count);
    paymentCents = Math.round((principalCents * (monthlyRate * factor)) / (factor - 1));
  }

  const start = new Date(`${startDate}T00:00:00Z`);
  let balance = principalCents;
  const schedule: Array<{
    installment: number;
    dueDate: string;
    paymentCents: number;
    principalPortionCents: number;
    interestPortionCents: number;
    remainingBalanceCents: number;
  }> = [];

  for (let i = 1; i <= count && balance > 0; i++) {
    const d = new Date(start);
    d.setUTCMonth(d.getUTCMonth() + i);
    const interest = Math.round(balance * monthlyRate);
    let principal = paymentCents - interest;
    if (principal > balance || i === count) {
      principal = balance;
    }
    const actualPayment = principal + interest;
    balance = Math.max(0, balance - principal);
    schedule.push({
      installment: i,
      dueDate: d.toISOString().slice(0, 10),
      paymentCents: actualPayment,
      principalPortionCents: principal,
      interestPortionCents: interest,
      remainingBalanceCents: balance,
    });
  }

  return schedule;
}

export const DEFAULT_COA_TEMPLATE = [
  { code: '1000', name: 'Cash on Hand', accountType: 'asset', subType: 'cash_bank', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '1010', name: 'Operating Bank Account', accountType: 'asset', subType: 'cash_bank', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '1100', name: 'Accounts Receivable', accountType: 'asset', subType: 'accounts_receivable', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '1200', name: 'Inventory', accountType: 'asset', subType: 'inventory', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '1300', name: 'GST Input Tax Credit', accountType: 'asset', subType: 'current_asset', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '1500', name: 'Property, Plant & Equipment', accountType: 'asset', subType: 'fixed_asset', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '1510', name: 'Accumulated Depreciation', accountType: 'asset', subType: 'accumulated_depreciation', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '2000', name: 'Accounts Payable', accountType: 'liability', subType: 'accounts_payable', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '2100', name: 'GST Output Tax Payable', accountType: 'liability', subType: 'tax_liability', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '2200', name: 'PAYE Salary & Wages Tax Payable', accountType: 'liability', subType: 'payroll_liability', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '2210', name: 'Superannuation Payable (NASFUND)', accountType: 'liability', subType: 'payroll_liability', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '2300', name: 'Loans & Borrowings', accountType: 'liability', subType: 'loan', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '2400', name: 'Accrued Expenses & Clearing', accountType: 'liability', subType: 'suspense', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '2500', name: 'Corporate Income Tax Payable', accountType: 'liability', subType: 'tax_liability', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '3000', name: 'Owner / Share Capital', accountType: 'equity', subType: 'owner_equity', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '3100', name: 'Retained Earnings', accountType: 'equity', subType: 'retained_earnings', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '3200', name: 'Owner Drawings / Dividends', accountType: 'equity', subType: 'owner_equity', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '3900', name: 'Opening Balance / Suspense Account', accountType: 'equity', subType: 'suspense', normalBalance: 'credit', taxCode: 'NONE', isSystem: true },
  { code: '4000', name: 'Sales & Service Revenue', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: true },
  { code: '4100', name: 'Rental & Contract Income', accountType: 'revenue', subType: 'operating_revenue', normalBalance: 'credit', taxCode: 'GST_10', isSystem: false },
  { code: '4200', name: 'Commission, Interest & Other Income', accountType: 'revenue', subType: 'other_income', normalBalance: 'credit', taxCode: 'NONE', isSystem: false },
  { code: '5000', name: 'Cost of Goods Sold', accountType: 'cogs', subType: 'cogs', normalBalance: 'debit', taxCode: 'GST_10', isSystem: true },
  { code: '6000', name: 'Salaries & Wages', accountType: 'expense', subType: 'payroll_expense', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '6010', name: 'Employer Superannuation', accountType: 'expense', subType: 'payroll_expense', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '6100', name: 'Rent & Premises Expenses', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6200', name: 'Utilities, Power & Water', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6300', name: 'Telephone & Internet', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6400', name: 'Fuel, Transport & Travel', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6500', name: 'Office Supplies & Printing', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6600', name: 'Repairs & Maintenance', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6700', name: 'Insurance & Professional Fees', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6800', name: 'Marketing & Advertising', accountType: 'expense', subType: 'operating_expense', normalBalance: 'debit', taxCode: 'GST_10', isSystem: false },
  { code: '6900', name: 'Bank Charges & Finance Costs', accountType: 'expense', subType: 'finance_cost', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '6950', name: 'Depreciation Expense', accountType: 'expense', subType: 'depreciation', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
  { code: '6990', name: 'Corporate Income Tax Expense', accountType: 'expense', subType: 'tax_expense', normalBalance: 'debit', taxCode: 'NONE', isSystem: true },
] as const;

export function buildDefaultTaxConfigs(organizationId: number, gstRegistered: boolean) {
  return [
    {
      organizationId,
      taxType: 'gst',
      name: 'PNG Goods & Services Tax (GST)',
      rateBps: 1000,
      thresholdCents: 25000000,
      authority: 'IRC Papua New Guinea',
      isActive: gstRegistered,
      notes: 'Standard 10% GST rate under PNG Goods and Services Tax Act (PGK 250,000 annual turnover threshold).',
    },
    {
      organizationId,
      taxType: 'corporate_income_tax',
      name: 'PNG Resident Corporate Income Tax',
      rateBps: 3000,
      thresholdCents: 0,
      authority: 'IRC Papua New Guinea',
      isActive: true,
      notes: 'Standard 30% resident company tax rate under PNG Income Tax Act.',
    },
    {
      organizationId,
      taxType: 'paye',
      name: 'Salary & Wages Tax (PAYE)',
      rateBps: 0,
      thresholdCents: 2000000,
      authority: 'IRC Papua New Guinea',
      isActive: true,
      notes: 'Progressive resident tax-free threshold PGK 20,000 p.a.; 30%-42% marginal brackets.',
    },
    {
      organizationId,
      taxType: 'withholding_tax',
      name: 'Business Payments / Non-Resident Withholding Tax',
      rateBps: 1000,
      thresholdCents: 0,
      authority: 'IRC Papua New Guinea',
      isActive: true,
      notes: 'Configurable withholding tax for eligible contractor and cross-border payments.',
    },
  ];
}

export function buildDefaultPeriods(organizationId: number, year = new Date().getUTCFullYear()) {
  const periods = [];
  for (let m = 1; m <= 12; m++) {
    const start = `${year}-${String(m).padStart(2, '0')}-01`;
    const lastDay = new Date(Date.UTC(year, m, 0)).getUTCDate();
    const end = `${year}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
    const label = new Date(Date.UTC(year, m - 1, 1)).toLocaleString('en-US', {
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    });
    periods.push({
      organizationId,
      name: label,
      startDate: start,
      endDate: end,
      status: 'open' as const,
      notes: '',
    });
  }
  return periods;
}

export function computeTrialBalanceFromRecords(params: {
  accounts: any[];
  postedJournals: any[];
  allLines: any[];
  startDate?: string;
  endDate?: string;
}) {
  const year = new Date().getUTCFullYear();
  const startDate = params.startDate || `${year}-01-01`;
  const endDate = params.endDate || `${year}-12-31`;

  const accounts = [...params.accounts].sort((a, b) => String(a.code).localeCompare(String(b.code)));
  const postedJournals = params.postedJournals.filter((j) => j.status === 'posted' || j.status === 'reversed');
  const journalById = new Map(postedJournals.map((j) => [j.id, j]));
  const prePeriodMap = new Map<number, { debit: number; credit: number }>();
  const periodMap = new Map<number, { debit: number; credit: number }>();

  let journalMismatchCount = 0;
  const journalSumMap = new Map<number, { d: number; c: number }>();
  const accountIdSet = new Set(accounts.map((a) => a.id));
  let orphanAccountLineCount = 0;

  for (const line of params.allLines) {
    const j = journalById.get(line.journalId);
    if (!j) continue;
    if (!accountIdSet.has(line.accountId)) {
      orphanAccountLineCount++;
    }

    const jAgg = journalSumMap.get(j.id) || { d: 0, c: 0 };
    jAgg.d += Number(line.debitCents) || 0;
    jAgg.c += Number(line.creditCents) || 0;
    journalSumMap.set(j.id, jAgg);

    if (j.entryDate < startDate) {
      const cur = prePeriodMap.get(line.accountId) || { debit: 0, credit: 0 };
      cur.debit += Number(line.debitCents) || 0;
      cur.credit += Number(line.creditCents) || 0;
      prePeriodMap.set(line.accountId, cur);
    } else if (j.entryDate >= startDate && j.entryDate <= endDate) {
      const cur = periodMap.get(line.accountId) || { debit: 0, credit: 0 };
      cur.debit += Number(line.debitCents) || 0;
      cur.credit += Number(line.creditCents) || 0;
      periodMap.set(line.accountId, cur);
    }
  }

  for (const agg of journalSumMap.values()) {
    if (agg.d !== agg.c) journalMismatchCount++;
  }

  let totalOpeningDebitCents = 0;
  let totalOpeningCreditCents = 0;
  let totalPeriodDebitCents = 0;
  let totalPeriodCreditCents = 0;
  let totalClosingDebitCents = 0;
  let totalClosingCreditCents = 0;
  let suspenseNonZeroCount = 0;
  let unusualBalanceCount = 0;
  let movementConsistencyErrors = 0;

  const rows: TrialBalanceRow[] = accounts.map((acc) => {
    const pre = prePeriodMap.get(acc.id) || { debit: 0, credit: 0 };
    const per = periodMap.get(acc.id) || { debit: 0, credit: 0 };

    const rawOpenNet =
      Number(acc.openingDebitCents || 0) -
      Number(acc.openingCreditCents || 0) +
      pre.debit -
      pre.credit;
    const openingDebitCents = rawOpenNet > 0 ? rawOpenNet : 0;
    const openingCreditCents = rawOpenNet < 0 ? -rawOpenNet : 0;

    const periodDebitCents = per.debit;
    const periodCreditCents = per.credit;

    const closingNet = rawOpenNet + periodDebitCents - periodCreditCents;
    const closingDebitCents = closingNet > 0 ? closingNet : 0;
    const closingCreditCents = closingNet < 0 ? -closingNet : 0;

    if (openingDebitCents - openingCreditCents + periodDebitCents - periodCreditCents !== closingDebitCents - closingCreditCents) {
      movementConsistencyErrors++;
    }

    const isSuspense = acc.subType === 'suspense' || acc.code === '3900' || acc.code === '2400';
    if (isSuspense && closingNet !== 0) suspenseNonZeroCount++;

    const unusualBalance =
      (acc.normalBalance === 'debit' && closingCreditCents > 0) ||
      (acc.normalBalance === 'credit' && closingDebitCents > 0);
    if (unusualBalance) unusualBalanceCount++;

    totalOpeningDebitCents += openingDebitCents;
    totalOpeningCreditCents += openingCreditCents;
    totalPeriodDebitCents += periodDebitCents;
    totalPeriodCreditCents += periodCreditCents;
    totalClosingDebitCents += closingDebitCents;
    totalClosingCreditCents += closingCreditCents;

    return {
      accountId: acc.id,
      code: acc.code,
      name: acc.name,
      accountType: acc.accountType,
      subType: acc.subType,
      normalBalance: acc.normalBalance,
      openingDebitCents,
      openingCreditCents,
      periodDebitCents,
      periodCreditCents,
      closingDebitCents,
      closingCreditCents,
      netBalanceCents: closingNet,
      isSuspense,
      unusualBalance,
    };
  });

  const refCounts = new Map<string, number>();
  for (const j of postedJournals) {
    if (j.reference && j.entryType !== 'reversing') {
      const k = `${j.sourceModule}:${j.reference}`;
      refCounts.set(k, (refCounts.get(k) || 0) + 1);
    }
  }
  const duplicateRefs = Array.from(refCounts.values()).filter((c) => c > 1).length;

  const closingDiff = totalClosingDebitCents - totalClosingCreditCents;
  const openingDiff = totalOpeningDebitCents - totalOpeningCreditCents;
  const periodDiff = totalPeriodDebitCents - totalPeriodCreditCents;

  const controls: TrialBalanceValidationControl[] = [
    {
      code: 'TB_CLOSING_BALANCE',
      label: 'Closing Debits Equal Credits',
      status: closingDiff === 0 ? 'pass' : 'fail',
      detail:
        closingDiff === 0
          ? `Balanced (${(totalClosingDebitCents / 100).toFixed(2)})`
          : `Out of balance by ${(closingDiff / 100).toFixed(2)}`,
    },
    {
      code: 'TB_OPENING_BALANCE',
      label: 'Opening Balances Balanced',
      status: openingDiff === 0 ? 'pass' : 'fail',
      detail:
        openingDiff === 0
          ? `Opening debits equal credits (${(totalOpeningDebitCents / 100).toFixed(2)})`
          : `Opening imbalance of ${(openingDiff / 100).toFixed(2)} — adjust Opening Balance Equity`,
    },
    {
      code: 'TB_PERIOD_MOVEMENT',
      label: 'Period Movements Balanced',
      status: periodDiff === 0 ? 'pass' : 'fail',
      detail:
        periodDiff === 0
          ? `Period debits equal credits (${(totalPeriodDebitCents / 100).toFixed(2)})`
          : `Period imbalance of ${(periodDiff / 100).toFixed(2)}`,
    },
    {
      code: 'JOURNAL_INTEGRITY',
      label: 'Every Posted Journal Balanced',
      status: journalMismatchCount === 0 ? 'pass' : 'fail',
      detail:
        journalMismatchCount === 0
          ? `${postedJournals.length} posted journal(s) verified`
          : `${journalMismatchCount} journal(s) contain unbalanced lines`,
    },
    {
      code: 'CLASSIFICATION_VALIDITY',
      label: 'Valid Account Classifications',
      status: orphanAccountLineCount === 0 ? 'pass' : 'fail',
      detail:
        orphanAccountLineCount === 0
          ? 'All lines map to active Chart of Accounts codes'
          : `${orphanAccountLineCount} ledger line(s) missing valid account classification`,
    },
    {
      code: 'LEDGER_RECONCILIATION',
      label: 'Ledger-to-Trial-Balance Agreement',
      status: movementConsistencyErrors === 0 ? 'pass' : 'fail',
      detail:
        movementConsistencyErrors === 0
          ? 'All closing balances reconcile mathematically to Opening + Period'
          : `${movementConsistencyErrors} account reconciliation discrepancy found`,
    },
    {
      code: 'DUPLICATE_PREVENTION',
      label: 'Duplicate Reference Check',
      status: duplicateRefs === 0 ? 'pass' : 'warn',
      detail:
        duplicateRefs === 0
          ? 'No duplicate source references detected'
          : `${duplicateRefs} repeated reference(s) found — review for duplicates`,
    },
    {
      code: 'SUSPENSE_CLEARING',
      label: 'Suspense & Clearing Accounts',
      status: suspenseNonZeroCount === 0 ? 'pass' : 'warn',
      detail:
        suspenseNonZeroCount === 0
          ? 'All suspense and clearing accounts have zero balance'
          : `${suspenseNonZeroCount} suspense/clearing account(s) hold non-zero balances`,
    },
    {
      code: 'UNUSUAL_BALANCES',
      label: 'Abnormal Balance Direction Check',
      status: unusualBalanceCount === 0 ? 'pass' : 'warn',
      detail:
        unusualBalanceCount === 0
          ? 'No contra-normal account balances detected'
          : `${unusualBalanceCount} account(s) carry a balance opposite to their normal side`,
    },
    {
      code: 'REPORTING_GATE',
      label: 'Financial Statement Readiness',
      status:
        closingDiff === 0 &&
        openingDiff === 0 &&
        journalMismatchCount === 0 &&
        orphanAccountLineCount === 0
          ? 'pass'
          : 'fail',
      detail:
        closingDiff === 0 && openingDiff === 0 && journalMismatchCount === 0
          ? 'Trial Balance validated for Profit & Loss, Balance Sheet, and Cash Flow generation'
          : 'Statements blocked from verified status until Trial Balance errors are resolved',
    },
  ];

  const isBalanced =
    closingDiff === 0 &&
    openingDiff === 0 &&
    periodDiff === 0 &&
    journalMismatchCount === 0 &&
    orphanAccountLineCount === 0;

  return {
    startDate,
    endDate,
    isBalanced,
    differenceCents: closingDiff,
    journalCount: postedJournals.length,
    totals: {
      openingDebitCents: totalOpeningDebitCents,
      openingCreditCents: totalOpeningCreditCents,
      periodDebitCents: totalPeriodDebitCents,
      periodCreditCents: totalPeriodCreditCents,
      closingDebitCents: totalClosingDebitCents,
      closingCreditCents: totalClosingCreditCents,
    },
    controls,
    rows,
  };
}

export function computeFinancialStatementsFromTb(tb: ReturnType<typeof computeTrialBalanceFromRecords>) {
  const rows = tb.rows;

  const creditNormalBalance = (r: TrialBalanceRow) => r.closingCreditCents - r.closingDebitCents;
  const debitNormalBalance = (r: TrialBalanceRow) => r.closingDebitCents - r.closingCreditCents;
  const periodCreditMove = (r: TrialBalanceRow) => r.periodCreditCents - r.periodDebitCents;
  const periodDebitMove = (r: TrialBalanceRow) => r.periodDebitCents - r.periodCreditCents;

  const revenueItems = rows
    .filter((r) => r.accountType === 'revenue' && r.subType !== 'other_income')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodCreditMove(r) }));
  const otherIncomeItems = rows
    .filter((r) => r.accountType === 'revenue' && r.subType === 'other_income')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodCreditMove(r) }));
  const cogsItems = rows
    .filter((r) => r.accountType === 'cogs')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodDebitMove(r) }));
  const operatingExpenseItems = rows
    .filter((r) => r.accountType === 'expense' && !['payroll_expense', 'depreciation', 'finance_cost', 'tax_expense'].includes(r.subType))
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodDebitMove(r) }));
  const employeeExpenseItems = rows
    .filter((r) => r.accountType === 'expense' && r.subType === 'payroll_expense')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodDebitMove(r) }));
  const depreciationItems = rows
    .filter((r) => r.accountType === 'expense' && r.subType === 'depreciation')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodDebitMove(r) }));
  const financeCostItems = rows
    .filter((r) => r.accountType === 'expense' && r.subType === 'finance_cost')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodDebitMove(r) }));
  const taxExpenseItems = rows
    .filter((r) => r.accountType === 'expense' && r.subType === 'tax_expense')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, amountCents: periodDebitMove(r) }));

  const sum = (arr: Array<{ amountCents: number }>) => arr.reduce((a, b) => a + b.amountCents, 0);

  const totalRevenueCents = sum(revenueItems);
  const totalCogsCents = sum(cogsItems);
  const grossProfitCents = totalRevenueCents - totalCogsCents;
  const totalOtherIncomeCents = sum(otherIncomeItems);
  const totalOperatingExpensesCents = sum(operatingExpenseItems);
  const totalEmployeeExpensesCents = sum(employeeExpenseItems);
  const totalDepreciationCents = sum(depreciationItems);
  const totalFinanceCostsCents = sum(financeCostItems);
  const profitBeforeTaxCents =
    grossProfitCents +
    totalOtherIncomeCents -
    totalOperatingExpensesCents -
    totalEmployeeExpensesCents -
    totalDepreciationCents -
    totalFinanceCostsCents;
  const totalTaxExpenseCents = sum(taxExpenseItems);
  const netProfitAfterTaxCents = profitBeforeTaxCents - totalTaxExpenseCents;

  const cumulativeRevenue = rows
    .filter((r) => r.accountType === 'revenue')
    .reduce((acc, r) => acc + creditNormalBalance(r), 0);
  const cumulativeExpenses = rows
    .filter((r) => r.accountType === 'cogs' || r.accountType === 'expense')
    .reduce((acc, r) => acc + debitNormalBalance(r), 0);
  const currentYearEarningsCents = cumulativeRevenue - cumulativeExpenses;

  const currentAssetItems = rows
    .filter((r) => r.accountType === 'asset' && !['fixed_asset', 'accumulated_depreciation'].includes(r.subType))
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, subType: r.subType, amountCents: debitNormalBalance(r) }));
  const nonCurrentAssetItems = rows
    .filter((r) => r.accountType === 'asset' && ['fixed_asset', 'accumulated_depreciation'].includes(r.subType))
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, subType: r.subType, amountCents: debitNormalBalance(r) }));

  const currentLiabilityItems = rows
    .filter((r) => r.accountType === 'liability' && r.subType !== 'non_current_liability' && r.subType !== 'loan')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, subType: r.subType, amountCents: creditNormalBalance(r) }));
  const nonCurrentLiabilityItems = rows
    .filter((r) => r.accountType === 'liability' && (r.subType === 'non_current_liability' || r.subType === 'loan'))
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, subType: r.subType, amountCents: creditNormalBalance(r) }));

  const equityItems = rows
    .filter((r) => r.accountType === 'equity')
    .map((r) => ({ accountId: r.accountId, code: r.code, name: r.name, subType: r.subType, amountCents: creditNormalBalance(r) }));

  const totalCurrentAssetsCents = sum(currentAssetItems);
  const totalNonCurrentAssetsCents = sum(nonCurrentAssetItems);
  const totalAssetsCents = totalCurrentAssetsCents + totalNonCurrentAssetsCents;

  const totalCurrentLiabilitiesCents = sum(currentLiabilityItems);
  const totalNonCurrentLiabilitiesCents = sum(nonCurrentLiabilityItems);
  const totalLiabilitiesCents = totalCurrentLiabilitiesCents + totalNonCurrentLiabilitiesCents;

  const totalBaseEquityCents = sum(equityItems);
  const totalEquityCents = totalBaseEquityCents + currentYearEarningsCents;
  const liabilitiesPlusEquityCents = totalLiabilitiesCents + totalEquityCents;
  const balanceSheetDiffCents = totalAssetsCents - liabilitiesPlusEquityCents;

  const cashRows = rows.filter((r) => r.subType === 'cash_bank');
  const openingCashCents = cashRows.reduce(
    (acc, r) => acc + (r.openingDebitCents - r.openingCreditCents),
    0
  );
  const closingCashCents = cashRows.reduce(
    (acc, r) => acc + (r.closingDebitCents - r.closingCreditCents),
    0
  );
  const netCashMovementCents = closingCashCents - openingCashCents;

  const changeInAr = rows
    .filter((r) => r.subType === 'accounts_receivable')
    .reduce((acc, r) => acc + (r.periodDebitCents - r.periodCreditCents), 0);
  const changeInInventory = rows
    .filter((r) => r.subType === 'inventory')
    .reduce((acc, r) => acc + (r.periodDebitCents - r.periodCreditCents), 0);
  const changeInAp = rows
    .filter((r) => r.subType === 'accounts_payable' || r.subType === 'tax_liability' || r.subType === 'payroll_liability' || r.subType === 'suspense')
    .reduce((acc, r) => acc + (r.periodCreditCents - r.periodDebitCents), 0);
  const changeInOtherCurrentAssets = rows
    .filter((r) => r.accountType === 'asset' && r.subType === 'current_asset')
    .reduce((acc, r) => acc + (r.periodDebitCents - r.periodCreditCents), 0);

  const operatingCashFlowCents =
    netProfitAfterTaxCents +
    totalDepreciationCents -
    changeInAr -
    changeInInventory -
    changeInOtherCurrentAssets +
    changeInAp;

  const investingCashFlowCents = -rows
    .filter((r) => r.subType === 'fixed_asset')
    .reduce((acc, r) => acc + (r.periodDebitCents - r.periodCreditCents), 0);

  const financingCashFlowCents =
    rows
      .filter((r) => r.subType === 'loan' || r.subType === 'non_current_liability')
      .reduce((acc, r) => acc + (r.periodCreditCents - r.periodDebitCents), 0) +
    rows
      .filter((r) => r.accountType === 'equity')
      .reduce((acc, r) => acc + (r.periodCreditCents - r.periodDebitCents), 0);

  const cashAccountIds = new Set(cashRows.map((c) => c.accountId));
  let cashInflowsCents = 0;
  let cashOutflowsCents = 0;
  for (const r of cashRows) {
    cashInflowsCents += r.periodDebitCents;
    cashOutflowsCents += r.periodCreditCents;
  }

  return {
    verified: tb.isBalanced && balanceSheetDiffCents === 0,
    startDate: tb.startDate,
    endDate: tb.endDate,
    trialBalance: tb,
    profitAndLoss: {
      revenueItems,
      otherIncomeItems,
      cogsItems,
      operatingExpenseItems,
      employeeExpenseItems,
      depreciationItems,
      financeCostItems,
      taxExpenseItems,
      totalRevenueCents,
      totalCogsCents,
      grossProfitCents,
      totalOtherIncomeCents,
      totalOperatingExpensesCents,
      totalEmployeeExpensesCents,
      totalDepreciationCents,
      totalFinanceCostsCents,
      profitBeforeTaxCents,
      totalTaxExpenseCents,
      netProfitAfterTaxCents,
    },
    balanceSheet: {
      balanced: balanceSheetDiffCents === 0,
      differenceCents: balanceSheetDiffCents,
      currentAssetItems,
      nonCurrentAssetItems,
      currentLiabilityItems,
      nonCurrentLiabilityItems,
      equityItems,
      currentYearEarningsCents,
      totalCurrentAssetsCents,
      totalNonCurrentAssetsCents,
      totalAssetsCents,
      totalCurrentLiabilitiesCents,
      totalNonCurrentLiabilitiesCents,
      totalLiabilitiesCents,
      totalEquityCents,
      liabilitiesPlusEquityCents,
    },
    cashFlow: {
      cashAccountIds: Array.from(cashAccountIds),
      openingCashCents,
      cashInflowsCents,
      cashOutflowsCents,
      operatingCashFlowCents,
      investingCashFlowCents,
      financingCashFlowCents,
      netCashMovementCents,
      closingCashCents,
      reconciledToLedger:
        operatingCashFlowCents + investingCashFlowCents + financingCashFlowCents ===
        netCashMovementCents,
    },
  };
}

export function computeAgeingReportFromInvoices(
  invoiceRows: any[],
  direction: 'sales' | 'purchase'
) {
  const activeStatuses = new Set(['approved', 'sent', 'partially_paid', 'overdue']);
  const rows = invoiceRows
    .filter((inv) => inv.direction === direction && activeStatuses.has(inv.status))
    .sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate)));

  const todayMs = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
  const buckets = {
    currentCents: 0,
    days1to30Cents: 0,
    days31to60Cents: 0,
    days61to90Cents: 0,
    days90PlusCents: 0,
    totalOutstandingCents: 0,
  };

  const items = rows
    .map((inv) => {
      const outstandingCents = Math.max(0, Number(inv.totalCents) - Number(inv.paidCents));
      if (outstandingCents <= 0) return null;
      const dueMs = new Date(`${inv.dueDate}T00:00:00Z`).getTime();
      const daysOverdue = Math.floor((todayMs - dueMs) / (24 * 60 * 60 * 1000));
      let bucket = 'current';
      if (daysOverdue <= 0) {
        buckets.currentCents += outstandingCents;
      } else if (daysOverdue <= 30) {
        bucket = '1-30';
        buckets.days1to30Cents += outstandingCents;
      } else if (daysOverdue <= 60) {
        bucket = '31-60';
        buckets.days31to60Cents += outstandingCents;
      } else if (daysOverdue <= 90) {
        bucket = '61-90';
        buckets.days61to90Cents += outstandingCents;
      } else {
        bucket = '90+';
        buckets.days90PlusCents += outstandingCents;
      }
      buckets.totalOutstandingCents += outstandingCents;
      return {
        invoiceId: inv.id,
        invoiceNumber: inv.invoiceNumber,
        contactName: inv.contactName,
        issueDate: inv.issueDate,
        dueDate: inv.dueDate,
        daysOverdue: Math.max(0, daysOverdue),
        bucket,
        outstandingCents,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return { buckets, items };
}

export function buildForecastFromStatements(
  st: ReturnType<typeof computeFinancialStatementsFromTb>,
  arAgeing: ReturnType<typeof computeAgeingReportFromInvoices>,
  apAgeing: ReturnType<typeof computeAgeingReportFromInvoices>
) {
  const monthsElapsed = Math.max(1, new Date().getUTCMonth() + 1);
  const avgMonthlyRevCents = Math.round(st.profitAndLoss.totalRevenueCents / monthsElapsed);
  const avgMonthlyExpCents = Math.round(
    (st.profitAndLoss.totalCogsCents +
      st.profitAndLoss.totalOperatingExpensesCents +
      st.profitAndLoss.totalEmployeeExpensesCents) /
      monthsElapsed
  );

  let rollingCash = st.cashFlow.closingCashCents;
  return [1, 2, 3].map((offset) => {
    const d = new Date();
    d.setUTCMonth(d.getUTCMonth() + offset);
    const arContribution = offset === 1 ? Math.round(arAgeing.buckets.totalOutstandingCents * 0.7) : 0;
    const apContribution = offset === 1 ? Math.round(apAgeing.buckets.totalOutstandingCents * 0.7) : 0;
    const projectedInflowCents = avgMonthlyRevCents + arContribution;
    const projectedOutflowCents = avgMonthlyExpCents + apContribution;
    rollingCash = rollingCash + projectedInflowCents - projectedOutflowCents;
    return {
      monthLabel: d.toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' }),
      projectedInflowCents,
      projectedOutflowCents,
      projectedClosingCashCents: rollingCash,
      basisLabel: 'Forecast (Derived from historical GL monthly average + open AR/AP)',
    };
  });
}
