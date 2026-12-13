export interface SecurityTestCase {
  name: string;
  collection: 'catalog' | 'users' | 'subscriptions' | 'admins' | 'settings' | 'payment_gateways' | 'payment_gateway_secrets' | 'agent_registrations';
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_SPECS: SecurityTestCase[] = [
  {
    name: 'Unauthenticated Catalog Write',
    collection: 'catalog',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'hacked', title: 'Fake' },
  },
  {
    name: 'Non-Admin Movie Catalog Edit',
    collection: 'catalog',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { title: 'Tampered', type: 'movie' },
  },
  {
    name: 'Unpaid User Song Upload Without Active Pass',
    collection: 'catalog',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'song-unpaid', type: 'music', title: 'Song', artist: 'Artist', uploadedBy: 'uid1' },
  },
  {
    name: 'Music Uploader Movie Type Escalation',
    collection: 'catalog',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'movie-hack', type: 'movie', title: 'Movie', uploadedBy: 'uid1' },
  },
  {
    name: 'Self-Privilege Escalation on Registration',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { uid: 'uid1', role: 'admin', isSubscribed: true },
  },
  {
    name: 'Role Mutation Shadow Update',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { role: 'admin', shadowFlag: true },
  },
  {
    name: 'Email Spoofing Attack (Unverified Email)',
    collection: 'admins',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Cross-User PII Read',
    collection: 'users',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Blanket User List Scraping',
    collection: 'users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Invalid Document ID Poisoning',
    collection: 'catalog',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'bad$id!!' },
  },
  {
    name: 'Spoofed Subscription Price',
    collection: 'subscriptions',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { planId: 'all-movies', amountUgx: -10 },
  },
  {
    name: 'Cross-User Subscription Forgery',
    collection: 'subscriptions',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { userId: 'victimUid', planId: '30-mins', amountUgx: 1000 },
  },
  {
    name: 'Backdated Timestamp Spoofing',
    collection: 'subscriptions',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    name: 'Unbounded Array Resource Exhaustion',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { watchlistCount: 201 },
  },
  {
    name: 'Non-Admin Payment Gateway Read/Write',
    collection: 'payment_gateway_secrets',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'evil', algorithm: 'aes-256-gcm' },
  },
  {
    name: 'Non-Admin Pricing Plan Tampering',
    collection: 'settings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { plans: [{ id: 'free-all', label: 'Free', priceUgx: 1, subtitle: 'Hack', accessType: 'all-movies' }] },
  },
  {
    name: 'Non-Admin Navigation Tampering',
    collection: 'settings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { navigationItems: [{ id: 'evil', label: 'Evil', icon: 'globe', actionType: 'external-url', url: 'https://example.com' }] },
  },
  {
    name: 'Insecure Navigation External URL',
    collection: 'settings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { navigationItems: [{ id: 'bad-link', label: 'Bad', icon: 'globe', actionType: 'external-url', url: 'javascript:alert(1)' }] },
  },
  {
    name: 'Non-Admin Site Branding & Theme Tampering',
    collection: 'settings',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { branding: { siteName: 'Hacked Site' }, theme: { brandColor: '#000000' } },
  },
  {
    name: 'Cross-User Agent Registration PII List Scraping',
    collection: 'agent_registrations',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    name: 'Agent Registration Self-Approval Spoofing',
    collection: 'agent_registrations',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { id: 'reg-1', userId: 'uid1', fullName: 'Okello', phone: '0783018655', location: 'Kampala', businessName: '', status: 'approved' },
  },
  {
    name: 'Non-Admin Agent Registration Status Tampering',
    collection: 'agent_registrations',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'approved' },
  },
  {
    name: 'Non-Admin Agent Release Schedule Tampering',
    collection: 'catalog',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { agentExclusiveUntilMs: 9999999999999, agentAutoTargets: ['home', 'nigerian', 'action'] },
  },
];
