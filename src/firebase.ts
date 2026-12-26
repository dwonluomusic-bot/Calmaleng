import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  doc,
  enableNetwork,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
const databaseId = firebaseConfig.firestoreDatabaseId || '(default)';

function createFirestoreInstance() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
        ignoreUndefinedProperties: true,
      },
      databaseId
    );
  } catch {
    return getFirestore(app, databaseId);
  }
}

export const db = createFirestoreInstance();
export const auth = getAuth(app);
export const storage = getStorage(app);
storage.maxUploadRetryTime = 8000;
storage.maxOperationRetryTime = 8000;

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void enableNetwork(db).catch(() => undefined);
  });
}

function isTransientConnectionError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as { code?: unknown }).code;
  const msg = error.message.toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('the client is offline') ||
    msg.includes('code=unavailable') ||
    msg.includes('could not reach cloud firestore')
  );
}

type FirestoreReachability = 'ok' | 'service-disabled' | 'unreachable';

async function verifyFirestoreRestReachable(): Promise<FirestoreReachability> {
  if (!firebaseConfig.projectId || !firebaseConfig.apiKey || typeof fetch !== 'function') {
    return 'unreachable';
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller && typeof window !== 'undefined'
      ? window.setTimeout(() => controller.abort(), 5000)
      : null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      firebaseConfig.projectId
    )}/databases/${encodeURIComponent(
      databaseId
    )}/documents/test/connection?key=${encodeURIComponent(firebaseConfig.apiKey)}`;
    const res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (res.status === 200) return 'ok';
    const body = (await res.text().catch(() => '')).toLowerCase();
    if (res.status === 404) {
      return body.includes('does not exist') ? 'service-disabled' : 'ok';
    }
    if (res.status === 403) {
      if (body.includes('missing or insufficient permissions')) {
        return 'ok';
      }
      if (
        body.includes('permission denied on the service') ||
        body.includes('service_disabled') ||
        body.includes('access_denied')
      ) {
        return 'service-disabled';
      }
    }
    return 'unreachable';
  } catch {
    return 'unreachable';
  } finally {
    if (timer !== null && typeof window !== 'undefined') {
      window.clearTimeout(timer);
    }
  }
}

let hasStartedConnectionTest = false;

async function testConnection() {
  if (typeof window === 'undefined' || hasStartedConnectionTest) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    window.addEventListener(
      'online',
      () => {
        void testConnection();
      },
      { once: true }
    );
    return;
  }
  if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        document.removeEventListener('visibilitychange', onVisible);
        void testConnection();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return;
  }

  hasStartedConnectionTest = true;

  const probe = async () => {
    await getDocFromServer(doc(db, 'test', 'connection'));
  };

  try {
    await probe();
  } catch (error) {
    if (!isTransientConnectionError(error)) return;
    const retryDelaysMs = [1500, 2500];
    let lastError: unknown = error;
    for (const delayMs of retryDelaysMs) {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      await enableNetwork(db).catch(() => undefined);
      await new Promise((resolve) => window.setTimeout(resolve, delayMs));
      try {
        await probe();
        return;
      } catch (retryError) {
        lastError = retryError;
        if (!isTransientConnectionError(retryError)) return;
      }
    }
    if (
      lastError instanceof Error &&
      lastError.message.toLowerCase().includes('the client is offline') &&
      (typeof navigator === 'undefined' || navigator.onLine !== false)
    ) {
      const reachability = await verifyFirestoreRestReachable();
      if (reachability === 'service-disabled') {
        console.warn(
          `Cloud Firestore database "${databaseId}" is not yet enabled or accessible for project "${firebaseConfig.projectId}". Create the database and publish firestore.rules in Firebase Console.`
        );
      } else if (reachability === 'unreachable') {
        console.error('Please check your Firebase configuration or network connection.');
      }
    }
  }
}

if (typeof window !== 'undefined') {
  if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        void testConnection();
      },
      { once: true }
    );
  } else {
    window.setTimeout(() => {
      void testConnection();
    }, 0);
  }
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


