import React, { useState } from 'react';
import {
  Plus,
  Mail,
  DollarSign,
  Printer,
  Upload,
  Trash2,
  CheckCircle2,
  Building2,
  FileSpreadsheet,
} from 'lucide-react';
import {
  mybukApi,
  type Account,
  type AgeingReport,
  type Organization,
} from '../services/mybukApi';
import {
  getWorkspaceAccessToken,
  getWorkspaceProvider,
  signInWithWorkspaceProvider,
} from '../lib/firebase';
import {
  ensureInteractionFolder,
  sendWorkspaceEmail,
  syncDriveFolderInteraction,
  uploadFileToDrive,
} from '../lib/workspaceClient';
import { Modal } from './Modal';
import { ConfirmActionModal, StatusTag, fileToBase64, formatMoney, triggerPrint } from './Formatters';

const darkInput = 'px-3 py-2 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl focus:outline-none focus:border-[#f5a623]';

export function InvoicesAndExpensesView({
  mode,
  org,
  accounts,
  contacts,
  invoices,
  ageing,
  onRefresh,
  onOrgUpdated,
}: {
  mode: 'sales' | 'purchase';
  org: Organization;
  accounts: Account[];
  contacts: any[];
  invoices: any[];
  ageing: AgeingReport | null;
  onRefresh: () => void;
  onOrgUpdated: (org: Organization) => void;
}) {
  const isSales = mode === 'sales';
  const filteredInvoices = invoices.filter((i) => i.direction === mode);
  const matchingContacts = contacts.filter((c) =>
    isSales ? c.contactType === 'customer' || c.contactType === 'both' : c.contactType === 'supplier' || c.contactType === 'both'
  );
  const selectableAccounts = accounts.filter((a) =>
    isSales ? a.accountType === 'revenue' : a.accountType === 'expense' || a.accountType === 'cogs' || a.accountType === 'asset'
  );
  const bankAccountsCoa = accounts.filter((a) => a.subType === 'cash_bank');

  const [showCreate, setShowCreate] = useState(false);
  const [docKind, setDocKind] = useState(isSales ? 'invoice' : 'bill');
  const [contactId, setContactId] = useState<string>('');
  const [contactName, setContactName] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState(new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10));
  const [approveAndPost, setApproveAndPost] = useState(true);
  const [paidImmediately, setPaidImmediately] = useState(false);
  const [notes, setNotes] = useState('');
  const [attachedDocId, setAttachedDocId] = useState<number | null>(null);
  const [lines, setLines] = useState<Array<{ description: string; accountId: number; quantity: number; unitPrice: string; taxRate: number }>>([
    {
      description: '',
      accountId: selectableAccounts[0]?.id || accounts[0]?.id || 0,
      quantity: 1,
      unitPrice: '',
      taxRate: org.gstRegistered ? 10 : 0,
    },
  ]);

  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payBankCoaId, setPayBankCoaId] = useState<number>(bankAccountsCoa[0]?.id || 0);

  const [previewInvoice, setPreviewInvoice] = useState<any | null>(null);
  const [gmailTarget, setGmailTarget] = useState<any | null>(null);
  const [gmailToEmail, setGmailToEmail] = useState('');
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractBanner, setExtractBanner] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const handleExtractFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setExtractBusy(true);
    setError('');
    setExtractBanner('');
    try {
      const wsToken = getWorkspaceAccessToken();
      const targetFolderName = isSales ? 'Sales Invoices' : 'Purchase Invoices';

      const driveTask = async () => {
        if (!wsToken) {
          return { driveFileId: '', driveFolderId: '', driveWebViewLink: '' };
        }
        const folderRes = await ensureInteractionFolder({
          accessToken: wsToken,
          rootFolderId: org.driveRootFolderId || undefined,
          folderPath: [targetFolderName, issueDate.slice(0, 4)],
        });
        const uploaded = await uploadFileToDrive({
          accessToken: wsToken,
          folderId: folderRes.folderId,
          file,
        });
        if (!org.driveRootFolderId && folderRes.rootFolderId) {
          void mybukApi
            .updateOrgSettings(org.id, { driveRootFolderId: folderRes.rootFolderId })
            .then((updated) => onOrgUpdated({ ...org, ...updated.organization }))
            .catch(() => {});
        }
        return {
          driveFileId: uploaded.id,
          driveFolderId: folderRes.folderId,
          driveWebViewLink: uploaded.webViewLink,
        };
      };

      const aiTask = async () => {
        const base64 = await fileToBase64(file);
        return mybukApi.extractDocumentFields(org.id, {
          fileName: file.name,
          mimeType: file.type || 'application/pdf',
          fileBase64: base64,
        });
      };

      const [driveResult, aiResult] = await Promise.all([driveTask(), aiTask()]);
      const { driveFileId, driveFolderId, driveWebViewLink } = driveResult;

      const saved = await mybukApi.registerDocument(org.id, {
        title: file.name,
        fileName: file.name,
        docCategory: targetFolderName,
        fiscalYear: issueDate.slice(0, 4),
        mimeType: file.type || 'application/pdf',
        sizeBytes: file.size,
        driveFileId,
        driveFolderId,
        driveWebViewLink,
        extractedDataJson: aiResult.extractedDataJson,
        extractionStatus: aiResult.extractionStatus,
      });

      setAttachedDocId(saved.document.id);
      const ex = saved.document.extractedDataJson || {};
      if (ex.counterpartyName) setContactName(ex.counterpartyName);
      if (ex.issueDate) setIssueDate(ex.issueDate);
      if (ex.dueDate) setDueDate(ex.dueDate);
      const matchedAcc =
        selectableAccounts.find((a) => a.code === ex.suggestedAccountCode) ||
        selectableAccounts[0] ||
        accounts[0];
      if (ex.totalAmount || ex.subtotal) {
        const net = Number(ex.subtotal) || Number(ex.totalAmount) || 0;
        const hasTax = Number(ex.taxAmount) > 0;
        setLines([
          {
            description: ex.description || file.name,
            accountId: matchedAcc?.id || 0,
            quantity: 1,
            unitPrice: String(net.toFixed(2)),
            taxRate: hasTax ? 10 : 0,
          },
        ]);
      }
      setExtractBanner(
        driveFileId
          ? `Uploaded to Google Drive and extracted fields from ${file.name}. Review all amounts before posting.`
          : `Extracted fields from ${file.name} (Drive disconnected — saved metadata to Firestore). Review before posting.`
      );
    } catch (err: any) {
      setError(err?.message || 'Document extraction failed.');
    } finally {
      setExtractBusy(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await mybukApi.createInvoice(org.id, {
        direction: mode,
        docKind,
        contactId: contactId ? Number(contactId) : null,
        contactName: contactName.trim(),
        issueDate,
        dueDate,
        approveAndPost,
        paidImmediately,
        documentId: attachedDocId,
        notes,
        lines: lines.map((l) => ({
          description: l.description || 'Item',
          accountId: Number(l.accountId),
          quantity: Number(l.quantity) || 1,
          unitPrice: Number(l.unitPrice) || 0,
          taxRate: Number(l.taxRate) || 0,
        })),
      });
      const txYear = (issueDate || new Date().toISOString()).slice(0, 4);
      const txFolder = isSales
        ? 'Sales Invoices'
        : docKind === 'expense'
          ? 'Receipts'
          : 'Purchase Invoices';
      void syncDriveFolderInteraction({
        org,
        folderPath: [txFolder, txYear],
        onRootSynced: (_, upd) => {
          if (upd) onOrgUpdated(upd);
        },
      });
      setShowCreate(false);
      setContactName('');
      setNotes('');
      setAttachedDocId(null);
      setExtractBanner('');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to save transaction.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setBusy(true);
    setError('');
    try {
      await mybukApi.payInvoice(org.id, payTarget.id, {
        amount: Number(payAmount),
        paymentDate: payDate,
        bankAccountCoaId: payBankCoaId || null,
      });
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Payment Remittances', (payDate || new Date().toISOString()).slice(0, 4)],
        onRootSynced: (_, upd) => {
          if (upd) onOrgUpdated(upd);
        },
      });
      setPayTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Payment posting failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveDoc = async (inv: any) => {
    setBusy(true);
    setError('');
    try {
      await mybukApi.approveInvoice(org.id, inv.id);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmSendGmail = async () => {
    if (!gmailTarget || !gmailToEmail.trim()) return;
    if (gmailTarget.status === 'draft') {
      setError('Approve this invoice or quotation before sending it to a customer.');
      return;
    }
    setBusy(true);
    setError('');
    const provider = getWorkspaceProvider();
    const providerLabel = provider === 'microsoft' ? 'Outlook' : 'Gmail';
    const isQuote = gmailTarget.docKind === 'quotation';
    const docLabel = isQuote ? 'Quotation' : 'Invoice';
    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        const res = await signInWithWorkspaceProvider(provider, true);
        if (!res) return;
        token = res.workspaceAccessToken;
      }
      if (!token) {
        throw new Error(`${providerLabel} mail authorization is required to send this ${docLabel.toLowerCase()}.`);
      }
      const subject = `${docLabel} ${gmailTarget.invoiceNumber} from ${org.name}`;
      const bodyText = [
        `Dear ${gmailTarget.contactName},`,
        '',
        `Please find your ${docLabel.toLowerCase()} summary from ${org.name}:`,
        `${docLabel} Number: ${gmailTarget.invoiceNumber}`,
        `Issue Date: ${gmailTarget.issueDate}`,
        `${isQuote ? 'Valid Until' : 'Due Date'}: ${gmailTarget.dueDate}`,
        `Total Amount: ${formatMoney(gmailTarget.totalCents, org.currency)}`,
        ...(isQuote
          ? []
          : [`Outstanding Balance: ${formatMoney(gmailTarget.totalCents - gmailTarget.paidCents, org.currency)}`]),
        '',
        gmailTarget.notes ? `Notes: ${gmailTarget.notes}` : '',
        '',
        `Thank you for your business.`,
        org.name,
      ].join('\n');

      await sendWorkspaceEmail({
        accessToken: token,
        toEmail: gmailToEmail.trim(),
        subject,
        bodyText,
      });
      await mybukApi.markInvoiceSent(org.id, gmailTarget.id, gmailToEmail.trim());
      setGmailTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || `Failed to send ${docLabel.toLowerCase()} via ${providerLabel}.`);
    } finally {
      setBusy(false);
    }
  };

  const calcPreview = lines.reduce(
    (acc, l) => {
      const net = (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0);
      const tax = net * ((Number(l.taxRate) || 0) / 100);
      acc.sub += net;
      acc.tax += tax;
      acc.total += net + tax;
      return acc;
    },
    { sub: 0, tax: 0, total: 0 }
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            {isSales ? 'Revenue, Customers & Sales Invoicing' : 'Purchases, Suppliers & Expenses'}
          </h1>
          <p className="text-sm text-gray-400 mt-0.5">
            {isSales
              ? 'Quotations, tax invoices, credit notes, customer receipts, and AR ageing'
              : 'Purchase orders, supplier bills, expense receipts, AI extraction, and AP ageing'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDocKind(isSales ? 'invoice' : 'bill');
            setShowCreate(true);
          }}
          className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" /> {isSales ? 'New Invoice / Quote' : 'New Bill / Expense'}
        </button>
      </div>

      {/* Ageing Bar */}
      {ageing && (
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
          {[
            { label: 'Total Outstanding', val: ageing.buckets.totalOutstandingCents },
            { label: 'Current', val: ageing.buckets.currentCents },
            { label: '1–30 Days', val: ageing.buckets.days1to30Cents },
            { label: '31–60 Days', val: ageing.buckets.days31to60Cents },
            { label: '61–90 Days', val: ageing.buckets.days61to90Cents },
            { label: '90+ Days', val: ageing.buckets.days90PlusCents },
          ].map((b) => (
            <div key={b.label} className="bg-[#2b2f36] border border-gray-700 rounded-xl p-3">
              <div className="text-[11px] text-gray-400">{b.label}</div>
              <div className="font-ledger text-sm font-semibold text-white mt-0.5">
                {formatMoney(b.val, org.currency)}
              </div>
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">
          {error}
        </div>
      )}

      {/* Invoices / Bills Table */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Number</th>
                <th className="text-left px-4 py-2.5 font-semibold">Kind</th>
                <th className="text-left px-4 py-2.5 font-semibold">
                  {isSales ? 'Customer' : 'Supplier'}
                </th>
                <th className="text-left px-4 py-2.5 font-semibold">Issue Date</th>
                <th className="text-left px-4 py-2.5 font-semibold">Due Date</th>
                <th className="text-left px-4 py-2.5 font-semibold">Status</th>
                <th className="text-right px-4 py-2.5 font-semibold">Total</th>
                <th className="text-right px-4 py-2.5 font-semibold">Balance Due</th>
                <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/60">
              {filteredInvoices.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-gray-400">
                    No {isSales ? 'sales invoices or quotations' : 'supplier bills or expenses'} recorded yet.
                  </td>
                </tr>
              ) : (
                filteredInvoices.map((inv) => {
                  const balanceCents = Math.max(0, Number(inv.totalCents) - Number(inv.paidCents));
                  const canPay =
                    balanceCents > 0 &&
                    inv.docKind !== 'quotation' &&
                    inv.docKind !== 'purchase_order' &&
                    inv.status !== 'draft';
                  return (
                    <tr key={inv.id} className="hover:bg-[#343942]/50">
                      <td className="px-4 py-2.5 font-ledger font-semibold text-white">
                        {inv.invoiceNumber}
                      </td>
                      <td className="px-4 py-2.5 uppercase text-gray-400">{inv.docKind.replace('_', ' ')}</td>
                      <td className="px-4 py-2.5 text-gray-100 font-medium">{inv.contactName}</td>
                      <td className="px-4 py-2.5 font-ledger text-gray-300">{inv.issueDate}</td>
                      <td className="px-4 py-2.5 font-ledger text-gray-300">{inv.dueDate}</td>
                      <td className="px-4 py-2.5">
                        <StatusTag
                          tone={
                            inv.status === 'paid'
                              ? 'emerald'
                              : inv.status === 'draft'
                                ? 'amber'
                                : inv.status === 'sent'
                                  ? 'teal'
                                  : 'slate'
                          }
                        >
                          {inv.status.replace('_', ' ')}
                        </StatusTag>
                      </td>
                      <td className="px-4 py-2.5 text-right font-ledger font-medium">
                        {formatMoney(inv.totalCents, org.currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white">
                        {formatMoney(balanceCents, org.currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setPreviewInvoice(inv)}
                          className="px-2 py-1 text-[11px] bg-[#1c1f24] border border-gray-600 rounded-lg hover:bg-gray-800"
                        >
                          View
                        </button>
                        {inv.status === 'draft' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleApproveDoc(inv)}
                            className="px-2 py-1 text-[11px] font-semibold bg-emerald-950/70 border border-emerald-700/70 text-emerald-200 rounded-lg hover:bg-emerald-900/80 disabled:opacity-40"
                          >
                            Approve
                          </button>
                        )}
                        {isSales && (inv.docKind === 'invoice' || inv.docKind === 'quotation') && inv.status !== 'draft' && (
                          <button
                            type="button"
                            onClick={() => {
                              const matchedContact = contacts.find((c) => c.id === inv.contactId || c.name === inv.contactName);
                              setGmailToEmail(matchedContact?.email || '');
                              setGmailTarget(inv);
                            }}
                            className="px-2 py-1 text-[11px] bg-[#1c1f24] border border-gray-600 rounded-lg hover:bg-gray-800 inline-flex items-center gap-1"
                          >
                            <Mail className="w-3 h-3" /> Send
                          </button>
                        )}
                        {canPay && (
                          <button
                            type="button"
                            onClick={() => {
                              setPayTarget(inv);
                              setPayAmount((balanceCents / 100).toFixed(2));
                            }}
                            className="px-2 py-1 text-[11px] font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] inline-flex items-center gap-1"
                          >
                            <DollarSign className="w-3 h-3" /> {isSales ? 'Receipt' : 'Pay'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Modal */}
      <Modal
        isOpen={showCreate}
        onClose={() => setShowCreate(false)}
        title={isSales ? 'Create Sales Document' : 'Record Purchase Bill / Expense'}
        size="xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {!isSales && (
            <div className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-white">
                  AI Document Extraction & Google Drive Archive
                </div>
                <div className="text-[11px] text-gray-400">
                  Upload a supplier invoice or receipt PDF/image to extract fields for review.
                </div>
              </div>
              <label className="px-3 py-1.5 bg-[#2b2f36] border border-gray-600 rounded-lg text-xs font-medium text-gray-100 hover:bg-[#343942] cursor-pointer inline-flex items-center gap-1.5">
                <Upload className="w-3.5 h-3.5 text-[#f5a623]" />
                {extractBusy ? 'Extracting...' : 'Upload & Extract'}
                <input
                  type="file"
                  accept=".pdf,image/*"
                  onChange={handleExtractFile}
                  disabled={extractBusy}
                  className="hidden"
                />
              </label>
            </div>
          )}

          {extractBanner && (
            <div className="bg-amber-950/50 border border-amber-700/70 text-amber-200 text-xs rounded-xl p-2.5">
              {extractBanner}
            </div>
          )}

          <div className="grid sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Document Type</label>
              <select
                value={docKind}
                onChange={(e) => setDocKind(e.target.value)}
                className={`w-full ${darkInput}`}
              >
                {isSales ? (
                  <>
                    <option value="invoice">Sales Tax Invoice</option>
                    <option value="quotation">Quotation (Non-Posting)</option>
                    <option value="credit_note">Credit Note</option>
                  </>
                ) : (
                  <>
                    <option value="bill">Supplier Bill</option>
                    <option value="expense">Direct Expense Receipt</option>
                    <option value="purchase_order">Purchase Order (Non-Posting)</option>
                    <option value="credit_note">Supplier Credit Note</option>
                  </>
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">
                {isSales ? 'Saved Customer' : 'Saved Supplier'}
              </label>
              <select
                value={contactId}
                onChange={(e) => {
                  setContactId(e.target.value);
                  const found = matchingContacts.find((c) => String(c.id) === e.target.value);
                  if (found) setContactName(found.name);
                }}
                className={`w-full ${darkInput}`}
              >
                <option value="">-- Enter below or select --</option>
                {matchingContacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">
                {isSales ? 'Customer Name *' : 'Supplier Name *'}
              </label>
              <input
                type="text"
                required
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder={isSales ? 'e.g. Coral Sea Hotels' : 'e.g. PNG Power Ltd'}
                className={`w-full ${darkInput}`}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Issue Date</label>
                <input
                  type="date"
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl font-ledger"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-300 mb-1">Due Date</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full px-2 py-2 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl font-ledger"
                />
              </div>
            </div>
          </div>

          <div className="border border-gray-700 rounded-xl overflow-hidden">
            <table className="w-full text-xs">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-left px-3 py-2">GL Account</th>
                  <th className="text-right px-3 py-2 w-20">Qty</th>
                  <th className="text-right px-3 py-2 w-28">Unit Price</th>
                  <th className="text-right px-3 py-2 w-24">GST %</th>
                  <th className="w-8" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700/60">
                {lines.map((l, idx) => (
                  <tr key={idx}>
                    <td className="p-2">
                      <input
                        type="text"
                        required
                        value={l.description}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].description = e.target.value;
                          setLines(next);
                        }}
                        placeholder="Item or service description"
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-xs"
                      />
                    </td>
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
                        {(selectableAccounts.length > 0 ? selectableAccounts : accounts).map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} · {a.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={l.quantity}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].quantity = Number(e.target.value);
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-right font-ledger"
                      />
                    </td>
                    <td className="p-2">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        required
                        value={l.unitPrice}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].unitPrice = e.target.value;
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-right font-ledger"
                      />
                    </td>
                    <td className="p-2">
                      <select
                        value={l.taxRate}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx].taxRate = Number(e.target.value);
                          setLines(next);
                        }}
                        className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-right font-ledger"
                      >
                        <option value={10}>10% GST</option>
                        <option value={0}>0% Exempt</option>
                      </select>
                    </td>
                    <td className="p-2 text-center">
                      {lines.length > 1 && (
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
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={() =>
                setLines([
                  ...lines,
                  {
                    description: '',
                    accountId: selectableAccounts[0]?.id || accounts[0]?.id || 0,
                    quantity: 1,
                    unitPrice: '',
                    taxRate: org.gstRegistered ? 10 : 0,
                  },
                ])
              }
              className="text-xs font-semibold text-[#f5a623] hover:text-[#e0951f] flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Add Line Item
            </button>

            <div className="text-right text-xs space-y-0.5 font-ledger">
              <div className="text-gray-400">Subtotal: {org.currency} {calcPreview.sub.toFixed(2)}</div>
              <div className="text-gray-400">GST: {org.currency} {calcPreview.tax.toFixed(2)}</div>
              <div className="text-sm font-bold text-white">
                Total: {org.currency} {calcPreview.total.toFixed(2)}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-gray-700 pt-3">
            <div className="space-y-1.5 text-xs text-gray-300">
              {docKind !== 'purchase_order' && (
                <>
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={approveAndPost}
                      onChange={(e) => setApproveAndPost(e.target.checked)}
                      className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623]"
                    />
                    {docKind === 'quotation'
                      ? 'Approve Quotation immediately (ready to send to customer)'
                      : 'Approve & Post immediately to General Ledger & Trial Balance'}
                  </label>
                  {approveAndPost && docKind !== 'quotation' && (
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={paidImmediately}
                        onChange={(e) => setPaidImmediately(e.target.checked)}
                        className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623]"
                      />
                      Paid immediately by Cash / Bank (settle without AR/AP balance)
                    </label>
                  )}
                </>
              )}
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setShowCreate(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl"
              >
                {busy ? 'Saving...' : 'Save Transaction'}
              </button>
            </div>
          </div>
        </form>
      </Modal>

      {/* Payment Modal */}
      <Modal
        isOpen={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={isSales ? `Record Customer Receipt — ${payTarget?.invoiceNumber}` : `Record Supplier Payment — ${payTarget?.invoiceNumber}`}
      >
        <form onSubmit={handleRecordPayment} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Payment Date</label>
              <input
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className={`w-full ${darkInput} font-ledger`}
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Amount ({org.currency})</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className={`w-full ${darkInput} font-ledger`}
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Cash / Bank Account</label>
            <select
              value={payBankCoaId}
              onChange={(e) => setPayBankCoaId(Number(e.target.value))}
              className={`w-full ${darkInput}`}
            >
              {bankAccountsCoa.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} · {a.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setPayTarget(null)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] rounded-xl">
              {busy ? 'Posting...' : 'Post Payment Journal'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Printable Invoice Preview */}
      <Modal
        isOpen={Boolean(previewInvoice)}
        onClose={() => setPreviewInvoice(null)}
        title={`Document Preview — ${previewInvoice?.invoiceNumber || ''}`}
        size="lg"
        printable
      >
        {previewInvoice && (
          <div className="space-y-4">
            <div className="flex justify-between border-b border-gray-700 pb-4">
              <div>
                <div className="font-display text-lg font-bold text-white">{org.name}</div>
                {org.tinNumber && <div className="text-xs text-gray-400">IRC TIN: {org.tinNumber}</div>}
                <div className="text-xs text-gray-400">{org.country}</div>
              </div>
              <div className="text-right">
                <div className="text-xs uppercase font-semibold text-[#f5a623]">
                  {previewInvoice.docKind.replace('_', ' ')}
                </div>
                <div className="font-ledger text-base font-bold text-white">{previewInvoice.invoiceNumber}</div>
                <div className="text-xs text-gray-400">
                  Issue: {previewInvoice.issueDate} · Due: {previewInvoice.dueDate}
                </div>
              </div>
            </div>
            <div className="text-xs text-gray-200">
              <strong>{isSales ? 'Bill To:' : 'Supplier:'}</strong> {previewInvoice.contactName}
            </div>
            <table className="w-full text-xs border border-gray-700">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  <th className="text-left px-3 py-2">Description</th>
                  <th className="text-right px-3 py-2">Qty</th>
                  <th className="text-right px-3 py-2">Unit Price</th>
                  <th className="text-right px-3 py-2">Tax</th>
                  <th className="text-right px-3 py-2">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700/60">
                {(previewInvoice.linesJson || []).map((l: any, idx: number) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 text-gray-100">{l.description}</td>
                    <td className="px-3 py-2 text-right font-ledger">{l.quantity}</td>
                    <td className="px-3 py-2 text-right font-ledger">{formatMoney(l.unitPriceCents, org.currency)}</td>
                    <td className="px-3 py-2 text-right font-ledger">{formatMoney(l.taxCents, org.currency)}</td>
                    <td className="px-3 py-2 text-right font-ledger font-semibold text-white">{formatMoney(l.lineTotalCents, org.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-between items-center pt-2">
              <div className="flex items-center gap-2 no-print">
                <button
                  type="button"
                  onClick={() => triggerPrint({ modalOnly: true })}
                  className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-600 rounded-lg inline-flex items-center gap-1.5 text-gray-200 hover:bg-gray-800"
                >
                  <Printer className="w-3.5 h-3.5" /> Print / Save PDF
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewInvoice(null)}
                  className="px-3 py-1.5 text-xs bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300 hover:bg-gray-800"
                >
                  Back
                </button>
              </div>
              <div className="text-right font-ledger text-xs space-y-0.5 text-gray-300 ml-auto">
                <div>Subtotal: {formatMoney(previewInvoice.subtotalCents, org.currency)}</div>
                <div>GST: {formatMoney(previewInvoice.taxCents, org.currency)}</div>
                <div className="text-sm font-bold text-white">
                  Total: {formatMoney(previewInvoice.totalCents, org.currency)}
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Email Send Confirmation Modal */}
      <ConfirmActionModal
        isOpen={Boolean(gmailTarget)}
        onClose={() => setGmailTarget(null)}
        onConfirm={handleConfirmSendGmail}
        busy={busy}
        title={`Send ${gmailTarget?.invoiceNumber || ''} by Email`}
        description="Confirm the recipient email address below before MyBUK dispatches this invoice from your authorized email account."
        confirmLabel="Send Email"
        details={
          <div className="space-y-2">
            <div>
              <strong>Invoice:</strong> {gmailTarget?.invoiceNumber} ·{' '}
              {gmailTarget ? formatMoney(gmailTarget.totalCents, org.currency) : ''}
            </div>
            <div>
              <label className="block text-[11px] font-medium text-gray-300 mb-1">Recipient Email *</label>
              <input
                type="email"
                required
                value={gmailToEmail}
                onChange={(e) => setGmailToEmail(e.target.value)}
                placeholder="customer@company.com.pg"
                className="w-full px-2.5 py-1.5 text-xs bg-[#2b2f36] text-gray-100 border border-gray-600 rounded-lg"
              />
            </div>
          </div>
        }
      />
    </div>
  );
}

export function ContactsView({
  org,
  contacts,
  onRefresh,
}: {
  org: Organization;
  contacts: any[];
  onRefresh: () => void;
}) {
  const [filter, setFilter] = useState<'all' | 'customer' | 'supplier'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [contactType, setContactType] = useState<'customer' | 'supplier' | 'both'>('customer');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [tinNumber, setTinNumber] = useState('');
  const [paymentTermsDays, setPaymentTermsDays] = useState(14);
  const [busy, setBusy] = useState(false);

  const visible = contacts.filter((c) =>
    filter === 'all' ? true : c.contactType === filter || c.contactType === 'both'
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await mybukApi.createContact(org.id, {
        name,
        contactType,
        email,
        phone,
        tinNumber,
        paymentTermsDays,
      });
      setShowAdd(false);
      setName('');
      setEmail('');
      setPhone('');
      setTinNumber('');
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Customers & Suppliers</h1>
          <p className="text-sm text-gray-400 mt-0.5">Business counterparties, IRC TIN numbers, and credit terms</p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" /> Add Contact
        </button>
      </div>

      <div className="flex gap-2">
        {(['all', 'customer', 'supplier'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setFilter(t)}
            className={`px-3 py-1.5 text-xs font-semibold rounded-xl border capitalize ${
              filter === t ? 'bg-[#f5a623] text-gray-950 border-[#f5a623]' : 'bg-[#2b2f36] text-gray-300 border-gray-700'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
            <tr>
              <th className="text-left px-4 py-2.5 font-semibold">Name</th>
              <th className="text-left px-4 py-2.5 font-semibold">Type</th>
              <th className="text-left px-4 py-2.5 font-semibold">Email</th>
              <th className="text-left px-4 py-2.5 font-semibold">Phone</th>
              <th className="text-left px-4 py-2.5 font-semibold">TIN</th>
              <th className="text-right px-4 py-2.5 font-semibold">Terms</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-700/60">
            {visible.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                  No contacts added yet.
                </td>
              </tr>
            ) : (
              visible.map((c) => (
                <tr key={c.id} className="hover:bg-[#343942]/50">
                  <td className="px-4 py-2.5 font-medium text-white">{c.name}</td>
                  <td className="px-4 py-2.5 uppercase text-gray-400">{c.contactType}</td>
                  <td className="px-4 py-2.5 text-gray-300">{c.email || '—'}</td>
                  <td className="px-4 py-2.5 text-gray-300">{c.phone || '—'}</td>
                  <td className="px-4 py-2.5 font-ledger text-gray-300">{c.tinNumber || '—'}</td>
                  <td className="px-4 py-2.5 text-right font-ledger">{c.paymentTermsDays} days</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal isOpen={showAdd} onClose={() => setShowAdd(false)} title="Add Customer or Supplier">
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Company / Individual Name *</label>
            <input type="text" required value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Role</label>
              <select value={contactType} onChange={(e) => setContactType(e.target.value as any)} className={`w-full ${darkInput}`}>
                <option value="customer">Customer</option>
                <option value="supplier">Supplier</option>
                <option value="both">Both</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Terms (Days)</label>
              <input type="number" value={paymentTermsDays} onChange={(e) => setPaymentTermsDays(Number(e.target.value))} className={`w-full ${darkInput} font-ledger`} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={`w-full ${darkInput}`} />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Phone</label>
              <input type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className={`w-full ${darkInput}`} />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">IRC TIN Number</label>
            <input type="text" value={tinNumber} onChange={(e) => setTinNumber(e.target.value)} className={`w-full ${darkInput} font-ledger`} />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] rounded-xl">Save Contact</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export function BankingView({
  org,
  accounts,
  bankAccounts,
  transactions,
  onRefresh,
  onOrgUpdated,
}: {
  org: Organization;
  accounts: Account[];
  bankAccounts: any[];
  transactions: any[];
  onRefresh: () => void;
  onOrgUpdated?: (org: Organization) => void;
}) {
  const cashCoa = accounts.filter((a) => a.subType === 'cash_bank');
  const [showAddAcc, setShowAddAcc] = useState(false);
  const [bankName, setBankName] = useState('Bank South Pacific (BSP)');
  const [accountName, setAccountName] = useState('');
  const [accountNumberMasked, setAccountNumberMasked] = useState('');
  const [coaId, setCoaId] = useState<number>(cashCoa[0]?.id || 0);

  const [showImport, setShowImport] = useState(false);
  const [importBankId, setImportBankId] = useState<number>(bankAccounts[0]?.id || 0);
  const [csvText, setCsvText] = useState('2026-03-01,Client Deposit Ref 101,DEP-101,3500.00\n2026-03-02,PNG Power Electricity,PWR-22,-420.50');
  const [offsetSelections, setOffsetSelections] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to add bank account.');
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

      await mybukApi.importBankTransactions(org.id, targetBankId, parsed);
      const statementYear =
        parsed[0]?.txDate?.slice(0, 4) || String(new Date().getUTCFullYear());
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Bank Statements', statementYear],
        onRootSynced: (_, upd) => {
          if (upd && onOrgUpdated) onOrgUpdated(upd);
        },
      });
      setShowImport(false);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to import bank statement.');
    } finally {
      setBusy(false);
    }
  };

  const handleReconcile = async (txId: number) => {
    const offsetAccountId = offsetSelections[txId];
    if (!offsetAccountId) {
      setError('Select a matching Chart of Accounts category before reconciling.');
      return;
    }
    setError('');
    try {
      await mybukApi.reconcileBankTransaction(org.id, txId, offsetAccountId);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to reconcile statement line.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Banking & Reconciliation</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            BSP, Kina Bank, Westpac & ANZ bank feeds · Statement CSV import & GL reconciliation
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setShowAddAcc(true)}
            className="px-3.5 py-2 text-xs font-medium border border-gray-700 bg-[#2b2f36] text-gray-200 rounded-xl hover:bg-[#343942] flex items-center gap-1.5"
          >
            <Building2 className="w-3.5 h-3.5" /> Add Bank Account
          </button>
          <button
            type="button"
            onClick={() => setShowImport(true)}
            className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-xl flex items-center gap-1.5"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Import Statement CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-xl p-3">{error}</div>
      )}

      <div className="grid sm:grid-cols-3 gap-4">
        {bankAccounts.length === 0 ? (
          <div className="sm:col-span-3 bg-[#2b2f36] border border-gray-700 rounded-xl p-6 text-center text-xs text-gray-400">
            No business bank accounts linked yet. Add your BSP, Kina Bank, Westpac, or ANZ account to import statements.
          </div>
        ) : (
          bankAccounts.map((b) => (
            <div key={b.id} className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-1">
              <div className="text-xs text-gray-400">{b.bankName}</div>
              <div className="text-sm font-semibold text-white">{b.accountName}</div>
              <div className="font-ledger text-xs text-gray-400">{b.accountNumberMasked || 'Linked to Cash GL'}</div>
            </div>
          ))
        )}
      </div>

      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-700 font-display text-sm font-semibold text-white">
          Imported Bank Statement Lines
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5">Date</th>
                <th className="text-left px-4 py-2.5">Description</th>
                <th className="text-left px-4 py-2.5">Reference</th>
                <th className="text-right px-4 py-2.5">Amount</th>
                <th className="text-left px-4 py-2.5">Status</th>
                <th className="text-left px-4 py-2.5">GL Offset Account & Reconcile</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/60">
              {transactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-gray-400">
                    No bank statement lines imported yet.
                  </td>
                </tr>
              ) : (
                transactions.map((t) => (
                  <tr key={t.id} className="hover:bg-[#343942]/50">
                    <td className="px-4 py-2.5 font-ledger">{t.txDate}</td>
                    <td className="px-4 py-2.5 text-white font-medium">{t.description}</td>
                    <td className="px-4 py-2.5 font-ledger text-gray-400">{t.reference || '—'}</td>
                    <td
                      className={`px-4 py-2.5 text-right font-ledger font-semibold ${
                        t.amountCents >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatMoney(t.amountCents, org.currency)}
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusTag
                        tone={t.status === 'reconciled' ? 'emerald' : t.status === 'duplicate' ? 'rose' : 'amber'}
                      >
                        {t.status}
                      </StatusTag>
                    </td>
                    <td className="px-4 py-2.5">
                      {t.status === 'reconciled' ? (
                        <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Reconciled to GL
                        </span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <select
                            value={offsetSelections[t.id] || ''}
                            onChange={(e) =>
                              setOffsetSelections({ ...offsetSelections, [t.id]: Number(e.target.value) })
                            }
                            className="px-2 py-1 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg text-xs max-w-[200px]"
                          >
                            <option value="">Select GL account...</option>
                            {accounts.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} · {a.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleReconcile(t.id)}
                            className="px-2.5 py-1 bg-[#f5a623] text-gray-950 font-bold rounded-lg hover:bg-[#e0951f] whitespace-nowrap"
                          >
                            Post & Reconcile
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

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
            <input type="text" required value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="e.g. BSP Operating Cheque Account" className="w-full px-3 py-2 text-sm bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-xl" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Masked Account Number</label>
            <input type="text" value={accountNumberMasked} onChange={(e) => setAccountNumberMasked(e.target.value)} placeholder="e.g. **** 4821" className={`w-full ${darkInput} font-ledger`} />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">Linked General Ledger Account</label>
            <select value={coaId} onChange={(e) => setCoaId(Number(e.target.value))} className={`w-full ${darkInput}`}>
              {cashCoa.map((a) => (
                <option key={a.id} value={a.id}>{a.code} · {a.name}</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAddAcc(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300">Cancel</button>
            <button type="submit" disabled={busy} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] rounded-xl">Save Bank Account</button>
          </div>
        </form>
      </Modal>

      <Modal isOpen={showImport} onClose={() => setShowImport(false)} title="Import Bank Statement Lines (CSV)" size="lg">
        <form onSubmit={handleImportCsv} className="space-y-4">
          {bankAccounts.length === 0 ? (
            <div className="bg-amber-950/50 border border-amber-800/80 text-amber-200 text-xs rounded-xl p-3">
              Please add a business bank account first before importing statement lines.
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-gray-300 mb-1">Target Bank Account</label>
              <select
                value={importBankId || bankAccounts[0]?.id || ''}
                onChange={(e) => setImportBankId(Number(e.target.value))}
                className={`w-full ${darkInput}`}
              >
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>{b.bankName} — {b.accountName}</option>
                ))}
              </select>
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-gray-300 mb-1">
              CSV Rows (YYYY-MM-DD,Description,Reference,SignedAmount)
            </label>
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className={`w-full ${darkInput} font-ledger`}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowImport(false)} className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-xl text-gray-300">Cancel</button>
            <button type="submit" disabled={busy || bankAccounts.length === 0} className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] rounded-xl disabled:opacity-50">Import Lines</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
