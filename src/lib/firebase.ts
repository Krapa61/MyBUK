import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  OAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
  type UserCredential,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export type WorkspaceProvider = 'google' | 'microsoft';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.readonly',
] as const;

export const MICROSOFT_WORKSPACE_SCOPES = [
  'User.Read',
  'Files.ReadWrite',
  'Mail.Send',
  'Mail.Read',
] as const;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(
  app,
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
    'ai-studio-mybuk-1addd1cc-8c12-479f-b6b8-92ca10622a36'
);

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

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

// Strictly in-memory OAuth access token (never written to localStorage/sessionStorage)
let cachedWorkspaceAccessToken: string | null = null;
let cachedWorkspaceProvider: WorkspaceProvider | null = null;
let isSigningIn = false;

export function inferProviderFromUser(user?: User | null): WorkspaceProvider {
  const target = user ?? auth.currentUser;
  const providers = target?.providerData || [];
  if (providers.some((p) => p?.providerId === 'microsoft.com')) {
    return 'microsoft';
  }
  const email = (target?.email || '').toLowerCase();
  if (
    providers.length === 0 &&
    /@(outlook|hotmail|live|msn)\./i.test(email)
  ) {
    return 'microsoft';
  }
  return 'google';
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function getWorkspaceProvider(): WorkspaceProvider {
  return cachedWorkspaceProvider || inferProviderFromUser(auth.currentUser);
}

export function getWorkspaceDriveLabel(provider = getWorkspaceProvider()): string {
  return provider === 'microsoft' ? 'OneDrive' : 'Google Drive';
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceAccessToken = null;
  cachedWorkspaceProvider = null;
}

export function initFirebaseAuth(
  onUserChange: (
    user: User | null,
    idToken: string | null,
    workspaceToken: string | null,
    redirectError?: Error | null
  ) => void
): () => void {
  const redirectResult = getRedirectResult(auth)
    .then((result) => {
      if (result) {
        const isMicrosoft =
          result.providerId === 'microsoft.com' ||
          result.user?.providerData?.some((p) => p?.providerId === 'microsoft.com');
        if (isMicrosoft) {
          const msCred = OAuthProvider.credentialFromResult(result);
          if (msCred?.accessToken) {
            cachedWorkspaceAccessToken = msCred.accessToken;
            cachedWorkspaceProvider = 'microsoft';
          }
        } else {
          const gCred = GoogleAuthProvider.credentialFromResult(result);
          if (gCred?.accessToken) {
            cachedWorkspaceAccessToken = gCred.accessToken;
            cachedWorkspaceProvider = 'google';
          }
        }
      }
      return null;
    })
    .catch((error: unknown) => {
      console.error('Authentication redirect sign-in failed:', error);
      return error instanceof Error ? error : new Error(String(error));
    });

  return onAuthStateChanged(auth, async (user) => {
    const redirectError = await redirectResult;
    if (!user) {
      cachedWorkspaceAccessToken = null;
      cachedWorkspaceProvider = null;
      onUserChange(null, null, null, redirectError);
      return;
    }
    try {
      const idToken = await user.getIdToken();
      if (!isSigningIn && !cachedWorkspaceAccessToken) {
        cachedWorkspaceAccessToken = null;
      }
      if (!cachedWorkspaceProvider) {
        cachedWorkspaceProvider = inferProviderFromUser(user);
      }
      void testConnection();
      onUserChange(user, idToken, cachedWorkspaceAccessToken, redirectError);
    } catch {
      onUserChange(user, null, cachedWorkspaceAccessToken, redirectError);
    }
  });
}

function formatWorkspaceAuthError(error: unknown, provider: WorkspaceProvider): Error {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  if (code === 'auth/operation-not-allowed') {
    return new Error(
      provider === 'microsoft'
        ? 'Outlook / Microsoft sign-in is not enabled yet in Firebase Authentication. Enable the Microsoft provider in the Firebase Console under Authentication > Sign-in method.'
        : 'Google sign-in is not enabled in Firebase Authentication.'
    );
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return new Error(
      'An account with this email already exists using a different sign-in provider. Sign in with the original provider you used.'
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

export async function signInWithGoogle(forceConsent = false): Promise<{
  user: User;
  idToken: string;
  workspaceAccessToken: string | null;
  provider: WorkspaceProvider;
} | null> {
  isSigningIn = true;
  try {
    googleAuthProvider.setCustomParameters({
      prompt: forceConsent ? 'consent select_account' : 'select_account',
    });
    let result: UserCredential;
    try {
      result = await signInWithPopup(auth, googleAuthProvider);
    } catch (error) {
      if (
        typeof error !== 'object' ||
        error === null ||
        !('code' in error) ||
        error.code !== 'auth/popup-blocked'
      ) {
        throw formatWorkspaceAuthError(error, 'google');
      }
      requirePopupInEmbeddedPreview();
      await signInWithRedirect(auth, googleAuthProvider);
      return null;
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    const idToken = await result.user.getIdToken();
    cachedWorkspaceProvider = 'google';
    if (credential?.accessToken) {
      cachedWorkspaceAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      idToken,
      workspaceAccessToken: cachedWorkspaceAccessToken,
      provider: 'google',
    };
  } finally {
    isSigningIn = false;
  }
}

export async function signInWithMicrosoft(forceConsent = false): Promise<{
  user: User;
  idToken: string;
  workspaceAccessToken: string | null;
  provider: WorkspaceProvider;
} | null> {
  isSigningIn = true;
  try {
    microsoftAuthProvider.setCustomParameters({
      prompt: forceConsent ? 'consent' : 'select_account',
    });
    let result: UserCredential;
    try {
      result = await signInWithPopup(auth, microsoftAuthProvider);
    } catch (error) {
      if (
        typeof error !== 'object' ||
        error === null ||
        !('code' in error) ||
        error.code !== 'auth/popup-blocked'
      ) {
        throw formatWorkspaceAuthError(error, 'microsoft');
      }
      requirePopupInEmbeddedPreview();
      await signInWithRedirect(auth, microsoftAuthProvider);
      return null;
    }

    const credential = OAuthProvider.credentialFromResult(result);
    const idToken = await result.user.getIdToken();
    cachedWorkspaceProvider = 'microsoft';
    if (credential?.accessToken) {
      cachedWorkspaceAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      idToken,
      workspaceAccessToken: cachedWorkspaceAccessToken,
      provider: 'microsoft',
    };
  } finally {
    isSigningIn = false;
  }
}

export async function signInWithWorkspaceProvider(
  provider: WorkspaceProvider = getWorkspaceProvider(),
  forceConsent = false
) {
  return provider === 'microsoft'
    ? signInWithMicrosoft(forceConsent)
    : signInWithGoogle(forceConsent);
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
  cachedWorkspaceAccessToken = null;
  cachedWorkspaceProvider = null;
  await signOut(auth);
}
