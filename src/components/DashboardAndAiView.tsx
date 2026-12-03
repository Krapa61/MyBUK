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
  MessageSquare,
  Copy,
  Check,
  Briefcase,
  FolderSync,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import {
  mybukApi,
  type AgeingReport,
  type FinancialStatementsReport,
  type Organization,
} from '../services/mybukApi';
import { getWorkspaceAccessToken } from '../lib/firebase';
import { buildIndustryPreparationBundle } from '../lib/industryTemplates';
import {
  readMyBukAiDriveFolder,
  type DriveAiFolderReadResult,
} from '../lib/workspaceClient';
import { ClaudiaRingMark, ConfirmActionModal, StatusTag, formatMoney } from './Formatters';

export type NavSection =
  | 'dashboard'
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
  onNavigate,
}: {
  org: Organization;
  statements: FinancialStatementsReport | null;
  arAgeing: AgeingReport | null;
  apAgeing: AgeingReport | null;
  journals: any[];
  taxLive: { gstOutputCents: number; gstInputCents: number; netGstEstimatedCents: number; payePayableCents: number } | null;
  onNavigate: (tab: NavSection) => void;
}) {
  const tb = statements?.trialBalance;
  const pnl = statements?.profitAndLoss;
  const bs = statements?.balanceSheet;
  const cf = statements?.cashFlow;
  const isEmptyLedger = !tb || tb.journalCount === 0;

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

  const industryBundle = buildIndustryPreparationBundle(org.businessTypes);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Financial Overview</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {org.name}
            {org.industrySummary ? ` · ${org.industrySummary}` : ''} · {org.country} · Currency {org.currency} · {org.accountingBasis.toUpperCase()} Basis
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('sales')}
            className="px-3.5 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl whitespace-nowrap shrink-0 flex items-center gap-1.5 transition"
          >
            <Plus className="w-3.5 h-3.5" /> New Invoice
          </button>
          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="px-3.5 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 hover:bg-[#343942] rounded-xl whitespace-nowrap shrink-0 transition"
          >
            Record Expense / Bill
          </button>
          <button
            type="button"
            onClick={() => onNavigate('journals')}
            className="px-3.5 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-700 hover:bg-[#343942] rounded-xl whitespace-nowrap shrink-0 transition"
          >
            Post Journal
          </button>
        </div>
      </div>

      {industryBundle.templates.length > 0 && (
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Briefcase className="w-4 h-4 text-[#f5a623] shrink-0" />
              <div>
                <div className="text-sm font-semibold text-white">
                  Prepared Industry Workspace · {industryBundle.industrySummary}
                </div>
                <div className="text-xs text-gray-400 mt-0.5">
                  Tailored Chart of Accounts ({industryBundle.coaAdditions.length} industry GL accounts), Google Drive subfolders ({industryBundle.driveSubfolders.join(', ')}), and MyBUK AI guidance are active.
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onNavigate('coa')}
                className="px-3 py-1.5 text-xs font-medium text-gray-200 bg-[#1c1f24] border border-gray-700 hover:border-[#f5a623] rounded-lg transition"
              >
                Chart of Accounts
              </button>
              <button
                type="button"
                onClick={() => onNavigate('ai')}
                className="px-3 py-1.5 text-xs font-semibold text-[#f5a623] bg-[#f5a623]/10 border border-[#f5a623]/40 hover:bg-[#f5a623]/20 rounded-lg transition"
              >
                Ask Jasper (MyBUK AI)
              </button>
            </div>
          </div>
          {industryBundle.taxNotes.length > 0 && (
            <div className="text-xs text-gray-300 bg-[#1c1f24] border border-gray-800 rounded-lg px-3 py-2">
              {industryBundle.taxNotes[0]}
            </div>
          )}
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
  driveConnected = false,
  onConnectDrive,
  onJournalPosted,
}: {
  org: Organization;
  driveConnected?: boolean;
  onConnectDrive?: () => void;
  onJournalPosted: () => void;
}) {
  const [conversations, setConversations] = useState<any[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [question, setQuestion] = useState('');
  const [optimisticUserMsg, setOptimisticUserMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingDraft, setPendingDraft] = useState<any | null>(null);
  const [postingDraft, setPostingDraft] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [driveAiSnapshot, setDriveAiSnapshot] = useState<DriveAiFolderReadResult | null>(null);
  const [driveSyncing, setDriveSyncing] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const industryBundle = buildIndustryPreparationBundle(org.businessTypes);

  const syncMyBukAiDrive = async (forceRefresh = false): Promise<DriveAiFolderReadResult | null> => {
    const token = getWorkspaceAccessToken();
    if (!token) {
      setDriveAiSnapshot(null);
      return null;
    }
    setDriveSyncing(true);
    try {
      const snap = await readMyBukAiDriveFolder({
        accessToken: token,
        aiFolderId: org.driveAiFolderId || undefined,
        rootFolderId: org.driveRootFolderId || undefined,
        forceRefresh,
      });
      setDriveAiSnapshot(snap);
      return snap;
    } catch {
      return null;
    } finally {
      setDriveSyncing(false);
    }
  };

  const loadConversations = async () => {
    try {
      const res = await mybukApi.getAiConversations(org.id);
      setConversations(res.conversations);
      if (!activeConvId && res.conversations.length > 0) {
        setActiveConvId(res.conversations[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to load AI conversations.');
    }
  };

  useEffect(() => {
    setActiveConvId(null);
    setOptimisticUserMsg(null);
    void loadConversations();
  }, [org.id]);

  useEffect(() => {
    void syncMyBukAiDrive(false);
  }, [org.id, org.driveAiFolderId, org.driveRootFolderId, driveConnected]);

  const activeConv = conversations.find((c) => c.id === activeConvId) || null;
  const messages: any[] = activeConv?.messagesJson || [];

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
      let latestDriveContext = driveAiSnapshot;
      const token = getWorkspaceAccessToken();
      if (token && (!latestDriveContext || !latestDriveContext.connected)) {
        latestDriveContext = await syncMyBukAiDrive(false);
      }

      const res = await mybukApi.sendAiChat(org.id, {
        question: q,
        conversationId: activeConvId,
        driveAiContext: latestDriveContext,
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
      setError(err?.message || 'Jasper could not respond right now.');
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

  const handlePostDraft = async () => {
    if (!pendingDraft) return;
    setPostingDraft(true);
    setError('');
    try {
      await mybukApi.createJournal(org.id, {
        entryDate: pendingDraft.entryDate || new Date().toISOString().slice(0, 10),
        description: pendingDraft.description || 'Jasper Approved Journal Adjustment',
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
      onJournalPosted();
    } catch (err: any) {
      setError(err?.message || 'Could not post draft journal.');
    } finally {
      setPostingDraft(false);
    }
  };

  const quickPrompts = [
    {
      title: 'Prepare Report (MyBUK AI + Cloud)',
      prompt: `Prepare a comprehensive financial and operational report for ${org.name} (${industryBundle.industrySummary}) reading all files in our MyBUK AI Google Drive folder together with our Cloud Firestore ledger.`,
    },
    ...industryBundle.aiQuickPrompts,
    {
      title: 'Trial Balance & Cash Health',
      prompt: 'Review our current Trial Balance and summarize business performance and cash position.',
    },
    {
      title: 'PNG IRC GST Estimate',
      prompt: 'Calculate our estimated PNG GST liability and explain what supporting documents we should verify.',
    },
    {
      title: 'Receivables Ageing Risk',
      prompt: 'Analyse our Accounts Receivable ageing and highlight overdue customer risk.',
    },
  ].slice(0, 4);

  const hasScopeError = Boolean(
    driveAiSnapshot?.error &&
      /insufficient|scope|permission|403|unauthorized|401/i.test(driveAiSnapshot.error)
  );

  return (
    <div className="flex h-[calc(100vh-8.5rem)] min-h-[580px] bg-[#1c1f24] border border-gray-700/80 rounded-2xl overflow-hidden">
      {/* Collapsible ChatGPT-style History Rail */}
      {sidebarOpen && (
        <aside className="w-64 shrink-0 bg-[#22252a] border-r border-gray-700/80 flex flex-col">
          <div className="p-3 border-b border-gray-700/80 flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setActiveConvId(null);
                setOptimisticUserMsg(null);
                setError('');
                textareaRef.current?.focus();
              }}
              className="flex-1 flex items-center justify-between px-3 py-2 rounded-xl bg-[#2b2f36] hover:bg-[#343942] border border-gray-700 text-xs font-semibold text-white transition"
            >
              <span className="flex items-center gap-2">
                <Plus className="w-3.5 h-3.5 text-[#f5a623]" />
                New chat
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Collapse chat history"
              className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-[#2b2f36] transition"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
          </div>

          <div className="px-3 pt-3 pb-1.5 text-[11px] font-medium text-gray-500">
            Recent consultations
          </div>

          <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
            {conversations.length === 0 ? (
              <div className="px-3 py-4 text-xs text-gray-400 leading-relaxed">
                Your accounting consultations for {org.name} will appear here.
              </div>
            ) : (
              conversations.map((c) => {
                const isActive = c.id === activeConvId;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      setActiveConvId(c.id);
                      setOptimisticUserMsg(null);
                      setError('');
                    }}
                    className={`w-full text-left px-3 py-2.5 rounded-xl text-xs transition flex items-start gap-2.5 ${
                      isActive
                        ? 'bg-[#2b2f36] text-white font-medium border border-gray-700'
                        : 'text-gray-300 hover:bg-[#2b2f36]/60'
                    }`}
                  >
                    <MessageSquare
                      className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${
                        isActive ? 'text-[#f5a623]' : 'text-gray-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate">{c.title}</div>
                      <div className="text-[11px] text-gray-500 mt-0.5">
                        {new Date(c.updatedAt || c.createdAt).toLocaleDateString()}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* Main Chat Canvas */}
      <div className="flex-1 flex flex-col min-w-0 bg-[#1c1f24]">
        {/* Top Minimal Header */}
        <div className="px-4 py-3 border-b border-gray-800 flex flex-wrap items-center justify-between gap-3 bg-[#1c1f24]">
          <div className="flex items-center gap-2.5 min-w-0">
            {!sidebarOpen && (
              <button
                type="button"
                onClick={() => setSidebarOpen(true)}
                title="Show chat history"
                className="p-2 rounded-xl text-gray-400 hover:text-white hover:bg-[#2b2f36] transition"
              >
                <PanelLeft className="w-4 h-4" />
              </button>
            )}
            <ClaudiaRingMark size={24} />
            <div className="min-w-0">
              <h1 className="font-display text-sm font-semibold text-white truncate">
                Jasper · MyBUK AI
              </h1>
              <div className="flex items-center gap-1.5 text-[11px] text-gray-400 truncate">
                <span>Business Admin</span>
                <span aria-hidden="true">·</span>
                <span>{industryBundle.industrySummary}</span>
                <span aria-hidden="true">·</span>
                <span>Google Cloud AI + MyBUK AI Drive</span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {driveAiSnapshot?.connected ? (
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-950/50 border border-emerald-700/60 text-[11px] text-emerald-300">
                <FolderSync className="w-3.5 h-3.5 shrink-0" />
                {driveAiSnapshot.folderUrl ? (
                  <a
                    href={driveAiSnapshot.folderUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline inline-flex items-center gap-1 font-medium"
                  >
                    MyBUK AI: {driveAiSnapshot.files.length} file{driveAiSnapshot.files.length === 1 ? '' : 's'}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                ) : (
                  <span>MyBUK AI: {driveAiSnapshot.files.length} file(s)</span>
                )}
                <button
                  type="button"
                  onClick={() => void syncMyBukAiDrive(true)}
                  disabled={driveSyncing}
                  title="Refresh MyBUK AI folder"
                  className="p-0.5 text-emerald-300 hover:text-white transition"
                >
                  <RefreshCw className={`w-3 h-3 ${driveSyncing ? 'animate-spin' : ''}`} />
                </button>
              </div>
            ) : (
              onConnectDrive && (
                <button
                  type="button"
                  onClick={onConnectDrive}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold text-[#f5a623] bg-[#f5a623]/10 border border-[#f5a623]/40 hover:bg-[#f5a623]/20 flex items-center gap-1.5 transition"
                >
                  <FolderSync className="w-3.5 h-3.5" />
                  {hasScopeError ? 'Grant MyBUK AI Read Access' : 'Connect MyBUK AI Drive'}
                </button>
              )
            )}

            <button
              type="button"
              onClick={() => {
                setActiveConvId(null);
                setOptimisticUserMsg(null);
                setError('');
                textareaRef.current?.focus();
              }}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-gray-300 hover:text-white hover:bg-[#2b2f36] border border-gray-700/80 transition flex items-center gap-1.5 shrink-0"
            >
              <Plus className="w-3.5 h-3.5 text-[#f5a623]" /> New chat
            </button>
          </div>
        </div>

        {/* Scrollable Centered Message Stream */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {messages.length === 0 && !optimisticUserMsg && (
              <div className="pt-8 pb-4 text-center space-y-6">
                <div className="flex flex-col items-center gap-3">
                  <ClaudiaRingMark size={44} />
                  <h2 className="font-display text-xl font-semibold text-white">
                    {conversations.length === 0
                      ? "Hey! I'm Jasper, your Business Admin. What can I do for you today?"
                      : 'Hey! What can I do for you today?'}
                  </h2>
                  <p className="text-sm text-gray-400 max-w-md">
                    Ask Jasper directly or start with a quick request below.
                  </p>
                </div>

                <div className="grid sm:grid-cols-2 gap-3 text-left pt-2">
                  {quickPrompts.map((item) => (
                    <button
                      key={item.title}
                      type="button"
                      onClick={() => void handleSend(item.prompt)}
                      className="p-3.5 rounded-xl border border-gray-700/80 bg-[#22252a] hover:bg-[#2b2f36] hover:border-[#f5a623]/60 transition group"
                    >
                      <div className="text-xs font-semibold text-white group-hover:text-[#f5a623] transition">
                        {item.title}
                      </div>
                      <div className="text-xs text-gray-400 mt-1 line-clamp-2 leading-relaxed">
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((m, idx) => (
              <div key={idx}>
                {m.role === 'user' ? (
                  <div className="flex justify-end">
                    <div className="max-w-[82%] bg-[#2b2f36] border border-gray-700/80 text-gray-100 rounded-2xl px-4 py-3 text-[14.5px] leading-relaxed whitespace-pre-wrap">
                      {m.content}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start gap-3.5">
                    <div className="mt-0.5 shrink-0">
                      <ClaudiaRingMark size={24} />
                    </div>
                    <div className="flex-1 min-w-0 space-y-3">
                      <div className="flex items-center gap-2 text-[11px] text-gray-400">
                        <span className="font-semibold text-gray-200">Jasper</span>
                        {m.draftAction?.classificationTag &&
                          m.draftAction.classificationTag !== 'Conversational' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Figures: {m.draftAction.classificationTag}</span>
                            </>
                          )}
                      </div>

                      <FormattedAssistantMessage content={m.content} />

                      {m.draftAction?.lines?.length > 0 && (
                        <div className="border border-amber-700/60 bg-[#22252a] rounded-xl p-4 space-y-3 text-xs">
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

                      <div className="flex items-center gap-3 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleCopy(m.content, idx)}
                          className="text-[11px] text-gray-500 hover:text-gray-200 flex items-center gap-1 transition"
                        >
                          {copiedIdx === idx ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span className="text-emerald-400">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5" />
                              <span>Copy</span>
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
                <div className="max-w-[82%] bg-[#2b2f36] border border-gray-700/80 text-gray-100 rounded-2xl px-4 py-3 text-[14.5px] leading-relaxed whitespace-pre-wrap">
                  {optimisticUserMsg}
                </div>
              </div>
            )}

            {busy && (
              <div className="flex items-start gap-3.5">
                <div className="mt-0.5 shrink-0">
                  <ClaudiaRingMark size={24} />
                </div>
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-semibold text-gray-200">Jasper</div>
                  <div className="flex items-center gap-2 text-xs text-gray-400">
                    <span className="inline-flex gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-[#f5a623] animate-pulse" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#f5a623] animate-pulse [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-[#f5a623] animate-pulse [animation-delay:300ms]" />
                    </span>
                    <span>Jasper is checking your workspace...</span>
                  </div>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Docked ChatGPT-Style Bottom Composer */}
        <div className="px-4 sm:px-6 pb-4 pt-2 bg-[#1c1f24]">
          <div className="max-w-3xl mx-auto space-y-2">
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
              className="bg-[#2b2f36] border border-gray-600/80 focus-within:border-[#f5a623]/80 rounded-2xl px-4 pt-3 pb-2.5 shadow-lg transition"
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
                placeholder="Message Jasper..."
                className="w-full resize-none bg-transparent text-sm text-gray-100 placeholder-gray-400 focus:outline-none max-h-[180px] leading-relaxed"
              />
              <div className="flex items-center justify-between pt-2">
                <span className="text-[11px] text-gray-400">
                  Enter to send · Shift+Enter for new line · Draft entries require approval
                </span>
                <button
                  type="submit"
                  disabled={busy || !question.trim()}
                  aria-label="Send message"
                  className="w-8 h-8 rounded-full bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 flex items-center justify-center shrink-0 transition disabled:opacity-35 disabled:cursor-not-allowed"
                >
                  <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                </button>
              </div>
            </form>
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
    </div>
  );
}
