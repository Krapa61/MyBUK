import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  Printer,
  Lock,
  Unlock,
  Plus,
  RotateCcw,
  ExternalLink,
  Trash2,
  Search,
} from 'lucide-react';
import {
  mybukApi,
  type Account,
  type Organization,
  type TrialBalanceReport,
} from '../services/mybukApi';
import { syncDriveFolderInteraction } from '../lib/workspaceClient';
import { Modal } from './Modal';
import { ConfirmActionModal, StatusTag, downloadCsv, formatMoney, formatNumber, triggerPrint } from './Formatters';

const darkInput = 'px-3 py-2 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl focus:outline-none focus:border-[#f5a623]';

export function AccountDrillDownModal({
  org,
  accountId,
  startDate,
  endDate,
  onClose,
}: {
  org: Organization;
  accountId: number | null;
  startDate?: string;
  endDate?: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<{ account: Account; transactions: any[] } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!accountId) {
      setData(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError('');
    mybukApi
      .getDrillDown(org.id, accountId, startDate, endDate)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: any) => {
        if (active) setError(err?.message || 'Failed to load account ledger.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [org.id, accountId, startDate, endDate]);

  return (
    <Modal
      isOpen={Boolean(accountId)}
      onClose={onClose}
      title={data ? `${data.account.code} · ${data.account.name} — Ledger Drill-Down` : 'Account Ledger Drill-Down'}
      size="xl"
      printable
    >
      {loading && <div className="py-8 text-center text-xs text-gray-400">Loading General Ledger lines...</div>}
      {error && <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">{error}</div>}
      {data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-300 bg-[#1c1f24] border border-gray-700 rounded-xl px-3.5 py-2.5">
            <div>
              <span className="font-semibold text-white uppercase">{data.account.accountType}</span> · Normal{' '}
              <span className="uppercase">{data.account.normalBalance}</span> · Tax Code {data.account.taxCode}
            </div>
            <div>
              Opening: Dr <span className="font-ledger">{formatNumber(data.account.openingDebitCents)}</span> / Cr{' '}
              <span className="font-ledger">{formatNumber(data.account.openingCreditCents)}</span>
            </div>
          </div>

          {data.transactions.length === 0 ? (
            <div className="py-8 text-center text-xs text-gray-400">
              No posted ledger movements for this account in the selected date range.
            </div>
          ) : (
            <div className="overflow-x-auto border border-gray-700 rounded-xl">
              <table className="w-full text-xs">
                <thead className="bg-[#1c1f24] text-gray-400 border-b border-gray-700">
                  <tr>
                    <th className="text-left px-3 py-2 font-medium">Date</th>
                    <th className="text-left px-3 py-2 font-medium">Journal #</th>
                    <th className="text-left px-3 py-2 font-medium">Description</th>
                    <th className="text-left px-3 py-2 font-medium">Ref / Source</th>
                    <th className="text-right px-3 py-2 font-medium">Debit</th>
                    <th className="text-right px-3 py-2 font-medium">Credit</th>
                    <th className="text-left px-3 py-2 font-medium">Supporting Doc</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-700/70">
                  {data.transactions.map((t) => (
                    <tr key={t.lineId} className="hover:bg-[#343942]/50">
                      <td className="px-3 py-2 font-ledger whitespace-nowrap">{t.entryDate}</td>
                      <td className="px-3 py-2 font-ledger whitespace-nowrap text-gray-200">{t.journalNumber}</td>
                      <td className="px-3 py-2 text-gray-100">{t.lineDescription || t.journalDescription}</td>
                      <td className="px-3 py-2 text-gray-400 whitespace-nowrap">
                        {t.reference || t.sourceModule}
                      </td>
                      <td className="px-3 py-2 text-right font-ledger">
                        {t.debitCents > 0 ? formatNumber(t.debitCents) : '-'}
                      </td>
                      <td className="px-3 py-2 text-right font-ledger">
                        {t.creditCents > 0 ? formatNumber(t.creditCents) : '-'}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {t.document?.driveWebViewLink ? (
                          <a
                            href={t.document.driveWebViewLink}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[#f5a623] hover:underline font-medium"
                          >
                            {t.document.fileName} <ExternalLink className="w-3 h-3" />
                          </a>
                        ) : t.document ? (
                          <span className="text-gray-300">{t.document.fileName}</span>
                        ) : (
                          <span className="text-gray-500">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-700 no-print">
            <button
              type="button"
              onClick={() => triggerPrint({ modalOnly: true })}
              className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-600 rounded-lg inline-flex items-center gap-1.5 text-gray-200 hover:bg-gray-800"
            >
              <Printer className="w-3.5 h-3.5" /> Print Ledger
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 text-xs font-medium bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300 hover:bg-gray-800"
            >
              Back
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export function TrialBalanceView({
  org,
  trialBalance,
  periods,
  startDate,
  endDate,
  onChangeDates,
  onRefresh,
  onDrillDown,
}: {
  org: Organization;
  trialBalance: TrialBalanceReport | null;
  periods: any[];
  startDate: string;
  endDate: string;
  onChangeDates: (start: string, end: string) => void;
  onRefresh: () => void;
  onDrillDown: (accountId: number) => void;
}) {
  const [filterZero, setFilterZero] = useState(false);
  const [search, setSearch] = useState('');
  const [busyPeriodId, setBusyPeriodId] = useState<number | null>(null);
  const [reopenTarget, setReopenTarget] = useState<any | null>(null);
  const [reopenReason, setReopenReason] = useState('');
  const [periodError, setPeriodError] = useState('');

  const year = new Date().getUTCFullYear();
  const applyPreset = (preset: 'month' | 'quarter' | 'ytd') => {
    const now = new Date();
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    if (preset === 'month') {
      const s = `${y}-${String(m + 1).padStart(2, '0')}-01`;
      const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
      onChangeDates(s, `${y}-${String(m + 1).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
    } else if (preset === 'quarter') {
      const qStart = Math.floor(m / 3) * 3;
      const s = `${y}-${String(qStart + 1).padStart(2, '0')}-01`;
      const lastDay = new Date(Date.UTC(y, qStart + 3, 0)).getUTCDate();
      onChangeDates(s, `${y}-${String(qStart + 3).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`);
    } else {
      onChangeDates(`${y}-01-01`, `${y}-12-31`);
    }
  };

  const handleClosePeriod = async (periodId: number) => {
    setBusyPeriodId(periodId);
    setPeriodError('');
    try {
      await mybukApi.closePeriod(org.id, periodId);
      onRefresh();
    } catch (err: any) {
      setPeriodError(err?.message || 'Unable to close accounting period.');
    } finally {
      setBusyPeriodId(null);
    }
  };

  const handleReopenPeriod = async () => {
    if (!reopenTarget || !reopenReason.trim()) return;
    setBusyPeriodId(reopenTarget.id);
    setPeriodError('');
    try {
      await mybukApi.reopenPeriod(org.id, reopenTarget.id, reopenReason.trim());
      setReopenTarget(null);
      setReopenReason('');
      onRefresh();
    } catch (err: any) {
      setPeriodError(err?.message || 'Unable to reopen accounting period.');
    } finally {
      setBusyPeriodId(null);
    }
  };

  const filteredRows = (trialBalance?.rows || []).filter((r) => {
    if (
      filterZero &&
      r.openingDebitCents === 0 &&
      r.openingCreditCents === 0 &&
      r.periodDebitCents === 0 &&
      r.periodCreditCents === 0 &&
      r.closingDebitCents === 0 &&
      r.closingCreditCents === 0
    ) {
      return false;
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      return r.code.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.accountType.toLowerCase().includes(q);
    }
    return true;
  });

  const handleExportCsv = () => {
    if (!trialBalance) return;
    downloadCsv(
      `MyBUK_Trial_Balance_${startDate}_to_${endDate}.csv`,
      [
        'Code',
        'Account Name',
        'Type',
        'Opening Debit',
        'Opening Credit',
        'Period Debit',
        'Period Credit',
        'Closing Debit',
        'Closing Credit',
      ],
      trialBalance.rows.map((r) => [
        r.code,
        r.name,
        r.accountType,
        (r.openingDebitCents / 100).toFixed(2),
        (r.openingCreditCents / 100).toFixed(2),
        (r.periodDebitCents / 100).toFixed(2),
        (r.periodCreditCents / 100).toFixed(2),
        (r.closingDebitCents / 100).toFixed(2),
        (r.closingCreditCents / 100).toFixed(2),
      ])
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Trial Balance Central Control</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Mandatory mathematical verification gate between General Ledger and Financial Statements
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!trialBalance}
            className="px-3 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => triggerPrint()}
            className="px-3 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Period Filter Bar */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 flex flex-wrap items-end justify-between gap-4 no-print">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-medium text-gray-400 mb-1">Start Date</label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => onChangeDates(e.target.value, endDate)}
              className={`${darkInput} font-ledger py-1.5`}
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-gray-400 mb-1">End Date</label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => onChangeDates(startDate, e.target.value)}
              className={`${darkInput} font-ledger py-1.5`}
            />
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyPreset('month')}
              className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-200 hover:bg-gray-800"
            >
              This Month
            </button>
            <button
              type="button"
              onClick={() => applyPreset('quarter')}
              className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-200 hover:bg-gray-800"
            >
              This Quarter
            </button>
            <button
              type="button"
              onClick={() => applyPreset('ytd')}
              className="px-2.5 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-200 hover:bg-gray-800"
            >
              FY {year}
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter account code or name..."
              className="pl-8 pr-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg w-52"
            />
          </div>
          <label className="flex items-center gap-1.5 text-xs text-gray-300 cursor-pointer">
            <input
              type="checkbox"
              checked={filterZero}
              onChange={(e) => setFilterZero(e.target.checked)}
              className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623]"
            />
            Hide zero rows
          </label>
        </div>
      </div>

      {/* Balance Verification Summary */}
      {trialBalance && (
        <div
          className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 ${
            trialBalance.isBalanced ? 'bg-emerald-950/35 border-emerald-800/70' : 'bg-red-950/50 border-red-800/80'
          }`}
        >
          <div className="flex items-center gap-3">
            {trialBalance.isBalanced ? (
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            ) : (
              <XCircle className="w-5 h-5 text-red-400" />
            )}
            <div>
              <div className="text-sm font-semibold text-white">
                {trialBalance.isBalanced
                  ? 'BALANCED: Total Debits Equal Total Credits'
                  : `UNBALANCED ALERT: Difference of ${formatMoney(trialBalance.differenceCents, org.currency)}`}
              </div>
              <div className="text-xs text-gray-300">
                Closing Debits {formatMoney(trialBalance.totals.closingDebitCents, org.currency)} vs Closing Credits{' '}
                {formatMoney(trialBalance.totals.closingCreditCents, org.currency)}
              </div>
            </div>
          </div>
          <StatusTag tone={trialBalance.isBalanced ? 'emerald' : 'rose'}>
            {trialBalance.isBalanced ? 'Statements Verified' : 'Statements Blocked'}
          </StatusTag>
        </div>
      )}

      {/* 10 Validation Controls */}
      {trialBalance && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-3">
          <div className="font-display text-sm font-semibold text-white">
            Automated Accounting Control Checks (10 Controls)
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            {trialBalance.controls.map((c) => (
              <div key={c.code} className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3 space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="text-xs font-semibold text-gray-100 truncate">{c.label}</span>
                  {c.status === 'pass' ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : c.status === 'warn' ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                  )}
                </div>
                <div className="text-[11px] text-gray-400 leading-snug">{c.detail}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Main Trial Balance Table */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Code</th>
                <th className="text-left px-4 py-2.5 font-semibold">Account Name</th>
                <th className="text-left px-4 py-2.5 font-semibold">Type</th>
                <th className="text-right px-3 py-2.5 font-semibold">Opening Dr</th>
                <th className="text-right px-3 py-2.5 font-semibold">Opening Cr</th>
                <th className="text-right px-3 py-2.5 font-semibold">Period Dr</th>
                <th className="text-right px-3 py-2.5 font-semibold">Period Cr</th>
                <th className="text-right px-3 py-2.5 font-semibold">Closing Dr</th>
                <th className="text-right px-4 py-2.5 font-semibold">Closing Cr</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/60">
              {filteredRows.map((row) => (
                <tr
                  key={row.accountId}
                  onClick={() => onDrillDown(row.accountId)}
                  className="hover:bg-[#343942]/60 cursor-pointer transition"
                  title="Click to inspect General Ledger lines"
                >
                  <td className="px-4 py-2 font-ledger font-medium text-gray-300">{row.code}</td>
                  <td className="px-4 py-2 text-white font-medium">
                    {row.name}
                    {row.unusualBalance && (
                      <span className="ml-2 text-[10px] text-amber-400 font-normal">Contra balance</span>
                    )}
                  </td>
                  <td className="px-4 py-2 text-gray-400 uppercase text-[11px]">{row.accountType}</td>
                  <td className="px-3 py-2 text-right font-ledger text-gray-400">
                    {row.openingDebitCents > 0 ? formatNumber(row.openingDebitCents) : '-'}
                  </td>
                  <td className="px-3 py-2 text-right font-ledger text-gray-400">
                    {row.openingCreditCents > 0 ? formatNumber(row.openingCreditCents) : '-'}
                  </td>
                  <td className="px-3 py-2 text-right font-ledger text-gray-300">
                    {row.periodDebitCents > 0 ? formatNumber(row.periodDebitCents) : '-'}
                  </td>
                  <td className="px-3 py-2 text-right font-ledger text-gray-300">
                    {row.periodCreditCents > 0 ? formatNumber(row.periodCreditCents) : '-'}
                  </td>
                  <td className="px-3 py-2 text-right font-ledger font-semibold text-white">
                    {row.closingDebitCents > 0 ? formatNumber(row.closingDebitCents) : '-'}
                  </td>
                  <td className="px-4 py-2 text-right font-ledger font-semibold text-white">
                    {row.closingCreditCents > 0 ? formatNumber(row.closingCreditCents) : '-'}
                  </td>
                </tr>
              ))}
            </tbody>
            {trialBalance && (
              <tfoot className="bg-[#1c1f24] border-t-2 border-gray-600 font-semibold text-white">
                <tr>
                  <td colSpan={3} className="px-4 py-3 text-right uppercase text-[11px]">
                    Trial Balance Totals ({org.currency})
                  </td>
                  <td className="px-3 py-3 text-right font-ledger">
                    {formatNumber(trialBalance.totals.openingDebitCents)}
                  </td>
                  <td className="px-3 py-3 text-right font-ledger">
                    {formatNumber(trialBalance.totals.openingCreditCents)}
                  </td>
                  <td className="px-3 py-3 text-right font-ledger">
                    {formatNumber(trialBalance.totals.periodDebitCents)}
                  </td>
                  <td className="px-3 py-3 text-right font-ledger">
                    {formatNumber(trialBalance.totals.periodCreditCents)}
                  </td>
                  <td className="px-3 py-3 text-right font-ledger text-[#f5a623]">
                    {formatNumber(trialBalance.totals.closingDebitCents)}
                  </td>
                  <td className="px-4 py-3 text-right font-ledger text-[#f5a623]">
                    {formatNumber(trialBalance.totals.closingCreditCents)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Period Closing Controls */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-3 no-print">
        <div>
          <h2 className="font-display text-sm font-semibold text-white">
            Accounting Period Closing Controls
          </h2>
          <p className="text-xs text-gray-400">
            Closed periods prevent unauthorized backdated entries. Admins can reopen with an audit reason.
          </p>
        </div>
        {periodError && (
          <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-2.5">
            {periodError}
          </div>
        )}
        <div className="grid sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
          {periods.map((p) => (
            <div key={p.id} className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3 flex items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-white">{p.name}</div>
                <div className="text-[11px] font-ledger text-gray-400">
                  {p.startDate} to {p.endDate}
                </div>
              </div>
              {p.status === 'open' ? (
                <button
                  type="button"
                  disabled={busyPeriodId === p.id}
                  onClick={() => handleClosePeriod(p.id)}
                  className="px-2.5 py-1 text-[11px] font-medium bg-[#2b2f36] hover:bg-[#343942] text-gray-200 border border-gray-600 rounded-lg flex items-center gap-1 whitespace-nowrap"
                >
                  <Lock className="w-3 h-3" /> Close
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busyPeriodId === p.id}
                  onClick={() => setReopenTarget(p)}
                  className="px-2.5 py-1 text-[11px] font-medium bg-amber-950/60 hover:bg-amber-900/60 text-amber-300 border border-amber-700/70 rounded-lg flex items-center gap-1 whitespace-nowrap"
                >
                  <Unlock className="w-3 h-3" /> Reopen
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <Modal
        isOpen={Boolean(reopenTarget)}
        onClose={() => setReopenTarget(null)}
        title={`Reopen Closed Period: ${reopenTarget?.name || ''}`}
      >
        <div className="space-y-4">
          <p className="text-xs text-gray-300">
            Reopening a closed accounting period is logged in the immutable Audit Trail. Enter the authorization reason:
          </p>
          <input
            type="text"
            value={reopenReason}
            onChange={(e) => setReopenReason(e.target.value)}
            placeholder="e.g. Auditor requested year-end depreciation accrual adjustment"
            className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setReopenTarget(null)}
              className="px-3.5 py-2 text-xs font-medium bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!reopenReason.trim() || busyPeriodId === reopenTarget?.id}
              onClick={handleReopenPeriod}
              className="px-4 py-2 text-xs font-bold bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 rounded-xl disabled:opacity-50"
            >
              Authorize Reopen
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export function JournalsAndLedgerView({
  org,
  accounts,
  journals,
  onRefresh,
  onOrgUpdated,
}: {
  org: Organization;
  accounts: Account[];
  journals: any[];
  onRefresh: () => void;
  onOrgUpdated?: (org: Organization) => void;
}) {
  const [showCreate, setShowCreate] = useState(false);
  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [entryType, setEntryType] = useState<'standard' | 'opening' | 'adjusting' | 'recurring'>('standard');
  const [reference, setReference] = useState('');
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<Array<{ accountId: number; description: string; debitAmount: string; creditAmount: string }>>([
    { accountId: accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
    { accountId: accounts[1]?.id || accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
  ]);
  const [saveAsDraft, setSaveAsDraft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reverseTarget, setReverseTarget] = useState<any | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  useEffect(() => {
    if (accounts.length >= 2 && lines[0].accountId === 0) {
      setLines([
        { accountId: accounts[0].id, description: '', debitAmount: '', creditAmount: '' },
        { accountId: accounts[1].id, description: '', debitAmount: '', creditAmount: '' },
      ]);
    }
  }, [accounts]);

  const totalDebit = lines.reduce((acc, l) => acc + (Number(l.debitAmount) || 0), 0);
  const totalCredit = lines.reduce((acc, l) => acc + (Number(l.creditAmount) || 0), 0);
  const diff = Math.round((totalDebit - totalCredit) * 100) / 100;
  const isBalanced = totalDebit > 0 && Math.abs(diff) < 0.001;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isBalanced) {
      setError('Total Debits must equal Total Credits before saving or posting.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await mybukApi.createJournal(org.id, {
        entryDate,
        entryType,
        reference,
        description: description.trim() || 'Manual Journal Entry',
        status: saveAsDraft ? 'draft' : 'posted',
        lines: lines.map((l) => ({
          accountId: Number(l.accountId),
          description: l.description,
          debitAmount: Number(l.debitAmount) || 0,
          creditAmount: Number(l.creditAmount) || 0,
        })),
      });
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Supporting Documents', (entryDate || new Date().toISOString()).slice(0, 4)],
        onRootSynced: (_, upd) => {
          if (upd && onOrgUpdated) onOrgUpdated(upd);
        },
      });
      setShowCreate(false);
      setDescription('');
      setReference('');
      setLines([
        { accountId: accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
        { accountId: accounts[1]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
      ]);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to save journal entry.');
    } finally {
      setBusy(false);
    }
  };

  const handlePostDraft = async (journalId: number) => {
    setError('');
    try {
      await mybukApi.postJournal(org.id, journalId);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to post draft journal.');
    }
  };

  const handleReverse = async () => {
    if (!reverseTarget) return;
    setBusy(true);
    setError('');
    try {
      await mybukApi.reverseJournal(org.id, reverseTarget.id, reverseReason || 'Authorized correction reversal');
      setReverseTarget(null);
      setReverseReason('');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to reverse journal.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">General Ledger & Journals</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Immutable double-entry journal register · Corrections require reversing entries
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 no-print">
          <button
            type="button"
            onClick={() => triggerPrint()}
            className="px-3 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" /> Print Register
          </button>
          <button
            type="button"
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> New Journal Entry
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {journals.length === 0 ? (
          <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-8 text-center text-sm text-gray-400">
            No journal entries recorded yet. Click "New Journal Entry" to post opening balances or standard entries.
          </div>
        ) : (
          journals.map((j) => (
            <div key={j.id} className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
              <div className="px-5 py-3 bg-[#1c1f24] border-b border-gray-700 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-ledger text-xs font-bold text-white">{j.journalNumber}</span>
                  <span className="font-ledger text-xs text-gray-400">{j.entryDate}</span>
                  <StatusTag
                    tone={j.status === 'posted' ? 'emerald' : j.status === 'reversed' ? 'rose' : 'amber'}
                  >
                    {j.status}
                  </StatusTag>
                  <span className="text-xs text-gray-400 uppercase">{j.entryType}</span>
                  <span className="text-sm font-medium text-gray-100">{j.description}</span>
                </div>
                <div className="flex items-center gap-2">
                  {j.status === 'draft' && (
                    <button
                      type="button"
                      onClick={() => handlePostDraft(j.id)}
                      className="px-2.5 py-1 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f]"
                    >
                      Approve & Post
                    </button>
                  )}
                  {j.status === 'posted' && (
                    <button
                      type="button"
                      onClick={() => setReverseTarget(j)}
                      className="px-2.5 py-1 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-600 rounded-lg hover:bg-gray-700 flex items-center gap-1"
                    >
                      <RotateCcw className="w-3 h-3" /> Reverse
                    </button>
                  )}
                </div>
              </div>
              <table className="w-full text-xs">
                <thead className="text-gray-400 border-b border-gray-700/70">
                  <tr>
                    <th className="text-left px-5 py-2 font-medium">Account</th>
                    <th className="text-left px-4 py-2 font-medium">Line Memo</th>
                    <th className="text-right px-4 py-2 font-medium">Debit</th>
                    <th className="text-right px-5 py-2 font-medium">Credit</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-700/50">
                  {(j.lines || []).map((l: any) => (
                    <tr key={l.id}>
                      <td className="px-5 py-2 font-medium text-gray-100">
                        <span className="font-ledger text-gray-400 mr-2">{l.accountCode}</span>
                        {l.accountName}
                      </td>
                      <td className="px-4 py-2 text-gray-300">{l.description || '-'}</td>
                      <td className="px-4 py-2 text-right font-ledger">
                        {l.debitCents > 0 ? formatNumber(l.debitCents) : '-'}
                      </td>
                      <td className="px-5 py-2 text-right font-ledger">
                        {l.creditCents > 0 ? formatNumber(l.creditCents) : '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))
        )}
      </div>

      {/* Create Journal Modal */}
      <Modal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        title="New Double-Entry Journal"
        size="xl"
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Entry Date</label>
              <input
                type="date"
                required
                value={entryDate}
                onChange={(e) => setEntryDate(e.target.value)}
                className={`w-full ${darkInput} font-ledger`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Journal Type</label>
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value as any)}
                className={`w-full ${darkInput}`}
              >
                <option value="standard">Standard Journal</option>
                <option value="opening">Opening Balance Entry</option>
                <option value="adjusting">Adjusting Entry</option>
                <option value="recurring">Recurring Journal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Reference</label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. OB-2026"
                className={`w-full ${darkInput}`}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Narration / Description *</label>
            <input
              type="text"
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Record opening bank balance and owner share capital"
              className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl"
            />
          </div>

          <div className="border border-gray-700 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  <th className="text-left px-3 py-2">Account</th>
                  <th className="text-left px-3 py-2">Line Description</th>
                  <th className="text-right px-3 py-2 w-28">Debit ({org.currency})</th>
                  <th className="text-right px-3 py-2 w-28">Credit ({org.currency})</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700/60">
                {lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <select
                        value={l.accountId}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].accountId = Number(e.target.value);
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-xs"
                      >
                        {accounts.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} · {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="text"
                        value={l.description}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].description = e.target.value;
                          setLines(next);
                        }}
                        placeholder="Line memo"
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-xs"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={l.debitAmount}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].debitAmount = e.target.value;
                          if (Number(e.target.value) > 0) next[idx].creditAmount = '';
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-right font-ledger text-xs"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={l.creditAmount}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].creditAmount = e.target.value;
                          if (Number(e.target.value) > 0) next[idx].debitAmount = '';
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-right font-ledger text-xs"
                      />
                    </td>
                    <td className="p-2 text-center">
                      {lines.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                          className="text-gray-400 hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-[#1c1f24] border-t border-gray-700 font-semibold">
                <tr>
                  <td colSpan={2} className="px-3 py-2 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() =>
                        setLines([
                          ...lines,
                          { accountId: accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
                        ])
                      }
                      className="text-[#f5a623] hover:text-[#e0951f] text-xs font-semibold flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add Line
                    </button>
                    <span className={`text-xs ${isBalanced ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {isBalanced ? 'Balanced (Debits = Credits)' : `Difference: ${diff.toFixed(2)}`}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right font-ledger text-white">{totalDebit.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right font-ledger text-white">{totalCredit.toFixed(2)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 text-xs text-gray-300">
              <input
                type="checkbox"
                checked={saveAsDraft}
                onChange={(e) => setSaveAsDraft(e.target.checked)}
                className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623]"
              />
              Save as Draft (requires separate approval before posting)
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="px-3.5 py-2 text-xs font-medium bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || !isBalanced}
                className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl disabled:opacity-50"
              >
                {busy ? 'Posting...' : saveAsDraft ? 'Save Draft' : 'Approve & Post Journal'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Reverse Journal Modal */}
      <ConfirmActionModal
        isOpen={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        onConfirm={handleReverse}
        busy={busy}
        danger
        title={`Reverse Posted Journal ${reverseTarget?.journalNumber || ''}`}
        description="Posted journals are immutable for audit compliance. Confirming creates an equal-and-opposite reversing journal entry dated today."
        confirmLabel="Create Reversing Entry"
        details={
          <div className="space-y-2">
            <div>
              <strong>Original:</strong> {reverseTarget?.description}
            </div>
            <input
              type="text"
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Reason for reversal..."
              className="w-full px-2.5 py-1.5 text-xs bg-[#2b2f36] text-gray-100 border border-gray-600 rounded-lg"
            />
          </div>
        }
      />
    </div>
  );
}

export function ChartOfAccountsView({
  org,
  accounts,
  onRefresh,
}: {
  org: Organization;
  accounts: Account[];
  onRefresh: () => void;
}) {
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<'asset' | 'liability' | 'equity' | 'revenue' | 'cogs' | 'expense'>('expense');
  const [subType, setSubType] = useState('operating_expense');
  const [taxCode, setTaxCode] = useState('GST_10');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const visible = accounts.filter((a) => (typeFilter === 'all' ? true : a.accountType === typeFilter));

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await mybukApi.createAccount(org.id, { code, name, accountType, subType, taxCode });
      setShowAdd(false);
      setCode('');
      setName('');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to add account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Chart of Accounts</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {accounts.length} configured accounts · Standard PNG SME structure
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" /> Add Account
        </button>
      </div>

      <div className="flex flex-wrap gap-2">
        {['all', 'asset', 'liability', 'equity', 'revenue', 'cogs', 'expense'].map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTypeFilter(t)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border capitalize transition ${
              typeFilter === t
                ? 'bg-[#f5a623] text-gray-950 border-[#f5a623]'
                : 'bg-[#2b2f36] text-gray-300 border-gray-700 hover:bg-[#343942]'
            }`}
          >
            {t === 'cogs' ? 'COGS' : t}
          </button>
        ))}
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
            <tr>
              <th className="text-left px-4 py-2.5 font-semibold">Code</th>
              <th className="text-left px-4 py-2.5 font-semibold">Account Name</th>
              <th className="text-left px-4 py-2.5 font-semibold">Category</th>
              <th className="text-left px-4 py-2.5 font-semibold">Normal Balance</th>
              <th className="text-left px-4 py-2.5 font-semibold">Tax Rule</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700/60">
            {visible.map((a) => (
              <tr key={a.id} className="hover:bg-[#343942]/50">
                <td className="px-4 py-2.5 font-ledger font-semibold text-[#f5a623]">{a.code}</td>
                <td className="px-4 py-2.5 text-white font-medium">{a.name}</td>
                <td className="px-4 py-2.5 uppercase text-gray-400">
                  {a.accountType} · {a.subType.replace(/_/g, ' ')}
                </td>
                <td className="px-4 py-2.5 uppercase text-gray-300">{a.normalBalance}</td>
                <td className="px-4 py-2.5 font-ledger text-gray-300">{a.taxCode}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal isOpen={showAdd} onClose={() => setShowAdd(false)} title="Add Chart of Accounts Entry">
        <form onSubmit={handleAdd} className="space-y-4">
          {error && <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-2.5">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Account Code *</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="e.g. 6450"
                className={`w-full ${darkInput} font-ledger`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Type *</label>
              <select
                value={accountType}
                onChange={(e) => setAccountType(e.target.value as any)}
                className={`w-full ${darkInput}`}
              >
                <option value="asset">Asset</option>
                <option value="liability">Liability</option>
                <option value="equity">Equity</option>
                <option value="revenue">Revenue</option>
                <option value="cogs">COGS</option>
                <option value="expense">Expense</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Account Name *</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Freight & Customs Clearance"
              className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Sub-Type</label>
              <input
                type="text"
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                className={`w-full ${darkInput}`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Tax Code</label>
              <select
                value={taxCode}
                onChange={(e) => setTaxCode(e.target.value)}
                className={`w-full ${darkInput}`}
              >
                <option value="GST_10">GST 10%</option>
                <option value="EXEMPT">GST Exempt</option>
                <option value="NONE">No Tax</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl"
            >
              {busy ? 'Saving...' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
