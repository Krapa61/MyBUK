import React, { useEffect, useState } from 'react';
import {
  Download,
  Printer,
  CheckCircle2,
  XCircle,
  FolderOpen,
  Upload,
  ExternalLink,
  Plus,
  Building,
  UserPlus,
} from 'lucide-react';
import {
  mybukApi,
  type Account,
  type AgeingReport,
  type FinancialStatementsReport,
  type OrgRole,
  type Organization,
  type SubscriptionPlan,
} from '../services/mybukApi';
import { getWorkspaceAccessToken, signInWithGoogle } from '../lib/firebase';
import {
  MYBUK_TOP_FOLDERS,
  autoMapClientDriveWorkspace,
  ensureInteractionFolder,
  ensureMyBukDriveHierarchy,
  getDriveFolderUrl,
  getTrackedDriveFolders,
  syncDriveFolderInteraction,
  uploadFileToDrive,
} from '../lib/workspaceClient';
import {
  BUSINESS_INDUSTRY_TEMPLATES,
  buildIndustryPreparationBundle,
} from '../lib/industryTemplates';
import { Modal } from './Modal';
import { ConfirmActionModal, StatusTag, downloadCsv, fileToBase64, formatMoney, triggerPrint } from './Formatters';
import { BusinessOnboardingForm } from './OnboardingAuthScreen';

export function FinancialReportsView({
  org,
  statements,
  arAgeing,
  apAgeing,
  startDate,
  endDate,
  onChangeDates,
  onDrillDown,
  onOrgUpdated,
}: {
  org: Organization;
  statements: FinancialStatementsReport | null;
  arAgeing: AgeingReport | null;
  apAgeing: AgeingReport | null;
  startDate: string;
  endDate: string;
  onChangeDates: (start: string, end: string) => void;
  onDrillDown: (accountId: number) => void;
  onOrgUpdated?: (org: Organization) => void;
}) {
  const [tab, setTab] = useState<'pnl' | 'bs' | 'cf' | 'ageing'>('pnl');
  const pnl = statements?.profitAndLoss;
  const bs = statements?.balanceSheet;
  const cf = statements?.cashFlow;

  const syncReportDriveFolder = () => {
    void syncDriveFolderInteraction({
      org,
      folderPath: ['Financial Reports', (endDate || new Date().toISOString()).slice(0, 4)],
      onRootSynced: (_, upd) => {
        if (upd && onOrgUpdated) onOrgUpdated(upd);
      },
    });
  };

  const exportCurrentCsv = () => {
    if (!statements) return;
    syncReportDriveFolder();
    if (tab === 'pnl' && pnl) {
      const rows: Array<Array<string | number>> = [
        ...pnl.revenueItems.map((i) => ['Revenue', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.cogsItems.map((i) => ['COGS', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ['Summary', '', 'Gross Profit', (pnl.grossProfitCents / 100).toFixed(2)],
        ...pnl.operatingExpenseItems.map((i) => ['Operating Expense', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.employeeExpenseItems.map((i) => ['Employee Expense', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ['Summary', '', 'Net Profit After Tax', (pnl.netProfitAfterTaxCents / 100).toFixed(2)],
      ];
      downloadCsv(`MyBUK_Profit_And_Loss_${startDate}_${endDate}.csv`, ['Section', 'Code', 'Account', `Amount (${org.currency})`], rows);
    } else if (tab === 'bs' && bs) {
      const rows: Array<Array<string | number>> = [
        ...bs.currentAssetItems.map((i) => ['Current Asset', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...bs.nonCurrentAssetItems.map((i) => ['Non-Current Asset', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ['Summary', '', 'Total Assets', (bs.totalAssetsCents / 100).toFixed(2)],
        ...bs.currentLiabilityItems.map((i) => ['Current Liability', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...bs.nonCurrentLiabilityItems.map((i) => ['Non-Current Liability', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...bs.equityItems.map((i) => ['Equity', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ['Equity', '', 'Current Year Earnings', (bs.currentYearEarningsCents / 100).toFixed(2)],
        ['Summary', '', 'Total Liabilities + Equity', (bs.liabilitiesPlusEquityCents / 100).toFixed(2)],
      ];
      downloadCsv(`MyBUK_Balance_Sheet_${endDate}.csv`, ['Section', 'Code', 'Account', `Amount (${org.currency})`], rows);
    } else if (tab === 'cf' && cf) {
      const rows: Array<Array<string | number>> = [
        ['Opening Cash Balance', (cf.openingCashCents / 100).toFixed(2)],
        ['Operating Activities Cash Flow', (cf.operatingCashFlowCents / 100).toFixed(2)],
        ['Investing Activities (Fixed Assets)', (cf.investingCashFlowCents / 100).toFixed(2)],
        ['Financing Activities (Loans & Equity)', (cf.financingCashFlowCents / 100).toFixed(2)],
        ['Net Movement in Cash', (cf.netCashMovementCents / 100).toFixed(2)],
        ['Closing Cash & Bank Balance', (cf.closingCashCents / 100).toFixed(2)],
      ];
      downloadCsv(`MyBUK_Cash_Flow_${startDate}_${endDate}.csv`, ['Cash Flow Line', `Amount (${org.currency})`], rows);
    } else if (tab === 'ageing') {
      const rows: Array<Array<string | number>> = [
        ...(arAgeing?.items || []).map((i) => [
          'Receivable (AR)',
          i.invoiceNumber,
          i.contactName,
          i.dueDate,
          i.bucket,
          (i.outstandingCents / 100).toFixed(2),
        ]),
        ...(apAgeing?.items || []).map((i) => [
          'Payable (AP)',
          i.invoiceNumber,
          i.contactName,
          i.dueDate,
          i.bucket,
          (i.outstandingCents / 100).toFixed(2),
        ]),
      ];
      downloadCsv(
        `MyBUK_AR_AP_Ageing_${endDate}.csv`,
        ['Ledger Type', 'Ref #', 'Counterparty', 'Due Date', 'Bucket', `Outstanding (${org.currency})`],
        rows
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Financial Statements & Reports</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Generated strictly from Trial Balance · Click any line item to drill down into General Ledger transactions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" value={startDate} onChange={(e) => onChangeDates(e.target.value, endDate)} className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-100 rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
          <input type="date" value={endDate} onChange={(e) => onChangeDates(startDate, e.target.value)} className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-100 rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
          <button type="button" onClick={exportCurrentCsv} className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-xl hover:bg-gray-800 flex items-center gap-1 whitespace-nowrap shrink-0">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            onClick={() => {
              syncReportDriveFolder();
              triggerPrint();
            }}
            className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-xl hover:bg-gray-800 flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" /> Print PDF
          </button>
        </div>
      </div>

      {statements && (
        <div className={`rounded-xl border px-4 py-3 flex items-center justify-between text-xs ${statements.verified ? 'bg-emerald-950/50 border-emerald-800/80 text-emerald-300' : 'bg-red-950/50 border-red-800/80 text-red-300'}`}>
          <div className="flex items-center gap-2 font-medium">
            {statements.verified ? <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" /> : <XCircle className="w-4 h-4 text-red-400 shrink-0" />}
            {statements.verified
              ? 'Trial Balance & Balance Sheet Equation (Assets = Liabilities + Equity) Verified'
              : 'Verification Warning: Trial Balance or Balance Sheet requires reconciliation'}
          </div>
          <span className="font-ledger">{startDate} to {endDate}</span>
        </div>
      )}

      <div className="flex flex-wrap gap-2 no-print">
        {[
          { id: 'pnl', label: 'Profit & Loss Statement' },
          { id: 'bs', label: 'Balance Sheet' },
          { id: 'cf', label: 'Cash Flow Statement' },
          { id: 'ageing', label: 'AR & AP Ageing' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id as any)}
            className={`px-3.5 py-2 text-xs rounded-xl border transition whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-[#f5a623] text-gray-950 border-[#f5a623] font-bold'
                : 'bg-[#2b2f36] text-gray-300 border-gray-700 hover:bg-[#1c1f24] font-medium'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'pnl' && pnl && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-700">
            <div className="font-display text-base font-bold text-white">{org.name} — Profit & Loss Statement</div>
            <div className="text-xs text-gray-400">Period {startDate} to {endDate} · Currency {org.currency}</div>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-gray-800">
              <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Revenue</td></tr>
              {pnl.revenueItems.map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr className="bg-[#1c1f24]/80 font-semibold text-white"><td className="px-5 py-2">Total Revenue</td><td className="px-5 py-2 text-right font-ledger tabular-nums">{formatMoney(pnl.totalRevenueCents, org.currency)}</td></tr>

              <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Cost of Goods Sold</td></tr>
              {pnl.cogsItems.map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr className="bg-[#f5a623]/15 font-bold text-[#f5a623]"><td className="px-5 py-2.5">Gross Profit</td><td className="px-5 py-2.5 text-right font-ledger tabular-nums">{formatMoney(pnl.grossProfitCents, org.currency)}</td></tr>

              <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Operating, Payroll & Finance Expenses</td></tr>
              {[...pnl.operatingExpenseItems, ...pnl.employeeExpenseItems, ...pnl.depreciationItems, ...pnl.financeCostItems].map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr className="bg-[#1c1f24]/80 font-semibold text-white"><td className="px-5 py-2">Profit Before Tax</td><td className="px-5 py-2 text-right font-ledger tabular-nums">{formatMoney(pnl.profitBeforeTaxCents, org.currency)}</td></tr>
              <tr className="bg-[#1c1f24] border-t-2 border-[#f5a623]/60 text-white font-bold text-sm">
                <td className="px-5 py-3">Net Profit After Tax</td>
                <td className="px-5 py-3 text-right font-ledger text-[#f5a623] tabular-nums">{formatMoney(pnl.netProfitAfterTaxCents, org.currency)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === 'bs' && bs && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-700 flex justify-between items-center">
            <div>
              <div className="font-display text-base font-bold text-white">{org.name} — Balance Sheet</div>
              <div className="text-xs text-gray-400">As at {endDate} · Currency {org.currency}</div>
            </div>
            <StatusTag tone={bs.balanced ? 'emerald' : 'rose'}>
              {bs.balanced ? 'Assets = Liabilities + Equity' : 'Imbalance Detected'}
            </StatusTag>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-gray-800">
              <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Assets (Current & Non-Current)</td></tr>
              {[...bs.currentAssetItems, ...bs.nonCurrentAssetItems].map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr className="bg-[#f5a623]/15 font-bold text-[#f5a623]"><td className="px-5 py-2.5">Total Assets</td><td className="px-5 py-2.5 text-right font-ledger tabular-nums">{formatMoney(bs.totalAssetsCents, org.currency)}</td></tr>

              <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Liabilities</td></tr>
              {[...bs.currentLiabilityItems, ...bs.nonCurrentLiabilityItems].map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr className="bg-[#1c1f24]/80 font-semibold text-white"><td className="px-5 py-2">Total Liabilities</td><td className="px-5 py-2 text-right font-ledger tabular-nums">{formatMoney(bs.totalLiabilitiesCents, org.currency)}</td></tr>

              <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Owner Equity & Retained Earnings</td></tr>
              {bs.equityItems.map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr>
                <td className="px-5 py-2 text-gray-200">Current Period Net Earnings</td>
                <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(bs.currentYearEarningsCents, org.currency)}</td>
              </tr>
              <tr className="bg-[#1c1f24] border-t-2 border-[#f5a623]/60 text-white font-bold text-sm">
                <td className="px-5 py-3">Total Liabilities & Equity</td>
                <td className="px-5 py-3 text-right font-ledger text-[#f5a623] tabular-nums">{formatMoney(bs.liabilitiesPlusEquityCents, org.currency)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === 'cf' && cf && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-700">
            <div className="font-display text-base font-bold text-white">{org.name} — Cash Flow Statement</div>
            <div className="text-xs text-gray-400">Reconciled directly to Cash & Bank General Ledger accounts</div>
          </div>
          <table className="w-full text-xs">
            <tbody className="divide-y divide-gray-800">
              <tr><td className="px-5 py-2.5 font-medium text-gray-200">Opening Cash Balance</td><td className="px-5 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(cf.openingCashCents, org.currency)}</td></tr>
              <tr><td className="px-5 py-2.5 text-gray-300">Operating Activities Cash Flow</td><td className="px-5 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(cf.operatingCashFlowCents, org.currency)}</td></tr>
              <tr><td className="px-5 py-2.5 text-gray-300">Investing Activities (Fixed Assets)</td><td className="px-5 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(cf.investingCashFlowCents, org.currency)}</td></tr>
              <tr><td className="px-5 py-2.5 text-gray-300">Financing Activities (Loans & Equity)</td><td className="px-5 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(cf.financingCashFlowCents, org.currency)}</td></tr>
              <tr className="bg-[#1c1f24]/80 font-semibold text-white"><td className="px-5 py-2.5">Net Movement in Cash</td><td className="px-5 py-2.5 text-right font-ledger tabular-nums">{formatMoney(cf.netCashMovementCents, org.currency)}</td></tr>
              <tr className="bg-[#1c1f24] border-t-2 border-[#f5a623]/60 text-white font-bold text-sm"><td className="px-5 py-3">Closing Cash & Bank Balance</td><td className="px-5 py-3 text-right font-ledger text-[#f5a623] tabular-nums">{formatMoney(cf.closingCashCents, org.currency)}</td></tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ageing' && (
        <div className="grid lg:grid-cols-2 gap-6">
          {[
            { title: 'Accounts Receivable Ageing (Customers)', data: arAgeing },
            { title: 'Accounts Payable Ageing (Suppliers)', data: apAgeing },
          ].map((sec) => (
            <div key={sec.title} className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
                {sec.title}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                    <tr>
                      <th className="text-left px-4 py-2">Ref #</th>
                      <th className="text-left px-4 py-2">Counterparty</th>
                      <th className="text-left px-4 py-2">Bucket</th>
                      <th className="text-right px-4 py-2">Outstanding</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-800">
                    {!sec.data || sec.data.items.length === 0 ? (
                      <tr><td colSpan={4} className="px-4 py-6 text-center text-gray-400">No outstanding items.</td></tr>
                    ) : (
                      sec.data.items.map((item) => (
                        <tr key={item.invoiceId} className="hover:bg-[#1c1f24]/60 transition">
                          <td className="px-4 py-2 font-ledger text-[#f5a623]">{item.invoiceNumber}</td>
                          <td className="px-4 py-2 font-medium text-white">{item.contactName}</td>
                          <td className="px-4 py-2 uppercase text-gray-300">{item.bucket}</td>
                          <td className="px-4 py-2 text-right font-ledger font-semibold text-white tabular-nums">{formatMoney(item.outstandingCents, org.currency)}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function BudgetsView({
  org,
  accounts,
}: {
  org: Organization;
  accounts: Account[];
}) {
  const [fiscalYear, setFiscalYear] = useState(new Date().getUTCFullYear());
  const [budgets, setBudgets] = useState<any[]>([]);
  const [forecast, setForecast] = useState<any[]>([]);
  const [statements, setStatements] = useState<FinancialStatementsReport | null>(null);
  const [accountId, setAccountId] = useState<number>(accounts[0]?.id || 0);
  const [monthIndex, setMonthIndex] = useState(new Date().getUTCMonth() + 1);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await mybukApi.getBudgets(org.id, fiscalYear);
    setBudgets(res.budgets);
    setForecast(res.forecast);
    setStatements(res.statements);
  };

  useEffect(() => {
    void load();
  }, [org.id, fiscalYear]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await mybukApi.saveBudget(org.id, {
        accountId: accountId || accounts[0]?.id,
        fiscalYear,
        monthIndex,
        amount: Number(amount),
      });
      setAmount('');
      await load();
    } finally {
      setBusy(false);
    }
  };

  const tbMap = new Map((statements?.trialBalance?.rows || []).map((r) => [r.accountId, r]));
  const accMap = new Map(accounts.map((a) => [a.id, a]));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Budgets & Cash Flow Forecasting</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Budget vs Actual variance monitoring & 3-month rolling cash flow forecast
          </p>
        </div>
        <select value={fiscalYear} onChange={(e) => setFiscalYear(Number(e.target.value))} className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none">
          {[2025, 2026, 2027].map((y) => (
            <option key={y} value={y}>FY {y}</option>
          ))}
        </select>
      </div>

      <form onSubmit={handleSave} className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[220px]">
          <label className="block text-xs font-medium text-gray-300 mb-1">Account</label>
          <select value={accountId || accounts[0]?.id || ''} onChange={(e) => setAccountId(Number(e.target.value))} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">Month</label>
          <select value={monthIndex} onChange={(e) => setMonthIndex(Number(e.target.value))} className="px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
            {Array.from({ length: 12 }).map((_, i) => (
              <option key={i + 1} value={i + 1}>Month {i + 1}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-300 mb-1">Budget Amount ({org.currency})</label>
          <input type="number" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className="px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger w-36 focus:border-[#f5a623] focus:outline-none" />
        </div>
        <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl transition whitespace-nowrap shrink-0">
          Set Budget
        </button>
      </form>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
          Budget vs Actual Ledger Performance (FY {fiscalYear})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">Account</th>
                <th className="text-left px-4 py-2.5">Month</th>
                <th className="text-right px-4 py-2.5">Budgeted</th>
                <th className="text-right px-4 py-2.5">Actual (YTD)</th>
                <th className="text-right px-4 py-2.5">Variance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {budgets.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-6 text-center text-gray-400">No budget targets configured yet for FY {fiscalYear}.</td></tr>
              ) : (
                budgets.map((b) => {
                  const acc = accMap.get(b.accountId);
                  const tb = tbMap.get(b.accountId);
                  const actualCents = tb ? Math.abs(tb.periodDebitCents - tb.periodCreditCents) : 0;
                  const varianceCents = Number(b.budgetCents) - actualCents;
                  return (
                    <tr key={b.id} className="hover:bg-[#1c1f24]/60 transition">
                      <td className="px-4 py-2.5 font-medium text-white">{acc ? `${acc.code} · ${acc.name}` : `Account #${b.accountId}`}</td>
                      <td className="px-4 py-2.5 font-ledger text-gray-300">Month {b.monthIndex}</td>
                      <td className="px-4 py-2.5 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(b.budgetCents, org.currency)}</td>
                      <td className="px-4 py-2.5 text-right font-ledger text-gray-300 tabular-nums">{formatMoney(actualCents, org.currency)}</td>
                      <td className={`px-4 py-2.5 text-right font-ledger font-semibold tabular-nums ${varianceCents >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {formatMoney(varianceCents, org.currency)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-700 flex flex-wrap items-center justify-between gap-2">
          <div className="font-display text-sm font-semibold text-white">3-Month Cash Flow Forecast</div>
          <StatusTag tone="amber">Forecast · Derived from Historical GL + Open AR/AP</StatusTag>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">Month</th>
                <th className="text-right px-4 py-2.5">Projected Inflows</th>
                <th className="text-right px-4 py-2.5">Projected Outflows</th>
                <th className="text-right px-4 py-2.5">Projected Closing Cash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {forecast.map((f) => (
                <tr key={f.monthLabel} className="hover:bg-[#1c1f24]/60 transition">
                  <td className="px-4 py-2.5 font-medium text-white">{f.monthLabel}</td>
                  <td className="px-4 py-2.5 text-right font-ledger text-emerald-400 tabular-nums">{formatMoney(f.projectedInflowCents, org.currency)}</td>
                  <td className="px-4 py-2.5 text-right font-ledger text-red-400 tabular-nums">{formatMoney(f.projectedOutflowCents, org.currency)}</td>
                  <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums">{formatMoney(f.projectedClosingCashCents, org.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function DocumentsDriveView({
  org,
  documents,
  driveConnected,
  autoDriveRootId,
  autoDriveAiId,
  onDriveConnected,
  onOrgUpdated,
  onRefresh,
}: {
  org: Organization;
  documents: any[];
  driveConnected: boolean;
  autoDriveRootId?: string;
  autoDriveAiId?: string;
  onDriveConnected: () => void;
  onOrgUpdated: (org: Organization) => void;
  onRefresh: () => void;
}) {
  const [category, setCategory] = useState<string>('Purchase Invoices');
  const [fiscalYear, setFiscalYear] = useState('2026');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadStage, setUploadStage] = useState('Uploading & extracting...');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [trackedFolders, setTrackedFolders] = useState(() => getTrackedDriveFolders());

  const effectiveRootId = org.driveRootFolderId || autoDriveRootId || '';
  const effectiveAiId = org.driveAiFolderId || autoDriveAiId || '';

  useEffect(() => {
    setTrackedFolders(getTrackedDriveFolders());
  }, [documents.length, effectiveRootId, effectiveAiId, driveConnected]);

  const handleInitDriveFolders = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        const res = await signInWithGoogle(true);
        token = res.workspaceAccessToken;
        onDriveConnected();
      }
      if (!token) throw new Error('Google Drive authorization was not granted.');
      const hierarchy = await ensureMyBukDriveHierarchy(
        token,
        effectiveRootId || undefined,
        org.businessTypes
      );
      const updated = await mybukApi.updateOrgSettings(org.id, {
        driveRootFolderId: hierarchy.rootFolderId,
        ...(hierarchy.aiFolderId ? { driveAiFolderId: hierarchy.aiFolderId } : {}),
      });
      onOrgUpdated({ ...org, ...updated.organization });
      setTrackedFolders(getTrackedDriveFolders());
      setNotice('Verified MyBUK folder tree, MyBUK AI folder, and industry subfolders in your Google Drive.');
    } catch (err: any) {
      setError(err?.message || 'Failed to initialize Google Drive folders.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmUpload = async () => {
    if (!pendingFile) return;
    const fileToUpload = pendingFile;
    setBusy(true);
    setUploadStage('Uploading to Drive & extracting...');
    setError('');
    setNotice('');
    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        const authRes = await signInWithGoogle(true);
        token = authRes.workspaceAccessToken;
        onDriveConnected();
      }

      const driveTask = async () => {
        if (!token) {
          return { driveFileId: '', driveFolderId: '', driveWebViewLink: '' };
        }
        const folderRes = await ensureInteractionFolder({
          accessToken: token,
          rootFolderId: effectiveRootId || undefined,
          folderPath: [category, fiscalYear],
        });
        const uploaded = await uploadFileToDrive({
          accessToken: token,
          folderId: folderRes.folderId,
          file: fileToUpload,
        });
        if (!org.driveRootFolderId && folderRes.rootFolderId) {
          void mybukApi
            .updateOrgSettings(org.id, { driveRootFolderId: folderRes.rootFolderId })
            .then((upd) => onOrgUpdated({ ...org, ...upd.organization }))
            .catch(() => {});
        }
        return {
          driveFileId: uploaded.id,
          driveFolderId: folderRes.folderId,
          driveWebViewLink: uploaded.webViewLink,
        };
      };

      const aiTask = async () => {
        const base64 = await fileToBase64(fileToUpload);
        return mybukApi.extractDocumentFields(org.id, {
          fileName: fileToUpload.name,
          mimeType: fileToUpload.type || 'application/pdf',
          fileBase64: base64,
        });
      };

      const [driveResult, aiResult] = await Promise.all([driveTask(), aiTask()]);
      setTrackedFolders(getTrackedDriveFolders());
      setUploadStage('Saving record...');

      await mybukApi.registerDocument(org.id, {
        title: fileToUpload.name,
        fileName: fileToUpload.name,
        docCategory: category,
        fiscalYear,
        mimeType: fileToUpload.type || 'application/pdf',
        sizeBytes: fileToUpload.size,
        driveFileId: driveResult.driveFileId,
        driveFolderId: driveResult.driveFolderId,
        driveWebViewLink: driveResult.driveWebViewLink,
        extractedDataJson: aiResult.extractedDataJson,
        extractionStatus: aiResult.extractionStatus,
      });

      setPendingFile(null);
      setNotice(
        aiResult.extractionStatus === 'extracted'
          ? `Saved ${fileToUpload.name} to Google Drive (MyBUK / ${category} / ${fiscalYear}) and extracted metadata via Gemini AI.`
          : `Saved ${fileToUpload.name} to Google Drive (MyBUK / ${category} / ${fiscalYear}). AI extraction could not complete right now.`
      );
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to upload document.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Google Drive Document Vault</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Client-owned MyBUK folder archive · Automatically provisioned on sign-up and expanded as you work
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {effectiveAiId && (
            <a
              href={getDriveFolderUrl(effectiveAiId)}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 text-xs font-semibold text-emerald-300 bg-emerald-950/50 border border-emerald-700/70 hover:border-emerald-500 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              Open MyBUK AI Folder <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {effectiveRootId && (
            <a
              href={getDriveFolderUrl(effectiveRootId)}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 text-xs font-semibold text-gray-100 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] hover:text-[#f5a623] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              Open MyBUK in Drive <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={handleInitDriveFolders}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <FolderOpen className="w-4 h-4" />
            {driveConnected ? 'Verify Full MyBUK Folder Tree' : 'Connect Google Drive'}
          </button>
        </div>
      </div>

      {notice && <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs rounded-xl p-3">{notice}</div>}
      {error && <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">{error}</div>}

      {trackedFolders.length > 0 && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-display text-xs font-semibold uppercase tracking-wider text-gray-300">
              Active MyBUK Folders in Google Drive ({trackedFolders.length})
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {trackedFolders.map((f) => (
              <a
                key={f.path}
                href={f.url}
                target="_blank"
                rel="noreferrer"
                className="px-2.5 py-1.5 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] rounded-lg text-xs text-gray-200 hover:text-[#f5a623] inline-flex items-center gap-1.5 transition"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#f5a623] shrink-0" />
                <span>{f.path}</span>
                <ExternalLink className="w-3 h-3 opacity-70" />
              </a>
            ))}
          </div>
        </div>
      )}

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">MyBUK Target Folder</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
              {MYBUK_TOP_FOLDERS.map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Financial Year</label>
            <select value={fiscalYear} onChange={(e) => setFiscalYear(e.target.value)} className="px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none">
              <option value="2025">2025</option>
              <option value="2026">2026</option>
              <option value="2027">2027</option>
            </select>
          </div>
        </div>
        <label className="px-4 py-2 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] text-gray-100 hover:text-[#f5a623] text-xs font-semibold rounded-xl cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition">
          <Upload className="w-3.5 h-3.5" /> Select Document to Archive & Extract
          <input
            type="file"
            accept=".pdf,image/*,.csv"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) setPendingFile(f);
            }}
            className="hidden"
          />
        </label>
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">File Name</th>
                <th className="text-left px-4 py-2.5">Drive Folder</th>
                <th className="text-left px-4 py-2.5">Year</th>
                <th className="text-left px-4 py-2.5">AI Extraction</th>
                <th className="text-left px-4 py-2.5">Counterparty / Total</th>
                <th className="text-right px-4 py-2.5">Google Drive Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {documents.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                    No documents uploaded yet. Files uploaded here are stored in your Google Drive MyBUK folder and indexed in Firestore.
                  </td>
                </tr>
              ) : (
                documents.map((d) => (
                  <tr key={d.id} className="hover:bg-[#1c1f24]/60 transition">
                    <td className="px-4 py-2.5 font-medium text-white">{d.fileName}</td>
                    <td className="px-4 py-2.5 text-gray-300">{d.docCategory}</td>
                    <td className="px-4 py-2.5 font-ledger text-gray-300">{d.fiscalYear}</td>
                    <td className="px-4 py-2.5">
                      <StatusTag tone={d.extractionStatus === 'extracted' ? 'emerald' : 'slate'}>
                        {d.extractionStatus}
                      </StatusTag>
                    </td>
                    <td className="px-4 py-2.5 text-gray-300">
                      {d.extractedDataJson?.counterpartyName || '—'}
                      {d.extractedDataJson?.totalAmount ? ` · ${org.currency} ${Number(d.extractedDataJson.totalAmount).toFixed(2)}` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {d.driveWebViewLink ? (
                        <a href={d.driveWebViewLink} target="_blank" rel="noreferrer" className="text-[#f5a623] hover:text-[#ffb84d] hover:underline inline-flex items-center gap-1 font-medium whitespace-nowrap">
                          Open in Drive <ExternalLink className="w-3 h-3" />
                        </a>
                      ) : (
                        <span className="text-gray-500">Drive link pending</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmActionModal
        isOpen={Boolean(pendingFile)}
        onClose={() => setPendingFile(null)}
        onConfirm={handleConfirmUpload}
        busy={busy}
        busyLabel={uploadStage}
        title="Confirm Upload to Google Drive & AI Extraction"
        description="Confirm uploading this file to your client-owned MyBUK Google Drive folder and extracting financial fields with Gemini AI."
        confirmLabel="Upload & Extract"
        details={
          pendingFile && (
            <div className="space-y-1">
              <div><strong className="text-white">File:</strong> {pendingFile.name}</div>
              <div><strong className="text-white">Destination Folder:</strong> MyBUK / {category} / {fiscalYear}</div>
              {error && <div className="pt-1 text-red-300 font-medium">{error}</div>}
            </div>
          )
        }
      />
    </div>
  );
}

export function SettingsAndAuditView({
  org,
  organizations,
  plans,
  onSelectOrg,
  onOrgCreated,
  onOrgUpdated,
  onRefresh,
}: {
  org: Organization;
  organizations: Organization[];
  plans: Record<string, SubscriptionPlan>;
  onSelectOrg: (orgId: number) => void;
  onOrgCreated: (org: Organization) => void;
  onOrgUpdated: (org: Organization) => void;
  onRefresh?: () => void;
}) {
  const [name, setName] = useState(org.name);
  const [tinNumber, setTinNumber] = useState(org.tinNumber);
  const [gstRegistered, setGstRegistered] = useState(org.gstRegistered);
  const [accountingBasis, setAccountingBasis] = useState<'accrual' | 'cash'>(org.accountingBasis);
  const [subscriptionPlan, setSubscriptionPlan] = useState(org.subscriptionPlan);
  const [businessTypes, setBusinessTypes] = useState<string[]>(org.businessTypes || []);

  const [members, setMembers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('bookkeeper');
  const [showNewBiz, setShowNewBiz] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const loadExtra = async () => {
    try {
      const [mRes, lRes] = await Promise.all([
        mybukApi.getMembers(org.id),
        mybukApi.getAuditLogs(org.id),
      ]);
      setMembers(mRes.members);
      setLogs(lRes.logs);
    } catch (err: any) {
      setError(err?.message || 'Failed to load settings data.');
    }
  };

  useEffect(() => {
    setName(org.name);
    setTinNumber(org.tinNumber);
    setGstRegistered(org.gstRegistered);
    setAccountingBasis(org.accountingBasis);
    setSubscriptionPlan(org.subscriptionPlan);
    setBusinessTypes(org.businessTypes || []);
    void loadExtra();
  }, [org.id, org.businessTypes]);

  const toggleBusinessType = (id: string) => {
    setBusinessTypes((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await mybukApi.updateOrgSettings(org.id, {
        name,
        tinNumber,
        gstRegistered,
        accountingBasis,
        subscriptionPlan,
      });
      let updatedOrg: Organization = { ...org, ...res.organization };
      const industrySetupRes = await mybukApi.applyIndustrySetup(org.id, businessTypes);
      updatedOrg = { ...updatedOrg, ...industrySetupRes.organization };

      const token = getWorkspaceAccessToken();
      if (token) {
        try {
          const mapped = await autoMapClientDriveWorkspace({
            accessToken: token,
            org: updatedOrg,
          });
          if (mapped.rootFolderId || mapped.aiFolderId) {
            const driveSync = await mybukApi.updateOrgSettings(org.id, {
              driveRootFolderId: mapped.rootFolderId,
              driveAiFolderId: mapped.aiFolderId,
            });
            updatedOrg = { ...updatedOrg, ...driveSync.organization };
          }
        } catch {
          // Non-blocking Drive sync
        }
      }

      onOrgUpdated(updatedOrg);
      onRefresh?.();
      setNotice(
        businessTypes.length > 0
          ? `Settings saved & industry workspace prepared (${industrySetupRes.addedAccountsCount} GL accounts, ${industrySetupRes.addedInventoryCount} inventory SKUs).`
          : 'Organization settings saved.'
      );
      await loadExtra();
    } catch (err: any) {
      setError(err?.message || 'Failed to update settings.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await mybukApi.addMember(org.id, { email: inviteEmail, role: inviteRole });
      setInviteEmail('');
      await loadExtra();
    } catch (err: any) {
      setError(err?.message || 'Failed to assign user role.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Settings, Multi-Business & Audit Trail</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Entity profile, subscription tier, role-based access control (RBAC), and immutable audit history
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowNewBiz(true)}
          className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
        >
          <Plus className="w-4 h-4" /> Create Additional Business
        </button>
      </div>

      {notice && <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs rounded-xl p-3">{notice}</div>}
      {error && <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">{error}</div>}

      <div className="grid lg:grid-cols-2 gap-6">
        <form onSubmit={handleSaveSettings} className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-4">
          <div className="font-display text-sm font-semibold text-white">Business Accounting Settings</div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Business Name</label>
              <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">IRC TIN Number</label>
              <input type="text" value={tinNumber} onChange={(e) => setTinNumber(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Accounting Basis</label>
              <select value={accountingBasis} onChange={(e) => setAccountingBasis(e.target.value as any)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                <option value="accrual">Accrual</option>
                <option value="cash">Cash Basis</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Subscription Tier</label>
              <select value={subscriptionPlan} onChange={(e) => setSubscriptionPlan(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
                {Object.entries(plans).map(([k, p]) => (
                  <option key={k} value={k}>{p.label} (PGK {p.pricePgkMonthly}/mo)</option>
                ))}
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-gray-300">
            <input type="checkbox" checked={gstRegistered} onChange={(e) => setGstRegistered(e.target.checked)} className="rounded border-gray-600 accent-[#f5a623]" />
            GST Registered (10%)
          </label>
          <div className="space-y-2 pt-1">
            <div className="text-xs font-medium text-gray-300">
              Type of Business / Industry ({buildIndustryPreparationBundle(businessTypes).industrySummary})
            </div>
            <div className="grid grid-cols-2 gap-1.5 max-h-44 overflow-y-auto pr-1">
              {BUSINESS_INDUSTRY_TEMPLATES.map((tpl) => {
                const checked = businessTypes.includes(tpl.id);
                return (
                  <label
                    key={tpl.id}
                    className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] cursor-pointer transition ${
                      checked
                        ? 'border-[#f5a623] bg-[#f5a623]/10 text-white font-medium'
                        : 'border-gray-700 bg-[#1c1f24] text-gray-300 hover:border-gray-600'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleBusinessType(tpl.id)}
                      className="rounded border-gray-600 accent-[#f5a623]"
                    />
                    <span className="truncate">{tpl.shortLabel}</span>
                  </label>
                );
              })}
            </div>
          </div>
          <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl transition disabled:opacity-50">
            {busy ? 'Saving & Preparing...' : 'Save & Prepare Industry Workspace'}
          </button>
        </form>

        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-4">
          <div className="font-display text-sm font-semibold text-white">Your Businesses ({organizations.length})</div>
          <div className="space-y-2">
            {organizations.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => onSelectOrg(o.id)}
                className={`w-full text-left p-3 rounded-xl border flex items-center justify-between transition ${
                  o.id === org.id
                    ? 'border-[#f5a623] bg-[#f5a623]/15'
                    : 'border-gray-700 bg-[#1c1f24] hover:border-gray-600'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Building className="w-4 h-4 text-[#f5a623] shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-white">{o.name}</div>
                    <div className="text-[11px] text-gray-400">{o.currency} · {o.subscriptionPlan} plan</div>
                  </div>
                </div>
                <StatusTag tone={o.id === org.id ? 'teal' : 'slate'}>{o.memberRole}</StatusTag>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Team Members RBAC */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="font-display text-sm font-semibold text-white">Team Members & Role-Based Access Control</div>
          <form onSubmit={handleAddMember} className="flex flex-wrap items-center gap-2">
            <input type="email" required value={inviteEmail} onChange={(e) => setInviteEmail(e.target.value)} placeholder="colleague@company.com.pg" className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl placeholder:text-gray-500 focus:border-[#f5a623] focus:outline-none" />
            <select value={inviteRole} onChange={(e) => setInviteRole(e.target.value as OrgRole)} className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none">
              <option value="bookkeeper">Bookkeeper</option>
              <option value="accountant">Accountant</option>
              <option value="finance_officer">Finance Officer</option>
              <option value="auditor">Auditor (Read-Only)</option>
              <option value="admin">Admin</option>
            </select>
            <button type="submit" className="px-3 py-1.5 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition">
              <UserPlus className="w-3.5 h-3.5" /> Assign Role
            </button>
          </form>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-3 py-2">User</th>
                <th className="text-left px-3 py-2">Email</th>
                <th className="text-left px-3 py-2">Role</th>
                <th className="text-left px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {members.map((m) => (
                <tr key={m.id}>
                  <td className="px-3 py-2 font-medium text-white">{m.displayName || m.email}</td>
                  <td className="px-3 py-2 text-gray-300">{m.email}</td>
                  <td className="px-3 py-2 uppercase font-medium text-gray-200">{m.role.replace('_', ' ')}</td>
                  <td className="px-3 py-2"><StatusTag tone="emerald">{m.status}</StatusTag></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Audit Trail */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
          Immutable Accounting Audit Trail
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2">Timestamp</th>
                <th className="text-left px-4 py-2">Action</th>
                <th className="text-left px-4 py-2">Entity</th>
                <th className="text-left px-4 py-2">Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {logs.slice(0, 40).map((l) => (
                <tr key={l.id} className="hover:bg-[#1c1f24]/40 transition">
                  <td className="px-4 py-2 font-ledger text-gray-400 whitespace-nowrap">
                    {new Date(l.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-2 font-medium text-white">{l.action}</td>
                  <td className="px-4 py-2 text-gray-300">{l.entityType} #{l.entityId}</td>
                  <td className="px-4 py-2 text-gray-200">{l.outcome}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal isOpen={showNewBiz} onClose={() => setShowNewBiz(false)} title="Create Additional Business Entity" size="lg">
        <BusinessOnboardingForm
          plans={plans}
          isAdditional
          onCancel={() => setShowNewBiz(false)}
          onCreated={(created) => {
            setShowNewBiz(false);
            onOrgCreated(created);
            const token = getWorkspaceAccessToken();
            if (token) {
              void autoMapClientDriveWorkspace({
                accessToken: token,
                org: created,
              })
                .then((mapped) => {
                  if (mapped.rootFolderId || mapped.aiFolderId) {
                    void mybukApi
                      .updateOrgSettings(created.id, {
                        driveRootFolderId: mapped.rootFolderId,
                        driveAiFolderId: mapped.aiFolderId,
                      })
                      .then((r) => onOrgUpdated({ ...created, ...r.organization }))
                      .catch(() => {});
                  }
                })
                .catch(() => {});
            } else {
              void syncDriveFolderInteraction({
                org: created,
                folderPath: ['Business Documents', created.name],
                onRootSynced: (_, upd) => {
                  if (upd) onOrgUpdated(upd);
                },
              });
            }
          }}
        />
      </Modal>
    </div>
  );
}
