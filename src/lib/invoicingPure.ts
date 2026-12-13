export type TaxMode = 'exclusive' | 'inclusive' | 'no_tax';

export type SalesLineInput = {
  itemCode?: string;
  description: string;
  accountId: number;
  quantity: number;
  unitPrice: number | string;
  discountPct?: number;
  taxRate: number;
};

export type CalculatedLineItem = {
  itemCode?: string;
  description: string;
  accountId: number;
  quantity: number;
  unitPriceCents: number;
  discountPct: number;
  discountCents: number;
  netCents: number;
  taxRate: number;
  taxCents: number;
  lineTotalCents: number;
};

export type CalculatedDocumentTotals = {
  lines: CalculatedLineItem[];
  subtotalCents: number;
  discountTotalCents: number;
  taxCents: number;
  totalCents: number;
};

export function toCents(amount: number | string): number {
  const num = typeof amount === 'string' ? Number(amount) : amount;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function calculateInvoiceLines(
  rawLines: SalesLineInput[],
  taxMode: TaxMode = 'exclusive'
): CalculatedDocumentTotals {
  const lines: CalculatedLineItem[] = rawLines.map((l) => {
    const qtyRaw = Number(l.quantity);
    const quantity = Number.isFinite(qtyRaw) && qtyRaw > 0 ? qtyRaw : 1;
    const unitPriceCents = Math.max(0, toCents(l.unitPrice || 0));
    const discRaw = Number(l.discountPct);
    const discountPct = Number.isFinite(discRaw)
      ? Math.min(100, Math.max(0, discRaw))
      : 0;
    const rateRaw = Number(l.taxRate);
    const taxRate = taxMode === 'no_tax'
      ? 0
      : Number.isFinite(rateRaw) && rateRaw > 0
        ? rateRaw
        : 0;

    const grossCents = Math.round(quantity * unitPriceCents);
    const discountCents = Math.round((grossCents * discountPct) / 100);
    const afterDiscountCents = Math.max(0, grossCents - discountCents);

    let netCents = afterDiscountCents;
    let taxCents = 0;
    let lineTotalCents = afterDiscountCents;

    if (taxMode === 'inclusive') {
      if (taxRate > 0) {
        netCents = Math.round(afterDiscountCents / (1 + taxRate / 100));
        taxCents = afterDiscountCents - netCents;
      }
      lineTotalCents = afterDiscountCents;
    } else if (taxMode === 'exclusive') {
      taxCents = Math.round((afterDiscountCents * taxRate) / 100);
      netCents = afterDiscountCents;
      lineTotalCents = netCents + taxCents;
    } else {
      netCents = afterDiscountCents;
      taxCents = 0;
      lineTotalCents = afterDiscountCents;
    }

    const itemCode = l.itemCode ? String(l.itemCode).trim().slice(0, 60) : undefined;
    return {
      ...(itemCode ? { itemCode } : {}),
      description: String(l.description || 'Line item').trim(),
      accountId: Math.trunc(Number(l.accountId) || 0),
      quantity,
      unitPriceCents,
      discountPct,
      discountCents,
      netCents,
      taxRate,
      taxCents,
      lineTotalCents,
    };
  });

  const subtotalCents = lines.reduce((acc, l) => acc + l.netCents, 0);
  const discountTotalCents = lines.reduce((acc, l) => acc + l.discountCents, 0);
  const taxCents = lines.reduce((acc, l) => acc + l.taxCents, 0);
  const totalCents = subtotalCents + taxCents;

  return {
    lines,
    subtotalCents,
    discountTotalCents,
    taxCents,
    totalCents,
  };
}

export function addDaysToIsoDate(dateStr: string, days: number): string {
  const clean = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? dateStr
    : new Date().toISOString().slice(0, 10);
  const safeDays = Number.isFinite(days) ? Math.trunc(days) : 0;
  const dt = new Date(`${clean}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + safeDays);
  return dt.toISOString().slice(0, 10);
}

export function isInvoiceOverdue(
  inv: {
    docKind?: string;
    status?: string;
    dueDate?: string;
    totalCents?: number;
    paidCents?: number;
  },
  todayStr = new Date().toISOString().slice(0, 10)
): boolean {
  if (!inv) return false;
  if (inv.docKind === 'quotation' || inv.docKind === 'purchase_order' || inv.docKind === 'credit_note') {
    return false;
  }
  const st = String(inv.status || '');
  if (!['approved', 'sent', 'partially_paid', 'overdue'].includes(st)) {
    return false;
  }
  const balance = Math.max(0, Number(inv.totalCents || 0) - Number(inv.paidCents || 0));
  if (balance <= 0) return false;
  return Boolean(inv.dueDate && String(inv.dueDate) < todayStr);
}

export function getDaysOverdue(
  dueDate: string | undefined,
  todayStr = new Date().toISOString().slice(0, 10)
): number {
  if (!dueDate || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return 0;
  const dueMs = new Date(`${dueDate}T00:00:00Z`).getTime();
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  return Math.max(0, Math.floor((todayMs - dueMs) / 86400000));
}

export function getEffectiveSalesStatus(
  inv: {
    docKind?: string;
    status?: string;
    dueDate?: string;
    totalCents?: number;
    paidCents?: number;
    convertedInvoiceId?: number | null;
  },
  todayStr = new Date().toISOString().slice(0, 10)
): string {
  if (
    (inv.docKind === 'quotation' || inv.docKind === 'purchase_order') &&
    inv.convertedInvoiceId &&
    inv.status !== 'void'
  ) {
    return 'invoiced';
  }
  if (isInvoiceOverdue(inv, todayStr)) {
    return 'overdue';
  }
  return String(inv.status || 'draft');
}

export function nextSequenceNumber(
  existingNumbers: string[],
  prefix: string,
  year: string
): string {
  const stem = `${prefix}-${year}-`;
  let maxSeq = 0;
  for (const num of existingNumbers) {
    if (typeof num !== 'string' || !num.startsWith(stem)) continue;
    const tail = Number.parseInt(num.slice(stem.length), 10);
    if (Number.isFinite(tail) && tail > maxSeq) {
      maxSeq = tail;
    }
  }
  return `${stem}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function computeSalesHubSummary(
  salesDocs: any[],
  todayStr = new Date().toISOString().slice(0, 10)
) {
  const invoices = salesDocs.filter((d) => d.docKind === 'invoice');
  const quotes = salesDocs.filter((d) => d.docKind === 'quotation');
  const creditNotes = salesDocs.filter((d) => d.docKind === 'credit_note');

  const invBuckets = {
    draft: { count: 0, cents: 0 },
    awaitingPayment: { count: 0, cents: 0 },
    overdue: { count: 0, cents: 0 },
    paid: { count: 0, cents: 0 },
  };

  for (const inv of invoices) {
    const eff = getEffectiveSalesStatus(inv, todayStr);
    const total = Number(inv.totalCents || 0);
    const due = Math.max(0, total - Number(inv.paidCents || 0));
    if (eff === 'draft') {
      invBuckets.draft.count++;
      invBuckets.draft.cents += total;
    } else if (eff === 'paid') {
      invBuckets.paid.count++;
      invBuckets.paid.cents += total;
    } else if (eff === 'overdue') {
      invBuckets.overdue.count++;
      invBuckets.overdue.cents += due;
      invBuckets.awaitingPayment.count++;
      invBuckets.awaitingPayment.cents += due;
    } else if (['approved', 'sent', 'partially_paid'].includes(eff)) {
      invBuckets.awaitingPayment.count++;
      invBuckets.awaitingPayment.cents += due;
    }
  }

  const quoteBuckets = {
    draft: { count: 0, cents: 0 },
    sent: { count: 0, cents: 0 },
    accepted: { count: 0, cents: 0 },
    invoiced: { count: 0, cents: 0 },
    declined: { count: 0, cents: 0 },
  };

  for (const q of quotes) {
    const eff = getEffectiveSalesStatus(q, todayStr);
    const total = Number(q.totalCents || 0);
    if (eff === 'draft') {
      quoteBuckets.draft.count++;
      quoteBuckets.draft.cents += total;
    } else if (eff === 'approved' || eff === 'sent') {
      quoteBuckets.sent.count++;
      quoteBuckets.sent.cents += total;
    } else if (eff === 'accepted') {
      quoteBuckets.accepted.count++;
      quoteBuckets.accepted.cents += total;
    } else if (eff === 'invoiced') {
      quoteBuckets.invoiced.count++;
      quoteBuckets.invoiced.cents += total;
    } else if (eff === 'declined') {
      quoteBuckets.declined.count++;
      quoteBuckets.declined.cents += total;
    }
  }

  return {
    invoiceCount: invoices.length,
    quoteCount: quotes.length,
    creditNoteCount: creditNotes.length,
    invoices: invBuckets,
    quotes: quoteBuckets,
  };
}

export function computePurchaseHubSummary(
  purchaseDocs: any[],
  todayStr = new Date().toISOString().slice(0, 10)
) {
  const bills = purchaseDocs.filter((d) => d.docKind === 'bill' || !d.docKind);
  const purchaseOrders = purchaseDocs.filter((d) => d.docKind === 'purchase_order');
  const expenses = purchaseDocs.filter((d) => d.docKind === 'expense');
  const creditNotes = purchaseDocs.filter((d) => d.docKind === 'credit_note');
  const payables = [...bills, ...expenses];

  const billBuckets = {
    draft: { count: 0, cents: 0 },
    awaitingPayment: { count: 0, cents: 0 },
    overdue: { count: 0, cents: 0 },
    paid: { count: 0, cents: 0 },
  };

  for (const b of payables) {
    const eff = getEffectiveSalesStatus(b, todayStr);
    const total = Number(b.totalCents || 0);
    const due = Math.max(0, total - Number(b.paidCents || 0));
    if (eff === 'draft') {
      billBuckets.draft.count++;
      billBuckets.draft.cents += total;
    } else if (eff === 'paid') {
      billBuckets.paid.count++;
      billBuckets.paid.cents += total;
    } else if (eff === 'overdue') {
      billBuckets.overdue.count++;
      billBuckets.overdue.cents += due;
      billBuckets.awaitingPayment.count++;
      billBuckets.awaitingPayment.cents += due;
    } else if (['approved', 'sent', 'partially_paid'].includes(eff)) {
      billBuckets.awaitingPayment.count++;
      billBuckets.awaitingPayment.cents += due;
    }
  }

  const poBuckets = {
    draft: { count: 0, cents: 0 },
    sent: { count: 0, cents: 0 },
    accepted: { count: 0, cents: 0 },
    billed: { count: 0, cents: 0 },
    declined: { count: 0, cents: 0 },
  };

  for (const po of purchaseOrders) {
    const eff = getEffectiveSalesStatus(po, todayStr);
    const total = Number(po.totalCents || 0);
    if (eff === 'draft') {
      poBuckets.draft.count++;
      poBuckets.draft.cents += total;
    } else if (eff === 'approved' || eff === 'sent') {
      poBuckets.sent.count++;
      poBuckets.sent.cents += total;
    } else if (eff === 'accepted') {
      poBuckets.accepted.count++;
      poBuckets.accepted.cents += total;
    } else if (eff === 'invoiced') {
      poBuckets.billed.count++;
      poBuckets.billed.cents += total;
    } else if (eff === 'declined') {
      poBuckets.declined.count++;
      poBuckets.declined.cents += total;
    }
  }

  return {
    billCount: bills.length,
    purchaseOrderCount: purchaseOrders.length,
    expenseCount: expenses.length,
    creditNoteCount: creditNotes.length,
    bills: billBuckets,
    purchaseOrders: poBuckets,
  };
}

export type BankMatchSuggestion = {
  invoiceId: number;
  invoiceNumber: string;
  contactName: string;
  dueDate: string;
  outstandingCents: number;
  direction: 'sales' | 'purchase';
  docKind: string;
  score: number;
  reason: string;
};

export function suggestBankMatches(
  tx: { amountCents: number; description?: string; reference?: string },
  invoices: any[]
): BankMatchSuggestion[] {
  const absAmount = Math.abs(Math.trunc(Number(tx.amountCents || 0)));
  if (absAmount <= 0) return [];
  const targetDirection: 'sales' | 'purchase' = Number(tx.amountCents) >= 0 ? 'sales' : 'purchase';
  const hay = `${tx.description || ''} ${tx.reference || ''}`.toLowerCase();

  const matches: BankMatchSuggestion[] = [];
  for (const inv of invoices) {
    if (inv.direction !== targetDirection) continue;
    if (['quotation', 'purchase_order', 'credit_note'].includes(String(inv.docKind || ''))) continue;
    if (!['approved', 'sent', 'partially_paid', 'overdue'].includes(String(inv.status || ''))) continue;

    const outstandingCents = Math.max(0, Math.trunc(Number(inv.totalCents || 0) - Number(inv.paidCents || 0)));
    if (outstandingCents <= 0) continue;

    let score = 0;
    const reasons: string[] = [];

    if (outstandingCents === absAmount) {
      score += 55;
      reasons.push('Exact amount');
    } else if (absAmount < outstandingCents && Math.abs(outstandingCents - absAmount) <= Math.round(outstandingCents * 0.05)) {
      score += 20;
      reasons.push('Near balance');
    }

    const invNum = String(inv.invoiceNumber || '').toLowerCase();
    if (invNum && hay.includes(invNum)) {
      score += 45;
      reasons.push('Ref # match');
    }

    const contactTokens = String(inv.contactName || '')
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 3);
    if (contactTokens.some((tok) => hay.includes(tok))) {
      score += 25;
      reasons.push('Name match');
    }

    if (score >= 45) {
      matches.push({
        invoiceId: Number(inv.id),
        invoiceNumber: String(inv.invoiceNumber || ''),
        contactName: String(inv.contactName || ''),
        dueDate: String(inv.dueDate || ''),
        outstandingCents,
        direction: targetDirection,
        docKind: String(inv.docKind || (targetDirection === 'sales' ? 'invoice' : 'bill')),
        score,
        reason: reasons.join(' · '),
      });
    }
  }

  matches.sort((a, b) => b.score - a.score || a.dueDate.localeCompare(b.dueDate));
  return matches.slice(0, 3);
}

