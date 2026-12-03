import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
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

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

const app = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

export const googleAuthProvider = new GoogleAuthProvider();
for (const scope of WORKSPACE_SCOPES) {
  googleAuthProvider.addScope(scope);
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
let isSigningIn = false;

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function clearWorkspaceAccessToken(): void {
  cachedWorkspaceAccessToken = null;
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
        const credential = GoogleAuthProvider.credentialFromResult(result);
        if (credential?.accessToken) {
          cachedWorkspaceAccessToken = credential.accessToken;
        }
      }
      return null;
    })
    .catch((error: unknown) => {
      console.error('Google redirect sign-in failed:', error);
      return error instanceof Error ? error : new Error(String(error));
    });

  return onAuthStateChanged(auth, async (user) => {
    const redirectError = await redirectResult;
    if (!user) {
      cachedWorkspaceAccessToken = null;
      onUserChange(null, null, null, redirectError);
      return;
    }
    try {
      const idToken = await user.getIdToken();
      if (!isSigningIn && !cachedWorkspaceAccessToken) {
        cachedWorkspaceAccessToken = null;
      }
      void testConnection();
      onUserChange(user, idToken, cachedWorkspaceAccessToken, redirectError);
    } catch {
      onUserChange(user, null, cachedWorkspaceAccessToken, redirectError);
    }
  });
}

export async function signInWithGoogle(forceConsent = false): Promise<{
  user: User;
  idToken: string;
  workspaceAccessToken: string | null;
} | null> {
  isSigningIn = true;
  try {
    googleAuthProvider.setCustomParameters({
      prompt: forceConsent ? 'consent select_account' : 'select_account',
    });
    const isEmbedded = typeof window !== 'undefined' && window.self !== window.top;
    if (isEmbedded) {
      await signInWithRedirect(auth, googleAuthProvider);
      return null;
    }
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
        throw error;
      }
      await signInWithRedirect(auth, googleAuthProvider);
      return null;
    }

    const credential = GoogleAuthProvider.credentialFromResult(result);
    const idToken = await result.user.getIdToken();
    if (credential?.accessToken) {
      cachedWorkspaceAccessToken = credential.accessToken;
    }
    return {
      user: result.user,
      idToken,
      workspaceAccessToken: cachedWorkspaceAccessToken,
    };
  } finally {
    isSigningIn = false;
  }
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
  await signOut(auth);
}
