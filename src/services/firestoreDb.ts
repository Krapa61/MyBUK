import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  getCurrentIdToken,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  amountToCents,
  buildDefaultPeriods,
  buildDefaultTaxConfigs,
  buildForecastFromStatements,
  buildLoanSchedule,
  calculateAnnualDepreciationCents,
  calculatePngPayeForPeriodCents,
  computeAgeingReportFromInvoices,
  computeFinancialStatementsFromTb,
  computeTrialBalanceFromRecords,
  DEFAULT_COA_TEMPLATE,
  validateJournalLines,
  type JournalLineInput,
} from '../lib/accountingPure';
import {
  buildIndustryPreparationBundle,
  formatIndustrySummary,
} from '../lib/industryTemplates';
import type { DriveAiFolderReadResult } from '../lib/workspaceClient';
import type {
  Account,
  AgeingReport,
  FinancialStatementsReport,
  MyBukUser,
  Organization,
  OrgRole,
  SubscriptionPlan,
  TrialBalanceReport,
} from './mybukApi';

const WRITE_ROLES: OrgRole[] = ['owner', 'admin', 'accountant', 'bookkeeper', 'finance_officer'];
const APPROVE_ROLES: OrgRole[] = ['owner', 'admin', 'accountant'];
const ADMIN_ROLES: OrgRole[] = ['owner', 'admin'];

const SUBSCRIPTION_PLANS: Record<string, SubscriptionPlan> = {
  starter: { label: 'Starter', maxBusinesses: 1, maxUsers: 2, pricePgkMonthly: 0, aiMonthlyQuota: 50 },
  business: { label: 'Business', maxBusinesses: 3, maxUsers: 5, pricePgkMonthly: 149, aiMonthlyQuota: 300 },
  professional: { label: 'Professional', maxBusinesses: 10, maxUsers: 15, pricePgkMonthly: 349, aiMonthlyQuota: 1500 },
  accountant: { label: 'Accountant', maxBusinesses: 50, maxUsers: 40, pricePgkMonthly: 699, aiMonthlyQuota: 5000 },
  enterprise: { label: 'Enterprise', maxBusinesses: 999, maxUsers: 999, pricePgkMonthly: 1499, aiMonthlyQuota: 99999 },
};

let lastGeneratedId = 0;
function nextNumericId(): number {
  const candidate = Date.now() * 100;
  lastGeneratedId = candidate > lastGeneratedId ? candidate : lastGeneratedId + 1;
  return Math.trunc(lastGeneratedId);
}

function normalizeDateStr(val?: string | null): string {
  const raw = String(val || '').trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
  return new Date().toISOString().slice(0, 10);
}

function serializeValue(v: any): any {
  if (v === null || v === undefined) return v;
  if (typeof v === 'object' && typeof v.toDate === 'function') {
    return v.toDate().toISOString();
  }
  if (Array.isArray(v)) {
    return v.map(serializeValue);
  }
  if (typeof v === 'object') {
    const out: Record<string, any> = {};
    for (const [k, val] of Object.entries(v)) {
      out[k] = serializeValue(val);
    }
    return out;
  }
  return v;
}

function serializeSnap<T = any>(snap: { id: string; data: () => any }): T {
  return serializeValue(snap.data()) as T;
}

async function wrapFs<T>(op: OperationType, path: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (error) {
    handleFirestoreError(error, op, path);
  }
}

function requireSignedInAuthUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Unauthorized: Please sign in with Google first.');
  }
  return user;
}

async function callServerAi<T>(path: string, body: unknown): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    const token = await getCurrentIdToken(forceRefresh);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return fetch(`/api${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
  };

  let res = await execute(false);
  if (res.status === 401) {
    const refreshed = await getCurrentIdToken(true);
    if (refreshed) {
      res = await execute(true);
    }
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    let rawErr = typeof json?.error === 'string' ? json.error : json?.error?.message;
    if (typeof rawErr === 'string' && rawErr.trim().startsWith('{')) {
      try {
        const inner = JSON.parse(rawErr);
        rawErr = inner?.error?.message || inner?.message || rawErr;
      } catch {
        // Keep rawErr
      }
    }
    throw new Error(rawErr || `AI request failed (${res.status})`);
  }
  return json as T;
}

async function ensureSyncedUser(): Promise<{
  uid: string;
  dbUser: MyBukUser;
}> {
  const fbUser = requireSignedInAuthUser();
  const userPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);

  const existingSnap = await wrapFs(OperationType.GET, userPath, () => getDoc(userRef));
  const email = (fbUser.email || '').trim().toLowerCase();
  const displayName = (fbUser.displayName || email.split('@')[0] || 'MyBUK User').trim();
  const photoUrl = fbUser.photoURL || '';
  const emailVerified = Boolean(fbUser.emailVerified);

  if (!existingSnap.exists()) {
    const numericId = nextNumericId();
    await wrapFs(OperationType.CREATE, userPath, () =>
      setDoc(userRef, {
        id: numericId,
        uid: fbUser.uid,
        email,
        displayName,
        photoUrl,
        emailVerified,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
    return {
      uid: fbUser.uid,
      dbUser: {
        id: numericId,
        uid: fbUser.uid,
        email,
        displayName,
        photoUrl,
      },
    };
  }

  const existing = serializeSnap<any>(existingSnap);
  if (
    existing.email !== email ||
    existing.displayName !== displayName ||
    existing.photoUrl !== photoUrl ||
    existing.emailVerified !== emailVerified
  ) {
    await wrapFs(OperationType.UPDATE, userPath, () =>
      updateDoc(userRef, {
        email,
        displayName,
        photoUrl,
        emailVerified,
        updatedAt: serverTimestamp(),
      })
    );
  }

  return {
    uid: fbUser.uid,
    dbUser: {
      id: Number(existing.id),
      uid: fbUser.uid,
      email: email || existing.email || '',
      displayName: displayName || existing.displayName || '',
      photoUrl: photoUrl || existing.photoUrl || '',
    },
  };
}

async function claimPendingInvites(uid: string, dbUser: MyBukUser): Promise<void> {
  if (!dbUser.email) return;
  const invitesPath = 'pendingInvites';
  const q = query(collection(db, 'pendingInvites'), where('email', '==', dbUser.email.toLowerCase()));
  let inviteSnaps;
  try {
    inviteSnaps = await getDocs(q);
  } catch {
    return;
  }
  if (inviteSnaps.empty) return;

  for (const invDoc of inviteSnaps.docs) {
    const inv = invDoc.data();
    const orgDocId = String(inv.orgDocId);
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgDocId, 'members', uid), {
      id: nextNumericId(),
      organizationId: Math.trunc(Number(inv.organizationId)),
      userId: Math.trunc(dbUser.id),
      uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      role: inv.role,
      status: 'active',
      inviteId: invDoc.id,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'userMemberships', uid, 'orgs', orgDocId), {
      userId: uid,
      organizationId: Math.trunc(Number(inv.organizationId)),
      orgDocId,
      role: inv.role,
      status: 'active',
      inviteId: invDoc.id,
      createdAt: serverTimestamp(),
    });
    if (inv.memberDocId && inv.memberDocId !== uid) {
      batch.delete(doc(db, 'organizations', orgDocId, 'members', String(inv.memberDocId)));
    }
    batch.delete(doc(db, 'pendingInvites', invDoc.id));
    try {
      await batch.commit();
    } catch (err) {
      console.warn('Could not claim pending invite:', err);
    }
  }
}

async function getOrgAccess(
  orgId: number,
  allowedRoles?: OrgRole[]
): Promise<{
  uid: string;
  dbUser: MyBukUser;
  orgDocId: string;
  org: Organization;
  role: OrgRole;
}> {
  const { uid, dbUser } = await ensureSyncedUser();
  const orgDocId = String(Math.trunc(orgId));
  const memberPath = `organizations/${orgDocId}/members/${uid}`;
  const memberSnap = await wrapFs(OperationType.GET, memberPath, () =>
    getDoc(doc(db, 'organizations', orgDocId, 'members', uid))
  );

  if (!memberSnap.exists()) {
    throw new Error('Forbidden: You do not have access to this organization.');
  }
  const member = memberSnap.data();
  if (member.status !== 'active') {
    throw new Error('Forbidden: Your organization membership is not active.');
  }

  const role = member.role as OrgRole;
  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    throw new Error(`Forbidden: This action requires one of the following roles: ${allowedRoles.join(', ')}.`);
  }

  const orgSnap = await wrapFs(OperationType.GET, `organizations/${orgDocId}`, () =>
    getDoc(doc(db, 'organizations', orgDocId))
  );
  if (!orgSnap.exists()) {
    throw new Error('Organization not found.');
  }
  const orgData = serializeSnap<any>(orgSnap);

  return {
    uid,
    dbUser,
    orgDocId,
    org: {
      ...orgData,
      memberRole: role,
    } as Organization,
    role,
  };
}

function addAuditLogToBatch(
  batch: WriteBatch,
  orgDocId: string,
  params: {
    organizationId: number;
    entityType: string;
    entityId: string;
    action: string;
    requestedByUserId?: number | null;
    approvedByUserId?: number | null;
    approvalStatus?: 'pending' | 'approved' | 'rejected';
    beforeJson?: Record<string, any> | null;
    afterJson?: Record<string, any> | null;
    outcome?: string;
  }
) {
  const logId = nextNumericId();
  batch.set(doc(db, 'organizations', orgDocId, 'auditLogs', String(logId)), {
    id: logId,
    organizationId: Math.trunc(params.organizationId),
    entityType: params.entityType,
    entityId: params.entityId,
    action: params.action,
    requestedByUserId: params.requestedByUserId ? Math.trunc(params.requestedByUserId) : null,
    approvedByUserId: params.approvedByUserId ? Math.trunc(params.approvedByUserId) : null,
    approvalStatus: params.approvalStatus || 'approved',
    beforeJson: params.beforeJson ?? null,
    afterJson: params.afterJson ?? null,
    outcome: String(params.outcome || '').slice(0, 1000),
    createdAt: serverTimestamp(),
  });
}

async function fetchOrgSubcollection<T = any>(
  orgDocId: string,
  subcollectionName: string
): Promise<T[]> {
  const path = `organizations/${orgDocId}/${subcollectionName}`;
  const snap = await wrapFs(OperationType.LIST, path, () =>
    getDocs(collection(db, 'organizations', orgDocId, subcollectionName))
  );
  return snap.docs.map((d) => serializeSnap<T>(d));
}

async function prepareAndQueueJournal(params: {
  batch: WriteBatch;
  orgDocId: string;
  organizationId: number;
  entryDate: string;
  description: string;
  reference?: string;
  entryType?: string;
  sourceModule?: string;
  sourceRecordId?: number | null;
  documentId?: number | null;
  createdByUserId: number;
  approvedByUserId: number;
  lines: JournalLineInput[];
  status?: 'draft' | 'posted';
  accounts: Account[];
  periods: any[];
  existingJournalCount: number;
}) {
  const status = params.status || 'posted';
  const entryDate = normalizeDateStr(params.entryDate);
  const validation = validateJournalLines(params.lines);
  if (!validation.valid) {
    throw new Error(validation.error || 'Journal entry failed validation.');
  }

  if (status === 'posted') {
    const closedPeriod = params.periods.find(
      (p) => p.status === 'closed' && p.startDate <= entryDate && p.endDate >= entryDate
    );
    if (closedPeriod) {
      throw new Error(
        `Accounting period "${closedPeriod.name}" (${closedPeriod.startDate} to ${closedPeriod.endDate}) is closed. Reopen it with authorization before posting.`
      );
    }
  }

  const accountIdSet = new Set(params.accounts.map((a) => a.id));
  for (const l of params.lines) {
    if (!accountIdSet.has(l.accountId)) {
      throw new Error('One or more selected accounts do not belong to this business.');
    }
  }

  const yearPrefix = entryDate.slice(0, 4);
  const seq = params.existingJournalCount + 1;
  const journalId = nextNumericId();
  const journalNumber = `JNL-${yearPrefix}-${String(seq).padStart(4, '0')}`;
  const nowIso = new Date().toISOString();

  const journalDocData = {
    id: journalId,
    organizationId: Math.trunc(params.organizationId),
    journalNumber,
    entryDate,
    description: params.description.trim() || 'Journal Entry',
    reference: (params.reference || '').trim(),
    entryType: params.entryType || 'standard',
    sourceModule: params.sourceModule || 'manual',
    sourceRecordId: params.sourceRecordId ? Math.trunc(params.sourceRecordId) : null,
    status,
    totalDebitCents: Math.trunc(validation.totalDebitCents),
    totalCreditCents: Math.trunc(validation.totalCreditCents),
    documentId: params.documentId ? Math.trunc(params.documentId) : null,
    reversedJournalId: null,
    createdByUserId: Math.trunc(params.createdByUserId),
    approvedByUserId: status === 'posted' ? Math.trunc(params.approvedByUserId) : null,
    postedAt: status === 'posted' ? serverTimestamp() : null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  params.batch.set(doc(db, 'organizations', params.orgDocId, 'journals', String(journalId)), journalDocData);

  const createdLines: any[] = [];
  params.lines.forEach((line, idx) => {
    const lineId = nextNumericId();
    const lineData = {
      id: lineId,
      organizationId: Math.trunc(params.organizationId),
      journalId,
      accountId: Math.trunc(line.accountId),
      description: (line.description || params.description).trim(),
      debitCents: Math.trunc(Number(line.debitCents) || 0),
      creditCents: Math.trunc(Number(line.creditCents) || 0),
      taxAmountCents: Math.trunc(Number(line.taxAmountCents) || 0),
      taxCode: line.taxCode || 'NONE',
      contactId: line.contactId ? Math.trunc(line.contactId) : null,
      lineOrder: idx + 1,
    };
    params.batch.set(doc(db, 'organizations', params.orgDocId, 'journalLines', String(lineId)), lineData);
    createdLines.push(lineData);
  });

  addAuditLogToBatch(params.batch, params.orgDocId, {
    organizationId: params.organizationId,
    entityType: 'journal_entry',
    entityId: String(journalId),
    action: status === 'posted' ? 'journal_posted' : 'journal_draft_created',
    requestedByUserId: params.createdByUserId,
    approvedByUserId: status === 'posted' ? params.approvedByUserId : null,
    approvalStatus: 'approved',
    afterJson: {
      journalNumber,
      entryDate,
      totalDebitCents: validation.totalDebitCents,
      totalCreditCents: validation.totalCreditCents,
      lineCount: params.lines.length,
    },
    outcome: status === 'posted' ? 'Posted to General Ledger' : 'Saved as draft',
  });

  return {
    journal: {
      ...journalDocData,
      postedAt: status === 'posted' ? nowIso : null,
      createdAt: nowIso,
      updatedAt: nowIso,
      lines: createdLines,
    },
    lines: createdLines,
  };
}

async function computeTrialBalanceForOrg(
  orgDocId: string,
  options?: { startDate?: string; endDate?: string }
): Promise<TrialBalanceReport> {
  const [accounts, journals, lines] = await Promise.all([
    fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
    fetchOrgSubcollection<any>(orgDocId, 'journals'),
    fetchOrgSubcollection<any>(orgDocId, 'journalLines'),
  ]);
  return computeTrialBalanceFromRecords({
    accounts,
    postedJournals: journals,
    allLines: lines,
    startDate: options?.startDate,
    endDate: options?.endDate,
  });
}

export const firestoreDbApi = {
  getPlans: async (): Promise<{ plans: Record<string, SubscriptionPlan> }> => {
    return { plans: SUBSCRIPTION_PLANS };
  },

  getMe: async (): Promise<{ user: MyBukUser; organizations: Organization[] }> => {
    const { uid, dbUser } = await ensureSyncedUser();
    await claimPendingInvites(uid, dbUser);

    const membershipsPath = `userMemberships/${uid}/orgs`;
    const membershipSnaps = await wrapFs(OperationType.LIST, membershipsPath, () =>
      getDocs(query(collection(db, 'userMemberships', uid, 'orgs'), where('userId', '==', uid)))
    );

    const orgList: Organization[] = [];
    for (const mDoc of membershipSnaps.docs) {
      const m = mDoc.data();
      const orgDocId = String(m.orgDocId || mDoc.id);
      try {
        const orgSnap = await getDoc(doc(db, 'organizations', orgDocId));
        if (orgSnap.exists()) {
          const orgData = serializeSnap<any>(orgSnap);
          orgList.push({
            ...orgData,
            memberRole: m.role as OrgRole,
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `organizations/${orgDocId}`);
      }
    }

    orgList.sort((a, b) => a.id - b.id);
    return { user: dbUser, organizations: orgList };
  },

  createOrg: async (body: {
    name: string;
    legalName?: string;
    tinNumber?: string;
    gstRegistered?: boolean;
    country?: string;
    currency?: string;
    accountingBasis?: 'accrual' | 'cash';
    fiscalYearStartMonth?: number;
    subscriptionPlan?: string;
    businessTypes?: string[];
  }): Promise<{ organization: Organization }> => {
    const { uid, dbUser } = await ensureSyncedUser();
    const name = String(body?.name || '').trim();
    if (!name) {
      throw new Error('Business name is required.');
    }

    const legalName = String(body?.legalName || name).trim();
    const tinNumber = String(body?.tinNumber || '').trim();
    const gstRegistered = Boolean(body?.gstRegistered);
    const country = String(body?.country || 'Papua New Guinea').trim();
    const currency = (String(body?.currency || 'PGK').trim().toUpperCase() || 'PGK').slice(0, 3);
    const accountingBasis = body?.accountingBasis === 'cash' ? 'cash' : 'accrual';
    const fiscalYearStartMonth = Math.min(12, Math.max(1, Math.trunc(Number(body?.fiscalYearStartMonth) || 1)));
    const planKey = String(body?.subscriptionPlan || 'starter');
    const subscriptionPlan = SUBSCRIPTION_PLANS[planKey] ? planKey : 'starter';
    const businessTypes = Array.isArray(body?.businessTypes)
      ? body.businessTypes.map((t) => String(t).trim()).filter(Boolean).slice(0, 12)
      : [];
    const industryBundle = buildIndustryPreparationBundle(businessTypes);
    const industrySummary = industryBundle.industrySummary;

    const orgId = nextNumericId();
    const orgDocId = String(orgId);
    const batch = writeBatch(db);

    const orgData = {
      id: orgId,
      name,
      legalName,
      tinNumber,
      gstRegistered,
      country,
      currency,
      accountingBasis,
      fiscalYearStartMonth,
      subscriptionPlan,
      subscriptionStatus: 'active',
      businessTypes,
      industrySummary,
      driveRootFolderId: '',
      driveAiFolderId: '',
      driveConnectedEmail: '',
      ownerUid: uid,
      createdByUserId: Math.trunc(dbUser.id),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'organizations', orgDocId), orgData);

    batch.set(doc(db, 'organizations', orgDocId, 'members', uid), {
      id: nextNumericId(),
      organizationId: orgId,
      userId: Math.trunc(dbUser.id),
      uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      role: 'owner',
      status: 'active',
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'userMemberships', uid, 'orgs', orgDocId), {
      userId: uid,
      organizationId: orgId,
      orgDocId,
      role: 'owner',
      status: 'active',
      createdAt: serverTimestamp(),
    });

    const seenCoaCodes = new Set<string>();
    const createdAccIdByCode = new Map<string, number>();

    for (const acc of DEFAULT_COA_TEMPLATE) {
      seenCoaCodes.add(acc.code);
      const accId = nextNumericId();
      createdAccIdByCode.set(acc.code, accId);
      batch.set(doc(db, 'organizations', orgDocId, 'accounts', String(accId)), {
        id: accId,
        organizationId: orgId,
        code: acc.code,
        name: acc.name,
        accountType: acc.accountType,
        subType: acc.subType,
        normalBalance: acc.normalBalance,
        taxCode: gstRegistered ? acc.taxCode : 'NONE',
        description: '',
        isSystem: acc.isSystem,
        isActive: true,
        openingDebitCents: 0,
        openingCreditCents: 0,
        createdAt: serverTimestamp(),
      });
    }

    for (const indAcc of industryBundle.coaAdditions) {
      if (seenCoaCodes.has(indAcc.code)) continue;
      seenCoaCodes.add(indAcc.code);
      const accId = nextNumericId();
      createdAccIdByCode.set(indAcc.code, accId);
      batch.set(doc(db, 'organizations', orgDocId, 'accounts', String(accId)), {
        id: accId,
        organizationId: orgId,
        code: indAcc.code,
        name: indAcc.name,
        accountType: indAcc.accountType,
        subType: indAcc.subType,
        normalBalance: indAcc.normalBalance,
        taxCode: gstRegistered ? indAcc.taxCode : 'NONE',
        description: indAcc.description,
        isSystem: false,
        isActive: true,
        openingDebitCents: 0,
        openingCreditCents: 0,
        createdAt: serverTimestamp(),
      });
    }

    const defaultTaxes = buildDefaultTaxConfigs(orgId, gstRegistered);
    defaultTaxes.forEach((tax, idx) => {
      const taxId = nextNumericId();
      const extraNote =
        idx === 0 && industryBundle.taxNotes.length > 0
          ? `${tax.notes} ${industryBundle.taxNotes.join(' ')}`.slice(0, 1950)
          : tax.notes;
      batch.set(doc(db, 'organizations', orgDocId, 'taxConfigs', String(taxId)), {
        id: taxId,
        ...tax,
        notes: extraNote,
        createdAt: serverTimestamp(),
      });
    });

    for (const period of buildDefaultPeriods(orgId)) {
      const periodId = nextNumericId();
      batch.set(doc(db, 'organizations', orgDocId, 'periods', String(periodId)), {
        id: periodId,
        ...period,
        closedByUserId: null,
        closedAt: null,
        reopenedByUserId: null,
        reopenedAt: null,
        createdAt: serverTimestamp(),
      });
    }

    const invAccId = createdAccIdByCode.get('1200') ?? null;
    const cogsAccId = createdAccIdByCode.get('5000') ?? null;
    for (const item of industryBundle.starterInventory) {
      const itemId = nextNumericId();
      batch.set(doc(db, 'organizations', orgDocId, 'inventoryItems', String(itemId)), {
        id: itemId,
        organizationId: orgId,
        sku: item.sku,
        name: item.name,
        valuationMethod: item.valuationMethod,
        quantityOnHand: 0,
        unitCostCents: 0,
        sellingPriceCents: amountToCents(item.defaultSellingPricePgk),
        inventoryAccountId: invAccId,
        cogsAccountId: cogsAccId,
        createdAt: serverTimestamp(),
      });
    }

    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'organization',
      entityId: orgDocId,
      action: 'organization_created',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: {
        name,
        currency,
        country,
        accountingBasis,
        gstRegistered,
        businessTypes,
        industrySummary,
        addedCoaCount: industryBundle.coaAdditions.length,
        starterInventoryCount: industryBundle.starterInventory.length,
      },
      outcome: `Business initialized for ${industrySummary} with tailored Chart of Accounts, Tax Rules, Inventory Templates, and Accounting Periods`,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}`, () => batch.commit());

    return {
      organization: {
        id: orgId,
        name,
        legalName,
        tinNumber,
        gstRegistered,
        country,
        currency,
        accountingBasis,
        fiscalYearStartMonth,
        subscriptionPlan,
        subscriptionStatus: 'active',
        businessTypes,
        industrySummary,
        driveRootFolderId: '',
        driveAiFolderId: '',
        driveConnectedEmail: '',
        memberRole: 'owner',
      },
    };
  },

  updateOrgSettings: async (orgId: number, body: Partial<Organization>): Promise<{ organization: Organization }> => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, ADMIN_ROLES);
    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    const auditPatch: Record<string, any> = {};

    if (typeof body?.name === 'string' && body.name.trim()) {
      patch.name = body.name.trim();
      auditPatch.name = patch.name;
    }
    if (typeof body?.legalName === 'string' && body.legalName.trim()) {
      patch.legalName = body.legalName.trim();
      auditPatch.legalName = patch.legalName;
    }
    if (typeof body?.tinNumber === 'string') {
      patch.tinNumber = body.tinNumber.trim();
      auditPatch.tinNumber = patch.tinNumber;
    }
    if (typeof body?.gstRegistered === 'boolean') {
      patch.gstRegistered = body.gstRegistered;
      auditPatch.gstRegistered = patch.gstRegistered;
    }
    if (body?.accountingBasis === 'cash' || body?.accountingBasis === 'accrual') {
      patch.accountingBasis = body.accountingBasis;
      auditPatch.accountingBasis = patch.accountingBasis;
    }
    if (typeof body?.currency === 'string' && body.currency.trim().length >= 3) {
      patch.currency = body.currency.trim().toUpperCase().slice(0, 3);
      auditPatch.currency = patch.currency;
    }
    if (typeof body?.subscriptionPlan === 'string' && SUBSCRIPTION_PLANS[body.subscriptionPlan]) {
      patch.subscriptionPlan = body.subscriptionPlan;
      auditPatch.subscriptionPlan = patch.subscriptionPlan;
    }
    if (Array.isArray(body?.businessTypes)) {
      const cleanTypes = body.businessTypes.map((t) => String(t).trim()).filter(Boolean).slice(0, 12);
      patch.businessTypes = cleanTypes;
      patch.industrySummary = formatIndustrySummary(cleanTypes);
      auditPatch.businessTypes = cleanTypes;
      auditPatch.industrySummary = patch.industrySummary;
    }
    if (typeof body?.driveRootFolderId === 'string') {
      patch.driveRootFolderId = body.driveRootFolderId.trim();
      auditPatch.driveRootFolderId = patch.driveRootFolderId;
    }
    if (typeof body?.driveAiFolderId === 'string') {
      patch.driveAiFolderId = body.driveAiFolderId.trim();
      auditPatch.driveAiFolderId = patch.driveAiFolderId;
    }
    if (typeof body?.driveConnectedEmail === 'string') {
      patch.driveConnectedEmail = body.driveConnectedEmail.trim().toLowerCase();
      auditPatch.driveConnectedEmail = patch.driveConnectedEmail;
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'organizations', orgDocId), patch);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'organization',
      entityId: orgDocId,
      action: 'settings_updated',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: auditPatch,
      outcome: 'Organization settings updated',
    });

    await wrapFs(OperationType.UPDATE, `organizations/${orgDocId}`, () => batch.commit());
    const updatedSnap = await wrapFs(OperationType.GET, `organizations/${orgDocId}`, () =>
      getDoc(doc(db, 'organizations', orgDocId))
    );
    return {
      organization: {
        ...serializeSnap<any>(updatedSnap),
        memberRole: role,
      } as Organization,
    };
  },

  applyIndustrySetup: async (orgId: number, businessTypes: string[]): Promise<{
    organization: Organization;
    addedAccountsCount: number;
    addedInventoryCount: number;
  }> => {
    const { dbUser, orgDocId, org, role } = await getOrgAccess(orgId, ADMIN_ROLES);
    const cleanTypes = businessTypes.map((t) => String(t).trim()).filter(Boolean).slice(0, 12);
    const bundle = buildIndustryPreparationBundle(cleanTypes);

    const [existingAccounts, existingInventory] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'inventoryItems'),
    ]);

    const existingCodes = new Set(existingAccounts.map((a) => String(a.code)));
    const existingSkus = new Set(existingInventory.map((i) => String(i.sku)));
    const invAcc = existingAccounts.find((a) => a.code === '1200');
    const cogsAcc = existingAccounts.find((a) => a.code === '5000');

    const batch = writeBatch(db);
    batch.update(doc(db, 'organizations', orgDocId), {
      businessTypes: cleanTypes,
      industrySummary: bundle.industrySummary,
      updatedAt: serverTimestamp(),
    });

    let addedAccountsCount = 0;
    for (const acc of bundle.coaAdditions) {
      if (existingCodes.has(acc.code)) continue;
      existingCodes.add(acc.code);
      addedAccountsCount++;
      const accId = nextNumericId();
      batch.set(doc(db, 'organizations', orgDocId, 'accounts', String(accId)), {
        id: accId,
        organizationId: Math.trunc(orgId),
        code: acc.code,
        name: acc.name,
        accountType: acc.accountType,
        subType: acc.subType,
        normalBalance: acc.normalBalance,
        taxCode: org.gstRegistered ? acc.taxCode : 'NONE',
        description: acc.description,
        isSystem: false,
        isActive: true,
        openingDebitCents: 0,
        openingCreditCents: 0,
        createdAt: serverTimestamp(),
      });
    }

    let addedInventoryCount = 0;
    for (const item of bundle.starterInventory) {
      if (existingSkus.has(item.sku)) continue;
      existingSkus.add(item.sku);
      addedInventoryCount++;
      const itemId = nextNumericId();
      batch.set(doc(db, 'organizations', orgDocId, 'inventoryItems', String(itemId)), {
        id: itemId,
        organizationId: Math.trunc(orgId),
        sku: item.sku,
        name: item.name,
        valuationMethod: item.valuationMethod,
        quantityOnHand: 0,
        unitCostCents: 0,
        sellingPriceCents: amountToCents(item.defaultSellingPricePgk),
        inventoryAccountId: invAcc?.id ?? null,
        cogsAccountId: cogsAcc?.id ?? null,
        createdAt: serverTimestamp(),
      });
    }

    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'organization',
      entityId: orgDocId,
      action: 'industry_setup_applied',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: {
        businessTypes: cleanTypes,
        industrySummary: bundle.industrySummary,
        addedAccountsCount,
        addedInventoryCount,
      },
      outcome: `Prepared industry workspace (${bundle.industrySummary}): +${addedAccountsCount} accounts, +${addedInventoryCount} catalog items`,
    });

    await wrapFs(OperationType.UPDATE, `organizations/${orgDocId}`, () => batch.commit());
    const updatedSnap = await wrapFs(OperationType.GET, `organizations/${orgDocId}`, () =>
      getDoc(doc(db, 'organizations', orgDocId))
    );
    return {
      organization: { ...serializeSnap<any>(updatedSnap), memberRole: role } as Organization,
      addedAccountsCount,
      addedInventoryCount,
    };
  },

  getMembers: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const members = await fetchOrgSubcollection<any>(orgDocId, 'members');
    members.sort((a, b) => a.id - b.id);
    return { members };
  },

  addMember: async (orgId: number, body: { email: string; role: OrgRole }) => {
    const { uid, dbUser, orgDocId } = await getOrgAccess(orgId, ADMIN_ROLES);
    const email = String(body?.email || '').trim().toLowerCase();
    const role = String(body?.role || 'bookkeeper') as OrgRole;
    const validRoles: OrgRole[] = ['owner', 'admin', 'accountant', 'bookkeeper', 'finance_officer', 'auditor'];
    if (!email || !email.includes('@')) {
      throw new Error('Valid email is required.');
    }
    if (!validRoles.includes(role)) {
      throw new Error('Invalid role.');
    }

    const existingMembers = await fetchOrgSubcollection<any>(orgDocId, 'members');
    const existing = existingMembers.find((m) => String(m.email || '').toLowerCase() === email);
    const batch = writeBatch(db);

    let memberResult: any;
    if (existing) {
      const memberDocKey = existing.uid && !String(existing.uid).startsWith('invited_') ? existing.uid : `inv_${existing.id}`;
      // Find actual document ID matching existing record
      const memSnaps = await wrapFs(OperationType.LIST, `organizations/${orgDocId}/members`, () =>
        getDocs(collection(db, 'organizations', orgDocId, 'members'))
      );
      const matchedDoc = memSnaps.docs.find((d) => String(d.data().email || '').toLowerCase() === email);
      const docKey = matchedDoc ? matchedDoc.id : memberDocKey;

      batch.update(doc(db, 'organizations', orgDocId, 'members', docKey), { role });
      if (existing.uid && !String(existing.uid).startsWith('invited_')) {
        batch.set(
          doc(db, 'userMemberships', existing.uid, 'orgs', orgDocId),
          {
            userId: existing.uid,
            organizationId: Math.trunc(orgId),
            orgDocId,
            role,
            status: 'active',
            createdAt: serverTimestamp(),
          },
          { merge: true }
        );
      }
      memberResult = { ...existing, role };
    } else {
      const memberId = nextNumericId();
      const memberDocId = `inv_${memberId}`;
      const inviteId = `invite_${orgDocId}_${memberId}`;

      memberResult = {
        id: memberId,
        organizationId: Math.trunc(orgId),
        userId: 0,
        uid: memberDocId,
        email,
        displayName: email.split('@')[0],
        role,
        status: 'invited',
        inviteId,
        createdAt: serverTimestamp(),
      };

      batch.set(doc(db, 'organizations', orgDocId, 'members', memberDocId), memberResult);
      batch.set(doc(db, 'pendingInvites', inviteId), {
        orgDocId,
        organizationId: Math.trunc(orgId),
        email,
        role,
        memberDocId,
        invitedByUid: uid,
        createdAt: serverTimestamp(),
      });
    }

    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'member',
      entityId: String(memberResult.id),
      action: 'member_role_assigned',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { email, role },
      outcome: `Assigned role ${role} to ${email}`,
    });

    await wrapFs(OperationType.WRITE, `organizations/${orgDocId}/members`, () => batch.commit());
    return { member: { ...memberResult, createdAt: new Date().toISOString() } };
  },

  getAccounts: async (orgId: number): Promise<{ accounts: Account[] }> => {
    const { orgDocId } = await getOrgAccess(orgId);
    const accounts = await fetchOrgSubcollection<Account>(orgDocId, 'accounts');
    accounts.sort((a, b) => String(a.code).localeCompare(String(b.code)));
    return { accounts };
  },

  createAccount: async (
    orgId: number,
    body: {
      code: string;
      name: string;
      accountType: string;
      subType?: string;
      normalBalance?: 'debit' | 'credit';
      taxCode?: string;
      openingDebit?: number;
      openingCredit?: number;
      description?: string;
    }
  ): Promise<{ account: Account }> => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const code = String(body?.code || '').trim();
    const name = String(body?.name || '').trim();
    const accountType = String(body?.accountType || '').trim();
    const subType = String(body?.subType || 'operating_expense').trim();
    const normalBalance: 'debit' | 'credit' =
      body?.normalBalance === 'credit' || ['liability', 'equity', 'revenue'].includes(accountType)
        ? 'credit'
        : 'debit';
    const taxCode = String(body?.taxCode || 'NONE').trim();

    if (!code || !name || !['asset', 'liability', 'equity', 'revenue', 'cogs', 'expense'].includes(accountType)) {
      throw new Error('Account code, name, and valid account type are required.');
    }

    const existing = await fetchOrgSubcollection<Account>(orgDocId, 'accounts');
    if (existing.some((a) => a.code === code)) {
      throw new Error('An account with this code already exists.');
    }

    const accountId = nextNumericId();
    const accData = {
      id: accountId,
      organizationId: Math.trunc(orgId),
      code,
      name,
      accountType: accountType as Account['accountType'],
      subType,
      normalBalance,
      taxCode,
      description: String(body?.description || '').trim(),
      isSystem: false,
      isActive: true,
      openingDebitCents: Math.max(0, amountToCents(body?.openingDebit || 0)),
      openingCreditCents: Math.max(0, amountToCents(body?.openingCredit || 0)),
      createdAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgDocId, 'accounts', String(accountId)), accData);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'chart_of_account',
      entityId: String(accountId),
      action: 'account_created',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { code, name, accountType },
      outcome: `Added account ${code} ${name}`,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/accounts/${accountId}`, () => batch.commit());
    return { account: accData as unknown as Account };
  },

  getTrialBalance: async (orgId: number, startDate?: string, endDate?: string) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const trialBalance = await computeTrialBalanceForOrg(orgDocId, { startDate, endDate });
    return { trialBalance };
  },

  getStatements: async (
    orgId: number,
    startDate?: string,
    endDate?: string
  ): Promise<{
    statements: FinancialStatementsReport;
    arAgeing: AgeingReport;
    apAgeing: AgeingReport;
  }> => {
    const { orgDocId } = await getOrgAccess(orgId);
    const [tb, invRows] = await Promise.all([
      computeTrialBalanceForOrg(orgDocId, { startDate, endDate }),
      fetchOrgSubcollection<any>(orgDocId, 'invoices'),
    ]);
    const statements = computeFinancialStatementsFromTb(tb);
    const arAgeing = computeAgeingReportFromInvoices(invRows, 'sales');
    const apAgeing = computeAgeingReportFromInvoices(invRows, 'purchase');
    return { statements, arAgeing, apAgeing };
  },

  getDrillDown: async (orgId: number, accountId: number, startDate?: string, endDate?: string) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const [accounts, journals, lines, docs] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
      fetchOrgSubcollection<any>(orgDocId, 'journalLines'),
      fetchOrgSubcollection<any>(orgDocId, 'documents'),
    ]);

    const account = accounts.find((a) => a.id === accountId);
    if (!account) {
      throw new Error('Account not found.');
    }

    const journalMap = new Map(
      journals
        .filter((j) => j.status === 'posted' || j.status === 'reversed')
        .map((j) => [j.id, j])
    );
    const docMap = new Map(docs.map((d) => [d.id, d]));

    const transactions = lines
      .filter((l) => l.accountId === accountId)
      .map((l) => {
        const j = journalMap.get(l.journalId);
        if (!j) return null;
        if (startDate && j.entryDate < startDate) return null;
        if (endDate && j.entryDate > endDate) return null;
        return {
          lineId: l.id,
          journalId: j.id,
          journalNumber: j.journalNumber,
          entryDate: j.entryDate,
          journalDescription: j.description,
          lineDescription: l.description,
          reference: j.reference,
          entryType: j.entryType,
          sourceModule: j.sourceModule,
          status: j.status,
          debitCents: l.debitCents,
          creditCents: l.creditCents,
          documentId: j.documentId,
          document: j.documentId ? docMap.get(j.documentId) || null : null,
        };
      })
      .filter((t): t is NonNullable<typeof t> => t !== null)
      .sort((a, b) => {
        const cmp = String(b.entryDate).localeCompare(String(a.entryDate));
        return cmp !== 0 ? cmp : b.journalId - a.journalId;
      });

    return { account, transactions };
  },

  getPeriods: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const periods = await fetchOrgSubcollection<any>(orgDocId, 'periods');
    periods.sort((a, b) => String(a.startDate).localeCompare(String(b.startDate)));
    return { periods };
  },

  getPeriodReadiness: async (orgId: number, periodId: number) => {
    const { orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const [periods, journals, bankTxs, assets, accounts, lines] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
      fetchOrgSubcollection<any>(orgDocId, 'bankTransactions'),
      fetchOrgSubcollection<any>(orgDocId, 'fixedAssets'),
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'journalLines'),
    ]);

    const period = periods.find((p) => p.id === periodId);
    if (!period) throw new Error('Accounting period not found.');

    const tb = computeTrialBalanceFromRecords({
      accounts,
      postedJournals: journals,
      allLines: lines,
      startDate: period.startDate,
      endDate: period.endDate,
    });

    const draftJournals = journals.filter(
      (j) => j.status === 'draft' && j.entryDate >= period.startDate && j.entryDate <= period.endDate
    );
    const unmatchedBank = bankTxs.filter(
      (t) => t.status === 'unmatched' && t.txDate >= period.startDate && t.txDate <= period.endDate
    );
    const activeAssets = assets.filter((a) => a.status === 'active');
    const suspenseRows = tb.rows.filter((r) => r.isSuspense && r.netBalanceCents !== 0);

    return {
      readiness: {
        period,
        trialBalanceBalanced: tb.isBalanced,
        trialBalanceDifferenceCents: tb.differenceCents,
        unpostedDraftCount: draftJournals.length,
        unmatchedBankCount: unmatchedBank.length,
        suspenseNonZeroAccounts: suspenseRows.map((s) => `${s.code} ${s.name}`),
        activeAssetCount: activeAssets.length,
        canClose: tb.isBalanced && draftJournals.length === 0,
      },
    };
  },

  closePeriod: async (orgId: number, periodId: number, notes?: string) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const { readiness } = await firestoreDbApi.getPeriodReadiness(orgId, periodId);
    if (!readiness.canClose) {
      throw new Error(
        'Period cannot be closed until Trial Balance is balanced and all draft journals are posted or removed.'
      );
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'organizations', orgDocId, 'periods', String(periodId)), {
      status: 'closed',
      closedByUserId: Math.trunc(dbUser.id),
      closedAt: serverTimestamp(),
      notes: String(notes || '').trim(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'accounting_period',
      entityId: String(periodId),
      action: 'period_closed',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { period: readiness.period.name, status: 'closed' },
      outcome: `Closed period ${readiness.period.name}`,
    });

    await wrapFs(OperationType.UPDATE, `organizations/${orgDocId}/periods/${periodId}`, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, `organizations/${orgDocId}/periods/${periodId}`, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'periods', String(periodId)))
    );
    return { period: serializeSnap(updSnap) };
  },

  reopenPeriod: async (orgId: number, periodId: number, reason: string) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, ADMIN_ROLES);
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) {
      throw new Error('An authorization reason is required to reopen a closed period.');
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'organizations', orgDocId, 'periods', String(periodId)), {
      status: 'open',
      reopenedByUserId: Math.trunc(dbUser.id),
      reopenedAt: serverTimestamp(),
      notes: cleanReason,
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'accounting_period',
      entityId: String(periodId),
      action: 'period_reopened',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { status: 'open', reason: cleanReason },
      outcome: `Reopened period: ${cleanReason}`,
    });

    await wrapFs(OperationType.UPDATE, `organizations/${orgDocId}/periods/${periodId}`, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, `organizations/${orgDocId}/periods/${periodId}`, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'periods', String(periodId)))
    );
    return { period: serializeSnap(updSnap) };
  },

  getJournals: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const [entries, lines, accounts] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
      fetchOrgSubcollection<any>(orgDocId, 'journalLines'),
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
    ]);

    entries.sort((a, b) => {
      const cmp = String(b.entryDate).localeCompare(String(a.entryDate));
      return cmp !== 0 ? cmp : b.id - a.id;
    });
    const recent = entries.slice(0, 200);
    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    const linesByJournal = new Map<number, any[]>();

    for (const line of lines) {
      const acc = accountMap.get(line.accountId);
      const arr = linesByJournal.get(line.journalId) || [];
      arr.push({
        ...line,
        accountCode: acc?.code || '',
        accountName: acc?.name || '',
      });
      linesByJournal.set(line.journalId, arr);
    }

    for (const arr of linesByJournal.values()) {
      arr.sort((a, b) => a.lineOrder - b.lineOrder);
    }

    return {
      journals: recent.map((e) => ({
        ...e,
        lines: linesByJournal.get(e.id) || [],
      })),
    };
  },

  createJournal: async (
    orgId: number,
    body: {
      entryDate: string;
      description: string;
      reference?: string;
      entryType?: string;
      sourceModule?: string;
      documentId?: number | null;
      status?: 'draft' | 'posted';
      lines: Array<{
        accountId: number;
        description?: string;
        debitAmount: number;
        creditAmount: number;
        taxCode?: string;
      }>;
    }
  ) => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const status = body?.status === 'draft' ? 'draft' : 'posted';
    if (status === 'posted' && !APPROVE_ROLES.includes(role)) {
      throw new Error('Only Business Owner, Admin, or Accountant may post directly. Save as draft for approval.');
    }

    const rawLines = Array.isArray(body?.lines) ? body.lines : [];
    const parsedLines: JournalLineInput[] = rawLines.map((l: any) => ({
      accountId: Number(l.accountId),
      description: String(l.description || ''),
      debitCents: l.debitCents !== undefined ? Math.trunc(Number(l.debitCents)) : amountToCents(l.debitAmount || 0),
      creditCents: l.creditCents !== undefined ? Math.trunc(Number(l.creditCents)) : amountToCents(l.creditAmount || 0),
      taxCode: String(l.taxCode || 'NONE'),
    }));

    const [accounts, periods, journals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const batch = writeBatch(db);
    const { journal } = await prepareAndQueueJournal({
      batch,
      orgDocId,
      organizationId: orgId,
      entryDate: normalizeDateStr(body?.entryDate),
      description: String(body?.description || ''),
      reference: String(body?.reference || ''),
      entryType: String(body?.entryType || 'standard'),
      sourceModule: String(body?.sourceModule || 'manual'),
      documentId: body?.documentId ? Number(body.documentId) : null,
      createdByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      lines: parsedLines,
      status,
      accounts,
      periods,
      existingJournalCount: journals.length,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/journals/${journal.id}`, () => batch.commit());
    return { journal };
  },

  postJournal: async (orgId: number, journalId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const journalPath = `organizations/${orgDocId}/journals/${journalId}`;
    const snap = await wrapFs(OperationType.GET, journalPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'journals', String(journalId)))
    );
    if (!snap.exists()) throw new Error('Journal entry not found.');
    const existing = serializeSnap<any>(snap);
    if (existing.status !== 'draft') throw new Error('Only draft journals can be posted.');
    if (existing.totalDebitCents !== existing.totalCreditCents || existing.totalDebitCents <= 0) {
      throw new Error('Cannot post an unbalanced journal entry.');
    }

    const periods = await fetchOrgSubcollection<any>(orgDocId, 'periods');
    const closedPeriod = periods.find(
      (p) => p.status === 'closed' && p.startDate <= existing.entryDate && p.endDate >= existing.entryDate
    );
    if (closedPeriod) {
      throw new Error(
        `Accounting period "${closedPeriod.name}" is closed. Reopen it with authorization before posting.`
      );
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'organizations', orgDocId, 'journals', String(journalId)), {
      status: 'posted',
      approvedByUserId: Math.trunc(dbUser.id),
      postedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'journal_entry',
      entityId: String(journalId),
      action: 'journal_approved_posted',
      requestedByUserId: existing.createdByUserId,
      approvedByUserId: dbUser.id,
      afterJson: { journalNumber: existing.journalNumber, status: 'posted' },
      outcome: `Approved and posted ${existing.journalNumber}`,
    });

    await wrapFs(OperationType.UPDATE, journalPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, journalPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'journals', String(journalId)))
    );
    return { journal: serializeSnap(updSnap) };
  },

  reverseJournal: async (orgId: number, journalId: number, reason: string) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const journalPath = `organizations/${orgDocId}/journals/${journalId}`;
    const snap = await wrapFs(OperationType.GET, journalPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'journals', String(journalId)))
    );
    if (!snap.exists()) throw new Error('Journal entry not found.');
    const original = serializeSnap<any>(snap);
    if (original.status !== 'posted') {
      throw new Error('Only posted journals can be reversed.');
    }

    const [accounts, periods, journals, origLineSnaps] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
      wrapFs(OperationType.LIST, `organizations/${orgDocId}/journalLines`, () =>
        getDocs(query(collection(db, 'organizations', orgDocId, 'journalLines'), where('journalId', '==', journalId)))
      ),
    ]);

    const origLines = origLineSnaps.docs.map((d) => serializeSnap<any>(d));
    const batch = writeBatch(db);
    const { journal: reversal } = await prepareAndQueueJournal({
      batch,
      orgDocId,
      organizationId: orgId,
      entryDate: normalizeDateStr(),
      description: `Reversal of ${original.journalNumber}: ${reason || original.description}`,
      reference: original.journalNumber,
      entryType: 'reversing',
      sourceModule: 'reversal',
      sourceRecordId: original.id,
      createdByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      lines: origLines.map((l) => ({
        accountId: l.accountId,
        description: `Reversal: ${l.description}`,
        debitCents: Number(l.creditCents),
        creditCents: Number(l.debitCents),
        taxAmountCents: -Number(l.taxAmountCents || 0),
        taxCode: l.taxCode,
        contactId: l.contactId,
      })),
      status: 'posted',
      accounts,
      periods,
      existingJournalCount: journals.length,
    });

    batch.update(doc(db, 'organizations', orgDocId, 'journals', String(original.id)), {
      status: 'reversed',
      reversedJournalId: reversal.id,
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'journal_entry',
      entityId: String(original.id),
      action: 'journal_reversed',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { status: 'posted', journalNumber: original.journalNumber },
      afterJson: { status: 'reversed', reversalJournalId: reversal.id, reason },
      outcome: `Reversed via ${reversal.journalNumber}`,
    });

    await wrapFs(OperationType.UPDATE, journalPath, () => batch.commit());
    return { reversal };
  },

  getContacts: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const contacts = await fetchOrgSubcollection<any>(orgDocId, 'contacts');
    contacts.sort((a, b) => String(a.name).localeCompare(String(b.name)));
    return { contacts };
  },

  createContact: async (orgId: number, body: any) => {
    const { orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const name = String(body?.name || '').trim();
    const contactType = ['customer', 'supplier', 'both'].includes(body?.contactType)
      ? body.contactType
      : 'customer';
    if (!name) {
      throw new Error('Contact name is required.');
    }

    const contactId = nextNumericId();
    const data = {
      id: contactId,
      organizationId: Math.trunc(orgId),
      contactType,
      name,
      email: String(body?.email || '').trim(),
      phone: String(body?.phone || '').trim(),
      address: String(body?.address || '').trim(),
      tinNumber: String(body?.tinNumber || '').trim(),
      paymentTermsDays: Math.max(0, Math.trunc(Number(body?.paymentTermsDays) || 30)),
      notes: String(body?.notes || '').trim(),
      createdAt: serverTimestamp(),
    };

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/contacts/${contactId}`, () =>
      setDoc(doc(db, 'organizations', orgDocId, 'contacts', String(contactId)), data)
    );
    return { contact: { ...data, createdAt: new Date().toISOString() } };
  },

  getInvoices: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const rows = await fetchOrgSubcollection<any>(orgDocId, 'invoices');
    rows.sort((a, b) => {
      const cmp = String(b.issueDate).localeCompare(String(a.issueDate));
      return cmp !== 0 ? cmp : b.id - a.id;
    });
    return { invoices: rows };
  },

  createInvoice: async (orgId: number, body: any) => {
    const { dbUser, orgDocId, org, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const direction = body?.direction === 'purchase' ? 'purchase' : 'sales';
    const docKind = String(body?.docKind || (direction === 'sales' ? 'invoice' : 'bill'));
    const contactName = String(body?.contactName || '').trim();
    const contactId = body?.contactId ? Math.trunc(Number(body.contactId)) : null;
    const issueDate = normalizeDateStr(body?.issueDate);
    const dueDate = normalizeDateStr(body?.dueDate || issueDate);
    const approveAndPost = Boolean(body?.approveAndPost);
    const paidImmediately = Boolean(body?.paidImmediately);
    const rawLines = Array.isArray(body?.lines) ? body.lines : [];

    if (!contactName || rawLines.length === 0) {
      throw new Error('Counterparty name and at least one line item are required.');
    }
    if (approveAndPost && !APPROVE_ROLES.includes(role)) {
      throw new Error('Approval role required to post transactions to General Ledger.');
    }

    const lines = rawLines.map((l: any) => {
      const qty = Math.max(0.01, Number(l.quantity) || 1);
      const unitPriceCents = Math.max(0, amountToCents(l.unitPrice || 0));
      const netCents = Math.round(qty * unitPriceCents);
      const taxRate = Math.max(0, Number(l.taxRate) || 0);
      const taxCents = Math.round((netCents * taxRate) / 100);
      return {
        description: String(l.description || 'Line item').trim(),
        accountId: Math.trunc(Number(l.accountId)),
        quantity: qty,
        unitPriceCents,
        taxRate,
        taxCents,
        lineTotalCents: netCents + taxCents,
      };
    });

    const subtotalCents = lines.reduce((a: number, l: any) => a + (l.lineTotalCents - l.taxCents), 0);
    const taxCents = lines.reduce((a: number, l: any) => a + l.taxCents, 0);
    const totalCents = subtotalCents + taxCents;

    const [existingInvoices, accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'invoices'),
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const prefix =
      docKind === 'quotation'
        ? 'QUO'
        : docKind === 'credit_note'
          ? 'CN'
          : docKind === 'purchase_order'
            ? 'PO'
            : direction === 'sales'
              ? 'INV'
              : 'BILL';
    const num = `${prefix}-${issueDate.slice(0, 4)}-${String(existingInvoices.length + 1).padStart(4, '0')}`;
    const invoiceNumber = String(body?.invoiceNumber || num).trim();
    const canPostToGl = approveAndPost && docKind !== 'quotation' && docKind !== 'purchase_order';

    const batch = writeBatch(db);
    let journalId: number | null = null;

    if (canPostToGl) {
      const byCode = new Map(accounts.map((a) => [a.code, a]));
      const arAcc = byCode.get('1100');
      const apAcc = byCode.get('2000');
      const cashAcc = byCode.get('1010') || byCode.get('1000');
      const gstOutAcc = byCode.get('2100');
      const gstInAcc = byCode.get('1300');

      const journalLinesToPost: JournalLineInput[] = [];
      const isCreditNote = docKind === 'credit_note';

      if (direction === 'sales') {
        const settlementAcc = paidImmediately && cashAcc ? cashAcc : arAcc;
        if (!settlementAcc) throw new Error('Accounts Receivable (1100) account missing.');
        journalLinesToPost.push({
          accountId: settlementAcc.id,
          description: `${invoiceNumber} - ${contactName}`,
          debitCents: isCreditNote ? 0 : totalCents,
          creditCents: isCreditNote ? totalCents : 0,
          contactId,
        });
        for (const l of lines) {
          const net = l.lineTotalCents - l.taxCents;
          if (net > 0) {
            journalLinesToPost.push({
              accountId: l.accountId,
              description: l.description,
              debitCents: isCreditNote ? net : 0,
              creditCents: isCreditNote ? 0 : net,
              contactId,
            });
          }
        }
        if (taxCents > 0) {
          if (!gstOutAcc) throw new Error('GST Output Tax Payable (2100) account missing.');
          journalLinesToPost.push({
            accountId: gstOutAcc.id,
            description: `GST on ${invoiceNumber}`,
            debitCents: isCreditNote ? taxCents : 0,
            creditCents: isCreditNote ? 0 : taxCents,
            taxAmountCents: taxCents,
            taxCode: 'GST_10',
          });
        }
      } else {
        const settlementAcc = paidImmediately && cashAcc ? cashAcc : apAcc;
        if (!settlementAcc) throw new Error('Accounts Payable (2000) account missing.');
        for (const l of lines) {
          const net = l.lineTotalCents - l.taxCents;
          if (net > 0) {
            journalLinesToPost.push({
              accountId: l.accountId,
              description: l.description,
              debitCents: isCreditNote ? 0 : net,
              creditCents: isCreditNote ? net : 0,
              contactId,
            });
          }
        }
        if (taxCents > 0) {
          if (!gstInAcc) throw new Error('GST Input Tax Credit (1300) account missing.');
          journalLinesToPost.push({
            accountId: gstInAcc.id,
            description: `GST Input on ${invoiceNumber}`,
            debitCents: isCreditNote ? 0 : taxCents,
            creditCents: isCreditNote ? taxCents : 0,
            taxAmountCents: taxCents,
            taxCode: 'GST_10',
          });
        }
        journalLinesToPost.push({
          accountId: settlementAcc.id,
          description: `${invoiceNumber} - ${contactName}`,
          debitCents: isCreditNote ? totalCents : 0,
          creditCents: isCreditNote ? 0 : totalCents,
          contactId,
        });
      }

      const { journal } = await prepareAndQueueJournal({
        batch,
        orgDocId,
        organizationId: orgId,
        entryDate: issueDate,
        description: `${direction === 'sales' ? 'Sales' : 'Purchase'} ${docKind} ${invoiceNumber} (${contactName})`,
        reference: invoiceNumber,
        entryType: direction === 'sales' ? 'invoice' : 'bill',
        sourceModule: direction,
        documentId: body?.documentId ? Number(body.documentId) : null,
        createdByUserId: dbUser.id,
        approvedByUserId: dbUser.id,
        lines: journalLinesToPost,
        status: 'posted',
        accounts,
        periods,
        existingJournalCount: existingJournals.length,
      });
      journalId = journal.id;
    }

    const invoiceId = nextNumericId();
    const status = canPostToGl ? (paidImmediately ? 'paid' : 'approved') : 'draft';
    const invData = {
      id: invoiceId,
      organizationId: Math.trunc(orgId),
      direction,
      docKind,
      invoiceNumber,
      contactId,
      contactName,
      issueDate,
      dueDate,
      status,
      subtotalCents: Math.trunc(subtotalCents),
      taxCents: Math.trunc(taxCents),
      totalCents: Math.trunc(totalCents),
      paidCents: canPostToGl && paidImmediately ? Math.trunc(totalCents) : 0,
      currency: org.currency,
      linesJson: lines,
      notes: String(body?.notes || '').trim(),
      journalId,
      documentId: body?.documentId ? Math.trunc(Number(body.documentId)) : null,
      createdByUserId: Math.trunc(dbUser.id),
      approvedByUserId: canPostToGl ? Math.trunc(dbUser.id) : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId)), invData);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: canPostToGl ? `${direction}_${docKind}_posted` : `${direction}_${docKind}_draft`,
      requestedByUserId: dbUser.id,
      approvedByUserId: canPostToGl ? dbUser.id : null,
      afterJson: { invoiceNumber, totalCents, status, journalId },
      outcome: canPostToGl ? `Approved and posted (${invoiceNumber})` : `Saved draft (${invoiceNumber})`,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/invoices/${invoiceId}`, () => batch.commit());
    const nowIso = new Date().toISOString();
    return { invoice: { ...invData, createdAt: nowIso, updatedAt: nowIso } };
  },

  payInvoice: async (
    orgId: number,
    invoiceId: number,
    body: { amount: number; paymentDate: string; bankAccountCoaId?: number | null }
  ) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const payCents = amountToCents(body?.amount || 0);
    const paymentDate = normalizeDateStr(body?.paymentDate);
    const bankAccountCoaId = body?.bankAccountCoaId ? Number(body.bankAccountCoaId) : null;
    if (payCents <= 0) {
      throw new Error('Payment amount must be positive.');
    }

    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const invSnap = await wrapFs(OperationType.GET, invPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId)))
    );
    if (!invSnap.exists()) throw new Error('Invoice/bill not found.');
    const inv = serializeSnap<any>(invSnap);
    const remaining = Number(inv.totalCents) - Number(inv.paidCents);
    if (payCents > remaining) {
      throw new Error(`Payment exceeds outstanding balance (${(remaining / 100).toFixed(2)}).`);
    }

    const [accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const cashId = bankAccountCoaId || byCode.get('1010')?.id || byCode.get('1000')?.id;
    const arId = byCode.get('1100')?.id;
    const apId = byCode.get('2000')?.id;
    if (!cashId || !arId || !apId) throw new Error('Required Cash/AR/AP accounts missing.');

    const lines =
      inv.direction === 'sales'
        ? [
            { accountId: cashId, description: `Receipt for ${inv.invoiceNumber}`, debitCents: payCents, creditCents: 0 },
            { accountId: arId, description: `Settle AR ${inv.invoiceNumber}`, debitCents: 0, creditCents: payCents },
          ]
        : [
            { accountId: apId, description: `Settle AP ${inv.invoiceNumber}`, debitCents: payCents, creditCents: 0 },
            { accountId: cashId, description: `Payment for ${inv.invoiceNumber}`, debitCents: 0, creditCents: payCents },
          ];

    const batch = writeBatch(db);
    const { journal } = await prepareAndQueueJournal({
      batch,
      orgDocId,
      organizationId: orgId,
      entryDate: paymentDate,
      description: `${inv.direction === 'sales' ? 'Customer receipt' : 'Supplier payment'} — ${inv.invoiceNumber}`,
      reference: inv.invoiceNumber,
      entryType: 'payment',
      sourceModule: 'payments',
      sourceRecordId: inv.id,
      createdByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      lines,
      status: 'posted',
      accounts,
      periods,
      existingJournalCount: existingJournals.length,
    });

    const newPaid = Math.trunc(Number(inv.paidCents) + payCents);
    const newStatus = newPaid >= Number(inv.totalCents) ? 'paid' : 'partially_paid';

    batch.update(doc(db, 'organizations', orgDocId, 'invoices', String(inv.id)), {
      paidCents: newPaid,
      status: newStatus,
      updatedAt: serverTimestamp(),
    });

    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(inv.id),
      action: 'payment_recorded',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { payCents, newStatus, journalId: journal.id },
      outcome: `Recorded payment via ${journal.journalNumber}`,
    });

    await wrapFs(OperationType.UPDATE, invPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, invPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'invoices', String(inv.id)))
    );
    return { invoice: serializeSnap(updSnap) };
  },

  markInvoiceSent: async (orgId: number, invoiceId: number, toEmail: string) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const batch = writeBatch(db);
    batch.update(doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId)), {
      status: 'sent',
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: 'invoice_sent_gmail',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { recipient: toEmail },
      outcome: `Sent invoice via Gmail to ${toEmail || 'customer'}`,
    });

    await wrapFs(OperationType.UPDATE, invPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, invPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId)))
    );
    return { invoice: serializeSnap(updSnap) };
  },

  getBanking: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const [bankAccounts, transactions] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'bankAccounts'),
      fetchOrgSubcollection<any>(orgDocId, 'bankTransactions'),
    ]);
    bankAccounts.sort((a, b) => a.id - b.id);
    transactions.sort((a, b) => {
      const cmp = String(b.txDate).localeCompare(String(a.txDate));
      return cmp !== 0 ? cmp : b.id - a.id;
    });
    return { bankAccounts, transactions: transactions.slice(0, 300) };
  },

  createBankAccount: async (orgId: number, body: any) => {
    const { orgDocId, org } = await getOrgAccess(orgId, APPROVE_ROLES);
    const bankName = String(body?.bankName || '').trim();
    const accountName = String(body?.accountName || '').trim();
    if (!bankName || !accountName) {
      throw new Error('Bank name and account name are required.');
    }

    const coaRows = await fetchOrgSubcollection<Account>(orgDocId, 'accounts');
    const bankCoa =
      coaRows.find((a) => a.id === Number(body?.accountId)) ||
      coaRows.find((a) => a.code === '1010') ||
      coaRows.find((a) => a.subType === 'cash_bank');
    if (!bankCoa) {
      throw new Error('No Cash/Bank Chart of Accounts entry found.');
    }

    const bankAccountId = nextNumericId();
    const data = {
      id: bankAccountId,
      organizationId: Math.trunc(orgId),
      accountId: Math.trunc(bankCoa.id),
      bankName,
      accountName,
      accountNumberMasked: String(body?.accountNumberMasked || '').trim(),
      currency: org.currency,
      openingBalanceCents: Math.trunc(amountToCents(body?.openingBalance || 0)),
      createdAt: serverTimestamp(),
    };

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/bankAccounts/${bankAccountId}`, () =>
      setDoc(doc(db, 'organizations', orgDocId, 'bankAccounts', String(bankAccountId)), data)
    );
    return { bankAccount: { ...data, createdAt: new Date().toISOString() } };
  },

  importBankTransactions: async (orgId: number, bankAccountId: number, transactions: any[]) => {
    const { orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const rawRows = Array.isArray(transactions) ? transactions : [];
    if (!Number.isInteger(bankAccountId) || rawRows.length === 0) {
      throw new Error('Bank account and statement transactions are required.');
    }

    const existing = await fetchOrgSubcollection<any>(orgDocId, 'bankTransactions');
    const existingSig = new Set(
      existing
        .filter((e) => e.bankAccountId === bankAccountId)
        .map((e) => `${e.txDate}|${e.amountCents}|${String(e.description).toLowerCase()}`)
    );

    const batchId = `IMP-${Date.now()}`;
    const batch = writeBatch(db);
    const imported: any[] = [];
    const nowIso = new Date().toISOString();

    for (const r of rawRows) {
      const txId = nextNumericId();
      const txDate = normalizeDateStr(r.txDate);
      const description = String(r.description || 'Bank transaction').trim();
      const amountCents = Math.trunc(amountToCents(r.amount || 0));
      const sig = `${txDate}|${amountCents}|${description.toLowerCase()}`;
      const isDuplicate = existingSig.has(sig);

      const txDoc = {
        id: txId,
        organizationId: Math.trunc(orgId),
        bankAccountId: Math.trunc(bankAccountId),
        txDate,
        description,
        reference: String(r.reference || '').trim(),
        amountCents,
        status: isDuplicate ? 'duplicate' : 'unmatched',
        suggestedAccountId: null,
        matchedJournalId: null,
        importBatchId: batchId,
        createdAt: serverTimestamp(),
      };
      batch.set(doc(db, 'organizations', orgDocId, 'bankTransactions', String(txId)), txDoc);
      imported.push({ ...txDoc, createdAt: nowIso });
    }

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/bankTransactions`, () => batch.commit());
    return { imported };
  },

  reconcileBankTransaction: async (orgId: number, txId: number, offsetAccountId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    if (!Number.isInteger(offsetAccountId) || offsetAccountId <= 0) {
      throw new Error('Target offset account is required to post and reconcile.');
    }

    const txPath = `organizations/${orgDocId}/bankTransactions/${txId}`;
    const txSnap = await wrapFs(OperationType.GET, txPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'bankTransactions', String(txId)))
    );
    if (!txSnap.exists()) throw new Error('Bank transaction not found.');
    const bankTx = serializeSnap<any>(txSnap);

    const bankAccSnap = await wrapFs(
      OperationType.GET,
      `organizations/${orgDocId}/bankAccounts/${bankTx.bankAccountId}`,
      () => getDoc(doc(db, 'organizations', orgDocId, 'bankAccounts', String(bankTx.bankAccountId)))
    );
    if (!bankAccSnap.exists()) throw new Error('Bank account not found.');
    const bankAcc = serializeSnap<any>(bankAccSnap);

    const absCents = Math.abs(Number(bankTx.amountCents));
    if (absCents <= 0) throw new Error('Transaction amount must be non-zero.');
    const isInflow = Number(bankTx.amountCents) > 0;

    const [accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const batch = writeBatch(db);
    const { journal } = await prepareAndQueueJournal({
      batch,
      orgDocId,
      organizationId: orgId,
      entryDate: bankTx.txDate,
      description: `Bank Reconciliation: ${bankTx.description}`,
      reference: bankTx.reference || `BNK-${bankTx.id}`,
      entryType: 'bank',
      sourceModule: 'banking',
      sourceRecordId: bankTx.id,
      createdByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      lines: isInflow
        ? [
            { accountId: bankAcc.accountId, description: bankTx.description, debitCents: absCents, creditCents: 0 },
            { accountId: offsetAccountId, description: bankTx.description, debitCents: 0, creditCents: absCents },
          ]
        : [
            { accountId: offsetAccountId, description: bankTx.description, debitCents: absCents, creditCents: 0 },
            { accountId: bankAcc.accountId, description: bankTx.description, debitCents: 0, creditCents: absCents },
          ],
      status: 'posted',
      accounts,
      periods,
      existingJournalCount: existingJournals.length,
    });

    batch.update(doc(db, 'organizations', orgDocId, 'bankTransactions', String(bankTx.id)), {
      status: 'reconciled',
      matchedJournalId: journal.id,
      suggestedAccountId: Math.trunc(offsetAccountId),
    });

    await wrapFs(OperationType.UPDATE, txPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, txPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'bankTransactions', String(bankTx.id)))
    );
    return { transaction: serializeSnap(updSnap) };
  },

  getPayroll: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const [emps, runs] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'employees'),
      fetchOrgSubcollection<any>(orgDocId, 'payrollRuns'),
    ]);
    emps.sort((a, b) => String(a.fullName).localeCompare(String(b.fullName)));
    runs.sort((a, b) => String(b.payDate).localeCompare(String(a.payDate)));
    return { employees: emps, runs };
  },

  createEmployee: async (orgId: number, body: any) => {
    const { orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const fullName = String(body?.fullName || '').trim();
    const employeeCode = String(body?.employeeCode || `EMP-${Date.now().toString().slice(-4)}`).trim();
    if (!fullName) {
      throw new Error('Employee full name is required.');
    }

    const empId = nextNumericId();
    const empData = {
      id: empId,
      organizationId: Math.trunc(orgId),
      employeeCode,
      fullName,
      email: String(body?.email || '').trim(),
      employmentType: String(body?.employmentType || 'full_time'),
      position: String(body?.position || '').trim(),
      department: String(body?.department || 'Operations').trim(),
      baseSalaryCents: Math.max(0, amountToCents(body?.baseSalary || 0)),
      allowancesCents: Math.max(0, amountToCents(body?.allowances || 0)),
      payFrequency: ['weekly', 'fortnightly', 'monthly'].includes(body?.payFrequency)
        ? body.payFrequency
        : 'fortnightly',
      tinNumber: String(body?.tinNumber || '').trim(),
      superFundName: String(body?.superFundName || 'NASFUND').trim(),
      employerSuperRateBps: Math.max(0, Math.trunc(Number(body?.employerSuperRateBps ?? 840))),
      employeeSuperRateBps: Math.max(0, Math.trunc(Number(body?.employeeSuperRateBps ?? 600))),
      status: 'active',
      createdAt: serverTimestamp(),
    };

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/employees/${empId}`, () =>
      setDoc(doc(db, 'organizations', orgDocId, 'employees', String(empId)), empData)
    );
    return { employee: { ...empData, createdAt: new Date().toISOString() } };
  },

  createPayrollRun: async (
    orgId: number,
    body: { payPeriodStart: string; payPeriodEnd: string; payDate: string; approveAndPost: boolean }
  ) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const payPeriodStart = normalizeDateStr(body?.payPeriodStart);
    const payPeriodEnd = normalizeDateStr(body?.payPeriodEnd || payPeriodStart);
    const payDate = normalizeDateStr(body?.payDate || payPeriodEnd);
    const approveAndPost = Boolean(body?.approveAndPost);

    const [emps, accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'employees'),
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const activeEmps = emps.filter((e) => e.status === 'active');
    if (activeEmps.length === 0) {
      throw new Error('Add at least one active employee before creating a payroll run.');
    }

    let totalGrossCents = 0;
    let totalPayeCents = 0;
    let totalSuperEmployerCents = 0;
    let totalSuperEmployeeCents = 0;
    let totalNetCents = 0;

    const payslips = activeEmps.map((emp) => {
      const grossCents = Number(emp.baseSalaryCents) + Number(emp.allowancesCents);
      const payeCents = calculatePngPayeForPeriodCents(
        grossCents,
        (emp.payFrequency as any) || 'fortnightly'
      );
      const superEmployerCents = Math.round((grossCents * Number(emp.employerSuperRateBps)) / 10000);
      const superEmployeeCents = Math.round((grossCents * Number(emp.employeeSuperRateBps)) / 10000);
      const netCents = Math.max(0, grossCents - payeCents - superEmployeeCents);

      totalGrossCents += grossCents;
      totalPayeCents += payeCents;
      totalSuperEmployerCents += superEmployerCents;
      totalSuperEmployeeCents += superEmployeeCents;
      totalNetCents += netCents;

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        position: emp.position,
        grossCents,
        payeCents,
        superEmployerCents,
        superEmployeeCents,
        netCents,
      };
    });

    const batch = writeBatch(db);
    let journalId: number | null = null;

    if (approveAndPost) {
      const byCode = new Map(accounts.map((a) => [a.code, a]));
      const wagesAcc = byCode.get('6000');
      const superExpAcc = byCode.get('6010');
      const payePayableAcc = byCode.get('2200');
      const superPayableAcc = byCode.get('2210');
      const cashAcc = byCode.get('1010') || byCode.get('1000');

      if (!wagesAcc || !superExpAcc || !payePayableAcc || !superPayableAcc || !cashAcc) {
        throw new Error('Required payroll Chart of Accounts entries (6000, 6010, 2200, 2210, 1010) are missing.');
      }

      const lines: JournalLineInput[] = [
        { accountId: wagesAcc.id, description: `Gross Salaries & Wages (${payDate})`, debitCents: totalGrossCents, creditCents: 0 },
      ];
      if (totalSuperEmployerCents > 0) {
        lines.push({
          accountId: superExpAcc.id,
          description: `Employer Superannuation (${payDate})`,
          debitCents: totalSuperEmployerCents,
          creditCents: 0,
        });
      }
      if (totalPayeCents > 0) {
        lines.push({
          accountId: payePayableAcc.id,
          description: `PAYE Tax Payable (${payDate})`,
          debitCents: 0,
          creditCents: totalPayeCents,
        });
      }
      const totalSuperLiability = totalSuperEmployerCents + totalSuperEmployeeCents;
      if (totalSuperLiability > 0) {
        lines.push({
          accountId: superPayableAcc.id,
          description: `Superannuation Payable (${payDate})`,
          debitCents: 0,
          creditCents: totalSuperLiability,
        });
      }
      if (totalNetCents > 0) {
        lines.push({
          accountId: cashAcc.id,
          description: `Net Payroll Disbursement (${payDate})`,
          debitCents: 0,
          creditCents: totalNetCents,
        });
      }

      const { journal } = await prepareAndQueueJournal({
        batch,
        orgDocId,
        organizationId: orgId,
        entryDate: payDate,
        description: `Payroll Run (${payPeriodStart} to ${payPeriodEnd})`,
        reference: `PAY-${payDate}`,
        entryType: 'payroll',
        sourceModule: 'payroll',
        createdByUserId: dbUser.id,
        approvedByUserId: dbUser.id,
        lines,
        status: 'posted',
        accounts,
        periods,
        existingJournalCount: existingJournals.length,
      });
      journalId = journal.id;
    }

    const runId = nextNumericId();
    const runData = {
      id: runId,
      organizationId: Math.trunc(orgId),
      payPeriodStart,
      payPeriodEnd,
      payDate,
      status: approveAndPost ? 'posted' : 'draft',
      totalGrossCents: Math.trunc(totalGrossCents),
      totalPayeCents: Math.trunc(totalPayeCents),
      totalSuperEmployerCents: Math.trunc(totalSuperEmployerCents),
      totalSuperEmployeeCents: Math.trunc(totalSuperEmployeeCents),
      totalNetCents: Math.trunc(totalNetCents),
      payslipsJson: payslips,
      journalId,
      approvedByUserId: approveAndPost ? Math.trunc(dbUser.id) : null,
      createdAt: serverTimestamp(),
    };

    batch.set(doc(db, 'organizations', orgDocId, 'payrollRuns', String(runId)), runData);
    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/payrollRuns/${runId}`, () => batch.commit());
    return { run: { ...runData, createdAt: new Date().toISOString() } };
  },

  getAssets: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const assets = await fetchOrgSubcollection<any>(orgDocId, 'fixedAssets');
    assets.sort((a, b) => String(b.purchaseDate).localeCompare(String(a.purchaseDate)));
    return { assets };
  },

  createAsset: async (orgId: number, body: any) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const name = String(body?.name || '').trim();
    const purchaseCostCents = amountToCents(body?.purchaseCost || 0);
    if (!name || purchaseCostCents <= 0) {
      throw new Error('Asset name and positive purchase cost are required.');
    }

    const [accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const assetAcc = byCode.get('1500');
    const accumAcc = byCode.get('1510');
    const depExpAcc = byCode.get('6950');
    const cashAcc = byCode.get('1010') || byCode.get('1000');
    const apAcc = byCode.get('2000');
    const purchaseDate = normalizeDateStr(body?.purchaseDate);

    const batch = writeBatch(db);
    if (Boolean(body?.recordPurchaseJournal) && assetAcc && (cashAcc || apAcc)) {
      const creditAcc = body?.paidByCash ? cashAcc! : apAcc!;
      await prepareAndQueueJournal({
        batch,
        orgDocId,
        organizationId: orgId,
        entryDate: purchaseDate,
        description: `Capital Asset Acquisition: ${name}`,
        reference: String(body?.assetCode || ''),
        entryType: 'standard',
        sourceModule: 'assets',
        createdByUserId: dbUser.id,
        approvedByUserId: dbUser.id,
        lines: [
          { accountId: assetAcc.id, description: `Capitalize ${name}`, debitCents: purchaseCostCents, creditCents: 0 },
          { accountId: creditAcc.id, description: `Payment/Payable for ${name}`, debitCents: 0, creditCents: purchaseCostCents },
        ],
        status: 'posted',
        accounts,
        periods,
        existingJournalCount: existingJournals.length,
      });
    }

    const assetId = nextNumericId();
    const residualValueCents = Math.min(purchaseCostCents, Math.max(0, amountToCents(body?.residualValue || 0)));
    const assetData = {
      id: assetId,
      organizationId: Math.trunc(orgId),
      assetCode: String(body?.assetCode || `AST-${Date.now().toString().slice(-4)}`),
      name,
      category: String(body?.category || 'equipment'),
      purchaseDate,
      purchaseCostCents: Math.trunc(purchaseCostCents),
      residualValueCents: Math.trunc(residualValueCents),
      usefulLifeYears: Math.max(1, Math.min(100, Math.trunc(Number(body?.usefulLifeYears) || 5))),
      depreciationMethod: ['straight_line', 'diminishing_value', 'none'].includes(body?.depreciationMethod)
        ? body.depreciationMethod
        : 'straight_line',
      accumulatedDepCents: 0,
      supplierName: String(body?.supplierName || '').trim(),
      status: 'active',
      assetAccountId: assetAcc?.id ?? null,
      depExpenseAccountId: depExpAcc?.id ?? null,
      accumDepAccountId: accumAcc?.id ?? null,
      createdAt: serverTimestamp(),
    };

    batch.set(doc(db, 'organizations', orgDocId, 'fixedAssets', String(assetId)), assetData);
    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/fixedAssets/${assetId}`, () => batch.commit());
    return { asset: { ...assetData, createdAt: new Date().toISOString() } };
  },

  runDepreciation: async (orgId: number, entryDateInput: string) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const entryDate = normalizeDateStr(entryDateInput);

    const [assets, accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'fixedAssets'),
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const active = assets.filter((a) => a.status === 'active');
    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const depExpId = byCode.get('6950')?.id;
    const accumId = byCode.get('1510')?.id;
    if (!depExpId || !accumId) {
      throw new Error('Depreciation Expense (6950) and Accumulated Depreciation (1510) accounts are required.');
    }

    const batch = writeBatch(db);
    let totalDepCents = 0;

    for (const asset of active) {
      const monthly = calculateAnnualDepreciationCents({
        purchaseCostCents: Number(asset.purchaseCostCents),
        residualValueCents: Number(asset.residualValueCents),
        usefulLifeYears: asset.usefulLifeYears,
        accumulatedDepCents: Number(asset.accumulatedDepCents),
        method: asset.depreciationMethod as any,
        periodsPerYear: 12,
      });
      if (monthly > 0) {
        totalDepCents += monthly;
        batch.update(doc(db, 'organizations', orgDocId, 'fixedAssets', String(asset.id)), {
          accumulatedDepCents: Math.trunc(Number(asset.accumulatedDepCents) + monthly),
        });
      }
    }

    if (totalDepCents <= 0) {
      throw new Error('No depreciable amount due for active fixed assets.');
    }

    const { journal } = await prepareAndQueueJournal({
      batch,
      orgDocId,
      organizationId: orgId,
      entryDate,
      description: `Monthly Depreciation Run (${entryDate.slice(0, 7)})`,
      reference: `DEP-${entryDate.slice(0, 7)}`,
      entryType: 'depreciation',
      sourceModule: 'assets',
      createdByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      lines: [
        { accountId: depExpId, description: 'Monthly fixed asset depreciation', debitCents: totalDepCents, creditCents: 0 },
        { accountId: accumId, description: 'Accumulated depreciation', debitCents: 0, creditCents: totalDepCents },
      ],
      status: 'posted',
      accounts,
      periods,
      existingJournalCount: existingJournals.length,
    });

    await wrapFs(OperationType.UPDATE, `organizations/${orgDocId}/fixedAssets`, () => batch.commit());
    return { totalDepCents, journal };
  },

  getLiabilities: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const rows = await fetchOrgSubcollection<any>(orgDocId, 'liabilities');
    rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return {
      liabilities: rows.map((l) => ({
        ...l,
        schedule: buildLoanSchedule({
          principalCents: Number(l.outstandingCents),
          interestRateBps: l.interestRateBps,
          months: 12,
          startDate: l.startDate,
        }),
      })),
    };
  },

  createLiability: async (orgId: number, body: any) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const lenderName = String(body?.lenderName || '').trim();
    const principalCents = amountToCents(body?.principal || 0);
    if (!lenderName || principalCents <= 0) {
      throw new Error('Lender name and principal amount are required.');
    }

    const [accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const loanAcc = byCode.get('2300');
    const cashAcc = byCode.get('1010') || byCode.get('1000');
    const startDate = normalizeDateStr(body?.startDate);

    const batch = writeBatch(db);
    if (body?.recordDrawdown && loanAcc && cashAcc) {
      await prepareAndQueueJournal({
        batch,
        orgDocId,
        organizationId: orgId,
        entryDate: startDate,
        description: `Loan Drawdown: ${lenderName}`,
        entryType: 'standard',
        sourceModule: 'liabilities',
        createdByUserId: dbUser.id,
        approvedByUserId: dbUser.id,
        lines: [
          { accountId: cashAcc.id, description: `Proceeds from ${lenderName}`, debitCents: principalCents, creditCents: 0 },
          { accountId: loanAcc.id, description: `Loan liability ${lenderName}`, debitCents: 0, creditCents: principalCents },
        ],
        status: 'posted',
        accounts,
        periods,
        existingJournalCount: existingJournals.length,
      });
    }

    const liabilityId = nextNumericId();
    const data = {
      id: liabilityId,
      organizationId: Math.trunc(orgId),
      lenderName,
      liabilityType: String(body?.liabilityType || 'bank_loan'),
      principalCents: Math.trunc(principalCents),
      outstandingCents: Math.trunc(principalCents),
      interestRateBps: Math.max(0, Math.round(Number(body?.interestRatePercent || 0) * 100)),
      startDate,
      maturityDate: String(body?.maturityDate || '').trim(),
      repaymentFrequency: String(body?.repaymentFrequency || 'monthly'),
      status: 'active',
      accountId: loanAcc?.id ?? null,
      createdAt: serverTimestamp(),
    };

    batch.set(doc(db, 'organizations', orgDocId, 'liabilities', String(liabilityId)), data);
    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/liabilities/${liabilityId}`, () => batch.commit());
    return { liability: { ...data, createdAt: new Date().toISOString() } };
  },

  repayLiability: async (
    orgId: number,
    id: number,
    body: { principalAmount: number; interestAmount: number; paymentDate: string }
  ) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const principalRepayCents = Math.max(0, amountToCents(body?.principalAmount || 0));
    const interestCents = Math.max(0, amountToCents(body?.interestAmount || 0));
    const totalCents = principalRepayCents + interestCents;
    if (totalCents <= 0) {
      throw new Error('Repayment amount must be positive.');
    }

    const liabPath = `organizations/${orgDocId}/liabilities/${id}`;
    const liabSnap = await wrapFs(OperationType.GET, liabPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'liabilities', String(id)))
    );
    if (!liabSnap.exists()) throw new Error('Liability record not found.');
    const loan = serializeSnap<any>(liabSnap);

    const [accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const loanAccId = loan.accountId || byCode.get('2300')?.id;
    const interestAccId = byCode.get('6900')?.id;
    const cashAccId = byCode.get('1010')?.id || byCode.get('1000')?.id;
    if (!loanAccId || !interestAccId || !cashAccId) {
      throw new Error('Required Loan (2300), Interest (6900), and Cash (1010) accounts missing.');
    }

    const lines: JournalLineInput[] = [];
    if (principalRepayCents > 0) {
      lines.push({ accountId: loanAccId, description: `Principal repayment to ${loan.lenderName}`, debitCents: principalRepayCents, creditCents: 0 });
    }
    if (interestCents > 0) {
      lines.push({ accountId: interestAccId, description: `Interest expense on ${loan.lenderName}`, debitCents: interestCents, creditCents: 0 });
    }
    lines.push({ accountId: cashAccId, description: `Loan payment to ${loan.lenderName}`, debitCents: 0, creditCents: totalCents });

    const batch = writeBatch(db);
    await prepareAndQueueJournal({
      batch,
      orgDocId,
      organizationId: orgId,
      entryDate: normalizeDateStr(body?.paymentDate),
      description: `Loan Repayment: ${loan.lenderName}`,
      entryType: 'payment',
      sourceModule: 'liabilities',
      sourceRecordId: loan.id,
      createdByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      lines,
      status: 'posted',
      accounts,
      periods,
      existingJournalCount: existingJournals.length,
    });

    const nextOutstanding = Math.max(0, Math.trunc(Number(loan.outstandingCents) - principalRepayCents));
    batch.update(doc(db, 'organizations', orgDocId, 'liabilities', String(loan.id)), {
      outstandingCents: nextOutstanding,
      status: nextOutstanding === 0 ? 'settled' : 'active',
    });

    await wrapFs(OperationType.UPDATE, liabPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, liabPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'liabilities', String(loan.id)))
    );
    return { liability: serializeSnap(updSnap) };
  },

  getInventory: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const [items, movements] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'inventoryItems'),
      fetchOrgSubcollection<any>(orgDocId, 'inventoryMovements'),
    ]);
    items.sort((a, b) => String(a.sku).localeCompare(String(b.sku)));
    movements.sort((a, b) => {
      const cmp = String(b.movementDate).localeCompare(String(a.movementDate));
      return cmp !== 0 ? cmp : b.id - a.id;
    });
    return { items, movements: movements.slice(0, 100) };
  },

  createInventoryItem: async (orgId: number, body: any) => {
    const { orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const sku = String(body?.sku || '').trim();
    const name = String(body?.name || '').trim();
    if (!sku || !name) {
      throw new Error('SKU and item name are required.');
    }
    const coa = await fetchOrgSubcollection<Account>(orgDocId, 'accounts');
    const invAcc = coa.find((a) => a.code === '1200');
    const cogsAcc = coa.find((a) => a.code === '5000');

    const itemId = nextNumericId();
    const itemData = {
      id: itemId,
      organizationId: Math.trunc(orgId),
      sku,
      name,
      valuationMethod: body?.valuationMethod === 'fifo' ? 'fifo' : 'weighted_average',
      quantityOnHand: Math.max(0, Math.trunc(Number(body?.quantityOnHand) || 0)),
      unitCostCents: Math.max(0, amountToCents(body?.unitCost || 0)),
      sellingPriceCents: Math.max(0, amountToCents(body?.sellingPrice || 0)),
      inventoryAccountId: invAcc?.id ?? null,
      cogsAccountId: cogsAcc?.id ?? null,
      createdAt: serverTimestamp(),
    };

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/inventoryItems/${itemId}`, () =>
      setDoc(doc(db, 'organizations', orgDocId, 'inventoryItems', String(itemId)), itemData)
    );
    return { item: { ...itemData, createdAt: new Date().toISOString() } };
  },

  recordInventoryMovement: async (orgId: number, itemId: number, body: any) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const movementType = String(body?.movementType || 'purchase');
    const quantity = Math.trunc(Number(body?.quantity) || 0);
    const unitCostCents = Math.max(0, amountToCents(body?.unitCost || 0));
    const movementDate = normalizeDateStr(body?.movementDate);
    if (quantity <= 0) {
      throw new Error('Quantity must be positive.');
    }

    const itemPath = `organizations/${orgDocId}/inventoryItems/${itemId}`;
    const itemSnap = await wrapFs(OperationType.GET, itemPath, () =>
      getDoc(doc(db, 'organizations', orgDocId, 'inventoryItems', String(itemId)))
    );
    if (!itemSnap.exists()) throw new Error('Inventory item not found.');
    const item = serializeSnap<any>(itemSnap);

    const isAddition = ['opening', 'purchase', 'return'].includes(movementType);
    const delta = isAddition ? quantity : -quantity;
    const nextQty = item.quantityOnHand + delta;
    if (nextQty < 0) {
      throw new Error(`Insufficient stock (${item.quantityOnHand} units available).`);
    }

    const effectiveUnitCost = isAddition && unitCostCents > 0 ? unitCostCents : Number(item.unitCostCents);
    const totalCostCents = Math.trunc(quantity * effectiveUnitCost);
    let nextUnitCost = Math.trunc(Number(item.unitCostCents));
    if (isAddition && nextQty > 0) {
      const prevVal = item.quantityOnHand * Number(item.unitCostCents);
      nextUnitCost = Math.round((prevVal + totalCostCents) / nextQty);
    }

    const [accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const invAccId = item.inventoryAccountId || byCode.get('1200')?.id;
    const cogsAccId = item.cogsAccountId || byCode.get('5000')?.id;
    const apAccId = byCode.get('2000')?.id;

    const batch = writeBatch(db);
    let journalId: number | null = null;
    if (totalCostCents > 0 && invAccId && cogsAccId && apAccId) {
      const { journal } = await prepareAndQueueJournal({
        batch,
        orgDocId,
        organizationId: orgId,
        entryDate: movementDate,
        description: `Inventory ${movementType}: ${item.sku} (${quantity} units)`,
        entryType: 'standard',
        sourceModule: 'inventory',
        createdByUserId: dbUser.id,
        approvedByUserId: dbUser.id,
        lines: isAddition
          ? [
              { accountId: invAccId, description: `Stock in ${item.name}`, debitCents: totalCostCents, creditCents: 0 },
              { accountId: apAccId, description: `Inventory purchase ${item.name}`, debitCents: 0, creditCents: totalCostCents },
            ]
          : [
              { accountId: cogsAccId, description: `COGS ${item.name}`, debitCents: totalCostCents, creditCents: 0 },
              { accountId: invAccId, description: `Stock out ${item.name}`, debitCents: 0, creditCents: totalCostCents },
            ],
        status: 'posted',
        accounts,
        periods,
        existingJournalCount: existingJournals.length,
      });
      journalId = journal.id;
    }

    batch.update(doc(db, 'organizations', orgDocId, 'inventoryItems', String(item.id)), {
      quantityOnHand: Math.trunc(nextQty),
      unitCostCents: Math.trunc(nextUnitCost),
    });

    const movementId = nextNumericId();
    const mvData = {
      id: movementId,
      organizationId: Math.trunc(orgId),
      itemId: item.id,
      movementType,
      quantityDelta: Math.trunc(delta),
      unitCostCents: Math.trunc(effectiveUnitCost),
      totalCostCents: Math.trunc(totalCostCents),
      movementDate,
      notes: String(body?.notes || '').trim(),
      journalId,
      createdAt: serverTimestamp(),
    };
    batch.set(doc(db, 'organizations', orgDocId, 'inventoryMovements', String(movementId)), mvData);

    await wrapFs(OperationType.UPDATE, itemPath, () => batch.commit());
    return {
      item: { ...item, quantityOnHand: nextQty, unitCostCents: nextUnitCost },
      movement: { ...mvData, createdAt: new Date().toISOString() },
    };
  },

  getTaxation: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const [configs, filings, tb] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'taxConfigs'),
      fetchOrgSubcollection<any>(orgDocId, 'taxFilings'),
      computeTrialBalanceForOrg(orgDocId),
    ]);
    configs.sort((a, b) => a.id - b.id);
    filings.sort((a, b) => String(b.endDate).localeCompare(String(a.endDate)));

    const byCode = new Map(tb.rows.map((r) => [r.code, r]));
    const gstOutputCents = byCode.get('2100')?.closingCreditCents || 0;
    const gstInputCents = byCode.get('1300')?.closingDebitCents || 0;
    const payePayableCents = byCode.get('2200')?.closingCreditCents || 0;
    const netGstEstimatedCents = gstOutputCents - gstInputCents;

    return {
      configs,
      filings,
      liveEstimates: {
        gstOutputCents,
        gstInputCents,
        netGstEstimatedCents,
        payePayableCents,
      },
    };
  },

  saveTaxConfig: async (orgId: number, body: any) => {
    const { orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const configId = body?.id ? Number(body.id) : null;
    if (configId) {
      const cfgPath = `organizations/${orgDocId}/taxConfigs/${configId}`;
      await wrapFs(OperationType.UPDATE, cfgPath, () =>
        updateDoc(doc(db, 'organizations', orgDocId, 'taxConfigs', String(configId)), {
          rateBps: Math.max(0, Math.round(Number(body?.ratePercent || 0) * 100)),
          isActive: Boolean(body?.isActive),
          notes: String(body?.notes || '').trim(),
        })
      );
      const snap = await wrapFs(OperationType.GET, cfgPath, () =>
        getDoc(doc(db, 'organizations', orgDocId, 'taxConfigs', String(configId)))
      );
      return { config: serializeSnap(snap) };
    }

    const newId = nextNumericId();
    const data = {
      id: newId,
      organizationId: Math.trunc(orgId),
      taxType: String(body?.taxType || 'custom'),
      name: String(body?.name || 'Custom Tax Rule').trim(),
      rateBps: Math.max(0, Math.round(Number(body?.ratePercent || 0) * 100)),
      thresholdCents: 0,
      authority: String(body?.authority || 'IRC Papua New Guinea').trim(),
      isActive: true,
      notes: String(body?.notes || '').trim(),
      createdAt: serverTimestamp(),
    };
    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/taxConfigs/${newId}`, () =>
      setDoc(doc(db, 'organizations', orgDocId, 'taxConfigs', String(newId)), data)
    );
    return { config: { ...data, createdAt: new Date().toISOString() } };
  },

  createTaxFiling: async (orgId: number, body: any) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const startDate = normalizeDateStr(body?.startDate || `${new Date().getUTCFullYear()}-01-01`);
    const endDate = normalizeDateStr(body?.endDate);
    const tb = await computeTrialBalanceForOrg(orgDocId, { startDate, endDate });
    const byCode = new Map(tb.rows.map((r) => [r.code, r]));
    const outputTaxCents = byCode.get('2100')?.periodCreditCents || 0;
    const inputTaxCents = byCode.get('1300')?.periodDebitCents || 0;
    const estimatedLiabilityCents = outputTaxCents - inputTaxCents;
    const approved = Boolean(body?.approveReturn);

    const filingId = nextNumericId();
    const status = approved ? 'approved_for_filing' : 'estimated';
    const filingData = {
      id: filingId,
      organizationId: Math.trunc(orgId),
      taxType: String(body?.taxType || 'gst'),
      periodLabel: String(body?.periodLabel || `${startDate} to ${endDate}`),
      startDate,
      endDate,
      outputTaxCents: Math.trunc(outputTaxCents),
      inputTaxCents: Math.trunc(inputTaxCents),
      estimatedLiabilityCents: Math.trunc(estimatedLiabilityCents),
      assessedLiabilityCents: approved ? Math.trunc(estimatedLiabilityCents) : 0,
      status,
      approvedByUserId: approved ? Math.trunc(dbUser.id) : null,
      createdAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgDocId, 'taxFilings', String(filingId)), filingData);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'tax_filing',
      entityId: String(filingId),
      action: approved ? 'tax_return_approved' : 'tax_estimate_created',
      requestedByUserId: dbUser.id,
      approvedByUserId: approved ? dbUser.id : null,
      afterJson: { estimatedLiabilityCents, status },
      outcome: approved ? 'Tax return approved by authorized user' : 'Estimated tax return prepared',
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/taxFilings/${filingId}`, () => batch.commit());
    return { filing: { ...filingData, createdAt: new Date().toISOString() } };
  },

  getBudgets: async (orgId: number, fiscalYearInput?: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const fiscalYear = Number(fiscalYearInput) || new Date().getUTCFullYear();
    const [allBudgets, tb, invRows] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'budgets'),
      computeTrialBalanceForOrg(orgDocId, {
        startDate: `${fiscalYear}-01-01`,
        endDate: `${fiscalYear}-12-31`,
      }),
      fetchOrgSubcollection<any>(orgDocId, 'invoices'),
    ]);

    const rows = allBudgets.filter((b) => b.fiscalYear === fiscalYear);
    const statements = computeFinancialStatementsFromTb(tb);
    const arAgeing = computeAgeingReportFromInvoices(invRows, 'sales');
    const apAgeing = computeAgeingReportFromInvoices(invRows, 'purchase');
    const forecast = buildForecastFromStatements(statements, arAgeing, apAgeing);

    return { budgets: rows, statements, forecast };
  },

  saveBudget: async (orgId: number, body: any) => {
    const { orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const accountId = Math.trunc(Number(body?.accountId));
    const fiscalYear = Math.trunc(Number(body?.fiscalYear) || new Date().getUTCFullYear());
    const monthIndex = Math.min(12, Math.max(1, Math.trunc(Number(body?.monthIndex) || 1)));
    const budgetCents = Math.max(0, amountToCents(body?.amount || 0));
    const name = String(body?.name || `FY ${fiscalYear} Budget`).trim();
    const department = String(body?.department || 'General').trim();

    if (!Number.isInteger(accountId) || accountId <= 0) {
      throw new Error('Valid account selection is required.');
    }

    const budgetId = nextNumericId();
    const data = {
      id: budgetId,
      organizationId: Math.trunc(orgId),
      name,
      fiscalYear,
      periodType: 'monthly',
      department,
      accountId,
      monthIndex,
      budgetCents: Math.trunc(budgetCents),
      createdAt: serverTimestamp(),
    };

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/budgets/${budgetId}`, () =>
      setDoc(doc(db, 'organizations', orgDocId, 'budgets', String(budgetId)), data)
    );
    return { budget: { ...data, createdAt: new Date().toISOString() } };
  },

  getDocuments: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const rows = await fetchOrgSubcollection<any>(orgDocId, 'documents');
    rows.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return { documents: rows };
  },

  extractDocumentFields: async (
    orgId: number,
    body: {
      fileName: string;
      mimeType: string;
      fileBase64: string;
    }
  ): Promise<{
    extractedDataJson: Record<string, any>;
    extractionStatus: 'extracted' | 'error';
  }> => {
    const { orgDocId, org } = await getOrgAccess(orgId, WRITE_ROLES);
    const fileName = String(body?.fileName || 'Document').trim();
    const mimeType = String(body?.mimeType || 'application/pdf').trim();
    const fileBase64 = typeof body?.fileBase64 === 'string' ? body.fileBase64 : '';

    if (!fileBase64) {
      return { extractedDataJson: {}, extractionStatus: 'error' };
    }

    try {
      const coa = await fetchOrgSubcollection<Account>(orgDocId, 'accounts');
      const aiRes = await callServerAi<{ extractedDataJson: Record<string, any> }>('/ai/extract-document', {
        fileName,
        mimeType,
        fileBase64,
        currency: org.currency,
        chartOfAccounts: coa.map((a) => ({
          id: a.id,
          code: a.code,
          name: a.name,
          accountType: a.accountType,
        })),
      });
      return {
        extractedDataJson: aiRes?.extractedDataJson || {},
        extractionStatus: 'extracted',
      };
    } catch (aiErr: any) {
      return {
        extractionStatus: 'error',
        extractedDataJson: { extractionError: aiErr?.message || 'Document extraction failed.' },
      };
    }
  },

  registerDocument: async (
    orgId: number,
    body: {
      title: string;
      fileName: string;
      docCategory: string;
      fiscalYear?: string;
      mimeType: string;
      sizeBytes?: number;
      driveFileId?: string;
      driveFolderId?: string;
      driveWebViewLink?: string;
      fileBase64?: string;
      extractedDataJson?: Record<string, any>;
      extractionStatus?: 'pending' | 'extracted' | 'error';
    }
  ) => {
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, WRITE_ROLES);
    const title = String(body?.title || body?.fileName || 'Document').trim();
    const fileName = String(body?.fileName || title).trim();
    const docCategory = String(body?.docCategory || 'Supporting Documents').trim();
    const fiscalYear = String(body?.fiscalYear || '2026').trim();
    const mimeType = String(body?.mimeType || 'application/pdf').trim();
    const sizeBytes = Math.max(0, Math.trunc(Number(body?.sizeBytes) || 0));
    const driveFileId = String(body?.driveFileId || '').trim();
    const driveFolderId = String(body?.driveFolderId || '').trim();
    const driveWebViewLink = String(body?.driveWebViewLink || '').trim();
    const fileBase64 = typeof body?.fileBase64 === 'string' ? body.fileBase64 : '';

    let extractedDataJson: Record<string, any> = body?.extractedDataJson || {};
    let extractionStatus: 'pending' | 'extracted' | 'error' = body?.extractionStatus || 'pending';

    if (!body?.extractionStatus && fileBase64) {
      try {
        const coa = await fetchOrgSubcollection<Account>(orgDocId, 'accounts');
        const aiRes = await callServerAi<{ extractedDataJson: Record<string, any> }>('/ai/extract-document', {
          fileName,
          mimeType,
          fileBase64,
          currency: org.currency,
          chartOfAccounts: coa.map((a) => ({
            id: a.id,
            code: a.code,
            name: a.name,
            accountType: a.accountType,
          })),
        });
        extractedDataJson = aiRes?.extractedDataJson || {};
        extractionStatus = 'extracted';
      } catch (aiErr: any) {
        extractionStatus = 'error';
        extractedDataJson = { extractionError: aiErr?.message || 'Document extraction failed.' };
      }
    }

    const docId = nextNumericId();
    const docData = {
      id: docId,
      organizationId: Math.trunc(orgId),
      title,
      docCategory,
      fiscalYear,
      fileName,
      mimeType,
      sizeBytes,
      driveFileId,
      driveFolderId,
      driveWebViewLink,
      extractionStatus,
      extractedDataJson,
      uploadedByUserId: Math.trunc(dbUser.id),
      createdAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgDocId, 'documents', String(docId)), docData);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'document',
      entityId: String(docId),
      action: 'document_registered',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { fileName, docCategory, driveFileId, extractionStatus },
      outcome: driveFileId ? 'Saved to Google Drive and Firestore' : 'Saved metadata to Firestore',
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/documents/${docId}`, () => batch.commit());
    return { document: { ...docData, createdAt: new Date().toISOString() } };
  },

  getAiConversations: async (orgId: number) => {
    const { uid, orgDocId } = await getOrgAccess(orgId);
    const convPath = `organizations/${orgDocId}/aiConversations`;
    const snap = await wrapFs(OperationType.LIST, convPath, () =>
      getDocs(query(collection(db, 'organizations', orgDocId, 'aiConversations'), where('userUid', '==', uid)))
    );
    const conversations = snap.docs
      .map((d) => serializeSnap<any>(d))
      .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
    return { conversations };
  },

  sendAiChat: async (
    orgId: number,
    body: {
      question: string;
      conversationId?: number | null;
      driveAiContext?: DriveAiFolderReadResult | null;
    }
  ) => {
    const { uid, dbUser, orgDocId, org } = await getOrgAccess(orgId);
    const question = String(body?.question || '').trim();
    const conversationId = body?.conversationId ? Number(body.conversationId) : null;
    if (!question) {
      throw new Error('Please enter a financial question.');
    }

    const [
      tb,
      invRows,
      journals,
      configs,
      budgetRows,
      cloudDocs,
      bankAccounts,
      bankTxs,
      employees,
      payrollRuns,
      fixedAssets,
      liabilities,
      inventoryItems,
      contacts,
      existingConvsSnap,
    ] = await Promise.all([
      computeTrialBalanceForOrg(orgDocId),
      fetchOrgSubcollection<any>(orgDocId, 'invoices'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
      fetchOrgSubcollection<any>(orgDocId, 'taxConfigs'),
      fetchOrgSubcollection<any>(orgDocId, 'budgets'),
      fetchOrgSubcollection<any>(orgDocId, 'documents'),
      fetchOrgSubcollection<any>(orgDocId, 'bankAccounts'),
      fetchOrgSubcollection<any>(orgDocId, 'bankTransactions'),
      fetchOrgSubcollection<any>(orgDocId, 'employees'),
      fetchOrgSubcollection<any>(orgDocId, 'payrollRuns'),
      fetchOrgSubcollection<any>(orgDocId, 'fixedAssets'),
      fetchOrgSubcollection<any>(orgDocId, 'liabilities'),
      fetchOrgSubcollection<any>(orgDocId, 'inventoryItems'),
      fetchOrgSubcollection<any>(orgDocId, 'contacts'),
      wrapFs(OperationType.LIST, `organizations/${orgDocId}/aiConversations`, () =>
        getDocs(query(collection(db, 'organizations', orgDocId, 'aiConversations'), where('userUid', '==', uid), limit(2)))
      ),
    ]);

    const statements = computeFinancialStatementsFromTb(tb);
    const arAgeing = computeAgeingReportFromInvoices(invRows, 'sales');
    const apAgeing = computeAgeingReportFromInvoices(invRows, 'purchase');
    const recentJournals = [...journals]
      .sort((a, b) => {
        const cmp = String(b.entryDate).localeCompare(String(a.entryDate));
        return cmp !== 0 ? cmp : b.id - a.id;
      })
      .slice(0, 20);

    let existingConv: any = null;
    if (conversationId) {
      const convPath = `organizations/${orgDocId}/aiConversations/${conversationId}`;
      const convSnap = await wrapFs(OperationType.GET, convPath, () =>
        getDoc(doc(db, 'organizations', orgDocId, 'aiConversations', String(conversationId)))
      );
      if (convSnap.exists()) {
        const data = serializeSnap<any>(convSnap);
        if (data.userUid === uid) {
          existingConv = data;
        }
      }
    }

    const priorMsgs: Array<{ role: 'user' | 'assistant'; content: string; createdAt: string; draftAction?: Record<string, any> }> =
      existingConv?.messagesJson || [];

    const isFirstConversation = !existingConv && existingConvsSnap.empty;

    const rentKeywords = /rent|lease|tenant|tenancy|property/i;
    const rentalInvoices = invRows.filter(
      (i) =>
        i.direction === 'sales' &&
        (rentKeywords.test(String(i.notes || '')) ||
          rentKeywords.test(String(i.invoiceNumber || '')) ||
          rentKeywords.test(String(i.contactName || '')) ||
          (Array.isArray(i.lines) && i.lines.some((l: any) => rentKeywords.test(String(l.description || '')))))
    );
    const rentalCollectedCents = rentalInvoices.reduce((sum, i) => sum + Number(i.paidCents || 0), 0);
    const rentalBilledCents = rentalInvoices.reduce((sum, i) => sum + Number(i.totalCents || 0), 0);

    const aiRes = await callServerAi<{ reply: any }>('/ai/chat', {
      organizationName: org.name,
      currency: org.currency,
      accountingBasis: org.accountingBasis,
      country: org.country,
      businessTypes: org.businessTypes || [],
      industrySummary: org.industrySummary || formatIndustrySummary(org.businessTypes),
      organizationProfile: {
        id: org.id,
        name: org.name,
        legalName: org.legalName,
        tinNumber: org.tinNumber,
        gstRegistered: org.gstRegistered,
        country: org.country,
        currency: org.currency,
        accountingBasis: org.accountingBasis,
        fiscalYearStartMonth: org.fiscalYearStartMonth,
        subscriptionPlan: org.subscriptionPlan,
        driveConnectedEmail: org.driveConnectedEmail,
      },
      isFirstConversation,
      question,
      history: priorMsgs.map((m) => ({ role: m.role, content: m.content })),
      driveAiContext: body?.driveAiContext
        ? {
            connected: body.driveAiContext.connected,
            folderUrl: body.driveAiContext.folderUrl,
            folderNames: body.driveAiContext.folderNames,
            fetchedAt: body.driveAiContext.fetchedAt,
            workspaceFiles: (body.driveAiContext.workspaceFiles || []).slice(0, 20),
            files: (body.driveAiContext.files || []).slice(0, 15),
          }
        : null,
      financialContext: {
        trialBalance: tb,
        statements,
        arAgeing,
        apAgeing,
        recentJournals,
        taxConfigs: configs,
        budgetsCount: budgetRows.length,
        budgets: budgetRows.slice(0, 40),
        cloudDocuments: cloudDocs.slice(0, 25).map((d) => ({
          id: d.id,
          fileName: d.fileName,
          docCategory: d.docCategory,
          fiscalYear: d.fiscalYear,
          extractionStatus: d.extractionStatus,
          extractedDataJson: d.extractedDataJson,
          driveWebViewLink: d.driveWebViewLink,
        })),
        operationsSummary: {
          contactsCount: contacts.length,
          contactsSample: contacts.slice(0, 25).map((c) => ({
            name: c.name,
            contactType: c.contactType,
            email: c.email,
            phone: c.phone,
          })),
          rentalSummary: {
            rentalInvoicesCount: rentalInvoices.length,
            rentalBilled: rentalBilledCents / 100,
            rentalCollected: rentalCollectedCents / 100,
          },
          openInvoicesCount: invRows.filter((i) => !['paid', 'void'].includes(i.status)).length,
          recentInvoices: invRows.slice(0, 20).map((i) => ({
            invoiceNumber: i.invoiceNumber,
            direction: i.direction,
            contactName: i.contactName,
            issueDate: i.issueDate,
            dueDate: i.dueDate,
            status: i.status,
            total: Number(i.totalCents || 0) / 100,
            paid: Number(i.paidCents || 0) / 100,
          })),
          bankAccountsCount: bankAccounts.length,
          unmatchedBankTransactionsCount: bankTxs.filter((t) => t.status === 'unmatched').length,
          activeEmployeesCount: employees.filter((e) => e.status === 'active').length,
          latestPayrollRun: payrollRuns[0]
            ? {
                payDate: payrollRuns[0].payDate,
                totalGross: Number(payrollRuns[0].totalGrossCents || 0) / 100,
                totalPaye: Number(payrollRuns[0].totalPayeCents || 0) / 100,
                totalNet: Number(payrollRuns[0].totalNetCents || 0) / 100,
                status: payrollRuns[0].status,
              }
            : null,
          activeAssetsCount: fixedAssets.filter((a) => a.status === 'active').length,
          activeLoansCount: liabilities.filter((l) => l.status === 'active').length,
          inventoryItems: inventoryItems.slice(0, 25).map((it) => ({
            sku: it.sku,
            name: it.name,
            quantityOnHand: it.quantityOnHand,
            unitCost: Number(it.unitCostCents || 0) / 100,
            sellingPrice: Number(it.sellingPriceCents || 0) / 100,
          })),
        },
      },
    });
    const aiResult = aiRes.reply;

    const nowIso = new Date().toISOString();
    const nextMsgs = [
      ...priorMsgs,
      { role: 'user' as const, content: question, createdAt: nowIso },
      {
        role: 'assistant' as const,
        content: String(aiResult.answerMarkdown || 'No response generated.'),
        createdAt: nowIso,
        ...(aiResult.hasDraftJournal && aiResult.draftJournal
          ? { draftAction: { ...aiResult.draftJournal, classificationTag: aiResult.classificationTag } }
          : {}),
      },
    ];

    let savedConv: any;
    if (existingConv) {
      const convPath = `organizations/${orgDocId}/aiConversations/${existingConv.id}`;
      await wrapFs(OperationType.UPDATE, convPath, () =>
        updateDoc(doc(db, 'organizations', orgDocId, 'aiConversations', String(existingConv.id)), {
          messagesJson: nextMsgs,
          updatedAt: serverTimestamp(),
        })
      );
      savedConv = { ...existingConv, messagesJson: nextMsgs, updatedAt: nowIso };
    } else {
      const newConvId = nextNumericId();
      const convPath = `organizations/${orgDocId}/aiConversations/${newConvId}`;
      const newConv = {
        id: newConvId,
        organizationId: Math.trunc(orgId),
        userId: Math.trunc(dbUser.id),
        userUid: uid,
        title: question.slice(0, 80),
        messagesJson: nextMsgs,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await wrapFs(OperationType.CREATE, convPath, () =>
        setDoc(doc(db, 'organizations', orgDocId, 'aiConversations', String(newConvId)), newConv)
      );
      savedConv = { ...newConv, createdAt: nowIso, updatedAt: nowIso };
    }

    return { conversation: savedConv, reply: aiResult };
  },

  getAuditLogs: async (orgId: number) => {
    const { orgDocId } = await getOrgAccess(orgId);
    const path = `organizations/${orgDocId}/auditLogs`;
    const snap = await wrapFs(OperationType.LIST, path, () =>
      getDocs(query(collection(db, 'organizations', orgDocId, 'auditLogs'), orderBy('id', 'desc'), limit(150)))
    );
    return { logs: snap.docs.map((d) => serializeSnap(d)) };
  },
};
