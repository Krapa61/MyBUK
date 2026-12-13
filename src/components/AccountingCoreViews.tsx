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
  Copy,
  Eye,
  Pencil,
} from 'lucide-react';
import {
  mybukApi,
  type Account,
  type Organization,
  type TrialBalanceReport,
} from '../services/mybukApi';
import { syncDriveFolderInteraction } from '../lib/workspaceClient';
import { Modal } from './Modal';
import { ConfirmActionModal, downloadCsv, formatMoney, formatNumber, triggerPrint } from './Formatters';

function LedgerStatusLabel({
  tone,
  children,
}: {
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
  children: React.ReactNode;
}) {
  const dotCls =
    tone === 'emerald'
      ? 'bg-emerald-400'
      : tone === 'amber'
        ? 'bg-amber-400'
        : tone === 'rose'
          ? 'bg-red-400'
          : 'bg-gray-400';
  const textCls =
    tone === 'emerald'
      ? 'text-emerald-300'
      : tone === 'amber'
        ? 'text-amber-300'
        : tone === 'rose'
          ? 'text-red-300'
          : 'text-gray-300';
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${textCls}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotCls}`} />
      {children}
    </span>
  );
}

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
          <LedgerStatusLabel tone={trialBalance.isBalanced ? 'emerald' : 'rose'}>
            {trialBalance.isBalanced ? 'Statements Verified' : 'Statements Blocked'}
          </LedgerStatusLabel>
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
  const [statusTab, setStatusTab] = useState<'all' | 'posted' | 'draft' | 'reversed'>('all');
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [voucherJournal, setVoucherJournal] = useState<any | null>(null);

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

  const counts = {
    all: journals.length,
    posted: journals.filter((j) => j.status === 'posted').length,
    draft: journals.filter((j) => j.status === 'draft').length,
    reversed: journals.filter((j) => j.status === 'reversed').length,
  };

  const sourceOptions = Array.from(
    new Set(journals.map((j) => String(j.sourceModule || 'manual').toLowerCase()).filter(Boolean))
  );

  const filteredJournals = journals.filter((j) => {
    if (statusTab !== 'all' && j.status !== statusTab) return false;
    const mod = String(j.sourceModule || 'manual').toLowerCase();
    if (sourceFilter !== 'all' && mod !== sourceFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      const matchHeader = [j.journalNumber, j.description, j.reference, j.entryDate, j.entryType, mod]
        .some((v) => String(v || '').toLowerCase().includes(q));
      const matchLines = (j.lines || []).some((l: any) =>
        [l.accountCode, l.accountName, l.description].some((v) => String(v || '').toLowerCase().includes(q))
      );
      if (!matchHeader && !matchLines) return false;
    }
    return true;
  });

  const handleCopyJournal = (j: any) => {
    setError('');
    setEntryDate(new Date().toISOString().slice(0, 10));
    setEntryType(
      ['standard', 'opening', 'adjusting', 'recurring'].includes(j.entryType) ? j.entryType : 'standard'
    );
    setReference(j.reference ? `${j.reference}-COPY` : '');
    setDescription(j.description ? `${j.description} (Copy)` : '');
    const copiedLines = (j.lines || []).map((l: any) => ({
      accountId: Number(l.accountId) || accounts[0]?.id || 0,
      description: String(l.description || ''),
      debitAmount: Number(l.debitCents) > 0 ? (Number(l.debitCents) / 100).toFixed(2) : '',
      creditAmount: Number(l.creditCents) > 0 ? (Number(l.creditCents) / 100).toFixed(2) : '',
    }));
    setLines(
      copiedLines.length >= 2
        ? copiedLines
        : [
            { accountId: accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
            { accountId: accounts[1]?.id || accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
          ]
    );
    setSaveAsDraft(false);
    setShowCreate(true);
  };

  const handleExportCsv = () => {
    const rows: Array<Array<string | number>> = [];
    for (const j of filteredJournals) {
      for (const l of j.lines || []) {
        rows.push([
          j.journalNumber,
          j.entryDate,
          j.status,
          j.entryType,
          j.sourceModule || 'manual',
          j.reference || '',
          j.description || '',
          l.accountCode || '',
          l.accountName || '',
          l.description || '',
          ((Number(l.debitCents) || 0) / 100).toFixed(2),
          ((Number(l.creditCents) || 0) / 100).toFixed(2),
        ]);
      }
    }
    downloadCsv(
      `MyBUK_Journals_${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'Journal #',
        'Date',
        'Status',
        'Type',
        'Source',
        'Reference',
        'Narration',
        'Account Code',
        'Account Name',
        'Line Memo',
        `Debit (${org.currency})`,
        `Credit (${org.currency})`,
      ],
      rows
    );
  };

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
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">General Ledger & Manual Journals</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Immutable double-entry journal register · Corrections require reversing entries
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredJournals.length === 0}
            className="px-3 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => triggerPrint()}
            className="px-3 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" /> Print Register
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setEntryDate(new Date().toISOString().slice(0, 10));
              setEntryType('standard');
              setReference('');
              setDescription('');
              setLines([
                { accountId: accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
                { accountId: accounts[1]?.id || accounts[0]?.id || 0, description: '', debitAmount: '', creditAmount: '' },
              ]);
              setSaveAsDraft(false);
              setShowCreate(true);
            }}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> New Journal
          </button>
        </div>
      </div>

      {/* Xero-style Status Tabs + Search + Source Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-700/80 pb-3 no-print">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All Journals', count: counts.all },
              { id: 'posted', label: 'Posted', count: counts.posted },
              { id: 'draft', label: 'Drafts', count: counts.draft },
              { id: 'reversed', label: 'Reversed', count: counts.reversed },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setStatusTab(t.id)}
              className={`px-3 py-1.5 text-xs rounded-lg font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                statusTab === t.id
                  ? 'bg-[#f5a623] text-gray-950 font-bold'
                  : 'bg-[#2b2f36] text-gray-300 border border-gray-700 hover:bg-[#343942]'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`text-[11px] font-ledger tabular-nums px-1.5 py-0.5 rounded ${
                  statusTab === t.id ? 'bg-gray-950/15 text-gray-950' : 'bg-[#1c1f24] text-gray-400'
                }`}
              >
                {t.count}
              </span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            aria-label="Filter by source module"
            className={`${darkInput} py-1.5 capitalize`}
          >
            <option value="all">All Sources</option>
            {sourceOptions.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
            <input
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search #, narration, account..."
              className="pl-8 pr-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg w-56 focus:outline-none focus:border-[#f5a623]"
            />
          </div>
        </div>
      </div>

      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">
          {error}
        </div>
      )}

      <div className="space-y-3">
        {filteredJournals.length === 0 ? (
          <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-8 text-center text-sm text-gray-400">
            {journals.length === 0
              ? 'No journal entries recorded yet. Click "New Journal" to post opening balances or standard entries.'
              : 'No journals match your active filter.'}
          </div>
        ) : (
          filteredJournals.map((j) => {
            const totalJournalDebitCents = (j.lines || []).reduce(
              (acc: number, l: any) => acc + (Number(l.debitCents) || 0),
              0
            );
            return (
              <div key={j.id} className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
                <div className="px-5 py-3 bg-[#1c1f24] border-b border-gray-700 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3 min-w-0">
                    <span className="font-ledger text-xs font-bold text-[#f5a623] tabular-nums">{j.journalNumber}</span>
                    <span className="font-ledger text-xs text-gray-400 tabular-nums">{j.entryDate}</span>
                    <LedgerStatusLabel
                      tone={j.status === 'posted' ? 'emerald' : j.status === 'reversed' ? 'rose' : 'amber'}
                    >
                      {j.status === 'posted' ? 'Posted' : j.status === 'reversed' ? 'Reversed' : 'Draft'}
                    </LedgerStatusLabel>
                    <span className="text-[11px] text-gray-400 uppercase tracking-wide">
                      {j.sourceModule || 'manual'} · {j.entryType}
                    </span>
                    <span className="text-sm font-medium text-gray-100 truncate">{j.description}</span>
                    {j.reference && (
                      <span className="text-xs font-ledger text-gray-400">Ref: {j.reference}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 no-print shrink-0">
                    <span className="font-ledger text-xs font-semibold text-white tabular-nums mr-1">
                      {formatMoney(totalJournalDebitCents, org.currency)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setVoucherJournal(j)}
                      className="px-2.5 py-1 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-600 rounded-lg hover:bg-gray-700 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Eye className="w-3 h-3" /> Voucher
                    </button>
                    <button
                      type="button"
                      onClick={() => handleCopyJournal(j)}
                      className="px-2.5 py-1 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-600 rounded-lg hover:bg-gray-700 inline-flex items-center gap-1 whitespace-nowrap"
                    >
                      <Copy className="w-3 h-3" /> Copy
                    </button>
                    {j.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() => handlePostDraft(j.id)}
                        className="px-2.5 py-1 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] whitespace-nowrap"
                      >
                        Approve & Post
                      </button>
                    )}
                    {j.status === 'posted' && (
                      <button
                        type="button"
                        onClick={() => setReverseTarget(j)}
                        className="px-2.5 py-1 text-xs font-medium text-red-300 bg-red-950/30 border border-red-900/60 rounded-lg hover:bg-red-950/60 inline-flex items-center gap-1 whitespace-nowrap"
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
                      <tr key={l.id} className="hover:bg-[#1c1f24]/40">
                        <td className="px-5 py-2 font-medium text-gray-100">
                          <span className="font-ledger text-[#f5a623] mr-2 tabular-nums">{l.accountCode}</span>
                          {l.accountName}
                        </td>
                        <td className="px-4 py-2 text-gray-300">{l.description || '—'}</td>
                        <td className="px-4 py-2 text-right font-ledger tabular-nums text-gray-200">
                          {l.debitCents > 0 ? formatNumber(l.debitCents) : '—'}
                        </td>
                        <td className="px-5 py-2 text-right font-ledger tabular-nums text-gray-200">
                          {l.creditCents > 0 ? formatNumber(l.creditCents) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          })
        )}
      </div>

      {/* Printable White-Paper Journal Voucher Modal */}
      <Modal
        isOpen={Boolean(voucherJournal)}
        onClose={() => setVoucherJournal(null)}
        title={voucherJournal ? `Journal Voucher — ${voucherJournal.journalNumber}` : 'Journal Voucher'}
        size="xl"
        printable
      >
        {voucherJournal && (() => {
          const vDebit = (voucherJournal.lines || []).reduce((acc: number, l: any) => acc + (Number(l.debitCents) || 0), 0);
          const vCredit = (voucherJournal.lines || []).reduce((acc: number, l: any) => acc + (Number(l.creditCents) || 0), 0);
          return (
            <div className="space-y-4">
              <div className="bg-white text-gray-900 rounded-xl p-6 sm:p-8 border border-gray-200 shadow-sm space-y-6">
                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-200 pb-5">
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                      Double-Entry Journal Voucher
                    </div>
                    <h2 className="text-2xl font-bold text-gray-950 mt-0.5">{voucherJournal.journalNumber}</h2>
                    <div className="text-xs text-gray-600 mt-1">
                      {org.name} {org.tinNumber ? `· TIN ${org.tinNumber}` : ''}
                    </div>
                  </div>
                  <div className="text-right text-xs space-y-1">
                    <div>
                      <span className="text-gray-500">Entry Date: </span>
                      <span className="font-ledger font-semibold text-gray-900 tabular-nums">{voucherJournal.entryDate}</span>
                    </div>
                    <div>
                      <span className="text-gray-500">Status: </span>
                      <span className="font-semibold uppercase text-gray-900">{voucherJournal.status}</span>
                    </div>
                    <div>
                      <span className="text-gray-500">Type / Source: </span>
                      <span className="uppercase text-gray-800">
                        {voucherJournal.entryType} ({voucherJournal.sourceModule || 'manual'})
                      </span>
                    </div>
                    {voucherJournal.reference && (
                      <div>
                        <span className="text-gray-500">Reference: </span>
                        <span className="font-ledger text-gray-900">{voucherJournal.reference}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-gray-500 mb-1">
                    Narration
                  </div>
                  <div className="text-sm text-gray-900 font-medium">{voucherJournal.description}</div>
                </div>

                <table className="w-full text-xs border border-gray-200">
                  <thead className="bg-gray-50 text-gray-600 border-b border-gray-200">
                    <tr>
                      <th className="text-left px-3 py-2 font-semibold">Code</th>
                      <th className="text-left px-3 py-2 font-semibold">Account Name</th>
                      <th className="text-left px-3 py-2 font-semibold">Line Description</th>
                      <th className="text-right px-3 py-2 font-semibold">Debit ({org.currency})</th>
                      <th className="text-right px-3 py-2 font-semibold">Credit ({org.currency})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    {(voucherJournal.lines || []).map((l: any) => (
                      <tr key={l.id}>
                        <td className="px-3 py-2 font-ledger font-semibold text-gray-900 tabular-nums">{l.accountCode}</td>
                        <td className="px-3 py-2 text-gray-900 font-medium">{l.accountName}</td>
                        <td className="px-3 py-2 text-gray-600">{l.description || '—'}</td>
                        <td className="px-3 py-2 text-right font-ledger tabular-nums text-gray-900">
                          {l.debitCents > 0 ? formatNumber(l.debitCents) : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-ledger tabular-nums text-gray-900">
                          {l.creditCents > 0 ? formatNumber(l.creditCents) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-gray-50 border-t-2 border-gray-300 font-bold text-gray-950">
                    <tr>
                      <td colSpan={3} className="px-3 py-2.5 text-right uppercase text-[11px]">
                        Voucher Totals ({org.currency})
                      </td>
                      <td className="px-3 py-2.5 text-right font-ledger tabular-nums">{formatNumber(vDebit)}</td>
                      <td className="px-3 py-2.5 text-right font-ledger tabular-nums">{formatNumber(vCredit)}</td>
                    </tr>
                  </tfoot>
                </table>

                <div className="grid grid-cols-3 gap-6 pt-4 border-t border-gray-200 text-[11px] text-gray-500">
                  <div>
                    <div className="border-b border-gray-300 pb-6 mb-1" />
                    Prepared By
                  </div>
                  <div>
                    <div className="border-b border-gray-300 pb-6 mb-1" />
                    Reviewed / Accountant
                  </div>
                  <div>
                    <div className="border-b border-gray-300 pb-6 mb-1" />
                    Authorized Approval
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-gray-700 no-print">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => triggerPrint({ modalOnly: true })}
                    className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-600 rounded-lg inline-flex items-center gap-1.5 text-gray-200 hover:bg-gray-800 whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const target = voucherJournal;
                      setVoucherJournal(null);
                      handleCopyJournal(target);
                    }}
                    className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-600 rounded-lg inline-flex items-center gap-1.5 text-gray-200 hover:bg-gray-800 whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" /> Copy to New Journal
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setVoucherJournal(null)}
                  className="px-3.5 py-1.5 text-xs font-medium bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300 hover:bg-gray-800"
                >
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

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
                  <td className="px-3 py-2 text-right font-ledger tabular-nums text-white">{totalDebit.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right font-ledger tabular-nums text-white">{totalCredit.toFixed(2)}</td>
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
  trialBalance = null,
  onDrillDown,
  onRefresh,
}: {
  org: Organization;
  accounts: Account[];
  trialBalance?: TrialBalanceReport | null;
  onDrillDown?: (accountId: number) => void;
  onRefresh: () => void;
}) {
  const canEdit = ['owner', 'admin', 'accountant'].includes(org.memberRole);
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [accountType, setAccountType] = useState<'asset' | 'liability' | 'equity' | 'revenue' | 'cogs' | 'expense'>('expense');
  const [subType, setSubType] = useState('operating_expense');
  const [taxCode, setTaxCode] = useState('GST_10');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Edit existing account modal state
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [editName, setEditName] = useState('');
  const [editSubType, setEditSubType] = useState('');
  const [editTaxCode, setEditTaxCode] = useState('GST_10');
  const [editDescription, setEditDescription] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState('');

  const tbRowById = new Map((trialBalance?.rows || []).map((r) => [r.accountId, r]));

  const getClosingBalanceCents = (a: Account): number => {
    const row = tbRowById.get(a.id);
    if (!row) {
      return a.normalBalance === 'debit'
        ? (Number(a.openingDebitCents) || 0) - (Number(a.openingCreditCents) || 0)
        : (Number(a.openingCreditCents) || 0) - (Number(a.openingDebitCents) || 0);
    }
    return a.normalBalance === 'debit'
      ? row.closingDebitCents - row.closingCreditCents
      : row.closingCreditCents - row.closingDebitCents;
  };

  const categoryCounts: Record<string, number> = {
    all: accounts.length,
    asset: accounts.filter((a) => a.accountType === 'asset').length,
    liability: accounts.filter((a) => a.accountType === 'liability').length,
    equity: accounts.filter((a) => a.accountType === 'equity').length,
    revenue: accounts.filter((a) => a.accountType === 'revenue').length,
    cogs: accounts.filter((a) => a.accountType === 'cogs').length,
    expense: accounts.filter((a) => a.accountType === 'expense').length,
  };

  const visible = accounts.filter((a) => {
    if (typeFilter !== 'all' && a.accountType !== typeFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.trim().toLowerCase();
      return [a.code, a.name, a.subType, a.taxCode, a.accountType].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    }
    return true;
  });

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

  const openEdit = (a: Account) => {
    setEditError('');
    setEditingAccount(a);
    setEditName(a.name);
    setEditSubType(a.subType);
    setEditTaxCode(a.taxCode || 'NONE');
    setEditDescription(a.description || '');
    setEditIsActive(a.isActive !== false);
  };

  const handleUpdateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAccount) return;
    setEditBusy(true);
    setEditError('');
    try {
      await mybukApi.updateAccount(org.id, editingAccount.id, {
        name: editName.trim(),
        subType: editSubType.trim() || editingAccount.subType,
        taxCode: editTaxCode,
        description: editDescription.trim(),
        isActive: editIsActive,
      });
      setEditingAccount(null);
      onRefresh();
    } catch (err: any) {
      setEditError(err?.message || 'Failed to update account.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `MyBUK_Chart_of_Accounts_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Code', 'Account Name', 'Type', 'Sub-Type', 'Normal Balance', 'Tax Rule', `YTD Balance (${org.currency})`, 'Status'],
      visible.map((a) => [
        a.code,
        a.name,
        a.accountType,
        a.subType.replace(/_/g, ' '),
        a.normalBalance,
        a.taxCode,
        (getClosingBalanceCents(a) / 100).toFixed(2),
        a.isActive === false ? 'Archived' : 'Active',
      ])
    );
  };

  const tabMeta = [
    { id: 'all', label: 'All Accounts' },
    { id: 'asset', label: 'Assets' },
    { id: 'liability', label: 'Liabilities' },
    { id: 'equity', label: 'Equity' },
    { id: 'revenue', label: 'Revenue' },
    { id: 'cogs', label: 'COGS' },
    { id: 'expense', label: 'Expenses' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Chart of Accounts</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {accounts.length} configured accounts · Click any account row to drill into General Ledger transactions
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={visible.length === 0}
            className="px-3 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 rounded-xl hover:bg-[#343942] flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" /> Export CSV
          </button>
          <button
            type="button"
            onClick={() => {
              setError('');
              setShowAdd(true);
            }}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> Add Account
          </button>
        </div>
      </div>

      {/* Category Tabs with Counts + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-700/80 pb-3">
        <div className="flex flex-wrap gap-1.5">
          {tabMeta.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTypeFilter(t.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0 transition ${
                typeFilter === t.id
                  ? 'bg-[#f5a623] text-gray-950 font-bold'
                  : 'bg-[#2b2f36] text-gray-300 border border-gray-700 hover:bg-[#343942]'
              }`}
            >
              <span>{t.label}</span>
              <span
                className={`text-[11px] font-ledger tabular-nums px-1.5 py-0.5 rounded ${
                  typeFilter === t.id ? 'bg-gray-950/15 text-gray-950' : 'bg-[#1c1f24] text-gray-400'
                }`}
              >
                {categoryCounts[t.id] || 0}
              </span>
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-gray-400 absolute left-2.5 top-2" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Filter code, name, tax code..."
            className="pl-8 pr-3 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg w-56 focus:outline-none focus:border-[#f5a623]"
          />
        </div>
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Code</th>
                <th className="text-left px-4 py-2.5 font-semibold">Account Name</th>
                <th className="text-left px-4 py-2.5 font-semibold">Type & Sub-Type</th>
                <th className="text-left px-4 py-2.5 font-semibold">Tax Rule</th>
                <th className="text-right px-4 py-2.5 font-semibold">YTD Balance</th>
                <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                {canEdit && <th className="text-right px-4 py-2.5 font-semibold">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/60">
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="px-4 py-8 text-center text-gray-400">
                    No accounts match your filter.
                  </td>
                </tr>
              ) : (
                visible.map((a) => {
                  const balCents = getClosingBalanceCents(a);
                  const isArchived = a.isActive === false;
                  return (
                    <tr
                      key={a.id}
                      onClick={() => onDrillDown && onDrillDown(a.id)}
                      className={`hover:bg-[#343942]/50 transition ${onDrillDown ? 'cursor-pointer' : ''} ${
                        isArchived ? 'opacity-60' : ''
                      }`}
                      title={onDrillDown ? 'Click to inspect General Ledger lines' : undefined}
                    >
                      <td className="px-4 py-2.5 font-ledger font-semibold text-[#f5a623] tabular-nums whitespace-nowrap">
                        {a.code}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-white font-medium">{a.name}</div>
                        {a.description && (
                          <div className="text-[11px] text-gray-400 truncate max-w-xs">{a.description}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 uppercase text-gray-400 whitespace-nowrap">
                        {a.accountType} · {a.subType.replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-2.5 font-ledger text-gray-300 whitespace-nowrap">{a.taxCode}</td>
                      <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white tabular-nums whitespace-nowrap">
                        {formatMoney(balCents, org.currency)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <LedgerStatusLabel tone={isArchived ? 'slate' : 'emerald'}>
                          {isArchived ? 'Archived' : 'Active'}
                        </LedgerStatusLabel>
                      </td>
                      {canEdit && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openEdit(a);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] hover:text-[#f5a623] rounded-lg transition whitespace-nowrap"
                          >
                            <Pencil className="w-3 h-3" /> Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Account Modal */}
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

      {/* Edit Account Modal */}
      <Modal
        isOpen={Boolean(editingAccount)}
        onClose={() => !editBusy && setEditingAccount(null)}
        title={editingAccount ? `Edit Account · ${editingAccount.code}` : 'Edit Account'}
      >
        {editingAccount && (
          <form onSubmit={handleUpdateAccount} className="space-y-4">
            {editError && (
              <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-2.5">
                {editError}
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Account Code (Fixed)</label>
                <input
                  type="text"
                  disabled
                  value={editingAccount.code}
                  className={`w-full ${darkInput} font-ledger opacity-70`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-400 mb-1">Type (Fixed)</label>
                <input
                  type="text"
                  disabled
                  value={editingAccount.accountType.toUpperCase()}
                  className={`w-full ${darkInput} opacity-70`}
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Account Name *</label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl focus:outline-none focus:border-[#f5a623]"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Sub-Type</label>
                <input
                  type="text"
                  value={editSubType}
                  onChange={(e) => setEditSubType(e.target.value)}
                  className={`w-full ${darkInput}`}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Default Tax Rule</label>
                <select
                  value={editTaxCode}
                  onChange={(e) => setEditTaxCode(e.target.value)}
                  className={`w-full ${darkInput}`}
                >
                  <option value="GST_10">GST 10%</option>
                  <option value="EXEMPT">GST Exempt</option>
                  <option value="NONE">No Tax</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Description / Guidance</label>
              <input
                type="text"
                value={editDescription}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder="Optional account usage notes..."
                className={`w-full ${darkInput}`}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-gray-300">
              <input
                type="checkbox"
                checked={editIsActive}
                onChange={(e) => setEditIsActive(e.target.checked)}
                className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623]"
              />
              Account is Active (uncheck to archive from dropdown pickers)
            </label>
            <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
              <button
                type="button"
                disabled={editBusy}
                onClick={() => setEditingAccount(null)}
                className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editBusy || !editName.trim()}
                className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl disabled:opacity-50"
              >
                {editBusy ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
