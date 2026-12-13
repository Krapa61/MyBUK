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
  Sparkles,
  Trash2,
  Upload,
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
  getWorkspaceDriveLabel,
  getWorkspaceMailLabel,
  getWorkspaceProvider,
  signInWithWorkspaceProvider,
} from '../lib/firebase';
import {
  ensureInteractionFolder,
  sendWorkspaceEmail,
  syncDriveFolderInteraction,
  uploadFileToDrive,
} from '../lib/workspaceClient';
import {
  addDaysToIsoDate,
  calculateInvoiceLines,
  computePurchaseHubSummary,
  getDaysOverdue,
  getEffectiveSalesStatus,
  nextSequenceNumber,
  type TaxMode,
} from '../lib/invoicingPure';
import { Modal } from './Modal';
import { ConfirmActionModal, downloadCsv, fileToBase64, formatMoney, triggerPrint } from './Formatters';

type PurchaseDocKind = 'bill' | 'purchase_order' | 'expense' | 'credit_note';
type PrimaryTab = 'bill' | 'purchase_order' | 'expense' | 'credit_note' | 'all';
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
  invoiced: { label: 'Billed', dotClass: 'bg-[#f5a623]', textClass: 'text-[#f5a623]' },
  void: { label: 'Void', dotClass: 'bg-gray-600', textClass: 'text-gray-500 line-through' },
};

function PurchaseStatusLabel({ doc, todayStr }: { doc: any; todayStr: string }) {
  const eff = getEffectiveSalesStatus(doc, todayStr);
  const label =
    doc.docKind === 'purchase_order' && eff === 'approved'
      ? 'Approved'
      : STATUS_META[eff]?.label || eff.replace(/_/g, ' ');
  const meta = STATUS_META[eff] || STATUS_META.draft;
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textClass}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${meta.dotClass}`} />
      {label}
    </span>
  );
}

export function PurchasesInvoicingView({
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
  const purchaseDocs = useMemo(
    () => invoices.filter((i) => i.direction === 'purchase'),
    [invoices]
  );
  const suppliers = useMemo(
    () => contacts.filter((c) => c.contactType === 'supplier' || c.contactType === 'both'),
    [contacts]
  );
  const expenseAccounts = useMemo(
    () => accounts.filter((a) => ['cogs', 'expense', 'asset'].includes(a.accountType)),
    [accounts]
  );
  const defaultAccountId = expenseAccounts[0]?.id || accounts[0]?.id || 0;
  const bankAccountsCoa = useMemo(
    () => accounts.filter((a) => a.subType === 'cash_bank'),
    [accounts]
  );
  const canApprove = ['owner', 'admin', 'accountant'].includes(org.memberRole);

  // Navigation & filter state
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [primaryTab, setPrimaryTab] = useState<PrimaryTab>('bill');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState<'issue_desc' | 'due_asc' | 'total_desc' | 'supplier_asc'>('issue_desc');
  const [selectedDocId, setSelectedDocId] = useState<number | null>(null);

  // Editor state
  const [editingDocId, setEditingDocId] = useState<number | null>(null);
  const [docKind, setDocKind] = useState<PurchaseDocKind>('bill');
  const [contactId, setContactId] = useState<string>('');
  const [contactName, setContactName] = useState('');
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [reference, setReference] = useState('');
  const [issueDate, setIssueDate] = useState(todayStr);
  const [dueDate, setDueDate] = useState(addDaysToIsoDate(todayStr, 14));
  const [taxMode, setTaxMode] = useState<TaxMode>('exclusive');
  const [paidImmediately, setPaidImmediately] = useState(false);
  const [attachedDocId, setAttachedDocId] = useState<number | null>(null);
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

  // AI Bill/Receipt Scanner state
  const [extractBusy, setExtractBusy] = useState(false);
  const [extractBanner, setExtractBanner] = useState('');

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
    () => computePurchaseHubSummary(purchaseDocs, todayStr),
    [purchaseDocs, todayStr]
  );

  const selectedDoc = useMemo(
    () => purchaseDocs.find((d) => d.id === selectedDocId) || null,
    [purchaseDocs, selectedDocId]
  );

  const editorTotals = useMemo(
    () => calculateInvoiceLines(lines, taxMode),
    [lines, taxMode]
  );

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const rows = purchaseDocs.filter((doc) => {
      const normalizedKind = doc.docKind || 'bill';
      if (primaryTab !== 'all' && normalizedKind !== primaryTab) return false;
      const eff = getEffectiveSalesStatus(doc, todayStr);

      if (statusFilter !== 'all') {
        if (statusFilter === 'awaiting_approval') {
          if (eff !== 'draft') return false;
        } else if (statusFilter === 'awaiting_payment') {
          if (!['approved', 'sent', 'partially_paid', 'overdue'].includes(eff)) return false;
        } else if (statusFilter === 'sent_po') {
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
      if (sortBy === 'supplier_asc') {
        return String(a.contactName).localeCompare(String(b.contactName));
      }
      const cmp = String(b.issueDate).localeCompare(String(a.issueDate));
      return cmp !== 0 ? cmp : Number(b.id) - Number(a.id);
    });
    return rows;
  }, [purchaseDocs, primaryTab, statusFilter, searchTerm, sortBy, todayStr]);

  const computeNextNum = (kind: PurchaseDocKind, dt: string) => {
    const prefix =
      kind === 'purchase_order'
        ? 'PO'
        : kind === 'credit_note'
          ? 'SCN'
          : kind === 'expense'
            ? 'EXP'
            : 'BILL';
    return nextSequenceNumber(
      invoices.map((i) => String(i.invoiceNumber || '')),
      prefix,
      (dt || todayStr).slice(0, 4)
    );
  };

  const openNewEditor = (kind: PurchaseDocKind, templateDoc?: any) => {
    setError('');
    setBanner('');
    setExtractBanner('');
    setEditingDocId(null);
    setDocKind(kind);

    if (templateDoc) {
      const baseIssue = todayStr;
      const matched = suppliers.find(
        (c) => c.id === templateDoc.contactId || c.name === templateDoc.contactName
      );
      const terms = Number(matched?.paymentTermsDays ?? (kind === 'purchase_order' ? 30 : 14));
      setContactId(templateDoc.contactId ? String(templateDoc.contactId) : '');
      setContactName(String(templateDoc.contactName || ''));
      setInvoiceNumber(computeNextNum(kind, baseIssue));
      setReference(templateDoc.reference || '');
      setIssueDate(baseIssue);
      setDueDate(addDaysToIsoDate(baseIssue, terms));
      setTaxMode((templateDoc.taxMode as TaxMode) || 'exclusive');
      setPaidImmediately(kind === 'expense');
      setAttachedDocId(null);
      setNotes(templateDoc.notes || '');
      setLines(
        (templateDoc.linesJson || []).length > 0
          ? templateDoc.linesJson.map((l: any) => ({
              itemCode: String(l.itemCode || ''),
              description: String(l.description || ''),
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
    } else {
      setContactId('');
      setContactName('');
      setInvoiceNumber(computeNextNum(kind, todayStr));
      setReference('');
      setIssueDate(todayStr);
      setDueDate(addDaysToIsoDate(todayStr, kind === 'expense' ? 0 : kind === 'purchase_order' ? 30 : 14));
      setTaxMode('exclusive');
      setPaidImmediately(kind === 'expense');
      setAttachedDocId(null);
      setNotes('');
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
    setExtractBanner('');
    setEditingDocId(doc.id);
    const kind = ((doc.docKind || 'bill') as PurchaseDocKind);
    setDocKind(kind);
    setContactId(doc.contactId ? String(doc.contactId) : '');
    setContactName(String(doc.contactName || ''));
    setInvoiceNumber(String(doc.invoiceNumber || ''));
    setReference(String(doc.reference || ''));
    setIssueDate(String(doc.issueDate || todayStr));
    setDueDate(String(doc.dueDate || todayStr));
    setTaxMode((doc.taxMode as TaxMode) || 'exclusive');
    setPaidImmediately(false);
    setAttachedDocId(doc.documentId ? Number(doc.documentId) : null);
    setNotes(String(doc.notes || ''));
    setLines(
      (doc.linesJson || []).length > 0
        ? doc.linesJson.map((l: any) => ({
            itemCode: String(l.itemCode || ''),
            description: String(l.description || ''),
            accountId: Number(l.accountId) || defaultAccountId,
            quantity: Number(l.quantity) || 1,
            unitPrice: ((Number(l.unitPriceCents) || 0) / 100).toFixed(2),
            discountPct: Number(l.discountPct || 0),
            taxRate: Number(l.taxRate ?? 0),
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

  const handleSelectSupplier = (selectedId: string) => {
    setContactId(selectedId);
    const found = suppliers.find((c) => String(c.id) === selectedId);
    if (found) {
      setContactName(found.name);
      const terms = Number(found.paymentTermsDays ?? 14);
      setDueDate(addDaysToIsoDate(issueDate, terms));
    }
  };

  const handleIssueDateChange = (nextDate: string) => {
    setIssueDate(nextDate);
    const found = suppliers.find((c) => String(c.id) === contactId);
    const terms = Number(found?.paymentTermsDays ?? (docKind === 'purchase_order' ? 30 : 14));
    setDueDate(addDaysToIsoDate(nextDate, terms));
    if (!editingDocId && /^\d{4}-\d{2}-\d{2}$/.test(nextDate)) {
      setInvoiceNumber(computeNextNum(docKind, nextDate));
    }
  };

  const handleExtractFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setExtractBusy(true);
    setError('');
    setExtractBanner('');
    try {
      const wsToken = getWorkspaceAccessToken();
      const targetFolderName = 'Purchase Invoices';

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
        expenseAccounts.find((a) => a.code === ex.suggestedAccountCode) ||
        expenseAccounts[0] ||
        accounts[0];
      if (ex.totalAmount || ex.subtotal) {
        const net = Number(ex.subtotal) || Number(ex.totalAmount) || 0;
        const hasTax = Number(ex.taxAmount) > 0;
        setLines([
          {
            itemCode: '',
            description: ex.description || file.name,
            accountId: matchedAcc?.id || defaultAccountId,
            quantity: 1,
            unitPrice: String(net.toFixed(2)),
            discountPct: 0,
            taxRate: hasTax ? 10 : 0,
          },
        ]);
      }
      setExtractBanner(
        driveFileId
          ? `Uploaded to ${getWorkspaceDriveLabel()} and extracted fields from ${file.name}. Review all amounts before posting.`
          : `Extracted fields from ${file.name} (Drive disconnected — saved metadata to Firestore). Review before posting.`
      );
    } catch (err: any) {
      setError(err?.message || 'Document extraction failed.');
    } finally {
      setExtractBusy(false);
    }
  };

  const handleSaveEditor = async (action: 'draft' | 'approve' | 'send_po') => {
    setError('');
    if (!contactName.trim()) {
      setError('Supplier name is required.');
      return;
    }
    if (lines.every((l) => !l.description.trim() && Number(l.unitPrice || 0) <= 0)) {
      setError('Enter at least one line item with a description or unit price.');
      return;
    }

    setBusy(true);
    try {
      const payload = {
        direction: 'purchase' as const,
        docKind,
        invoiceNumber: invoiceNumber.trim() || undefined,
        reference: reference.trim(),
        taxMode,
        contactId: contactId ? Number(contactId) : null,
        contactName: contactName.trim(),
        issueDate,
        dueDate,
        approveAndPost: action === 'approve',
        initialStatus: action === 'send_po' ? 'sent' : action === 'approve' ? 'approved' : 'draft',
        paidImmediately: action === 'approve' && paidImmediately && docKind !== 'purchase_order' && docKind !== 'credit_note',
        documentId: attachedDocId,
        notes: notes.trim(),
        lines: lines.map((l) => ({
          itemCode: l.itemCode || undefined,
          description: l.description.trim() || 'Item',
          accountId: Number(l.accountId) || defaultAccountId,
          quantity: Number(l.quantity) || 1,
          unitPrice: Number(l.unitPrice) || 0,
          discountPct: Number(l.discountPct) || 0,
          taxRate: taxMode === 'no_tax' ? 0 : Number(l.taxRate) || 0,
        })),
      };

      const res = editingDocId
        ? await mybukApi.updateInvoice(org.id, editingDocId, payload)
        : await mybukApi.createInvoice(org.id, payload);

      const txYear = (issueDate || todayStr).slice(0, 4);
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Purchase Invoices', txYear],
        onRootSynced: (_, upd) => {
          if (upd) onOrgUpdated(upd);
        },
      });

      setSelectedDocId(res.invoice.id);
      setPrimaryTab(docKind);
      setViewMode('detail');
      setBanner(
        action === 'draft'
          ? `Saved ${res.invoice.invoiceNumber} as Draft.`
          : action === 'send_po'
            ? `Saved Purchase Order ${res.invoice.invoiceNumber} as Sent.`
            : `Approved & posted ${res.invoice.invoiceNumber} to General Ledger.`
      );
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to save purchase document.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveDoc = async (doc: any) => {
    setBusy(true);
    setError('');
    try {
      await mybukApi.approveInvoice(org.id, doc.id);
      setBanner(`Approved ${doc.invoiceNumber}.`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to approve document.');
    } finally {
      setBusy(false);
    }
  };

  const handlePoStatus = async (doc: any, nextStatus: 'sent' | 'accepted' | 'declined') => {
    setBusy(true);
    setError('');
    try {
      await mybukApi.updateQuoteStatus(org.id, doc.id, nextStatus);
      setBanner(`Purchase Order ${doc.invoiceNumber} marked as ${nextStatus}.`);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to update purchase order status.');
    } finally {
      setBusy(false);
    }
  };

  const handleConvertPo = async (poDoc: any) => {
    setBusy(true);
    setError('');
    try {
      const res = await mybukApi.convertPurchaseOrderToBill(org.id, poDoc.id, {
        approveAndPost: false,
        issueDate: todayStr,
      });
      void syncDriveFolderInteraction({
        org,
        folderPath: ['Purchase Invoices', todayStr.slice(0, 4)],
        onRootSynced: (_, upd) => {
          if (upd) onOrgUpdated(upd);
        },
      });
      setPrimaryTab('bill');
      setSelectedDocId(res.invoice.id);
      setViewMode('detail');
      setBanner(
        `Converted ${poDoc.invoiceNumber} to draft bill ${res.invoice.invoiceNumber}. Review details and Approve & Post when ready.`
      );
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to convert purchase order.');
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
        bankAccountCoaId: payBankCoaId || bankAccountsCoa[0]?.id || null,
      });
      setBanner(`Recorded payment against ${payTarget.invoiceNumber}.`);
      setPayTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to record supplier payment.');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenEmailModal = (doc: any) => {
    const matched = suppliers.find(
      (c) => c.id === doc.contactId || c.name === doc.contactName
    );
    setEmailTarget(doc);
    setEmailTo(matched?.email || '');
  };

  const handleConfirmSendEmail = async () => {
    if (!emailTarget) return;
    const cleanEmail = emailTo.trim();
    if (!cleanEmail) {
      setError('Recipient email address is required.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      let token = getWorkspaceAccessToken();
      if (!token) {
        await signInWithWorkspaceProvider(getWorkspaceProvider(), true);
        token = getWorkspaceAccessToken();
      }
      if (!token) {
        throw new Error(`Sign in with your ${getWorkspaceMailLabel()} account to send emails.`);
      }

      const kindLabel =
        emailTarget.docKind === 'purchase_order'
          ? 'Purchase Order'
          : emailTarget.docKind === 'credit_note'
            ? 'Credit Note Request'
            : 'Supplier Remittance Advice';
      const linesText = (emailTarget.linesJson || [])
        .map(
          (l: any, idx: number) =>
            `${idx + 1}. ${l.description} (Qty ${l.quantity}) — ${formatMoney(l.lineTotalCents, org.currency)}`
        )
        .join('\n');

      const body = [
        `Dear ${emailTarget.contactName},`,
        '',
        `Please find ${kindLabel} ${emailTarget.invoiceNumber} from ${org.legalName || org.name}.`,
        `Issue Date: ${emailTarget.issueDate}`,
        `Due / Delivery Date: ${emailTarget.dueDate}`,
        emailTarget.reference ? `Reference: ${emailTarget.reference}` : null,
        '',
        'Line Items:',
        linesText,
        '',
        `Subtotal: ${formatMoney(emailTarget.subtotalCents, org.currency)}`,
        `GST: ${formatMoney(emailTarget.taxCents, org.currency)}`,
        `Total Amount: ${formatMoney(emailTarget.totalCents, org.currency)}`,
        emailTarget.notes ? `\nNotes:\n${emailTarget.notes}` : null,
        '',
        `Sent via ${org.name}`,
      ]
        .filter((l): l is string => l !== null)
        .join('\n');

      await sendWorkspaceEmail({
        accessToken: token,
        toEmail: cleanEmail,
        subject: `${kindLabel} ${emailTarget.invoiceNumber} from ${org.name}`,
        bodyText: body,
      });

      await mybukApi.markInvoiceSent(org.id, emailTarget.id, cleanEmail);
      setBanner(`Sent ${emailTarget.invoiceNumber} to ${cleanEmail}.`);
      setEmailTarget(null);
      onRefresh();
    } catch (err: any) {
      setError(err?.message || 'Failed to send email.');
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
      if (selectedDocId === deleteTarget.id) {
        setSelectedDocId(null);
        setViewMode('list');
      }
      setBanner(`Deleted draft ${deleteTarget.invoiceNumber}.`);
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

  const handleExportCsv = () => {
    downloadCsv(
      `MyBUK_Purchases_${primaryTab}_${todayStr}.csv`,
      ['Number', 'Type', 'Reference', 'Supplier', 'Date', 'Due Date', 'Status', 'Subtotal', 'GST', 'Total', 'Paid', 'Balance'],
      filteredDocs.map((d) => [
        d.invoiceNumber,
        d.docKind || 'bill',
        d.reference || '',
        d.contactName,
        d.issueDate,
        d.dueDate,
        getEffectiveSalesStatus(d, todayStr),
        ((Number(d.subtotalCents) || 0) / 100).toFixed(2),
        ((Number(d.taxCents) || 0) / 100).toFixed(2),
        ((Number(d.totalCents) || 0) / 100).toFixed(2),
        ((Number(d.paidCents) || 0) / 100).toFixed(2),
        (Math.max(0, Number(d.totalCents || 0) - Number(d.paidCents || 0)) / 100).toFixed(2),
      ])
    );
  };

  const renderMainContent = () => {
    if (viewMode === 'editor') {
      const docLabel =
        docKind === 'purchase_order'
          ? 'Purchase Order'
          : docKind === 'credit_note'
            ? 'Credit Note'
            : docKind === 'expense'
              ? 'Expense Claim'
              : 'Bill';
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
                  Purchases &amp; Bills / {editingDocId ? `Edit ${docLabel}` : `New ${docLabel}`}
                </div>
                <h1 className="font-display text-xl font-bold text-white">
                  {editingDocId ? `Edit ${docLabel} ${invoiceNumber}` : `New ${docLabel}`}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!editingDocId && (
                <div className="inline-flex bg-[#1c1f24] border border-gray-700 rounded-lg p-0.5 mr-1">
                  {(['bill', 'purchase_order', 'expense', 'credit_note'] as PurchaseDocKind[]).map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setDocKind(k);
                        setInvoiceNumber(computeNextNum(k, issueDate));
                        const found = suppliers.find((c) => String(c.id) === contactId);
                        const days = Number(found?.paymentTermsDays ?? (k === 'expense' ? 0 : k === 'purchase_order' ? 30 : 14));
                        setDueDate(addDaysToIsoDate(issueDate, days));
                        setPaidImmediately(k === 'expense');
                      }}
                      className={`px-2.5 py-1 text-[11px] font-medium rounded-md whitespace-nowrap transition ${
                        docKind === k ? 'bg-[#2b2f36] text-white' : 'text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      {k === 'bill' ? 'Bill' : k === 'purchase_order' ? 'Purchase Order' : k === 'expense' ? 'Expense' : 'Credit Note'}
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
              {docKind === 'purchase_order' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSaveEditor('send_po')}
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

          {/* AI Bill/Receipt Scanner + Drive Auto-Archive */}
          <div className="bg-[#1c1f24] border border-gray-700 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <Sparkles className="w-4 h-4 text-[#f5a623] shrink-0" />
              <div>
                <span className="font-semibold text-white">AI Receipt &amp; Supplier Bill Scanner</span>
                <span className="text-gray-400 ml-2">
                  Attach a PDF or photo to auto-extract supplier, dates &amp; totals and archive to {getWorkspaceDriveLabel()}
                </span>
              </div>
            </div>
            <label className="cursor-pointer px-3 py-1.5 text-xs font-semibold bg-[#2b2f36] border border-gray-600 text-gray-100 hover:border-[#f5a623] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5 text-[#f5a623]" />
              {extractBusy ? 'Extracting & Archiving...' : attachedDocId ? 'Replace Attached File' : 'Upload Bill / Receipt'}
              <input
                type="file"
                accept=".pdf,image/*"
                disabled={extractBusy}
                onChange={handleExtractFile}
                className="hidden"
              />
            </label>
          </div>

          {extractBanner && (
            <div className="bg-emerald-950/50 border border-emerald-800/70 text-emerald-200 text-xs rounded-lg p-3">
              {extractBanner}
            </div>
          )}

          <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-5 space-y-5">
            {/* Header Metadata Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-medium text-gray-400 mb-1">
                  From (Supplier / Vendor) *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    value={contactId}
                    onChange={(e) => handleSelectSupplier(e.target.value)}
                    className={`w-full ${darkInput}`}
                  >
                    <option value="">Select saved supplier...</option>
                    {suppliers.map((c) => (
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
                    placeholder="Supplier name *"
                    className={`w-full ${darkInput}`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-gray-400 mb-1">
                  Date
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
                  {docKind === 'purchase_order' ? 'Delivery Date' : 'Due Date'}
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
                  Supplier Reference / Invoice #
                </label>
                <input
                  type="text"
                  value={reference}
                  onChange={(e) => setReference(e.target.value)}
                  placeholder="e.g. SUP-INV-4092"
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
                    <th className="text-left px-2 py-2 font-medium w-44">Expense / Asset Acc</th>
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
                                  next[idx].unitPrice = ((Number(invItem.unitCostCents) || 0) / 100).toFixed(2);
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
                            placeholder="Goods, utilities, rent, or service description"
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
                            {(expenseAccounts.length > 0 ? expenseAccounts : accounts).map((a) => (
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
                    Notes &amp; Delivery Instructions
                  </label>
                  <textarea
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Optional supplier delivery notes, PO instructions, or payment memo..."
                    className={`w-full ${darkInput}`}
                  />
                </div>

                {(docKind === 'bill' || docKind === 'expense') && canApprove && (
                  <label className="inline-flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paidImmediately}
                      onChange={(e) => setPaidImmediately(e.target.checked)}
                      className="rounded border-gray-600 bg-[#1c1f24] text-[#f5a623]"
                    />
                    Paid immediately from Cash / Bank when approved (skip Accounts Payable)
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
                    GST Input {taxMode === 'inclusive' ? '(Included)' : taxMode === 'no_tax' ? '(Exempt)' : ''}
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
      const isPo = selectedDoc.docKind === 'purchase_order';
      const isCreditNote = selectedDoc.docKind === 'credit_note';
      const isExpense = selectedDoc.docKind === 'expense';
      const effStatus = getEffectiveSalesStatus(selectedDoc, todayStr);
      const totalCents = Number(selectedDoc.totalCents || 0);
      const paidCents = Number(selectedDoc.paidCents || 0);
      const balanceCents = Math.max(0, totalCents - paidCents);
      const matchedSupplier = suppliers.find(
        (c) => c.id === selectedDoc.contactId || c.name === selectedDoc.contactName
      );
      const linkedJournal = selectedDoc.journalId
        ? journals.find((j) => j.id === selectedDoc.journalId)
        : null;
      const sourcePo = selectedDoc.sourceQuoteId
        ? purchaseDocs.find((d) => d.id === selectedDoc.sourceQuoteId)
        : null;
      const convertedBill = selectedDoc.convertedInvoiceId
        ? purchaseDocs.find((d) => d.id === selectedDoc.convertedInvoiceId)
        : null;
      const daysOverdue = effStatus === 'overdue' ? getDaysOverdue(selectedDoc.dueDate, todayStr) : 0;

      return (
        <div className="space-y-5">
          {/* Top Action Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 no-print">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-700 rounded-lg text-gray-200 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" /> Back to {isPo ? 'Purchase Orders' : isExpense ? 'Expenses' : 'Bills'}
              </button>
              <div>
                <div className="flex items-center gap-2.5">
                  <h1 className="font-display text-xl font-bold text-white font-ledger">
                    {selectedDoc.invoiceNumber}
                  </h1>
                  <PurchaseStatusLabel doc={selectedDoc} todayStr={todayStr} />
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
                  {(canApprove || isPo) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleApproveDoc(selectedDoc)}
                      className="px-3.5 py-1.5 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" /> {isPo ? 'Approve PO' : 'Approve & Post'}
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

              {isPo && !['void', 'invoiced'].includes(effStatus) && (
                <>
                  {['draft', 'approved'].includes(selectedDoc.status) && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePoStatus(selectedDoc, 'sent')}
                      className="px-3 py-1.5 text-xs font-medium bg-[#2b2f36] border border-gray-600 rounded-lg text-gray-100 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" /> Mark Sent
                    </button>
                  )}
                  {selectedDoc.status !== 'accepted' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePoStatus(selectedDoc, 'accepted')}
                      className="px-3 py-1.5 text-xs font-medium bg-emerald-950/70 border border-emerald-700/70 rounded-lg text-emerald-200 hover:bg-emerald-900/70 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <Check className="w-3.5 h-3.5" /> Supplier Confirmed
                    </button>
                  )}
                  {selectedDoc.status !== 'declined' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handlePoStatus(selectedDoc, 'declined')}
                      className="px-3 py-1.5 text-xs font-medium bg-[#2b2f36] border border-gray-700 rounded-lg text-gray-300 hover:text-red-300 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Cancel PO
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleConvertPo(selectedDoc)}
                    className="px-3.5 py-1.5 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5" /> Convert to Bill
                  </button>
                </>
              )}

              {!isPo && !isCreditNote && balanceCents > 0 && selectedDoc.status !== 'draft' && selectedDoc.status !== 'void' && canApprove && (
                <button
                  type="button"
                  onClick={() => {
                    setPayTarget(selectedDoc);
                    setPayAmount((balanceCents / 100).toFixed(2));
                  }}
                  className="px-3.5 py-1.5 text-xs font-bold bg-[#f5a623] text-gray-950 rounded-lg hover:bg-[#e0951f] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <DollarSign className="w-3.5 h-3.5" /> Pay Bill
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
                onClick={() => openNewEditor((selectedDoc.docKind || 'bill') as PurchaseDocKind, selectedDoc)}
                className="px-3 py-1.5 text-xs bg-[#2b2f36] border border-gray-700 rounded-lg text-gray-200 hover:bg-[#343942] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>

              {selectedDoc.status !== 'void' && selectedDoc.status !== 'draft' && paidCents === 0 && (canApprove || isPo) && (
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
            {/* Printable Voucher / PO Sheet */}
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
                    {isPo ? 'Purchase Order' : isCreditNote ? 'Supplier Credit Note' : isExpense ? 'Expense Voucher' : 'Supplier Bill'}
                  </div>
                  <div className="font-ledger text-lg font-bold text-slate-900 mt-0.5">
                    {selectedDoc.invoiceNumber}
                  </div>
                  <div className="text-xs text-slate-600 mt-1 space-y-0.5 font-ledger">
                    <div>Date: {selectedDoc.issueDate}</div>
                    <div>
                      {isPo ? 'Delivery Date' : 'Due Date'}: {selectedDoc.dueDate}
                    </div>
                    {selectedDoc.reference && <div>Supplier Ref: {selectedDoc.reference}</div>}
                  </div>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <div className="text-[11px] uppercase font-semibold text-slate-500 mb-1">
                    {isPo ? 'Vendor / Order To' : 'Vendor / From'}
                  </div>
                  <div className="font-semibold text-slate-900 text-sm">{selectedDoc.contactName}</div>
                  {matchedSupplier?.address && (
                    <div className="text-slate-600 whitespace-pre-line mt-0.5">
                      {matchedSupplier.address}
                    </div>
                  )}
                  {matchedSupplier?.email && (
                    <div className="text-slate-600 mt-0.5">{matchedSupplier.email}</div>
                  )}
                  {matchedSupplier?.tinNumber && (
                    <div className="text-slate-600 mt-0.5">TIN: {matchedSupplier.tinNumber}</div>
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
                      <th className="text-right py-2.5 px-2 font-semibold">Unit Cost</th>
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
                      <div className="font-semibold text-slate-800">Notes &amp; Instructions</div>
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
                    <span>GST Input</span>
                    <span>{formatMoney(selectedDoc.taxCents, selectedDoc.currency || org.currency)}</span>
                  </div>
                  <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-300 pt-1.5">
                    <span>Total</span>
                    <span>{formatMoney(totalCents, selectedDoc.currency || org.currency)}</span>
                  </div>
                  {!isPo && !isCreditNote && (
                    <>
                      <div className="flex justify-between text-slate-600">
                        <span>Less Paid</span>
                        <span>-{formatMoney(paidCents, selectedDoc.currency || org.currency)}</span>
                      </div>
                      <div className="flex justify-between text-sm font-bold text-slate-900 border-t border-slate-200 pt-1">
                        <span>Balance Owing</span>
                        <span>{formatMoney(balanceCents, selectedDoc.currency || org.currency)}</span>
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Right Sidebar */}
            <div className="lg:col-span-4 space-y-4 no-print">
              {!isPo && !isCreditNote && (
                <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">Settlement Status</span>
                    <span className="font-ledger text-xs text-gray-400">
                      {totalCents > 0 ? Math.round((paidCents / totalCents) * 100) : 0}% paid
                    </span>
                  </div>
                  <div className="h-1.5 bg-[#1c1f24] rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-400 transition-all"
                      style={{ width: `${totalCents > 0 ? Math.min(100, (paidCents / totalCents) * 100) : 0}%` }}
                    />
                  </div>
                  <div className="flex justify-between text-xs pt-1">
                    <span className="text-gray-400">Balance Owing</span>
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
                      Record Supplier Payment
                    </button>
                  )}
                </div>
              )}

              {(sourcePo || convertedBill) && (
                <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-2">
                  <div className="text-xs font-semibold text-white">Linked Document</div>
                  {sourcePo && (
                    <button
                      type="button"
                      onClick={() => setSelectedDocId(sourcePo.id)}
                      className="w-full text-left px-3 py-2 bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623]/60 text-xs flex items-center justify-between"
                    >
                      <span className="text-gray-300">Source PO</span>
                      <span className="font-ledger font-semibold text-[#f5a623]">
                        {sourcePo.invoiceNumber}
                      </span>
                    </button>
                  )}
                  {convertedBill && (
                    <button
                      type="button"
                      onClick={() => setSelectedDocId(convertedBill.id)}
                      className="w-full text-left px-3 py-2 bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623]/60 text-xs flex items-center justify-between"
                    >
                      <span className="text-gray-300">Converted Bill</span>
                      <span className="font-ledger font-semibold text-[#f5a623]">
                        {convertedBill.invoiceNumber}
                      </span>
                    </button>
                  )}
                </div>
              )}

              <div className="bg-[#2b2f36] border border-gray-700 rounded-xl p-4 space-y-2 text-xs">
                <div className="font-semibold text-white">Accounting &amp; Supplier</div>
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
                  <span>Supplier Terms</span>
                  <span className="font-ledger text-gray-200">
                    {matchedSupplier ? `${matchedSupplier.paymentTermsDays} days` : 'Standard'}
                  </span>
                </div>
                {matchedSupplier?.email && (
                  <div className="flex justify-between text-gray-400 gap-2">
                    <span>Email</span>
                    <span className="text-gray-200 truncate">{matchedSupplier.email}</span>
                  </div>
                )}
                {matchedSupplier?.phone && (
                  <div className="flex justify-between text-gray-400">
                    <span>Phone</span>
                    <span className="font-ledger text-gray-200">{matchedSupplier.phone}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    const statusFiltersForTab =
      primaryTab === 'purchase_order'
        ? [
            { id: 'all', label: 'All' },
            { id: 'draft', label: 'Draft' },
            { id: 'sent_po', label: 'Sent' },
            { id: 'accepted', label: 'Confirmed' },
            { id: 'invoiced', label: 'Billed' },
            { id: 'declined', label: 'Cancelled' },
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
      primaryTab === 'purchase_order'
        ? [
            {
              label: 'Draft Orders',
              filterKey: 'draft',
              count: summary.purchaseOrders.draft.count,
              cents: summary.purchaseOrders.draft.cents,
              tone: 'text-gray-200',
            },
            {
              label: 'Sent Orders',
              filterKey: 'sent_po',
              count: summary.purchaseOrders.sent.count,
              cents: summary.purchaseOrders.sent.cents,
              tone: 'text-sky-300',
            },
            {
              label: 'Confirmed',
              filterKey: 'accepted',
              count: summary.purchaseOrders.accepted.count,
              cents: summary.purchaseOrders.accepted.cents,
              tone: 'text-emerald-300',
            },
            {
              label: 'Converted to Bill',
              filterKey: 'invoiced',
              count: summary.purchaseOrders.billed.count,
              cents: summary.purchaseOrders.billed.cents,
              tone: 'text-[#f5a623]',
            },
          ]
        : [
            {
              label: 'Draft',
              filterKey: 'awaiting_approval',
              count: summary.bills.draft.count,
              cents: summary.bills.draft.cents,
              tone: 'text-gray-200',
            },
            {
              label: 'Awaiting Payment',
              filterKey: 'awaiting_payment',
              count: summary.bills.awaitingPayment.count,
              cents: summary.bills.awaitingPayment.cents,
              tone: 'text-amber-300',
            },
            {
              label: 'Overdue',
              filterKey: 'overdue',
              count: summary.bills.overdue.count,
              cents: summary.bills.overdue.cents,
              tone: summary.bills.overdue.count > 0 ? 'text-red-400' : 'text-gray-300',
            },
            {
              label: 'Paid',
              filterKey: 'paid',
              count: summary.bills.paid.count,
              cents: summary.bills.paid.cents,
              tone: 'text-emerald-300',
            },
          ];

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Bills &amp; Purchasing</h1>
            <p className="text-sm text-gray-400 mt-0.5">
              Supplier bills, purchase orders, expense claims, AI receipt scanning &amp; AP ageing
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openNewEditor('bill')}
              className="px-3.5 py-2 text-xs font-bold text-gray-950 bg-[#f5a623] hover:bg-[#e0951f] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" /> New Bill
            </button>
            <button
              type="button"
              onClick={() => openNewEditor('purchase_order')}
              className="px-3.5 py-2 text-xs font-semibold text-gray-100 bg-[#2b2f36] border border-gray-600 hover:bg-[#343942] rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5 text-[#f5a623]" /> New Purchase Order
            </button>
            <button
              type="button"
              onClick={() => openNewEditor('expense')}
              className="px-3 py-2 text-xs font-medium text-gray-300 bg-[#1c1f24] border border-gray-700 hover:bg-[#2b2f36] rounded-lg whitespace-nowrap shrink-0"
            >
              + Expense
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

        {/* Primary Document Tabs */}
        <div className="flex items-center justify-between border-b border-gray-700 gap-4 overflow-x-auto">
          <div className="flex items-center gap-6">
            {(
              [
                { id: 'bill', label: 'Bills', count: summary.billCount },
                { id: 'purchase_order', label: 'Purchase Orders', count: summary.purchaseOrderCount },
                { id: 'expense', label: 'Expenses', count: summary.expenseCount },
                { id: 'credit_note', label: 'Credit Notes', count: summary.creditNoteCount },
                { id: 'all', label: 'All Purchases', count: purchaseDocs.length },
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
                AP Owing:{' '}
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

        {/* Clickable KPI Summary Strip */}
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
                placeholder="Search #, supplier, ref..."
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
              <option value="supplier_asc">Supplier (A–Z)</option>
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

        {/* High-Density Purchases Table */}
        <div className="bg-[#2b2f36] border border-gray-700 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[#1c1f24] border-b border-gray-700 text-gray-400">
                <tr>
                  <th className="text-left px-4 py-2.5 font-semibold">Number</th>
                  {primaryTab === 'all' && <th className="text-left px-3 py-2.5 font-semibold">Type</th>}
                  <th className="text-left px-3 py-2.5 font-semibold">Ref</th>
                  <th className="text-left px-4 py-2.5 font-semibold">From</th>
                  <th className="text-left px-3 py-2.5 font-semibold">Date</th>
                  <th className="text-left px-3 py-2.5 font-semibold">
                    {primaryTab === 'purchase_order' ? 'Delivery Date' : 'Due Date'}
                  </th>
                  <th className="text-left px-3 py-2.5 font-semibold">Status</th>
                  <th className="text-right px-3 py-2.5 font-semibold">Paid</th>
                  <th className="text-right px-4 py-2.5 font-semibold">
                    {primaryTab === 'purchase_order' ? 'Total' : 'Owing'}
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
                        No {primaryTab === 'purchase_order' ? 'purchase orders' : primaryTab === 'expense' ? 'expenses' : primaryTab === 'credit_note' ? 'credit notes' : 'bills'} match your current filter.
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          openNewEditor(
                            primaryTab === 'all' ? 'bill' : (primaryTab as PurchaseDocKind)
                          )
                        }
                        className="mt-3 px-3 py-1.5 text-xs font-semibold text-[#f5a623] bg-[#1c1f24] border border-gray-700 rounded-lg hover:border-[#f5a623]"
                      >
                        + Create {primaryTab === 'purchase_order' ? 'Purchase Order' : primaryTab === 'expense' ? 'Expense' : primaryTab === 'credit_note' ? 'Credit Note' : 'Bill'}
                      </button>
                    </td>
                  </tr>
                ) : (
                  filteredDocs.map((doc) => {
                    const isPo = doc.docKind === 'purchase_order';
                    const eff = getEffectiveSalesStatus(doc, todayStr);
                    const totalCents = Number(doc.totalCents || 0);
                    const paidCents = Number(doc.paidCents || 0);
                    const balanceCents = Math.max(0, totalCents - paidCents);
                    const daysOverdue = eff === 'overdue' ? getDaysOverdue(doc.dueDate, todayStr) : 0;
                    const canPay =
                      !isPo &&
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
                            {doc.docKind === 'purchase_order' ? 'PO' : doc.docKind === 'expense' ? 'Expense' : doc.docKind === 'credit_note' ? 'Credit' : 'Bill'}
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
                          <PurchaseStatusLabel doc={doc} todayStr={todayStr} />
                        </td>
                        <td className="px-3 py-2.5 text-right font-ledger text-gray-400 whitespace-nowrap">
                          {isPo ? '—' : formatMoney(paidCents, doc.currency || org.currency)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-ledger font-semibold text-white whitespace-nowrap">
                          {formatMoney(isPo ? totalCents : balanceCents, doc.currency || org.currency)}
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
                                {(canApprove || isPo) && (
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
                            {isPo && !['draft', 'void', 'invoiced'].includes(eff) && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleConvertPo(doc)}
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
                                <DollarSign className="w-3 h-3" /> Pay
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
        title={`Record Supplier Payment — ${payTarget?.invoiceNumber || ''}`}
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
                Amount Paid ({org.currency})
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
              Paid From Account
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
              {busy ? 'Posting...' : 'Record Payment'}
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
        title={`Send ${emailTarget?.invoiceNumber || ''} to Supplier`}
        description="Confirm the supplier email address below to send this Purchase Order or Remittance summary from your connected email."
        confirmLabel="Send Email"
        details={
          <div className="space-y-2">
            <div>
              <strong>Document:</strong> {emailTarget?.invoiceNumber} ·{' '}
              {emailTarget ? formatMoney(emailTarget.totalCents, org.currency) : ''}
            </div>
            <div>
              <label className="block text-[11px] font-medium text-gray-300 mb-1">
                Supplier Email *
              </label>
              <input
                type="email"
                required
                value={emailTo}
                onChange={(e) => setEmailTo(e.target.value)}
                placeholder="accounts@supplier.com.pg"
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
            ? 'Voiding this posted document automatically creates a reversing journal entry so your Trial Balance and GST input ledger stay balanced.'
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
                placeholder="e.g. Duplicate supplier bill or cancelled PO"
                className="w-full px-2.5 py-1.5 text-xs bg-[#2b2f36] text-gray-100 border border-gray-600 rounded-lg"
              />
            </div>
          </div>
        }
      />
    </>
  );
}
