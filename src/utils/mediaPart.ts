import type { CatalogItem } from '../data/catalog';

const ROMAN_PART_MAP: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
};

export function isVideoCatalogType(type?: string | null): boolean {
  return type === 'movie' || type === 'series';
}

function formatPartNumbersList(rawList: string): string {
  const tokens = rawList.match(/\d{1,2}/g);
  if (!tokens || tokens.length === 0) return '';
  const nums = tokens
    .map((t) => Number.parseInt(t, 10))
    .filter((n) => Number.isFinite(n) && n > 0 && n < 100);
  if (nums.length === 0) return '';
  if (nums.length === 1) return `P${nums[0]}`;

  const hasRangeSeparator = /^\s*\d{1,2}\s*(?:-|–|—|to)\s*\d{1,2}\s*$/i.test(rawList);
  if (nums.length === 2 && hasRangeSeparator) {
    return `P${nums[0]}–P${nums[1]}`;
  }
  if (nums.length === 2) {
    return `P${nums[0]} & P${nums[1]}`;
  }
  const head = nums.slice(0, -1).map((n) => `P${n}`).join(', ');
  return `${head} & P${nums[nums.length - 1]}`;
}

export function extractPartCode(title?: string | null): string {
  const raw = (title || '').trim();
  if (!raw) return '';

  const withoutTrailingYear = raw.replace(/\s*[\[(]?(?:19|20)\d{2}[\])]?\s*$/, '').trim();

  // Multi-part sequences with explicit Part/Pt prefix anywhere, or trailing at end (e.g. "1,2&3", "1 & 2", "1-3")
  const explicitMultiMatch = /\b(?:parts?|pts?\.?)\s*[-:#.]?\s*(\d{1,2}(?:\s*(?:,|&|and|-|–|—|to)\s*\d{1,2})+)\b/i.exec(
    withoutTrailingYear
  );
  if (explicitMultiMatch) {
    const formatted = formatPartNumbersList(explicitMultiMatch[1]);
    if (formatted) return formatted;
  }

  const trailingMultiMatch = /(?:^|[\s\-–—:#(])(\d{1,2}(?:\s*(?:,|&|and|-|–|—|to)\s*\d{1,2})+)\)?$/i.exec(
    withoutTrailingYear
  );
  if (trailingMultiMatch) {
    const formatted = formatPartNumbersList(trailingMultiMatch[1]);
    if (formatted) return formatted;
  }

  const explicitDigitMatch = /\b(?:part|pt\.?|episode|ep\.?|vol\.?|p)\s*[-:#.]?\s*(\d{1,3})\b/i.exec(
    withoutTrailingYear
  );
  if (explicitDigitMatch) {
    const num = Number.parseInt(explicitDigitMatch[1], 10);
    if (Number.isFinite(num) && num > 0 && num < 1000) {
      return `P${num}`;
    }
  }

  const explicitRomanMatch = /\b(?:part|pt\.?)\s*[-:#.]?\s*(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/i.exec(
    withoutTrailingYear
  );
  if (explicitRomanMatch) {
    const num = ROMAN_PART_MAP[explicitRomanMatch[1].toLowerCase()];
    if (num) {
      return `P${num}`;
    }
  }

  const trailingNumberMatch = /(?:^|[\s\-–—:#(])(\d{1,2})\)?$/.exec(withoutTrailingYear);
  if (trailingNumberMatch) {
    const num = Number.parseInt(trailingNumberMatch[1], 10);
    if (Number.isFinite(num) && num > 0 && num < 100) {
      return `P${num}`;
    }
  }

  return '';
}

export function getItemPartCode(item?: Pick<CatalogItem, 'type' | 'title'> | null): string {
  if (!item || !isVideoCatalogType(item.type)) return '';
  return extractPartCode(item.title);
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function getSafeVideoSynopsis(
  item?: Pick<CatalogItem, 'type' | 'title' | 'synopsis' | 'year' | 'genre'> | null
): string {
  if (!item) return '';
  const synopsis = (item.synopsis || '').trim();
  if (!synopsis) return '';
  if (!isVideoCatalogType(item.type)) return synopsis;

  const fullTitle = (item.title || '').trim();
  const baseTitle = fullTitle
    .replace(/\s*[\[(]?(?:19|20)\d{2}[\])]?\s*$/, '')
    .replace(/\s*(?:\b(?:parts?|pts?\.?|episode|ep\.?|vol\.?)\b.*|[\s\-–—:#(]*\d{1,2}(?:\s*(?:,|&|and|-|–|—|to)\s*\d{1,2})*\)?)$/i, '')
    .trim();

  let cleaned = synopsis;
  for (const candidate of [fullTitle, baseTitle]) {
    if (candidate && candidate.length >= 2) {
      cleaned = cleaned.replace(new RegExp(escapeRegex(candidate), 'gi'), '');
    }
  }

  cleaned = cleaned
    .replace(/^[\s·\-–—:|,]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  const metaEchoPattern = new RegExp(
    `^\\(?${item.year}\\)?(?:\\s*[·\\-–—|,]\\s*${escapeRegex(item.genre || '')})?$`,
    'i'
  );
  if (!cleaned || metaEchoPattern.test(cleaned) || /^\(?\d{4}\)?$/.test(cleaned)) {
    return '';
  }

  return cleaned;
}
