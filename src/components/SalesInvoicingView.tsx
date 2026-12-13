import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRightLeft,
  Check,
  Copy,
  Download,
  DollarSign,
  FilePlus2,
  FileText,
  Mail,
  Pencil,
  Plus,
  Printer,
  Search,
  Send,
  Trash2,
  XCircle,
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
  sendWorkspaceEmail,
  syncDriveFolderInteraction,
} from '../lib/workspaceClient';
import {
  addDaysToIsoDate,
  calculateInvoiceLines,
  computeSalesHubSummary,
  getDaysOverdue,
  getEffectiveSalesStatus,
  nextSequenceNumber,
  type TaxMode,
} from '../lib/invoicingPure';
import { Modal } from './Modal';
import { ConfirmActionModal, downloadCsv, formatMoney, triggerPrint } from './Formatters';

type SalesDocKind = 'invoice' | 'quotation' | 'credit_note';
type PrimaryTab = 'invoice' | 'quotation' | 'credit_note' | 'all';
type ViewMode = 'list' | 'editor' | 'detail';

type LineDraft = {
  itemCode: string;
  description: string;
  accountId: number;
  quantity: number;
  unitPrice: string;
  discountPct: number;
  taxRate: number;
};

const darkInput =
  'px-3 py-2 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg focus:outline-none focus:border-[#f5a623]';

const STATUS_META: Record<string, { label: string; dotClass: string; textClass: string }> = {
  draft: { label: 'Draft', dotClass: 'bg-gray-400', textClass: 'text-gray-300' },
  approved: { label: 'Awaiting Payment', dotClass: 'bg-amber-400', textClass: 'text-amber-300' },
  sent: { label: 'Sent', dotClass: 'bg-sky-400', textClass: 'text-sky-300' },
  partially_paid: { label: 'Part Paid', dotClass: 'bg-amber-400', textClass: 'text-amber-300' },
  paid: { label: 'Paid', dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' },
  overdue: { label: 'Overdue', dotClass: 'bg-red-400', textClass: 'text-red-300' },
  accepted: { label: 'Accepted', dotClass: 'bg-emerald-400', textClass: 'text-emerald-300' },
  declined: { label: 'Declined', dotClass: 'bg-red-400', textClass: 'text-red-300' },
  invoiced: { label: 'Invoiced', dotClass: 'bg-[#f5a623]', textClass: 'text-[#f5a623]' },
  void: { label: 'Void', dotClass: 'bg-gray-600', textClass: 'text-gray-500 line-through' },
};

function SalesStatusLabel({ doc, todayStr }: { doc: any; todayStr: string }) {
  const eff = getEffectiveSalesStatus(doc, todayStr);
  const label =
    doc.docKind === 'quotation' && eff === 'approved'
      ? 'Approved'
      : STATUS_META[eff]?.label || eff.replace('_', ' ');
  const meta = STATUS_META[eff] || STATUS_META.draft;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
      {label}
    </span>
  );
}

export function SalesInvoicingView({
  org,
  accounts,
  contacts,
  invoices,
  inventoryItems = [],
  journals = [],
  ageing,
  onRefresh,
  onOrgUpdated,
}: {
  org: Organization;
  accounts: Account[];
  contacts: any[];
  invoices: any[];
  inventoryItems?: any[];
  journals?: any[];
  ageing: AgeingReport | null;
  onRefresh: () => void;
  onOrgUpdated: (org: Organization) => void;
}) {
  const todayStr = new Date().toISOString().slice(0, 10);
  const salesDocs = useMemo(
    () => invoices.filter((i) => i.direction === 'sales'),
    [invoices]
  );
  const customers = useMemo(
    () => contacts.filter((c) => c.contactType === 'customer' || c.contactType === 'both'),
    [contacts]
  );
  const revenueAccounts = useMemo(
    () => accounts.filter((a) => a.accountType === 'revenue'),
    [accounts]
  );
  const defaultAccountId = revenueAccounts[0]?.id || accounts[0]?.id || 0;
  const bankAccountsCoa = useMemo(
    () => accounts.filter((a) => a.subType === 'cash_bank'),
    [accounts]
  );
  const canApprove = ['owner', 'admin', 'accountant'].includes(org.memberRole);

  // Navigation & filter state
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('invoice');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'issue_desc' | 'due_asc' | 'total_desc' | 'customer_asc'>('issue_desc');
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);

  // Editor state
  const [editingDocId, setEditingDocId] = useState<number | null>(null);
  const [docKind, setDocKind] = useState<SalesDocKind>('invoice');
  const [contactId, setContactId] = useState<string>('');
  const [contactName, setContactName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [reference, setReference] = useState('');
  const [issueDate, setIssueDate] = useState(todayStr);
  const [dueDate, setDueDate] = useState(addDaysToIsoDate(todayStr, 14));
  const [taxMode, setTaxMode] = useState<TaxMode>('exclusive');
  const [paidImmediately, setPaidImmediately] = useState(false);
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    {
      itemCode: '',
      description: '',
      accountId: defaultAccountId,
      quantity: 1,
      unitPrice: '',
      discountPct: 0,
      taxRate: org.gstRegistered ? 10 : 0,
    },
  ]);

  // Modals & async feedback
  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(todayStr);
  const [payBankCoaId, setPayBankCoaId] = useState<number>(bankAccountsCoa[0]?.id || 0);

  const [emailTarget, setEmailTarget] = useState<any | null>(null);
  const [emailTo, setEmailTo] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [voidTarget, setVoidTarget] = useState<any | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [banner, setBanner] = useState('');

  const summary = useMemo(
    () => computeSalesHubSummary(salesDocs, todayStr),
    [salesDocs, todayStr]
  );

  const selectedDoc = useMemo(
    () => salesDocs.find((d) => d.id === selectedDocId) || null,
    [salesDocs, selectedDocId]
  );

  const editorTotals = useMemo(
    () => calculateInvoiceLines(lines, taxMode),
    [lines, taxMode]
  );

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const rows = salesDocs.filter((doc) => {
      if (primaryTab !== 'all' && doc.docKind !== primaryTab) return false;
      const eff = getEffectiveSalesStatus(doc, todayStr);

      if (statusFilter !== 'all') {
        if (statusFilter === 'awaiting_approval') {
          if (eff !== 'draft') return false;
        } else if (statusFilter === 'awaiting_payment') {
          if (!['approved', 'sent', 'partially_paid', 'overdue'].includes(eff)) return false;
        } else if (statusFilter === 'sent_quote') {
          if (eff !== 'sent' && eff !== 'approved') return false;
        } else if (eff !== statusFilter) {
          return false;
        }
      }

      if (q) {
        const hay = `${doc.invoiceNumber} ${doc.contactName} ${doc.reference || ''} ${doc.notes || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    rows.sort((a, b) => {
      if (sortBy === 'due_asc') {
        return String(a.dueDate).localeCompare(String(b.dueDate));
      }
      if (sortBy === 'total_desc') {
        return Number(b.totalCents || 0) - Number(a.totalCents || 0);
      }
      if (sortBy === 'customer_asc') {
        return String(a.contactName).localeCompare(String(b.contactName));
      }
      const cmp = String(b.issueDate).localeCompare(String(a.issueDate));
      return cmp !== 0 ? cmp : Number(b.id) - Number(a.id);
    });
    return rows;
  }, [salesDocs, primaryTab, statusFilter, searchTerm, sortBy, todayStr]);

  const computeNextNum = (kind: SalesDocKind, dt: string) => {
    const prefix = kind === 'quotation' ? 'QUO' : kind === 'credit_note' ? 'CN' : 'INV';
    return nextSequenceNumber(
      invoices.map((i) => String(i.invoiceNumber || '')),
      prefix,
      (dt || todayStr).slice(0, 4)
    );
  };

  const openNewEditor = (kind: SalesDocKind, templateDoc?: any) => {
    setError('');
    setBanner('');
    setEditingDocId(null);
    setDocKind(kind);

    const newIssueDate = todayStr;
    const matchedCustomer = templateDoc?.contactId
      ? customers.find((c) => c.id === templateDoc.contactId)
      : null;
    const termsDays = Number(matchedCustomer?.paymentTermsDays ?? (kind === 'quotation' ? 30 : 14));

    setContactId(templateDoc?.contactId ? String(templateDoc.contactId) : '');
    setContactName(templateDoc?.contactName || '');
    setIssueDate(newIssueDate);
    setDueDate(addDaysToIsoDate(newIssueDate, termsDays));
    setInvoiceNumber(computeNextNum(kind, newIssueDate));
    setReference(templateDoc?.reference || '');
    setTaxMode(
      ['exclusive', 'inclusive', 'no_tax'].includes(templateDoc?.taxMode)
        ? templateDoc.taxMode
        : 'exclusive'
    );
    setPaidImmediately(false);
    setNotes(templateDoc?.notes || '');

    if (templateDoc?.linesJson?.length) {
      setLines(
        templateDoc.linesJson.map((l: any) => ({
          itemCode: l.itemCode || '',
          description: l.description || '',
          accountId: Number(l.accountId) || defaultAccountId,
          quantity: Number(l.quantity) || 1,
          unitPrice: ((Number(l.unitPriceCents) || 0) / 100).toFixed(2),
          discountPct: Number(l.discountPct || 0),
          taxRate: Number(l.taxRate ?? (org.gstRegistered ? 10 : 0)),
        }))
      );
    } else {
      setLines([
        {
          itemCode: '',
          description: '',
          accountId: defaultAccountId,
          quantity: 1,
          unitPrice: '',
          discountPct: 0,
          taxRate: org.gstRegistered ? 10 : 0,
        },
      ]);
    }
    setViewMode('editor');
  };

  const openEditDraft = (doc: any) => {
    setError('');
    setBanner('');
    setEditingDocId(doc.id);
    setDocKind((doc.docKind as SalesDocKind) || 'invoice');
    setContactId(doc.contactId ? String(doc.contactId) : '');
    setContactName(doc.contactName || '');
    setInvoiceNumber(doc.invoiceNumber || '');
    setReference(doc.reference || '');
    setIssueDate(doc.issueDate || todayStr);
    setDueDate(doc.dueDate || doc.issueDate || todayStr);
    setTaxMode(
      ['exclusive', 'inclusive', 'no_tax'].includes(doc.taxMode) ? doc.taxMode : 'exclusive'
    );
    setPaidImmediately(false);
    setNotes(doc.notes || '');
    setLines(
      Array.isArray(doc.linesJson) && doc.linesJson.length > 0
        ? doc.linesJson.map((l: any) => ({
            itemCode: l.itemCode || '',
            description: l.description || '',
            accountId: Number(l.accountId) || defaultAccountId,
            quantity: Number(l.quantity) || 1,
            unitPrice: ((Number(l.unitPriceCents) || 0) / 100).toFixed(2),
            discountPct: Number(l.discountPct || 0),
            taxRate: Number(l.taxRate ?? (org.gstRegistered ? 10 : 0)),
          }))
        : [
            {
              itemCode: '',
              description: '',
              accountId: defaultAccountId,
              quantity: 1,
              unitPrice: '',
              discountPct: 0,
              taxRate: org.gstRegistered ? 10 : 0,
            },
          ]
    );
    setViewMode('editor');
  };

  const handleSelectCustomer = (nextId: string) => {
    setContactId(nextId);
    const found = customers.find((c) => String(c.id) === nextId);
    if (found) {
      setContactName(found.name);
      if (!editingDocId) {
        const days = Number(found.paymentTermsDays ?? (docKind === 'quotation' ? 30 : 14));
        setDueDate(addDaysToIsoDate(issueDate, days));
      }
    }
  };

  const handleIssueDateChange = (nextDate: string) => {
    setIssueDate(nextDate);
    if (!editingDocId) {
      const found = customers.find((c) => String(c.id) === contactId);
      const days = Number(found?.paymentTermsDays ?? (docKind === 'quotation' ? 30 : 14));
      setDueDate(addDaysToIsoDate(nextDate, days));
    }
  };

  const handleSaveEditor = async (action: 'draft' | 'approve' | 'send_quote') => {
    if (!contactName.trim()) {
      setError('Customer name is required.');
      return;
    }
    const cleanLines = lines.map((l) => ({
      itemCode: l.itemCode || undefined,
      description: l.description.trim() || 'Item',
      accountId: Number(l.accountId) || defaultAccountId,
      quantity: Math.max(0.01, Number(l.quantity) || 1),
      unitPrice: Math.max(0, Number(l.unitPrice) || 0),
      discountPct: Math.min(100, Math.max(0, Number(l.discountPct) || 0)),
      taxRate: taxMode === 'no_tax' ? 0 : Math.max(0, Number(l.taxRate) || 0),
    }));
    if (cleanLines.length === 0) {
      setError('Add at least one line item.');
      return;
    }

    setBusy(true);
    setError('');
    try {
      const payload = {
        direction: 'sales',
        docKind,
        invoiceNumber: invoiceNumber.trim() || undefined,
        reference: reference.trim(),
        taxMode,
        contactId: contactId ? Number(contactId) : null,
        contactName: contactName.trim(),
        issueDate,
        dueDate,
        approveAndPost: action === 'approve',
        initialStatus: docKind === 'quotation' && action === 'send_quote' ? 'sent' : undefined,
        paidImmediately: action === 'approve' && docKind === 'invoice' ? paidImmediately : false,
        notes: notes.trim(),
        lines: cleanLines,
      };

      const res = editingDocId
        ? await mybukApi.updateInvoice(org.id, editingDocId, payload)
        : await mybukApi.createInvoice(org.id, payload);

      const saved = res.invoice;
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Sales Invoices', (issueDate || todayStr).slice(0, 4)],
        onRootSynced: (_, upd) => {
          if (upd) onOrgUpdated(upd);
        },
      });
      setBanner(
        action === 'draft'
          ? `Saved ${saved.invoiceNumber} as Draft.`
          : action === 'send_quote'
            ? `Saved Quote ${saved.invoiceNumber} as Sent.`
            : docKind === 'quotation'
              ? `Approved Quote ${saved.invoiceNumber}.`
              : `Approved and posted ${saved.invoiceNumber} to General Ledger.`
      );
      setPrimaryTab(docKind);
      setStatusFilter('all');
      setSelectedDocId(saved.id);
      setViewMode('detail');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to save document.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveDoc = async (doc: any) => {
    setBusy(true);
    setError('');
    try {
      await mybukApi.approveInvoice(org.id, doc.id);
      setBanner(
        doc.docKind === 'quotation'
          ? `Approved Quote ${doc.invoiceNumber}.`
          : `Approved and posted ${doc.invoiceNumber} to General Ledger.`
      );
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Approval failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleQuoteStatus = async (
    doc: any,
    nextStatus: 'approved' | 'sent' | 'accepted' | 'declined'
  ) => {
    setBusy(true);
    setError('');
    try {
      await mybukApi.updateQuoteStatus(org.id, doc.id, nextStatus);
      setBanner(`Quote ${doc.invoiceNumber} marked as ${nextStatus}.`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update quote status.');
    } finally {
      setBusy(false);
    }
  };

  const handleConvertQuote = async (quote: any) => {
    setBusy(true);
    setError('');
    try {
      const res = await mybukApi.convertQuoteToInvoice(org.id, quote.id, {
        approveAndPost: false,
      });
      const created = res.invoice;
      setBanner(`Converted Quote ${quote.invoiceNumber} into Draft Invoice ${created.invoiceNumber}. Review and Approve when ready.`);
      setPrimaryTab('invoice');
      setStatusFilter('all');
      setSelectedDocId(created.id);
      setViewMode('detail');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to convert quote to invoice.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteDraft = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setError('');
    try {
      await mybukApi.deleteDraftInvoice(org.id, deleteTarget.id);
      setBanner(`Deleted draft ${deleteTarget.invoiceNumber}.`);
      if (selectedDocId === deleteTarget.id) {
        setSelectedDocId(null);
        setViewMode('list');
      }
      setDeleteTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to delete draft.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setBusy(true);
    setError('');
    try {
      await mybukApi.voidInvoice(org.id, voidTarget.id, voidReason.trim());
      setBanner(`Voided ${voidTarget.invoiceNumber}.`);
      setVoidTarget(null);
      setVoidReason('');
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to void document.');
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
        folderPath: ['Payment Remittances', (payDate || todayStr).slice(0, 4)],
        onRootSynced: (_, upd) => {
          if (upd) onOrgUpdated(upd);
        },
      });
      setBanner(`Recorded receipt against ${payTarget.invoiceNumber}.`);
      setPayTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Payment posting failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenEmailModal = (doc: any) => {
    const matched = customers.find((c) => c.id === doc.contactId || c.name === doc.contactName);
    setEmailTo(matched?.email || '');
    setEmailTarget(doc);
  };

  const handleConfirmSendEmail = async () => {
    if (!emailTarget || !emailTo.trim()) return;
    setBusy(true);
    setError('');
    const provider = getWorkspaceProvider();
    const providerLabel = provider === 'microsoft' ? 'Outlook' : 'Gmail';
    const isQuote = emailTarget.docKind === 'quotation';
    const docLabel = isQuote ? 'Quote' : emailTarget.docKind === 'credit_note' ? 'Credit Note' : 'Invoice';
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

      const subject = `${docLabel} ${emailTarget.invoiceNumber} from ${org.name}`;
      const bodyText = [
        `Dear ${emailTarget.contactName},`,
        '',
        `Please find your ${docLabel.toLowerCase()} summary from ${org.name}:`,
        `${docLabel} Number: ${emailTarget.invoiceNumber}`,
        emailTarget.reference ? `Reference: ${emailTarget.reference}` : '',
        `Issue Date: ${emailTarget.issueDate}`,
        `${isQuote ? 'Expiry Date' : 'Due Date'}: ${emailTarget.dueDate}`,
        `Total Amount: ${formatMoney(emailTarget.totalCents, org.currency)}`,
        ...(isQuote
          ? []
          : [`Balance Due: ${formatMoney(Math.max(0, Number(emailTarget.totalCents) - Number(emailTarget.paidCents)), org.currency)}`]),
        '',
        emailTarget.notes ? `Notes: ${emailTarget.notes}` : '',
        '',
        'Thank you for your business.',
        org.name,
      ]
        .filter(Boolean)
        .join('\n');

      await sendWorkspaceEmail({
        accessToken: token,
        toEmail: emailTo.trim(),
        subject,
        bodyText,
      });
      await mybukApi.markInvoiceSent(org.id, emailTarget.id, emailTo.trim());
      setBanner(`Sent ${docLabel} ${emailTarget.invoiceNumber} to ${emailTo.trim()}.`);
      setEmailTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || `Failed to send ${docLabel.toLowerCase()} via ${providerLabel}.`);
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `sales-${primaryTab}-${todayStr}.csv`,
      ['Number', 'Type', 'Reference', 'Customer', 'Issue Date', 'Due Date', 'Status', 'Total', 'Paid', 'Balance Due'],
      filteredDocs.map((d) => {
        const bal = Math.max(0, Number(d.totalCents || 0) - Number(d.paidCents || 0));
        return [
          d.invoiceNumber,
          d.docKind,
          d.reference || '',
          d.contactName,
          d.issueDate,
          d.dueDate,
          getEffectiveSalesStatus(d, todayStr),
          ((Number(d.totalCents) || 0) / 100).toFixed(2),
          ((Number(d.paidCents) || 0) / 100).toFixed(2),
          (bal / 100).toFixed(2),
        ];
      })
    );
  };

  const renderMainContent = () => {
    if (viewMode === 'editor') {
      const docLabel =
        docKind === 'quotation' ? 'Quote' : docKind === 'credit_note' ? 'Credit Note' : 'Invoice';
      return (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewMode(selectedDocId && editingDocId ? 'detail' : 'list')}
                className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-700 rounded-lg text-gray-200 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back
              </button>
            <div>
              <div className="text-[11px] text-gray-400">
                Quotes &amp; Invoicing / {editingDocId ? `Edit ${docLabel}` : `New ${docLabel}`}
              </div>
              <h1 className="font-display text-xl font-bold text-white">
                {editingDocId ? `Edit ${docLabel} ${invoiceNumber}` : `New ${docLabel}`}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!editingDocId && (
              <div className="inline-flex bg-[#1c1f24] border border-gray-700 rounded-lg p-0.5 mr-1">
                {(['invoice', 'quotation', 'credit_note'] as SalesDocKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => {
                      setDocKind(k);
                      setInvoiceNumber(computeNextNum(k, issueDate));
                      const found = customers.find((c) => String(c.id) === contactId);
                      const days = Number(found?.paymentTermsDays ?? (k === 'quotation' ? 30 : 14));
                      setDueDate(addDaysToIsoDate(issueDate, days));
                    }}
                    className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition ${
                      docKind === k ? 'bg-[#2b2f36] text-white' : 'text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    {k === 'invoice' ? 'Invoice' : k === 'quotation' ? 'Quote' : 'Credit Note'}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSaveEditor('draft')}
              className="px-3.5 py-2 text-xs font-medium text-gray-200 bg-[#2b2f36] border border-gray-600 rounded-lg hover:bg-[#343942] whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              Save as Draft
            </button>
            {docKind === 'quotation' ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSaveEditor('send_quote')}
                className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> {busy ? 'Saving...' : 'Save & Mark Sent'}
              </button>
            ) : (
              canApprove && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveEditor('approve')}
                  className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Check className="w-3.5 h-3.5" /> {busy ? 'Posting...' : 'Approve & Post'}
                </button>
              )
            )}
          </div>
        </div>

        {error && (
          <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-lg p-3">
            {error}
          </div>
        )}

        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-5">
          {/* Header Metadata Row (Xero 5-field layout) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="lg:col-span-2">
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                To (Customer) *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={contactId}
                  onChange={(e) => handleSelectCustomer(e.target.value)}
                  className={`w-full ${darkInput}`}
                >
                  <option value="">Select saved customer...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  placeholder="Customer name *"
                  className={`w-full ${darkInput}`}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                Issue Date
              </label>
              <input
                type="date"
                value={issueDate}
                onChange={(e) => handleIssueDateChange(e.target.value)}
                className={`w-full ${darkInput} font-ledger`}
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                {docKind === 'quotation' ? 'Expiry Date' : 'Due Date'}
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className={`w-full ${darkInput} font-ledger`}
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                {docLabel} #
              </label>
              <input
                type="text"
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                className={`w-full ${darkInput} font-ledger`}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 pt-1 border-t border-gray-700/70">
            <div className="w-full sm:w-72">
              <label className="block text-[11px] font-medium text-gray-400 mb-1">
                Reference / PO Number
              </label>
              <input
                type="text"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
                placeholder="e.g. PO-8821 or Monthly Service"
                className={`w-full ${darkInput}`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="text-xs text-gray-400">
                Currency: <span className="font-ledger font-semibold text-gray-200">{org.currency}</span>
              </div>
              <div className="flex items-center gap-2">
                <label className="text-xs text-gray-400 whitespace-nowrap">Amounts are</label>
                <select
                  value={taxMode}
                  onChange={(e) => setTaxMode(e.target.value as TaxMode)}
                  className={darkInput}
                >
                  <option value="exclusive">Tax Exclusive</option>
                  <option value="inclusive">Tax Inclusive</option>
                  <option value="no_tax">No Tax</option>
                </select>
              </div>
            </div>
          </div>

          {/* Line Items Spreadsheet */}
          <div className="border border-gray-700 rounded-lg overflow-x-auto">
            <table className="w-full text-xs min-w-[780px]">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  {inventoryItems.length > 0 && (
                    <th className="text-left px-3 py-2 font-medium w-36">Item</th>
                  )}
                  <th className="text-left px-3 py-2 font-medium">Description</th>
                  <th className="text-right px-2 py-2 font-medium w-20">Qty</th>
                  <th className="text-right px-2 py-2 font-medium w-28">Unit Price</th>
                  <th className="text-right px-2 py-2 font-medium w-20">Disc %</th>
                  <th className="text-left px-2 py-2 font-medium w-44">Account</th>
                  <th className="text-right px-2 py-2 font-medium w-28">Tax Rate</th>
                  <th className="text-right px-3 py-2 font-medium w-28">
                    Amount {org.currency}
                  </th>
                  <th className="w-9" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-700/60">
                {lines.map((l, idx) => {
                  const calcLine = editorTotals.lines[idx];
                  const displayLineCents =
                    taxMode === 'inclusive'
                      ? calcLine?.lineTotalCents || 0
                      : calcLine?.netCents || 0;
                  return (
                    <tr key={idx} className="bg-[#242830]/40 hover:bg-[#242830]">
                      {inventoryItems.length > 0 && (
                        <td className="p-1.5">
                          <select
                            value={l.itemCode}
                            onChange={(e) => {
                              const sku = e.target.value;
                              const invItem = inventoryItems.find((it) => it.sku === sku);
                              const next = [...lines];
                              next[idx].itemCode = sku;
                              if (invItem) {
                                next[idx].description = invItem.description || invItem.name;
                                next[idx].unitPrice = ((Number(invItem.unitPriceCents) || 0) / 100).toFixed(2);
                              }
                              setLines(next);
                            }}
                            className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded text-xs"
                          >
                            <option value="">-- Item --</option>
                            {inventoryItems.map((it) => (
                              <option key={it.id} value={it.sku}>
                                {it.sku} · {it.name}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}
                      <td className="p-1.5">
                        <input
                          type="text"
                          value={l.description}
                          onChange={(e) => {
                            const next = [...lines];
                            next[idx].description = e.target.value;
                            setLines(next);
                          }}
                          placeholder="Service or product description"
                          className="w-full px-2.5 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded text-xs focus:outline-none focus:border-[#f5a623]"
                        />
                      </td>
                      <td className="p-1.5">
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
                          className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded text-right font-ledger"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min="0"
                          value={l.unitPrice}
                          onChange={(e) => {
                            const next = [...lines];
                            next[idx].unitPrice = e.target.value;
                            setLines(next);
                          }}
                          placeholder="0.00"
                          className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded text-right font-ledger"
                        />
                      </td>
                      <td className="p-1.5">
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={l.discountPct}
                          onChange={(e) => {
                            const next = [...lines];
                            next[idx].discountPct = Number(e.target.value);
                            setLines(next);
                          }}
                          className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded text-right font-ledger"
                        />
                      </td>
                      <td className="p-1.5">
                        <select
                          value={l.accountId}
                          onChange={(e) => {
                            const next = [...lines];
                            next[idx].accountId = Number(e.target.value);
                            setLines(next);
                          }}
                          className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded text-xs"
                        >
                          {(revenueAccounts.length > 0 ? revenueAccounts : accounts).map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} · {a.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-1.5">
                        <select
                          disabled={taxMode === 'no_tax'}
                          value={taxMode === 'no_tax' ? 0 : l.taxRate}
                          onChange={(e) => {
                            const next = [...lines];
                            next[idx].taxRate = Number(e.target.value);
                            setLines(next);
                          }}
                          className="w-full px-2 py-1.5 bg-[#1c1f24] text-gray-100 border border-gray-700 rounded text-right font-ledger disabled:opacity-50"
                        >
                          <option value={10}>10% GST</option>
                          <option value={0}>0% Exempt</option>
                        </select>
                      </td>
                      <td className="px-3 py-2 text-right font-ledger font-medium text-white whitespace-nowrap">
                        {(displayLineCents / 100).toFixed(2)}
                      </td>
                      <td className="p-1.5 text-center">
                        {lines.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                            aria-label="Remove line"
                            className="p-1 text-gray-500 hover:text-red-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="flex-1 min-w-[260px] space-y-3">
              <button
                type="button"
                onClick={() =>
                  setLines([
                    ...lines,
                    {
                      itemCode: '',
                      description: '',
                      accountId: defaultAccountId,
                      quantity: 1,
                      unitPrice: '',
                      discountPct: 0,
                      taxRate: org.gstRegistered && taxMode !== 'no_tax' ? 10 : 0,
                    },
                  ])
                }
                className="px-3 py-1.5 text-xs font-medium text-[#f5a623] bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623]/60 inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Add a new line
              </button>

              <div>
                <label className="block text-[11px] font-medium text-gray-400 mb-1">
                  Notes &amp; Payment Instructions
                </label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional payment terms, bank details, or quote scope notes..."
                  className={`w-full ${darkInput}`}
                />
              </div>

              {docKind === 'invoice' && canApprove && (
                <label className="inline-flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={paidImmediately}
                    onChange={(e) => setPaidImmediately(e.target.checked)}
                    className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623]"
                  />
                  Mark paid immediately by Cash / Bank when approved
                </label>
              )}
            </div>

            <div className="w-full sm:w-80 bg-[#1c1f24] border border-gray-700 rounded-lg p-4 space-y-2 text-xs">
              <div className="flex justify-between text-gray-400">
                <span>Subtotal</span>
                <span className="font-ledger text-gray-200">
                  {formatMoney(editorTotals.subtotalCents, org.currency)}
                </span>
              </div>
              {editorTotals.discountTotalCents > 0 && (
                <div className="flex justify-between text-gray-400">
                  <span>Discount Applied</span>
                  <span className="font-ledger text-emerald-300">
                    -{formatMoney(editorTotals.discountTotalCents, org.currency)}
                  </span>
                </div>
              )}
              <div className="flex justify-between text-gray-400">
                <span>
                  Total GST {taxMode === 'inclusive' ? '(Included)' : taxMode === 'no_tax' ? '(Exempt)' : ''}
                </span>
                <span className="font-ledger text-gray-200">
                  {formatMoney(editorTotals.taxCents, org.currency)}
                </span>
              </div>
              <div className="border-t border-gray-700 pt-2 flex justify-between items-baseline">
                <span className="font-semibold text-white">TOTAL</span>
                <span className="font-ledger text-base font-bold text-white">
                  {formatMoney(editorTotals.totalCents, org.currency)}
                </span>
              </div>
            </div>
          </div>
        </div>
        </div>
      );
    }

    if (viewMode === 'detail' && selectedDoc) {
    const isQuote = selectedDoc.docKind === 'quotation';
    const isCreditNote = selectedDoc.docKind === 'credit_note';
    const effStatus = getEffectiveSalesStatus(selectedDoc, todayStr);
    const totalCents = Number(selectedDoc.totalCents || 0);
    const paidCents = Number(selectedDoc.paidCents || 0);
    const balanceCents = Math.max(0, totalCents - paidCents);
    const matchedCustomer = customers.find(
      (c) => c.id === selectedDoc.contactId || c.name === selectedDoc.contactName
    );
    const linkedJournal = selectedDoc.journalId
      ? journals.find((j) => j.id === selectedDoc.journalId)
      : null;
    const sourceQuote = selectedDoc.sourceQuoteId
      ? salesDocs.find((d) => d.id === selectedDoc.sourceQuoteId)
      : null;
    const convertedInvoice = selectedDoc.convertedInvoiceId
      ? salesDocs.find((d) => d.id === selectedDoc.convertedInvoiceId)
      : null;
    const daysOverdue = effStatus === 'overdue' ? getDaysOverdue(selectedDoc.dueDate, todayStr) : 0;

    return (
      <div className="space-y-5">
        {/* Top Xero Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-700 rounded-lg text-gray-200 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to {isQuote ? 'Quotes' : 'Invoices'}
            </button>
            <div>
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-xl font-bold text-white font-ledger">
                  {selectedDoc.invoiceNumber}
                </h1>
                <SalesStatusLabel doc={selectedDoc} todayStr={todayStr} />
                {daysOverdue > 0 && (
                  <span className="text-xs text-red-400 font-medium">
                    · {daysOverdue}d overdue
                  </span>
                )}
              </div>
              <p className="text-xs text-gray-400">
                {selectedDoc.contactName}
                {selectedDoc.reference ? ` · Ref: ${selectedDoc.reference}` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedDoc.status === 'draft' && (
              <>
                <button
                  type="button"
                  onClick={() => openEditDraft(selectedDoc)}
                  className="px-3 py-1.5 text-xs font-medium bg-[#2b2f36] border border-gray-600 rounded-lg text-gray-100 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </button>
                {(canApprove || isQuote) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApproveDoc(selectedDoc)}
                    className="px-3.5 py-1.5 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Check className="w-3.5 h-3.5" /> {isQuote ? 'Approve Quote' : 'Approve & Post'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selectedDoc)}
                  className="px-2.5 py-1.5 text-xs bg-[#2b2f36] border border-gray-700 rounded-lg text-red-300 hover:bg-red-950/60 inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </>
            )}

            {isQuote && !['void', 'invoiced'].includes(effStatus) && (
              <>
                {['draft', 'approved'].includes(selectedDoc.status) && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuoteStatus(selectedDoc, 'sent')}
                    className="px-3 py-1.5 text-xs font-medium bg-[#2b2f36] border border-gray-600 rounded-lg text-gray-100 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" /> Mark Sent
                  </button>
                )}
                {selectedDoc.status !== 'accepted' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuoteStatus(selectedDoc, 'accepted')}
                    className="px-3 py-1.5 text-xs font-medium bg-emerald-950/70 border border-emerald-700/70 rounded-lg text-emerald-200 hover:bg-emerald-900/70 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <Check className="w-3.5 h-3.5" /> Accept
                  </button>
                )}
                {selectedDoc.status !== 'declined' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleQuoteStatus(selectedDoc, 'declined')}
                    className="px-3 py-1.5 text-xs font-medium bg-[#2b2f36] border border-gray-700 rounded-lg text-gray-300 hover:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Decline
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleConvertQuote(selectedDoc)}
                  className="px-3.5 py-1.5 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <ArrowRightLeft className="w-3.5 h-3.5" /> Convert to Invoice
                </button>
              </>
            )}

            {!isQuote && !isCreditNote && balanceCents > 0 && selectedDoc.status !== 'draft' && selectedDoc.status !== 'void' && canApprove && (
              <button
                type="button"
                onClick={() => {
                  setPayTarget(selectedDoc);
                  setPayAmount((balanceCents / 100).toFixed(2));
                }}
                className="px-3.5 py-1.5 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <DollarSign className="w-3.5 h-3.5" /> Record Payment
              </button>
            )}

            {selectedDoc.status !== 'draft' && selectedDoc.status !== 'void' && (
              <button
                type="button"
                onClick={() => handleOpenEmailModal(selectedDoc)}
                className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-600 rounded-lg text-gray-100 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Mail className="w-3.5 h-3.5" /> Email
              </button>
            )}

            <button
              type="button"
              onClick={() => triggerPrint({ modalOnly: false })}
              className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-600 rounded-lg text-gray-100 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Printer className="w-3.5 h-3.5" /> Print / PDF
            </button>

            <button
              type="button"
              onClick={() => openNewEditor(isQuote ? 'quotation' : 'invoice', selectedDoc)}
              className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-700 rounded-lg text-gray-200 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Copy className="w-3.5 h-3.5" /> Copy
            </button>

            {selectedDoc.status !== 'void' && selectedDoc.status !== 'draft' && paidCents === 0 && (canApprove || isQuote) && (
              <button
                type="button"
                onClick={() => setVoidTarget(selectedDoc)}
                className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-700 rounded-lg text-red-300 hover:bg-red-950/60 whitespace-nowrap shrink-0"
              >
                Void
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="bg-red-950/60 border border-red-800/80 text-red-200 text-xs rounded-lg p-3 no-print">
            {error}
          </div>
        )}
        {banner && (
          <div className="bg-emerald-950/50 border border-emerald-800/70 text-emerald-200 text-xs rounded-lg p-3 no-print">
            {banner}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Customer Printable Document Sheet */}
          <div className="lg:col-span-8 bg-white text-slate-900 rounded-xl shadow-sm border border-slate-200 p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap justify-between gap-4 border-b border-slate-200 pb-5">
              <div>
                <div className="font-display text-xl font-bold text-slate-900">
                  {org.legalName || org.name}
                </div>
                {org.tinNumber && (
                  <div className="text-xs text-slate-600 mt-0.5">IRC TIN: {org.tinNumber}</div>
                )}
                <div className="text-xs text-slate-500">{org.country}</div>
              </div>
              <div className="text-right">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-700">
                  {isQuote ? 'Quotation' : isCreditNote ? 'Credit Note' : 'Tax Invoice'}
                </div>
                <div className="font-ledger text-lg font-bold text-slate-900 mt-0.5">
                  {selectedDoc.invoiceNumber}
                </div>
                <div className="text-xs text-slate-600 mt-1 space-y-0.5 font-ledger">
                  <div>Issue Date: {selectedDoc.issueDate}</div>
                  <div>
                    {isQuote ? 'Expiry Date' : 'Due Date'}: {selectedDoc.dueDate}
                  </div>
                  {selectedDoc.reference && <div>Reference: {selectedDoc.reference}</div>}
                </div>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <div>
                <div className="text-[11px] uppercase font-semibold text-slate-500 mb-1">
                  {isQuote ? 'Prepared For' : 'Bill To'}
                </div>
                <div className="font-semibold text-slate-900 text-sm">{selectedDoc.contactName}</div>
                {matchedCustomer?.address && (
                  <div className="text-slate-600 whitespace-pre-line mt-0.5">
                    {matchedCustomer.address}
                  </div>
                )}
                {matchedCustomer?.email && (
                  <div className="text-slate-600 mt-0.5">{matchedCustomer.email}</div>
                )}
                {matchedCustomer?.tinNumber && (
                  <div className="text-slate-600 mt-0.5">TIN: {matchedCustomer.tinNumber}</div>
                )}
              </div>
              <div className="sm:text-right text-xs text-slate-600">
                <div>
                  Tax Treatment:{' '}
                  <span className="font-medium text-slate-800">
                    {selectedDoc.taxMode === 'inclusive'
                      ? 'Tax Inclusive'
                      : selectedDoc.taxMode === 'no_tax'
                        ? 'No Tax'
                        : 'Tax Exclusive'}
                  </span>
                </div>
                <div className="mt-0.5">
                  Currency: <span className="font-ledger font-medium text-slate-800">{selectedDoc.currency || org.currency}</span>
                </div>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-y border-slate-300 bg-slate-50 text-slate-600">
                    <th className="text-left py-2.5 px-2 font-semibold">Description</th>
                    <th className="text-right py-2.5 px-2 font-semibold">Qty</th>
                    <th className="text-right py-2.5 px-2 font-semibold">Unit Price</th>
                    <th className="text-right py-2.5 px-2 font-semibold">Disc</th>
                    <th className="text-right py-2.5 px-2 font-semibold">GST</th>
                    <th className="text-right py-2.5 px-2 font-semibold">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(selectedDoc.linesJson || []).map((l: any, idx: number) => (
                    <tr key={idx}>
                      <td className="py-2.5 px-2 text-slate-900">
                        {l.itemCode && (
                          <span className="font-ledger text-[11px] text-slate-500 mr-1.5">
                            [{l.itemCode}]
                          </span>
                        )}
                        {l.description}
                      </td>
                      <td className="py-2.5 px-2 text-right font-ledger text-slate-700">{l.quantity}</td>
                      <td className="py-2.5 px-2 text-right font-ledger text-slate-700">
                        {formatMoney(l.unitPriceCents, selectedDoc.currency || org.currency)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-ledger text-slate-600">
                        {Number(l.discountPct || 0) > 0 ? `${l.discountPct}%` : '—'}
                      </td>
                      <td className="py-2.5 px-2 text-right font-ledger text-slate-600">
                        {formatMoney(l.taxCents, selectedDoc.currency || org.currency)}
                      </td>
                      <td className="py-2.5 px-2 text-right font-ledger font-semibold text-slate-900">
                        {formatMoney(l.lineTotalCents, selectedDoc.currency || org.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-wrap justify-between items-start gap-6 pt-3 border-t border-slate-200">
              <div className="flex-1 min-w-[220px] text-xs text-slate-600 space-y-1">
                {selectedDoc.notes && (
                  <>
                    <div className="font-semibold text-slate-800">Notes &amp; Terms</div>
                    <p className="whitespace-pre-line">{selectedDoc.notes}</p>
                  </>
                )}
              </div>
              <div className="w-64 space-y-1.5 text-xs font-ledger">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span>{formatMoney(selectedDoc.subtotalCents, selectedDoc.currency || org.currency)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>GST</span>
                  <span>{formatMoney(selectedDoc.taxCents, selectedDoc.currency || org.currency)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-300 pt-1.5">
                  <span>Total</span>
                  <span>{formatMoney(totalCents, selectedDoc.currency || org.currency)}</span>
                </div>
                {!isQuote && !isCreditNote && (
                  <>
                    <div className="flex justify-between text-slate-600">
                      <span>Less Paid</span>
                      <span>-{formatMoney(paidCents, selectedDoc.currency || org.currency)}</span>
                    </div>
                    <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-200 pt-1">
                      <span>Balance Due</span>
                      <span>{formatMoney(balanceCents, selectedDoc.currency || org.currency)}</span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Right Accounting & Workflow Sidebar */}
          <div className="lg:col-span-4 space-y-4 no-print">
            {!isQuote && !isCreditNote && (
              <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Payment Status</span>
                  <span className="font-ledger text-xs text-gray-400">
                    {totalCents > 0 ? Math.round((paidCents / totalCents) * 100) : 0}% settled
                  </span>
                </div>
                <div className="h-1.5 bg-[#1c1f24] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-all"
                    style={{ width: `${totalCents > 0 ? Math.min(100, (paidCents / totalCents) * 100) : 0}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs pt-1">
                  <span className="text-gray-400">Balance Due</span>
                  <span className="font-ledger font-bold text-white">
                    {formatMoney(balanceCents, org.currency)}
                  </span>
                </div>
                {balanceCents > 0 && selectedDoc.status !== 'draft' && selectedDoc.status !== 'void' && canApprove && (
                  <button
                    type="button"
                    onClick={() => {
                      setPayTarget(selectedDoc);
                      setPayAmount((balanceCents / 100).toFixed(2));
                    }}
                    className="w-full py-2 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f]"
                  >
                    Record Customer Receipt
                  </button>
                )}
              </div>
            )}

            {(sourceQuote || convertedInvoice) && (
              <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-2">
                <div className="text-xs font-semibold text-white">Linked Document</div>
                {sourceQuote && (
                  <button
                    type="button"
                    onClick={() => setSelectedDocId(sourceQuote.id)}
                    className="w-full text-left px-3 py-2 bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623]/60 text-xs flex items-center justify-between"
                  >
                    <span className="text-gray-300">Source Quote</span>
                    <span className="font-ledger font-semibold text-[#f5a623]">
                      {sourceQuote.invoiceNumber}
                    </span>
                  </button>
                )}
                {convertedInvoice && (
                  <button
                    type="button"
                    onClick={() => setSelectedDocId(convertedInvoice.id)}
                    className="w-full text-left px-3 py-2 bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623]/60 text-xs flex items-center justify-between"
                  >
                    <span className="text-gray-300">Converted Invoice</span>
                    <span className="font-ledger font-semibold text-[#f5a623]">
                      {convertedInvoice.invoiceNumber}
                    </span>
                  </button>
                )}
              </div>
            )}

            <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-2 text-xs">
              <div className="font-semibold text-white">Accounting &amp; Contact</div>
              <div className="flex justify-between text-gray-400">
                <span>General Ledger</span>
                <span className="font-ledger text-gray-200">
                  {linkedJournal
                    ? `${linkedJournal.journalNumber} (${linkedJournal.status})`
                    : selectedDoc.journalId
                      ? `Journal #${selectedDoc.journalId}`
                      : 'Non-posting / Draft'}
                </span>
              </div>
              <div className="flex justify-between text-gray-400">
                <span>Customer Terms</span>
                <span className="font-ledger text-gray-200">
                  {matchedCustomer ? `${matchedCustomer.paymentTermsDays} days` : 'Standard'}
                </span>
              </div>
              {matchedCustomer?.email && (
                <div className="flex justify-between text-gray-400 gap-2">
                  <span>Email</span>
                  <span className="text-gray-200 truncate">{matchedCustomer.email}</span>
                </div>
              )}
              {matchedCustomer?.phone && (
                <div className="flex justify-between text-gray-400">
                  <span>Phone</span>
                  <span className="font-ledger text-gray-200">{matchedCustomer.phone}</span>
                </div>
              )}
            </div>
          </div>
        </div>
        </div>
      );
    }

    const statusFiltersForTab =
    primaryTab === 'quotation'
      ? [
          { id: 'all', label: 'All' },
          { id: 'draft', label: 'Draft' },
          { id: 'sent_quote', label: 'Sent' },
          { id: 'accepted', label: 'Accepted' },
          { id: 'invoiced', label: 'Invoiced' },
          { id: 'declined', label: 'Declined' },
          { id: 'void', label: 'Void' },
        ]
      : [
          { id: 'all', label: 'All' },
          { id: 'awaiting_approval', label: 'Draft' },
          { id: 'awaiting_payment', label: 'Awaiting Payment' },
          { id: 'overdue', label: 'Overdue' },
          { id: 'paid', label: 'Paid' },
          { id: 'void', label: 'Void' },
        ];

  const kpiCards =
    primaryTab === 'quotation'
      ? [
          {
            label: 'Draft Quotes',
            filterKey: 'draft',
            count: summary.quotes.draft.count,
            cents: summary.quotes.draft.cents,
            tone: 'text-gray-200',
          },
          {
            label: 'Sent Quotes',
            filterKey: 'sent_quote',
            count: summary.quotes.sent.count,
            cents: summary.quotes.sent.cents,
            tone: 'text-sky-300',
          },
          {
            label: 'Accepted',
            filterKey: 'accepted',
            count: summary.quotes.accepted.count,
            cents: summary.quotes.accepted.cents,
            tone: 'text-emerald-300',
          },
          {
            label: 'Converted to Invoice',
            filterKey: 'invoiced',
            count: summary.quotes.invoiced.count,
            cents: summary.quotes.invoiced.cents,
            tone: 'text-[#f5a623]',
          },
        ]
      : [
          {
            label: 'Draft',
            filterKey: 'awaiting_approval',
            count: summary.invoices.draft.count,
            cents: summary.invoices.draft.cents,
            tone: 'text-gray-200',
          },
          {
            label: 'Awaiting Payment',
            filterKey: 'awaiting_payment',
            count: summary.invoices.awaitingPayment.count,
            cents: summary.invoices.awaitingPayment.cents,
            tone: 'text-amber-300',
          },
          {
            label: 'Overdue',
            filterKey: 'overdue',
            count: summary.invoices.overdue.count,
            cents: summary.invoices.overdue.cents,
            tone: summary.invoices.overdue.count > 0 ? 'text-red-400' : 'text-gray-300',
          },
          {
            label: 'Paid',
            filterKey: 'paid',
            count: summary.invoices.paid.count,
            cents: summary.invoices.paid.cents,
            tone: 'text-emerald-300',
          },
        ];

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Quotes &amp; Invoicing</h1>
          <p className="text-sm text-gray-400 mt-0.5">
            Sales tax invoices, customer quotes, credit notes, receipts, and AR ageing
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => openNewEditor('invoice')}
            className="px-3.5 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" /> New Invoice
          </button>
          <button
            type="button"
            onClick={() => openNewEditor('quotation')}
            className="px-3.5 py-2 text-xs font-semibold text-gray-100 bg-[#2b2f36] border border-gray-600 hover:bg-[#343942] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-[#f5a623]" /> New Quote
          </button>
          <button
            type="button"
            onClick={() => openNewEditor('credit_note')}
            className="px-3 py-2 text-xs font-medium text-gray-300 bg-[#1c1f24] border border-gray-700 hover:bg-[#2b2f36] rounded-lg whitespace-nowrap shrink-0"
          >
            + Credit Note
          </button>
        </div>
      </div>

      {/* Primary Xero Document Tabs */}
      <div className="flex items-center justify-between border-b border-gray-700 gap-4 overflow-x-auto">
        <div className="flex items-center gap-6">
          {(
            [
              { id: 'invoice', label: 'Invoices', count: summary.invoiceCount },
              { id: 'quotation', label: 'Quotes', count: summary.quoteCount },
              { id: 'credit_note', label: 'Credit Notes', count: summary.creditNoteCount },
              { id: 'all', label: 'All Sales', count: salesDocs.length },
            ] as const
          ).map((t) => {
            const active = primaryTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setPrimaryTab(t.id);
                  setStatusFilter('all');
                }}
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

        {ageing && (
          <div className="hidden md:flex items-center gap-4 pb-2 text-[11px] text-gray-400 whitespace-nowrap">
            <span>
              AR Outstanding:{' '}
              <strong className="font-ledger text-white">
                {formatMoney(ageing.buckets.totalOutstandingCents, org.currency)}
              </strong>
            </span>
            <span>
              60+ Days:{' '}
              <strong className="font-ledger text-gray-200">
                {formatMoney(
                  ageing.buckets.days61to90Cents + ageing.buckets.days90PlusCents,
                  org.currency
                )}
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* Clickable Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpiCards.map((card) => {
          const active = statusFilter === card.filterKey;
          return (
            <button
              key={card.label}
              type="button"
              onClick={() => setStatusFilter(active ? 'all' : card.filterKey)}
              className={`text-left bg-[#2b2f36] border rounded-xl p-3.5 transition ${
                active ? 'border-[#f5a623]' : 'border-gray-700 hover:border-gray-600'
              }`}
            >
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span>{card.label}</span>
                <span className="font-ledger">{card.count}</span>
              </div>
              <div className={`font-ledger text-base font-bold mt-1 ${card.tone}`}>
                {formatMoney(card.cents, org.currency)}
              </div>
            </button>
          );
        })}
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

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
          {statusFiltersForTab.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setStatusFilter(f.id)}
              className={`px-2.5 py-1.5 text-xs rounded-lg whitespace-nowrap shrink-0 transition ${
                statusFilter === f.id
                  ? 'bg-[#f5a623]/15 text-[#f5a623] font-semibold'
                  : 'text-gray-400 hover:text-gray-200 hover:bg-[#2b2f36]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-56">
            <Search className="w-3.5 h-3.5 text-gray-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search #, customer, ref..."
              className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#1c1f24] text-gray-100 border border-gray-700 rounded-lg focus:outline-none focus:border-[#f5a623]"
            />
          </div>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
            className="px-2.5 py-1.5 text-xs bg-[#1c1f24] text-gray-200 border border-gray-700 rounded-lg focus:outline-none focus:border-[#f5a623]"
          >
            <option value="issue_desc">Newest First</option>
            <option value="due_asc">Due Date (Soonest)</option>
            <option value="total_desc">Highest Amount</option>
            <option value="customer_asc">Customer (A–Z)</option>
          </select>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-2.5 py-1.5 text-xs bg-[#1c1f24] text-gray-300 border border-gray-700 rounded-lg hover:bg-[#2b2f36] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" /> CSV
          </button>
        </div>
      </div>

      {/* Main High-Density Sales Table */}
      <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
              <tr>
                <th className="text-left px-4 py-2.5 font-semibold">Number</th>
                {primaryTab === 'all' && <th className="text-left px-3 py-2.5 font-semibold">Type</th>}
                <th className="text-left px-3 py-2.5 font-semibold">Ref</th>
                <th className="text-left px-4 py-2.5 font-semibold">To</th>
                <th className="text-left px-3 py-2.5 font-semibold">Date</th>
                <th className="text-left px-3 py-2.5 font-semibold">
                  {primaryTab === 'quotation' ? 'Expiry Date' : 'Due Date'}
                </th>
                <th className="text-left px-3 py-2.5 font-semibold">Status</th>
                <th className="text-right px-3 py-2.5 font-semibold">Paid</th>
                <th className="text-right px-4 py-2.5 font-semibold">
                  {primaryTab === 'quotation' ? 'Total' : 'Due'}
                </th>
                <th className="text-right px-4 py-2.5 font-semibold">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700/60">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={primaryTab === 'all' ? 10 : 9} className="px-4 py-10 text-center text-gray-400">
                    <FileText className="w-6 h-6 mx-auto mb-2 text-gray-600" />
                    <div>
                      No {primaryTab === 'quotation' ? 'quotes' : primaryTab === 'credit_note' ? 'credit notes' : 'invoices'} match your current filter.
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        openNewEditor(
                          primaryTab === 'quotation'
                            ? 'quotation'
                            : primaryTab === 'credit_note'
                              ? 'credit_note'
                              : 'invoice'
                        )
                      }
                      className="mt-3 px-3 py-1.5 text-xs font-semibold text-[#f5a623] bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623]"
                    >
                      + Create {primaryTab === 'quotation' ? 'Quote' : primaryTab === 'credit_note' ? 'Credit Note' : 'Invoice'}
                    </button>
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc) => {
                  const isQuote = doc.docKind === 'quotation';
                  const eff = getEffectiveSalesStatus(doc, todayStr);
                  const totalCents = Number(doc.totalCents || 0);
                  const paidCents = Number(doc.paidCents || 0);
                  const balanceCents = Math.max(0, totalCents - paidCents);
                  const daysOverdue = eff === 'overdue' ? getDaysOverdue(doc.dueDate, todayStr) : 0;
                  const canPay =
                    !isQuote &&
                    doc.docKind !== 'credit_note' &&
                    balanceCents > 0 &&
                    doc.status !== 'draft' &&
                    doc.status !== 'void';

                  return (
                    <tr key={doc.id} className="hover:bg-[#343942]/45 transition-colors">
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDocId(doc.id);
                            setViewMode('detail');
                          }}
                          className="font-ledger font-semibold text-[#f5a623] hover:underline text-left"
                        >
                          {doc.invoiceNumber}
                        </button>
                      </td>
                      {primaryTab === 'all' && (
                        <td className="px-3 py-2.5 text-gray-400 uppercase text-[11px] whitespace-nowrap">
                          {doc.docKind === 'quotation' ? 'Quote' : doc.docKind === 'credit_note' ? 'Credit' : 'Invoice'}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-gray-400 max-w-[140px] truncate">
                        {doc.reference || '—'}
                      </td>
                      <td className="px-4 py-2.5 text-gray-100 font-medium">{doc.contactName}</td>
                      <td className="px-3 py-2.5 font-ledger text-gray-300 whitespace-nowrap">
                        {doc.issueDate}
                      </td>
                      <td className="px-3 py-2.5 font-ledger whitespace-nowrap">
                        <span className={daysOverdue > 0 ? 'text-red-400 font-medium' : 'text-gray-300'}>
                          {doc.dueDate}
                        </span>
                        {daysOverdue > 0 && (
                          <span className="ml-1.5 text-[11px] text-red-400">({daysOverdue}d)</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <SalesStatusLabel doc={doc} todayStr={todayStr} />
                      </td>
                      <td className="px-3 py-2.5 text-right font-ledger text-gray-400 whitespace-nowrap">
                        {isQuote ? '—' : formatMoney(paidCents, doc.currency || org.currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white whitespace-nowrap">
                        {formatMoney(isQuote ? totalCents : balanceCents, doc.currency || org.currency)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {doc.status === 'draft' && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditDraft(doc)}
                                className="px-2 py-1 text-[11px] bg-[#1c1f24] border border-gray-600 rounded hover:bg-gray-800 text-gray-200"
                              >
                                Edit
                              </button>
                              {(canApprove || isQuote) && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleApproveDoc(doc)}
                                  className="px-2 py-1 text-[11px] font-semibold bg-emerald-950/70 border border-emerald-700/70 text-emerald-200 rounded hover:bg-emerald-900/80 disabled:opacity-40"
                                >
                                  Approve
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(doc)}
                                aria-label="Delete draft"
                                className="p-1 text-gray-500 hover:text-red-400"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          {isQuote && !['draft', 'void', 'invoiced'].includes(eff) && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleConvertQuote(doc)}
                              className="px-2 py-1 text-[11px] font-semibold bg-[#f5a623]/15 border border-[#f5a623]/40 text-[#f5a623] rounded hover:bg-[#f5a623]/25 inline-flex items-center gap-1"
                            >
                              <ArrowRightLeft className="w-3 h-3" /> Convert
                            </button>
                          )}
                          {canPay && canApprove && (
                            <button
                              type="button"
                              onClick={() => {
                                setPayTarget(doc);
                                setPayAmount((balanceCents / 100).toFixed(2));
                              }}
                              className="px-2 py-1 text-[11px] font-bold bg-[#f5a623] text-gray-950 rounded hover:bg-[#e0951f] inline-flex items-center gap-1"
                            >
                              <DollarSign className="w-3 h-3" /> Receipt
                            </button>
                          )}
                          {doc.status !== 'draft' && doc.status !== 'void' && (
                            <button
                              type="button"
                              onClick={() => handleOpenEmailModal(doc)}
                              aria-label="Send email"
                              className="p-1 text-gray-400 hover:text-white"
                            >
                              <Mail className="w-3.5 h-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedDocId(doc.id);
                              setViewMode('detail');
                            }}
                            className="px-2 py-1 text-[11px] bg-[#1c1f24] border border-gray-700 rounded hover:bg-gray-800 text-gray-300"
                          >
                            View
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
    );
  };

  return (
    <>
      {renderMainContent()}

      {/* Payment Modal */}
      <Modal
        isOpen={Boolean(payTarget)}
        onClose={() => setPayTarget(null)}
        title={`Record Customer Receipt — ${payTarget?.invoiceNumber || ''}`}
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
              <label className="block text-xs font-medium text-gray-300 mb-1">
                Amount Received ({org.currency})
              </label>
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
            <label className="block text-xs font-medium text-gray-300 mb-1">
              Deposit Into Account
            </label>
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
            <button
              type="button"
              onClick={() => setPayTarget(null)}
              className="px-3.5 py-2 text-xs bg-[#1c1f24] border border-gray-700 rounded-lg text-gray-300"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] rounded-lg"
            >
              {busy ? 'Posting...' : 'Add Payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Email Modal */}
      <ConfirmActionModal
        isOpen={Boolean(emailTarget)}
        onClose={() => setEmailTarget(null)}
        onConfirm={handleConfirmSendEmail}
        busy={busy}
        title={`Send ${emailTarget?.invoiceNumber || ''} by Email`}
        description="Confirm the recipient email address below to send this document summary from your connected email account."
        confirmLabel="Send Email"
        details={
          <div className="space-y-2">
            <div>
              <strong>Document:</strong> {emailTarget?.invoiceNumber} ·{' '}
              {emailTarget ? formatMoney(emailTarget.totalCents, org.currency) : ''}
            </div>
            <div>
              <label className="block text-[11px] font-medium text-gray-300 mb-1">
                Recipient Email *
              </label>
              <input
                type="email"
                required
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder="customer@company.com.pg"
                className="w-full px-2.5 py-1.5 text-xs bg-[#2b2f36] text-gray-100 border border-gray-600 rounded-lg"
              />
            </div>
          </div>
        }
      />

      {/* Delete Draft Confirmation */}
      <ConfirmActionModal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDeleteDraft}
        busy={busy}
        danger
        title={`Delete Draft ${deleteTarget?.invoiceNumber || ''}`}
        description="This unposted draft will be permanently removed. No General Ledger entries exist for this draft."
        confirmLabel="Delete Draft"
        details={
          deleteTarget ? (
            <div>
              <strong>{deleteTarget.invoiceNumber}</strong> · {deleteTarget.contactName} ·{' '}
              {formatMoney(deleteTarget.totalCents, org.currency)}
            </div>
          ) : null
        }
      />

      {/* Void Confirmation */}
      <ConfirmActionModal
        isOpen={Boolean(voidTarget)}
        onClose={() => {
          setVoidTarget(null);
          setVoidReason('');
        }}
        onConfirm={handleConfirmVoid}
        busy={busy}
        danger
        title={`Void ${voidTarget?.invoiceNumber || ''}`}
        description={
          voidTarget?.journalId
            ? 'Voiding this posted document automatically creates a reversing journal entry so your Trial Balance and GST ledger stay balanced.'
            : 'This document will be marked as Void and excluded from active workflows.'
        }
        confirmLabel="Void Document"
        details={
          <div className="space-y-2">
            <div>
              <strong>{voidTarget?.invoiceNumber}</strong> · {voidTarget?.contactName} ·{' '}
              {voidTarget ? formatMoney(voidTarget.totalCents, org.currency) : ''}
            </div>
            <div>
              <label className="block text-[11px] font-medium text-gray-300 mb-1">
                Reason (optional)
              </label>
              <input
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                placeholder="e.g. Cancelled order or issued in error"
                className="w-full px-2.5 py-1.5 text-xs bg-[#2b2f36] text-gray-100 border border-gray-600 rounded-lg"
              />
            </div>
          </div>
        }
      />
    </>
  );
}
