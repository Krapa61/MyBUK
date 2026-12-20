import React, { useEffect, useState } from 'react';
import {
  Download,
  Printer,
  CheckCircle2,
  XCircle,
  FolderOpen,
  ExternalLink,
  Plus,
  Building,
  UserPlus,
  FolderPlus,
  File as FileIcon,
  RefreshCw,
  Search,
  CornerLeftUp,
  Trash2,
  Pencil,
  Database,
  Settings,
  User,
} from 'lucide-react';
import {
  mybukApi,
  type Account,
  type AgeingReport,
  type FinancialStatementsReport,
  type MyBukUser,
  type OrgRole,
  type Organization,
  type SubscriptionPlan,
} from '../services/mybukApi';
import { getIndustryIds, getIndustryProfiles, type IndustryId } from '../lib/industryProfiles';
import { getAnnualReportPeriod, getMonthlyReportPeriod } from '../lib/reportPeriods';
import {
  ensureWorkspaceAccessToken,
  getWorkspaceAccessToken,
  getWorkspaceDriveLabel,
  getWorkspaceMailLabel,
  getWorkspaceProvider,
} from '../lib/firebase';
import {
  MYBUK_TOP_FOLDERS,
  autoMapClientDriveWorkspace,
  clearDriveFolderCache,
  createDriveSubfolder,
  deleteDriveEntry,
  ensureInteractionFolder,
  ensureMyBukDriveHierarchy,
  getCachedMappedDriveTree,
  getDriveFolderUrl,
  getTrackedDriveFolders,
  listDriveFolderChildren,
  mapMyBukDriveTree,
  searchDriveWorkspaceFiles,
  renameDriveEntry,
  syncDriveFolderInteraction,
  uploadFileToDrive,
  type DriveEntryItem,
  type DriveTreeNode,
} from '../lib/workspaceClient';
import { Modal } from './Modal';
import { ConfirmActionModal, StatusDotLabel, downloadCsv, fileToBase64, formatMoney, triggerPrint } from './Formatters';
import { BusinessOnboardingForm } from './OnboardingAuthScreen';
import { IndustrySelectorList } from './IndustrySelectorList';
import { UploadActionMenu } from './UploadActionMenu';
import {
  ensureTransparentSignOrSealDataUrl,
  processUploadedSignatureOrSealFile,
} from '../lib/imageAsset';

export type FinancialReportTab = 'pnl' | 'bs' | 'cf' | 'ageing';

export function FinancialReportsView({
  org,
  statements,
  arAgeing,
  apAgeing,
  startDate,
  endDate,
  loading,
  reportReady,
  tab,
  onTabChange,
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
  loading: boolean;
  reportReady: boolean;
  tab: FinancialReportTab;
  onTabChange: (tab: FinancialReportTab) => void;
  onChangeDates: (start: string, end: string) => void;
  onDrillDown: (accountId: number) => void;
  onOrgUpdated?: (org: Organization) => void;
}) {
  const [periodType, setPeriodType] = useState<'monthly' | 'annual'>('monthly');
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [year, setYear] = useState(() => String(new Date().getUTCFullYear()));
  const [periodError, setPeriodError] = useState('');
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
    if (!statements || !reportReady || loading) return;
    syncReportDriveFolder();
    if (tab === 'pnl' && pnl) {
      const rows: Array<Array<string | number>> = [
        ...pnl.revenueItems.map((i) => ['Revenue', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.cogsItems.map((i) => ['COGS', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ['Summary', '', 'Gross Profit', (pnl.grossProfitCents / 100).toFixed(2)],
        ...pnl.otherIncomeItems.map((i) => ['Other Income', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.operatingExpenseItems.map((i) => ['Operating Expense', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.employeeExpenseItems.map((i) => ['Employee Expense', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.depreciationItems.map((i) => ['Depreciation', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.financeCostItems.map((i) => ['Finance Cost', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
        ...pnl.taxExpenseItems.map((i) => ['Tax Expense', i.code, i.name, (i.amountCents / 100).toFixed(2)]),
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
        `MyBUK_AR_AP_Ageing_Current.csv`,
        ['Ledger Type', 'Ref #', 'Counterparty', 'Due Date', 'Bucket', `Outstanding (${org.currency})`],
        rows
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Financial Reports</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Generated strictly from Trial Balance · Click any line item to drill down into General Ledger transactions
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={exportCurrentCsv} disabled={!reportReady || loading} className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-xl hover:bg-gray-800 flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50">
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
          <button
            type="button"
            disabled={!reportReady || loading}
            onClick={() => {
              syncReportDriveFolder();
              triggerPrint();
            }}
            className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 text-gray-200 rounded-xl hover:bg-gray-800 flex items-center gap-1 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Printer className="w-3.5 h-3.5" /> Print PDF
          </button>
        </div>
      </div>

      <form
        className="rounded-xl border border-gray-700 bg-[#2b2f36] p-4 space-y-3 no-print"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            const period = periodType === 'monthly' ? getMonthlyReportPeriod(month) : getAnnualReportPeriod(year);
            setPeriodError('');
            onChangeDates(period.start, period.end);
          } catch (error) {
            setPeriodError(error instanceof Error ? error.message : 'Invalid report period.');
          }
        }}
      >
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-gray-300 space-y-1">
            <span className="block">Report period</span>
            <select value={periodType} onChange={(e) => setPeriodType(e.target.value as 'monthly' | 'annual')} className="px-3 py-2 bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-100">
              <option value="monthly">Monthly</option>
              <option value="annual">Annual (calendar year)</option>
            </select>
          </label>
          {periodType === 'monthly' ? (
            <label className="text-xs text-gray-300 space-y-1">
              <span className="block">Month</span>
              <input type="month" required value={month} onChange={(e) => setMonth(e.target.value)} className="px-3 py-2 bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-100" />
            </label>
          ) : (
            <label className="text-xs text-gray-300 space-y-1">
              <span className="block">Calendar year</span>
              <input type="number" required min="1000" max="9999" step="1" value={year} onChange={(e) => setYear(e.target.value)} className="w-28 px-3 py-2 bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-100" />
            </label>
          )}
          <button type="submit" className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl">Generate report</button>
        </div>
        {periodError && <p role="alert" className="text-xs text-red-300">{periodError}</p>}
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-xs text-gray-400 space-y-1">
            <span className="block">Custom start date</span>
          <input type="date" max={endDate} value={startDate} onChange={(e) => { if (e.target.value && e.target.value <= endDate) onChangeDates(e.target.value, endDate); }} className="px-2.5 py-1.5 bg-[#1c1f24] border border-gray-700 text-gray-100 rounded-xl font-ledger" />
          </label>
          <label className="text-xs text-gray-400 space-y-1">
            <span className="block">Custom end date</span>
            <input type="date" min={startDate} value={endDate} onChange={(e) => { if (e.target.value && e.target.value >= startDate) onChangeDates(startDate, e.target.value); }} className="px-2.5 py-1.5 bg-[#1c1f24] border border-gray-700 text-gray-100 rounded-xl font-ledger" />
          </label>
        </div>
      </form>

      {loading && <p className="text-sm text-gray-400" role="status">Loading financial reports...</p>}
      {!loading && !reportReady && <p className="text-sm text-gray-400">Financial reports are unavailable for the selected period.</p>}

      {!loading && reportReady && statements && (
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
            onClick={() => onTabChange(t.id as FinancialReportTab)}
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

      {!loading && reportReady && tab === 'pnl' && pnl && (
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

              {pnl.otherIncomeItems.length > 0 && (
                <>
                  <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Other Income</td></tr>
                  {pnl.otherIncomeItems.map((r) => (
                    <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                      <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                      <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                    </tr>
                  ))}
                </>
              )}
              <tr className="bg-[#1c1f24] font-semibold text-gray-300"><td colSpan={2} className="px-5 py-2 uppercase tracking-wider">Operating, Payroll & Finance Expenses</td></tr>
              {[...pnl.operatingExpenseItems, ...pnl.employeeExpenseItems, ...pnl.depreciationItems, ...pnl.financeCostItems].map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr className="bg-[#1c1f24]/80 font-semibold text-white"><td className="px-5 py-2">Profit Before Tax</td><td className="px-5 py-2 text-right font-ledger tabular-nums">{formatMoney(pnl.profitBeforeTaxCents, org.currency)}</td></tr>
              {pnl.taxExpenseItems.map((r) => (
                <tr key={r.accountId} onClick={() => onDrillDown(r.accountId)} className="hover:bg-[#f5a623]/10 cursor-pointer transition">
                  <td className="px-5 py-2 text-gray-100"><span className="font-ledger text-[#f5a623] mr-2">{r.code}</span>{r.name}</td>
                  <td className="px-5 py-2 text-right font-ledger text-gray-200 tabular-nums">{formatMoney(r.amountCents, org.currency)}</td>
                </tr>
              ))}
              <tr className="bg-[#1c1f24] border-t-2 border-[#f5a623]/60 text-white font-bold text-sm">
                <td className="px-5 py-3">Net Profit After Tax</td>
                <td className="px-5 py-3 text-right font-ledger text-[#f5a623] tabular-nums">{formatMoney(pnl.netProfitAfterTaxCents, org.currency)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {!loading && reportReady && tab === 'bs' && bs && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-700 flex justify-between items-center">
            <div>
              <div className="font-display text-base font-bold text-white">{org.name} — Balance Sheet</div>
              <div className="text-xs text-gray-400">As at {endDate} · Currency {org.currency}</div>
            </div>
            <StatusDotLabel tone={bs.balanced ? 'emerald' : 'rose'}>
              {bs.balanced ? 'Assets = Liabilities + Equity' : 'Imbalance Detected'}
            </StatusDotLabel>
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

      {!loading && reportReady && tab === 'cf' && cf && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-700">
            <div className="font-display text-base font-bold text-white">{org.name} — Cash Flow Statement</div>
            <div className="text-xs text-gray-400">Period {startDate} to {endDate} · Reconciled to Cash & Bank General Ledger accounts</div>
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

      {!loading && reportReady && tab === 'ageing' && (
        <div className="grid lg:grid-cols-2 gap-6">
          {[
            { title: 'Accounts Receivable Ageing (Customers)', data: arAgeing },
            { title: 'Accounts Payable Ageing (Suppliers)', data: apAgeing },
          ].map((sec) => (
            <div key={sec.title} className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
              <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
                {sec.title} · Current outstanding balances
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
          <StatusDotLabel tone="amber">Forecast · Derived from Historical GL + Open AR/AP</StatusDotLabel>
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

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatMimeKind(mimeType: string, isFolder: boolean): string {
  if (isFolder) return 'Folder';
  if (mimeType === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mimeType === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (mimeType === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mimeType === 'application/pdf') return 'PDF';
  if (mimeType.startsWith('image/')) return 'Image';
  if (mimeType.includes('csv')) return 'CSV';
  if (mimeType.includes('wordprocessingml')) return 'Word Doc';
  if (mimeType.includes('spreadsheetml')) return 'Excel Sheet';
  return 'File';
}

const DOCUMENT_TYPE_OPTIONS = [
  { value: 'purchase_invoice', label: 'Purchase Invoice', defaultFolder: 'Purchase Invoices' },
  { value: 'receipt', label: 'Receipt', defaultFolder: 'Receipts' },
  { value: 'sales_invoice', label: 'Sales Invoice', defaultFolder: 'Sales Invoices' },
  { value: 'bank_statement', label: 'Bank Statement', defaultFolder: 'Bank Statements' },
  { value: 'payment_remittance', label: 'Payment Remittance', defaultFolder: 'Payment Remittances' },
  { value: 'payroll_record', label: 'Payroll Record', defaultFolder: 'Payroll Records' },
  { value: 'tax_record', label: 'Tax Record', defaultFolder: 'Tax Records' },
  { value: 'financial_report', label: 'Financial Report', defaultFolder: 'Financial Reports' },
  { value: 'business_document', label: 'Business Document / Contract', defaultFolder: 'Business Documents' },
  { value: 'supporting_document', label: 'Supporting Document', defaultFolder: 'Supporting Documents' },
  { value: 'ai_reference', label: 'AI Knowledge File (MyBUK AI)', defaultFolder: 'MyBUK AI' },
  { value: 'other', label: 'Other Document', defaultFolder: 'Supporting Documents' },
] as const;

type DocumentTypeValue = (typeof DOCUMENT_TYPE_OPTIONS)[number]['value'];

function inferDocumentTypeFromFolderPath(path?: string): DocumentTypeValue {
  const lower = String(path || '').toLowerCase();
  if (lower.includes('purchase')) return 'purchase_invoice';
  if (lower.includes('receipt')) return 'receipt';
  if (lower.includes('sales')) return 'sales_invoice';
  if (lower.includes('bank')) return 'bank_statement';
  if (lower.includes('remittance')) return 'payment_remittance';
  if (lower.includes('payroll')) return 'payroll_record';
  if (lower.includes('tax')) return 'tax_record';
  if (lower.includes('financial report')) return 'financial_report';
  if (lower.includes('mybuk ai')) return 'ai_reference';
  if (lower.includes('business document')) return 'business_document';
  return 'supporting_document';
}

function formatDocumentTypeLabel(doc: any): string {
  const explicitLabel = doc?.extractedDataJson?.documentTypeLabel;
  if (typeof explicitLabel === 'string' && explicitLabel.trim()) {
    return explicitLabel.trim();
  }
  const rawType = String(doc?.extractedDataJson?.documentType || '').trim();
  const matched = DOCUMENT_TYPE_OPTIONS.find((opt) => opt.value === rawType);
  if (matched) return matched.label;
  if (rawType) {
    return rawType
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (c) => c.toUpperCase());
  }
  const cat = String(doc?.docCategory || '').trim();
  return cat || 'Supporting Document';
}

function findParentNodeId(node: DriveTreeNode | null, childId: string): string | undefined {
  if (!node) return undefined;
  for (const sf of node.subfolders) {
    if (sf.id === childId) return node.id;
    const nested = findParentNodeId(sf, childId);
    if (nested) return nested;
  }
  return undefined;
}

function flattenDriveTreeOptions(
  node: DriveTreeNode | null,
  depth = 0
): Array<{ id: string; name: string; path: string; depth: number }> {
  if (!node) return [];
  const items: Array<{ id: string; name: string; path: string; depth: number }> = [
    { id: node.id, name: node.name, path: node.path, depth },
  ];
  for (const child of node.subfolders) {
    items.push(...flattenDriveTreeOptions(child, depth + 1));
  }
  return items;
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
  const [documentType, setDocumentType] = useState<DocumentTypeValue>('purchase_invoice');
  const [fiscalYear, setFiscalYear] = useState('2026');
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploadDestinationMode, setUploadDestinationMode] = useState<'existing_folder' | 'category_year'>('category_year');
  const [uploadTargetFolderId, setUploadTargetFolderId] = useState<string>('');
  const [uploadCategory, setUploadCategory] = useState<string>('Purchase Invoices');
  const [uploadFiscalYear, setUploadFiscalYear] = useState<string>('2026');
  const [uploadDocumentType, setUploadDocumentType] = useState<DocumentTypeValue>('purchase_invoice');
  const [busy, setBusy] = useState(false);
  const [uploadStage, setUploadStage] = useState('Uploading & extracting...');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [trackedFolders, setTrackedFolders] = useState(() => getTrackedDriveFolders());

  // Live Google Drive / OneDrive Explorer state
  const [mappingDrive, setMappingDrive] = useState(false);
  const [driveTree, setDriveTree] = useState<DriveTreeNode | null>(null);
  const [nodesById, setNodesById] = useState<Record<string, DriveTreeNode>>({});
  const [selectedFolder, setSelectedFolder] = useState<{
    id: string;
    name: string;
    path: string;
    webViewLink: string;
    parentId?: string;
  } | null>(null);
  const [activeChildren, setActiveChildren] = useState<{
    folders: DriveEntryItem[];
    files: DriveEntryItem[];
  }>({ folders: [], files: [] });
  const [loadingChildren, setLoadingChildren] = useState(false);

  // Search, New Subfolder & Delete
  const [searchText, setSearchText] = useState('');
  const [searchResults, setSearchResults] = useState<DriveEntryItem[] | null>(null);
  const [searchingDrive, setSearchingDrive] = useState(false);
  const [showNewFolderModal, setShowNewFolderModal] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [pendingRenameDriveEntry, setPendingRenameDriveEntry] = useState<{
    item: DriveEntryItem;
    path?: string;
  } | null>(null);
  const [renameDriveName, setRenameDriveName] = useState('');
  const [renamingDriveEntry, setRenamingDriveEntry] = useState(false);
  const [pendingDeleteDriveEntry, setPendingDeleteDriveEntry] = useState<{
    item: DriveEntryItem;
    path?: string;
  } | null>(null);
  const [deletingDriveEntry, setDeletingDriveEntry] = useState(false);
  const [pendingDeleteRecord, setPendingDeleteRecord] = useState<any | null>(null);
  const [alsoDeleteRecordCloudFile, setAlsoDeleteRecordCloudFile] = useState(true);
  const [deletingRecord, setDeletingRecord] = useState(false);

  const effectiveRootId = org.driveRootFolderId || autoDriveRootId || '';
  const effectiveAiId = org.driveAiFolderId || autoDriveAiId || '';
  const hasLiveToken = Boolean(getWorkspaceAccessToken());
  const workspaceProvider = getWorkspaceProvider();
  const cloudLabel = getWorkspaceDriveLabel(workspaceProvider);
  const destinationCategoryOptions = Array.from(
    new Set<string>([
      ...MYBUK_TOP_FOLDERS,
      ...getIndustryProfiles(org.industries, org.industry).flatMap((p) => p.driveFolders),
    ])
  );
  const mappedFolderOptions = flattenDriveTreeOptions(driveTree);
  const availableFolderOptions =
    selectedFolder && !mappedFolderOptions.some((opt) => opt.id === selectedFolder.id)
      ? [
          ...mappedFolderOptions,
          { id: selectedFolder.id, name: selectedFolder.name, path: selectedFolder.path, depth: 1 },
        ]
      : mappedFolderOptions;
  const selectedExistingFolderOption = availableFolderOptions.find(
    (opt) => opt.id === uploadTargetFolderId
  );
  const effectiveUploadDestinationPath =
    uploadDestinationMode === 'existing_folder' && selectedExistingFolderOption
      ? selectedExistingFolderOption.path
      : uploadCategory === 'MyBUK AI'
        ? 'MyBUK / MyBUK AI'
        : `MyBUK / ${uploadCategory} / ${uploadFiscalYear}`;

  const openUploadModal = (
    file: File,
    targetFolder?: { id: string; path: string } | null
  ) => {
    setError('');
    setPendingFile(file);
    if (targetFolder) {
      setUploadDestinationMode('existing_folder');
      setUploadTargetFolderId(targetFolder.id);
      setUploadDocumentType(inferDocumentTypeFromFolderPath(targetFolder.path));
      setUploadCategory(category);
      setUploadFiscalYear(fiscalYear);
    } else {
      setUploadDestinationMode('category_year');
      setUploadTargetFolderId(
        selectedFolder?.id || effectiveRootId || mappedFolderOptions[0]?.id || ''
      );
      setUploadDocumentType(documentType);
      setUploadCategory(category);
      setUploadFiscalYear(fiscalYear);
    }
  };

  const applyMappedTree = (mapped: {
    tree: DriveTreeNode;
    nodesById: Record<string, DriveTreeNode>;
    totalFolders: number;
    totalFiles: number;
  }, focusFolderId?: string) => {
    setDriveTree(mapped.tree);
    setNodesById(mapped.nodesById);
    setTrackedFolders(getTrackedDriveFolders());

    const targetId =
      (focusFolderId && mapped.nodesById[focusFolderId]?.id) ||
      (selectedFolder?.id && mapped.nodesById[selectedFolder.id]?.id) ||
      mapped.tree.id;
    const targetNode = mapped.nodesById[targetId] || mapped.tree;
    const resolvedParentId =
      targetNode.id !== mapped.tree.id
        ? findParentNodeId(mapped.tree, targetNode.id) ||
          (selectedFolder?.id === targetNode.id ? selectedFolder.parentId : undefined)
        : undefined;
    setSelectedFolder({
      id: targetNode.id,
      name: targetNode.name,
      path: targetNode.path,
      webViewLink: targetNode.webViewLink,
      ...(resolvedParentId ? { parentId: resolvedParentId } : {}),
    });
    setActiveChildren({
      folders: targetNode.subfolders.map((sf) => ({
        id: sf.id,
        name: sf.name,
        mimeType: 'application/vnd.google-apps.folder',
        isFolder: true,
        sizeBytes: 0,
        modifiedTime: '',
        webViewLink: sf.webViewLink,
        parentId: targetNode.id,
      })),
      files: targetNode.files,
    });
  };

  const scanDriveMap = async (explicitToken?: string, focusFolderId?: string) => {
    const token = explicitToken || getWorkspaceAccessToken();
    if (!token) return;
    setMappingDrive(true);
    setError('');
    try {
      const mapped = await mapMyBukDriveTree({
        accessToken: token,
        existingRootId: effectiveRootId || undefined,
        existingAiFolderId: effectiveAiId || undefined,
        maxDepth: 2,
      });
      applyMappedTree(mapped, focusFolderId);
    } catch (err: any) {
      setError(err?.message || `Could not map ${cloudLabel} folders.`);
    } finally {
      setMappingDrive(false);
    }
  };

  useEffect(() => {
    setTrackedFolders(getTrackedDriveFolders());
    const liveToken = getWorkspaceAccessToken();
    if (liveToken) {
      const cached = getCachedMappedDriveTree(effectiveRootId, workspaceProvider);
      if (cached) {
        applyMappedTree(cached);
        return;
      }
      void scanDriveMap(liveToken);
    } else {
      setDriveTree(null);
      setNodesById({});
      setSelectedFolder(null);
      setActiveChildren({ folders: [], files: [] });
    }
  }, [org.id, driveConnected, effectiveRootId, effectiveAiId, workspaceProvider]);

  const handleOpenFolder = async (folder: {
    id: string;
    name: string;
    path: string;
    webViewLink: string;
    parentId?: string;
  }) => {
    setSearchResults(null);
    setSelectedFolder(folder);
    const cachedNode = nodesById[folder.id];
    const token = getWorkspaceAccessToken();
    if (!token) {
      if (cachedNode) {
        setActiveChildren({
          folders: cachedNode.subfolders.map((sf) => ({
            id: sf.id,
            name: sf.name,
            mimeType: 'application/vnd.google-apps.folder',
            isFolder: true,
            sizeBytes: 0,
            modifiedTime: '',
            webViewLink: sf.webViewLink,
            parentId: folder.id,
          })),
          files: cachedNode.files,
        });
      }
      return;
    }

    setLoadingChildren(true);
    try {
      const live = await listDriveFolderChildren({
        accessToken: token,
        folderId: folder.id,
        maxItems: 100,
      });
      setActiveChildren(live);
    } catch (err: any) {
      setError(err?.message || `Failed to open ${cloudLabel} folder.`);
    } finally {
      setLoadingChildren(false);
    }
  };

  const handleInitDriveFolders = async () => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const token =
        getWorkspaceAccessToken() || (await ensureWorkspaceAccessToken(true));
      if (!token) throw new Error(`${cloudLabel} access was not granted.`);
      onDriveConnected();
      clearDriveFolderCache();
      const hierarchy = await ensureMyBukDriveHierarchy(
        token,
        effectiveRootId || undefined,
        org.industries,
        org.industry
      );
      if (
        org.driveRootFolderId !== hierarchy.rootFolderId ||
        org.driveAiFolderId !== hierarchy.aiFolderId
      ) {
        const updated = await mybukApi.updateOrgSettings(org.id, {
          driveRootFolderId: hierarchy.rootFolderId,
          driveAiFolderId: hierarchy.aiFolderId,
        });
        onOrgUpdated({ ...org, ...updated.organization });
      }
      await scanDriveMap(token, selectedFolder?.id || hierarchy.rootFolderId);
      setNotice(`Remapped your ${cloudLabel} MyBUK folders.`);
    } catch (err: any) {
      setError(err?.message || `Failed to map ${cloudLabel} folders.`);
    } finally {
      setBusy(false);
    }
  };

  const handleSearchDrive = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchText.trim();
    if (!q) {
      setSearchResults(null);
      return;
    }
    const token = getWorkspaceAccessToken();
    if (!token) {
      setError(`Refresh your ${cloudLabel} session to search your files.`);
      return;
    }
    setSearchingDrive(true);
    setError('');
    try {
      const results = await searchDriveWorkspaceFiles({
        accessToken: token,
        queryText: q,
        maxResults: 30,
      });
      setSearchResults(results);
    } catch (err: any) {
      setError(err?.message || `${cloudLabel} search failed.`);
    } finally {
      setSearchingDrive(false);
    }
  };

  const handleCreateSubfolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFolder || !newFolderName.trim()) return;
    const token = getWorkspaceAccessToken();
    if (!token) {
      setError(`Refresh your ${cloudLabel} session to create folders.`);
      return;
    }
    setCreatingFolder(true);
    setError('');
    setNotice('');
    try {
      const created = await createDriveSubfolder({
        accessToken: token,
        parentFolderId: selectedFolder.id,
        parentPath: selectedFolder.path,
        name: newFolderName.trim(),
      });
      setShowNewFolderModal(false);
      setNewFolderName('');
      setNotice(`Created folder "${created.name}" inside ${selectedFolder.path}.`);
      await scanDriveMap(token, selectedFolder.id);
    } catch (err: any) {
      setError(err?.message || `Could not create ${cloudLabel} folder.`);
    } finally {
      setCreatingFolder(false);
    }
  };

  const handleConfirmRenameDriveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingRenameDriveEntry || !renameDriveName.trim()) return;
    setRenamingDriveEntry(true);
    setError('');
    setNotice('');
    try {
      const token =
        getWorkspaceAccessToken() || (await ensureWorkspaceAccessToken(true));
      if (!token) {
        throw new Error(`Refresh your ${cloudLabel} session to rename items.`);
      }
      const renamed = await renameDriveEntry({
        accessToken: token,
        itemId: pendingRenameDriveEntry.item.id,
        name: renameDriveName.trim(),
        provider: workspaceProvider,
      });
      const oldItem = pendingRenameDriveEntry.item;
      const oldPath = pendingRenameDriveEntry.path;
      const renamedActiveFolder =
        oldItem.isFolder &&
        selectedFolder &&
        (selectedFolder.id === oldItem.id ||
          (oldPath && selectedFolder.path.startsWith(`${oldPath} / `)));
      setPendingRenameDriveEntry(null);
      setRenameDriveName('');
      setNotice(`${oldItem.isFolder ? 'Folder' : 'File'} renamed to "${renamed.name}".`);
      await scanDriveMap(
        token,
        renamedActiveFolder
          ? oldItem.id
          : selectedFolder?.id || effectiveRootId || undefined
      );
    } catch (err: any) {
      setError(err?.message || `Could not rename ${cloudLabel} item.`);
    } finally {
      setRenamingDriveEntry(false);
    }
  };

  const handleConfirmUpload = async () => {
    if (!pendingFile) return;
    const fileToUpload = pendingFile;
    const selectedDocTypeOption = DOCUMENT_TYPE_OPTIONS.find(
      (opt) => opt.value === uploadDocumentType
    );
    const chosenExistingFolder =
      uploadDestinationMode === 'existing_folder'
        ? availableFolderOptions.find((opt) => opt.id === uploadTargetFolderId) || null
        : null;
    const fallbackFolderLabel =
      chosenExistingFolder?.path ||
      (uploadCategory === 'MyBUK AI'
        ? 'MyBUK / MyBUK AI'
        : `MyBUK / ${uploadCategory} / ${uploadFiscalYear}`);

    setBusy(true);
    setUploadStage(`Uploading to ${cloudLabel} & extracting...`);
    setError('');
    setNotice('');
    try {
      const token =
        getWorkspaceAccessToken() || (await ensureWorkspaceAccessToken(true));
      if (token) {
        onDriveConnected();
      }

      const driveTask = async () => {
        if (!token) {
          return {
            driveFileId: '',
            driveFolderId: '',
            driveWebViewLink: '',
            folderLabel: fallbackFolderLabel,
          };
        }
        if (chosenExistingFolder?.id) {
          const uploaded = await uploadFileToDrive({
            accessToken: token,
            folderId: chosenExistingFolder.id,
            file: fileToUpload,
          });
          return {
            driveFileId: uploaded.id,
            driveFolderId: chosenExistingFolder.id,
            driveWebViewLink: uploaded.webViewLink,
            folderLabel: chosenExistingFolder.path,
          };
        }
        const targetFolderPath =
          uploadCategory === 'MyBUK AI'
            ? [uploadCategory]
            : [uploadCategory, uploadFiscalYear];
        const folderRes = await ensureInteractionFolder({
          accessToken: token,
          rootFolderId: effectiveRootId || undefined,
          folderPath: targetFolderPath,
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
          folderLabel: folderRes.fullPath,
        };
      };

      const shouldExtractAi =
        fileToUpload.type === 'application/pdf' ||
        fileToUpload.type.startsWith('image/') ||
        /\.csv$/i.test(fileToUpload.name);

      const aiTask = async () => {
        if (!shouldExtractAi) {
          return { extractionStatus: 'pending' as const, extractedDataJson: {} };
        }
        const base64 = await fileToBase64(fileToUpload);
        return mybukApi.extractDocumentFields(org.id, {
          fileName: fileToUpload.name,
          mimeType: fileToUpload.type || 'application/pdf',
          fileBase64: base64,
        });
      };

      const [driveResult, aiResult] = await Promise.all([driveTask(), aiTask()]);
      setTrackedFolders(getTrackedDriveFolders());
      setUploadStage('Indexing in MyBUK...');

      const mergedExtractedData = {
        ...(aiResult.extractedDataJson || {}),
        documentType: uploadDocumentType,
        ...(selectedDocTypeOption ? { documentTypeLabel: selectedDocTypeOption.label } : {}),
      };
      const docCategoryValue =
        (chosenExistingFolder ? chosenExistingFolder.path : uploadCategory)
          .trim()
          .slice(0, 120) || 'Supporting Documents';

      await mybukApi.registerDocument(org.id, {
        title: fileToUpload.name.slice(0, 300),
        fileName: fileToUpload.name.slice(0, 300),
        docCategory: docCategoryValue,
        fiscalYear: uploadFiscalYear,
        mimeType: (fileToUpload.type || 'application/octet-stream').slice(0, 150),
        sizeBytes: fileToUpload.size,
        driveFileId: driveResult.driveFileId,
        driveFolderId: driveResult.driveFolderId,
        driveWebViewLink: driveResult.driveWebViewLink,
        extractedDataJson: mergedExtractedData,
        extractionStatus: aiResult.extractionStatus,
      });

      const uploadedFolderId = chosenExistingFolder?.id || driveResult.driveFolderId;
      setPendingFile(null);
      setUploadTargetFolderId('');
      setNotice(
        aiResult.extractionStatus === 'extracted'
          ? `Uploaded ${fileToUpload.name} to ${driveResult.folderLabel} and extracted key fields.`
          : `Uploaded ${fileToUpload.name} to ${driveResult.folderLabel}.`
      );
      if (token) {
        await scanDriveMap(token, uploadedFolderId);
      }
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to upload document.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteDriveEntry = async () => {
    if (!pendingDeleteDriveEntry) return;
    const { item, path } = pendingDeleteDriveEntry;
    if (item.id === effectiveRootId) {
      setPendingDeleteDriveEntry(null);
      return;
    }
    setDeletingDriveEntry(true);
    setError('');
    setNotice('');
    try {
      const token =
        getWorkspaceAccessToken() || (await ensureWorkspaceAccessToken(true));
      if (!token) {
        throw new Error(`Refresh your ${cloudLabel} session to delete items.`);
      }
      onDriveConnected();
      await deleteDriveEntry({
        accessToken: token,
        itemId: item.id,
        isFolder: item.isFolder,
        provider: workspaceProvider,
      });

      let removedIndexed = false;
      if (!item.isFolder) {
        const matchingDocs = documents.filter((d) => d.driveFileId === item.id);
        for (const matched of matchingDocs) {
          try {
            await mybukApi.deleteDocument(org.id, matched.id);
            removedIndexed = true;
          } catch {
            // Non-blocking: cloud deletion already succeeded
          }
        }
      }

      if (searchResults) {
        setSearchResults((prev) =>
          prev ? prev.filter((entry) => entry.id !== item.id) : null
        );
      }

      const deletedActiveFolder =
        item.isFolder &&
        selectedFolder &&
        (selectedFolder.id === item.id ||
          (path && selectedFolder.path.startsWith(`${path} / `)));
      const nextFocusId = deletedActiveFolder
        ? item.parentId || selectedFolder?.parentId || effectiveRootId || undefined
        : selectedFolder?.id || effectiveRootId || undefined;

      await scanDriveMap(token, nextFocusId);
      if (!deletedActiveFolder && selectedFolder && !searchResults) {
        try {
          const live = await listDriveFolderChildren({
            accessToken: token,
            folderId: selectedFolder.id,
            maxItems: 100,
          });
          setActiveChildren(live);
        } catch {
          // scanDriveMap already updated tree fallback
        }
      }
      if (removedIndexed) {
        onRefresh();
      }
      setPendingDeleteDriveEntry(null);
      setNotice(
        workspaceProvider === 'microsoft'
          ? `Moved "${item.name}" to OneDrive Recycle Bin.`
          : `Moved "${item.name}" to Google Drive Trash.`
      );
    } catch (err: any) {
      setError(
        err?.message ||
          `Could not delete ${item.isFolder ? 'folder' : 'file'} in ${cloudLabel}.`
      );
    } finally {
      setDeletingDriveEntry(false);
    }
  };

  const handleConfirmDeleteRecord = async () => {
    if (!pendingDeleteRecord) return;
    setDeletingRecord(true);
    setError('');
    setNotice('');
    try {
      let cloudDeleted = false;
      const liveToken = getWorkspaceAccessToken();
      if (
        alsoDeleteRecordCloudFile &&
        pendingDeleteRecord.driveFileId &&
        liveToken
      ) {
        try {
          await deleteDriveEntry({
            accessToken: liveToken,
            itemId: String(pendingDeleteRecord.driveFileId),
            isFolder: false,
            provider: workspaceProvider,
          });
          cloudDeleted = true;
        } catch {
          // Non-blocking: still remove the indexed record from MyBUK
        }
      }

      await mybukApi.deleteDocument(org.id, pendingDeleteRecord.id);
      setPendingDeleteRecord(null);
      onRefresh();
      if (cloudDeleted && liveToken) {
        await scanDriveMap(liveToken, selectedFolder?.id || effectiveRootId || undefined);
      }
      setNotice(
        cloudDeleted
          ? `Removed "${pendingDeleteRecord.fileName}" from MyBUK and ${cloudLabel}.`
          : `Removed "${pendingDeleteRecord.fileName}" from Indexed Records.`
      );
    } catch (err: any) {
      setError(err?.message || 'Failed to delete indexed document record.');
    } finally {
      setDeletingRecord(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">File Manager</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Mapped automatically to your {cloudLabel} MyBUK workspace · Folder browser, file search &amp; AI indexing
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {effectiveRootId && (
            <a
              href={getDriveFolderUrl(effectiveRootId)}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 text-xs font-semibold text-gray-100 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] hover:text-[#f5a623] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              Open MyBUK in {cloudLabel} <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          {effectiveAiId && (
            <a
              href={getDriveFolderUrl(effectiveAiId)}
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 text-xs font-semibold text-[#f5a623] bg-[#1c1f24] border border-[#f5a623]/40 hover:border-[#f5a623] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
            >
              Open MyBUK AI <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
          <button
            type="button"
            disabled={busy || mappingDrive}
            onClick={() => void handleInitDriveFolders()}
            title={`Remap ${cloudLabel} folders`}
            aria-label={`Remap ${cloudLabel} folders`}
            className="p-2 text-gray-300 hover:text-white bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] rounded-xl transition disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${busy || mappingDrive ? 'animate-spin text-[#f5a623]' : ''}`} />
          </button>
        </div>
      </div>

      {notice && <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs rounded-xl p-3">{notice}</div>}
      {error && <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">{error}</div>}

      {/* Live Drive / OneDrive Explorer */}
      {!hasLiveToken ? (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {effectiveRootId
                  ? `${cloudLabel} MyBUK workspace is mapped to ${org.name}`
                  : `Connect your ${cloudLabel} folders in File Manager`}
              </span>
            </div>
            <p className="text-xs text-gray-400 leading-relaxed">
              Your business files are stored in {cloudLabel} <strong className="text-gray-200">MyBUK</strong>
              {org.driveConnectedEmail ? ` (${org.driveConnectedEmail})` : ''}. Load the folder browser to view subfolders, search files, or upload directly.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || mappingDrive}
            onClick={handleInitDriveFolders}
            className="px-4 py-2.5 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition"
          >
            <FolderOpen className="w-4 h-4" />
            {`Load ${cloudLabel} Folders`}
          </button>
        </div>
      ) : (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-gray-700 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                {selectedFolder?.parentId && nodesById[selectedFolder.parentId] && !searchResults && (
                  <button
                    type="button"
                    onClick={() => {
                      const parent = nodesById[selectedFolder.parentId!];
                      if (parent) {
                        void handleOpenFolder({
                          id: parent.id,
                          name: parent.name,
                          path: parent.path,
                          webViewLink: parent.webViewLink,
                          parentId: findParentNodeId(driveTree, parent.id),
                        });
                      }
                    }}
                    title="Up one folder"
                    className="p-1 text-gray-400 hover:text-white rounded-lg hover:bg-[#1c1f24]"
                  >
                    <CornerLeftUp className="w-3.5 h-3.5" />
                  </button>
                )}
                <div className="text-xs font-semibold text-white truncate">
                  {searchResults
                    ? `${cloudLabel} Search: "${searchText}" (${searchResults.length})`
                    : selectedFolder?.path || 'MyBUK'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {selectedFolder && !searchResults && (
                  <>
                    {effectiveRootId && selectedFolder.id !== effectiveRootId && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setRenameDriveName(selectedFolder.name);
                            setPendingRenameDriveEntry({
                              path: selectedFolder.path,
                              item: {
                                id: selectedFolder.id,
                                name: selectedFolder.name,
                                mimeType: 'application/vnd.google-apps.folder',
                                isFolder: true,
                                sizeBytes: 0,
                                modifiedTime: '',
                                webViewLink: selectedFolder.webViewLink,
                                parentId: selectedFolder.parentId,
                              },
                            });
                          }}
                          title={`Rename folder ${selectedFolder.name}`}
                          className="px-2.5 py-1.5 text-xs font-medium text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[#f5a623]" /> Rename Folder
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPendingDeleteDriveEntry({
                              path: selectedFolder.path,
                              item: {
                                id: selectedFolder.id,
                                name: selectedFolder.name,
                                mimeType: 'application/vnd.google-apps.folder',
                                isFolder: true,
                                sizeBytes: 0,
                                modifiedTime: '',
                                webViewLink: selectedFolder.webViewLink,
                                parentId: selectedFolder.parentId,
                              },
                            })
                          }
                          title={`Delete folder ${selectedFolder.name}`}
                          className="px-2.5 py-1.5 text-xs font-medium text-red-300 bg-[#1c1f24] border border-gray-700 hover:border-red-500/70 hover:text-red-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" /> Delete Folder
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => setShowNewFolderModal(true)}
                      className="px-2.5 py-1.5 text-xs font-medium text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition"
                    >
                      <FolderPlus className="w-3.5 h-3.5 text-[#f5a623]" /> New Folder
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Search bar */}
            <form
              onSubmit={handleSearchDrive}
              className="px-4 py-2.5 border-b border-gray-800 bg-[#23272d] flex items-center gap-2"
            >
              <Search className="w-3.5 h-3.5 text-gray-500 shrink-0" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value);
                  if (!e.target.value.trim()) setSearchResults(null);
                }}
                placeholder={`Search files & folders in ${cloudLabel}...`}
                aria-label={`Search ${cloudLabel}`}
                className="flex-1 bg-transparent text-xs text-gray-100 placeholder-gray-500 focus:outline-none"
              />
              {searchResults && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchText('');
                    setSearchResults(null);
                  }}
                  className="text-xs text-gray-400 hover:text-white"
                >
                  Clear
                </button>
              )}
              <button
                type="submit"
                disabled={searchingDrive || !searchText.trim()}
                className="px-2.5 py-1 text-xs font-semibold text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] rounded-lg disabled:opacity-40"
              >
                {searchingDrive ? 'Searching...' : 'Search'}
              </button>
            </form>

            {/* Folder Contents Table */}
            <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400 sticky top-0">
                  <tr>
                    <th className="text-left px-4 py-2">Name</th>
                    <th className="text-left px-4 py-2">Type</th>
                    <th className="text-right px-4 py-2">Size</th>
                    <th className="text-left px-4 py-2">Modified</th>
                    <th className="text-right px-4 py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800">
                  {loadingChildren ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-gray-400">
                        Loading {cloudLabel} folder...
                      </td>
                    </tr>
                  ) : (() => {
                    const rows: DriveEntryItem[] = searchResults
                      ? searchResults
                      : [...activeChildren.folders, ...activeChildren.files];
                    if (rows.length === 0) {
                      return (
                        <tr>
                          <td colSpan={5} className="px-4 py-8 text-center text-gray-400">
                            {searchResults
                              ? `No ${cloudLabel} files matched your search.`
                              : `This ${cloudLabel} folder is currently empty.`}
                          </td>
                        </tr>
                      );
                    }
                    return rows.map((item) => (
                      <tr key={item.id} className="hover:bg-[#1c1f24]/60 transition">
                        <td className="px-4 py-2.5">
                          {item.isFolder ? (
                            <button
                              type="button"
                              onClick={() => {
                                const cached = nodesById[item.id];
                                void handleOpenFolder({
                                  id: item.id,
                                  name: item.name,
                                  path: cached?.path || `${selectedFolder?.path || 'MyBUK'} / ${item.name}`,
                                  webViewLink: item.webViewLink,
                                  parentId: item.parentId || selectedFolder?.id,
                                });
                              }}
                              className="inline-flex items-center gap-2 font-medium text-white hover:text-[#f5a623] text-left"
                            >
                              <FolderOpen className="w-3.5 h-3.5 text-[#f5a623] shrink-0" />
                              <span>{item.name}</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-2 font-medium text-gray-100">
                              <FileIcon className="w-3.5 h-3.5 text-gray-400 shrink-0" />
                              <span>{item.name}</span>
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-gray-400">
                          {formatMimeKind(item.mimeType, item.isFolder)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-ledger tabular-nums text-gray-400">
                          {item.isFolder ? '—' : formatFileSize(item.sizeBytes)}
                        </td>
                        <td className="px-4 py-2.5 font-ledger text-gray-400 whitespace-nowrap">
                          {item.modifiedTime ? new Date(item.modifiedTime).toLocaleDateString() : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-3">
                            <a
                              href={item.webViewLink}
                              target="_blank"
                              rel="noreferrer"
                              className="text-[#f5a623] hover:text-[#ffb84d] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              Open <ExternalLink className="w-3 h-3" />
                            </a>
                            {item.id !== effectiveRootId && (
                              <>
                                {item.isFolder && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setRenameDriveName(item.name);
                                      setPendingRenameDriveEntry({
                                        item,
                                        path:
                                          nodesById[item.id]?.path ||
                                          (selectedFolder ? `${selectedFolder.path} / ${item.name}` : item.name),
                                      });
                                    }}
                                    title={`Rename folder ${item.name}`}
                                    aria-label={`Rename ${item.name}`}
                                    className="p-1 rounded text-gray-400 hover:text-[#f5a623] hover:bg-[#f5a623]/10 transition"
                                  >
                                    <Pencil className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDeleteDriveEntry({
                                      item,
                                      path:
                                        nodesById[item.id]?.path ||
                                        (selectedFolder ? `${selectedFolder.path} / ${item.name}` : item.name),
                                    })
                                  }
                                  title={`Delete ${item.isFolder ? 'folder' : 'file'} ${item.name}`}
                                  aria-label={`Delete ${item.name}`}
                                  className="p-1 rounded text-gray-400 hover:text-red-400 hover:bg-red-950/40 transition"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
        </div>
      )}

      {/* Quick Upload & AI Extraction Bar */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Document Type</label>
            <select
              value={documentType}
              onChange={(e) => {
                const nextType = e.target.value as DocumentTypeValue;
                setDocumentType(nextType);
                const matched = DOCUMENT_TYPE_OPTIONS.find((opt) => opt.value === nextType);
                if (matched) setCategory(matched.defaultFolder);
              }}
              className="px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            >
              {DOCUMENT_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">File Destination</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            >
              {destinationCategoryOptions.map((f) => (
                <option key={f} value={f}>{f === 'MyBUK AI' ? 'MyBUK / MyBUK AI' : `MyBUK / ${f}`}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Financial Year</label>
            <select
              value={fiscalYear}
              onChange={(e) => setFiscalYear(e.target.value)}
              className="px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none"
            >
              <option value="2025">2025</option>
              <option value="2026">2026</option>
              <option value="2027">2027</option>
            </select>
          </div>
        </div>
        <UploadActionMenu
          label="Upload"
          disabled={busy || mappingDrive}
          onFileSelected={(f) => openUploadModal(f, null)}
        />
      </div>

      {/* Indexed MyBUK Ledger Documents */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-700 flex items-center justify-between">
          <div className="font-display text-sm font-semibold text-white">
            Indexed Business &amp; Financial Records ({documents.length})
          </div>
          {trackedFolders.length > 0 && (
            <span className="text-[11px] text-gray-400 font-ledger tabular-nums">
              {trackedFolders.length} mapped Drive path(s)
            </span>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">File Name</th>
                <th className="text-left px-4 py-2.5">Document Type</th>
                <th className="text-left px-4 py-2.5">Destination</th>
                <th className="text-left px-4 py-2.5">Year</th>
                <th className="text-left px-4 py-2.5">AI Extraction</th>
                <th className="text-left px-4 py-2.5">Counterparty / Total</th>
                <th className="text-right px-4 py-2.5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-800">
              {documents.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-gray-400">
                    No indexed business documents yet. Files uploaded through File Manager are stored in {cloudLabel} and indexed here.
                  </td>
                </tr>
              ) : (
                documents.map((d) => (
                  <tr key={d.id} className="hover:bg-[#1c1f24]/60 transition">
                    <td className="px-4 py-2.5 font-medium text-white">{d.fileName}</td>
                    <td className="px-4 py-2.5 text-gray-200">{formatDocumentTypeLabel(d)}</td>
                    <td className="px-4 py-2.5 text-gray-300">{d.docCategory}</td>
                    <td className="px-4 py-2.5 font-ledger text-gray-300">{d.fiscalYear}</td>
                    <td className="px-4 py-2.5">
                      <StatusDotLabel tone={d.extractionStatus === 'extracted' ? 'emerald' : 'slate'}>
                        {d.extractionStatus}
                      </StatusDotLabel>
                    </td>
                    <td className="px-4 py-2.5 text-gray-300">
                      {d.extractedDataJson?.counterpartyName || '—'}
                      {d.extractedDataJson?.totalAmount ? ` · ${org.currency} ${Number(d.extractedDataJson.totalAmount).toFixed(2)}` : ''}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-3">
                        {d.driveWebViewLink ? (
                          <a href={d.driveWebViewLink} target="_blank" rel="noreferrer" className="text-[#f5a623] hover:text-[#ffb84d] hover:underline inline-flex items-center gap-1 font-medium whitespace-nowrap">
                            Open <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : (
                          <span className="text-gray-500">Link pending</span>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setAlsoDeleteRecordCloudFile(Boolean(d.driveFileId && hasLiveToken));
                            setPendingDeleteRecord(d);
                          }}
                          title={`Delete record ${d.fileName}`}
                          aria-label={`Delete record ${d.fileName}`}
                          className="p-1 rounded text-gray-400 hover:text-red-400 hover:bg-red-950/40 transition"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <Modal
        isOpen={showNewFolderModal}
        onClose={() => !creatingFolder && setShowNewFolderModal(false)}
        title={`Create ${cloudLabel} Folder`}
        size="md"
      >
        <form onSubmit={handleCreateSubfolder} className="space-y-4 text-xs">
          <div className="text-gray-400">
            Parent folder: <span className="text-white font-medium">{selectedFolder?.path || 'MyBUK'}</span>
          </div>
          <div>
            <label className="block font-medium text-gray-300 mb-1">Folder Name</label>
            <input
              type="text"
              required
              autoFocus
              maxLength={120}
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="e.g. Supplier Contracts 2026"
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button
              type="button"
              disabled={creatingFolder}
              onClick={() => setShowNewFolderModal(false)}
              className="px-3.5 py-2 text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creatingFolder || !newFolderName.trim()}
              className="px-4 py-2 font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl disabled:opacity-50"
            >
              {creatingFolder ? 'Creating...' : 'Create Folder'}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={Boolean(pendingFile)}
        onClose={() => {
          if (!busy) {
            setPendingFile(null);
            setUploadTargetFolderId('');
          }
        }}
        title={`Upload File to ${cloudLabel}`}
        size="md"
      >
        {pendingFile && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleConfirmUpload();
            }}
            className="space-y-4 text-xs"
          >
            <div className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3 space-y-1">
              <div className="text-gray-400">Selected File</div>
              <div className="text-white font-semibold break-all">{pendingFile.name}</div>
              <div className="text-gray-400 font-ledger">
                {formatFileSize(pendingFile.size)} · {formatMimeKind(pendingFile.type || '', false)}
              </div>
            </div>

            <div>
              <label className="block font-medium text-gray-300 mb-1">Document Type</label>
              <select
                value={uploadDocumentType}
                disabled={busy}
                onChange={(e) => setUploadDocumentType(e.target.value as DocumentTypeValue)}
                className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              >
                {DOCUMENT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block font-medium text-gray-300">File Destination</label>
                {availableFolderOptions.length > 0 && (
                  <div className="inline-flex rounded-lg bg-[#1c1f24] border border-gray-700 p-0.5">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setUploadDestinationMode('existing_folder');
                        if (!uploadTargetFolderId) {
                          setUploadTargetFolderId(
                            selectedFolder?.id || availableFolderOptions[0]?.id || ''
                          );
                        }
                      }}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                        uploadDestinationMode === 'existing_folder'
                          ? 'bg-[#f5a623] text-gray-950 font-semibold'
                          : 'text-gray-300 hover:text-white'
                      }`}
                    >
                      Cloud Folder
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setUploadDestinationMode('category_year')}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                        uploadDestinationMode === 'category_year'
                          ? 'bg-[#f5a623] text-gray-950 font-semibold'
                          : 'text-gray-300 hover:text-white'
                      }`}
                    >
                      Category &amp; Year
                    </button>
                  </div>
                )}
              </div>

              {uploadDestinationMode === 'existing_folder' && availableFolderOptions.length > 0 ? (
                <select
                  value={uploadTargetFolderId || availableFolderOptions[0]?.id || ''}
                  disabled={busy}
                  onChange={(e) => setUploadTargetFolderId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
                >
                  {availableFolderOptions.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.path}
                    </option>
                  ))}
                </select>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-gray-400 mb-1">Destination Folder</label>
                    <select
                      value={uploadCategory}
                      disabled={busy}
                      onChange={(e) => setUploadCategory(e.target.value)}
                      className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
                    >
                      {destinationCategoryOptions.map((f) => (
                        <option key={f} value={f}>
                          {f === 'MyBUK AI' ? 'MyBUK / MyBUK AI' : `MyBUK / ${f}`}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Financial Year</label>
                    <select
                      value={uploadFiscalYear}
                      disabled={busy}
                      onChange={(e) => setUploadFiscalYear(e.target.value)}
                      className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none"
                    >
                      <option value="2025">2025</option>
                      <option value="2026">2026</option>
                      <option value="2027">2027</option>
                    </select>
                  </div>
                </div>
              )}

              <div className="text-[11px] text-gray-400">
                Target path: <span className="text-gray-200 font-medium">{effectiveUploadDestinationPath}</span>
              </div>
            </div>

            {error && (
              <div className="bg-red-950/60 border border-red-800/80 text-red-300 rounded-xl p-2.5 font-medium">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-700">
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setPendingFile(null);
                  setUploadTargetFolderId('');
                }}
                className="px-3.5 py-2 font-medium text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800 whitespace-nowrap"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl whitespace-nowrap transition disabled:opacity-50"
              >
                {busy ? uploadStage : 'Confirm & Upload'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <Modal
        isOpen={Boolean(pendingRenameDriveEntry)}
        onClose={() => !renamingDriveEntry && setPendingRenameDriveEntry(null)}
        title={`Rename ${cloudLabel} Folder`}
        size="md"
      >
        <form onSubmit={handleConfirmRenameDriveEntry} className="space-y-4 text-xs">
          {pendingRenameDriveEntry?.path && (
            <div className="text-gray-400">
              Current location: <span className="text-white font-medium">{pendingRenameDriveEntry.path}</span>
            </div>
          )}
          <div>
            <label className="block font-medium text-gray-300 mb-1">New Folder Name</label>
            <input
              type="text"
              required
              autoFocus
              maxLength={120}
              value={renameDriveName}
              onChange={(e) => setRenameDriveName(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              className="w-full px-3 py-2 bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
            />
          </div>
          {error && (
            <div className="bg-red-950/60 border border-red-800/80 text-red-300 rounded-xl p-2.5 font-medium">
              {error}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
            <button
              type="button"
              disabled={renamingDriveEntry}
              onClick={() => setPendingRenameDriveEntry(null)}
              className="px-3.5 py-2 text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl hover:bg-gray-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={
                renamingDriveEntry ||
                !renameDriveName.trim() ||
                renameDriveName.trim() === pendingRenameDriveEntry?.item.name
              }
              className="px-4 py-2 font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl disabled:opacity-50"
            >
              {renamingDriveEntry ? 'Renaming...' : 'Rename Folder'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmActionModal
        isOpen={Boolean(pendingDeleteDriveEntry)}
        onClose={() => !deletingDriveEntry && setPendingDeleteDriveEntry(null)}
        onConfirm={() => void handleConfirmDeleteDriveEntry()}
        busy={deletingDriveEntry}
        busyLabel="Deleting..."
        danger
        title={
          pendingDeleteDriveEntry?.item.isFolder
            ? `Delete ${cloudLabel} Folder`
            : `Delete ${cloudLabel} File`
        }
        description={
          pendingDeleteDriveEntry?.item.isFolder
            ? `Move this folder and all files/subfolders inside it to your ${cloudLabel} ${workspaceProvider === 'microsoft' ? 'Recycle Bin' : 'Trash'}?`
            : `Move this file to your ${cloudLabel} ${workspaceProvider === 'microsoft' ? 'Recycle Bin' : 'Trash'} and remove any matching MyBUK index entry?`
        }
        confirmLabel={
          pendingDeleteDriveEntry?.item.isFolder ? 'Delete Folder' : 'Delete File'
        }
        details={
          pendingDeleteDriveEntry && (
            <div className="space-y-1">
              <div>
                <strong className="text-white">Name:</strong>{' '}
                {pendingDeleteDriveEntry.item.name}
              </div>
              {pendingDeleteDriveEntry.path && (
                <div>
                  <strong className="text-white">Path:</strong>{' '}
                  {pendingDeleteDriveEntry.path}
                </div>
              )}
              {error && <div className="pt-1 text-red-300 font-medium">{error}</div>}
            </div>
          )
        }
      />

      <ConfirmActionModal
        isOpen={Boolean(pendingDeleteRecord)}
        onClose={() => !deletingRecord && setPendingDeleteRecord(null)}
        onConfirm={() => void handleConfirmDeleteRecord()}
        busy={deletingRecord}
        busyLabel="Deleting..."
        danger
        title="Delete Indexed Document Record"
        description="Remove this document record from MyBUK File Manager."
        confirmLabel="Delete Record"
        details={
          pendingDeleteRecord && (
            <div className="space-y-2">
              <div>
                <strong className="text-white">File:</strong>{' '}
                {pendingDeleteRecord.fileName}
              </div>
              <div>
                <strong className="text-white">Folder:</strong>{' '}
                {pendingDeleteRecord.docCategory}
              </div>
              {pendingDeleteRecord.driveFileId && hasLiveToken && (
                <label className="flex items-center gap-2 pt-1 text-gray-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={alsoDeleteRecordCloudFile}
                    onChange={(e) => setAlsoDeleteRecordCloudFile(e.target.checked)}
                    className="rounded border-gray-600 bg-[#22252a] text-[#f5a623] focus:ring-[#f5a623]"
                  />
                  <span>
                    Also move linked file in {cloudLabel} to{' '}
                    {workspaceProvider === 'microsoft' ? 'Recycle Bin' : 'Trash'}
                  </span>
                </label>
              )}
              {error && <div className="pt-1 text-red-300 font-medium">{error}</div>}
            </div>
          )
        }
      />
    </div>
  );
}

export function ProfileView({
  org,
  user,
  onOrgUpdated,
  onUserUpdated,
  onOpenSettings,
  onRefreshConnection,
  refreshBusy = false,
}: {
  org: Organization;
  user: MyBukUser | null;
  onOrgUpdated: (org: Organization) => void;
  onUserUpdated?: (user: MyBukUser) => void;
  onOpenSettings?: () => void;
  onRefreshConnection?: () => void;
  refreshBusy?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [displayName, setDisplayName] = useState((user?.displayName || '').trim());
  const [businessName, setBusinessName] = useState(org.name || '');
  const [legalName, setLegalName] = useState(org.legalName || org.name || '');
  const [tinNumber, setTinNumber] = useState((org.tinNumber || '').trim());
  const [contactPhone, setContactPhone] = useState((org.contactPhone || '').trim());
  const [contactEmail, setContactEmail] = useState((org.contactEmail || org.driveConnectedEmail || '').trim());
  const [streetAddress, setStreetAddress] = useState((org.streetAddress || '').trim());
  const [poBox, setPoBox] = useState((org.poBox || '').trim());
  const [province, setProvince] = useState((org.province || '').trim());
  const [city, setCity] = useState((org.city || '').trim());
  const [postalCode, setPostalCode] = useState((org.postalCode || '').trim());
  const [entityType, setEntityType] = useState<'business' | 'company'>(
    org.entityType === 'company' ? 'company' : 'business'
  );
  const [accountingBasis, setAccountingBasis] = useState<'accrual' | 'cash'>(org.accountingBasis);
  const [gstRegistered, setGstRegistered] = useState(Boolean(org.gstRegistered));
  const [eSignatureDataUrl, setESignatureDataUrl] = useState(org.eSignatureDataUrl || '');
  const [commonSealDataUrl, setCommonSealDataUrl] = useState(org.commonSealDataUrl || '');
  const [assetBusy, setAssetBusy] = useState<'signature' | 'seal' | null>(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const canEditOrg =
    !org.memberRole || org.memberRole === 'owner' || org.memberRole === 'admin';

  useEffect(() => {
    let cancelled = false;
    setDisplayName((user?.displayName || '').trim());
    setBusinessName(org.name || '');
    setLegalName(org.legalName || org.name || '');
    setTinNumber((org.tinNumber || '').trim());
    setContactPhone((org.contactPhone || '').trim());
    setContactEmail((org.contactEmail || org.driveConnectedEmail || '').trim());
    setStreetAddress((org.streetAddress || '').trim());
    setPoBox((org.poBox || '').trim());
    setProvince((org.province || '').trim());
    setCity((org.city || '').trim());
    setPostalCode((org.postalCode || '').trim());
    setEntityType(org.entityType === 'company' ? 'company' : 'business');
    setAccountingBasis(org.accountingBasis);
    setGstRegistered(Boolean(org.gstRegistered));
    setEditing(false);

    const rawSig = org.eSignatureDataUrl || '';
    const rawSeal = org.commonSealDataUrl || '';
    setESignatureDataUrl(rawSig);
    setCommonSealDataUrl(rawSeal);

    if (rawSig) {
      void ensureTransparentSignOrSealDataUrl(rawSig, 'signature').then((cleaned) => {
        if (!cancelled && cleaned) setESignatureDataUrl(cleaned);
      });
    }
    if (rawSeal) {
      void ensureTransparentSignOrSealDataUrl(rawSeal, 'seal').then((cleaned) => {
        if (!cancelled && cleaned) setCommonSealDataUrl(cleaned);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [
    user?.displayName,
    org.id,
    org.name,
    org.legalName,
    org.tinNumber,
    org.entityType,
    org.accountingBasis,
    org.gstRegistered,
    org.eSignatureDataUrl,
    org.commonSealDataUrl,
  ]);

  const handleStartEdit = () => {
    setNotice('');
    setError('');
    setDisplayName((user?.displayName || '').trim());
    setBusinessName(org.name || '');
    setLegalName(org.legalName || org.name || '');
    setTinNumber((org.tinNumber || '').trim());
    setContactPhone((org.contactPhone || '').trim());
    setContactEmail((org.contactEmail || org.driveConnectedEmail || '').trim());
    setStreetAddress((org.streetAddress || '').trim());
    setPoBox((org.poBox || '').trim());
    setProvince((org.province || '').trim());
    setCity((org.city || '').trim());
    setPostalCode((org.postalCode || '').trim());
    setEntityType(org.entityType === 'company' ? 'company' : 'business');
    setAccountingBasis(org.accountingBasis);
    setGstRegistered(Boolean(org.gstRegistered));
    setEditing(true);
  };

  const handleCancelEdit = () => {
    setError('');
    setDisplayName((user?.displayName || '').trim());
    setBusinessName(org.name || '');
    setLegalName(org.legalName || org.name || '');
    setTinNumber((org.tinNumber || '').trim());
    setEntityType(org.entityType === 'company' ? 'company' : 'business');
    setAccountingBasis(org.accountingBasis);
    setGstRegistered(Boolean(org.gstRegistered));
    setEditing(false);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;

    const cleanDisplayName = displayName.trim();
    if (!cleanDisplayName) {
      setError('Account name is required.');
      return;
    }

    const cleanBusinessName = businessName.trim();
    if (canEditOrg && !cleanBusinessName) {
      setError('Business name is required.');
      return;
    }

    const cleanLegalName = legalName.trim() || cleanBusinessName;
    const cleanTin = tinNumber.trim();
    const userChanged = cleanDisplayName !== (user?.displayName || '').trim();
    const orgChanged =
      canEditOrg &&
      (cleanBusinessName !== (org.name || '').trim() ||
        cleanLegalName !== (org.legalName || org.name || '').trim() ||
        cleanTin !== (org.tinNumber || '').trim() ||
        contactPhone !== (org.contactPhone || '').trim() ||
        contactEmail !== (org.contactEmail || org.driveConnectedEmail || '').trim() ||
        streetAddress !== (org.streetAddress || '').trim() ||
        poBox !== (org.poBox || '').trim() ||
        province !== (org.province || '').trim() ||
        city !== (org.city || '').trim() ||
        postalCode !== (org.postalCode || '').trim() ||
        entityType !== (org.entityType === 'company' ? 'company' : 'business') ||
        accountingBasis !== org.accountingBasis ||
        gstRegistered !== Boolean(org.gstRegistered));

    if (!userChanged && !orgChanged) {
      setEditing(false);
      return;
    }

    setSavingProfile(true);
    setNotice('');
    setError('');
    try {
      if (userChanged) {
        const userRes = await mybukApi.updateUserProfile({ displayName: cleanDisplayName });
        onUserUpdated?.(userRes.user);
      }
      if (orgChanged) {
        const orgRes = await mybukApi.updateOrgSettings(org.id, {
          name: cleanBusinessName,
          legalName: cleanLegalName,
          tinNumber: cleanTin,
          contactPhone: contactPhone.trim(),
          contactEmail: contactEmail.trim(),
          streetAddress: streetAddress.trim(),
          poBox: poBox.trim(),
          province: province.trim(),
          city: city.trim(),
          postalCode: postalCode.trim(),
          entityType,
          accountingBasis,
          gstRegistered,
        });
        onOrgUpdated({ ...org, ...orgRes.organization });
      }
      setEditing(false);
      setNotice('Profile updated.');
    } catch (err: any) {
      setError(err?.message || 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleEntityImageUpload = async (kind: 'signature' | 'seal', file: File) => {
    setAssetBusy(kind);
    setNotice('');
    setError('');
    try {
      const processedDataUrl = await processUploadedSignatureOrSealFile(file, kind);
      const payload =
        kind === 'signature'
          ? { eSignatureDataUrl: processedDataUrl }
          : { commonSealDataUrl: processedDataUrl };
      const res = await mybukApi.updateOrgSettings(org.id, payload);
      const updatedOrg = { ...org, ...res.organization };
      if (kind === 'signature') {
        setESignatureDataUrl(updatedOrg.eSignatureDataUrl || processedDataUrl);
      } else {
        setCommonSealDataUrl(updatedOrg.commonSealDataUrl || processedDataUrl);
      }
      onOrgUpdated(updatedOrg);
      setNotice(
        kind === 'signature'
          ? 'Entity e-Signature saved and ready for IRC forms.'
          : 'Entity Common Seal saved and ready for IRC forms.'
      );
    } catch (err: any) {
      setError(
        err?.message ||
          (kind === 'signature'
            ? 'Could not upload entity e-signature.'
            : 'Could not upload entity common seal.')
      );
    } finally {
      setAssetBusy(null);
    }
  };

  const handleRemoveEntityImage = async (kind: 'signature' | 'seal') => {
    setAssetBusy(kind);
    setNotice('');
    setError('');
    try {
      const payload =
        kind === 'signature' ? { eSignatureDataUrl: '' } : { commonSealDataUrl: '' };
      const res = await mybukApi.updateOrgSettings(org.id, payload);
      const updatedOrg = { ...org, ...res.organization };
      if (kind === 'signature') {
        setESignatureDataUrl('');
      } else {
        setCommonSealDataUrl('');
      }
      onOrgUpdated(updatedOrg);
      setNotice(
        kind === 'signature'
          ? 'Entity e-Signature removed.'
          : 'Entity Common Seal removed.'
      );
    } catch (err: any) {
      setError(err?.message || 'Could not remove uploaded image.');
    } finally {
      setAssetBusy(null);
    }
  };

  const hasToken = Boolean(getWorkspaceAccessToken());

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Profile</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Account details, active entity summary, and IRC e-Signature & Common Seal
          </p>
        </div>
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold text-gray-200 bg-[#2b2f36] border border-gray-700 hover:border-[#f5a623] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <Settings className="w-4 h-4 text-[#f5a623]" />
            Company & Team Settings
          </button>
        )}
      </div>

      {notice && <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-300 text-xs rounded-xl p-3">{notice}</div>}
      {error && <div className="bg-red-950/60 border border-red-800/80 text-red-300 text-xs rounded-xl p-3">{error}</div>}

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="font-display text-sm font-semibold text-white">Account & Active Entity</div>
            {!editing && (
              <button
                type="button"
                onClick={handleStartEdit}
                className="min-h-[40px] px-3 py-2 text-xs font-semibold text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] hover:text-[#f5a623] rounded-lg inline-flex items-center gap-1.5 transition"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
          </div>

          {editing ? (
            <form onSubmit={handleSaveProfile} className="space-y-3 text-xs">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="profile-account-name" className="block text-xs font-medium text-gray-300 mb-1">
                    Account Name *
                  </label>
                  <input
                    id="profile-account-name"
                    type="text"
                    required
                    maxLength={200}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="profile-email-readonly" className="block text-xs font-medium text-gray-300 mb-1">
                    Signed-in Email
                  </label>
                  <input
                    id="profile-email-readonly"
                    type="text"
                    readOnly
                    disabled
                    value={user?.email || org.driveConnectedEmail || '—'}
                    className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24]/60 border border-gray-800 text-gray-400 rounded-xl cursor-not-allowed"
                  />
                </div>
                <div>
                  <label htmlFor="profile-business-name" className="block text-xs font-medium text-gray-300 mb-1">
                    Business Name *
                  </label>
                  <input
                    id="profile-business-name"
                    type="text"
                    required={canEditOrg}
                    disabled={!canEditOrg}
                    maxLength={200}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50"
                  />
                </div>
                <div>
                  <label htmlFor="profile-legal-name" className="block text-xs font-medium text-gray-300 mb-1">
                    Registered Legal Name
                  </label>
                  <input
                    id="profile-legal-name"
                    type="text"
                    disabled={!canEditOrg}
                    maxLength={200}
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50"
                  />
                </div>
                <div>
                  <label htmlFor="profile-irc-tin" className="block text-xs font-medium text-gray-300 mb-1">
                    IRC TIN Number
                  </label>
                  <input
                    id="profile-irc-tin"
                    type="text"
                    disabled={!canEditOrg}
                    maxLength={100}
                    value={tinNumber}
                    onChange={(e) => setTinNumber(e.target.value)}
                    placeholder="e.g. 500123456"
                    className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none disabled:opacity-50"
                  />
                </div>
                <div>
                  <label htmlFor="profile-contact-email" className="block text-xs font-medium text-gray-300 mb-1">Tax / Contact Email</label>
                  <input id="profile-contact-email" type="email" disabled={!canEditOrg} maxLength={320} value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="profile-contact-phone" className="block text-xs font-medium text-gray-300 mb-1">Contact / Phone Number</label>
                  <input id="profile-contact-phone" type="text" disabled={!canEditOrg} maxLength={60} value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="profile-street-address" className="block text-xs font-medium text-gray-300 mb-1">Street / Section / Lot</label>
                  <input id="profile-street-address" type="text" disabled={!canEditOrg} maxLength={500} value={streetAddress} onChange={(e) => setStreetAddress(e.target.value)} className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="profile-po-box" className="block text-xs font-medium text-gray-300 mb-1">P.O. Box</label>
                  <input id="profile-po-box" type="text" disabled={!canEditOrg} maxLength={100} value={poBox} onChange={(e) => setPoBox(e.target.value)} className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="profile-city" className="block text-xs font-medium text-gray-300 mb-1">City / Post Office</label>
                  <input id="profile-city" type="text" disabled={!canEditOrg} maxLength={100} value={city} onChange={(e) => setCity(e.target.value)} className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="profile-province" className="block text-xs font-medium text-gray-300 mb-1">Province</label>
                  <input id="profile-province" type="text" disabled={!canEditOrg} maxLength={100} value={province} onChange={(e) => setProvince(e.target.value)} className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="profile-postal-code" className="block text-xs font-medium text-gray-300 mb-1">Postal Code</label>
                  <input id="profile-postal-code" type="text" disabled={!canEditOrg} maxLength={20} value={postalCode} onChange={(e) => setPostalCode(e.target.value)} className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50" />
                </div>
                <div>
                  <label htmlFor="profile-entity-type" className="block text-xs font-medium text-gray-300 mb-1">
                    Entity Type
                  </label>
                  <select
                    id="profile-entity-type"
                    disabled={!canEditOrg}
                    value={entityType}
                    onChange={(e) => setEntityType(e.target.value === 'company' ? 'company' : 'business')}
                    className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50"
                  >
                    <option value="business">Business / Sole Trader (Form I)</option>
                    <option value="company">Company (Form C)</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="profile-accounting-basis" className="block text-xs font-medium text-gray-300 mb-1">
                    Accounting Basis
                  </label>
                  <select
                    id="profile-accounting-basis"
                    disabled={!canEditOrg}
                    value={accountingBasis}
                    onChange={(e) => setAccountingBasis(e.target.value === 'cash' ? 'cash' : 'accrual')}
                    className="w-full min-h-[40px] px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none disabled:opacity-50"
                  >
                    <option value="accrual">Accrual</option>
                    <option value="cash">Cash Basis</option>
                  </select>
                </div>
                <div className="flex items-end pb-2">
                  <label className="flex items-center gap-2 text-xs text-gray-300">
                    <input
                      type="checkbox"
                      disabled={!canEditOrg}
                      checked={gstRegistered}
                      onChange={(e) => setGstRegistered(e.target.checked)}
                      className="rounded border-gray-600 accent-[#f5a623]"
                    />
                    GST Registered (10%)
                  </label>
                </div>
              </div>

              {!canEditOrg && (
                <p className="text-[11px] text-gray-400">
                  Only an Owner or Admin can edit business entity details.
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-800">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={savingProfile}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold text-gray-300 bg-[#1c1f24] border border-gray-700 hover:bg-gray-800 rounded-xl transition disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  aria-busy={savingProfile}
                  className="min-h-[40px] px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl transition disabled:opacity-50"
                >
                  {savingProfile ? 'Saving...' : 'Save Profile'}
                </button>
              </div>
            </form>
          ) : (
            <div className="divide-y divide-gray-800 text-xs">
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">Account Name</span>
                <span className="font-medium text-white text-right">{user?.displayName || 'MyBUK Account'}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">Signed-in Email</span>
                <span className="font-medium text-white text-right truncate">{user?.email || org.driveConnectedEmail || '—'}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">Workspace Connection</span>
                <div className="flex items-center gap-2 text-right">
                  <span className="text-gray-200">
                    {getWorkspaceMailLabel()} · {getWorkspaceDriveLabel()} · {hasToken ? 'Connected' : 'Reconnect required'}
                  </span>
                  {onRefreshConnection && (
                    <button
                      type="button"
                      onClick={onRefreshConnection}
                      disabled={refreshBusy}
                      aria-label="Refresh workspace connection"
                      title="Refresh workspace connection"
                      className="w-10 h-10 rounded-lg bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] text-gray-300 hover:text-[#f5a623] inline-flex items-center justify-center transition disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${refreshBusy ? 'animate-spin' : ''}`} />
                    </button>
                  )}
                </div>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">Business Name</span>
                <span className="font-medium text-white text-right">{org.name}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">Registered Legal Name</span>
                <span className="font-medium text-white text-right">{org.legalName || org.name}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">Entity Type</span>
                <span className="text-gray-200 text-right">
                  {org.entityType === 'company' ? 'Company (IRC Form C)' : 'Business / Sole Trader (IRC Form I)'}
                </span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">IRC TIN Number</span>
                <span className="font-ledger text-white text-right">{(org.tinNumber || '').trim() || 'Not set'}</span>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <span className="text-gray-400">Accounting Setup</span>
                <span className="text-gray-200 text-right">
                  {org.currency} · {org.accountingBasis === 'accrual' ? 'Accrual' : 'Cash Basis'} · {org.gstRegistered ? 'GST Registered (10%)' : 'GST Not Registered'}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-4">
          <div>
            <div className="font-display text-sm font-semibold text-white">Entity e-Signature & Common Seal</div>
            <p className="text-xs text-gray-400 mt-0.5">
              Background is removed automatically on upload and placed onto Form G1, S1, S2, S6, Form C, and Form I returns.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-gray-200">Entity e-Signature</span>
                <div className="flex items-center gap-1.5">
                  <UploadActionMenu
                    label=""
                    ariaLabel="Upload Entity e-Signature"
                    fileAccept="image/*"
                    photoAccept="image/*"
                    disabled={assetBusy !== null}
                    onFileSelected={(file) => void handleEntityImageUpload('signature', file)}
                    className="w-10 h-10 bg-[#2b2f36] border border-gray-700 hover:border-[#f5a623] text-gray-100 rounded-lg inline-flex items-center justify-center transition disabled:opacity-50"
                  />
                  {eSignatureDataUrl && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveEntityImage('signature')}
                      disabled={assetBusy !== null}
                      aria-label="Remove Entity e-Signature"
                      title="Remove Entity e-Signature"
                      className="w-10 h-10 bg-[#2b2f36] border border-gray-700 hover:border-red-500/70 text-gray-400 hover:text-red-300 rounded-lg inline-flex items-center justify-center transition disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {eSignatureDataUrl ? (
                <div className="h-32 bg-[conic-gradient(#eef2f7_90deg,#ffffff_90deg_180deg,#eef2f7_180deg_270deg,#ffffff_270deg)] bg-[length:14px_14px] rounded-lg border border-gray-600/60 flex items-center justify-center p-2 overflow-hidden">
                  <img
                    src={eSignatureDataUrl}
                    alt="Entity e-Signature preview"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              ) : (
                <div className="h-32 rounded-lg border border-dashed border-gray-700 flex items-center justify-center text-[11px] text-gray-500 px-3 text-center">
                  {assetBusy === 'signature' ? 'Removing background & saving...' : 'No e-Signature uploaded'}
                </div>
              )}
            </div>

            <div className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-gray-200">Entity Common Seal</span>
                <div className="flex items-center gap-1.5">
                  <UploadActionMenu
                    label=""
                    ariaLabel="Upload Entity Common Seal"
                    fileAccept="image/*"
                    photoAccept="image/*"
                    disabled={assetBusy !== null}
                    onFileSelected={(file) => void handleEntityImageUpload('seal', file)}
                    className="w-10 h-10 bg-[#2b2f36] border border-gray-700 hover:border-[#f5a623] text-gray-100 rounded-lg inline-flex items-center justify-center transition disabled:opacity-50"
                  />
                  {commonSealDataUrl && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveEntityImage('seal')}
                      disabled={assetBusy !== null}
                      aria-label="Remove Entity Common Seal"
                      title="Remove Entity Common Seal"
                      className="w-10 h-10 bg-[#2b2f36] border border-gray-700 hover:border-red-500/70 text-gray-400 hover:text-red-300 rounded-lg inline-flex items-center justify-center transition disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {commonSealDataUrl ? (
                <div className="h-32 bg-[conic-gradient(#eef2f7_90deg,#ffffff_90deg_180deg,#eef2f7_180deg_270deg,#ffffff_270deg)] bg-[length:14px_14px] rounded-lg border border-gray-600/60 flex items-center justify-center p-2 overflow-hidden">
                  <img
                    src={commonSealDataUrl}
                    alt="Entity Common Seal preview"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
              ) : (
                <div className="h-32 rounded-lg border border-dashed border-gray-700 flex items-center justify-center text-[11px] text-gray-500 px-3 text-center">
                  {assetBusy === 'seal' ? 'Removing background & saving...' : 'No Common Seal uploaded'}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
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
  const [tinNumber, setTinNumber] = useState((org.tinNumber || '').trim());
  const [industrySelections, setIndustrySelections] = useState<IndustryId[]>(() =>
    getIndustryIds(org.industries, org.industry)
  );
  const [gstRegistered, setGstRegistered] = useState(org.gstRegistered);
  const [accountingBasis, setAccountingBasis] = useState<'accrual' | 'cash'>(org.accountingBasis);
  const [subscriptionPlan, setSubscriptionPlan] = useState(org.subscriptionPlan);

  const [members, setMembers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>('bookkeeper');
  const [showNewBiz, setShowNewBiz] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSeedDemoData = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await mybukApi.seedDemoData(org.id);
      setNotice(
        result.seededCount
          ? `Populated ${result.seededCount} demo records across MyBUK.`
          : 'Demo records are already populated; no duplicates were added.'
      );
      await loadExtra();
      onRefresh?.();
    } catch (err: any) {
      setError(err?.message || 'Could not populate demo data.');
    } finally {
      setBusy(false);
    }
  };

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
    void loadExtra();
  }, [org.id]);

  useEffect(() => {
    setName(org.name);
    setTinNumber((org.tinNumber || '').trim());
    setIndustrySelections(getIndustryIds(org.industries, org.industry));
    setGstRegistered(org.gstRegistered);
    setAccountingBasis(org.accountingBasis);
    setSubscriptionPlan(org.subscriptionPlan);
  }, [
    org.id,
    org.name,
    org.tinNumber,
    org.industry,
    org.industries,
    org.gstRegistered,
    org.accountingBasis,
    org.subscriptionPlan,
  ]);

  const selectedIndustryIds = getIndustryIds(industrySelections);
  const selectedIndustryProfiles = getIndustryProfiles(selectedIndustryIds);
  const industryAccountCount = new Set(
    selectedIndustryProfiles.flatMap((profile) => profile.accounts.map((account) => account.code))
  ).size;

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const res = await mybukApi.updateOrgSettings(org.id, {
        name,
        tinNumber,
        ...(selectedIndustryIds.length
          ? {
              industry: selectedIndustryIds[0],
              ...(selectedIndustryIds.length > 1 || Array.isArray(org.industries)
                ? { industries: selectedIndustryIds }
                : {}),
            }
          : {}),
        gstRegistered,
        accountingBasis,
        subscriptionPlan,
      });
      const updatedOrg = { ...org, ...res.organization };
      onOrgUpdated(updatedOrg);
      const token = getWorkspaceAccessToken();
      if (token) {
        void autoMapClientDriveWorkspace({
          accessToken: token,
          org: updatedOrg,
        }).then((mapped) => {
          if (mapped.updatedOrg) onOrgUpdated(mapped.updatedOrg);
        }).catch(() => {});
      }
      setNotice('Organization settings saved.');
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
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSeedDemoData()}
            disabled={busy}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-amber-400 hover:bg-amber-300 rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition disabled:opacity-50"
          >
            <Database className="w-4 h-4" />
            {busy ? 'Populating...' : 'Populate Demo Data'}
          </button>
          <button
            type="button"
            onClick={() => setShowNewBiz(true)}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0 transition"
          >
            <Plus className="w-4 h-4" /> Create Additional Business
          </button>
        </div>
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
              <input type="text" value={tinNumber || ''} placeholder="e.g. 500123456" onChange={(e) => setTinNumber(e.target.value)} className="w-full px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl font-ledger focus:border-[#f5a623] focus:outline-none" />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Industries</label>
              <IndustrySelectorList
                industries={industrySelections}
                onChange={setIndustrySelections}
                selectClassName="w-full min-w-0 px-3 py-2 text-xs bg-[#1c1f24] border border-gray-700 text-white rounded-xl focus:border-[#f5a623] focus:outline-none"
              />
              <p className="text-[10px] text-gray-500 mt-1">
                {selectedIndustryIds.length
                  ? `Adds up to ${industryAccountCount} missing starter accounts and combines industry recommendations. Existing accounts are kept.`
                  : 'Choose one or more industries to tailor starter accounts, recommendations and Drive folders.'}
              </p>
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
          <button type="submit" disabled={busy} aria-busy={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl transition">
            {busy ? 'Saving...' : 'Save Business Profile'}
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
                    <div className="text-[11px] text-gray-400">
                      {o.currency} · {o.subscriptionPlan} plan · {getIndustryProfiles(o.industries, o.industry).map((profile) => profile.label).join(', ') || 'Industry not set'}
                    </div>
                  </div>
                </div>
                <StatusDotLabel tone={o.id === org.id ? 'teal' : 'slate'}>{o.memberRole}</StatusDotLabel>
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
                  <td className="px-3 py-2"><StatusDotLabel tone="emerald">{m.status}</StatusDotLabel></td>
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
              }).then((mapped) => {
                if (mapped.updatedOrg) onOrgUpdated(mapped.updatedOrg);
              }).catch(() => {});
            }
          }}
        />
      </Modal>
    </div>
  );
}
