export const MTN_LOGO_SRC = '/assets/aistudio/MTN_Group-Logo.wine_8572638a.png';
export const AIRTEL_LOGO_SRC = '/assets/aistudio/images__2__060c238e.jfif';

export type UgandaNetwork = 'mtn' | 'airtel';

const AIRTEL_PREFIXES = new Set(['70', '74', '75']);
const MTN_PREFIXES = new Set(['76', '77', '78', '79', '39']);

/**
 * Detects whether a Uganda phone number (in +256, 256, 0-prefixed, or bare local format)
 * belongs to MTN or Airtel as soon as the first two subscriber digits are entered.
 */
export function detectUgandaNetwork(raw: string): UgandaNetwork | undefined {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return undefined;

  const localDigits = digits.startsWith('256')
    ? digits.slice(3).replace(/^0/, '')
    : digits.startsWith('0')
      ? digits.slice(1)
      : digits;

  if (localDigits.length < 2) return undefined;

  const prefix = localDigits.slice(0, 2);
  if (AIRTEL_PREFIXES.has(prefix)) return 'airtel';
  if (MTN_PREFIXES.has(prefix)) return 'mtn';
  return undefined;
}

export function isMtnUgandaPhone(raw: string): boolean {
  return detectUgandaNetwork(raw) === 'mtn';
}

export function hasUgandaNetworkBadge(raw: string): boolean {
  return detectUgandaNetwork(raw) !== undefined;
}
