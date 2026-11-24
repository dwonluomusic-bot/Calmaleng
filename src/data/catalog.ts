export type MediaType = 'movie' | 'series';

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

export const CATALOG_ITEMS: CatalogItem[] = [
  {
    id: 'the-mechanic',
    title: 'THE MECHANIC',
    year: 2026,
    type: 'movie',
    genre: 'Action',
    duration: '1h 33m',
    rating: 'R',
    poster: '/images/poster_09.jpg',
    cast: ['Jason Statham', 'Ben Foster', 'Donald Sutherland'],
    synopsis:
      'An elite contract specialist takes on a reckless apprentice after his longtime mentor is assassinated, leading to an explosive showdown.',
  },
];

export const GENRE_FILTERS = ['All', 'Action', 'Romance', 'Historical', 'Drama', 'Thriller', 'Sci-Fi', 'Fantasy'] as const;
