export interface AuthProviderInfo {
  providerId: string;
  email?: string | null;
  displayName?: string | null;
}

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  photoURL: string | null;
  emailVerified: boolean;
  isAnonymous: boolean;
  tenantId?: string | null;
  providerData: AuthProviderInfo[];
  getIdToken: (forceRefresh?: boolean) => Promise<string>;
  reload?: () => Promise<void>;
}
