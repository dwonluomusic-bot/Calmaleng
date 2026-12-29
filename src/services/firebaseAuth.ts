import type { User } from 'firebase/auth';
import { auth } from '../firebase';

export function getCurrentFirebaseUser(): User | null {
  return auth.currentUser;
}

/**
 * Returns the active Firebase Auth ID token for authenticated API calls.
 */
export async function getAuthBearerToken(forceRefresh = false): Promise<string> {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Please sign in first.');
  }
  const token = await user.getIdToken(forceRefresh);
  if (!token) {
    throw new Error('Please sign in first.');
  }
  return token;
}

export async function getApiAuthHeaders(forceRefresh = false): Promise<Record<string, string>> {
  const headers: Record<string, string> = {};
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken(forceRefresh);
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    } catch {
      // Leave header unset if token retrieval fails transiently
    }
  }
  return headers;
}
