import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

const configuredDatabaseId = import.meta.env.VITE_FIREBASE_DATABASE_ID?.trim();
const isValidDatabaseId =
  configuredDatabaseId === '(default)' ||
  Boolean(configuredDatabaseId && /^[a-z][a-z0-9-]{2,61}[a-z0-9]$/.test(configuredDatabaseId));
const firestoreDatabaseId = isValidDatabaseId ? configuredDatabaseId! : '(default)';

if (configuredDatabaseId && !isValidDatabaseId) {
  console.warn('Invalid VITE_FIREBASE_DATABASE_ID; using the default Firestore database.');
}

const missingFirebaseConfig = Object.entries(firebaseConfig)
  .filter(([, value]) => !value)
  .map(([key]) => key);

if (missingFirebaseConfig.length > 0) {
  throw new Error(
    `Missing Firebase configuration: ${missingFirebaseConfig.join(', ')}. Add your Firebase web app settings as VITE_FIREBASE_* environment variables.`
  );
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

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

let firestoreConnectionUnavailable = false;
const firestoreConnectionListeners = new Set<() => void>();

export function subscribeToFirestoreConnectionError(listener: () => void): () => void {
  firestoreConnectionListeners.add(listener);
  if (firestoreConnectionUnavailable) listener();
  return () => firestoreConnectionListeners.delete(listener);
}

export function clearFirestoreConnectionError(): void {
  firestoreConnectionUnavailable = false;
}

function reportFirestoreConnectionError(): void {
  firestoreConnectionUnavailable = true;
  for (const listener of firestoreConnectionListeners) listener();
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    clearFirestoreConnectionError();
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error(
        'Cloud Firestore is unreachable. Check that the Firestore API is enabled for this Firebase project and that its web API key is allowed to call firestore.googleapis.com.'
      );
      reportFirestoreConnectionError();
    }
  }
}

void testConnection();
