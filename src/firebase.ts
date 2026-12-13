import { initializeApp } from 'firebase/app';
import {
  getAuth,
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export interface FirebaseConfigStatus {
  configured: boolean;
  missingFields: string[];
  projectId: string;
  authDomain: string;
}

export function getFirebaseConfigStatus(): FirebaseConfigStatus {
  const missingFields: string[] = [];
  if (!firebaseConfig.apiKey || firebaseConfig.apiKey.includes('YOUR_')) missingFields.push('apiKey');
  if (!firebaseConfig.authDomain) missingFields.push('authDomain');
  if (!firebaseConfig.projectId || firebaseConfig.projectId === 'remixed-project-id') {
    missingFields.push('projectId');
  }
  if (!firebaseConfig.appId) missingFields.push('appId');
  if (!firebaseConfig.firestoreDatabaseId) missingFields.push('firestoreDatabaseId');

  return {
    configured: missingFields.length === 0,
    missingFields,
    projectId: firebaseConfig.projectId || '',
    authDomain: firebaseConfig.authDomain || '',
  };
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export interface ParsedAuthError {
  code: string;
  title: string;
  message: string;
  isUserCancelled: boolean;
  canTryRedirect: boolean;
  configHelp?: string;
}

export function parseFirebaseAuthError(error: unknown): ParsedAuthError {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || 'auth/unknown')
      : 'auth/unknown';
  const rawMessage = error instanceof Error ? error.message : String(error);
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return {
        code,
        title: 'Sign-in closed',
        message: 'You closed the Google sign-in window before finishing. You can retry anytime or continue in Guest Mode.',
        isUserCancelled: true,
        canTryRedirect: false,
      };
    case 'auth/cancelled-popup-request':
      return {
        code,
        title: 'Duplicate sign-in request',
        message: 'Another sign-in window was already open. Please complete sign-in in the active popup or click Retry.',
        isUserCancelled: true,
        canTryRedirect: false,
      };
    case 'auth/unauthorized-domain':
      return {
        code,
        title: 'Domain not authorized for Google Sign-In',
        message: `Firebase blocked Google Sign-In because "${host}" is not listed in Firebase Authorized Domains yet. Guest Mode still works completely.`,
        isUserCancelled: false,
        canTryRedirect: false,
        configHelp: `Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains (Project: ${firebaseConfig.projectId}).`,
      };
    case 'auth/popup-blocked':
      return {
        code,
        title: 'Browser blocked the sign-in popup',
        message: 'Your browser blocked the Google sign-in popup window. Allow popups for this site or try Redirect Sign-In.',
        isUserCancelled: false,
        canTryRedirect: true,
      };
    case 'auth/operation-not-allowed':
      return {
        code,
        title: 'Google provider is disabled',
        message: 'Google Sign-In is not enabled in this Firebase project yet. You can continue using Guest Mode.',
        isUserCancelled: false,
        canTryRedirect: false,
        configHelp: `Enable Google under Firebase Console → Authentication → Sign-in method (Project: ${firebaseConfig.projectId}).`,
      };
    case 'auth/invalid-api-key':
    case 'auth/app-not-authorized':
    case 'auth/configuration-not-found':
      return {
        code,
        title: 'Firebase configuration error',
        message: 'Firebase Authentication is not configured properly for this deployment. Guest Mode remains available.',
        isUserCancelled: false,
        canTryRedirect: false,
        configHelp: 'Verify apiKey, authDomain, projectId, and appId in firebase-applet-config.json.',
      };
    case 'auth/network-request-failed':
      return {
        code,
        title: 'Network error during sign-in',
        message: 'Could not reach Google Authentication servers. Check your internet connection and retry.',
        isUserCancelled: false,
        canTryRedirect: false,
      };
    case 'auth/web-storage-unsupported':
      return {
        code,
        title: 'Third-party cookies / storage blocked',
        message: 'Your browser blocked storage needed for Google Sign-In. Enable cookies or continue in Guest Mode.',
        isUserCancelled: false,
        canTryRedirect: false,
      };
    default:
      console.error('[SpeakUp Auth Error]', code, rawMessage);
      return {
        code,
        title: 'Google Sign-In failed',
        message: `Authentication failed (${code}). You can retry or continue learning in Guest Mode without signing in.`,
        isUserCancelled: false,
        canTryRedirect: code === 'auth/internal-error',
      };
  }
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export async function signInWithGoogle() {
  const status = getFirebaseConfigStatus();
  if (!status.configured) {
    const err = new Error(`Missing Firebase configuration: ${status.missingFields.join(', ')}`);
    (err as Error & { code?: string }).code = 'auth/configuration-not-found';
    throw err;
  }
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithGoogleRedirect() {
  return signInWithRedirect(auth, googleProvider);
}

export async function consumeGoogleRedirectResult() {
  try {
    return await getRedirectResult(auth);
  } catch (error) {
    throw parseFirebaseAuthError(error);
  }
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}
