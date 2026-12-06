export type MediaType = 'movie' | 'series' | 'live-tv';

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
  streamUrl?: string;
  downloadUrl?: string;
  episodes?: Episode[];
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
];

export const DEFAULT_LIVE_TV_CHANNELS: CatalogItem[] = [
  {
    id: 'live-ntv',
    title: 'NTV',
    year: 2026,
    type: 'live-tv',
    genre: 'News & Entertainment',
    duration: 'Live 24/7',
    rating: 'LIVE',
    poster: '/images/channels/ntv.svg',
    cast: ['NTV News', 'Live Broadcast'],
    synopsis: 'Watch NTV live for breaking news, current affairs, talk shows, and prime-time entertainment.',
  },
  {
    id: 'live-ubc',
    title: 'UBC',
    year: 2026,
    type: 'live-tv',
    genre: 'National TV',
    duration: 'Live 24/7',
    rating: 'LIVE',
    poster: '/images/channels/ubc.svg',
    cast: ['UBC Television', 'National Broadcast'],
    synopsis: 'Watch UBC live for national news, live sports coverage, public affairs, and cultural programming.',
  },
  {
    id: 'live-wanluo-tv',
    title: 'WANLUO TV',
    year: 2026,
    type: 'live-tv',
    genre: 'Movies & Culture',
    duration: 'Live 24/7',
    rating: 'LIVE',
    poster: '/images/channels/wanluo-tv.svg',
    cast: ['Wanluo Movies', '24/7 Channel'],
    synopsis: 'Stream WANLUO TV live around the clock featuring curated films, dramas, music, and family entertainment.',
  },
  {
    id: 'live-bukkede',
    title: 'BUKKEDE',
    year: 2026,
    type: 'live-tv',
    genre: 'News & Luganda',
    duration: 'Live 24/7',
    rating: 'LIVE',
    poster: '/images/channels/bukkede.svg',
    cast: ['Bukedde TV', 'Live Broadcast'],
    synopsis: 'Watch BUKKEDE live for Luganda news bulletins, community stories, drama series, and local entertainment.',
  },
];

export const CATALOG_ITEMS: CatalogItem[] = [];

export const GENRE_FILTERS = ['All', 'Action', 'Romance', 'Historical', 'Drama', 'Thriller', 'Sci-Fi', 'Fantasy'] as const;
