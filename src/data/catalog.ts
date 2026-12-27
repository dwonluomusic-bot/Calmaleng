export type MediaType = 'movie' | 'series' | 'live-tv' | 'music' | 'short';
export type AgentReleaseTarget = 'home' | 'nigerian' | 'action';

export const AGENT_EXCLUSIVE_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;
export const DEFAULT_AGENT_AUTO_TARGETS: AgentReleaseTarget[] = ['home', 'nigerian', 'action'];

export function isNigerianCatalogItem(item: { genre?: string | null }): boolean {
  const g = (item.genre || '').trim().toLowerCase();
  return g.includes('nigerian') || g.includes('nigeria') || g.includes('nollywood');
}

export function isActionCatalogItem(item: { genre?: string | null }): boolean {
  const g = (item.genre || '').trim().toLowerCase();
  return g.includes('action');
}

export function inferAgentAutoTargetsFromGenre(genre?: string | null): AgentReleaseTarget[] {
  const targets: AgentReleaseTarget[] = ['home'];
  if (isNigerianCatalogItem({ genre })) {
    targets.push('nigerian');
  }
  if (isActionCatalogItem({ genre })) {
    targets.push('action');
  }
  return targets;
}

export interface Episode {
  number: number;
  title: string;
  duration: string;
  synopsis: string;
  streamUrl?: string;
  downloadUrl?: string;
}

export interface CatalogItem {
  id: string;
  title: string;
  year: number;
  type: MediaType;
  genre: string;
  duration: string;
  rating: string;
  poster: string;
  cast: string[];
  synopsis: string;
  artist?: string;
  uploadedBy?: string;
  streamUrl?: string;
  downloadUrl?: string;
  episodes?: Episode[];
  createdAtMs?: number;
  agentExclusiveUntilMs?: number;
  agentAutoTargets?: AgentReleaseTarget[];
  isNew?: boolean;
}

export const RETIRED_DEFAULT_CATALOG_IDS: readonly string[] = [
  'hard-target',
  'king-of-heart-1',
  'king-of-heart-2',
  'king-of-heart-3',
  'the-kings-woman-1',
  'the-kings-woman-2',
  'king-of-heart-4',
  'breaking-in',
  'juliet-and-romeo',
  'snow-white-huntsman',
  'battleground',
  'hard-target-2',
  'soldier',
  'kung-fu-games',
  'x-men-1',
  'kampala-music-kampala-nights',
  'kampala-music-kololo-breeze',
  'kampala-music-nakasero-fire',
  'kampala-music-entebbe-road',
  'kampala-music-munyonyo-sunset',
  'kampala-music-ntinda-groove',
  'dstv-mnet',
  'dstv-studio-universal',
  'dstv-mnet-city',
  'dstv-universal-tv',
  'dstv-africa-magic-epic',
  'dstv-africa-magic-urban',
  'dstv-africa-magic-family',
  'dstv-moja-love',
  'dstv-honey',
  'dstv-mnet-movies-2',
  'dstv-mnet-movies-3',
  'dstv-mnet-movies-4',
  'dstv-flix',
  'dstv-kix',
  'dstv-rok',
  'dstv-eva-plus',
  'dstv-novela-magic',
  'dstv-supersport-grandstand',
  'dstv-supersport-psl',
  'dstv-supersport-premier-league',
  'dstv-supersport-la-liga',
  'dstv-supersport-football',
  'dstv-supersport-variety-1',
  'dstv-supersport-variety-2',
  'dstv-supersport-variety-3',
  'dstv-supersport-variety-4',
  'dstv-supersport-action',
  'dstv-supersport-rugby',
  'dstv-supersport-cricket',
  'dstv-supersport-golf',
  'dstv-supersport-tennis',
  'dstv-supersport-motorsport',
  'dstv-pearl-magic-loko',
  'dstv-pearl-magic-prime',
  'dstv-maisha-magic-east',
  'dstv-ktn-news',
  'dstv-kbc-channel-1',
  'dstv-bbs-tv',
  'dstv-spark-tv',
  'dstv-cnbc-africa',
  'dstv-discovery-family',
  'dstv-curiosity-channel',
  'dstv-dreamworks',
  'dstv-disney-junior',
  'dstv-jimjam',
  'dstv-mtv-base',
  'dstv-trace-mziki',
  'dstv-trace-urban',
  'dstv-trace-gospel',
];

export const DEFAULT_LIVE_TV_CHANNELS: CatalogItem[] = [];

export const KAMPALA_TOP_ARTISTS = ['All'] as const;

export const DEFAULT_KAMPALA_SONGS: CatalogItem[] = [];

export const CATALOG_ITEMS: CatalogItem[] = [];

export const GENRE_FILTERS = ['All', 'Action', 'Romance', 'Historical', 'Drama', 'Thriller', 'Sci-Fi', 'Fantasy'] as const;
