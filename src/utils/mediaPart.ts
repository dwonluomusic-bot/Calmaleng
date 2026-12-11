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

function stripTrailingYearIfNonEmpty(text: string): string {
  const match = /^(.+?)\s*[\[(]?(?:19|20)\d{2}[\])]?\s*$/.exec(text.trim());
  if (match && match[1].trim().length >= 2) {
    return match[1].trim();
  }
  return text.trim();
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

export function extractPartNumber(title?: string | null): number | null {
  const raw = (title || '').trim();
  if (!raw) return null;

  const withoutTrailingYear = stripTrailingYearIfNonEmpty(raw);

  const explicitMultiMatch = /\b(?:parts?|pts?\.?)\s*[-:#.]?\s*(\d{1,2}(?:\s*(?:,|&|and|-|–|—|to)\s*\d{1,2})+)\b/i.exec(
    withoutTrailingYear
  );
  if (explicitMultiMatch) {
    const firstDigit = /\d{1,2}/.exec(explicitMultiMatch[1]);
    if (firstDigit) {
      const num = Number.parseInt(firstDigit[0], 10);
      if (Number.isFinite(num) && num > 0 && num < 100) return num;
    }
  }

  const trailingMultiMatch = /(?:^|[\s\-–—:#(])(\d{1,2}(?:\s*(?:,|&|and|-|–|—|to)\s*\d{1,2})+)\)?$/i.exec(
    withoutTrailingYear
  );
  if (trailingMultiMatch) {
    const firstDigit = /\d{1,2}/.exec(trailingMultiMatch[1]);
    if (firstDigit) {
      const num = Number.parseInt(firstDigit[0], 10);
      if (Number.isFinite(num) && num > 0 && num < 100) return num;
    }
  }

  const explicitDigitMatch = /\b(?:part|pt\.?|episode|ep\.?|vol\.?|p)\s*[-:#.]?\s*(\d{1,3})\b/i.exec(
    withoutTrailingYear
  );
  if (explicitDigitMatch) {
    const num = Number.parseInt(explicitDigitMatch[1], 10);
    if (Number.isFinite(num) && num > 0 && num < 1000) {
      return num;
    }
  }

  const explicitRomanMatch = /\b(?:part|pt\.?)\s*[-:#.]?\s*(i|ii|iii|iv|v|vi|vii|viii|ix|x)\b/i.exec(
    withoutTrailingYear
  );
  if (explicitRomanMatch) {
    const num = ROMAN_PART_MAP[explicitRomanMatch[1].toLowerCase()];
    if (num) return num;
  }

  const trailingNumberMatch = /(?:^|[\s\-–—:#(])(\d{1,2})\)?$/.exec(withoutTrailingYear);
  if (trailingNumberMatch) {
    const num = Number.parseInt(trailingNumberMatch[1], 10);
    if (Number.isFinite(num) && num > 0 && num < 100) {
      return num;
    }
  }

  const trailingRomanMatch = /(?:^|[\s\-–—:#(])(ii|iii|iv|v|vi|vii|viii|ix|x)\)?$/i.exec(
    withoutTrailingYear
  );
  if (trailingRomanMatch) {
    const num = ROMAN_PART_MAP[trailingRomanMatch[1].toLowerCase()];
    if (num) return num;
  }

  return null;
}

export function extractPartCode(title?: string | null): string {
  const raw = (title || '').trim();
  if (!raw) return '';

  const withoutTrailingYear = stripTrailingYearIfNonEmpty(raw);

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

  const trailingRomanMatch = /(?:^|[\s\-–—:#(])(ii|iii|iv|v|vi|vii|viii|ix|x)\)?$/i.exec(
    withoutTrailingYear
  );
  if (trailingRomanMatch) {
    const num = ROMAN_PART_MAP[trailingRomanMatch[1].toLowerCase()];
    if (num) {
      return `P${num}`;
    }
  }

  return '';
}

export function extractBaseMovieTitle(title?: string | null): string {
  const raw = (title || '').trim();
  if (!raw) return '';

  const withoutTrailingYear = stripTrailingYearIfNonEmpty(raw);
  const stripped = withoutTrailingYear
    .replace(
      /\s*(?:\b(?:parts?|pts?\.?|episode|ep\.?|vol\.?)\b\s*[-:#.]?\s*(?:\d{1,3}(?:\s*(?:,|&|and|-|–|—|to)\s*\d{1,2})*|i|ii|iii|iv|v|vi|vii|viii|ix|x)\b.*|\b(?:p)\s*[-:#.]?\s*\d{1,3}\b.*|[\s\-–—:#(]+(?:\d{1,2}(?:\s*(?:,|&|and|-|–|—|to)\s*\d{1,2})*|ii|iii|iv|v|vi|vii|viii|ix|x)\)?)$/i,
      ''
    )
    .replace(/[\s\-–—:|,(]+$/, '')
    .trim();

  const finalTitle = stripTrailingYearIfNonEmpty(stripped);
  return finalTitle.length >= 2 ? finalTitle : withoutTrailingYear;
}

export function getNormalizedMovieBaseKey(title?: string | null): string {
  return extractBaseMovieTitle(title)
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function getMoviePartsForItem(
  item: CatalogItem | null | undefined,
  catalogItems: CatalogItem[]
): CatalogItem[] {
  if (!item || !isVideoCatalogType(item.type)) return [];
  const targetKey = getNormalizedMovieBaseKey(item.title);
  if (targetKey.length < 2) return [item];

  const byId = new Map<string, CatalogItem>();
  byId.set(item.id, item);

  for (const candidate of catalogItems) {
    if (!isVideoCatalogType(candidate.type)) continue;
    if (getNormalizedMovieBaseKey(candidate.title) === targetKey) {
      byId.set(candidate.id, candidate);
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const aPart = extractPartNumber(a.title) ?? 0;
    const bPart = extractPartNumber(b.title) ?? 0;
    if (aPart !== bPart) return aPart - bPart;
    return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
  });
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
  const baseTitle = extractBaseMovieTitle(fullTitle);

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
