import { initializeApp, getApps } from 'firebase/app';
import {
  getAdditionalUserInfo,
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  getRedirectResult,
  linkWithCredential,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  signOut,
  unlink,
  type AuthCredential,
  type AuthError,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  canLinkPendingEmail,
  planCrossEmailProviderSeparation,
} from './accountSeparation';

export type WorkspaceProvider = 'google' | 'microsoft';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/tasks',
] as const;

export const MICROSOFT_WORKSPACE_SCOPES = [
  'User.Read',
  'Files.ReadWrite',
  'Mail.Send',
  'Mail.Read',
] as const;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
const firestoreDatabaseId =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-mybuk-1addd1cc-8c12-479f-b6b8-92ca10622a36';

function createFirestoreClient(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firestoreDatabaseId);
  }
}

export const db = createFirestoreClient();

export const googleAuthProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleAuthProvider.addScope(scope);
}

export const microsoftAuthProvider = new OAuthProvider('microsoft.com');
for (const scope of MICROSOFT_WORKSPACE_SCOPES) {
  microsoftAuthProvider.addScope(scope);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let activeConnectionTest: Promise<void> | null = null;

export async function reconnectFirestore(): Promise<void> {
  try {
    await enableNetwork(db);
  } catch {
    // Ignore transient reconnect errors
  }
}

async function testConnection(): Promise<void> {
  if (activeConnectionTest) return activeConnectionTest;
  activeConnectionTest = (async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
      if (error instanceof Error && error.message.includes('the client is offline')) {
        console.error('Please check your Firebase configuration.');
      }
    } finally {
      activeConnectionTest = null;
    }
  })();
  return activeConnectionTest;
}

void testConnection();

export interface WorkspaceSignInResult {
  user: User;
  idToken: string;
  workspaceAccessToken: string | null;
  provider: WorkspaceProvider;
  linkedProvider?: WorkspaceProvider;
}

export interface PendingAccountLinkInfo {
  email: string;
  pendingProvider: WorkspaceProvider;
  existingProvider: WorkspaceProvider;
}

interface StoredPendingAccountLink extends PendingAccountLinkInfo {
  credential: AuthCredential;
}

// OAuth access token kept in memory and restored for the current browser tab session.
let cachedWorkspaceAccessToken: string | null = null;
let cachedWorkspaceTokenExpiresAt = 0;
let cachedWorkspaceProvider: WorkspaceProvider | null = null;
let isSigningIn = false;
let activeAuthPopupPromise: Promise<WorkspaceSignInResult | null> | null = null;
let cachedRedirectResultPromise: Promise<Error | null> | null = null;

const WORKSPACE_SESSION_STORAGE_KEY = 'mybuk_workspace_session_v1';
let pendingAccountLink: StoredPendingAccountLink | null = null;

export function getPendingAccountLink(): PendingAccountLinkInfo | null {
  if (!pendingAccountLink) return null;
  return {
    email: pendingAccountLink.email,
    pendingProvider: pendingAccountLink.pendingProvider,
    existingProvider: pendingAccountLink.existingProvider,
  };
}

export function clearPendingAccountLink(): void {
  pendingAccountLink = null;
}

export function getLinkedProviders(): Array<{ providerId: string; email: string }> {
  const providers = auth.currentUser?.providerData || [];
  return providers
    .filter((p) => Boolean(p?.providerId))
    .map((p) => ({
      providerId: String(p.providerId),
      email: String(p.email || ''),
    }));
}

export async function unlinkWorkspaceProvider(
  provider: WorkspaceProvider
): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const providerId = provider === 'microsoft' ? 'microsoft.com' : 'google.com';
  await unlink(user, providerId);
}

function setInMemoryWorkspaceToken(
  token: string | null,
  expiresInSec = 3300,
  provider?: WorkspaceProvider
): void {
  cachedWorkspaceAccessToken = token;
  cachedWorkspaceTokenExpiresAt = token
    ? Date.now() + Math.max(60, expiresInSec - 60) * 1000
    : 0;
  if (provider) {
    cachedWorkspaceProvider = provider;
  }
  if (typeof window === 'undefined') return;
  try {
    if (!token) {
      window.sessionStorage.removeItem(WORKSPACE_SESSION_STORAGE_KEY);
      return;
    }
    window.sessionStorage.setItem(WORKSPACE_SESSION_STORAGE_KEY, JSON.stringify({
      token,
      expiresAt: cachedWorkspaceTokenExpiresAt,
      provider: cachedWorkspaceProvider,
    }));
  } catch {
    // Session storage can be unavailable in privacy-restricted browser contexts.
  }
}

export function inferProviderFromEmail(email?: string | null): WorkspaceProvider {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (/@(outlook|hotmail|live|msn)\./i.test(cleanEmail)) {
    return 'microsoft';
  }
  return 'google';
}

export function inferProviderFromUser(user?: User | null): WorkspaceProvider {
  const target = user ?? auth.currentUser;
  const providers = target?.providerData || [];
  if (providers.some((p) => p?.providerId === 'microsoft.com')) {
    return 'microsoft';
  }
  if (providers.some((p) => p?.providerId === 'google.com')) {
    return 'google';
  }
  return inferProviderFromEmail(target?.email);
}

export function getWorkspaceAccessToken(): string | null {
  if (!cachedWorkspaceAccessToken && typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(WORKSPACE_SESSION_STORAGE_KEY);
      if (raw) {
        const stored = JSON.parse(raw) as {
          token?: unknown;
          expiresAt?: unknown;
          provider?: unknown;
        };
        const token = typeof stored.token === 'string' ? stored.token : '';
        const expiresAt = typeof stored.expiresAt === 'number' ? stored.expiresAt : 0;
        const provider =
          stored.provider === 'google' || stored.provider === 'microsoft'
            ? stored.provider
            : null;
        if (token && expiresAt > Date.now()) {
          cachedWorkspaceAccessToken = token;
          cachedWorkspaceTokenExpiresAt = expiresAt;
          if (provider) cachedWorkspaceProvider = provider;
        } else {
          window.sessionStorage.removeItem(WORKSPACE_SESSION_STORAGE_KEY);
        }
      }
    } catch {
      // Ignore invalid or unavailable session storage.
    }
  }
  if (!cachedWorkspaceAccessToken) return null;
  if (cachedWorkspaceTokenExpiresAt && Date.now() >= cachedWorkspaceTokenExpiresAt) {
    cachedWorkspaceAccessToken = null;
    cachedWorkspaceTokenExpiresAt = 0;
    return null;
  }
  return cachedWorkspaceAccessToken;
}

export function getWorkspaceProvider(): WorkspaceProvider {
  return cachedWorkspaceProvider || inferProviderFromUser(auth.currentUser);
}

export function getWorkspaceDriveLabel(provider = getWorkspaceProvider()): string {
  return provider === 'microsoft' ? 'OneDrive' : 'Google Drive';
}

export function getWorkspaceMailLabel(provider = getWorkspaceProvider()): string {
  return provider === 'microsoft' ? 'Outlook' : 'Gmail';
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceAccessToken = null;
  cachedWorkspaceTokenExpiresAt = 0;
  cachedWorkspaceProvider = null;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(WORKSPACE_SESSION_STORAGE_KEY);
    } catch {
      // Ignore unavailable session storage.
    }
  }
}

function resolveInitialRedirectOnce(): Promise<Error | null> {
  if (cachedRedirectResultPromise) return cachedRedirectResultPromise;
  if (typeof window !== 'undefined' && window.self !== window.top) {
    cachedRedirectResultPromise = Promise.resolve(null);
    return cachedRedirectResultPromise;
  }
  const redirectRead = getRedirectResult(auth)
    .then((result) => {
      if (result) {
        const isMicrosoft =
          result.providerId === 'microsoft.com' ||
          result.user?.providerData?.some((p) => p?.providerId === 'microsoft.com');
        if (isMicrosoft) {
          const msCred = OAuthProvider.credentialFromResult(result);
          if (msCred?.accessToken) {
            setInMemoryWorkspaceToken(msCred.accessToken, 3300, 'microsoft');
          }
        } else {
          const gCred = GoogleAuthProvider.credentialFromResult(result);
          if (gCred?.accessToken) {
            setInMemoryWorkspaceToken(gCred.accessToken, 3300, 'google');
          }
        }
      }
      return null;
    })
    .catch((error: unknown) => {
      console.error('Authentication redirect sign-in failed:', error);
      return error instanceof Error ? error : new Error(String(error));
    });
  cachedRedirectResultPromise = Promise.race([
    redirectRead,
    new Promise<Error | null>((resolve) =>
      setTimeout(() => resolve(null), 3000)
    ),
  ]);
  return cachedRedirectResultPromise;
}

const SESSION_CLEANUP_KEY = 'mybuk_session_clean_v2';
let sessionCleanupDonePromise: Promise<boolean> | null = null;

function ensureOneTimeCleanSignOut(): Promise<boolean> {
  if (sessionCleanupDonePromise) return sessionCleanupDonePromise;
  sessionCleanupDonePromise = Promise.resolve(false);
  return sessionCleanupDonePromise;
}

export function initFirebaseAuth(
  onUserChange: (
    user: User | null,
    idToken: string | null,
    workspaceToken: string | null,
    redirectError?: Error | null
  ) => void
): () => void {
  const redirectResult = resolveInitialRedirectOnce();
  const initialCleanup = ensureOneTimeCleanSignOut();

  return onAuthStateChanged(auth, async (user) => {
    await initialCleanup;
    const redirectError = await redirectResult;
    if (!user || auth.currentUser?.uid !== user.uid) {
      clearWorkspaceAccessToken();
      onUserChange(null, null, null, redirectError);
      return;
    }

    const persistedPlan = planCrossEmailProviderSeparation({
      clickedProvider: 'microsoft',
      primaryEmail: user.email,
      providerData: user.providerData,
    });
    if (persistedPlan.shouldSeparate && persistedPlan.providerToUnlink) {
      try {
        await unlink(user, persistedPlan.providerToUnlink);
      } catch {
        // Ignore if requires recent login
      }
      clearPendingAccountLink();
      clearWorkspaceAccessToken();
      try {
        await signOut(auth);
      } catch {
        // Ignore
      }
      onUserChange(
        null,
        null,
        null,
        new Error(
          persistedPlan.userMessage ||
            'Separated linked accounts with different emails. Please sign in again.'
        )
      );
      return;
    }

    try {
      const idToken = await user.getIdToken();
      const workspaceToken = getWorkspaceAccessToken();
      if (!cachedWorkspaceProvider) {
        cachedWorkspaceProvider = inferProviderFromUser(user);
      }
      onUserChange(user, idToken, workspaceToken, redirectError);
    } catch {
      onUserChange(user, null, getWorkspaceAccessToken(), redirectError);
    }
  });
}

function formatWorkspaceAuthError(error: unknown, provider: WorkspaceProvider): Error {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return new Error(
      `This website domain (${host}) is not authorized in Firebase Authentication. Open Firebase Console → Authentication → Settings → Authorized domains and add "${host}". For local preview, use http://localhost:4173 instead of 127.0.0.1.`
    );
  }
  if (code === 'auth/operation-not-allowed') {
    return new Error(
      provider === 'microsoft'
        ? 'Outlook / Microsoft sign-in is not enabled yet in Firebase Authentication. Enable the Microsoft provider in the Firebase Console under Authentication > Sign-in method.'
        : 'Google sign-in is not enabled in Firebase Authentication.'
    );
  }
  if (code === 'auth/account-exists-with-different-credential') {
    const authErr = error as AuthError;
    const conflictEmail = String(
      (authErr?.customData as { email?: unknown } | undefined)?.email || ''
    ).trim();
    const pendingCred =
      provider === 'microsoft'
        ? OAuthProvider.credentialFromError(authErr)
        : GoogleAuthProvider.credentialFromError(authErr);
    const existingProvider: WorkspaceProvider =
      provider === 'microsoft' ? 'google' : 'microsoft';

    if (pendingCred) {
      pendingAccountLink = {
        email: conflictEmail,
        pendingProvider: provider,
        existingProvider,
        credential: pendingCred,
      };
      const existingLabel = existingProvider === 'google' ? 'Google (Gmail)' : 'Microsoft (Outlook)';
      const pendingLabel = provider === 'microsoft' ? 'Microsoft (Outlook & OneDrive)' : 'Google (Gmail & Drive)';
      return new Error(
        `An account${conflictEmail ? ` (${conflictEmail})` : ''} already exists using ${existingLabel}. Sign in once with ${existingLabel} below to automatically link ${pendingLabel} to your MyBUK account.`
      );
    }

    return new Error(
      `An account${conflictEmail ? ` (${conflictEmail})` : ''} already exists using a different sign-in provider. Sign in with the original provider you used.`
    );
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return new Error(
      provider === 'microsoft'
        ? 'Outlook / Microsoft sign-in was cancelled before completion.'
        : 'Google sign-in was cancelled before completion.'
    );
  }
  if (code === 'auth/user-cancelled') {
    return new Error(
      provider === 'microsoft'
        ? 'Microsoft permission consent was cancelled or blocked (auth/user-cancelled). Click Accept on the Microsoft permissions prompt, or check that your Azure App Registration allows Microsoft Graph delegated permissions (User.Read, Files.ReadWrite, Mail.Read, Mail.Send).'
        : 'Google permission consent was cancelled or denied (auth/user-cancelled). Please click Allow on the Google permissions prompt to continue.'
    );
  }
  const msg = error instanceof Error ? error.message : String(error || '');
  if (
    msg.includes('Pending promise was never set') ||
    code === 'auth/internal-error'
  ) {
    return new Error(
      provider === 'microsoft'
        ? 'Outlook / Microsoft sign-in popup was interrupted. Please click Continue with Microsoft (Outlook) again.'
        : 'Google sign-in popup was interrupted. Please try signing in again.'
    );
  }
  if (error instanceof Error) return error;
  return new Error(String(error || 'Authentication failed.'));
}

function requirePopupInEmbeddedPreview(): void {
  if (window.self !== window.top) {
    throw new Error(
      'Sign-in pop-up blocked. Allow pop-ups for this app and its hosting site in your browser, then try signing in again.'
    );
  }
}

function extractClickedEmail(result: UserCredential): string {
  try {
    const info = getAdditionalUserInfo(result);
    const profile = (info?.profile || {}) as Record<string, unknown>;
    return String(
      profile.email ||
        profile.mail ||
        profile.userPrincipalName ||
        profile.preferred_username ||
        ''
    ).trim();
  } catch {
    return '';
  }
}

async function enforceSameEmailProviders(
  result: UserCredential,
  clickedProvider: WorkspaceProvider
): Promise<void> {
  const plan = planCrossEmailProviderSeparation({
    clickedProvider,
    primaryEmail: result.user.email,
    clickedEmail: extractClickedEmail(result),
    providerData: result.user.providerData,
  });
  if (!plan.shouldSeparate || !plan.providerToUnlink) return;

  try {
    await unlink(result.user, plan.providerToUnlink);
  } catch {
    // Ignore unlink failure if already detached on server
  }

  if (plan.shouldSignOutAndRetry) {
    clearPendingAccountLink();
    clearWorkspaceAccessToken();
    try {
      await signOut(auth);
    } catch {
      // Ignore signOut error
    }
    throw new Error(
      plan.userMessage ||
        'Separated mismatched accounts. Please click sign-in once more.'
    );
  }
}

export async function signInWithGoogle(
  forceConsent = false,
  options?: { linkPending?: boolean; expectedEmail?: string }
): Promise<WorkspaceSignInResult | null> {
  if (activeAuthPopupPromise) {
    return activeAuthPopupPromise;
  }
  isSigningIn = true;
  let run: Promise<WorkspaceSignInResult | null> | null = null;
  run = (async (): Promise<WorkspaceSignInResult | null> => {
    try {
      const linkHintEmail =
        options?.linkPending &&
        pendingAccountLink?.existingProvider === 'google' &&
        pendingAccountLink.email
          ? pendingAccountLink.email
          : '';
      const currentGoogleEmail =
        inferProviderFromUser(auth.currentUser) === 'google'
          ? auth.currentUser?.email || ''
          : '';
      const hintEmail = options?.expectedEmail || linkHintEmail || currentGoogleEmail;
      const providerInstance = new GoogleAuthProvider();
      for (const scope of WORKSPACE_SCOPES) {
        providerInstance.addScope(scope);
      }
      if (forceConsent) {
        providerInstance.setCustomParameters({ prompt: 'consent select_account' });
      } else if (hintEmail) {
        providerInstance.setCustomParameters({
          prompt: 'select_account',
          login_hint: hintEmail,
        });
      } else {
        providerInstance.setCustomParameters({ prompt: 'select_account' });
      }
      let result: UserCredential;
      try {
        result = await signInWithPopup(auth, providerInstance);
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code || '')
            : '';
        if (
          code === 'auth/popup-closed-by-user' ||
          code === 'auth/cancelled-popup-request'
        ) {
          await signInWithRedirect(auth, providerInstance);
          return null;
        }
        if (
          typeof error !== 'object' ||
          error === null ||
          !('code' in error) ||
          error.code !== 'auth/popup-blocked'
        ) {
          throw formatWorkspaceAuthError(error, 'google');
        }
        requirePopupInEmbeddedPreview();
        await signInWithRedirect(auth, providerInstance);
        return null;
      }

      await enforceSameEmailProviders(result, 'google');

      if (pendingAccountLink && pendingAccountLink.pendingProvider === 'google') {
        pendingAccountLink = null;
      }

      const credential = GoogleAuthProvider.credentialFromResult(result);
      let linkedProvider: WorkspaceProvider | undefined;
      let linkedAccessToken: string | null = null;
      if (pendingAccountLink && pendingAccountLink.existingProvider === 'google') {
        const pending = pendingAccountLink;
        pendingAccountLink = null;
        const resultEmail =
          result.user.email ||
          result.user.providerData?.find((p) => p?.email)?.email ||
          '';
        if (canLinkPendingEmail(pending.email, resultEmail)) {
          try {
            const linkRes = await linkWithCredential(result.user, pending.credential);
            linkedProvider = pending.pendingProvider;
            const linkedCred =
              pending.pendingProvider === 'microsoft'
                ? OAuthProvider.credentialFromResult(linkRes)
                : GoogleAuthProvider.credentialFromResult(linkRes);
            linkedAccessToken =
              linkedCred?.accessToken ||
              (pending.credential as { accessToken?: string | null })?.accessToken ||
              null;
          } catch {
            // Non-blocking: Google sign-in succeeded even if pending link expired or was already linked
          }
        }
      }

      const idToken = await result.user.getIdToken();
      if (linkedProvider === 'microsoft' && linkedAccessToken) {
        cachedWorkspaceProvider = 'microsoft';
        setInMemoryWorkspaceToken(linkedAccessToken, 3300, 'microsoft');
      } else {
        cachedWorkspaceProvider = 'google';
        if (credential?.accessToken) {
          setInMemoryWorkspaceToken(credential.accessToken, 3300, 'google');
        }
      }
      return {
        user: result.user,
        idToken,
        workspaceAccessToken: getWorkspaceAccessToken(),
        provider: cachedWorkspaceProvider,
        ...(linkedProvider ? { linkedProvider } : {}),
      };
    } finally {
      isSigningIn = false;
      if (activeAuthPopupPromise === run) {
        activeAuthPopupPromise = null;
      }
    }
  })();
  activeAuthPopupPromise = run;
  return run;
}

export async function signInWithMicrosoft(
  forceConsent = false,
  options?: { basicProfileOnly?: boolean; linkPending?: boolean; expectedEmail?: string }
): Promise<WorkspaceSignInResult | null> {
  if (activeAuthPopupPromise) {
    return activeAuthPopupPromise;
  }
  isSigningIn = true;
  let run: Promise<WorkspaceSignInResult | null> | null = null;
  run = (async (): Promise<WorkspaceSignInResult | null> => {
    try {
      const basicOnly = Boolean(options?.basicProfileOnly);
      const linkHintEmail =
        options?.linkPending &&
        pendingAccountLink?.existingProvider === 'microsoft' &&
        pendingAccountLink.email
          ? pendingAccountLink.email
          : '';
      const currentMsEmail =
        inferProviderFromUser(auth.currentUser) === 'microsoft'
          ? auth.currentUser?.email || ''
          : '';
      const hintEmail = options?.expectedEmail || linkHintEmail || currentMsEmail;
      const providerInstance = new OAuthProvider('microsoft.com');
      const scopes = basicOnly ? (['User.Read'] as const) : MICROSOFT_WORKSPACE_SCOPES;
      for (const scope of scopes) {
        providerInstance.addScope(scope);
      }
      if (forceConsent) {
        providerInstance.setCustomParameters({ prompt: 'consent' });
      } else if (hintEmail) {
        providerInstance.setCustomParameters({ prompt: 'select_account', login_hint: hintEmail });
      } else {
        providerInstance.setCustomParameters({ prompt: 'select_account' });
      }
      let result: UserCredential;
      try {
        result = await signInWithPopup(auth, providerInstance);
      } catch (error) {
        const code =
          typeof error === 'object' && error !== null && 'code' in error
            ? String((error as { code?: unknown }).code || '')
            : '';
        if (
          code === 'auth/popup-closed-by-user' ||
          code === 'auth/cancelled-popup-request'
        ) {
          await signInWithRedirect(auth, providerInstance);
          return null;
        }
        if (
          typeof error !== 'object' ||
          error === null ||
          !('code' in error) ||
          error.code !== 'auth/popup-blocked'
        ) {
          throw formatWorkspaceAuthError(error, 'microsoft');
        }
        requirePopupInEmbeddedPreview();
        await signInWithRedirect(auth, providerInstance);
        return null;
      }

      await enforceSameEmailProviders(result, 'microsoft');

      if (pendingAccountLink && pendingAccountLink.pendingProvider === 'microsoft') {
        pendingAccountLink = null;
      }

      const credential = OAuthProvider.credentialFromResult(result);
      let linkedProvider: WorkspaceProvider | undefined;
      let linkedAccessToken: string | null = null;
      if (pendingAccountLink && pendingAccountLink.existingProvider === 'microsoft') {
        const pending = pendingAccountLink;
        pendingAccountLink = null;
        const resultEmail =
          result.user.email ||
          result.user.providerData?.find((p) => p?.email)?.email ||
          '';
        if (canLinkPendingEmail(pending.email, resultEmail)) {
          try {
            const linkRes = await linkWithCredential(result.user, pending.credential);
            linkedProvider = pending.pendingProvider;
            const linkedCred =
              pending.pendingProvider === 'google'
                ? GoogleAuthProvider.credentialFromResult(linkRes)
                : OAuthProvider.credentialFromResult(linkRes);
            linkedAccessToken =
              linkedCred?.accessToken ||
              (pending.credential as { accessToken?: string | null })?.accessToken ||
              null;
          } catch {
            // Non-blocking: Microsoft sign-in succeeded even if pending link expired or was already linked
          }
        }
      }

      const idToken = await result.user.getIdToken();
      if (linkedProvider === 'google' && linkedAccessToken) {
        cachedWorkspaceProvider = 'google';
        setInMemoryWorkspaceToken(linkedAccessToken, 3300, 'google');
      } else {
        cachedWorkspaceProvider = 'microsoft';
        if (!basicOnly && credential?.accessToken) {
          setInMemoryWorkspaceToken(credential.accessToken, 3300, 'microsoft');
        } else if (basicOnly) {
          clearWorkspaceAccessToken();
          cachedWorkspaceProvider = 'microsoft';
        }
      }
      return {
        user: result.user,
        idToken,
        workspaceAccessToken: basicOnly && !linkedAccessToken ? null : getWorkspaceAccessToken(),
        provider: cachedWorkspaceProvider,
        ...(linkedProvider ? { linkedProvider } : {}),
      };
    } finally {
      isSigningIn = false;
      if (activeAuthPopupPromise === run) {
        activeAuthPopupPromise = null;
      }
    }
  })();
  activeAuthPopupPromise = run;
  return run;
}

export async function signInWithWorkspaceProvider(
  provider: WorkspaceProvider = getWorkspaceProvider(),
  forceConsent = false,
  options?: { basicProfileOnly?: boolean; linkPending?: boolean; expectedEmail?: string }
) {
  return provider === 'microsoft'
    ? signInWithMicrosoft(forceConsent, options)
    : signInWithGoogle(forceConsent, {
        linkPending: options?.linkPending,
        expectedEmail: options?.expectedEmail,
      });
}

export async function getCurrentIdToken(forceRefresh = false): Promise<string | null> {
  const user = auth.currentUser;
  if (!user) return null;
  try {
    return await user.getIdToken(forceRefresh);
  } catch {
    return null;
  }
}

export async function signOutMyBuk(): Promise<void> {
  clearPendingAccountLink();
  clearWorkspaceAccessToken();
  await signOut(auth);
}

export async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function resetEmailPassword(email: string): Promise<void> {
  const normalizedEmail = email.trim();
  if (!normalizedEmail) throw new Error('Enter your email address.');

  const methods = await fetchSignInMethodsForEmail(auth, normalizedEmail);
  if (methods.length > 0 && !methods.includes('password')) {
    if (methods.includes('google.com')) {
      throw new Error('This account uses Google sign-in only. Password reset is managed by Google; continue with Google instead.');
    }
    if (methods.includes('microsoft.com')) {
      throw new Error('This account uses Microsoft sign-in only. Password reset is managed by Microsoft; continue with Microsoft instead.');
    }
  }

  const actionCodeSettings =
    typeof window !== 'undefined'
      ? {
          url: `${window.location.origin}${window.location.pathname}`,
          handleCodeInApp: false,
        }
      : undefined;

  await sendPasswordResetEmail(auth, normalizedEmail, actionCodeSettings);
}

export async function secureResetPasswordWithMyBuk(
  email: string,
  verificationText: string,
  newPassword: string
): Promise<{ success: boolean; message: string }> {
  const res = await fetch('/api/auth/secure-reset-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), verificationText: verificationText.trim(), newPassword }),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error || 'Password reset failed.');
  }
  return data;
}

export async function requestPasswordResetPin(email: string): Promise<{ success: boolean; message: string }> {
  const res = await fetch('/api/auth/request-password-reset-pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim() }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unable to send the password reset PIN.');
  return data;
}

export async function verifyPasswordResetPin(
  email: string,
  pin: string
): Promise<{ success: boolean; resetToken: string }> {
  const res = await fetch('/api/auth/verify-password-reset-pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), pin: pin.trim() }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unable to verify the password reset PIN.');
  return data;
}

export async function resetPasswordWithPin(
  email: string,
  resetToken: string,
  newPassword: string
): Promise<{ success: boolean; message: string }> {
  const res = await fetch('/api/auth/reset-password-with-pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: email.trim(), resetToken, newPassword }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Unable to reset the password.');
  return data;
}
