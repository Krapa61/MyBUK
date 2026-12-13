import React, { useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Link2,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  mybukApi,
  type Account,
  type Organization,
  type TrialBalanceReport,
} from '../services/mybukApi';
import { syncDriveFolderInteraction } from '../lib/workspaceClient';
import { suggestBankMatches } from '../lib/invoicingPure';
import { Modal } from './Modal';
import { downloadCsv, fileToBase64, formatMoney } from './Formatters';
import { UploadActionMenu } from './UploadActionMenu';

type BankingTab = 'reconcile' | 'transactions' | 'all';

const darkInput =
  'px-3 py-2 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg focus:outline-none focus:border-[#f5a623]';

const BANK_STATUS_META: Record<string, { label: string; dot: string; text: string }> = {
  reconciled: { label: 'Reconciled', dot: 'bg-emerald-400', text: 'text-emerald-300' },
  unmatched: { label: 'Unreconciled', dot: 'bg-amber-400', text: 'text-amber-300' },
  duplicate: { label: 'Duplicate', dot: 'bg-red-400', text: 'text-red-300' },
};

function BankStatusLabel({ status }: { status: string }) {
  const m = BANK_STATUS_META[status] || BANK_STATUS_META.unmatched;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${m.text}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${m.dot}`} />
      {m.label}
    </span>
  );
}

export function BankingXeroView({
  org,
  accounts,
  bankAccounts,
  transactions,
  invoices = [],
  journals = [],
  trialBalance = null,
  onRefresh,
  onOrgUpdated,
}: {
  org: Organization;
  accounts: Account[];
  bankAccounts: any[];
  transactions: any[];
  invoices?: any[];
  journals?: any[];
  trialBalance?: TrialBalanceReport | null;
  onRefresh: () => void;
  onOrgUpdated?: (org: Organization) => void;
}) {
  const cashCoa = useMemo(() => accounts.filter((a) => a.subType === 'cash_bank'), [accounts]);
  const canApprove = ['owner', 'admin', 'accountant'].includes(org.memberRole);

  const [selectedBankId, setSelectedBankId] = useState<number | 'all'>('all');
  const [activeTab, setActiveTab] = useState<BankingTab>('reconcile');
  const [searchTerm, setSearchTerm] = useState('');

  // Per-row reconciliation controls
  const [rowMode, setRowMode] = useState<Record<number, 'match' | 'create'>>({});
  const [selectedMatchId, setSelectedMatchId] = useState<Record<number, number>>({});
  const [offsetSelections, setOffsetSelections] = useState<Record<number, number>>({});

  // Add Bank Account modal
  const [showAddAcc, setShowAddAcc] = useState(false);
  const [bankName, setBankName] = useState('Bank South Pacific (BSP)');
  const [accountName, setAccountName] = useState('');
  const [accountNumberMasked, setAccountNumberMasked] = useState('');
  const [coaId, setCoaId] = useState<number>(cashCoa[0]?.id || 0);

  // Import Statement CSV modal
  const [showImport, setShowImport] = useState(false);
  const [importBankId, setImportBankId] = useState<number>(bankAccounts[0]?.id || 0);
  const [csvText, setCsvText] = useState(
    '2026-03-01,Client Deposit Ref 101,DEP-101,3500.00\n2026-03-02,PNG Power Electricity,PWR-22,-420.50'
  );

  const [busyId, setBusyId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const tbBalanceByAccountId = useMemo(() => {
    const map = new Map<number, number>();
    for (const row of trialBalance?.rows || []) {
      const bal = Number(row.closingDebitCents || 0) - Number(row.closingCreditCents || 0);
      map.set(row.accountId, bal);
    }
    return map;
  }, [trialBalance]);

  const journalMap = useMemo(() => new Map(journals.map((j) => [j.id, j])), [journals]);
  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  const bankAccMap = useMemo(() => new Map(bankAccounts.map((b) => [b.id, b])), [bankAccounts]);

  const openInvoicesForMatching = useMemo(
    () =>
      invoices.filter(
        (inv) =>
          !['quotation', 'purchase_order', 'credit_note'].includes(String(inv.docKind || '')) &&
          ['approved', 'sent', 'partially_paid', 'overdue'].includes(String(inv.status || '')) &&
          Number(inv.totalCents || 0) > Number(inv.paidCents || 0)
      ),
    [invoices]
  );

  const filteredTx = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return transactions.filter((t) => {
      if (selectedBankId !== 'all' && t.bankAccountId !== selectedBankId) return false;
      if (activeTab === 'reconcile' && t.status !== 'unmatched') return false;
      if (activeTab === 'transactions' && t.status !== 'reconciled') return false;
      if (q) {
        const hay = `${t.txDate} ${t.description} ${t.reference || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [transactions, selectedBankId, activeTab, searchTerm]);

  const summaryCounts = useMemo(() => {
    const scoped =
      selectedBankId === 'all'
        ? transactions
        : transactions.filter((t) => t.bankAccountId === selectedBankId);
    const unreconciled = scoped.filter((t) => t.status === 'unmatched');
    const reconciled = scoped.filter((t) => t.status === 'reconciled');
    return {
      unreconciledCount: unreconciled.length,
      reconciledCount: reconciled.length,
      allCount: scoped.length,
    };
  }, [transactions, selectedBankId]);

  const handleAddAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await mybukApi.createBankAccount(org.id, {
        bankName,
        accountName,
        accountNumberMasked,
        accountId: coaId || cashCoa[0]?.id,
      });
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Bank Statements'],
        onRootSynced: (_, upd) => {
          if (upd && onOrgUpdated) onOrgUpdated(upd);
        },
      });
      setShowAddAcc(false);
      setAccountName('');
      setAccountNumberMasked('');
      setBanner('Added business bank account.');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to add bank account.');
    } finally {
      setBusy(false);
    }
  };

  const handleBankFileSelected = async (file: File) => {
    if (!file) return;
    if (/\.csv$/i.test(file.name) || file.type === 'text/csv' || file.type.startsWith('text/')) {
      const text = await file.text();
      const lines = text
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      // Drop common header row if detected
      const cleaned =
        lines.length > 1 && /date/i.test(lines[0]) && /amount|debit|credit/i.test(lines[0])
          ? lines.slice(1)
          : lines;
      setCsvText(cleaned.join('\n'));
      return;
    }

    setBusy(true);
    setError('');
    try {
      const base64 = await fileToBase64(file);
      const aiRes = await mybukApi.extractDocumentFields(org.id, {
        fileName: file.name,
        mimeType: file.type || 'image/jpeg',
        fileBase64: base64,
      });
      const ex = aiRes?.extractedDataJson || {};
      const txDate = ex.issueDate || new Date().toISOString().slice(0, 10);
      const desc = String(ex.description || ex.counterpartyName || file.name).replace(/,/g, ' ');
      const ref = String(ex.invoiceNumber || '').replace(/,/g, ' ');
      const amt = Number(ex.totalAmount || ex.subtotal || 0);
      if (amt !== 0) {
        setCsvText((prev) => {
          const row = `${txDate},${desc},${ref},${amt}`;
          return prev.trim() ? `${prev.trim()}\n${row}` : row;
        });
      } else {
        setError('Could not extract a transaction amount from that photo or file. Upload a .csv statement or enter rows manually.');
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to read uploaded statement file.');
    } finally {
      setBusy(false);
    }
  };

  const handleImportCsv = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetBankId = importBankId || bankAccounts[0]?.id;
    if (!targetBankId) {
      setError('Add a bank account first before importing statement lines.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const parsed = csvText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => {
          const [txDate, description, reference, amount] = line.split(',').map((s) => s.trim());
          return {
            txDate: txDate || new Date().toISOString().slice(0, 10),
            description: description || 'Statement entry',
            reference: reference || '',
            amount: Number(amount) || 0,
          };
        })
        .filter((r) => r.amount !== 0);

      if (parsed.length === 0) {
        throw new Error('No valid non-zero statement lines found in CSV.');
      }

      const res = await mybukApi.importBankTransactions(org.id, targetBankId, parsed);
      const statementYear = parsed[0]?.txDate?.slice(0, 4) || String(new Date().getUTCFullYear());
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Bank Statements', statementYear],
        onRootSynced: (_, upd) => {
          if (upd && onOrgUpdated) onOrgUpdated(upd);
        },
      });
      setShowImport(false);
      setBanner(`Imported ${res.imported.length} bank statement line(s).`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to import bank statement.');
    } finally {
      setBusy(false);
    }
  };

  const handleReconcileGl = async (txId: number) => {
    const offsetAccountId = offsetSelections[txId];
    if (!offsetAccountId) {
      setError('Select a Chart of Accounts category before posting.');
      return;
    }
    setBusyId(txId);
    setError('');
    try {
      await mybukApi.reconcileBankTransaction(org.id, txId, offsetAccountId);
      setBanner('Reconciled bank line to General Ledger.');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to reconcile statement line.');
    } finally {
      setBusyId(null);
    }
  };

  const handleMatchInvoice = async (txId: number, invoiceId: number) => {
    if (!invoiceId) {
      setError('Select an open invoice or bill to match.');
      return;
    }
    setBusyId(txId);
    setError('');
    try {
      await mybukApi.matchBankTransactionToInvoice(org.id, txId, invoiceId);
      setBanner('Matched bank payment & reconciled invoice/bill.');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to match bank transaction.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `MyBUK_Bank_Transactions_${activeTab}.csv`,
      ['Date', 'Bank Account', 'Description', 'Reference', 'Spent', 'Received', 'Status'],
      filteredTx.map((t) => {
        const bank = bankAccMap.get(t.bankAccountId);
        const amt = Number(t.amountCents || 0);
        return [
          t.txDate,
          bank?.accountName || '',
          t.description,
          t.reference || '',
          amt < 0 ? (Math.abs(amt) / 100).toFixed(2) : '0.00',
          amt > 0 ? (amt / 100).toFixed(2) : '0.00',
          t.status,
        ];
      })
    );
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Banking &amp; Reconciliation</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            BSP, Kina Bank, Westpac &amp; ANZ statement feeds · Match payments to invoices/bills or code directly to GL
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddAcc(true)}
            className="px-3.5 py-2 text-xs font-medium border border-gray-600 bg-[#2b2f36] text-gray-100 rounded-lg hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Building2 className="w-3.5 h-3.5" /> Add Bank Account
          </button>
          <button
            type="button"
            onClick={() => {
              setImportBankId(
                selectedBankId !== 'all' ? selectedBankId : bankAccounts[0]?.id || 0
              );
              setShowImport(true);
            }}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Import Statement CSV
          </button>
        </div>
      </div>

      {/* Bank Account Cards (Xero Accounts Overview) */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {bankAccounts.length === 0 ? (
          <div className="sm:col-span-2 lg:col-span-3 bg-[#2b2f36] border border-gray-700 rounded-xl p-6 text-center text-xs text-gray-400">
            No business bank accounts linked yet. Add your BSP, Kina Bank, Westpac, or ANZ account to import statements.
          </div>
        ) : (
          bankAccounts.map((b) => {
            const active = selectedBankId === b.id;
            const glBalCents = tbBalanceByAccountId.get(b.accountId) ?? 0;
            const unmatchedCount = transactions.filter(
              (t) => t.bankAccountId === b.id && t.status === 'unmatched'
            ).length;
            const linkedCoa = accountMap.get(b.accountId);
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => setSelectedBankId(active ? 'all' : b.id)}
                className={`text-left bg-[#2b2f36] border rounded-xl p-4 transition space-y-2 ${
                  active ? 'border-[#f5a623]' : 'border-gray-700 hover:border-gray-600'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] text-gray-400">{b.bankName}</div>
                    <div className="text-sm font-semibold text-white">{b.accountName}</div>
                  </div>
                  <span className="font-ledger text-[11px] text-gray-400">
                    {b.accountNumberMasked || (linkedCoa ? `GL ${linkedCoa.code}` : '')}
                  </span>
                </div>
                <div className="flex items-end justify-between pt-2 border-t border-gray-700/70">
                  <div>
                    <div className="text-[11px] text-gray-400">Balance in MyBUK</div>
                    <div className="font-ledger text-base font-bold text-white">
                      {formatMoney(glBalCents, org.currency)}
                    </div>
                  </div>
                  {unmatchedCount > 0 ? (
                    <span className="text-xs font-semibold text-[#f5a623] whitespace-nowrap">
                      Reconcile {unmatchedCount} {unmatchedCount === 1 ? 'item' : 'items'}
                    </span>
                  ) : (
                    <span className="text-xs text-emerald-400 inline-flex items-center gap-1 whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Reconciled
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Tabs + Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between border-b border-gray-700 gap-4">
        <div className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              { id: 'reconcile', label: 'Reconcile', count: summaryCounts.unreconciledCount },
              { id: 'transactions', label: 'Account Transactions', count: summaryCounts.reconciledCount },
              { id: 'all', label: 'Bank Statements', count: summaryCounts.allCount },
            ] as const
          ).map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`pb-2.5 text-xs font-semibold border-b-2 transition whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                  active
                    ? 'border-[#f5a623] text-white'
                    : 'border-transparent text-gray-400 hover:text-gray-200'
                }`}
              >
                <span>{t.label}</span>
                <span className="font-ledger text-[11px] text-gray-500">({t.count})</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 pb-2">
          {selectedBankId !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedBankId('all')}
              className="px-2.5 py-1 text-[11px] text-[#f5a623] hover:underline whitespace-nowrap"
            >
              Show All Accounts
            </button>
          )}
          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search payee, ref, date..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg focus:outline-none focus:border-[#f5a623]"
            />
          </div>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 text-xs bg-[#1c1f24] text-gray-300 border border-gray-700 rounded-lg hover:bg-[#2b2f36] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-lg p-3">
          {error}
        </div>
      )}
      {banner && (
        <div className="bg-emerald-950/50 border border-emerald-800/70 text-emerald-200 text-xs rounded-lg p-3">
          {banner}
        </div>
      )}

      {/* Reconcile Feed View (Xero Two-Column Statement Line <-> Match/Create Rows) */}
      {activeTab === 'reconcile' ? (
        <div className="space-y-3">
          {filteredTx.length === 0 ? (
            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-10 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-emerald-400 mx-auto" />
              <div className="text-sm font-semibold text-white">All caught up</div>
              <div className="text-xs text-gray-400">
                No unreconciled bank statement lines remaining. Import a new CSV statement to reconcile more entries.
              </div>
            </div>
          ) : (
            filteredTx.map((t) => {
              const isInflow = Number(t.amountCents) >= 0;
              const absCents = Math.abs(Number(t.amountCents || 0));
              const suggestions = suggestBankMatches(t, openInvoicesForMatching);
              const eligibleDocs = openInvoicesForMatching.filter(
                (inv) =>
                  inv.direction === (isInflow ? 'sales' : 'purchase') &&
                  Number(inv.totalCents || 0) - Number(inv.paidCents || 0) >= absCents
              );
              const defaultMode: 'match' | 'create' = suggestions.length > 0 ? 'match' : 'create';
              const mode = rowMode[t.id] || defaultMode;
              const chosenMatchId =
                selectedMatchId[t.id] ?? suggestions[0]?.invoiceId ?? eligibleDocs[0]?.id ?? 0;
              const bankAcc = bankAccMap.get(t.bankAccountId);
              const isBusy = busyId === t.id;

              return (
                <div
                  key={t.id}
                  className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12"
                >
                  {/* Left: Bank Statement Line */}
                  <div className="lg:col-span-5 p-4 bg-[#1c1f24]/60 border-b lg:border-b-0 lg:border-r border-gray-700 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 text-[11px] text-gray-400">
                          <span className="font-ledger">{t.txDate}</span>
                          {bankAcc && <span>· {bankAcc.accountName}</span>}
                        </div>
                        <div className="text-sm font-semibold text-white">{t.description}</div>
                        {t.reference && (
                          <div className="text-[11px] font-ledger text-gray-400">
                            Ref: {t.reference}
                          </div>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <div className="text-[10px] uppercase tracking-wider text-gray-400 flex items-center justify-end gap-1">
                          {isInflow ? (
                            <>
                              <ArrowDownLeft className="w-3 h-3 text-emerald-400" /> Received
                            </>
                          ) : (
                            <>
                              <ArrowUpRight className="w-3 h-3 text-red-400" /> Spent
                            </>
                          )}
                        </div>
                        <div
                          className={`font-ledger text-base font-bold mt-0.5 ${
                            isInflow ? 'text-emerald-400' : 'text-red-400'
                          }`}
                        >
                          {formatMoney(absCents, org.currency)}
                        </div>
                      </div>
                    </div>

                    {suggestions.length > 0 && (
                      <div className="text-[11px] text-[#f5a623] flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Suggested match: <strong>{suggestions[0].invoiceNumber}</strong> ({suggestions[0].contactName} · {suggestions[0].reason})
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Right: Match Invoice/Bill OR Code to GL Account */}
                  <div className="lg:col-span-7 p-4 flex flex-col justify-between gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex bg-[#1c1f24] border border-gray-700 rounded-lg p-0.5">
                        <button
                          type="button"
                          onClick={() => setRowMode({ ...rowMode, [t.id]: 'match' })}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition ${
                            mode === 'match' ? 'bg-[#2b2f36] text-white' : 'text-gray-400 hover:text-gray-200'
                          }`}
                        >
                          Match {isInflow ? 'Invoice' : 'Bill'} ({eligibleDocs.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setRowMode({ ...rowMode, [t.id]: 'create' })}
                          className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition ${
                            mode === 'create' ? 'bg-[#2b2f36] text-white' : 'text-gray-400 hover:text-gray-200'
                          }`}
                        >
                          Create / Code to GL
                        </button>
                      </div>

                      <BankStatusLabel status={t.status} />
                    </div>

                    {mode === 'match' ? (
                      eligibleDocs.length === 0 ? (
                        <div className="text-xs text-gray-400 flex items-center justify-between gap-3 py-1">
                          <span>
                            No open {isInflow ? 'customer invoices' : 'supplier bills'} with balance ≥ {formatMoney(absCents, org.currency)}.
                          </span>
                          <button
                            type="button"
                            onClick={() => setRowMode({ ...rowMode, [t.id]: 'create' })}
                            className="text-xs text-[#f5a623] hover:underline whitespace-nowrap shrink-0"
                          >
                            Code to GL instead
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={chosenMatchId}
                            onChange={(e) =>
                              setSelectedMatchId({ ...selectedMatchId, [t.id]: Number(e.target.value) })
                            }
                            className={`flex-1 min-w-[220px] ${darkInput}`}
                          >
                            {eligibleDocs.map((inv) => {
                              const open = Number(inv.totalCents || 0) - Number(inv.paidCents || 0);
                              return (
                                <option key={inv.id} value={inv.id}>
                                  {inv.invoiceNumber} · {inv.contactName} · Open {formatMoney(open, org.currency)}
                                </option>
                              );
                            })}
                          </select>
                          {canApprove && (
                            <button
                              type="button"
                              disabled={isBusy || !chosenMatchId}
                              onClick={() => void handleMatchInvoice(t.id, chosenMatchId)}
                              className="px-3.5 py-2 text-xs font-bold bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                              {isBusy ? 'Matching...' : 'OK · Match'}
                            </button>
                          )}
                        </div>
                      )
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={offsetSelections[t.id] || ''}
                          onChange={(e) =>
                            setOffsetSelections({ ...offsetSelections, [t.id]: Number(e.target.value) })
                          }
                          className={`flex-1 min-w-[220px] ${darkInput}`}
                        >
                          <option value="">Select Chart of Accounts category...</option>
                          {accounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} · {a.name} ({a.accountType})
                            </option>
                          ))}
                        </select>
                        {canApprove && (
                          <button
                            type="button"
                            disabled={isBusy || !offsetSelections[t.id]}
                            onClick={() => void handleReconcileGl(t.id)}
                            className="px-3.5 py-2 text-xs font-bold bg-[#f5a623] hover:bg-[#e0951f] text-gray-950 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            {isBusy ? 'Posting...' : 'OK · Post & Reconcile'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        /* Account Transactions / Bank Statements High-Density Table */
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Bank Account</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Description</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Reference</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Spent</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Received</th>
                  <th className="text-left px-3 py-2.5 font-semibold">GL / Journal</th>
                  <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700/60">
                {filteredTx.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-gray-400">
                      No statement lines match this filter.
                    </td>
                  </tr>
                ) : (
                  filteredTx.map((t) => {
                    const bankAcc = bankAccMap.get(t.bankAccountId);
                    const amt = Number(t.amountCents || 0);
                    const matchedJournal = t.matchedJournalId ? journalMap.get(t.matchedJournalId) : null;
                    const offsetAcc = t.suggestedAccountId ? accountMap.get(t.suggestedAccountId) : null;
                    return (
                      <tr key={t.id} className="hover:bg-[#343942]/45 transition-colors">
                        <td className="px-4 py-2.5 font-ledger text-gray-300 whitespace-nowrap">{t.txDate}</td>
                        <td className="px-3 py-2.5 text-gray-400 whitespace-nowrap">
                          {bankAcc?.accountName || '—'}
                        </td>
                        <td className="px-4 py-2.5 text-white font-medium">{t.description}</td>
                        <td className="px-3 py-2.5 font-ledger text-gray-400">{t.reference || '—'}</td>
                        <td className="px-3 py-2.5 text-right font-ledger text-red-400 whitespace-nowrap">
                          {amt < 0 ? formatMoney(Math.abs(amt), org.currency) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-ledger text-emerald-400 whitespace-nowrap">
                          {amt > 0 ? formatMoney(amt, org.currency) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-gray-300 whitespace-nowrap">
                          {matchedJournal ? (
                            <span className="font-ledger text-[#f5a623]">
                              {matchedJournal.journalNumber}
                              {offsetAcc ? ` · ${offsetAcc.code}` : ''}
                            </span>
                          ) : offsetAcc ? (
                            <span className="font-ledger text-gray-300">
                              {offsetAcc.code} · {offsetAcc.name}
                            </span>
                          ) : (
                            <span className="text-gray-500">—</span>
                          )}
                        </td>
                        <td className="px-4 py-2.5">
                          <BankStatusLabel status={t.status} />
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add Bank Account Modal */}
      <Modal isOpen={showAddAcc} onClose={() => setShowAddAcc(false)} title="Add Business Bank Account">
        <form onSubmit={handleAddAccount} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Bank Institution</label>
            <select value={bankName} onChange={(e) => setBankName(e.target.value)} className={`w-full ${darkInput}`}>
              <option value="Bank South Pacific (BSP)">Bank South Pacific (BSP)</option>
              <option value="Kina Bank">Kina Bank</option>
              <option value="Westpac PNG">Westpac PNG</option>
              <option value="ANZ PNG">ANZ PNG</option>
              <option value="International Bank">Other / International Bank</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Account Label *</label>
            <input
              type="text"
              required
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              placeholder="e.g. BSP Operating Cheque Account"
              className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Masked Account Number</label>
            <input
              type="text"
              value={accountNumberMasked}
              onChange={(e) => setAccountNumberMasked(e.target.value)}
              placeholder="e.g. **** 4821"
              className={`w-full ${darkInput} font-ledger`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Linked General Ledger Account</label>
            <select value={coaId} onChange={(e) => setCoaId(Number(e.target.value))} className={`w-full ${darkInput}`}>
              {cashCoa.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} · {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddAcc(false)}
              className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] rounded-lg"
            >
              {busy ? 'Saving...' : 'Save Bank Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Import Bank Statement CSV Modal */}
      <Modal isOpen={showImport} onClose={() => setShowImport(false)} title="Import Bank Statement Lines (CSV)" size="lg">
        <form onSubmit={handleImportCsv} className="space-y-4">
          {bankAccounts.length === 0 ? (
            <div className="bg-amber-950/50 border border-amber-800/80 text-amber-200 text-xs rounded-lg p-3">
              Please add a business bank account first before importing statement lines.
            </div>
          ) : (
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div className="flex-1 min-w-[220px]">
                <label className="block text-xs font-medium text-gray-300 mb-1">Target Bank Account</label>
                <select
                  value={importBankId || bankAccounts[0]?.id || ''}
                  onChange={(e) => setImportBankId(Number(e.target.value))}
                  className={`w-full ${darkInput}`}
                >
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bankName} — {b.accountName}
                    </option>
                  ))}
                </select>
              </div>
              <UploadActionMenu
                label={busy ? 'Reading Statement...' : 'Upload Statement'}
                disabled={busy}
                fileAccept=".csv,text/csv,.pdf,image/*"
                onFileSelected={(file) => void handleBankFileSelected(file)}
                className="px-3 py-2 text-xs font-medium bg-[#1c1f24] border border-gray-600 text-gray-200 hover:border-[#f5a623] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition disabled:opacity-50"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">
              CSV Rows (YYYY-MM-DD,Description,Reference,SignedAmount)
            </label>
            <textarea
              rows={6}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className={`w-full ${darkInput} font-ledger`}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowImport(false)}
              className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || bankAccounts.length === 0}
              className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] rounded-lg disabled:opacity-50"
            >
              {busy ? 'Importing...' : 'Import Statement Lines'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
