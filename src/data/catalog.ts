export type MediaType = 'movie' | 'series' | 'live-tv' | 'music';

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
    cast: ['NTV Uganda', 'Live Broadcast'],
    synopsis: 'Watch NTV Uganda live for breaking news, current affairs, talk shows, and prime-time entertainment.',
    streamUrl: 'https://www.youtube.com/@ntvuganda/live',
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
    cast: ['UBC Television Uganda', 'National Broadcast'],
    synopsis: 'Watch UBC Television Uganda live for national news, live sports coverage, public affairs, and cultural programming.',
    streamUrl: 'https://www.youtube.com/@ubctvuganda/live',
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
    cast: ['Wan Luo TV', '24/7 Channel'],
    synopsis: 'Stream Wan Luo TV live around the clock featuring Northern Uganda news, culture, films, and family entertainment.',
    streamUrl: 'https://stream.hydeinnovations.com/luotv-flussonic/index.m3u8',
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
    cast: ['Bukedde TV 1', 'Live Broadcast'],
    synopsis: 'Watch Bukedde TV 1 live for Luganda news bulletins, community stories, drama series, and local entertainment.',
    streamUrl: 'https://stream.hydeinnovations.com/bukedde1flussonic/index.m3u8',
  },
  {
    id: 'live-africa24-sport',
    title: 'AFRICA 24 SPORT',
    year: 2026,
    type: 'live-tv',
    genre: 'Sports',
    duration: 'Live 24/7',
    rating: 'LIVE',
    poster: '/images/channels/africa-24-sport.svg',
    cast: ['Africa 24 Sport', 'Live Sports Broadcast'],
    synopsis: 'Watch Africa 24 Sport live 24/7 for African and international football coverage, athletics, basketball, boxing, and live sports updates.',
    streamUrl: 'https://africa24.vedge.infomaniak.com/livecast/ik:africa24sport/manifest.m3u8',
  },
  {
    id: 'live-red-bull-tv',
    title: 'RED BULL TV',
    year: 2026,
    type: 'live-tv',
    genre: 'Sports',
    duration: 'Live 24/7',
    rating: 'LIVE',
    poster: '/images/channels/red-bull-tv.svg',
    cast: ['Red Bull TV', 'Live Action Sports'],
    synopsis: 'Stream Red Bull TV live 24/7 featuring motorsport rallies, championship competitions, extreme sports events, and athlete documentaries.',
    streamUrl: 'https://rbmn-live.akamaized.net/hls/live/590964/BoRB-AT/master.m3u8',
  },
];

export const DEFAULT_KAMPALA_SONGS: CatalogItem[] = [
  {
    id: 'kampala-music-kampala-nights',
    title: 'Kampala Nights',
    year: 2026,
    type: 'music',
    genre: 'Music',
    duration: '0:29',
    rating: 'FREE',
    poster: '/src/assets/images/kampala_nights_cover_1796565495073.jpg',
    artist: 'Eddy Kiggundu',
    cast: ['Eddy Kiggundu', 'Kampala Afrobeat'],
    synopsis: 'Upbeat Kampala Afrobeat anthem recorded for late-night drives across the city hills.',
    streamUrl: '/audio/kampala-nights.mp3',
    downloadUrl: '/audio/kampala-nights.mp3',
  },
  {
    id: 'kampala-music-kololo-breeze',
    title: 'Kololo Breeze',
    year: 2026,
    type: 'music',
    genre: 'Music',
    duration: '0:30',
    rating: 'FREE',
    poster: '/src/assets/images/kololo_breeze_cover_1796565494015.jpg',
    artist: 'Zahara Namukasa',
    cast: ['Zahara Namukasa', 'Kampala Afro-RnB'],
    synopsis: 'Smooth Kampala Afro-RnB groove inspired by golden twilight evenings over Kololo Hill.',
    streamUrl: '/audio/kololo-breeze.mp3',
    downloadUrl: '/audio/kololo-breeze.mp3',
  },
  {
    id: 'kampala-music-nakasero-fire',
    title: 'Nakasero Fire',
    year: 2025,
    type: 'music',
    genre: 'Music',
    duration: '0:29',
    rating: 'FREE',
    poster: '/src/assets/images/nakasero_fire_cover_1796565495417.jpg',
    artist: 'Bebe Ssemwogerere',
    cast: ['Bebe Ssemwogerere', 'Kampala Dancehall'],
    synopsis: 'High-energy Kampala dancehall brass and bassline built for sound systems downtown.',
    streamUrl: '/audio/nakasero-fire.mp3',
    downloadUrl: '/audio/nakasero-fire.mp3',
  },
  {
    id: 'kampala-music-entebbe-road',
    title: 'Entebbe Road',
    year: 2026,
    type: 'music',
    genre: 'Music',
    duration: '0:29',
    rating: 'FREE',
    poster: '/src/assets/images/entebbe_road_cover_1796565494515.jpg',
    artist: 'Luga Kingz',
    cast: ['Luga Kingz', 'Lugaflow Hip-Hop'],
    synopsis: 'Hard-hitting Lugaflow hip-hop instrumental blending Kampala street rhythm and kalimba melodies.',
    streamUrl: '/audio/entebbe-road.mp3',
    downloadUrl: '/audio/entebbe-road.mp3',
  },
  {
    id: 'kampala-music-munyonyo-sunset',
    title: 'Munyonyo Sunset',
    year: 2025,
    type: 'music',
    genre: 'Music',
    duration: '0:28',
    rating: 'FREE',
    poster: '/src/assets/images/munyonyo_sunset_cover_1796565495189.jpg',
    artist: 'Grace Nakato',
    cast: ['Grace Nakato', 'Acoustic Soul'],
    synopsis: 'Warm Ugandan acoustic guitar and adungu-inspired lakeside soul recorded near Munyonyo.',
    streamUrl: '/audio/munyonyo-sunset.mp3',
    downloadUrl: '/audio/munyonyo-sunset.mp3',
  },
  {
    id: 'kampala-music-ntinda-groove',
    title: 'Ntinda Groove',
    year: 2026,
    type: 'music',
    genre: 'Music',
    duration: '0:28',
    rating: 'FREE',
    poster: '/src/assets/images/ntinda_groove_cover_1796565495474.jpg',
    artist: 'DJ Kato & Cindy V',
    cast: ['DJ Kato & Cindy V', 'Kampala Afro-Amapiano'],
    synopsis: 'Infectious Kampala Afro-Amapiano log-drum session crafted for Ntinda weekend sets.',
    streamUrl: '/audio/ntinda-groove.mp3',
    downloadUrl: '/audio/ntinda-groove.mp3',
  },
];

export const CATALOG_ITEMS: CatalogItem[] = [];

export const GENRE_FILTERS = ['All', 'Action', 'Romance', 'Historical', 'Drama', 'Thriller', 'Sci-Fi', 'Fantasy'] as const;
