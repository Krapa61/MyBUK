import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  Plus,
  Sparkles,
  FileText,
  Scale,
  Receipt,
  BookOpen,
  PanelLeft,
  Copy,
  Check,
  Pencil,
  Search,
  Trash2,
  X,
  FolderOpen,
  ListChecks,
  Mail,
  Send,
} from 'lucide-react';
import {
  mybukApi,
  type AiScreenContext,
  type AgeingReport,
  type FinancialStatementsReport,
  type Organization,
} from '../services/mybukApi';
import type {
  BusinessManagerPulse,
  TaskCategory,
  TaskPriority,
} from '../lib/businessManagerPure';
import { getWorkspaceAccessToken, getWorkspaceProvider } from '../lib/firebase';
import {
  readMyBukAiDriveFolder,
  sendWorkspaceEmail,
  type DriveAiFolderReadResult,
} from '../lib/workspaceClient';
import { ClaudiaRingMark, ConfirmActionModal, StatusTag, formatMoney } from './Formatters';
import { Modal } from './Modal';
import { getIndustryProfiles } from '../lib/industryProfiles';

export type NavSection =
  | 'dashboard'
  | 'manager'
  | 'valuation'
  | 'performance'
  | 'scenarios'
  | 'ai'
  | 'trial_balance'
  | 'journals'
  | 'coa'
  | 'banking'
  | 'sales'
  | 'purchases'
  | 'contacts'
  | 'payroll'
  | 'assets'
  | 'liabilities'
  | 'inventory'
  | 'taxation'
  | 'reports'
  | 'budgets'
  | 'documents'
  | 'settings';

export function DashboardView({
  org,
  statements,
  arAgeing,
  apAgeing,
  journals,
  taxLive,
  managerPulse,
  onNavigate,
}: {
  org: Organization;
  statements: FinancialStatementsReport | null;
  arAgeing: AgeingReport | null;
  apAgeing: AgeingReport | null;
  journals: any[];
  taxLive: { gstOutputCents: number; gstInputCents: number; netGstEstimatedCents: number; payePayableCents: number } | null;
  managerPulse?: BusinessManagerPulse | null;
  onNavigate: (tab: NavSection) => void;
}) {
  const tb = statements?.trialBalance;
  const pnl = statements?.profitAndLoss;
  const bs = statements?.balanceSheet;
  const cf = statements?.cashFlow;
  const isEmptyLedger = !tb || tb.journalCount === 0;
  const industryProfiles = getIndustryProfiles(org.industries, org.industry);

  const totalExpenseCents =
    (pnl?.totalCogsCents || 0) +
    (pnl?.totalOperatingExpensesCents || 0) +
    (pnl?.totalEmployeeExpensesCents || 0) +
    (pnl?.totalDepreciationCents || 0) +
    (pnl?.totalFinanceCostsCents || 0);

  const overdueInvoices = (arAgeing?.items || []).filter((i) => i.daysOverdue > 0);
  const overdueBills = (apAgeing?.items || []).filter((i) => i.daysOverdue > 0);

  const kpis = [
    {
      label: 'Total Revenue',
      value: formatMoney(pnl?.totalRevenueCents || 0, org.currency),
      sub: `Gross Profit: ${formatMoney(pnl?.grossProfitCents || 0, org.currency)}`,
      onClick: () => onNavigate('sales'),
    },
    {
      label: 'Total Expenses & COGS',
      value: formatMoney(totalExpenseCents, org.currency),
      sub: `Operating + Payroll + COGS`,
      onClick: () => onNavigate('purchases'),
    },
    {
      label: 'Net Profit (After Tax)',
      value: formatMoney(pnl?.netProfitAfterTaxCents || 0, org.currency),
      sub: `Basis: ${org.accountingBasis === 'accrual' ? 'Accrual' : 'Cash'}`,
      tone: (pnl?.netProfitAfterTaxCents || 0) >= 0 ? 'emerald' : 'rose',
      onClick: () => onNavigate('reports'),
    },
    {
      label: 'Cash & Bank Position',
      value: formatMoney(cf?.closingCashCents || 0, org.currency),
      sub: `Net Movement: ${formatMoney(cf?.netCashMovementCents || 0, org.currency)}`,
      onClick: () => onNavigate('banking'),
    },
    {
      label: 'Accounts Receivable',
      value: formatMoney(arAgeing?.buckets.totalOutstandingCents || 0, org.currency),
      sub: `${overdueInvoices.length} overdue customer invoice(s)`,
      onClick: () => onNavigate('sales'),
    },
    {
      label: 'Accounts Payable',
      value: formatMoney(apAgeing?.buckets.totalOutstandingCents || 0, org.currency),
      sub: `${overdueBills.length} overdue supplier bill(s)`,
      onClick: () => onNavigate('purchases'),
    },
    {
      label: 'Assets vs Liabilities',
      value: formatMoney(bs?.totalAssetsCents || 0, org.currency),
      sub: `Liabilities: ${formatMoney(bs?.totalLiabilitiesCents || 0, org.currency)}`,
      onClick: () => onNavigate('reports'),
    },
    {
      label: 'Estimated Net Tax',
      value: formatMoney(
        (taxLive?.netGstEstimatedCents || 0) + (taxLive?.payePayableCents || 0),
        org.currency
      ),
      sub: `GST Net + PAYE Payable`,
      onClick: () => onNavigate('taxation'),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Executive Business Overview</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {org.name} · {org.country} · Currency {org.currency} · {org.accountingBasis.toUpperCase()} Basis
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('manager')}
            className="px-3.5 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
          >
            Business Manager
          </button>
          <button
            type="button"
            onClick={() => onNavigate('valuation')}
            className="px-3.5 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 hover:bg-[#343942] rounded-xl whitespace-nowrap shrink-0 transition"
          >
            My Business Valuation
          </button>
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="px-3.5 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 hover:bg-[#343942] rounded-xl whitespace-nowrap shrink-0 transition"
          >
            <Plus className="w-3.5 h-3.5 inline" /> New Invoice
          </button>
          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="px-3.5 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 hover:bg-[#343942] rounded-xl whitespace-nowrap shrink-0 transition"
          >
            Record Expense / Bill
          </button>
        </div>
      </div>

      {managerPulse && (
        <div className="rounded-xl border border-gray-700 bg-[#2b2f36] p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs">
            <div>
              <span className="text-gray-400">Priority Alerts: </span>
              <span
                className={`font-ledger font-semibold tabular-nums ${
                  managerPulse.actionAlerts.some((a) => a.severity === 'urgent')
                    ? 'text-red-400'
                    : 'text-white'
                }`}
              >
                {managerPulse.actionAlerts.length}
              </span>
            </div>
            <div>
              <span className="text-gray-400">Open Tasks: </span>
              <span className="font-ledger font-semibold text-white tabular-nums">
                {managerPulse.openTasksCount}
              </span>
              {managerPulse.overdueTasksCount > 0 && (
                <span className="ml-1 text-red-400 font-ledger tabular-nums">
                  ({managerPulse.overdueTasksCount} overdue)
                </span>
              )}
            </div>
            <div>
              <span className="text-gray-400">Compliance Deadlines: </span>
              <span className="font-ledger font-semibold text-white tabular-nums">
                {managerPulse.openComplianceCount} active
              </span>
              {managerPulse.overdueComplianceCount > 0 && (
                <span className="ml-1 text-red-400 font-ledger tabular-nums">
                  ({managerPulse.overdueComplianceCount} overdue)
                </span>
              )}
            </div>
            <div>
              <span className="text-gray-400">Team: </span>
              <span className="font-ledger font-semibold text-white tabular-nums">
                {managerPulse.activeEmployeesCount} staff
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('manager')}
            className="text-xs font-semibold text-[#f5a623] hover:text-[#ffb84d] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            Open Business Manager <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Trial Balance Integrity Gate Banner */}
      <div
        className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-4 ${
          tb?.isBalanced
            ? 'bg-[#2b2f36] border-gray-700'
            : 'bg-red-950/50 border-red-800/80'
        }`}
      >
        <div className="flex items-start gap-3">
          {tb?.isBalanced ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
          )}
          <div>
            <div className="text-sm font-semibold text-white">
              {tb?.isBalanced
                ? 'Trial Balance Balanced & Financial Statements Verified'
                : 'Trial Balance Requires Attention'}
            </div>
            <div className="text-xs text-gray-400 mt-0.5">
              {tb
                ? `Closing Debits ${formatMoney(tb.totals.closingDebitCents, org.currency)} = Closing Credits ${formatMoney(tb.totals.closingCreditCents, org.currency)} · ${tb.journalCount} posted journal(s)`
                : 'Loading Trial Balance status...'}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('trial_balance')}
          className="px-3.5 py-1.5 text-xs font-semibold text-[#f5a623] bg-[#f5a623]/10 border border-[#f5a623]/40 hover:bg-[#f5a623]/20 rounded-lg whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
        >
          <Scale className="w-3.5 h-3.5" /> Open Trial Balance Control
        </button>
      </div>

      {industryProfiles.length > 0 && (
        <section className="rounded-xl border border-gray-700 bg-[#2b2f36] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">Industry-specific setup</h2>
              <p className="text-xs text-gray-400 mt-1">
                Suggested workflows, reports and workspace folders for each selected industry.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('coa')}
              className="text-xs font-medium text-[#f5a623] hover:text-[#e0951f]"
            >
              View chart of accounts <ArrowRight className="inline w-3 h-3 ml-1" />
            </button>
          </div>
          <div className="grid md:grid-cols-2 gap-4">
            {industryProfiles.map((profile) => (
              <div key={profile.id} className="rounded-lg border border-gray-700 p-4 space-y-3">
                <h3 className="text-xs font-semibold text-white">{profile.label}</h3>
                <div>
                  <h4 className="text-xs font-semibold text-gray-200 mb-2">Starter workflows</h4>
                  <ul className="space-y-1.5 text-xs text-gray-400">
                    {profile.workflows.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-gray-200 mb-2">Recommended reports</h4>
                  <ul className="space-y-1.5 text-xs text-gray-400">
                    {profile.reports.map((item) => <li key={item}>{item}</li>)}
                  </ul>
                  <button
                    type="button"
                    onClick={() => onNavigate('reports')}
                    className="mt-2 text-xs font-medium text-[#f5a623] hover:text-[#e0951f]"
                  >
                    Open reports <ArrowRight className="inline w-3 h-3 ml-1" />
                  </button>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-gray-200 mb-2">Google Drive folders</h4>
                  {profile.driveFolders.length > 0 ? (
                    <ul className="space-y-1.5 text-xs text-gray-400">
                      {profile.driveFolders.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  ) : (
                    <p className="text-xs text-gray-400">Standard business folders.</p>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('documents')}
                    className="mt-2 text-xs font-medium text-[#f5a623] hover:text-[#e0951f]"
                  >
                    Open documents <ArrowRight className="inline w-3 h-3 ml-1" />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-gray-500">
            Recommended reports and workflows are starting points; review them against your business records and accounting needs.
          </p>
        </section>
      )}

      {/* Onboarding Empty State */}
      {isEmptyLedger && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-2xl p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-white">
              Your double-entry ledger is ready — record your first transaction
            </h2>
            <p className="text-sm text-gray-400">
              All balances start at zero until verified transactions or opening balances are posted. Choose how you would like to begin:
            </p>
          </div>
          <div className="grid sm:grid-cols-4 gap-3">
            <button
              type="button"
              onClick={() => onNavigate('journals')}
              className="text-left p-4 rounded-xl border border-gray-700 bg-[#1c1f24] hover:border-[#f5a623] transition space-y-1.5"
            >
              <BookOpen className="w-4 h-4 text-[#f5a623]" />
              <div className="text-sm font-semibold text-white">Opening Balances</div>
              <div className="text-xs text-gray-400">Enter initial cash, bank, AR/AP, and owner capital.</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-left p-4 rounded-xl border border-gray-700 bg-[#1c1f24] hover:border-[#f5a623] transition space-y-1.5"
            >
              <FileText className="w-4 h-4 text-[#f5a623]" />
              <div className="text-sm font-semibold text-white">Create Sales Invoice</div>
              <div className="text-xs text-gray-400">Bill a customer with automatic GST & AR posting.</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('purchases')}
              className="text-left p-4 rounded-xl border border-gray-700 bg-[#1c1f24] hover:border-[#f5a623] transition space-y-1.5"
            >
              <Receipt className="w-4 h-4 text-[#f5a623]" />
              <div className="text-sm font-semibold text-white">Scan Expense Receipt</div>
              <div className="text-xs text-gray-400">Upload to Google Drive and extract details via AI.</div>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('banking')}
              className="text-left p-4 rounded-xl border border-gray-700 bg-[#1c1f24] hover:border-[#f5a623] transition space-y-1.5"
            >
              <Sparkles className="w-4 h-4 text-[#f5a623]" />
              <div className="text-sm font-semibold text-white">Import Bank Statement</div>
              <div className="text-xs text-gray-400">Add BSP/Kina Bank statement CSV and reconcile.</div>
            </button>
          </div>
        </div>
      )}

      {/* KPI Grid */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={kpi.onClick}
            className="text-left bg-[#2b2f36] border border-gray-700 hover:border-gray-500 rounded-xl p-4 transition space-y-1.5"
          >
            <div className="text-xs font-medium text-gray-400">{kpi.label}</div>
            <div
              className={`font-ledger text-xl font-semibold ${
                kpi.tone === 'rose'
                  ? 'text-red-400'
                  : kpi.tone === 'emerald'
                    ? 'text-emerald-400'
                    : 'text-white'
              }`}
            >
              {kpi.value}
            </div>
            <div className="text-xs text-gray-400 truncate">{kpi.sub}</div>
          </button>
        ))}
      </div>

      {/* Receivables, Payables & Recent Journals */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gray-700 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Upcoming & Overdue Obligations
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('sales')}
              className="text-xs font-medium text-[#f5a623] hover:text-[#e0951f] flex items-center gap-1"
            >
              View Sales & Bills <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="divide-y divide-gray-700/70">
            {overdueInvoices.length === 0 && overdueBills.length === 0 ? (
              <div className="p-6 text-xs text-gray-400 text-center">
                No overdue customer invoices or supplier bills right now.
              </div>
            ) : (
              [...overdueInvoices.slice(0, 4).map((i) => ({ ...i, kind: 'Receivable' })), ...overdueBills.slice(0, 4).map((i) => ({ ...i, kind: 'Payable' }))].map((item) => (
                <div key={`${item.kind}-${item.invoiceId}`} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-white truncate">
                      {item.invoiceNumber} · {item.contactName}
                    </div>
                    <div className="text-xs text-gray-400">
                      {item.kind} · Due {item.dueDate} ({item.daysOverdue}d overdue)
                    </div>
                  </div>
                  <div className="font-ledger text-sm font-semibold text-white shrink-0">
                    {formatMoney(item.outstandingCents, org.currency)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-gray-700 flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-white">
              Recent General Ledger Journals
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('journals')}
              className="text-xs font-medium text-[#f5a623] hover:text-[#e0951f] flex items-center gap-1"
            >
              Open Ledger <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="divide-y divide-gray-700/70">
            {journals.length === 0 ? (
              <div className="p-6 text-xs text-gray-400 text-center">
                No journal entries posted yet.
              </div>
            ) : (
              journals.slice(0, 6).map((j) => (
                <div key={j.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-ledger text-xs font-medium text-gray-200">{j.journalNumber}</span>
                      <StatusTag
                        tone={
                          j.status === 'posted'
                            ? 'emerald'
                            : j.status === 'reversed'
                              ? 'rose'
                              : 'amber'
                        }
                      >
                        {j.status}
                      </StatusTag>
                    </div>
                    <div className="text-xs text-gray-400 truncate mt-0.5">{j.description}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-ledger text-sm font-semibold text-white">
                      {formatMoney(j.totalDebitCents, org.currency)}
                    </div>
                    <div className="text-[11px] text-gray-400">{j.entryDate}</div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((tok, i) => {
    if (tok.startsWith('**') && tok.endsWith('**') && tok.length > 4) {
      return (
        <strong key={i} className="font-semibold text-white">
          {tok.slice(2, -2)}
        </strong>
      );
    }
    if (tok.startsWith('`') && tok.endsWith('`') && tok.length > 2) {
      return (
        <code
          key={i}
          className="px-1.5 py-0.5 rounded bg-[#2b2f36] border border-gray-700 font-ledger text-[12px] text-[#f5a623]"
        >
          {tok.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={i}>{tok}</React.Fragment>;
  });
}

function FormattedAssistantMessage({ content }: { content: string }) {
  const lines = String(content || '').split('\n');
  return (
    <div className="space-y-2 text-[14.5px] leading-relaxed text-gray-200">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
          return <div key={idx} className="h-1" />;
        }
        if (/^#{1,3}\s+/.test(line)) {
          const clean = line.replace(/^#{1,3}\s+/, '');
          return (
            <h4 key={idx} className="font-display text-sm font-semibold text-white pt-1.5">
              {renderInlineMarkdown(clean)}
            </h4>
          );
        }
        if (/^[-*]\s+/.test(line.trimStart())) {
          const clean = line.trimStart().replace(/^[-*]\s+/, '');
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-1">
              <span className="mt-2 w-1.5 h-1.5 rounded-full bg-[#f5a623] shrink-0" />
              <div className="flex-1">{renderInlineMarkdown(clean)}</div>
            </div>
          );
        }
        const numMatch = line.trimStart().match(/^(\d+\.)\s+(.*)$/);
        if (numMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-1">
              <span className="font-ledger text-xs font-semibold text-[#f5a623] mt-0.5 shrink-0">
                {numMatch[1]}
              </span>
              <div className="flex-1">{renderInlineMarkdown(numMatch[2])}</div>
            </div>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(line)}</p>;
      })}
    </div>
  );
}

export function AiAccountantView({
  org,
  onJournalPosted,
  screenContext,
  startWithNewChat,
  layout,
  onClose,
  driveConnected,
  onConnectDrive,
}: {
  org: Organization;
  onJournalPosted: () => void;
  screenContext: AiScreenContext;
  startWithNewChat: boolean;
  layout: 'page' | 'popup';
  onClose?: () => void;
  driveConnected?: boolean;
  onConnectDrive?: () => void;
}) {
  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [question, setQuestion] = useState('');
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingDraft, setPendingDraft] = useState<any | null>(null);
  const [postingDraft, setPostingDraft] = useState(false);
  const [pendingDraftTask, setPendingDraftTask] = useState<any | null>(null);
  const [savingDraftTask, setSavingDraftTask] = useState(false);
  const [savedTaskKeys, setSavedTaskKeys] = useState<Record<string, boolean>>({});
  const [pendingDraftEmail, setPendingDraftEmail] = useState<{
    toEmail: string;
    recipientName?: string;
    subject: string;
    bodyText: string;
    key: string;
  } | null>(null);
  const [sendingDraftEmail, setSendingDraftEmail] = useState(false);
  const [sentEmailKeys, setSentEmailKeys] = useState<Record<string, boolean>>({});
  const [copiedEmailIdx, setCopiedEmailIdx] = useState<number | null>(null);
  const [actionNotice, setActionNotice] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(layout === 'page');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [conversationSearch, setConversationSearch] = useState('');
  const [renamingConvId, setRenamingConvId] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [savingRename, setSavingRename] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [deletingConversation, setDeletingConversation] = useState(false);
  const [driveAiSnapshot, setDriveAiSnapshot] = useState<DriveAiFolderReadResult | null>(null);
  const [syncingDriveAi, setSyncingDriveAi] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const contextualPageLabel = screenContext.viewLabel
    || screenContext.moduleLabel.replace(/\s+Control$/i, '');

  const syncMyBukAiDrive = async (): Promise<DriveAiFolderReadResult | null> => {
    const token = getWorkspaceAccessToken();
    if (!token) return null;
    setSyncingDriveAi(true);
    try {
      const snap = await readMyBukAiDriveFolder({
        accessToken: token,
        existingAiFolderId: org.driveAiFolderId || undefined,
        existingRootId: org.driveRootFolderId || undefined,
        maxFiles: 12,
      });
      setDriveAiSnapshot(snap);
      return snap;
    } catch {
      return null;
    } finally {
      setSyncingDriveAi(false);
    }
  };

  const loadConversations = async (selectLatest = true) => {
    try {
      const res = await mybukApi.getAiConversations(org.id);
      setConversations(res.conversations);
      if (selectLatest && !activeConvId && res.conversations.length > 0) {
        setActiveConvId(res.conversations[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load AI conversations.');
    }
  };

  useEffect(() => {
    setActiveConvId(null);
    setOptimisticUserMsg(null);
    setQuestion('');
    setError('');
    void loadConversations(!startWithNewChat);
    if (getWorkspaceAccessToken()) {
      void syncMyBukAiDrive();
    } else {
      setDriveAiSnapshot(null);
    }
  }, [org.id, startWithNewChat, driveConnected]);

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const messages: any[] = activeConv?.messagesJson || [];
  const popupMessageCount = messages.length + (optimisticUserMsg ? 1 : 0);
  const popupHeight = `min(82vh, ${Math.min(760, 360 + popupMessageCount * 56)}px)`;

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, optimisticUserMsg, busy, activeConvId]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [question]);

  const handleSend = async (promptText?: string) => {
    const q = (promptText ?? question).trim();
    if (!q || busy) return;
    setBusy(true);
    setError('');
    setQuestion('');
    setOptimisticUserMsg(q);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
    try {
      let freshDriveContext = driveAiSnapshot;
      if (getWorkspaceAccessToken()) {
        freshDriveContext = (await syncMyBukAiDrive()) || driveAiSnapshot;
      }
      const res = await mybukApi.sendAiChat(org.id, {
        question: q,
        conversationId: activeConvId,
        screenContext,
        driveAiContext: freshDriveContext,
      });
      setOptimisticUserMsg(null);
      setActiveConvId(res.conversation.id);
      setConversations((prev) => {
        const exists = prev.some((c) => c.id === res.conversation.id);
        return exists
          ? prev.map((c) => (c.id === res.conversation.id ? res.conversation : c))
          : [res.conversation, ...prev];
      });
    } catch (err: any) {
      setOptimisticUserMsg(null);
      setQuestion(q);
      setError(err?.message || 'Jasper could not answer right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx((prev) => (prev === idx ? null : prev)), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleRenameConversation = async (conversationId: number) => {
    const title = renameDraft.trim();
    if (!title) {
      setError('Enter a title for this conversation.');
      return;
    }

    setSavingRename(true);
    setError('');
    try {
      const res = await mybukApi.renameAiConversation(org.id, conversationId, title);
      setConversations((prev) =>
        prev
          .map((conversation) =>
            conversation.id === conversationId ? res.conversation : conversation
          )
          .sort((a, b) =>
            String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
          )
      );
      setRenamingConvId(null);
    } catch (err: any) {
      setError(err?.message || 'Could not rename this conversation.');
    } finally {
      setSavingRename(false);
    }
  };

  const handleDeleteConversation = async () => {
    if (!deleteTarget) return;

    setDeletingConversation(true);
    setError('');
    try {
      await mybukApi.deleteAiConversation(org.id, deleteTarget.id);
      setConversations((prev) =>
        prev.filter((conversation) => conversation.id !== deleteTarget.id)
      );
      if (activeConvId === deleteTarget.id) {
        setActiveConvId(null);
        setOptimisticUserMsg(null);
      }
      setDeleteTarget(null);
    } catch (err: any) {
      setError(err?.message || 'Could not delete this conversation.');
    } finally {
      setDeletingConversation(false);
    }
  };

  const getConversationTitle = (conversation: any) => {
    const savedTitle = String(conversation.title || '').trim();
    if (savedTitle && !/^(new chat|new conversation|untitled conversation)$/i.test(savedTitle)) {
      return savedTitle;
    }

    const firstQuestion = Array.isArray(conversation.messagesJson)
      ? conversation.messagesJson.find(
          (message: any) => message.role === 'user' && typeof message.content === 'string'
        )?.content
      : '';
    const questionTitle = String(firstQuestion || '').replace(/\s+/g, ' ').trim().slice(0, 80);
    return questionTitle || savedTitle || 'Untitled conversation';
  };

  const shortenConversationTitle = (title: string) => {
    const normalized = title.replace(/\s+/g, ' ').trim();
    if (normalized.length <= 36) return normalized;

    const prefix = normalized.slice(0, 33);
    const wordBoundary = prefix.lastIndexOf(' ');
    return `${(wordBoundary >= 19 ? prefix.slice(0, wordBoundary) : prefix).trimEnd()}...`;
  };

  const searchValue = conversationSearch.trim().toLocaleLowerCase();
  const visibleConversations = conversations.filter((conversation) => {
    if (!searchValue) return true;
    return (
      getConversationTitle(conversation).toLocaleLowerCase().includes(searchValue) ||
      (Array.isArray(conversation.messagesJson) &&
        conversation.messagesJson.some((message: any) =>
          String(message.content || '').toLocaleLowerCase().includes(searchValue)
        ))
    );
  });

  const handlePostDraft = async () => {
    if (!pendingDraft) return;
    setPostingDraft(true);
    setError('');
    setActionNotice('');
    try {
      await mybukApi.createJournal(org.id, {
        entryDate: pendingDraft.entryDate || new Date().toISOString().slice(0, 10),
        description: pendingDraft.description || 'Jasper Approved Adjustment',
        entryType: pendingDraft.entryType || 'adjusting',
        sourceModule: 'ai_accountant',
        status: 'posted',
        lines: (pendingDraft.lines || []).map((l: any) => ({
          accountId: Number(l.accountId),
          description: l.description || pendingDraft.description,
          debitAmount: Number(l.debitAmount) || 0,
          creditAmount: Number(l.creditAmount) || 0,
        })),
      });
      setPendingDraft(null);
      setActionNotice('Draft journal approved and posted to the General Ledger.');
      onJournalPosted();
    } catch (err: any) {
      setError(err?.message || 'Could not post draft journal.');
    } finally {
      setPostingDraft(false);
    }
  };

  const handleSaveDraftTask = async () => {
    if (!pendingDraftTask) return;
    setSavingDraftTask(true);
    setError('');
    setActionNotice('');
    try {
      const validCategories: TaskCategory[] = [
        'operations',
        'finance',
        'compliance',
        'people',
        'sales',
        'property',
      ];
      const validPriorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
      const category = validCategories.includes(pendingDraftTask.category)
        ? (pendingDraftTask.category as TaskCategory)
        : 'operations';
      const priority = validPriorities.includes(pendingDraftTask.priority)
        ? (pendingDraftTask.priority as TaskPriority)
        : 'medium';

      await mybukApi.createBusinessTask(org.id, {
        title: String(pendingDraftTask.title || 'Follow-up Action').trim(),
        category,
        priority,
        dueDate: String(pendingDraftTask.dueDate || '').trim(),
        assignedToName: String(pendingDraftTask.assignedToName || '').trim(),
        linkedModule: String(pendingDraftTask.linkedModule || '').trim(),
        notes: String(pendingDraftTask.notes || '').trim(),
      });
      if (pendingDraftTask.__key) {
        setSavedTaskKeys((prev) => ({ ...prev, [pendingDraftTask.__key]: true }));
      }
      setActionNotice(`Added task "${String(pendingDraftTask.title || 'Task')}" to Business Manager.`);
      setPendingDraftTask(null);
      onJournalPosted();
    } catch (err: any) {
      setError(err?.message || 'Could not save task to Business Manager.');
    } finally {
      setSavingDraftTask(false);
    }
  };

  const handleCopyEmail = async (emailDraft: any, idx: number) => {
    try {
      const text = [
        emailDraft.toEmail ? `To: ${emailDraft.toEmail}` : '',
        `Subject: ${emailDraft.subject || ''}`,
        '',
        emailDraft.bodyText || '',
      ]
        .filter((line, i) => i > 0 || Boolean(line))
        .join('\n');
      await navigator.clipboard.writeText(text);
      setCopiedEmailIdx(idx);
      setTimeout(() => setCopiedEmailIdx((prev) => (prev === idx ? null : prev)), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleSendDraftEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingDraftEmail) return;
    const toEmail = pendingDraftEmail.toEmail.trim();
    const subject = pendingDraftEmail.subject.trim();
    const bodyText = pendingDraftEmail.bodyText.trim();
    if (!toEmail || !subject || !bodyText) {
      setError('Recipient email, subject, and message body are required.');
      return;
    }
    const token = getWorkspaceAccessToken();
    const providerLabel = getWorkspaceProvider() === 'microsoft' ? 'Outlook' : 'Gmail';
    if (!token) {
      setError(`Verify your ${providerLabel} mail session before sending email from Jasper.`);
      return;
    }
    setSendingDraftEmail(true);
    setError('');
    setActionNotice('');
    try {
      await sendWorkspaceEmail({
        accessToken: token,
        toEmail,
        subject,
        bodyText,
      });
      setSentEmailKeys((prev) => ({ ...prev, [pendingDraftEmail.key]: true }));
      setActionNotice(`Email sent to ${toEmail} via ${providerLabel}.`);
      setPendingDraftEmail(null);
    } catch (err: any) {
      setError(err?.message || `Could not send email via ${providerLabel}.`);
    } finally {
      setSendingDraftEmail(false);
    }
  };

  return (
    <div
      className={`relative flex ${
        layout === 'popup' ? 'h-auto transition-[height] duration-300 ease-out' : 'h-full'
      } min-h-0 w-full min-w-0 overflow-hidden rounded-xl border border-gray-700/80 bg-[#17191d]`}
      style={layout === 'popup' ? { height: popupHeight } : undefined}
    >
      {/* Collapsible ChatGPT-style History Rail */}
      {sidebarOpen && (
        <aside
          className={`relative z-10 flex shrink-0 flex-col border-r border-gray-700/80 bg-[#202328] ${
            layout === 'popup' ? 'w-40' : 'w-32 sm:w-44 md:w-72'
          }`}
        >
          <div className="flex h-11 shrink-0 items-center justify-end gap-1 border-b border-gray-700/70 px-2">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Collapse chat history"
              aria-label="Collapse chat history"
              className="rounded-lg p-1.5 text-gray-400 transition hover:bg-[#2b2f36] hover:text-white sm:p-2"
            >
              <PanelLeft className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
            </button>
            {layout === 'popup' && onClose && (
              <button
                type="button"
                onClick={onClose}
                title="Close AI chat"
                aria-label="Close AI chat"
                className="rounded-lg p-1.5 text-gray-400 transition hover:bg-[#2b2f36] hover:text-white sm:p-2"
              >
                <X className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              </button>
            )}
          </div>

          <div className="border-b border-gray-700/70 p-2 sm:p-3">
            <button
              type="button"
              onClick={() => {
                setActiveConvId(null);
                setOptimisticUserMsg(null);
                setError('');
                textareaRef.current?.focus();
              }}
              className="flex w-full items-center justify-center rounded-xl border border-[#f5a623]/30 bg-[#f5a623] px-2 py-2.5 text-[11px] font-bold text-gray-950 shadow-lg shadow-[#f5a623]/10 transition hover:bg-[#ffb638] sm:justify-between sm:px-3.5 sm:text-xs"
            >
              <span className="flex items-center gap-2">
                <Plus className="h-4 w-4" />
                <span className="sm:hidden">New chat</span>
                <span className="hidden sm:inline">New consultation</span>
              </span>
              <span className="hidden rounded-md bg-black/10 px-1.5 py-0.5 text-[10px] sm:inline">NEW</span>
            </button>
          </div>

          <label className="relative block px-2 pt-3 sm:px-3 sm:pt-4">
            <Search className="absolute left-4 top-1/2 mt-1.5 h-3.5 w-3.5 -translate-y-1/2 text-gray-500 sm:left-6 sm:mt-2" />
            <input
              type="search"
              value={conversationSearch}
              onChange={(event) => setConversationSearch(event.target.value)}
              placeholder="Search..."
              aria-label="Search conversations"
              className="w-full rounded-xl border border-gray-700/80 bg-[#17191d] py-2 pl-7 pr-2 text-[10px] text-gray-200 placeholder-gray-500 outline-none transition focus:border-[#f5a623]/70 sm:py-2.5 sm:pl-8 sm:pr-3 sm:text-xs"
            />
          </label>

          <div className="flex items-center justify-between px-2 pb-2 pt-4 sm:px-4 sm:pt-5">
            <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-gray-500">
              <span className="sm:hidden">History</span>
              <span className="hidden sm:inline">Recent consultations</span>
            </span>
            {visibleConversations.length > 0 && (
              <span className="text-[10px] tabular-nums text-gray-600">
                {visibleConversations.length}
              </span>
            )}
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
            {visibleConversations.length === 0 ? (
              <div className="px-3 py-4 text-xs text-gray-400 leading-relaxed">
                {conversations.length === 0
                  ? `Your accounting consultations for ${org.name} will appear here.`
                  : 'No conversations match your search.'}
              </div>
            ) : (
              visibleConversations.map((c) => {
                const isActive = c.id === activeConvId;
                const isRenaming = c.id === renamingConvId;
                const fullConversationTitle = getConversationTitle(c);
                const conversationTitle = shortenConversationTitle(fullConversationTitle);
                return (
                  <div
                    key={c.id}
                    className={`group relative flex items-start gap-1 rounded-xl text-xs transition ${
                      isActive
                        ? 'bg-[#2b2f36] text-white font-medium border border-gray-700'
                        : 'text-gray-300 hover:bg-[#2b2f36]/60'
                    }`}
                  >
                    {isRenaming ? (
                      <form
                        onSubmit={(event) => {
                          event.preventDefault();
                          void handleRenameConversation(c.id);
                        }}
                        className="flex min-w-0 flex-1 items-center gap-1 p-1.5"
                      >
                        <input
                          autoFocus
                          value={renameDraft}
                          onChange={(event) => setRenameDraft(event.target.value)}
                          maxLength={80}
                          aria-label="Conversation title"
                          className="min-w-0 flex-1 rounded-md border border-gray-600 bg-[#1c1f24] px-2 py-1.5 text-xs text-white outline-none focus:border-[#f5a623]/70"
                        />
                        <button
                          type="submit"
                          disabled={savingRename || !renameDraft.trim()}
                          aria-label="Save conversation title"
                          title="Save title"
                          className="rounded-md p-1.5 text-emerald-400 hover:bg-[#343942] disabled:opacity-40"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setRenamingConvId(null)}
                          disabled={savingRename}
                          aria-label="Cancel renaming"
                          title="Cancel"
                          className="rounded-md p-1.5 text-gray-400 hover:bg-[#343942] hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveConvId(c.id);
                            setOptimisticUserMsg(null);
                            setError('');
                          }}
                          title={fullConversationTitle}
                          className="flex min-w-0 flex-1 items-start p-2.5 pr-9 text-left group-hover:pr-16"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="line-clamp-2 whitespace-normal break-words leading-snug">
                              {conversationTitle}
                            </div>
                            <div className="mt-0.5 text-[11px] text-gray-500">
                              {new Date(c.updatedAt || c.createdAt).toLocaleDateString()}
                            </div>
                          </div>
                        </button>
                        <div className="absolute right-1 top-1 flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRenameDraft(fullConversationTitle);
                              setRenamingConvId(c.id);
                              setError('');
                            }}
                            aria-label={`Rename ${fullConversationTitle}`}
                            title="Rename conversation"
                            className="rounded-md p-1.5 text-gray-400 opacity-0 transition hover:bg-[#1c1f24] hover:text-white focus:opacity-100 group-hover:opacity-100"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(c)}
                            aria-label={`Delete ${fullConversationTitle}`}
                            title="Delete conversation"
                            className="rounded-md p-1.5 text-gray-500 transition hover:bg-red-950/70 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })
            )}
          </div>

        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col bg-[#191b1f]">
        {(!sidebarOpen || activeConv || layout === 'page') && (
          <div className="flex h-11 shrink-0 items-center justify-between border-b border-gray-700/70 bg-[#1e2126] px-2.5">
            {!sidebarOpen ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSidebarOpen(true)}
                  title="Show chat history"
                  aria-label="Show chat history"
                  className="rounded-lg p-2 text-gray-400 transition hover:bg-[#2b2f36] hover:text-white"
                >
                  <PanelLeft className="h-4 w-4" />
                </button>
                {layout === 'popup' && (
                  <span className="text-xs font-semibold text-gray-200">Jasper</span>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-2">
                {driveAiSnapshot ? (
                  <a
                    href={driveAiSnapshot.aiFolderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-700 bg-[#252930] px-2.5 py-1 text-[11px] text-gray-300 transition hover:border-[#f5a623]/50 hover:text-white"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[#f5a623]" />
                    <span>MyBUK AI ({driveAiSnapshot.files.length})</span>
                  </a>
                ) : syncingDriveAi ? (
                  <span className="text-[11px] text-gray-400">Syncing MyBUK AI...</span>
                ) : null}
              </div>
            )}
            <div className="flex items-center gap-1">
              {activeConv && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(activeConv)}
                  title="Delete chat"
                  aria-label="Delete current chat"
                  className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs text-gray-400 transition hover:bg-red-950/70 hover:text-red-300"
                >
                  <Trash2 className="h-4 w-4" />
                  Delete chat
                </button>
              )}
              {!sidebarOpen && (
                <button
                  type="button"
                  aria-label="New chat"
                  title="New chat"
                  onClick={() => {
                    setActiveConvId(null);
                    setOptimisticUserMsg(null);
                    setError('');
                    textareaRef.current?.focus();
                  }}
                  className="rounded-lg border border-gray-700 bg-[#292c32] p-2 text-gray-200 transition hover:border-[#f5a623]/50 hover:bg-[#32353c] hover:text-white"
                >
                  <Plus className="h-4 w-4 text-[#f5a623]" />
                </button>
              )}
              {layout === 'popup' && onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  title="Close AI chat"
                  aria-label="Close AI chat"
                  className="rounded-lg p-2 text-gray-400 transition hover:bg-[#2b2f36] hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 overflow-y-auto px-4 py-6 sm:px-7 sm:py-8">
          <div className="mx-auto max-w-4xl space-y-7">
            {messages.length === 0 && !optimisticUserMsg && (
              <div className="flex min-h-full flex-col items-center justify-center px-4 pb-8 text-center">
                <ClaudiaRingMark size={layout === 'popup' ? 28 : 40} />
                <h2 className="mt-3 text-sm font-medium text-gray-200">
                  {conversations.length === 0 || layout === 'popup'
                    ? `Hey! I'm Jasper, your Business Manager. What can I do for you today?`
                    : 'Hey! What can I do for you today?'}
                </h2>
              </div>
            )}

            {messages.map((m, idx) => (
              <div key={idx}>
                {m.role === 'user' ? (
                  <div className="flex justify-end">
                    <div className="max-w-[88%] rounded-2xl rounded-br-md border border-gray-600/70 bg-[#30343b] px-4 py-3 text-[14px] leading-relaxed text-gray-100 shadow-sm sm:max-w-[78%]">
                      {m.content}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3">
                    <div className="mt-1 shrink-0">
                      <ClaudiaRingMark size={28} />
                    </div>
                    <div className="min-w-0 flex-1 rounded-2xl border border-gray-700/70 bg-[#22252a] p-4 sm:p-5">
                      {m.draftAction?.classificationTag &&
                        m.draftAction.classificationTag !== 'Conversational' && (
                        <div className="mb-3">
                          <span className="rounded border border-[#f5a623]/20 bg-[#f5a623]/10 px-2 py-0.5 text-[10px] font-medium text-[#ffd18a]">
                            Figures: {m.draftAction.classificationTag}
                          </span>
                        </div>
                      )}

                      <FormattedAssistantMessage content={m.content} />

                      {m.draftAction?.lines?.length > 0 && (
                        <div className="mt-4 border border-amber-700/60 bg-[#1b1e23] rounded-xl p-4 space-y-3 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-white">
                              Draft Journal Proposal · {m.draftAction.entryDate}
                            </span>
                            <span className="text-[11px] font-medium text-[#f5a623]">
                              Awaiting Approval
                            </span>
                          </div>
                          <div className="text-gray-300">{m.draftAction.description}</div>
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="border-b border-gray-700 text-gray-400">
                                <th className="text-left py-1.5">Account</th>
                                <th className="text-right py-1.5">Debit</th>
                                <th className="text-right py-1.5">Credit</th>
                              </tr>
                            </thead>
                            <tbody>
                              {m.draftAction.lines.map((l: any, lIdx: number) => (
                                <tr key={lIdx} className="border-b border-gray-800">
                                  <td className="py-1.5 text-gray-200">
                                    {l.accountLabel || `Account #${l.accountId}`}
                                  </td>
                                  <td className="py-1.5 text-right font-ledger">
                                    {Number(l.debitAmount) > 0 ? Number(l.debitAmount).toFixed(2) : '-'}
                                  </td>
                                  <td className="py-1.5 text-right font-ledger">
                                    {Number(l.creditAmount) > 0 ? Number(l.creditAmount).toFixed(2) : '-'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          <div className="flex justify-end pt-1">
                            <button
                              type="button"
                              onClick={() => setPendingDraft(m.draftAction)}
                              className="px-3.5 py-2 bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold rounded-lg whitespace-nowrap transition"
                            >
                              Approve & Post Journal
                            </button>
                          </div>
                        </div>
                      )}

                      {m.draftAction?.draftTask?.title && (() => {
                        const taskKey = `${activeConvId ?? 'new'}:${idx}:${m.draftAction.draftTask.title}`;
                        const alreadySaved = Boolean(savedTaskKeys[taskKey]);
                        return (
                          <div className="mt-4 border border-amber-700/60 bg-[#1b1e23] rounded-xl p-4 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                                <ListChecks className="w-3.5 h-3.5 text-[#f5a623]" />
                                Draft Action Task Proposal
                              </span>
                              <span className="text-[11px] font-medium text-[#f5a623]">
                                {alreadySaved ? 'Added to Tasks' : 'Awaiting Approval'}
                              </span>
                            </div>
                            <div className="text-sm font-semibold text-white">
                              {m.draftAction.draftTask.title}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-gray-400">
                              <span>
                                Area:{' '}
                                <span className="capitalize text-gray-200">
                                  {m.draftAction.draftTask.category || 'operations'}
                                </span>
                              </span>
                              <span>
                                Priority:{' '}
                                <span className="capitalize text-gray-200">
                                  {m.draftAction.draftTask.priority || 'medium'}
                                </span>
                              </span>
                              {m.draftAction.draftTask.dueDate && (
                                <span>
                                  Due:{' '}
                                  <span className="font-ledger tabular-nums text-gray-200">
                                    {m.draftAction.draftTask.dueDate}
                                  </span>
                                </span>
                              )}
                              {m.draftAction.draftTask.assignedToName && (
                                <span>
                                  Owner:{' '}
                                  <span className="text-gray-200">
                                    {m.draftAction.draftTask.assignedToName}
                                  </span>
                                </span>
                              )}
                            </div>
                            {m.draftAction.draftTask.notes && (
                              <p className="text-gray-300 leading-relaxed">
                                {m.draftAction.draftTask.notes}
                              </p>
                            )}
                            <div className="flex justify-end pt-1">
                              <button
                                type="button"
                                disabled={alreadySaved}
                                onClick={() =>
                                  setPendingDraftTask({ ...m.draftAction.draftTask, __key: taskKey })
                                }
                                className="px-3.5 py-2 bg-[#f5a623] hover:bg-[#e0951f] disabled:bg-emerald-950/60 disabled:text-emerald-300 disabled:border disabled:border-emerald-800/80 text-gray-950 font-bold rounded-lg whitespace-nowrap transition"
                              >
                                {alreadySaved ? 'Added to Business Manager' : 'Approve & Add Task'}
                              </button>
                            </div>
                          </div>
                        );
                      })()}

                      {m.draftAction?.draftEmail &&
                        (m.draftAction.draftEmail.subject || m.draftAction.draftEmail.bodyText) && (() => {
                          const emailKey = `${activeConvId ?? 'new'}:${idx}:${m.draftAction.draftEmail.subject || 'email'}`;
                          const alreadySent = Boolean(sentEmailKeys[emailKey]);
                          const draftEmail = m.draftAction.draftEmail;
                          return (
                            <div className="mt-4 border border-amber-700/60 bg-[#1b1e23] rounded-xl p-4 space-y-2.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                                  <Mail className="w-3.5 h-3.5 text-[#f5a623]" />
                                  Draft Email Proposal
                                </span>
                                <span className="text-[11px] font-medium text-[#f5a623]">
                                  {alreadySent ? 'Sent by Email' : 'Requires Confirmation'}
                                </span>
                              </div>
                              <div className="space-y-1 text-[11px] text-gray-400">
                                {(draftEmail.recipientName || draftEmail.toEmail) && (
                                  <div>
                                    To:{' '}
                                    <span className="text-gray-200">
                                      {[draftEmail.recipientName, draftEmail.toEmail]
                                        .filter(Boolean)
                                        .join(' · ')}
                                    </span>
                                  </div>
                                )}
                                {draftEmail.subject && (
                                  <div>
                                    Subject:{' '}
                                    <span className="font-semibold text-white">
                                      {draftEmail.subject}
                                    </span>
                                  </div>
                                )}
                              </div>
                              {draftEmail.bodyText && (
                                <pre className="whitespace-pre-wrap font-sans text-xs text-gray-300 leading-relaxed bg-[#14161a] border border-gray-800 rounded-lg p-3 max-h-48 overflow-y-auto">
                                  {draftEmail.bodyText}
                                </pre>
                              )}
                              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => void handleCopyEmail(draftEmail, idx)}
                                  className="px-3 py-2 border border-gray-700 bg-[#252930] hover:bg-[#2d323b] text-gray-200 font-semibold rounded-lg whitespace-nowrap transition inline-flex items-center gap-1.5"
                                >
                                  {copiedEmailIdx === idx ? (
                                    <>
                                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                                      Copied
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3.5 h-3.5" />
                                      Copy Email
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDraftEmail({
                                      toEmail: String(draftEmail.toEmail || ''),
                                      recipientName: String(draftEmail.recipientName || ''),
                                      subject: String(draftEmail.subject || ''),
                                      bodyText: String(draftEmail.bodyText || ''),
                                      key: emailKey,
                                    })
                                  }
                                  className="px-3.5 py-2 bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 font-bold rounded-lg whitespace-nowrap transition inline-flex items-center gap-1.5"
                                >
                                  <Send className="w-3.5 h-3.5" />
                                  {alreadySent ? 'Send Again' : 'Review & Send Email'}
                                </button>
                              </div>
                            </div>
                          );
                        })()}

                      <div className="mt-4 flex items-center gap-3 border-t border-gray-700/60 pt-3">
                        <button
                          type="button"
                          onClick={() => void handleCopy(m.content, idx)}
                          className="flex items-center gap-1.5 text-[11px] text-gray-500 transition hover:text-gray-200"
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-400" />
                              <span className="text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy response</span>
                            </>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {optimisticUserMsg && (
              <div className="flex justify-end">
                <div className="max-w-[88%] rounded-2xl rounded-br-md border border-gray-600/70 bg-[#30343b] px-4 py-3 text-[14px] leading-relaxed text-gray-100 shadow-sm sm:max-w-[78%]">
                  {optimisticUserMsg}
                </div>
              </div>
            )}

            {busy && (
              <div className="flex items-start gap-3">
                <div className="mt-1 shrink-0">
                  <ClaudiaRingMark size={28} />
                </div>
                <div
                  aria-label="Jasper is responding"
                  className="flex items-center rounded-2xl border border-gray-700/70 bg-[#22252a] px-4 py-3.5"
                >
                  <span className="inline-flex gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#f5a623] animate-pulse" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#f5a623] animate-pulse [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#f5a623] animate-pulse [animation-delay:300ms]" />
                  </span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        <div className="border-t border-gray-700/60 bg-[#1e2126] px-4 pb-4 pt-3 sm:px-7">
          <div className="mx-auto max-w-4xl space-y-2">
            {actionNotice && (
              <div className="bg-emerald-950/60 border border-emerald-800/80 text-emerald-200 text-xs rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span>{actionNotice}</span>
                <button
                  type="button"
                  onClick={() => setActionNotice('')}
                  className="text-emerald-300 hover:text-white shrink-0"
                  aria-label="Dismiss confirmation"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {error && (
              <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
                <span>{error}</span>
                {question.trim() && !busy && (
                  <button
                    type="button"
                    onClick={() => void handleSend()}
                    className="px-2.5 py-1 rounded-lg bg-red-900/70 hover:bg-red-800 text-white font-semibold shrink-0 transition"
                  >
                    Retry
                  </button>
                )}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="rounded-2xl border border-gray-600/80 bg-[#292c32] px-4 pb-2.5 pt-3 shadow-xl shadow-black/10 transition focus-within:border-[#f5a623]/70"
            >
              <textarea
                ref={textareaRef}
                rows={1}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSend();
                  }
                }}
                placeholder="Ask a question..."
                aria-label="Message Jasper, MyBUK's Business Manager"
                className="max-h-[180px] w-full resize-none bg-transparent text-sm leading-relaxed text-gray-100 placeholder-gray-400 focus:outline-none"
              />
              <div className="flex items-center justify-between gap-3 border-t border-gray-700/50 pt-2">
                <span className="text-[10px] leading-relaxed text-gray-500 sm:text-[11px]">
                  Enter to send
                  <span className="hidden sm:inline">
                    <span className="mx-1 text-gray-700">·</span> Shift+Enter for a new line
                  </span>
                  <span className="hidden sm:inline"> <span className="mx-1 text-gray-700">·</span> Proposed actions require approval</span>
                </span>
                <button
                  type="submit"
                  disabled={busy || !question.trim()}
                  aria-label="Send message"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#f5a623] text-gray-950 transition hover:bg-[#ffb638] disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ArrowUp className="h-4 w-4 stroke-[2.5]" />
                </button>
              </div>
            </form>
            <p className="text-center text-[10px] text-gray-600">
              Review AI-generated figures against source records before making decisions.
            </p>
          </div>
        </div>
      </div>

      <ConfirmActionModal
        isOpen={Boolean(pendingDraft)}
        onClose={() => setPendingDraft(null)}
        onConfirm={handlePostDraft}
        busy={postingDraft}
        title="Approve & Post AI Draft Journal"
        description="Confirm posting this double-entry journal to the General Ledger. Posted entries are immutable and update the Trial Balance immediately."
        confirmLabel="Approve & Post to Ledger"
        details={
          pendingDraft && (
            <div>
              <div>
                <strong>Date:</strong> {pendingDraft.entryDate}
              </div>
              <div>
                <strong>Description:</strong> {pendingDraft.description}
              </div>
            </div>
          )
        }
      />
      <ConfirmActionModal
        isOpen={Boolean(pendingDraftTask)}
        onClose={() => setPendingDraftTask(null)}
        onConfirm={handleSaveDraftTask}
        busy={savingDraftTask}
        title="Add Proposed Task to Business Manager"
        description="Confirm saving this task to your Business Manager action queue."
        confirmLabel="Approve & Add Task"
        busyLabel="Saving..."
        details={
          pendingDraftTask && (
            <div className="space-y-1">
              <div>
                <strong>Title:</strong> {pendingDraftTask.title}
              </div>
              <div>
                <strong>Area:</strong> {pendingDraftTask.category || 'operations'} ·{' '}
                <strong>Priority:</strong> {pendingDraftTask.priority || 'medium'}
              </div>
              {pendingDraftTask.dueDate && (
                <div>
                  <strong>Due Date:</strong> {pendingDraftTask.dueDate}
                </div>
              )}
              {pendingDraftTask.assignedToName && (
                <div>
                  <strong>Owner:</strong> {pendingDraftTask.assignedToName}
                </div>
              )}
            </div>
          )
        }
      />
      <Modal
        isOpen={Boolean(pendingDraftEmail)}
        onClose={() => {
          if (!sendingDraftEmail) setPendingDraftEmail(null);
        }}
        title="Review & Send Email"
        size="lg"
      >
        {pendingDraftEmail && (
          <form onSubmit={handleSendDraftEmail} className="space-y-4 text-xs">
            {!getWorkspaceAccessToken() && (
              <div className="bg-amber-950/60 border border-amber-800/80 text-amber-200 rounded-xl p-3 flex items-center justify-between gap-3">
                <span>
                  Verify your mail session so MyBUK can send this email from your account.
                </span>
                {onConnectDrive && (
                  <button
                    type="button"
                    onClick={onConnectDrive}
                    className="px-3 py-1.5 bg-[#f5a623] hover:bg-[#ffb638] text-gray-950 font-bold rounded-lg shrink-0 transition"
                  >
                    Verify Session
                  </button>
                )}
              </div>
            )}
            <div>
              <label className="block text-gray-300 font-medium mb-1">
                Recipient Email (To)
              </label>
              <input
                type="email"
                required
                value={pendingDraftEmail.toEmail}
                onChange={(e) =>
                  setPendingDraftEmail({ ...pendingDraftEmail, toEmail: e.target.value })
                }
                placeholder="client@company.com"
                className="w-full rounded-lg border border-gray-700 bg-[#1c1f24] px-3 py-2 text-sm text-white outline-none focus:border-[#f5a623]"
              />
            </div>
            <div>
              <label className="block text-gray-300 font-medium mb-1">Subject</label>
              <input
                type="text"
                required
                value={pendingDraftEmail.subject}
                onChange={(e) =>
                  setPendingDraftEmail({ ...pendingDraftEmail, subject: e.target.value })
                }
                className="w-full rounded-lg border border-gray-700 bg-[#1c1f24] px-3 py-2 text-sm text-white outline-none focus:border-[#f5a623]"
              />
            </div>
            <div>
              <label className="block text-gray-300 font-medium mb-1">Message Body</label>
              <textarea
                rows={8}
                required
                value={pendingDraftEmail.bodyText}
                onChange={(e) =>
                  setPendingDraftEmail({ ...pendingDraftEmail, bodyText: e.target.value })
                }
                className="w-full rounded-lg border border-gray-700 bg-[#1c1f24] px-3 py-2 text-sm text-white outline-none focus:border-[#f5a623] leading-relaxed"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-gray-700">
              <button
                type="button"
                disabled={sendingDraftEmail}
                onClick={() => setPendingDraftEmail(null)}
                className="px-3.5 py-2 rounded-lg border border-gray-700 text-gray-300 hover:bg-[#343942] transition"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={sendingDraftEmail || !getWorkspaceAccessToken()}
                className="px-4 py-2 rounded-lg bg-[#f5a623] hover:bg-[#e0951f] disabled:opacity-40 text-gray-950 font-bold transition inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                {sendingDraftEmail ? 'Sending...' : 'Confirm & Send Email'}
              </button>
            </div>
          </form>
        )}
      </Modal>
      <ConfirmActionModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteConversation}
        busy={deletingConversation}
        danger
        title="Delete conversation?"
        description="This removes the conversation and its saved messages from your AI history. This does not change accounting records."
        confirmLabel="Delete conversation"
        busyLabel="Deleting..."
        details={deleteTarget?.title}
      />
    </div>
  );
}