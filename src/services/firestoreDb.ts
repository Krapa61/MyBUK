import {
  collection,
  deleteDoc,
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
  reconnectFirestore,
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
  getIndustryIds,
  getIndustryProfiles,
  type IndustryAccountTemplate,
  type IndustryId,
} from '../lib/industryProfiles';
import {
  buildBusinessProfile,
  getActiveCapabilities,
} from '../lib/businessIntelligence';
import {
  computeRentalDashboard,
  getPendingReminders,
  type RentalInvoice,
  type RentalLease,
  type RentalUnit,
} from '../lib/rentalPure';
import {
  buildDefaultComplianceTemplates,
  computeBusinessManagerPulse,
  computeEffectiveComplianceStatus,
  type BusinessTask,
  type ComplianceCategory,
  type ComplianceFrequency,
  type ComplianceItem,
  type ComplianceStatus,
  type TaskCategory,
  type TaskPriority,
  type TaskStatus,
} from '../lib/businessManagerPure';
import {
  addDaysToIsoDate,
  calculateInvoiceLines,
  nextSequenceNumber,
  type TaxMode,
} from '../lib/invoicingPure';
import type {
  Account,
  AgeingReport,
  AiScreenContext,
  FinancialStatementsReport,
  MyBukUser,
  Organization,
  OrgRole,
  SubscriptionPlan,
  TrialBalanceReport,
} from './mybukApi';
import type {
  DriveAiFolderReadResult,
  InboxEmailMessage,
} from '../lib/workspaceClient';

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

function normalizeOrgTin(orgData: Record<string, any> | null | undefined): string {
  return String(
    orgData?.tinNumber ??
    orgData?.ircTin ??
    orgData?.taxTinNumber ??
    orgData?.tin ??
    ''
  ).trim();
}

function isTransientOfflineError(error: unknown): boolean {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const msg =
    error instanceof Error
      ? error.message.toLowerCase()
      : String(error || '').toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore backend')
  );
}

async function wrapFs<T>(op: OperationType, path: string, fn: () => Promise<T>): Promise<T> {
  const isRead = op === OperationType.GET || op === OperationType.LIST;
  const retryDelaysMs = isRead ? [500, 1200] : [];

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt < retryDelaysMs.length && isTransientOfflineError(error)) {
        await reconnectFirestore();
        await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
        continue;
      }
      handleFirestoreError(error, op, path);
    }
  }
  throw new Error('Unexpected Firestore operation state.');
}

function requireSignedInAuthUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Unauthorized: Please sign in with Google first.');
  }
  return user;
}

async function waitForApiHealthReady(maxWaitMs = 9000): Promise<{
  ready: boolean;
  hint: string;
}> {
  const deadline = Date.now() + maxWaitMs;
  let lastHint = 'health=unreachable';

  while (Date.now() < deadline) {
    try {
      const hRes = await fetch('/api/health', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const hCt = (hRes.headers.get('content-type') || '').toLowerCase();
      if (hRes.ok && hCt.includes('application/json')) {
        return { ready: true, hint: 'health=json' };
      }
      lastHint = `health=${hRes.status}/${hCt || 'non-json'}`;
    } catch {
      lastHint = 'health=unreachable';
    }
    await new Promise((r) => setTimeout(r, 600));
  }

  return { ready: false, hint: lastHint };
}

async function callServerAi<T>(path: string, body: unknown): Promise<T> {
  const execute = async (forceRefresh: boolean) => {
    const token = await getCurrentIdToken(forceRefresh);
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return fetch(`/api${path}`, {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      headers,
      body: JSON.stringify(body),
    });
  };

  let res: Response | null = null;
  let rawText = '';
  let json: unknown = null;
  let hasParsedJson = false;
  let lastFetchError: unknown = null;
  let lastHealthHint = '';
  const maxAttempts = 5;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      res = await execute(false);
      if (res.status === 401) {
        const refreshed = await getCurrentIdToken(true);
        if (refreshed) {
          res = await execute(true);
        }
      }

      rawText = await res.text();
      try {
        json = rawText ? JSON.parse(rawText) : null;
        hasParsedJson = true;
        const parsedObj =
          json && typeof json === 'object' && !Array.isArray(json)
            ? (json as Record<string, unknown>)
            : null;
        if (
          !res.ok &&
          parsedObj?.upstreamStatus === 503 &&
          attempt === 0
        ) {
          await new Promise((r) => setTimeout(r, 2500));
          continue;
        }
        break;
      } catch {
        hasParsedJson = false;
      }

      const contentType = (res.headers.get('content-type') || 'unknown').split(';')[0].trim();
      const titleMatch = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = titleMatch ? titleMatch[1].trim() : '';
      const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

      if (res.status === 413) {
        throw new Error('The attached documents are too large for one AI request (HTTP 413).');
      }
      if (res.redirected || /accounts\.google\.com|sign in/i.test(`${title} ${snippet} ${res.url}`)) {
        throw new Error(
          `Preview authentication session refreshed (${res.status}). Please reload the page and try again.`
        );
      }

      const isStartingPage =
        /starting server|loading|please wait/i.test(`${title} ${snippet}`) ||
        contentType.toLowerCase().includes('text/html');
      const isTransientStatus =
        res.status === 502 || res.status === 503 || res.status === 504;

      if ((isStartingPage || isTransientStatus) && attempt < maxAttempts - 1) {
        const health = await waitForApiHealthReady(7500);
        lastHealthHint = health.hint;
        if (health.ready) {
          await new Promise((r) => setTimeout(r, 350));
        } else {
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
        }
        continue;
      }

      break;
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('HTTP 413') ||
          err.message.includes('Preview authentication session refreshed'))
      ) {
        throw err;
      }
      lastFetchError = err;
      if (attempt < maxAttempts - 1) {
        await waitForApiHealthReady(4000);
        continue;
      }
      throw err instanceof Error
        ? err
        : new Error('Unable to reach the MyBUK AI server. Please try again.');
    }
  }

  if (!res) {
    throw lastFetchError instanceof Error
      ? lastFetchError
      : new Error('Unable to reach the MyBUK AI server. Please try again.');
  }

  if (!hasParsedJson) {
    const contentType = (res.headers.get('content-type') || 'unknown').split(';')[0].trim();
    const titleMatch = rawText.match(/<title[^>]*>([^<]+)<\/title>/i);
    const title = titleMatch ? titleMatch[1].trim() : '';
    const snippet = rawText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(
        `The MyBUK AI server was briefly unavailable or restarting (HTTP ${res.status}). Please retry in a moment.`
      );
    }

    let healthHint = lastHealthHint;
    if (!healthHint) {
      try {
        const hRes = await fetch('/api/health', {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: { Accept: 'application/json' },
        });
        const hCt = (hRes.headers.get('content-type') || '').toLowerCase();
        healthHint = hCt.includes('application/json')
          ? 'health=json'
          : `health=${hRes.status}/${hCt || 'non-json'}`;
      } catch {
        healthHint = 'health=unreachable';
      }
    }

    if (/starting server/i.test(title)) {
      throw new Error(
        'The MyBUK AI server was still starting up. Please click Retry now that the server is ready.'
      );
    }
    if (/MyBUK/i.test(title) && healthHint !== 'health=json') {
      throw new Error(
        `The MyBUK API backend is not responding on /api (received app HTML on HTTP ${res.status}, ${healthHint}). Please restart or reopen the app server.`
      );
    }

    throw new Error(
      `The MyBUK AI server returned a non-JSON response (HTTP ${res.status}, ${contentType}, ${healthHint}${title ? `, title: "${title}"` : snippet ? `, body: "${snippet}"` : ''}).`
    );
  }

  if (!json || typeof json !== 'object' || Array.isArray(json)) {
    throw new Error('The MyBUK AI server returned an invalid response. Please try again.');
  }
  const payload = json as Record<string, unknown>;
  if (!res.ok) {
    let rawErr: unknown = payload.error;
    if (rawErr && typeof rawErr === 'object' && !Array.isArray(rawErr)) {
      rawErr = (rawErr as Record<string, unknown>).message;
    }
    if (typeof rawErr === 'string' && rawErr.trim().startsWith('{')) {
      try {
        const inner: unknown = JSON.parse(rawErr);
        if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
          const innerObject = inner as Record<string, unknown>;
          const nestedError = innerObject.error;
          const nestedMessage =
            nestedError && typeof nestedError === 'object' && !Array.isArray(nestedError)
              ? (nestedError as Record<string, unknown>).message
              : undefined;
          rawErr =
            (typeof nestedMessage === 'string' && nestedMessage) ||
            (typeof innerObject.message === 'string' && innerObject.message) ||
            rawErr;
        }
      } catch {
        // Keep rawErr
      }
    }
    throw new Error(
      (typeof rawErr === 'string' && rawErr) || `AI request failed (${res.status})`
    );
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
  const email = (
    fbUser.email ||
    fbUser.providerData?.find((p) => p?.email)?.email ||
    ''
  )
    .trim()
    .toLowerCase();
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
  const resolvedDisplayName = String(existing.displayName || displayName || 'MyBUK User').trim();
  if (
    existing.email !== email ||
    !existing.displayName ||
    existing.photoUrl !== photoUrl ||
    existing.emailVerified !== emailVerified
  ) {
    await wrapFs(OperationType.UPDATE, userPath, () =>
      updateDoc(userRef, {
        email,
        displayName: resolvedDisplayName,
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
      displayName: resolvedDisplayName,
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
      tinNumber: normalizeOrgTin(orgData),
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

async function getOwnedAiConversation(orgDocId: string, uid: string, conversationId: number) {
  if (!Number.isSafeInteger(conversationId) || conversationId <= 0) {
    throw new Error('Invalid AI conversation ID.');
  }

  const path = `organizations/${orgDocId}/aiConversations/${conversationId}`;
  const snap = await wrapFs(OperationType.GET, path, () =>
    getDoc(doc(db, 'organizations', orgDocId, 'aiConversations', String(conversationId)))
  );
  if (!snap.exists()) {
    throw new Error('AI conversation not found.');
  }

  const conversation = serializeSnap<any>(snap);
  if (conversation.userUid !== uid) {
    throw new Error('Forbidden: You do not have access to this AI conversation.');
  }

  return { conversation, ref: snap.ref, path };
}

function normalizeAiScreenContext(value: unknown): AiScreenContext | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const context = value as Record<string, unknown>;
  const moduleId = typeof context.moduleId === 'string' ? context.moduleId.trim() : '';
  const moduleLabel = typeof context.moduleLabel === 'string' ? context.moduleLabel.trim() : '';
  const viewId = typeof context.viewId === 'string' ? context.viewId.trim() : '';
  const viewLabel = typeof context.viewLabel === 'string' ? context.viewLabel.trim() : '';
  if (!moduleId || !moduleLabel) return null;

  const normalizeDate = (candidate: unknown) => {
    if (typeof candidate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(candidate)) {
      return '';
    }
    const date = new Date(`${candidate}T00:00:00.000Z`);
    return Number.isNaN(date.valueOf()) || date.toISOString().slice(0, 10) !== candidate
      ? ''
      : candidate;
  };
  const startDate = normalizeDate(context.startDate);
  const endDate = normalizeDate(context.endDate);
  const validRange = Boolean(startDate && endDate && startDate <= endDate);
  return {
    moduleId: moduleId.slice(0, 40),
    moduleLabel: moduleLabel.slice(0, 80),
    startDate: validRange ? startDate : '',
    endDate: validRange ? endDate : '',
    ...(viewId ? { viewId: viewId.slice(0, 40) } : {}),
    ...(viewLabel ? { viewLabel: viewLabel.slice(0, 80) } : {}),
  };
}

function getPreviousComparableDateRange(range: { startDate: string; endDate: string }) {
  const startMs = new Date(`${range.startDate}T00:00:00.000Z`).getTime();
  const endMs = new Date(`${range.endDate}T00:00:00.000Z`).getTime();
  const days = Math.floor((endMs - startMs) / 86400000) + 1;
  const previousEnd = new Date(startMs - 86400000);
  const previousStart = new Date(previousEnd.getTime() - (days - 1) * 86400000);

  return {
    startDate: previousStart.toISOString().slice(0, 10),
    endDate: previousEnd.toISOString().slice(0, 10),
  };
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
          let normalizedOrgData = orgData;
          if (!String(orgData.driveConnectedEmail || '').trim() && dbUser.email) {
            const registeredEmail = dbUser.email.trim().toLowerCase();
            try {
              await wrapFs(OperationType.UPDATE, `organizations/${orgDocId}`, () =>
                updateDoc(doc(db, 'organizations', orgDocId), {
                  driveConnectedEmail: registeredEmail,
                  updatedAt: serverTimestamp(),
                })
              );
              normalizedOrgData = {
                ...orgData,
                driveConnectedEmail: registeredEmail,
              };
            } catch {
              // Keep the signed-in email available to Jasper even if the org backfill write is denied.
              normalizedOrgData = {
                ...orgData,
                driveConnectedEmail: registeredEmail,
              };
            }
          }
          orgList.push({
            ...normalizedOrgData,
            tinNumber: normalizeOrgTin(normalizedOrgData),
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

  updateUserProfile: async (body: { displayName: string }): Promise<{ user: MyBukUser }> => {
    const fbUser = requireSignedInAuthUser();
    const trimmedName = String(body?.displayName || '').trim().slice(0, 200);
    if (!trimmedName) {
      throw new Error('Account name is required.');
    }
    const userPath = `users/${fbUser.uid}`;
    const userRef = doc(db, 'users', fbUser.uid);
    const existingSnap = await wrapFs(OperationType.GET, userPath, () => getDoc(userRef));
    const existing = existingSnap.exists() ? serializeSnap<any>(existingSnap) : null;
    await wrapFs(OperationType.UPDATE, userPath, () =>
      updateDoc(userRef, {
        displayName: trimmedName,
        updatedAt: serverTimestamp(),
      })
    );
    return {
      user: {
        id: Number(existing?.id || 0),
        uid: fbUser.uid,
        email: String(existing?.email || fbUser.email || '').trim().toLowerCase(),
        displayName: trimmedName,
        photoUrl: String(existing?.photoUrl || fbUser.photoURL || ''),
      },
    };
  },

  createOrg: async (body: {
    name: string;
    legalName?: string;
    tinNumber?: string;
    entityType?: 'business' | 'company';
    gstRegistered?: boolean;
    country?: string;
    currency?: string;
    industry?: IndustryId;
    industries?: IndustryId[];
    accountingBasis?: 'accrual' | 'cash';
    fiscalYearStartMonth?: number;
    subscriptionPlan?: string;
    incorporationDate?: string;
    renewalDate?: string;
  }): Promise<{ organization: Organization }> => {
    const { uid, dbUser } = await ensureSyncedUser();
    const name = String(body?.name || '').trim();
    if (!name) {
      throw new Error('Business name is required.');
    }
    const industries = getIndustryIds(body?.industries, body?.industry);
    if (!industries.length) {
      throw new Error('Please select a valid business industry.');
    }

    const industry = industries[0];
    const industryProfiles = getIndustryProfiles(industries);
    const industryAccounts = new Map<string, IndustryAccountTemplate>();
    for (const profile of industryProfiles) {
      for (const account of profile.accounts) {
        if (!industryAccounts.has(account.code)) industryAccounts.set(account.code, account);
      }
    }
    const legalName = String(body?.legalName || name).trim();
    const tinNumber = String(body?.tinNumber || '').trim();
    const entityType = body?.entityType === 'company' ? 'company' : 'business';
    const gstRegistered = Boolean(body?.gstRegistered);
    const country = String(body?.country || 'Papua New Guinea').trim();
    const currency = (String(body?.currency || 'PGK').trim().toUpperCase() || 'PGK').slice(0, 3);
    const accountingBasis = body?.accountingBasis === 'cash' ? 'cash' : 'accrual';
    const fiscalYearStartMonth = Math.min(12, Math.max(1, Math.trunc(Number(body?.fiscalYearStartMonth) || 1)));
    const planKey = String(body?.subscriptionPlan || 'starter');
    const subscriptionPlan = SUBSCRIPTION_PLANS[planKey] ? planKey : 'starter';
    const incorporationDate = /^\d{4}-\d{2}-\d{2}/.test(String(body?.incorporationDate || ''))
      ? String(body.incorporationDate).slice(0, 10)
      : '';
    const renewalDate = /^\d{4}-\d{2}-\d{2}/.test(String(body?.renewalDate || ''))
      ? String(body.renewalDate).slice(0, 10)
      : '';

    const orgId = nextNumericId();
    const orgDocId = String(orgId);
    const batch = writeBatch(db);

    const orgData = {
      id: orgId,
      name,
      legalName,
      tinNumber,
      entityType,
      gstRegistered,
      country,
      currency,
      industry,
      industries,
      accountingBasis,
      fiscalYearStartMonth,
      subscriptionPlan,
      subscriptionStatus: 'active',
      incorporationDate,
      renewalDate,
      driveRootFolderId: '',
      driveAiFolderId: '',
      driveConnectedEmail: dbUser.email.trim().toLowerCase(),
      ownerUid: uid,
      createdByUserId: Math.trunc(dbUser.id),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      ...(industries.length > 1 ? { industries } : {}),
    };

    batch.set(doc(db, 'organizations', orgDocId), orgData);

    if (renewalDate) {
      const renewalItemId = nextNumericId();
      batch.set(doc(db, 'organizations', orgDocId, 'complianceItems', String(renewalItemId)), {
        id: renewalItemId,
        organizationId: orgId,
        title: 'Company / Business Registration Renewal',
        authority: country === 'Papua New Guinea' ? 'Investment Promotion Authority (IPA)' : 'Corporate Registry',
        category: 'corporate',
        frequency: 'annual',
        dueDate: renewalDate,
        status: 'upcoming',
        referenceNumber: '',
        notes: 'Renewal date captured during business registration. Prepare renewal documents at least 30 days before expiry.',
        reminderEmail: dbUser.email.trim().toLowerCase(),
        reminderDays: 30,
        reminderSentAt: null,
        createdByUserId: Math.trunc(dbUser.id),
        completedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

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

    for (const acc of [...DEFAULT_COA_TEMPLATE, ...industryAccounts.values()]) {
      const accId = nextNumericId();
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

    for (const tax of buildDefaultTaxConfigs(orgId, gstRegistered)) {
      const taxId = nextNumericId();
      batch.set(doc(db, 'organizations', orgDocId, 'taxConfigs', String(taxId)), {
        id: taxId,
        ...tax,
        createdAt: serverTimestamp(),
      });
    }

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

    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'organization',
      entityId: orgDocId,
      action: 'organization_created',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { name, currency, country, industry, industries, accountingBasis, gstRegistered },
      outcome: 'Business initialized with Chart of Accounts, Tax Rules, and Accounting Periods',
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}`, () => batch.commit());

    return {
      organization: {
        id: orgId,
        name,
        legalName,
        tinNumber,
        entityType,
        gstRegistered,
        country,
        currency,
        industry,
        industries,
        accountingBasis,
        fiscalYearStartMonth,
        subscriptionPlan,
        subscriptionStatus: 'active',
        incorporationDate,
        renewalDate,
        driveRootFolderId: '',
        driveAiFolderId: '',
        driveConnectedEmail: dbUser.email.trim().toLowerCase(),
        memberRole: 'owner',
      },
    };
  },

  updateOrgSettings: async (orgId: number, body: Partial<Organization>): Promise<{ organization: Organization }> => {
    const { dbUser, orgDocId, role, org } = await getOrgAccess(orgId, ADMIN_ROLES);
    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    const auditPatch: Record<string, any> = {};
    const industryAccountsToSeed: IndustryAccountTemplate[] = [];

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
    for (const field of [
      'contactPhone',
      'contactEmail',
      'mailingAddress',
      'streetAddress',
      'poBox',
      'province',
      'city',
      'postalCode',
    ] as const) {
      if (typeof (body as any)?.[field] === 'string') {
        (patch as any)[field] = String((body as any)[field]).trim();
        (auditPatch as any)[field] = (patch as any)[field];
      }
    }
    if (body?.entityType === 'business' || body?.entityType === 'company') {
      patch.entityType = body.entityType;
      auditPatch.entityType = patch.entityType;
    }
    if (typeof body?.gstRegistered === 'boolean') {
      patch.gstRegistered = body.gstRegistered;
      auditPatch.gstRegistered = patch.gstRegistered;
    }
    if (body?.industries !== undefined || body?.industry !== undefined) {
      const industries = getIndustryIds(body.industries, body.industry);
      if (!industries.length) {
        throw new Error('Please select a valid business industry.');
      }
      patch.industry = industries[0];
      auditPatch.industry = industries[0];
      if (body.industries !== undefined) {
        patch.industries = industries;
        auditPatch.industries = industries;
      }
      const industryAccounts = new Map<string, IndustryAccountTemplate>();
      for (const profile of getIndustryProfiles(industries)) {
        for (const account of profile.accounts) {
          if (!industryAccounts.has(account.code)) industryAccounts.set(account.code, account);
        }
      }
      if (industryAccounts.size > 0) {
        const accountsPath = `organizations/${orgDocId}/accounts`;
        const existingAccounts = await wrapFs(OperationType.LIST, accountsPath, () =>
          getDocs(collection(db, 'organizations', orgDocId, 'accounts'))
        );
        const existingCodes = new Set(existingAccounts.docs.map((account) => String(account.data().code || '')));
        for (const account of industryAccounts.values()) {
          if (existingCodes.has(account.code)) continue;
          industryAccountsToSeed.push(account);
          existingCodes.add(account.code);
        }
      }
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
    if (typeof body?.incorporationDate === 'string') {
      patch.incorporationDate = /^\d{4}-\d{2}-\d{2}/.test(body.incorporationDate)
        ? body.incorporationDate.slice(0, 10)
        : '';
      auditPatch.incorporationDate = patch.incorporationDate;
    }
    if (typeof body?.renewalDate === 'string') {
      patch.renewalDate = /^\d{4}-\d{2}-\d{2}/.test(body.renewalDate)
        ? body.renewalDate.slice(0, 10)
        : '';
      auditPatch.renewalDate = patch.renewalDate;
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
    if (typeof body?.eSignatureDataUrl === 'string') {
      const cleanedSig = body.eSignatureDataUrl.trim();
      if (cleanedSig && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(cleanedSig)) {
        throw new Error('Entity e-signature must be a valid PNG, JPEG, WebP, or GIF image.');
      }
      if (cleanedSig.length > 200000) {
        throw new Error('Entity e-signature image is too large to save.');
      }
      patch.eSignatureDataUrl = cleanedSig;
      auditPatch.eSignatureUpdated = Boolean(cleanedSig);
    }
    if (typeof body?.commonSealDataUrl === 'string') {
      const cleanedSeal = body.commonSealDataUrl.trim();
      if (cleanedSeal && !/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(cleanedSeal)) {
        throw new Error('Entity common seal must be a valid PNG, JPEG, WebP, or GIF image.');
      }
      if (cleanedSeal.length > 200000) {
        throw new Error('Entity common seal image is too large to save.');
      }
      patch.commonSealDataUrl = cleanedSeal;
      auditPatch.commonSealUpdated = Boolean(cleanedSeal);
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'organizations', orgDocId), patch);
    const gstRegisteredForAccounts = typeof body?.gstRegistered === 'boolean'
      ? body.gstRegistered
      : org.gstRegistered;
    for (const account of industryAccountsToSeed) {
      const accountId = nextNumericId();
      batch.set(doc(db, 'organizations', orgDocId, 'accounts', String(accountId)), {
        id: accountId,
        organizationId: orgId,
        ...account,
        taxCode: gstRegisteredForAccounts ? account.taxCode : 'NONE',
        description: '',
        isActive: true,
        openingDebitCents: 0,
        openingCreditCents: 0,
        createdAt: serverTimestamp(),
      });
    }
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'organization',
      entityId: orgDocId,
      action: 'settings_updated',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: auditPatch,
      outcome: industryAccountsToSeed.length
        ? `Organization settings updated; added ${industryAccountsToSeed.length} industry account(s)`
        : 'Organization settings updated',
    });

    await wrapFs(OperationType.UPDATE, `organizations/${orgDocId}`, () => batch.commit());
    const updatedSnap = await wrapFs(OperationType.GET, `organizations/${orgDocId}`, () =>
      getDoc(doc(db, 'organizations', orgDocId))
    );
    const updatedData = serializeSnap<any>(updatedSnap);
    return {
      organization: {
        ...updatedData,
        tinNumber: normalizeOrgTin(updatedData),
        memberRole: role,
      } as Organization,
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

  updateAccount: async (
    orgId: number,
    accountId: number,
    body: {
      code?: string;
      name?: string;
      accountType?: string;
      subType?: string;
      normalBalance?: 'debit' | 'credit';
      taxCode?: string;
      description?: string;
      isActive?: boolean;
    }
  ): Promise<{ account: Account }> => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const accPath = `organizations/${orgDocId}/accounts/${accountId}`;
    const accRef = doc(db, 'organizations', orgDocId, 'accounts', String(accountId));
    const accSnap = await wrapFs(OperationType.GET, accPath, () => getDoc(accRef));
    if (!accSnap.exists()) throw new Error('Account not found.');
    const existing = serializeSnap<Account>(accSnap);

    const code = String(body?.code ?? existing.code).trim();
    const name = String(body?.name ?? existing.name).trim();
    const accountType = String(body?.accountType ?? existing.accountType).trim();
    const subType = String(body?.subType ?? existing.subType).trim();
    const normalBalance: 'debit' | 'credit' = body?.normalBalance
      ? body.normalBalance
      : existing.normalBalance;
    const taxCode = String(body?.taxCode ?? existing.taxCode).trim();
    const description = String(body?.description ?? existing.description ?? '').trim();
    const isActive = body?.isActive !== undefined ? Boolean(body.isActive) : existing.isActive;

    if (!code || !name || !['asset', 'liability', 'equity', 'revenue', 'cogs', 'expense'].includes(accountType)) {
      throw new Error('Account code, name, and valid account type are required.');
    }

    if (code !== existing.code) {
      const allAccs = await fetchOrgSubcollection<Account>(orgDocId, 'accounts');
      if (allAccs.some((a) => a.id !== accountId && a.code === code)) {
        throw new Error('Another account already uses this code.');
      }
    }

    const patch = {
      code,
      name,
      accountType: accountType as Account['accountType'],
      subType,
      normalBalance,
      taxCode,
      description,
      isActive,
    };

    const batch = writeBatch(db);
    batch.update(accRef, patch);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'chart_of_account',
      entityId: String(accountId),
      action: 'account_updated',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { code: existing.code, name: existing.name, taxCode: existing.taxCode },
      afterJson: patch,
      outcome: `Updated account ${code} ${name}`,
    });

    await wrapFs(OperationType.UPDATE, accPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, accPath, () => getDoc(accRef));
    return { account: serializeSnap<Account>(updSnap) };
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
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, WRITE_ROLES);
    const name = String(body?.name || '').trim().slice(0, 200);
    const contactType = ['customer', 'supplier', 'both'].includes(body?.contactType)
      ? body.contactType
      : 'customer';
    if (!name) {
      throw new Error('Contact name is required.');
    }

    const rawTerms = Number(body?.paymentTermsDays);
    const paymentTermsDays = Number.isFinite(rawTerms)
      ? Math.min(3650, Math.max(0, Math.trunc(rawTerms)))
      : 30;

    const contactId = nextNumericId();
    const data = {
      id: contactId,
      organizationId: Math.trunc(orgId),
      contactType,
      name,
      email: String(body?.email || '').trim().slice(0, 320),
      phone: String(body?.phone || '').trim().slice(0, 60),
      address: String(body?.address || '').trim().slice(0, 500),
      tinNumber: String(body?.tinNumber || '').trim().slice(0, 100),
      paymentTermsDays,
      notes: String(body?.notes || '').trim().slice(0, 2000),
      createdAt: serverTimestamp(),
    };

    const contactPath = `organizations/${orgDocId}/contacts/${contactId}`;
    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgDocId, 'contacts', String(contactId)), data);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'contact',
      entityId: String(contactId),
      action: 'contact_created',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { name, contactType },
      outcome: `Created ${contactType} contact: ${name}`,
    });

    await wrapFs(OperationType.CREATE, contactPath, () => batch.commit());
    return { contact: { ...data, createdAt: new Date().toISOString() } };
  },

  updateContact: async (orgId: number, contactId: number, body: any) => {
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, WRITE_ROLES);
    const cleanId = Math.trunc(Number(contactId));
    if (!Number.isFinite(cleanId) || cleanId <= 0) {
      throw new Error('Valid contact ID is required.');
    }

    const contactPath = `organizations/${orgDocId}/contacts/${cleanId}`;
    const contactRef = doc(db, 'organizations', orgDocId, 'contacts', String(cleanId));
    const existingSnap = await wrapFs(OperationType.GET, contactPath, () => getDoc(contactRef));
    if (!existingSnap.exists()) {
      throw new Error('Customer or supplier contact not found.');
    }
    const existing = existingSnap.data();

    const name = String(body?.name ?? existing.name ?? '').trim().slice(0, 200);
    if (!name) {
      throw new Error('Contact name is required.');
    }
    const contactType = ['customer', 'supplier', 'both'].includes(body?.contactType)
      ? body.contactType
      : existing.contactType;
    const rawTerms =
      body?.paymentTermsDays !== undefined ? Number(body.paymentTermsDays) : Number(existing.paymentTermsDays);
    const paymentTermsDays = Number.isFinite(rawTerms)
      ? Math.min(3650, Math.max(0, Math.trunc(rawTerms)))
      : 30;

    const patch = {
      contactType,
      name,
      email: String(body?.email ?? existing.email ?? '').trim().slice(0, 320),
      phone: String(body?.phone ?? existing.phone ?? '').trim().slice(0, 60),
      address: String(body?.address ?? existing.address ?? '').trim().slice(0, 500),
      tinNumber: String(body?.tinNumber ?? existing.tinNumber ?? '').trim().slice(0, 100),
      paymentTermsDays,
      notes: String(body?.notes ?? existing.notes ?? '').trim().slice(0, 2000),
    };

    const batch = writeBatch(db);
    batch.update(contactRef, patch);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'contact',
      entityId: String(cleanId),
      action: 'contact_updated',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { name: existing.name, contactType: existing.contactType },
      afterJson: { name: patch.name, contactType: patch.contactType },
      outcome: `Updated ${patch.contactType} contact: ${patch.name}`,
    });

    await wrapFs(OperationType.UPDATE, contactPath, () => batch.commit());
    const updatedSnap = await wrapFs(OperationType.GET, contactPath, () => getDoc(contactRef));
    return { contact: serializeSnap(updatedSnap) };
  },

  deleteContact: async (orgId: number, contactId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const cleanId = Math.trunc(Number(contactId));
    if (!Number.isFinite(cleanId) || cleanId <= 0) {
      throw new Error('Valid contact ID is required.');
    }

    const contactPath = `organizations/${orgDocId}/contacts/${cleanId}`;
    const contactRef = doc(db, 'organizations', orgDocId, 'contacts', String(cleanId));
    const existingSnap = await wrapFs(OperationType.GET, contactPath, () => getDoc(contactRef));
    if (!existingSnap.exists()) {
      throw new Error('Customer or supplier contact not found.');
    }
    const existing = existingSnap.data();

    const batch = writeBatch(db);
    batch.delete(contactRef);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'contact',
      entityId: String(cleanId),
      action: 'contact_deleted',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { name: existing.name, contactType: existing.contactType },
      outcome: `Deleted ${existing.contactType || 'contact'}: ${existing.name || cleanId}`,
    });

    await wrapFs(OperationType.DELETE, contactPath, () => batch.commit());
    return { deletedContactId: cleanId };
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
    const reference = String(body?.reference || '').trim().slice(0, 120);
    const taxMode: TaxMode = ['exclusive', 'inclusive', 'no_tax'].includes(body?.taxMode)
      ? body.taxMode
      : 'exclusive';
    const sourceQuoteId = body?.sourceQuoteId ? Math.trunc(Number(body.sourceQuoteId)) : null;
    const rawLines = Array.isArray(body?.lines) ? body.lines : [];

    if (!contactName || rawLines.length === 0) {
      throw new Error('Counterparty name and at least one line item are required.');
    }
    if (approveAndPost && docKind !== 'quotation' && docKind !== 'purchase_order' && !APPROVE_ROLES.includes(role)) {
      throw new Error('Approval role required to post transactions to General Ledger.');
    }

    const { lines, subtotalCents, taxCents, totalCents } = calculateInvoiceLines(rawLines, taxMode);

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
    const defaultNum = nextSequenceNumber(
      existingInvoices.map((i) => String(i.invoiceNumber || '')),
      prefix,
      issueDate.slice(0, 4)
    );
    const invoiceNumber = String(body?.invoiceNumber || defaultNum).trim().slice(0, 64);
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
          const net = Number(l.netCents ?? l.lineTotalCents - l.taxCents);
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
          const net = Number(l.netCents ?? l.lineTotalCents - l.taxCents);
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
    const requestedInitialStatus =
      (docKind === 'quotation' || docKind === 'purchase_order') &&
      ['draft', 'approved', 'sent'].includes(String(body?.initialStatus))
        ? String(body.initialStatus)
        : null;
    const isApproved = Boolean(approveAndPost || requestedInitialStatus === 'approved' || requestedInitialStatus === 'sent');
    const status = canPostToGl
      ? paidImmediately
        ? 'paid'
        : 'approved'
      : requestedInitialStatus
        ? requestedInitialStatus
        : isApproved
          ? 'approved'
          : 'draft';

    const invData = {
      id: invoiceId,
      organizationId: Math.trunc(orgId),
      direction,
      docKind,
      invoiceNumber,
      reference,
      taxMode,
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
      notes: String(body?.notes || '').trim().slice(0, 2000),
      journalId,
      documentId: body?.documentId ? Math.trunc(Number(body.documentId)) : null,
      sourceQuoteId,
      convertedInvoiceId: null,
      createdByUserId: Math.trunc(dbUser.id),
      approvedByUserId: isApproved ? Math.trunc(dbUser.id) : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId)), invData);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: canPostToGl
        ? `${direction}_${docKind}_posted`
        : isApproved
          ? `${direction}_${docKind}_approved`
          : `${direction}_${docKind}_draft`,
      requestedByUserId: dbUser.id,
      approvedByUserId: isApproved ? dbUser.id : null,
      afterJson: { invoiceNumber, totalCents, status, journalId, sourceQuoteId },
      outcome: canPostToGl
        ? `Approved and posted (${invoiceNumber})`
        : isApproved
          ? `${status === 'sent' ? 'Sent' : 'Approved'} (${invoiceNumber})`
          : `Saved draft (${invoiceNumber})`,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/invoices/${invoiceId}`, () => batch.commit());
    const nowIso = new Date().toISOString();
    return { invoice: { ...invData, createdAt: nowIso, updatedAt: nowIso } };
  },

  updateInvoice: async (orgId: number, invoiceId: number, body: any) => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const invRef = doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId));
    const invSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    if (!invSnap.exists()) throw new Error('Invoice or quotation not found.');
    const existing = serializeSnap<any>(invSnap);

    if (existing.status !== 'draft' || existing.journalId || Number(existing.paidCents || 0) > 0) {
      throw new Error('Only unposted draft documents can be edited.');
    }

    const docKind = String(body?.docKind || existing.docKind || 'invoice');
    const contactName = String(body?.contactName ?? existing.contactName ?? '').trim();
    const contactId = body?.contactId !== undefined
      ? (body.contactId ? Math.trunc(Number(body.contactId)) : null)
      : (existing.contactId ?? null);
    const issueDate = normalizeDateStr(body?.issueDate || existing.issueDate);
    const dueDate = normalizeDateStr(body?.dueDate || existing.dueDate || issueDate);
    const invoiceNumber = String(body?.invoiceNumber || existing.invoiceNumber).trim().slice(0, 64);
    const reference = String(body?.reference ?? existing.reference ?? '').trim().slice(0, 120);
    const taxMode: TaxMode = ['exclusive', 'inclusive', 'no_tax'].includes(body?.taxMode)
      ? body.taxMode
      : (existing.taxMode || 'exclusive');
    const notes = String(body?.notes ?? existing.notes ?? '').trim().slice(0, 2000);
    const rawLines = Array.isArray(body?.lines) ? body.lines : [];

    if (!contactName || rawLines.length === 0) {
      throw new Error('Counterparty name and at least one line item are required.');
    }

    const approveAndPost = Boolean(body?.approveAndPost);
    if (approveAndPost && docKind !== 'quotation' && docKind !== 'purchase_order' && !APPROVE_ROLES.includes(role)) {
      throw new Error('Approval role required to post transactions to General Ledger.');
    }

    const { lines, subtotalCents, taxCents, totalCents } = calculateInvoiceLines(rawLines, taxMode);
    const patch = {
      docKind,
      invoiceNumber,
      reference,
      taxMode,
      contactId,
      contactName,
      issueDate,
      dueDate,
      subtotalCents: Math.trunc(subtotalCents),
      taxCents: Math.trunc(taxCents),
      totalCents: Math.trunc(totalCents),
      linesJson: lines,
      notes,
      documentId: body?.documentId !== undefined
        ? (body.documentId ? Math.trunc(Number(body.documentId)) : null)
        : (existing.documentId ?? null),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.update(invRef, patch);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: `${existing.direction}_${docKind}_updated`,
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { invoiceNumber: existing.invoiceNumber, totalCents: existing.totalCents },
      afterJson: { invoiceNumber, totalCents },
      outcome: `Updated draft (${invoiceNumber})`,
    });

    await wrapFs(OperationType.UPDATE, invPath, () => batch.commit());

    if (approveAndPost) {
      return firestoreDbApi.approveInvoice(orgId, invoiceId);
    }
    if ((docKind === 'quotation' || docKind === 'purchase_order') && body?.initialStatus === 'sent') {
      return firestoreDbApi.updateQuoteStatus(orgId, invoiceId, 'sent');
    }

    const updSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    return { invoice: serializeSnap(updSnap) };
  },

  deleteDraftInvoice: async (orgId: number, invoiceId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const invRef = doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId));
    const invSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    if (!invSnap.exists()) throw new Error('Document not found.');
    const existing = serializeSnap<any>(invSnap);
    if (existing.status !== 'draft' || existing.journalId || Number(existing.paidCents || 0) > 0) {
      throw new Error('Only unposted drafts can be deleted. Void approved documents instead.');
    }

    const batch = writeBatch(db);
    batch.delete(invRef);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: `${existing.direction}_${existing.docKind}_deleted`,
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { invoiceNumber: existing.invoiceNumber, totalCents: existing.totalCents },
      outcome: `Deleted draft (${existing.invoiceNumber})`,
    });

    await wrapFs(OperationType.DELETE, invPath, () => batch.commit());
    return { deletedInvoiceId: invoiceId };
  },

  updateQuoteStatus: async (
    orgId: number,
    invoiceId: number,
    nextStatus: 'approved' | 'sent' | 'accepted' | 'declined'
  ) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const invRef = doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId));
    const invSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    if (!invSnap.exists()) throw new Error('Quotation not found.');
    const existing = serializeSnap<any>(invSnap);
    if (existing.docKind !== 'quotation' && existing.docKind !== 'purchase_order') {
      throw new Error('Status transitions apply to quotations and purchase orders only.');
    }
    if (existing.status === 'void' || existing.status === 'invoiced' || existing.convertedInvoiceId) {
      throw new Error('Converted or voided orders cannot change status.');
    }

    const batch = writeBatch(db);
    batch.update(invRef, {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: `${existing.docKind}_marked_${nextStatus}`,
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { status: existing.status },
      afterJson: { status: nextStatus, invoiceNumber: existing.invoiceNumber },
      outcome: `Marked ${existing.invoiceNumber} as ${nextStatus}`,
    });

    await wrapFs(OperationType.UPDATE, invPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    return { invoice: serializeSnap(updSnap) };
  },

  convertQuoteToInvoice: async (
    orgId: number,
    quoteId: number,
    options?: { approveAndPost?: boolean; issueDate?: string; dueDate?: string }
  ) => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const quotePath = `organizations/${orgDocId}/invoices/${quoteId}`;
    const quoteRef = doc(db, 'organizations', orgDocId, 'invoices', String(quoteId));
    const quoteSnap = await wrapFs(OperationType.GET, quotePath, () => getDoc(quoteRef));
    if (!quoteSnap.exists()) throw new Error('Quotation not found.');
    const quote = serializeSnap<any>(quoteSnap);

    if (quote.docKind !== 'quotation') {
      throw new Error('Only quotations can be converted to an invoice.');
    }
    if (quote.status === 'void') {
      throw new Error('Voided quotations cannot be converted.');
    }
    if (quote.status === 'invoiced' || quote.convertedInvoiceId) {
      throw new Error('This quotation has already been converted to an invoice.');
    }

    const contacts = quote.contactId
      ? await fetchOrgSubcollection<any>(orgDocId, 'contacts')
      : [];
    const matchedContact = contacts.find((c) => c.id === quote.contactId);
    const termsDays = Number(matchedContact?.paymentTermsDays ?? 14);
    const issueDate = normalizeDateStr(options?.issueDate);
    const dueDate = normalizeDateStr(options?.dueDate || addDaysToIsoDate(issueDate, termsDays));
    const canApprove = Boolean(options?.approveAndPost && APPROVE_ROLES.includes(role));

    const { invoice: newInvoice } = await firestoreDbApi.createInvoice(orgId, {
      direction: 'sales',
      docKind: 'invoice',
      contactId: quote.contactId ?? null,
      contactName: quote.contactName,
      issueDate,
      dueDate,
      reference: quote.reference || quote.invoiceNumber,
      taxMode: quote.taxMode || 'exclusive',
      sourceQuoteId: quote.id,
      approveAndPost: canApprove,
      paidImmediately: false,
      notes: quote.notes || `Converted from Quotation ${quote.invoiceNumber}`,
      lines: (quote.linesJson || []).map((l: any) => ({
        itemCode: l.itemCode,
        description: l.description,
        accountId: Number(l.accountId),
        quantity: Number(l.quantity) || 1,
        unitPrice: (Number(l.unitPriceCents) || 0) / 100,
        discountPct: Number(l.discountPct || 0),
        taxRate: Number(l.taxRate || 0),
      })),
    });

    const batch = writeBatch(db);
    batch.update(quoteRef, {
      status: 'invoiced',
      convertedInvoiceId: newInvoice.id,
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(quote.id),
      action: 'quote_converted_to_invoice',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: {
        quoteNumber: quote.invoiceNumber,
        convertedInvoiceId: newInvoice.id,
        convertedInvoiceNumber: newInvoice.invoiceNumber,
      },
      outcome: `Converted quote ${quote.invoiceNumber} to invoice ${newInvoice.invoiceNumber}`,
    });

    await wrapFs(OperationType.UPDATE, quotePath, () => batch.commit());
    return { invoice: newInvoice };
  },

  convertPurchaseOrderToBill: async (
    orgId: number,
    poId: number,
    options?: { approveAndPost?: boolean; issueDate?: string; dueDate?: string }
  ) => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const poPath = `organizations/${orgDocId}/invoices/${poId}`;
    const poRef = doc(db, 'organizations', orgDocId, 'invoices', String(poId));
    const poSnap = await wrapFs(OperationType.GET, poPath, () => getDoc(poRef));
    if (!poSnap.exists()) throw new Error('Purchase order not found.');
    const po = serializeSnap<any>(poSnap);

    if (po.docKind !== 'purchase_order') {
      throw new Error('Only purchase orders can be converted to a supplier bill.');
    }
    if (po.status === 'void') {
      throw new Error('Voided purchase orders cannot be converted.');
    }
    if (po.status === 'invoiced' || po.convertedInvoiceId) {
      throw new Error('This purchase order has already been converted to a bill.');
    }

    const contacts = po.contactId ? await fetchOrgSubcollection<any>(orgDocId, 'contacts') : [];
    const matchedContact = contacts.find((c) => c.id === po.contactId);
    const termsDays = Number(matchedContact?.paymentTermsDays ?? 14);
    const issueDate = normalizeDateStr(options?.issueDate);
    const dueDate = normalizeDateStr(options?.dueDate || addDaysToIsoDate(issueDate, termsDays));
    const canApprove = Boolean(options?.approveAndPost && APPROVE_ROLES.includes(role));

    const { invoice: newBill } = await firestoreDbApi.createInvoice(orgId, {
      direction: 'purchase',
      docKind: 'bill',
      contactId: po.contactId ?? null,
      contactName: po.contactName,
      issueDate,
      dueDate,
      reference: po.reference || po.invoiceNumber,
      taxMode: po.taxMode || 'exclusive',
      sourceQuoteId: po.id,
      approveAndPost: canApprove,
      paidImmediately: false,
      documentId: po.documentId ?? null,
      notes: po.notes || `Converted from Purchase Order ${po.invoiceNumber}`,
      lines: (po.linesJson || []).map((l: any) => ({
        itemCode: l.itemCode,
        description: l.description,
        accountId: Number(l.accountId),
        quantity: Number(l.quantity) || 1,
        unitPrice: (Number(l.unitPriceCents) || 0) / 100,
        discountPct: Number(l.discountPct || 0),
        taxRate: Number(l.taxRate || 0),
      })),
    });

    const batch = writeBatch(db);
    batch.update(poRef, {
      status: 'invoiced',
      convertedInvoiceId: newBill.id,
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(po.id),
      action: 'po_converted_to_bill',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: {
        poNumber: po.invoiceNumber,
        convertedBillId: newBill.id,
        convertedBillNumber: newBill.invoiceNumber,
      },
      outcome: `Converted PO ${po.invoiceNumber} to bill ${newBill.invoiceNumber}`,
    });

    await wrapFs(OperationType.UPDATE, poPath, () => batch.commit());
    return { invoice: newBill };
  },

  voidInvoice: async (orgId: number, invoiceId: number, reason = '') => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const invRef = doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId));
    const invSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    if (!invSnap.exists()) throw new Error('Document not found.');
    const inv = serializeSnap<any>(invSnap);

    if (inv.status === 'void') {
      return { invoice: inv };
    }
    if (inv.docKind !== 'quotation' && inv.docKind !== 'purchase_order' && !APPROVE_ROLES.includes(role)) {
      throw new Error('Approval role required to void invoices or bills.');
    }
    if (Number(inv.paidCents || 0) > 0) {
      throw new Error('Cannot void a document that already has recorded payments.');
    }

    const batch = writeBatch(db);
    let reversalJournalNumber = '';

    if (inv.journalId) {
      const jRef = doc(db, 'organizations', orgDocId, 'journals', String(inv.journalId));
      const jSnap = await wrapFs(OperationType.GET, `organizations/${orgDocId}/journals/${inv.journalId}`, () =>
        getDoc(jRef)
      );
      if (jSnap.exists()) {
        const original = serializeSnap<any>(jSnap);
        if (original.status === 'posted') {
          const [accounts, periods, journals, origLineSnaps] = await Promise.all([
            fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
            fetchOrgSubcollection<any>(orgDocId, 'periods'),
            fetchOrgSubcollection<any>(orgDocId, 'journals'),
            wrapFs(OperationType.LIST, `organizations/${orgDocId}/journalLines`, () =>
              getDocs(
                query(
                  collection(db, 'organizations', orgDocId, 'journalLines'),
                  where('journalId', '==', original.id)
                )
              )
            ),
          ]);
          const origLines = origLineSnaps.docs.map((d) => serializeSnap<any>(d));
          const { journal: reversal } = await prepareAndQueueJournal({
            batch,
            orgDocId,
            organizationId: orgId,
            entryDate: normalizeDateStr(),
            description: `Void ${inv.invoiceNumber}: ${reason || original.description}`,
            reference: inv.invoiceNumber,
            entryType: 'reversing',
            sourceModule: 'reversal',
            sourceRecordId: original.id,
            createdByUserId: dbUser.id,
            approvedByUserId: dbUser.id,
            lines: origLines.map((l) => ({
              accountId: l.accountId,
              description: `Void reversal: ${l.description}`,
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
          reversalJournalNumber = reversal.journalNumber;
          batch.update(jRef, {
            status: 'reversed',
            reversedJournalId: reversal.id,
            updatedAt: serverTimestamp(),
          });
        }
      }
    }

    batch.update(invRef, {
      status: 'void',
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: `${inv.direction}_${inv.docKind}_voided`,
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { status: inv.status, journalId: inv.journalId },
      afterJson: { status: 'void', reversalJournalNumber, reason },
      outcome: reversalJournalNumber
        ? `Voided ${inv.invoiceNumber} and reversed ${reversalJournalNumber}`
        : `Voided ${inv.invoiceNumber}`,
    });

    await wrapFs(OperationType.UPDATE, invPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    return { invoice: serializeSnap(updSnap) };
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

  approveInvoice: async (orgId: number, invoiceId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const invRef = doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId));
    const invSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    if (!invSnap.exists()) {
      throw new Error('Invoice or quotation not found.');
    }
    const inv = serializeSnap(invSnap);
    if (inv.status !== 'draft') {
      return { invoice: inv };
    }

    const direction = inv.direction === 'purchase' ? 'purchase' : 'sales';
    const docKind = String(inv.docKind || (direction === 'sales' ? 'invoice' : 'bill'));
    const shouldPostToGl =
      docKind !== 'quotation' && docKind !== 'purchase_order' && !inv.journalId;
    const batch = writeBatch(db);
    let journalId: number | null = inv.journalId ? Number(inv.journalId) : null;

    if (shouldPostToGl) {
      const [accounts, periods, existingJournals] = await Promise.all([
        fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
        fetchOrgSubcollection<any>(orgDocId, 'periods'),
        fetchOrgSubcollection<any>(orgDocId, 'journals'),
      ]);
      const byCode = new Map(accounts.map((a) => [a.code, a]));
      const arAcc = byCode.get('1100');
      const apAcc = byCode.get('2000');
      const gstOutAcc = byCode.get('2100');
      const gstInAcc = byCode.get('1300');
      const lines = Array.isArray(inv.linesJson) ? inv.linesJson : [];
      const totalCents = Math.trunc(Number(inv.totalCents) || 0);
      const taxCents = Math.trunc(Number(inv.taxCents) || 0);
      const contactId = inv.contactId ? Math.trunc(Number(inv.contactId)) : null;
      const isCreditNote = docKind === 'credit_note';
      const journalLinesToPost: JournalLineInput[] = [];

      if (direction === 'sales') {
        if (!arAcc) throw new Error('Accounts Receivable (1100) account missing.');
        journalLinesToPost.push({
          accountId: arAcc.id,
          description: `${inv.invoiceNumber} - ${inv.contactName}`,
          debitCents: isCreditNote ? 0 : totalCents,
          creditCents: isCreditNote ? totalCents : 0,
          contactId,
        });
        for (const l of lines) {
          const net = Math.trunc(Number(l.netCents ?? (Number(l.lineTotalCents) || 0) - (Number(l.taxCents) || 0)));
          if (net > 0) {
            journalLinesToPost.push({
              accountId: Number(l.accountId),
              description: String(l.description || 'Line item'),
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
            description: `GST on ${inv.invoiceNumber}`,
            debitCents: isCreditNote ? taxCents : 0,
            creditCents: isCreditNote ? 0 : taxCents,
            taxAmountCents: taxCents,
            taxCode: 'GST_10',
          });
        }
      } else {
        if (!apAcc) throw new Error('Accounts Payable (2000) account missing.');
        for (const l of lines) {
          const net = Math.trunc(Number(l.netCents ?? (Number(l.lineTotalCents) || 0) - (Number(l.taxCents) || 0)));
          if (net > 0) {
            journalLinesToPost.push({
              accountId: Number(l.accountId),
              description: String(l.description || 'Line item'),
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
            description: `GST Input on ${inv.invoiceNumber}`,
            debitCents: isCreditNote ? 0 : taxCents,
            creditCents: isCreditNote ? taxCents : 0,
            taxAmountCents: taxCents,
            taxCode: 'GST_10',
          });
        }
        journalLinesToPost.push({
          accountId: apAcc.id,
          description: `${inv.invoiceNumber} - ${inv.contactName}`,
          debitCents: isCreditNote ? totalCents : 0,
          creditCents: isCreditNote ? 0 : totalCents,
          contactId,
        });
      }

      const { journal } = await prepareAndQueueJournal({
        batch,
        orgDocId,
        organizationId: orgId,
        entryDate: String(inv.issueDate || new Date().toISOString().slice(0, 10)),
        description: `${direction === 'sales' ? 'Sales' : 'Purchase'} ${docKind} ${inv.invoiceNumber} (${inv.contactName})`,
        reference: String(inv.invoiceNumber || ''),
        entryType: direction === 'sales' ? 'invoice' : 'bill',
        sourceModule: direction,
        documentId: inv.documentId ? Number(inv.documentId) : null,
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

    batch.update(invRef, {
      status: 'approved',
      approvedByUserId: Math.trunc(dbUser.id),
      ...(journalId ? { journalId } : {}),
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: shouldPostToGl
        ? `${direction}_${docKind}_posted`
        : `${direction}_${docKind}_approved`,
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: {
        invoiceNumber: inv.invoiceNumber,
        totalCents: inv.totalCents,
        status: 'approved',
        journalId,
      },
      outcome: shouldPostToGl
        ? `Approved and posted (${inv.invoiceNumber})`
        : `Approved (${inv.invoiceNumber})`,
    });

    await wrapFs(OperationType.UPDATE, invPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    return { invoice: serializeSnap(updSnap) };
  },

  markInvoiceSent: async (orgId: number, invoiceId: number, toEmail: string) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const invPath = `organizations/${orgDocId}/invoices/${invoiceId}`;
    const invRef = doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId));
    const invSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
    if (!invSnap.exists()) {
      throw new Error('Invoice or quotation not found.');
    }
    const inv = serializeSnap(invSnap);
    if (inv.status === 'draft') {
      throw new Error('Invoice or quotation must be approved before it can be sent.');
    }

    const batch = writeBatch(db);
    batch.update(invRef, {
      status: inv.status === 'paid' ? 'paid' : 'sent',
      updatedAt: serverTimestamp(),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'invoice',
      entityId: String(invoiceId),
      action: `${inv.docKind || 'invoice'}_sent_email`,
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { recipient: toEmail, invoiceNumber: inv.invoiceNumber },
      outcome: `Sent ${inv.docKind === 'quotation' ? 'quotation' : 'invoice'} (${inv.invoiceNumber}) to ${toEmail || 'customer'}`,
    });

    await wrapFs(OperationType.UPDATE, invPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, invPath, () => getDoc(invRef));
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

  matchBankTransactionToInvoice: async (orgId: number, txId: number, invoiceId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, APPROVE_ROLES);
    const txPath = `organizations/${orgDocId}/bankTransactions/${txId}`;
    const txRef = doc(db, 'organizations', orgDocId, 'bankTransactions', String(txId));
    const invRef = doc(db, 'organizations', orgDocId, 'invoices', String(invoiceId));

    const [txSnap, invSnap] = await Promise.all([
      wrapFs(OperationType.GET, txPath, () => getDoc(txRef)),
      wrapFs(OperationType.GET, `organizations/${orgDocId}/invoices/${invoiceId}`, () => getDoc(invRef)),
    ]);
    if (!txSnap.exists()) throw new Error('Bank transaction not found.');
    if (!invSnap.exists()) throw new Error('Target invoice or bill not found.');

    const bankTx = serializeSnap<any>(txSnap);
    const inv = serializeSnap<any>(invSnap);

    if (bankTx.status === 'reconciled') {
      throw new Error('This bank statement line is already reconciled.');
    }

    const bankAccSnap = await wrapFs(
      OperationType.GET,
      `organizations/${orgDocId}/bankAccounts/${bankTx.bankAccountId}`,
      () => getDoc(doc(db, 'organizations', orgDocId, 'bankAccounts', String(bankTx.bankAccountId)))
    );
    if (!bankAccSnap.exists()) throw new Error('Bank account not found.');
    const bankAcc = serializeSnap<any>(bankAccSnap);

    const absCents = Math.abs(Math.trunc(Number(bankTx.amountCents || 0)));
    const remaining = Math.max(0, Math.trunc(Number(inv.totalCents || 0) - Number(inv.paidCents || 0)));
    if (absCents <= 0) throw new Error('Bank line amount must be non-zero.');
    if (absCents > remaining) {
      throw new Error(`Statement amount (${(absCents / 100).toFixed(2)}) exceeds open balance (${(remaining / 100).toFixed(2)}).`);
    }
    if (inv.direction === 'sales' && Number(bankTx.amountCents) < 0) {
      throw new Error('Customer invoices can only match positive bank deposits.');
    }
    if (inv.direction === 'purchase' && Number(bankTx.amountCents) > 0) {
      throw new Error('Supplier bills can only match outgoing bank withdrawals.');
    }

    const [accounts, periods, existingJournals] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'periods'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
    ]);

    const byCode = new Map(accounts.map((a) => [a.code, a]));
    const cashId = bankAcc.accountId || byCode.get('1010')?.id || byCode.get('1000')?.id;
    const arId = byCode.get('1100')?.id;
    const apId = byCode.get('2000')?.id;
    if (!cashId || !arId || !apId) throw new Error('Required Cash/AR/AP accounts missing.');

    const offsetAccId = inv.direction === 'sales' ? arId : apId;
    const lines =
      inv.direction === 'sales'
        ? [
            { accountId: cashId, description: `Bank match ${inv.invoiceNumber}`, debitCents: absCents, creditCents: 0 },
            { accountId: arId, description: `Settle AR ${inv.invoiceNumber}`, debitCents: 0, creditCents: absCents },
          ]
        : [
            { accountId: apId, description: `Settle AP ${inv.invoiceNumber}`, debitCents: absCents, creditCents: 0 },
            { accountId: cashId, description: `Bank match ${inv.invoiceNumber}`, debitCents: 0, creditCents: absCents },
          ];

    const batch = writeBatch(db);
    const { journal } = await prepareAndQueueJournal({
      batch,
      orgDocId,
      organizationId: orgId,
      entryDate: bankTx.txDate,
      description: `Bank Match (${inv.direction === 'sales' ? 'Receipt' : 'Payment'}): ${inv.invoiceNumber} — ${inv.contactName}`,
      reference: bankTx.reference || inv.invoiceNumber,
      entryType: 'payment',
      sourceModule: 'banking',
      sourceRecordId: bankTx.id,
      createdByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      lines,
      status: 'posted',
      accounts,
      periods,
      existingJournalCount: existingJournals.length,
    });

    const newPaid = Math.trunc(Number(inv.paidCents || 0) + absCents);
    const newInvStatus = newPaid >= Number(inv.totalCents) ? 'paid' : 'partially_paid';

    batch.update(invRef, {
      paidCents: newPaid,
      status: newInvStatus,
      updatedAt: serverTimestamp(),
    });
    batch.update(txRef, {
      status: 'reconciled',
      matchedJournalId: journal.id,
      suggestedAccountId: Math.trunc(offsetAccId),
    });
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'bank_transaction',
      entityId: String(bankTx.id),
      action: 'bank_matched_invoice',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, amountCents: absCents, journalId: journal.id },
      outcome: `Matched bank line to ${inv.invoiceNumber} via ${journal.journalNumber}`,
    });

    await wrapFs(OperationType.UPDATE, txPath, () => batch.commit());
    const updSnap = await wrapFs(OperationType.GET, txPath, () => getDoc(txRef));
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
      employmentType: ['full_time', 'part_time', 'casual', 'trainee', 'contractor'].includes(body?.employmentType)
        ? body.employmentType
        : 'full_time',
      position: String(body?.position || '').trim(),
      department: String(body?.department || 'Operations').trim(),
      baseSalaryCents: Math.max(0, amountToCents(body?.baseSalary || 0)),
      allowancesCents: Math.max(0, amountToCents(body?.allowances || 0)),
      payFrequency: ['weekly', 'fortnightly', 'monthly'].includes(body?.payFrequency)
        ? body.payFrequency
        : 'fortnightly',
      tinNumber: String(body?.tinNumber || '').trim(),
      taxResidency: body?.taxResidency === 'non_resident' ? 'non_resident' : 'resident',
      dependantCount: Math.max(0, Math.min(20, Math.trunc(Number(body?.dependantCount ?? 0)))),
      superFundName: '',
      superContributing: false,
      employerSuperRateBps: 0,
      employeeSuperRateBps: 0,
      s3DeclarationFileName: String(body?.s3DeclarationFileName || '').trim(),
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
    let totalNetCents = 0;

    const payslips = activeEmps.map((emp) => {
      const grossCents = Number(emp.baseSalaryCents) + Number(emp.allowancesCents);
      const payeCents = calculatePngPayeForPeriodCents(
        grossCents,
        (emp.payFrequency as any) || 'fortnightly',
        {
          taxResidency: emp.taxResidency === 'non_resident' ? 'non_resident' : 'resident',
          dependantCount: Math.max(0, Math.min(3, Math.trunc(Number(emp.dependantCount ?? 0)))),
        }
      );
      const netCents = Math.max(0, grossCents - payeCents);

      totalGrossCents += grossCents;
      totalPayeCents += payeCents;
      totalNetCents += netCents;

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        fullName: emp.fullName,
        position: emp.position,
        grossCents,
        payeCents,
        taxResidency: emp.taxResidency === 'non_resident' ? 'non_resident' : 'resident',
        dependantCount: Math.max(0, Math.min(20, Math.trunc(Number(emp.dependantCount ?? 0)))),
        payePolicyEffectiveDate: '2024-01-01',
        netCents,
      };
    });

    const batch = writeBatch(db);
    let journalId: number | null = null;

    if (approveAndPost) {
      const byCode = new Map(accounts.map((a) => [a.code, a]));
      const wagesAcc = byCode.get('6000');
      const payePayableAcc = byCode.get('2200');
      const cashAcc = byCode.get('1010') || byCode.get('1000');

      if (!wagesAcc || !payePayableAcc || !cashAcc) {
        throw new Error('Required payroll Chart of Accounts entries (6000, 2200, 1010) are missing.');
      }

      const lines: JournalLineInput[] = [
        { accountId: wagesAcc.id, description: `Gross Salaries & Wages (${payDate})`, debitCents: totalGrossCents, creditCents: 0 },
      ];
      if (totalPayeCents > 0) {
        lines.push({
          accountId: payePayableAcc.id,
          description: `PAYE Tax Payable (${payDate})`,
          debitCents: 0,
          creditCents: totalPayeCents,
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
      totalNetCents: Math.trunc(totalNetCents),
      payslipsJson: payslips,
      s1StatementsJson: payslips.map((payslip) => ({
        employeeId: payslip.employeeId,
        employeeCode: payslip.employeeCode,
        fullName: payslip.fullName,
        tinNumber: String(emps.find((emp) => String(emp.id) === String(payslip.employeeId))?.tinNumber || '').trim(),
        grossCents: payslip.grossCents,
        payeCents: payslip.payeCents,
        taxResidency: payslip.taxResidency,
        dependantCount: payslip.dependantCount,
        periodStart: payPeriodStart,
        periodEnd: payPeriodEnd,
        payDate,
      })),
      payePolicy: {
        effectiveDate: '2026-01-01',
        source: 'Income Tax Act 2025 / PNG IRC Salary and Wages Tax',
        sourceUrl: 'https://irc.gov.pg/pages/know-your-taxes/salary-wages-tax/irc-business-processes/salary-wages-tax',
        residentBandsPgk: [20000, 33000, 70000, 250000],
        residentRatesBps: [0, 3000, 3500, 4000, 4200],
        nonResidentRatesBps: [3000, 3500, 4000, 4200],
      },
      incomeTaxAmendment2026: {
        act: 'Income Tax (Amendment) Act 2026',
        actNumber: 'No. 9 of 2026',
        certifiedDate: '2026-09-10',
        infrastructureTaxCredit: 'Spending cap increased from 2% to 3% of assessable income',
        sourceUrl: 'https://www.pwc.com/pg/en/publications/png-pulse-keeping-you-informed/png-pulse-november-2026.html',
      },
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
    const [configs, filings, tb, payrollRuns] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'taxConfigs'),
      fetchOrgSubcollection<any>(orgDocId, 'taxFilings'),
      computeTrialBalanceForOrg(orgDocId),
      fetchOrgSubcollection<any>(orgDocId, 'payrollRuns').catch(() => [] as any[]),
    ]);
    configs.sort((a, b) => a.id - b.id);
    filings.sort((a, b) => String(b.endDate).localeCompare(String(a.endDate)));

    const byCode = new Map(tb.rows.map((r) => [r.code, r]));
    const gstOutputCents = byCode.get('2100')?.periodCreditCents || 0;
    const gstInputCents = byCode.get('1300')?.periodDebitCents || 0;
    const payrollPayeCents = payrollRuns.reduce(
      (sum, run) => sum + Math.trunc(Number(run.totalPayeCents || 0)),
      0
    );
    const payePayableCents =
      Math.trunc(Number(byCode.get('2200')?.periodCreditCents || 0)) ||
      payrollPayeCents;
    const netGstEstimatedCents = gstOutputCents - gstInputCents;
    const revenueCents = tb.rows
      .filter((row) => row.accountType === 'revenue')
      .reduce((sum, row) => sum + Math.max(0, row.periodCreditCents - row.periodDebitCents), 0);
    const expenseCents = tb.rows
      .filter((row) => row.accountType === 'expense' || row.accountType === 'cogs')
      .reduce((sum, row) => sum + Math.max(0, row.periodDebitCents - row.periodCreditCents), 0);
    const taxableProfitCents = Math.max(0, revenueCents - expenseCents);
    const incomeTaxEstimatedCents = Math.round(taxableProfitCents * 0.30);

    return {
      configs,
      filings,
      liveEstimates: {
        gstOutputCents,
        gstInputCents,
        netGstEstimatedCents,
        payePayableCents,
        incomeTaxEstimatedCents,
        taxableProfitCents,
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

  seedDemoData: async (orgId: number): Promise<{ seededCount: number }> => {
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, APPROVE_ROLES);
    const [existingContacts, existingInvoices, existingEmployees, existingPayroll, existingAssets,
      existingLiabilities, existingInventory, existingTasks, existingCompliance, existingFilings,
      existingJournals, accounts] = await Promise.all([
      fetchOrgSubcollection<any>(orgDocId, 'contacts').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'invoices').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'employees').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'payrollRuns').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'fixedAssets').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'liabilities').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'inventoryItems').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'businessTasks').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'complianceItems').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'taxFilings').catch(() => []),
      fetchOrgSubcollection<any>(orgDocId, 'journals').catch(() => []),
      fetchOrgSubcollection<Account>(orgDocId, 'accounts').catch(() => []),
    ]);

    const existingDemo = new Set([
      ...existingContacts.map((r: any) => String(r.name || '').toLowerCase()),
      ...existingInvoices.map((r: any) => String(r.reference || '').toLowerCase()),
      ...existingTasks.map((r: any) => String(r.title || '').toLowerCase()),
      ...existingCompliance.map((r: any) => String(r.referenceNumber || '').toLowerCase()),
      ...existingFilings.map((r: any) => String(r.periodLabel || '').toLowerCase()),
      ...existingEmployees.map((r: any) => String(r.employeeCode || '').toLowerCase()),
      ...existingAssets.map((r: any) => String(r.assetCode || '').toLowerCase()),
      ...existingLiabilities.map((r: any) => String(r.lenderName || '').toLowerCase()),
      ...existingInventory.map((r: any) => String(r.sku || '').toLowerCase()),
    ]);

    const batch = writeBatch(db);
    let seededCount = 0;
    const now = new Date();
    const year = now.getUTCFullYear();
    const today = now.toISOString().slice(0, 10);
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const date = (monthOffset: number, day = 15) => {
      const d = new Date(Date.UTC(year, now.getUTCMonth() + monthOffset, day));
      return d.toISOString().slice(0, 10);
    };
    const addIfMissing = (collection: string, id: number, key: string, data: Record<string, any>) => {
      if (existingDemo.has(key.toLowerCase())) return;
      batch.set(doc(db, 'organizations', orgDocId, collection, String(id)), data);
      existingDemo.add(key.toLowerCase());
      seededCount += 1;
    };

    const contacts = [
      { name: 'Demo PNG Customer Ltd', contactType: 'customer', email: 'accounts@demo-customer.pg', phone: '+675 7000 1001', address: 'Port Moresby, PNG', tinNumber: 'DEMO-TIN-001' },
      { name: 'Demo Highlands Trading', contactType: 'both', email: 'office@demo-highlands.pg', phone: '+675 7000 1002', address: 'Lae, PNG', tinNumber: 'DEMO-TIN-002' },
      { name: 'Demo Supplies PNG', contactType: 'supplier', email: 'sales@demo-supplies.pg', phone: '+675 7000 1003', address: 'Kokopo, PNG', tinNumber: 'DEMO-TIN-003' },
    ];
    for (const contact of contacts) {
      const id = nextNumericId();
      addIfMissing('contacts', id, contact.name, {
        id, organizationId: orgId, contactType: contact.contactType, name: contact.name,
        email: contact.email, phone: contact.phone, address: contact.address,
        tinNumber: contact.tinNumber, paymentTermsDays: 30, notes: 'Demo seed data',
        createdAt: serverTimestamp(),
      });
    }

    const revenueAcc = accounts.find((a) => a.code === '4000') || accounts.find((a) => a.accountType === 'revenue');
    const expenseAcc = accounts.find((a) => a.code === '6000') || accounts.find((a) => a.accountType === 'expense');
    const arAcc = accounts.find((a) => a.code === '1100');
    const apAcc = accounts.find((a) => a.code === '2000');
    const gstOutAcc = accounts.find((a) => a.code === '2100');
    const gstInAcc = accounts.find((a) => a.code === '1300');
    const salesContactId = existingContacts.length ? existingContacts[0]?.id : nextNumericId();

    const sales = [
      { ref: 'DEMO-INV-001', name: 'Demo PNG Customer Ltd', subtotal: 550000, tax: 55000, status: 'sent' },
      { ref: 'DEMO-INV-002', name: 'Demo Highlands Trading', subtotal: 330000, tax: 33000, status: 'paid' },
      { ref: 'DEMO-BILL-001', name: 'Demo Supplies PNG', subtotal: 220000, tax: 22000, status: 'approved' },
      { ref: 'DEMO-BILL-002', name: 'Demo Highlands Trading', subtotal: 110000, tax: 11000, status: 'approved' },
    ];
    for (const [index, invoice] of sales.entries()) {
      const id = nextNumericId();
      const isSales = invoice.ref.includes('INV');
      const lines = [{
        accountId: isSales ? revenueAcc?.id || 4000 : expenseAcc?.id || 6000,
        description: isSales ? 'Demo consulting services' : 'Demo operating supplies',
        quantity: 1,
        unitPriceCents: invoice.subtotal,
        discountCents: 0,
        taxRatePercent: org.gstRegistered ? 10 : 0,
        taxCents: org.gstRegistered ? invoice.tax : 0,
        netCents: invoice.subtotal,
        lineTotalCents: invoice.subtotal + (org.gstRegistered ? invoice.tax : 0),
      }];
      addIfMissing('invoices', id, invoice.ref, {
        id, organizationId: orgId, direction: isSales ? 'sales' : 'purchase',
        docKind: isSales ? 'invoice' : 'bill', invoiceNumber: invoice.ref, reference: invoice.ref,
        taxMode: org.gstRegistered ? 'exclusive' : 'no_tax', contactId: salesContactId,
        contactName: invoice.name, issueDate: date(-index), dueDate: date(-index + 1),
        status: invoice.status, subtotalCents: invoice.subtotal,
        taxCents: org.gstRegistered ? invoice.tax : 0,
        totalCents: invoice.subtotal + (org.gstRegistered ? invoice.tax : 0),
        paidCents: invoice.status === 'paid' ? invoice.subtotal + (org.gstRegistered ? invoice.tax : 0) : 0,
        currency: org.currency, linesJson: lines, notes: 'Demo seed data',
        journalId: null, documentId: null, sourceQuoteId: null, convertedInvoiceId: null,
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
    }

    const cashAcc = accounts.find((a) => a.code === '1010') || accounts.find((a) => a.subType === 'cash_bank');
    if (existingInvoices.length === 0) {
      const journalId = nextNumericId();
      const total = 605000;
      batch.set(doc(db, 'organizations', orgDocId, 'journals', String(journalId)), {
        id: journalId, organizationId: orgId, journalNumber: `JNL-${year}-9001`,
        entryDate: today, description: 'Demo opening sales', reference: 'DEMO-JNL-001',
        entryType: 'standard', sourceModule: 'seed', sourceRecordId: null,
        status: 'posted', totalDebitCents: total, totalCreditCents: total,
        documentId: null, reversedJournalId: null, createdByUserId: dbUser.id,
        approvedByUserId: dbUser.id, postedAt: serverTimestamp(),
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
      if (arAcc && revenueAcc && gstOutAcc) {
        const arLineId = nextNumericId();
        batch.set(doc(db, 'organizations', orgDocId, 'journalLines', String(arLineId)),
          { id: arLineId, organizationId: orgId, journalId, accountId: arAcc.id, description: 'Demo accounts receivable',
            debitCents: total, creditCents: 0, taxAmountCents: 0, taxCode: 'NONE', contactId: null, lineOrder: 1 });
        const lineId = nextNumericId();
        batch.set(doc(db, 'organizations', orgDocId, 'journalLines', String(lineId)),
          { id: lineId, organizationId: orgId, journalId, accountId: revenueAcc.id, description: 'Demo sales revenue',
            debitCents: 0, creditCents: 550000, taxAmountCents: 0, taxCode: 'GST_10', contactId: null, lineOrder: 2 });
        const gstLineId = nextNumericId();
        batch.set(doc(db, 'organizations', orgDocId, 'journalLines', String(gstLineId)),
          { id: gstLineId, organizationId: orgId, journalId, accountId: gstOutAcc.id, description: 'Demo GST output',
            debitCents: 0, creditCents: 55000, taxAmountCents: 55000, taxCode: 'GST_10', contactId: null, lineOrder: 3 });
        seededCount += 1;
      }
    }

    if (existingEmployees.length === 0) {
      const employees = [
        ['EMP-DEMO-001', 'Demo Anna Kora', 'Accounts Officer', 420000, 50000, 2],
        ['EMP-DEMO-002', 'Demo Peter Wane', 'Sales Manager', 650000, 75000, 3],
        ['EMP-DEMO-003', 'Demo Grace Momo', 'Operations Assistant', 280000, 30000, 1],
        ['EMP-DEMO-004', 'Demo John Raka', 'Field Coordinator', 350000, 40000, 0],
      ];
      for (const [code, name, position, salary, allowance, dependants] of employees) {
        const id = nextNumericId();
        batch.set(doc(db, 'organizations', orgDocId, 'employees', String(id)), {
          id, organizationId: orgId, employeeCode: code, fullName: name,
          email: `${String(name).toLowerCase().replace(/[^a-z]/g, '.')}@demo.pg`,
          employmentType: 'full_time', position, department: 'Operations',
          baseSalaryCents: salary, allowancesCents: allowance, payFrequency: 'fortnightly',
          taxResidency: 'resident', dependantCount: dependants, status: 'active', createdAt: serverTimestamp(),
        });
        seededCount += 1;
      }
    }

    if (existingPayroll.length === 0) {
      for (let index = 0; index < 3; index += 1) {
        const gross = 1700000 + index * 50000;
        const paye = 240000 + index * 12000;
        const id = nextNumericId();
        batch.set(doc(db, 'organizations', orgDocId, 'payrollRuns', String(id)), {
          id, organizationId: orgId, payPeriodStart: date(-index - 1, 1),
          payPeriodEnd: date(-index, 0), payDate: date(-index, 0),
          status: 'approved', totalGrossCents: gross, totalPayeCents: paye,
          totalNetCents: gross - paye,
          payslipsJson: [
            { employeeId: 9001, employeeCode: 'EMP-DEMO-001', fullName: 'Demo Anna Kora', grossCents: gross / 4, payeCents: paye / 4 },
            { employeeId: 9002, employeeCode: 'EMP-DEMO-002', fullName: 'Demo Peter Wane', grossCents: gross / 4, payeCents: paye / 4 },
            { employeeId: 9003, employeeCode: 'EMP-DEMO-003', fullName: 'Demo Grace Momo', grossCents: gross / 4, payeCents: paye / 4 },
            { employeeId: 9004, employeeCode: 'EMP-DEMO-004', fullName: 'Demo John Raka', grossCents: gross / 4, payeCents: paye / 4 },
          ],
          approvedByUserId: dbUser.id, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        });
        seededCount += 1;
      }
    }

    const assetDefs = [
      ['AST-DEMO-001', 'Demo Delivery Vehicle', 8500000, 'vehicle'],
      ['AST-DEMO-002', 'Demo Office Computers', 1200000, 'equipment'],
    ];
    for (const [code, name, cost, category] of assetDefs) {
      const id = nextNumericId();
      addIfMissing('fixedAssets', id, String(code), {
        id, organizationId: orgId, assetCode: code, name, category,
        purchaseDate: date(-12), purchaseCostCents: cost, residualValueCents: 50000,
        usefulLifeYears: category === 'vehicle' ? 5 : 3, depreciationMethod: 'straight_line',
        accumulatedDepCents: 0, supplierName: 'Demo Asset Supplier', status: 'active',
        assetAccountId: accounts.find((a) => a.code === '1500')?.id || null,
        depExpenseAccountId: accounts.find((a) => a.code === '6950')?.id || null,
        accumDepAccountId: accounts.find((a) => a.code === '1510')?.id || null,
        createdAt: serverTimestamp(),
      });
    }

    const liabilityDefs = [
      ['Demo PNG Bank', 'bank_loan', 25000000],
      ['Demo Development Finance', 'term_loan', 12000000],
    ];
    for (const [lender, type, principal] of liabilityDefs) {
      const id = nextNumericId();
      addIfMissing('liabilities', id, String(lender), {
        id, organizationId: orgId, lenderName: lender, liabilityType: type,
        principalCents: principal, outstandingCents: principal, interestRateBps: 850,
        startDate: date(-12), maturityDate: date(36), repaymentFrequency: 'monthly',
        status: 'active', accountId: accounts.find((a) => a.code === '2300')?.id || null,
        createdAt: serverTimestamp(),
      });
    }

    const inventoryDefs = [
      ['DEMO-SKU-001', 'Demo Product A', 50, 18000, 27500],
      ['DEMO-SKU-002', 'Demo Product B', 35, 26000, 39000],
      ['DEMO-SKU-003', 'Demo Service Kit', 20, 12000, 22000],
    ];
    for (const [sku, name, qty, cost, selling] of inventoryDefs) {
      const id = nextNumericId();
      addIfMissing('inventoryItems', id, String(sku), {
        id, organizationId: orgId, sku, name, valuationMethod: 'weighted_average',
        quantityOnHand: qty, unitCostCents: cost, sellingPriceCents: selling,
        inventoryAccountId: accounts.find((a) => a.code === '1200')?.id || null,
        cogsAccountId: accounts.find((a) => a.code === '5000')?.id || null,
        createdAt: serverTimestamp(),
      });
    }

    for (let monthIndex = 1; monthIndex <= 12; monthIndex += 1) {
      const id = nextNumericId();
      const key = `demo-budget-${year}-${monthIndex}`;
      addIfMissing('budgets', id, key, {
        id, organizationId: orgId, name: `Demo FY ${year} Revenue Budget`,
        fiscalYear: year, periodType: 'monthly', department: 'Sales',
        accountId: revenueAcc?.id || 4000, monthIndex,
        budgetCents: 500000 + monthIndex * 25000, createdAt: serverTimestamp(),
      });
    }

    const tasks = [
      ['Prepare GST G1 review', 'compliance', 'high', 'todo'],
      ['Review monthly bank reconciliation', 'finance', 'high', 'in_progress'],
      ['Complete employee tax declarations', 'people', 'medium', 'todo'],
      ['Follow up demo customer invoice', 'sales', 'medium', 'todo'],
      ['Inspect rental portfolio records', 'property', 'low', 'todo'],
    ];
    for (const [title, category, priority, status] of tasks) {
      const id = nextNumericId();
      addIfMissing('businessTasks', id, String(title), {
        id, organizationId: orgId, title, category, priority, status,
        dueDate: date(1), assignedToName: 'Demo Administrator',
        linkedModule: category === 'compliance' ? 'taxation' : category,
        notes: 'Demo seed data', createdByUserId: dbUser.id,
        completedAt: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
    }

    const compliance = [
      ['DEMO-CMP-001', 'Monthly GST Return', 'IRC', 'tax', 'monthly'],
      ['DEMO-CMP-002', 'S2 Salary and Wages Remittance', 'IRC', 'payroll', 'monthly'],
      ['DEMO-CMP-003', 'Annual IPA Return', 'IPA', 'corporate', 'annual'],
      ['DEMO-CMP-004', 'Business License Renewal', 'Provincial Authority', 'licensing', 'annual'],
    ];
    for (const [reference, title, authority, category, frequency] of compliance) {
      const id = nextNumericId();
      addIfMissing('complianceItems', id, reference, {
        id, organizationId: orgId, title, authority, category, frequency,
        dueDate: date(1), status: 'upcoming', referenceNumber: reference,
        notes: 'Demo seed compliance reminder', reminderEmail: org.driveConnectedEmail || dbUser.email,
        reminderDays: 30, reminderSentAt: null, createdByUserId: dbUser.id,
        completedAt: null, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
    }

    const filings: Array<[string, string, number, number]> = [
      ['gst', 'Demo GST G1 Filing', 55000, 22000],
      ['paye', 'Demo PAYE S2 Remittance', 240000, 0],
      ['paye_s6', 'Demo S6 Annual Reconciliation', 240000, 0],
      ['income_tax', 'Demo Income Tax Return', 165000, 0],
    ];
    for (const [taxType, label, liability, input] of filings) {
      const id = nextNumericId();
      addIfMissing('taxFilings', id, label, {
        id, organizationId: orgId, taxType, periodLabel: label,
        startDate: date(-1, 1), endDate: date(0, 0),
        outputTaxCents: liability, inputTaxCents: input,
        estimatedLiabilityCents: Math.max(0, liability - input),
        assessedLiabilityCents: 0, submissionEmail: 'lodgements@irc.gov.pg',
        remittanceFileName: '', uploadedFormFileName: '', preparationMode: 'tax_return',
        status: 'estimated', submittedAt: null, submittedToEmail: '',
        previewData: taxType === 'gst'
          ? { totalSalesCents: 550000, taxableSalesCents: 550000, exemptSalesCents: 0, zeroRatedSalesCents: 0,
              gstPaidOnInputsCents: input, gstPaidExemptSalesCents: 0, gstPaidPrivatePurposesCents: 0,
              section65aCreditCents: 0 }
          : taxType === 'paye'
            ? { establishment: 'Head Office', month: month, year: String(year), employeeCount: 4,
                totalGrossCents: 1700000, employeesWithPayeCount: 4, totalSalaryWithPayeCents: 1700000,
                payeDeductionsCents: liability }
            : {},
        mappedFormFields: [{ fieldName: 'Name of Taxpayer', value: org.legalName || org.name, confidence: 'mapped' }],
        createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
      });
    }

    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId, entityType: 'organization', entityId: orgDocId,
      action: 'demo_data_seeded', requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id, afterJson: { seededCount },
      outcome: `Populated MyBUK demo records (${seededCount} items)`,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/demoSeed`, () => batch.commit());
    return { seededCount };
  },

  createTaxFiling: async (orgId: number, body: any) => {
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, APPROVE_ROLES);
    if (!String((org as any)?.tinNumber || body?.taxpayerTinNumber || '').trim()) {
      throw new Error('Organization IRC TIN is required before preparing or submitting a tax return.');
    }
    const startDate = normalizeDateStr(body?.startDate || `${new Date().getUTCFullYear()}-01-01`);
    const endDate = normalizeDateStr(body?.endDate);
    const tb = await computeTrialBalanceForOrg(orgDocId, { startDate, endDate });
    const byCode = new Map(tb.rows.map((r) => [r.code, r]));
    const requestedTaxType = String(body?.taxType || 'gst');
    const taxType = ['gst', 'paye', 'paye_s1', 'paye_s2', 'swt', 'paye_s6', 'income_tax'].includes(requestedTaxType)
      ? (requestedTaxType === 'paye_s2' || requestedTaxType === 'swt' ? 'paye' : requestedTaxType)
      : 'gst';
    let outputTaxCents = 0;
    let inputTaxCents = 0;
    let estimatedLiabilityCents = 0;
    let previewData: Record<string, any> = {};

    if (taxType === 'gst') {
      const [salesInvoices, purchaseInvoices] = await Promise.all([
        fetchOrgSubcollection<any>(orgDocId, 'invoices').catch(() => [] as any[]),
        fetchOrgSubcollection<any>(orgDocId, 'invoices').catch(() => [] as any[]),
      ]);
      const activeStatuses = new Set(['approved', 'sent', 'partially_paid', 'paid', 'overdue']);
      const salesInPeriod = salesInvoices.filter((invoice) =>
        invoice.direction === 'sales' &&
        activeStatuses.has(String(invoice.status || '')) &&
        String(invoice.issueDate || '').slice(0, 10) >= startDate &&
        String(invoice.issueDate || '').slice(0, 10) <= endDate
      );
      const purchasesInPeriod = purchaseInvoices.filter((invoice) =>
        invoice.direction === 'purchase' &&
        activeStatuses.has(String(invoice.status || '')) &&
        String(invoice.issueDate || '').slice(0, 10) >= startDate &&
        String(invoice.issueDate || '').slice(0, 10) <= endDate
      );
      let totalSalesCents = 0;
      let exemptSalesCents = 0;
      let zeroRatedSalesCents = 0;
      let taxableSalesCents = 0;
      let section65aCreditCents = 0;
      for (const invoice of salesInPeriod) {
        const sign = String(invoice.docKind || '') === 'credit_note' ? -1 : 1;
        const total = sign * Math.trunc(Number(invoice.totalCents || 0));
        const taxable = sign * Math.trunc(Number(invoice.subtotalCents || 0));
        const tax = sign * Math.trunc(Number(invoice.taxCents || 0));
        const text = `${invoice.notes || ''} ${invoice.reference || ''}`.toLowerCase();
        totalSalesCents += total;
        if (String(invoice.taxMode || '') === 'no_tax') {
          if (text.includes('zero rated') || text.includes('zero-rated') || text.includes('export')) {
            zeroRatedSalesCents += taxable;
          } else {
            exemptSalesCents += taxable;
          }
        } else {
          taxableSalesCents += taxable;
          section65aCreditCents += tax > 0 && text.includes('65a') ? tax : 0;
        }
        // Credit-output tax is represented by a negative credit note.
        outputTaxCents += tax;
      }
      inputTaxCents = purchasesInPeriod.reduce(
        (sum, invoice) => sum + (String(invoice.docKind || '') === 'credit_note' ? -1 : 1) * Math.trunc(Number(invoice.taxCents || 0)),
        0
      );
      if (taxableSalesCents === 0) {
        taxableSalesCents = Math.max(0, totalSalesCents - exemptSalesCents - zeroRatedSalesCents);
      }
      // Fall back to the posted GL only when invoice detail is unavailable.
      if (outputTaxCents === 0) outputTaxCents = byCode.get('2100')?.periodCreditCents || 0;
      if (inputTaxCents === 0) inputTaxCents = byCode.get('1300')?.periodDebitCents || 0;
      estimatedLiabilityCents = outputTaxCents - inputTaxCents;
      previewData = {
        taxableSalesCents,
        totalSalesCents,
        exemptSalesCents,
        zeroRatedSalesCents,
        deferredImportLiabilitiesCents: 0,
        gstPaidOnInputsCents: inputTaxCents,
        gstPaidExemptSalesCents: 0,
        gstPaidPrivatePurposesCents: 0,
        section65aCreditCents,
        province: String((org as any)?.province || (org as any)?.state || '').trim(),
        provinceSalesCents: taxableSalesCents,
        provinceGstCents: outputTaxCents,
      };
    } else if (taxType === 'paye' || taxType === 'paye_s1' || taxType === 'paye_s2') {
      const payrollRuns = await fetchOrgSubcollection<any>(orgDocId, 'payrollRuns');
      const matchingRuns = payrollRuns.filter((run) =>
        String(run.payPeriodStart || '').slice(0, 10) <= endDate &&
        String(run.payPeriodEnd || run.payDate || '').slice(0, 10) >= startDate
      );
      const totalGrossCents = matchingRuns.reduce((sum, run) => sum + Math.trunc(Number(run.totalGrossCents || 0)), 0);
      const totalPayeCents = matchingRuns.reduce((sum, run) => sum + Math.trunc(Number(run.totalPayeCents || 0)), 0);
      const glPayeCents = Math.trunc(Number(byCode.get('2200')?.periodCreditCents || 0));
      const glWagesCents = Math.trunc(Number(byCode.get('6000')?.periodDebitCents || 0));
      outputTaxCents =
        totalPayeCents ||
        glPayeCents;
      inputTaxCents = 0;
      estimatedLiabilityCents = outputTaxCents;
      const employeeIds = new Set<string>();
      const payeEmployeeIds = new Set<string>();
      let totalSalaryWithPayeCents = 0;
      const s1Statements: Array<Record<string, any>> = [];
      for (const run of matchingRuns) {
        if (Array.isArray(run.s1StatementsJson)) {
          for (const statement of run.s1StatementsJson) {
            s1Statements.push({
              ...statement,
              grossCents: Math.trunc(Number(statement.grossCents || 0)),
              payeCents: Math.trunc(Number(statement.payeCents || 0)),
              periodStart: String(statement.periodStart || run.payPeriodStart || startDate),
              periodEnd: String(statement.periodEnd || run.payPeriodEnd || run.payDate || endDate),
            });
          }
        }
        if (!Array.isArray(run.payslipsJson)) continue;
        for (const payslip of run.payslipsJson) {
          const employeeId = String(payslip.employeeId || payslip.id || '').trim();
          if (employeeId) employeeIds.add(employeeId);
          const payeCents = Math.trunc(Number(payslip.payeCents || 0));
          const grossCents = Math.trunc(Number(payslip.grossCents || payslip.grossPayCents || 0));
          if (payeCents > 0) {
            if (employeeId) payeEmployeeIds.add(employeeId);
            totalSalaryWithPayeCents += grossCents;
          }
          if (!Array.isArray(run.s1StatementsJson)) {
            s1Statements.push({
              employeeId,
              employeeCode: String(payslip.employeeCode || '').trim(),
              fullName: String(payslip.fullName || '').trim(),
              tinNumber: '',
              grossCents,
              payeCents,
              taxResidency: String(payslip.taxResidency || 'resident'),
              dependantCount: Math.trunc(Number(payslip.dependantCount || 0)),
              periodStart: String(run.payPeriodStart || startDate),
              periodEnd: String(run.payPeriodEnd || run.payDate || endDate),
            });
          }
        }
      }
      const employeesForTin = await fetchOrgSubcollection<any>(orgDocId, 'employees').catch(() => [] as any[]);
      const employeeById = new Map<string, any>(
        employeesForTin.map((employee) => [String(employee.id), employee])
      );
      const aggregatedS1ByEmployee = new Map<string, Record<string, any>>();
      for (const statement of s1Statements) {
        const key = String(statement.employeeId || statement.employeeCode || statement.fullName || 'employee');
        const employee = employeeById.get(String(statement.employeeId));
        const existing = aggregatedS1ByEmployee.get(key);
        if (existing) {
          existing.grossCents = Math.trunc(Number(existing.grossCents || 0)) + Math.trunc(Number(statement.grossCents || 0));
          existing.payeCents = Math.trunc(Number(existing.payeCents || 0)) + Math.trunc(Number(statement.payeCents || 0));
          existing.periodEnd = String(statement.periodEnd || existing.periodEnd);
        } else {
          aggregatedS1ByEmployee.set(key, {
            ...statement,
            employeeCode: String(statement.employeeCode || employee?.employeeCode || '').trim(),
            fullName: String(statement.fullName || employee?.fullName || 'Employee').trim(),
            tinNumber: String(statement.tinNumber || employee?.tinNumber || '').trim(),
            email: String(statement.email || employee?.email || '').trim(),
            phone: String(statement.phone || employee?.phone || '').trim(),
            address: String(statement.address || employee?.address || '').trim(),
            dependantCount: Math.trunc(Number(statement.dependantCount ?? employee?.dependantCount ?? 0)),
            taxResidency: String(statement.taxResidency || employee?.taxResidency || 'resident'),
          });
        }
      }
      const monthlyS1Statements = [...aggregatedS1ByEmployee.values()];
      let employeesWithPayeCount = payeEmployeeIds.size;
      if (totalSalaryWithPayeCents === 0 && employeesWithPayeCount === 0) {
        totalSalaryWithPayeCents = totalPayeCents > 0
          ? (totalGrossCents || glWagesCents)
          : glWagesCents;
      }
      let employeeCount = employeeIds.size || matchingRuns.reduce((sum, run) =>
        sum + (Array.isArray(run.payslipsJson) ? run.payslipsJson.length : 0), 0);
      if (employeeCount === 0) {
        const employees = await fetchOrgSubcollection<any>(orgDocId, 'employees').catch(() => [] as any[]);
        employeeCount = employees.filter((employee) => employee.status === 'active').length;
      }
      if (employeesWithPayeCount === 0 && outputTaxCents > 0) {
        employeesWithPayeCount = employeeCount;
      }
      const effectiveTotalGrossCents = totalGrossCents || glWagesCents;
      previewData = {
        establishment: '',
        month: endDate.slice(5, 7),
        year: endDate.slice(0, 4),
        employeeCount,
        totalGrossCents: effectiveTotalGrossCents,
        employeesWithPayeCount,
        totalSalaryWithPayeCents,
        payeDeductionsCents: totalPayeCents || outputTaxCents,
        s1Statements: monthlyS1Statements,
      };
      if (taxType === 'paye_s1' && body?.previewData && typeof body.previewData === 'object') {
        previewData = {
          ...body.previewData,
          s1Statements: [body.previewData],
        };
        outputTaxCents = 0;
        inputTaxCents = 0;
        estimatedLiabilityCents = 0;
      }
    } else if (taxType === 'paye_s6') {
      const payrollRuns = await fetchOrgSubcollection<any>(orgDocId, 'payrollRuns').catch(() => [] as any[]);
      const matchingRuns = payrollRuns.filter((run) =>
        String(run.payPeriodStart || '').slice(0, 10) <= endDate &&
        String(run.payPeriodEnd || run.payDate || '').slice(0, 10) >= startDate
      );
      const monthly: Array<{ month: string; year: string; amountCents: number }> = [];
      for (let monthIndex = 0; monthIndex < 12; monthIndex += 1) {
        const month = String(monthIndex + 1).padStart(2, '0');
        const runs = matchingRuns.filter((run) => String(run.payPeriodEnd || '').slice(5, 7) === month);
        monthly.push({
          month,
          year: endDate.slice(0, 4),
          amountCents: runs.reduce((sum, run) => sum + Math.trunc(Number(run.totalPayeCents || 0)), 0),
        });
      }
      const totalDeductionsCents = monthly.reduce((sum, row) => sum + row.amountCents, 0);
      previewData = { monthly, totalDeductionsCents };
      outputTaxCents = totalDeductionsCents;
      estimatedLiabilityCents = totalDeductionsCents;
    } else if (taxType === 'income_tax') {
      const revenueCents = tb.rows
        .filter((row) => row.accountType === 'revenue')
        .reduce((sum, row) => sum + Math.max(0, row.periodCreditCents - row.periodDebitCents), 0);
      const expenseCents = tb.rows
        .filter((row) => row.accountType === 'expense' || row.accountType === 'cogs')
        .reduce((sum, row) => sum + Math.max(0, row.periodDebitCents - row.periodCreditCents), 0);
      const taxableProfitCents = Math.max(0, revenueCents - expenseCents);
      outputTaxCents = revenueCents;
      inputTaxCents = expenseCents;
      estimatedLiabilityCents = Math.round(taxableProfitCents * 0.30);
      previewData = {
        assessableIncomeCents: revenueCents,
        allowableDeductionsCents: expenseCents,
        taxableProfitCents,
        incomeTaxPayableCents: estimatedLiabilityCents,
      };
    }
    const approved = Boolean(body?.approveReturn);

    const filingId = nextNumericId();
    const status = approved ? 'approved_for_filing' : 'estimated';
    const filingData = {
      id: filingId,
      organizationId: Math.trunc(orgId),
      taxType,
      formCode: taxType === 'income_tax'
        ? ((org as any).entityType === 'company' ? 'FORM C' : 'FORM I')
        : taxType === 'gst'
          ? 'FORM G1'
          : taxType === 'paye'
            ? 'FORM S2'
            : taxType === 'paye_s1'
              ? 'FORM S1'
              : taxType === 'paye_s6'
                ? 'FORM S6'
                : taxType,
      periodLabel: String(body?.periodLabel || `${startDate} to ${endDate}`),
      startDate,
      endDate,
      outputTaxCents: Math.trunc(outputTaxCents),
      inputTaxCents: Math.trunc(inputTaxCents),
      estimatedLiabilityCents: Math.trunc(estimatedLiabilityCents),
      assessedLiabilityCents: approved ? Math.trunc(estimatedLiabilityCents) : 0,
      submissionEmail: String(body?.submissionEmail || '').trim().toLowerCase(),
      remittanceFileName: String(body?.remittanceFileName || '').trim(),
      uploadedFormFileName: String(body?.uploadedFormFileName || '').trim(),
      preparationMode: 'tax_return',
      previewData,
      mappedFormFields: Array.isArray(body?.mappedFormFields)
        ? body.mappedFormFields
            .filter((field: any) => String(field?.fieldName || '').trim())
            .slice(0, 500)
            .map((field: any) => ({
              fieldName: String(field.fieldName).trim().slice(0, 160),
              value: String(field.value ?? '').trim().slice(0, 1000),
              confidence: String(field.confidence || 'review').trim().slice(0, 40),
            }))
        : [],
      status,
      approvedByUserId: approved ? Math.trunc(dbUser.id) : null,
      createdAt: serverTimestamp(),
    };

    if (body?.persist === false) {
      return {
        filing: {
          ...filingData,
          id: 0,
          status,
          createdAt: new Date().toISOString(),
          unsavedPreview: true,
        },
      };
    }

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

  deleteTaxFiling: async (orgId: number, filingId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const filingPath = `organizations/${orgDocId}/taxFilings/${filingId}`;
    const filingRef = doc(db, 'organizations', orgDocId, 'taxFilings', String(filingId));
    const snap = await wrapFs(OperationType.GET, filingPath, () => getDoc(filingRef));
    if (!snap.exists()) throw new Error('Prepared tax return not found.');

    const existing = serializeSnap<any>(snap);
    if (existing.status === 'submitted') {
      throw new Error('Submitted tax returns cannot be deleted.');
    }

    const batch = writeBatch(db);
    batch.delete(filingRef);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'tax_filing',
      entityId: String(filingId),
      action: 'tax_return_deleted',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: existing,
      afterJson: null,
      outcome: 'Prepared tax return deleted',
    });
    await wrapFs(OperationType.DELETE, filingPath, () => batch.commit());
    return { deleted: true, filingId: Math.trunc(filingId) };
  },

  markTaxFilingSubmitted: async (orgId: number, filingId: number, body: any) => {
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, APPROVE_ROLES);
    if (!String((org as any)?.tinNumber || '').trim()) {
      throw new Error('Organization IRC TIN is required before submitting a tax return.');
    }
    const filingPath = `organizations/${orgDocId}/taxFilings/${filingId}`;
    const filingRef = doc(db, 'organizations', orgDocId, 'taxFilings', String(filingId));
    const snap = await wrapFs(OperationType.GET, filingPath, () => getDoc(filingRef));
    if (!snap.exists()) throw new Error('Tax filing not found.');
    const existing = serializeSnap<any>(snap);
    if (existing.status !== 'approved_for_filing') {
      throw new Error('Tax filing must be approved before submission.');
    }
    const patch = {
      status: 'submitted',
      submittedAt: serverTimestamp(),
      submittedByUserId: Math.trunc(dbUser.id),
      submittedToEmail: String(body?.submittedToEmail || existing.submissionEmail || '').trim().toLowerCase(),
      remittanceFileName: String(body?.remittanceFileName || existing.remittanceFileName || '').trim(),
      uploadedFormFileName: String(body?.uploadedFormFileName || existing.uploadedFormFileName || '').trim(),
      mappedFormFields: Array.isArray(body?.mappedFormFields)
        ? body.mappedFormFields
            .filter((field: any) => String(field?.fieldName || '').trim())
            .slice(0, 500)
            .map((field: any) => ({
              fieldName: String(field.fieldName).trim().slice(0, 160),
              value: String(field.value ?? '').trim().slice(0, 1000),
              confidence: String(field.confidence || 'review').trim().slice(0, 40),
            }))
        : Array.isArray(existing.mappedFormFields)
          ? existing.mappedFormFields
          : [],
      updatedAt: serverTimestamp(),
    };
    await wrapFs(OperationType.UPDATE, filingPath, () => updateDoc(filingRef, patch));
    return {
      filing: {
        ...existing,
        ...patch,
        submittedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    };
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

  getBusinessTasks: async (orgId: number): Promise<{ tasks: BusinessTask[] }> => {
    const { orgDocId } = await getOrgAccess(orgId);
    const rows = await fetchOrgSubcollection<BusinessTask>(orgDocId, 'businessTasks');
    rows.sort((a, b) => {
      if (a.status === 'done' && b.status !== 'done') return 1;
      if (a.status !== 'done' && b.status === 'done') return -1;
      const dueCmp = String(a.dueDate || '9999-12-31').localeCompare(String(b.dueDate || '9999-12-31'));
      return dueCmp !== 0 ? dueCmp : b.id - a.id;
    });
    return { tasks: rows };
  },

  createBusinessTask: async (
    orgId: number,
    body: {
      title: string;
      category?: TaskCategory;
      priority?: TaskPriority;
      status?: TaskStatus;
      dueDate?: string | null;
      assignedToName?: string;
      linkedModule?: string;
      notes?: string;
    }
  ): Promise<{ task: BusinessTask }> => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const title = String(body?.title || '').trim().slice(0, 200);
    if (!title) {
      throw new Error('Task title is required.');
    }
    const validCategories: TaskCategory[] = ['operations', 'finance', 'compliance', 'people', 'sales', 'property'];
    const validPriorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
    const validStatuses: TaskStatus[] = ['todo', 'in_progress', 'blocked', 'done'];
    const category = validCategories.includes(body?.category as TaskCategory)
      ? (body.category as TaskCategory)
      : 'operations';
    const priority = validPriorities.includes(body?.priority as TaskPriority)
      ? (body.priority as TaskPriority)
      : 'medium';
    const status = validStatuses.includes(body?.status as TaskStatus)
      ? (body.status as TaskStatus)
      : 'todo';
    const rawDue = String(body?.dueDate || '').trim();
    const dueDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDue) ? rawDue : null;
    const assignedToName = String(body?.assignedToName || '').trim().slice(0, 160);
    const linkedModule = String(body?.linkedModule || '').trim().slice(0, 60);
    const notes = String(body?.notes || '').trim().slice(0, 2000);

    const taskId = nextNumericId();
    const nowIso = new Date().toISOString();
    const docData = {
      id: taskId,
      organizationId: Math.trunc(orgId),
      title,
      category,
      priority,
      status,
      dueDate,
      assignedToName,
      linkedModule,
      notes,
      createdByUserId: Math.trunc(dbUser.id),
      completedAt: status === 'done' ? serverTimestamp() : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgDocId, 'businessTasks', String(taskId)), docData);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'business_task',
      entityId: String(taskId),
      action: 'task_created',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { title, category, priority, status, dueDate },
      outcome: `Created task: ${title}`,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/businessTasks/${taskId}`, () => batch.commit());
    return {
      task: {
        ...docData,
        completedAt: status === 'done' ? nowIso : null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    };
  },

  updateBusinessTask: async (
    orgId: number,
    taskId: number,
    body: Partial<{
      title: string;
      category: TaskCategory;
      priority: TaskPriority;
      status: TaskStatus;
      dueDate: string | null;
      assignedToName: string;
      linkedModule: string;
      notes: string;
    }>
  ): Promise<{ task: BusinessTask }> => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const taskRef = doc(db, 'organizations', orgDocId, 'businessTasks', String(Math.trunc(taskId)));
    const taskPath = `organizations/${orgDocId}/businessTasks/${taskId}`;
    const snap = await wrapFs(OperationType.GET, taskPath, () => getDoc(taskRef));
    if (!snap.exists()) {
      throw new Error('Task not found.');
    }
    const existing = serializeSnap<BusinessTask>(snap);
    if (existing.status === 'done' && !ADMIN_ROLES.includes(role)) {
      throw new Error('Completed tasks can only be reopened or modified by an organization owner or admin.');
    }

    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    const validCategories: TaskCategory[] = ['operations', 'finance', 'compliance', 'people', 'sales', 'property'];
    const validPriorities: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
    const validStatuses: TaskStatus[] = ['todo', 'in_progress', 'blocked', 'done'];

    if (typeof body.title === 'string' && body.title.trim()) {
      patch.title = body.title.trim().slice(0, 200);
    }
    if (body.category && validCategories.includes(body.category)) {
      patch.category = body.category;
    }
    if (body.priority && validPriorities.includes(body.priority)) {
      patch.priority = body.priority;
    }
    if (body.status && validStatuses.includes(body.status)) {
      patch.status = body.status;
      patch.completedAt = body.status === 'done' ? serverTimestamp() : null;
    }
    if (body.dueDate !== undefined) {
      const rawDue = String(body.dueDate || '').trim();
      patch.dueDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDue) ? rawDue : null;
    }
    if (typeof body.assignedToName === 'string') {
      patch.assignedToName = body.assignedToName.trim().slice(0, 160);
    }
    if (typeof body.linkedModule === 'string') {
      patch.linkedModule = body.linkedModule.trim().slice(0, 60);
    }
    if (typeof body.notes === 'string') {
      patch.notes = body.notes.trim().slice(0, 2000);
    }
    const batch = writeBatch(db);
    batch.update(taskRef, patch);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'business_task',
      entityId: String(taskId),
      action: body.status === 'done' ? 'task_completed' : 'task_updated',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { status: existing.status, priority: existing.priority },
      afterJson: {
        status: patch.status || existing.status,
        priority: patch.priority || existing.priority,
      },
      outcome: `Updated task: ${patch.title || existing.title}`,
    });

    await wrapFs(OperationType.UPDATE, taskPath, () => batch.commit());
    const updatedSnap = await wrapFs(OperationType.GET, taskPath, () => getDoc(taskRef));
    return { task: serializeSnap<BusinessTask>(updatedSnap) };
  },

  deleteBusinessTask: async (orgId: number, taskId: number) => {
    const { orgDocId } = await getOrgAccess(orgId, ADMIN_ROLES);
    const taskPath = `organizations/${orgDocId}/businessTasks/${taskId}`;
    await wrapFs(OperationType.DELETE, taskPath, () =>
      deleteDoc(doc(db, 'organizations', orgDocId, 'businessTasks', String(Math.trunc(taskId))))
    );
    return { deletedTaskId: taskId };
  },

  getComplianceItems: async (orgId: number): Promise<{ items: ComplianceItem[] }> => {
    const { orgDocId } = await getOrgAccess(orgId);
    const today = new Date().toISOString().slice(0, 10);
    const rows = await fetchOrgSubcollection<ComplianceItem>(orgDocId, 'complianceItems');
    const items = rows
      .map((item) => ({
        ...item,
        status: computeEffectiveComplianceStatus(item, today),
      }))
      .sort((a, b) => {
        if (a.status === 'completed' && b.status !== 'completed') return 1;
        if (a.status !== 'completed' && b.status === 'completed') return -1;
        return String(a.dueDate || '').localeCompare(String(b.dueDate || ''));
      });
    return { items };
  },

  createComplianceItem: async (
    orgId: number,
    body: {
      title: string;
      authority: string;
      category?: ComplianceCategory;
      frequency?: ComplianceFrequency;
      dueDate: string;
      status?: ComplianceStatus;
      referenceNumber?: string;
      notes?: string;
      reminderEmail?: string;
      reminderDays?: number;
    }
  ): Promise<{ item: ComplianceItem }> => {
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, WRITE_ROLES);
    const title = String(body?.title || '').trim().slice(0, 200);
    const authority = String(body?.authority || '').trim().slice(0, 160);
    const dueDate = normalizeDateStr(body?.dueDate);
    if (!title || !authority) {
      throw new Error('Obligation title and regulatory authority are required.');
    }

    const validCategories: ComplianceCategory[] = ['tax', 'corporate', 'payroll', 'licensing'];
    const validFrequencies: ComplianceFrequency[] = ['monthly', 'quarterly', 'annual', 'one_time'];
    const category = validCategories.includes(body?.category as ComplianceCategory)
      ? (body.category as ComplianceCategory)
      : 'tax';
    const frequency = validFrequencies.includes(body?.frequency as ComplianceFrequency)
      ? (body.frequency as ComplianceFrequency)
      : 'monthly';
    const status =
      body?.status === 'completed'
        ? 'completed'
        : computeEffectiveComplianceStatus({ status: 'upcoming', dueDate });
    const referenceNumber = String(body?.referenceNumber || '').trim().slice(0, 120);
    const notes = String(body?.notes || '').trim().slice(0, 2000);
    const reminderEmail = String(body?.reminderEmail || org.driveConnectedEmail || dbUser.email || '')
      .trim()
      .toLowerCase();
    const reminderDays = 30;

    const itemId = nextNumericId();
    const nowIso = new Date().toISOString();
    const docData = {
      id: itemId,
      organizationId: Math.trunc(orgId),
      title,
      authority,
      category,
      frequency,
      dueDate,
      status,
      referenceNumber,
      notes,
      reminderEmail,
      reminderDays,
      reminderSentAt: null,
      createdByUserId: Math.trunc(dbUser.id),
      completedAt: status === 'completed' ? serverTimestamp() : null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'organizations', orgDocId, 'complianceItems', String(itemId)), docData);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'compliance_item',
      entityId: String(itemId),
      action: 'compliance_item_created',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { title, authority, dueDate, status },
      outcome: `Added compliance deadline: ${title}`,
    });

    await wrapFs(OperationType.CREATE, `organizations/${orgDocId}/complianceItems/${itemId}`, () =>
      batch.commit()
    );
    return {
      item: {
        ...docData,
        completedAt: status === 'completed' ? nowIso : null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    };
  },

  seedDefaultComplianceItems: async (orgId: number): Promise<{ addedCount: number }> => {
    const { dbUser, orgDocId, org } = await getOrgAccess(orgId, WRITE_ROLES);
    const existing = await fetchOrgSubcollection<ComplianceItem>(orgDocId, 'complianceItems');
    const existingTitles = new Set(existing.map((i) => i.title.trim().toLowerCase()));
    const templates = buildDefaultComplianceTemplates({
      gstRegistered: org.gstRegistered,
      country: org.country,
    });
    const toInsert = templates.filter((t) => !existingTitles.has(t.title.trim().toLowerCase()));
    if (toInsert.length === 0) {
      return { addedCount: 0 };
    }

    const batch = writeBatch(db);
    for (const tpl of toInsert) {
      const itemId = nextNumericId();
      const status = computeEffectiveComplianceStatus({ status: 'upcoming', dueDate: tpl.dueDate });
      batch.set(doc(db, 'organizations', orgDocId, 'complianceItems', String(itemId)), {
        id: itemId,
        organizationId: Math.trunc(orgId),
        title: tpl.title,
        authority: tpl.authority,
        category: tpl.category,
        frequency: tpl.frequency,
        dueDate: tpl.dueDate,
        status,
        referenceNumber: '',
        notes: tpl.notes,
        reminderEmail: org.driveConnectedEmail || dbUser.email,
        reminderDays: 30,
        reminderSentAt: null,
        createdByUserId: Math.trunc(dbUser.id),
        completedAt: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'compliance_item',
      entityId: orgDocId,
      action: 'compliance_calendar_seeded',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      afterJson: { addedCount: toInsert.length },
      outcome: `Loaded ${toInsert.length} statutory compliance tracking item(s)`,
    });
    await wrapFs(OperationType.WRITE, `organizations/${orgDocId}/complianceItems`, () => batch.commit());
    return { addedCount: toInsert.length };
  },

  markComplianceReminderSent: async (
    orgId: number,
    itemId: number
  ): Promise<{ item: ComplianceItem }> => {
    const { orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const itemRef = doc(db, 'organizations', orgDocId, 'complianceItems', String(itemId));
    const itemPath = `organizations/${orgDocId}/complianceItems/${itemId}`;
    const snap = await wrapFs(OperationType.GET, itemPath, () => getDoc(itemRef));
    if (!snap.exists()) throw new Error('Compliance item not found.');
    await wrapFs(OperationType.UPDATE, itemPath, () =>
      updateDoc(itemRef, { reminderSentAt: serverTimestamp(), updatedAt: serverTimestamp() })
    );
    const updated = await wrapFs(OperationType.GET, itemPath, () => getDoc(itemRef));
    return { item: serializeSnap<ComplianceItem>(updated) };
  },

  updateComplianceItem: async (
    orgId: number,
    itemId: number,
    body: Partial<{
      title: string;
      authority: string;
      category: ComplianceCategory;
      frequency: ComplianceFrequency;
      dueDate: string;
      status: ComplianceStatus;
      referenceNumber: string;
      notes: string;
      reminderEmail: string;
      reminderDays: number;
    }>
  ): Promise<{ item: ComplianceItem }> => {
    const { dbUser, orgDocId, role } = await getOrgAccess(orgId, WRITE_ROLES);
    const itemRef = doc(db, 'organizations', orgDocId, 'complianceItems', String(Math.trunc(itemId)));
    const itemPath = `organizations/${orgDocId}/complianceItems/${itemId}`;
    const snap = await wrapFs(OperationType.GET, itemPath, () => getDoc(itemRef));
    if (!snap.exists()) {
      throw new Error('Compliance item not found.');
    }
    const existing = serializeSnap<ComplianceItem>(snap);
    if (existing.status === 'completed' && !ADMIN_ROLES.includes(role)) {
      throw new Error('Completed compliance obligations can only be reopened or edited by an organization owner or admin.');
    }

    const patch: Record<string, any> = { updatedAt: serverTimestamp() };
    const validCategories: ComplianceCategory[] = ['tax', 'corporate', 'payroll', 'licensing'];
    const validFrequencies: ComplianceFrequency[] = ['monthly', 'quarterly', 'annual', 'one_time'];

    if (typeof body.title === 'string' && body.title.trim()) {
      patch.title = body.title.trim().slice(0, 200);
    }
    if (typeof body.authority === 'string' && body.authority.trim()) {
      patch.authority = body.authority.trim().slice(0, 160);
    }
    if (body.category && validCategories.includes(body.category)) {
      patch.category = body.category;
    }
    if (body.frequency && validFrequencies.includes(body.frequency)) {
      patch.frequency = body.frequency;
    }
    if (typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate.trim())) {
      patch.dueDate = body.dueDate.trim();
    }
    if (body.status) {
      const nextDue = patch.dueDate || existing.dueDate;
      patch.status =
        body.status === 'completed'
          ? 'completed'
          : computeEffectiveComplianceStatus({ status: body.status, dueDate: nextDue });
      patch.completedAt = patch.status === 'completed' ? serverTimestamp() : null;
    }
    if (typeof body.referenceNumber === 'string') {
      patch.referenceNumber = body.referenceNumber.trim().slice(0, 120);
    }
    if (typeof body.notes === 'string') {
      patch.notes = body.notes.trim().slice(0, 2000);
    }
    if (typeof body.reminderEmail === 'string') {
      patch.reminderEmail = body.reminderEmail.trim().toLowerCase();
    }
    if (typeof body.reminderDays === 'number') {
      patch.reminderDays = 30;
    }

    const batch = writeBatch(db);
    batch.update(itemRef, patch);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'compliance_item',
      entityId: String(itemId),
      action: patch.status === 'completed' ? 'compliance_completed' : 'compliance_updated',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: { status: existing.status, dueDate: existing.dueDate },
      afterJson: { status: patch.status || existing.status, dueDate: patch.dueDate || existing.dueDate },
      outcome: `Updated compliance item: ${patch.title || existing.title}`,
    });

    await wrapFs(OperationType.UPDATE, itemPath, () => batch.commit());
    const updatedSnap = await wrapFs(OperationType.GET, itemPath, () => getDoc(itemRef));
    return { item: serializeSnap<ComplianceItem>(updatedSnap) };
  },

  deleteComplianceItem: async (orgId: number, itemId: number) => {
    const { orgDocId } = await getOrgAccess(orgId, ADMIN_ROLES);
    const itemPath = `organizations/${orgDocId}/complianceItems/${itemId}`;
    await wrapFs(OperationType.DELETE, itemPath, () =>
      deleteDoc(doc(db, 'organizations', orgDocId, 'complianceItems', String(Math.trunc(itemId))))
    );
    return { deletedItemId: itemId };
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

  deleteDocument: async (orgId: number, docId: number) => {
    const { dbUser, orgDocId } = await getOrgAccess(orgId, WRITE_ROLES);
    const cleanId = Math.trunc(Number(docId));
    if (!Number.isSafeInteger(cleanId) || cleanId <= 0) {
      throw new Error('Invalid document ID.');
    }
    const docPath = `organizations/${orgDocId}/documents/${cleanId}`;
    const docRef = doc(db, 'organizations', orgDocId, 'documents', String(cleanId));
    const existingSnap = await wrapFs(OperationType.GET, docPath, () => getDoc(docRef));
    if (!existingSnap.exists()) {
      return { deletedDocumentId: cleanId };
    }
    const existing = existingSnap.data();
    const batch = writeBatch(db);
    batch.delete(docRef);
    addAuditLogToBatch(batch, orgDocId, {
      organizationId: orgId,
      entityType: 'document',
      entityId: String(cleanId),
      action: 'document_deleted',
      requestedByUserId: dbUser.id,
      approvedByUserId: dbUser.id,
      beforeJson: {
        fileName: String(existing?.fileName || ''),
        docCategory: String(existing?.docCategory || ''),
        driveFileId: String(existing?.driveFileId || ''),
      },
      outcome: 'Removed indexed document record',
    });
    await wrapFs(OperationType.DELETE, docPath, () => batch.commit());
    return { deletedDocumentId: cleanId };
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

  renameAiConversation: async (orgId: number, conversationId: number, title: string) => {
    const { uid, orgDocId } = await getOrgAccess(orgId);
    const nextTitle = String(title || '').trim();
    if (!nextTitle || nextTitle.length > 80) {
      throw new Error('Conversation title must be between 1 and 80 characters.');
    }

    const { conversation, ref, path } = await getOwnedAiConversation(orgDocId, uid, conversationId);
    const updatedAt = new Date().toISOString();
    await wrapFs(OperationType.UPDATE, path, () =>
      updateDoc(ref, { title: nextTitle, updatedAt: serverTimestamp() })
    );
    return { conversation: { ...conversation, title: nextTitle, updatedAt } };
  },

  deleteAiConversation: async (orgId: number, conversationId: number) => {
    const { uid, orgDocId } = await getOrgAccess(orgId);
    const { ref, path } = await getOwnedAiConversation(orgDocId, uid, conversationId);
    await wrapFs(OperationType.DELETE, path, () => deleteDoc(ref));
    return { deletedConversationId: conversationId };
  },

  sendAiChat: async (orgId: number, body: {
    question: string;
    conversationId?: number | null;
    screenContext?: AiScreenContext | null;
    driveAiContext?: DriveAiFolderReadResult | null;
    inboxEmailsContext?: InboxEmailMessage[] | null;
  }) => {
    const { uid, dbUser, orgDocId, org, role } = await getOrgAccess(orgId);
    const question = String(body?.question || '').trim();
    const conversationId =
      body?.conversationId === undefined || body.conversationId === null
        ? null
        : Number(body.conversationId);
    if (!question) {
      throw new Error('Please enter a financial question.');
    }
    if (
      conversationId !== null &&
      (!Number.isSafeInteger(conversationId) || conversationId <= 0)
    ) {
      throw new Error('Invalid AI conversation ID.');
    }

    const existingConv = conversationId
      ? (await getOwnedAiConversation(orgDocId, uid, conversationId)).conversation
      : null;
    const screenContext =
      normalizeAiScreenContext(body.screenContext) ||
      normalizeAiScreenContext(existingConv?.screenContext);
    const dateRange =
      screenContext?.startDate && screenContext.endDate
        ? { startDate: screenContext.startDate, endDate: screenContext.endDate }
        : undefined;
    const canViewPayrollInsights = ['owner', 'admin', 'accountant', 'finance_officer'].includes(role);

    const [
      accounts,
      journals,
      journalLines,
      invRows,
      configs,
      budgetRows,
      bankAccounts,
      bankTransactions,
      payrollRuns,
      fixedAssets,
      liabilities,
      inventoryItems,
      inventoryMovements,
      taxFilings,
      cloudDocs,
      contacts,
      businessTasks,
      complianceItems,
      employees,
      existingConvSnap,
    ] = await Promise.all([
      fetchOrgSubcollection<Account>(orgDocId, 'accounts'),
      fetchOrgSubcollection<any>(orgDocId, 'journals'),
      fetchOrgSubcollection<any>(orgDocId, 'journalLines'),
      fetchOrgSubcollection<any>(orgDocId, 'invoices'),
      fetchOrgSubcollection<any>(orgDocId, 'taxConfigs'),
      fetchOrgSubcollection<any>(orgDocId, 'budgets'),
      fetchOrgSubcollection<any>(orgDocId, 'bankAccounts'),
      fetchOrgSubcollection<any>(orgDocId, 'bankTransactions'),
      canViewPayrollInsights
        ? fetchOrgSubcollection<any>(orgDocId, 'payrollRuns')
        : Promise.resolve([]),
      fetchOrgSubcollection<any>(orgDocId, 'fixedAssets'),
      fetchOrgSubcollection<any>(orgDocId, 'liabilities'),
      fetchOrgSubcollection<any>(orgDocId, 'inventoryItems'),
      fetchOrgSubcollection<any>(orgDocId, 'inventoryMovements'),
      fetchOrgSubcollection<any>(orgDocId, 'taxFilings'),
      fetchOrgSubcollection<any>(orgDocId, 'documents').catch(() => [] as any[]),
      fetchOrgSubcollection<any>(orgDocId, 'contacts').catch(() => [] as any[]),
      fetchOrgSubcollection<BusinessTask>(orgDocId, 'businessTasks').catch(() => [] as BusinessTask[]),
      fetchOrgSubcollection<ComplianceItem>(orgDocId, 'complianceItems').catch(() => [] as ComplianceItem[]),
      fetchOrgSubcollection<any>(orgDocId, 'employees').catch(() => [] as any[]),
      getDocs(query(collection(db, 'organizations', orgDocId, 'aiConversations'), where('userUid', '==', uid), limit(1))).catch(() => null),
    ]);

    const tb = computeTrialBalanceFromRecords({
      accounts,
      postedJournals: journals,
      allLines: journalLines,
      startDate: dateRange?.startDate,
      endDate: dateRange?.endDate,
    });
    const statements = computeFinancialStatementsFromTb(tb);
    const previousPeriod = getPreviousComparableDateRange({
      startDate: tb.startDate,
      endDate: tb.endDate,
    });
    const previousTb = computeTrialBalanceFromRecords({
      accounts,
      postedJournals: journals,
      allLines: journalLines,
      startDate: previousPeriod.startDate,
      endDate: previousPeriod.endDate,
    });
    const previousStatements = computeFinancialStatementsFromTb(previousTb);
    const arAgeing = computeAgeingReportFromInvoices(invRows, 'sales');
    const apAgeing = computeAgeingReportFromInvoices(invRows, 'purchase');
    const periodJournals = journals.filter(
      (journal) =>
        String(journal.entryDate || '') >= tb.startDate &&
        String(journal.entryDate || '') <= tb.endDate
    );
    const recentJournals = [...periodJournals]
      .sort((a, b) => {
        const cmp = String(b.entryDate).localeCompare(String(a.entryDate));
        return cmp !== 0 ? cmp : b.id - a.id;
      })
      .slice(0, 20);
    const invoicesInPeriod = invRows.filter(
      (invoice) =>
        String(invoice.issueDate || '') >= tb.startDate &&
        String(invoice.issueDate || '') <= tb.endDate
    );
    const recentInvoices = [...invoicesInPeriod]
      .sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || '')))
      .slice(0, 50)
      .map((invoice) => ({
        direction: invoice.direction,
        docKind: invoice.docKind,
        invoiceNumber: invoice.invoiceNumber,
        contactName: invoice.contactName,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        status: invoice.status,
        totalCents: Number(invoice.totalCents) || 0,
        paidCents: Number(invoice.paidCents) || 0,
        outstandingCents: Math.max(
          0,
          (Number(invoice.totalCents) || 0) - (Number(invoice.paidCents) || 0)
        ),
        lines: Array.isArray(invoice.linesJson)
          ? invoice.linesJson.slice(0, 12).map((line: any) => ({
              description: line.description,
              accountId: line.accountId,
              lineTotalCents: Number(line.lineTotalCents) || 0,
            }))
          : [],
      }));
    const payrollRunsInPeriod = payrollRuns.filter(
      (run) =>
        String(run.payDate || '') >= tb.startDate &&
        String(run.payDate || '') <= tb.endDate
    );
    const recentPayrollRuns = canViewPayrollInsights
      ? [...payrollRunsInPeriod]
          .sort((a, b) => String(b.payDate || '').localeCompare(String(a.payDate || '')))
          .slice(0, 50)
          .map((run) => ({
            payPeriodStart: run.payPeriodStart,
            payPeriodEnd: run.payPeriodEnd,
            payDate: run.payDate,
            status: run.status,
            employeeCount: Array.isArray(run.payslipsJson) ? run.payslipsJson.length : undefined,
            totalGrossCents: Number(run.totalGrossCents) || 0,
            totalPayeCents: Number(run.totalPayeCents) || 0,
            totalEmploymentCostCents: Number(run.totalGrossCents) || 0,
            totalNetCents: Number(run.totalNetCents) || 0,
          }))
      : [];
    const bankTransactionsInPeriod = bankTransactions.filter(
      (transaction) =>
        String(transaction.txDate || '') >= tb.startDate &&
        String(transaction.txDate || '') <= tb.endDate
    );
    const recentBankTransactions = [...bankTransactionsInPeriod]
      .sort((a, b) => String(b.txDate || '').localeCompare(String(a.txDate || '')))
      .slice(0, 20)
      .map((transaction) => ({
        txDate: transaction.txDate,
        description: transaction.description,
        amountCents: Number(transaction.amountCents) || 0,
        status: transaction.status,
      }));
    const recentInventoryMovements = [...inventoryMovements]
      .filter(
        (movement) =>
          String(movement.movementDate || '') >= tb.startDate &&
          String(movement.movementDate || '') <= tb.endDate
      )
      .sort((a, b) => String(b.movementDate || '').localeCompare(String(a.movementDate || '')))
      .slice(0, 20)
      .map((movement) => ({
        movementDate: movement.movementDate,
        movementType: movement.movementType,
        itemId: movement.itemId,
        quantityDelta: Number(movement.quantityDelta) || 0,
        totalCostCents: Number(movement.totalCostCents) || 0,
      }));

    const expenseItemsFor = (report: ReturnType<typeof computeFinancialStatementsFromTb>) => [
      ...report.profitAndLoss.operatingExpenseItems,
      ...report.profitAndLoss.employeeExpenseItems,
      ...report.profitAndLoss.depreciationItems,
      ...report.profitAndLoss.financeCostItems,
      ...report.profitAndLoss.taxExpenseItems,
    ];
    const currentExpenseItems = expenseItemsFor(statements);
    const previousExpenseItems = expenseItemsFor(previousStatements);
    const compareAccountItems = (currentItems: any[], previousItems: any[]) => {
      const currentByAccountId = new Map(
        currentItems.map((item) => [Number(item.accountId), item] as const)
      );
      const previousByAccountId = new Map(
        previousItems.map((item) => [Number(item.accountId), item] as const)
      );
      return [...new Set([...currentByAccountId.keys(), ...previousByAccountId.keys()])]
        .map((accountId) => {
          const current = currentByAccountId.get(accountId);
          const previous = previousByAccountId.get(accountId);
          const currentCents = Number(current?.amountCents) || 0;
          const previousCents = Number(previous?.amountCents) || 0;
          return {
            accountId,
            code: current?.code || previous?.code || '',
            name: current?.name || previous?.name || '',
            currentCents,
            previousCents,
            changeCents: currentCents - previousCents,
          };
        })
        .sort((a, b) => Math.abs(b.changeCents) - Math.abs(a.changeCents))
        .slice(0, 20);
    };
    const currentLiabilityItems = statements.balanceSheet.currentLiabilityItems;
    const previousLiabilityItems = previousStatements.balanceSheet.currentLiabilityItems;
    const periodComparison = {
      previousPeriod,
      profitAndLoss: {
        currentRevenueCents: statements.profitAndLoss.totalRevenueCents,
        previousRevenueCents: previousStatements.profitAndLoss.totalRevenueCents,
        revenueChangeCents:
          statements.profitAndLoss.totalRevenueCents -
          previousStatements.profitAndLoss.totalRevenueCents,
        currentOperatingExpensesCents:
          statements.profitAndLoss.totalOperatingExpensesCents,
        previousOperatingExpensesCents:
          previousStatements.profitAndLoss.totalOperatingExpensesCents,
        operatingExpensesChangeCents:
          statements.profitAndLoss.totalOperatingExpensesCents -
          previousStatements.profitAndLoss.totalOperatingExpensesCents,
        expenseAccounts: compareAccountItems(currentExpenseItems, previousExpenseItems),
      },
      balanceSheet: {
        currentCurrentLiabilitiesCents:
          statements.balanceSheet.totalCurrentLiabilitiesCents,
        previousCurrentLiabilitiesCents:
          previousStatements.balanceSheet.totalCurrentLiabilitiesCents,
        currentLiabilitiesChangeCents:
          statements.balanceSheet.totalCurrentLiabilitiesCents -
          previousStatements.balanceSheet.totalCurrentLiabilitiesCents,
        currentLiabilityAccounts: compareAccountItems(
          currentLiabilityItems,
          previousLiabilityItems
        ),
      },
    };
    const topExpenseAccounts = [...currentExpenseItems]
      .filter((item) => item.amountCents > 0)
      .sort((a, b) => b.amountCents - a.amountCents)
      .slice(0, 10)
      .map((item) => ({
        code: item.code,
        name: item.name,
        amountCents: item.amountCents,
      }));
    const activeExpenseInvoiceStatuses = new Set([
      'approved',
      'sent',
      'partially_paid',
      'overdue',
      'paid',
    ]);
    const topExpenseInvoices = invoicesInPeriod
      .filter(
        (invoice) =>
          invoice.direction === 'purchase' &&
          !['purchase_order', 'quotation', 'credit_note'].includes(invoice.docKind) &&
          activeExpenseInvoiceStatuses.has(String(invoice.status))
      )
      .sort((a, b) => (Number(b.totalCents) || 0) - (Number(a.totalCents) || 0))
      .slice(0, 10)
      .map((invoice) => ({
        invoiceNumber: invoice.invoiceNumber,
        supplier: invoice.contactName,
        issueDate: invoice.issueDate,
        status: invoice.status,
        totalCents: Number(invoice.totalCents) || 0,
        lines: Array.isArray(invoice.linesJson)
          ? invoice.linesJson.slice(0, 10).map((line: any) => ({
              description: line.description,
              lineTotalCents: Number(line.lineTotalCents) || 0,
            }))
          : [],
      }));

    const receivablesOver60Days = arAgeing.items.filter((item) => item.daysOverdue > 60);
    const receivablesByCustomer = new Map<
      string,
      {
        customer: string;
        invoiceCount: number;
        totalOutstandingCents: number;
        oldestDaysOverdue: number;
        invoices: Array<{ invoiceNumber: string; dueDate: string; daysOverdue: number; outstandingCents: number }>;
      }
    >();
    for (const item of receivablesOver60Days) {
      const customer = String(item.contactName || 'Unknown customer').trim();
      const group = receivablesByCustomer.get(customer) || {
        customer,
        invoiceCount: 0,
        totalOutstandingCents: 0,
        oldestDaysOverdue: 0,
        invoices: [],
      };
      group.invoiceCount += 1;
      group.totalOutstandingCents += item.outstandingCents;
      group.oldestDaysOverdue = Math.max(group.oldestDaysOverdue, item.daysOverdue);
      group.invoices.push({
        invoiceNumber: item.invoiceNumber,
        dueDate: item.dueDate,
        daysOverdue: item.daysOverdue,
        outstandingCents: item.outstandingCents,
      });
      receivablesByCustomer.set(customer, group);
    }
    const customerInvoiceLimit = 20;
    const customersOver60Days = [...receivablesByCustomer.values()]
      .sort((a, b) => b.totalOutstandingCents - a.totalOutstandingCents)
      .slice(0, 100);

    const postedJournalsById = new Map(
      journals
        .filter((journal) => journal.status === 'posted' || journal.status === 'reversed')
        .map((journal) => [String(journal.id), journal] as const)
    );
    const accountsById = new Map(accounts.map((account) => [account.id, account] as const));
    const getTransactionContext = (
      accountIds: Set<number>,
      sortBy: 'date' | 'amount'
    ) => {
      const matchingLines = journalLines.flatMap((line: any) => {
        const accountId = Number(line.accountId);
        const journal = postedJournalsById.get(String(line.journalId));
        if (
          !journal ||
          !accountIds.has(accountId) ||
          String(journal.entryDate || '') < tb.startDate ||
          String(journal.entryDate || '') > tb.endDate
        ) {
          return [];
        }
        const account = accountsById.get(accountId);
        return [{
          journalNumber: journal.journalNumber,
          entryDate: journal.entryDate,
          journalDescription: journal.description,
          sourceModule: journal.sourceModule,
          accountCode: account?.code || '',
          accountName: account?.name || '',
          description: line.description || journal.description,
          debitCents: Number(line.debitCents) || 0,
          creditCents: Number(line.creditCents) || 0,
        }];
      });
      matchingLines.sort((a, b) =>
        sortBy === 'date'
          ? String(b.entryDate).localeCompare(String(a.entryDate))
          : Math.abs(b.debitCents - b.creditCents) -
            Math.abs(a.debitCents - a.creditCents)
      );
      return {
        totalCount: matchingLines.length,
        truncated: matchingLines.length > 100,
        records: matchingLines.slice(0, 100),
      };
    };
    const unusualAccountIds = new Set(
      tb.rows
        .filter((row) => row.unusualBalance || row.isSuspense)
        .map((row) => row.accountId)
    );
    const expenseAccountIds = new Set(currentExpenseItems.map((item) => item.accountId));
    const currentLiabilityAccountIds = new Set(
      currentLiabilityItems.map((item) => item.accountId)
    );
    const monthlyExpenseTotals = new Map<
      string,
      {
        month: string;
        totalCents: number;
        accounts: Map<number, { code: string; name: string; amountCents: number }>;
      }
    >();
    for (const line of journalLines) {
      const journal = postedJournalsById.get(String(line.journalId));
      const accountId = Number(line.accountId);
      if (
        !journal ||
        !expenseAccountIds.has(accountId) ||
        String(journal.entryDate || '') < tb.startDate ||
        String(journal.entryDate || '') > tb.endDate
      ) {
        continue;
      }
      const account = accountsById.get(accountId);
      if (!account) continue;

      const month = String(journal.entryDate).slice(0, 7);
      const bucket = monthlyExpenseTotals.get(month) || {
        month,
        totalCents: 0,
        accounts: new Map<number, { code: string; name: string; amountCents: number }>(),
      };
      const amountCents = (Number(line.debitCents) || 0) - (Number(line.creditCents) || 0);
      const accountTotal = bucket.accounts.get(accountId) || {
        code: account.code,
        name: account.name,
        amountCents: 0,
      };
      accountTotal.amountCents += amountCents;
      bucket.accounts.set(accountId, accountTotal);
      bucket.totalCents += amountCents;
      monthlyExpenseTotals.set(month, bucket);
    }
    const monthlyExpenseTrend = [...monthlyExpenseTotals.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((bucket) => ({
        month: bucket.month,
        totalCents: bucket.totalCents,
        topAccounts: [...bucket.accounts.values()]
          .sort((a, b) => Math.abs(b.amountCents) - Math.abs(a.amountCents))
          .slice(0, 5),
      }));
    const moduleRecords = {
      unusualAccounts: tb.rows
        .filter((row) => row.unusualBalance || row.isSuspense)
        .map((row) => ({
          code: row.code,
          name: row.name,
          accountType: row.accountType,
          normalBalance: row.normalBalance,
          netBalanceCents: row.netBalanceCents,
          unusualBalance: row.unusualBalance,
          isSuspense: row.isSuspense,
        })),
      unusualAccountTransactions: getTransactionContext(unusualAccountIds, 'date'),
      topExpenseAccounts,
      topExpenseInvoices,
      monthlyExpenseTrend,
      expenseTransactions: getTransactionContext(expenseAccountIds, 'amount'),
      receivablesOver60Days: {
        customerCount: receivablesByCustomer.size,
        omittedCustomerCount: Math.max(0, receivablesByCustomer.size - customersOver60Days.length),
        truncated:
          receivablesByCustomer.size > customersOver60Days.length ||
          customersOver60Days.some((customer) => customer.invoices.length > customerInvoiceLimit),
        customers: customersOver60Days.map((customer) => ({
          ...customer,
          invoices: [...customer.invoices]
            .sort((a, b) => b.daysOverdue - a.daysOverdue)
            .slice(0, customerInvoiceLimit),
          omittedInvoiceCount: Math.max(0, customer.invoices.length - customerInvoiceLimit),
        })),
      },
      currentLiabilityTransactions: getTransactionContext(currentLiabilityAccountIds, 'amount'),
      periodComparison,
    };

    const currentYearStart = `${new Date().getUTCFullYear()}-01-01`;
    const today = new Date().toISOString().slice(0, 10);
    const forecast =
      tb.startDate === currentYearStart && tb.endDate >= today
        ? buildForecastFromStatements(statements, arAgeing, apAgeing)
        : [];

    const businessProfile = buildBusinessProfile(org as any);
    let rentalContext: Record<string, any> | undefined;
    if (getActiveCapabilities(org.industries, org.industry).some((c) => c.id === 'rental_management')) {
      // Rental records are optional; a missing or unreadable collection must not break AI chat.
      const [rentalUnits, rentalLeases] = await Promise.all([
        fetchOrgSubcollection<RentalUnit>(orgDocId, 'rentalUnits').catch(() => [] as RentalUnit[]),
        fetchOrgSubcollection<RentalLease>(orgDocId, 'rentalLeases').catch(() => [] as RentalLease[]),
      ]);
      const today = new Date().toISOString().slice(0, 10);
      const rentalInvoices: RentalInvoice[] = invRows
        .filter((invoice) => invoice.direction === 'sales' && invoice.rentalLeaseId != null)
        .map((invoice) => ({
          id: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          rentalLeaseId: invoice.rentalLeaseId,
          rentalPeriodKey: invoice.rentalPeriodKey,
          contactName: invoice.contactName,
          issueDate: String(invoice.issueDate || ''),
          dueDate: String(invoice.dueDate || ''),
          status: String(invoice.status || ''),
          totalCents: Number(invoice.totalCents) || 0,
          paidCents: Number(invoice.paidCents) || 0,
          remindersSent: Array.isArray(invoice.remindersSent) ? invoice.remindersSent : [],
        }));
      const rentalInvoiceIds = new Set(rentalInvoices.map((invoice) => String(invoice.id)));
      const rentalPayments = journals
        .filter(
          (journal) =>
            journal.status === 'posted' &&
            journal.sourceModule === 'payments' &&
            rentalInvoiceIds.has(String(journal.sourceRecordId))
        )
        .map((journal) => ({
          invoiceId: journal.sourceRecordId,
          amountCents: Number(journal.totalDebitCents) || 0,
          paidDate: String(journal.entryDate || ''),
        }));
      if (rentalUnits.length || rentalLeases.length || rentalInvoices.length) {
        const occupiedUnitIds = new Set(
          rentalLeases.filter((lease) => lease.status === 'active').map((lease) => String(lease.unitId))
        );
        const vacantUnits = rentalUnits
          .filter((unit) => !occupiedUnitIds.has(String(unit.id)))
          .map((unit) => ({
            unitId: unit.id,
            propertyName: unit.propertyName,
            unitLabel: unit.label,
            marketRentCents: Number(unit.marketRentCents) || 0,
          }));
        rentalContext = {
          dashboard: computeRentalDashboard({
            units: rentalUnits,
            leases: rentalLeases,
            invoices: rentalInvoices,
            payments: rentalPayments,
            today,
          }),
          vacantUnits,
          pendingReminders: getPendingReminders({ invoices: rentalInvoices, leases: rentalLeases, today }).slice(0, 50),
          activeLeaseCount: rentalLeases.filter((lease) => lease.status === 'active').length,
        };
      }
    }

    const salesDocuments = [...invRows]
      .filter((invoice) => invoice.direction === 'sales')
      .sort((a, b) => String(b.issueDate || '').localeCompare(String(a.issueDate || '')))
      .slice(0, 40)
      .map((invoice) => ({
        id: invoice.id,
        docKind: invoice.docKind,
        invoiceNumber: invoice.invoiceNumber,
        contactName: invoice.contactName,
        issueDate: invoice.issueDate,
        dueDate: invoice.dueDate,
        status: invoice.status,
        totalCents: Number(invoice.totalCents) || 0,
        paidCents: Number(invoice.paidCents) || 0,
        outstandingCents: Math.max(
          0,
          (Number(invoice.totalCents) || 0) - (Number(invoice.paidCents) || 0)
        ),
        lines: Array.isArray(invoice.linesJson)
          ? invoice.linesJson.slice(0, 12).map((line: any) => ({
              description: line.description,
              quantity: line.quantity,
              unitPriceCents: Number(line.unitPriceCents) || 0,
              lineTotalCents: Number(line.lineTotalCents) || 0,
            }))
          : [],
      }));

    const priorMsgs: Array<{ role: 'user' | 'assistant'; content: string; createdAt: string; draftAction?: Record<string, any> }> =
      existingConv?.messagesJson || [];
    const isFirstConversation =
      priorMsgs.length === 0 && (!existingConvSnap || existingConvSnap.empty);

    const aiRes = await callServerAi<{ reply: any }>('/ai/chat', {
      organizationName: org.name,
      currency: org.currency,
      accountingBasis: org.accountingBasis,
      country: org.country,
      registeredEmail: dbUser.email || '',
      question,
      history: priorMsgs.map((m) => ({ role: m.role, content: m.content })),
      isFirstConversation,
      screenContext,
      driveAiContext: body.driveAiContext ?? null,
      inboxEmailsContext: Array.isArray(body.inboxEmailsContext) ? body.inboxEmailsContext : null,
      financialContext: {
        trialBalance: tb,
        statements,
        arAgeing,
        apAgeing,
        recentJournals,
        taxConfigs: configs,
        screenContext,
        moduleData: {
          businessProfile,
          ...(rentalContext ? { rental: rentalContext } : {}),
          contextualRecords: moduleRecords,
          cloudDocuments: cloudDocs.slice(0, 20).map((d: any) => ({
            title: d.title || d.fileName,
            category: d.docCategory,
            fiscalYear: d.fiscalYear,
            driveWebViewLink: d.driveWebViewLink || '',
            extractionStatus: d.extractionStatus,
            extractedData: d.extractedDataJson || null,
          })),
          contactsSample: contacts.slice(0, 60).map((c: any) => ({
            id: c.id,
            name: c.name,
            type: c.contactType,
            email: c.email || '',
            phone: c.phone || '',
            paymentTermsDays: Number(c.paymentTermsDays) || 30,
          })),
          recentInvoices,
          salesDocuments,
          recentJournals,
          banking: {
            accounts: bankAccounts.map((account) => ({
              bankName: account.bankName,
              accountName: account.accountName,
              accountId: account.accountId,
              currency: account.currency,
              openingBalanceCents: Number(account.openingBalanceCents) || 0,
            })),
            recentTransactions: recentBankTransactions,
            unreconciledCount: bankTransactionsInPeriod.filter(
              (transaction) => transaction.status !== 'reconciled'
            ).length,
          },
          payroll: {
            available: canViewPayrollInsights,
            recentRuns: recentPayrollRuns,
          },
          fixedAssets: {
            count: fixedAssets.length,
            activeCount: fixedAssets.filter((asset) => asset.status === 'active').length,
            purchaseCostCents: fixedAssets.reduce(
              (sum, asset) => sum + (Number(asset.purchaseCostCents) || 0),
              0
            ),
            accumulatedDepreciationCents: fixedAssets.reduce(
              (sum, asset) => sum + (Number(asset.accumulatedDepCents) || 0),
              0
            ),
            recentAssets: fixedAssets.slice(0, 20).map((asset) => ({
              name: asset.name,
              category: asset.category,
              purchaseDate: asset.purchaseDate,
              purchaseCostCents: Number(asset.purchaseCostCents) || 0,
              accumulatedDepCents: Number(asset.accumulatedDepCents) || 0,
              status: asset.status,
            })),
          },
          liabilities: liabilities.slice(0, 20).map((liability) => ({
            lenderName: liability.lenderName,
            liabilityType: liability.liabilityType,
            outstandingCents: Number(liability.outstandingCents) || 0,
            interestRateBps: Number(liability.interestRateBps) || 0,
            startDate: liability.startDate,
            maturityDate: liability.maturityDate,
            status: liability.status,
          })),
          inventory: {
            itemCount: inventoryItems.length,
            stockValueCents: inventoryItems.reduce(
              (sum, item) =>
                sum +
                (Number(item.quantityOnHand) || 0) * (Number(item.unitCostCents) || 0),
              0
            ),
            items: inventoryItems.slice(0, 60).map((item) => ({
              sku: item.sku,
              name: item.name,
              quantityOnHand: Number(item.quantityOnHand) || 0,
              unitCostCents: Number(item.unitCostCents) || 0,
              sellingPriceCents: Number(item.sellingPriceCents) || 0,
            })),
            recentMovements: recentInventoryMovements,
          },
          taxation: {
            configs: configs.map((config) => ({
              taxType: config.taxType,
              name: config.name,
              rateBps: Number(config.rateBps) || 0,
              isActive: Boolean(config.isActive),
            })),
            recentFilings: taxFilings
              .slice()
              .filter(
                (filing) =>
                  !dateRange ||
                  (String(filing.endDate || '') >= dateRange.startDate &&
                    String(filing.startDate || '') <= dateRange.endDate)
              )
              .sort((a, b) => String(b.endDate || '').localeCompare(String(a.endDate || '')))
              .slice(0, 12)
              .map((filing) => ({
                taxType: filing.taxType,
                periodLabel: filing.periodLabel,
                startDate: filing.startDate,
                endDate: filing.endDate,
                estimatedLiabilityCents: Number(filing.estimatedLiabilityCents) || 0,
                assessedLiabilityCents: Number(filing.assessedLiabilityCents) || 0,
                status: filing.status,
              })),
          },
          budgets: budgetRows.slice(0, 40).map((budget) => ({
            name: budget.name,
            fiscalYear: budget.fiscalYear,
            monthIndex: budget.monthIndex,
            accountId: budget.accountId,
            budgetCents: Number(budget.budgetCents) || 0,
            department: budget.department,
          })),
          forecast,
          businessManager: (() => {
            const pulse = computeBusinessManagerPulse({
              tasks: businessTasks,
              complianceItems,
              arAgeing,
              apAgeing,
              bankTransactions,
              inventoryItems,
              journals,
              employees: canViewPayrollInsights ? employees : [],
              payrollRuns,
              contacts,
              taxFilings,
              budgets: budgetRows,
              statements,
            });
            return {
              openTasksCount: pulse.openTasksCount,
              overdueTasksCount: pulse.overdueTasksCount,
              openComplianceCount: pulse.openComplianceCount,
              overdueComplianceCount: pulse.overdueComplianceCount,
              dueSoonComplianceCount: pulse.dueSoonComplianceCount,
              activeEmployeesCount: employees.filter((e: any) => e.status === 'active').length,
              customersCount: pulse.customersCount,
              suppliersCount: pulse.suppliersCount,
              lowStockCount: pulse.lowStockCount,
              unreconciledBankCount: pulse.unreconciledBankCount,
              priorityAlerts: pulse.actionAlerts.slice(0, 15),
              openTasks: businessTasks
                .filter((t) => t.status !== 'done')
                .slice(0, 20)
                .map((t) => ({
                  id: t.id,
                  title: t.title,
                  category: t.category,
                  priority: t.priority,
                  status: t.status,
                  dueDate: t.dueDate,
                  assignedToName: t.assignedToName,
                })),
              complianceObligations: complianceItems.slice(0, 20).map((c) => ({
                id: c.id,
                title: c.title,
                authority: c.authority,
                category: c.category,
                frequency: c.frequency,
                dueDate: c.dueDate,
                status: computeEffectiveComplianceStatus(c),
                referenceNumber: c.referenceNumber,
              })),
            };
          })(),
        },
      },
    });
    const aiResult = aiRes.reply;

    const nowIso = new Date().toISOString();
    const draftActionPayload: Record<string, any> = {};
    if (aiResult.classificationTag) {
      draftActionPayload.classificationTag = aiResult.classificationTag;
    }
    if (aiResult.hasDraftJournal && aiResult.draftJournal) {
      Object.assign(draftActionPayload, aiResult.draftJournal);
    }
    if (aiResult.hasDraftTask && aiResult.draftTask) {
      draftActionPayload.draftTask = aiResult.draftTask;
    }
    if (aiResult.hasDraftEmail && aiResult.draftEmail) {
      draftActionPayload.draftEmail = aiResult.draftEmail;
    }
    if (aiResult.hasDraftSalesDoc && aiResult.draftSalesDoc) {
      draftActionPayload.draftSalesDoc = aiResult.draftSalesDoc;
    }

    const nextMsgs = [
      ...priorMsgs,
      { role: 'user' as const, content: question, createdAt: nowIso },
      {
        role: 'assistant' as const,
        content: String(aiResult.answerMarkdown || 'No response generated.'),
        createdAt: nowIso,
        ...(Object.keys(draftActionPayload).length > 0 ? { draftAction: draftActionPayload } : {}),
      },
    ];

    let savedConv: any;
    if (existingConv) {
      const convPath = `organizations/${orgDocId}/aiConversations/${existingConv.id}`;
      await wrapFs(OperationType.UPDATE, convPath, () =>
        updateDoc(doc(db, 'organizations', orgDocId, 'aiConversations', String(existingConv.id)), {
          messagesJson: nextMsgs,
          updatedAt: serverTimestamp(),
          ...(screenContext ? { screenContext } : {}),
        })
      );
      savedConv = {
        ...existingConv,
        messagesJson: nextMsgs,
        updatedAt: nowIso,
        ...(screenContext ? { screenContext } : {}),
      };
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
        ...(screenContext ? { screenContext } : {}),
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
