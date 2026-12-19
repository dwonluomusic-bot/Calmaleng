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

export const KAMPALA_TOP_ARTISTS = [
  'All',
  'Eddy Kenzo',
  'Jose Chameleone',
  'Bebe Cool',
  'Bobi Wine',
  'Sheebah',
  'Spice Diana',
  'Azawi',
  'Winnie Nwagi',
  'Fik Fameica',
  'Alien Skin',
] as const;

function ugMusicVideo(opts: {
  slug: string;
  artist: string;
  title: string;
  year: number;
  youtubeId: string;
  synopsis?: string;
}): CatalogItem {
  return {
    id: `ug-mv-${opts.slug}`,
    title: opts.title,
    artist: opts.artist,
    year: opts.year,
    type: 'music',
    genre: 'Music Video',
    duration: 'Music Video',
    rating: 'FREE',
    poster: `https://i.ytimg.com/vi/${opts.youtubeId}/hqdefault.jpg`,
    cast: [opts.artist, 'Kampala', 'Ugandan Music'],
    synopsis: opts.synopsis || `Official music video for ${opts.title} by ${opts.artist} (${opts.year}).`,
    streamUrl: `https://www.youtube.com/watch?v=${opts.youtubeId}`,
  };
}

export const DEFAULT_KAMPALA_SONGS: CatalogItem[] = [
  // Eddy Kenzo
  ugMusicVideo({
    slug: 'eddy-kenzo-sitya-loss',
    artist: 'Eddy Kenzo',
    title: 'Sitya Loss',
    year: 2014,
    youtubeId: 'ex0NwMcf8iE',
    synopsis: 'Breakthrough Ugandan Afro-pop anthem and viral dance visual from Eddy Kenzo and the Ghetto Kids.',
  }),
  ugMusicVideo({
    slug: 'eddy-kenzo-tweyagale',
    artist: 'Eddy Kenzo',
    title: 'Tweyagale',
    year: 2020,
    youtubeId: 'VAzRKql3vpY',
  }),
  ugMusicVideo({
    slug: 'eddy-kenzo-mbilo-mbilo',
    artist: 'Eddy Kenzo',
    title: 'Mbilo Mbilo',
    year: 2015,
    youtubeId: '-TzL_Vs8UO4',
  }),
  ugMusicVideo({
    slug: 'eddy-kenzo-weekend',
    artist: 'Eddy Kenzo',
    title: 'Weekend',
    year: 2021,
    youtubeId: 'j9uqal42Ygg',
  }),

  // Jose Chameleone
  ugMusicVideo({
    slug: 'jose-chameleone-valu-valu',
    artist: 'Jose Chameleone',
    title: 'Valu Valu',
    year: 2012,
    youtubeId: 'VzKhEPuSl3U',
  }),
  ugMusicVideo({
    slug: 'jose-chameleone-wale-wale',
    artist: 'Jose Chameleone',
    title: 'Wale Wale',
    year: 2014,
    youtubeId: 'YNThM5A0IVI',
  }),
  ugMusicVideo({
    slug: 'jose-chameleone-tubonge',
    artist: 'Jose Chameleone',
    title: 'Tubonge',
    year: 2013,
    youtubeId: 'pY-MpSD_eh0',
  }),
  ugMusicVideo({
    slug: 'jose-chameleone-badilisha',
    artist: 'Jose Chameleone',
    title: 'Badilisha',
    year: 2008,
    youtubeId: 'H0PUjvdMbfw',
  }),

  // Bebe Cool
  ugMusicVideo({
    slug: 'bebe-cool-love-you-everyday',
    artist: 'Bebe Cool',
    title: 'Love You Everyday',
    year: 2014,
    youtubeId: 'xpq1cgJ28eg',
  }),
  ugMusicVideo({
    slug: 'bebe-cool-kabulengane',
    artist: 'Bebe Cool',
    title: 'Kabulengane',
    year: 2016,
    youtubeId: 'ksQUDsKb6Nk',
  }),
  ugMusicVideo({
    slug: 'bebe-cool-pass-n-go',
    artist: 'Bebe Cool',
    title: 'Pass N Go',
    year: 2017,
    youtubeId: '7r7xUDCnz7c',
  }),
  ugMusicVideo({
    slug: 'bebe-cool-easy',
    artist: 'Bebe Cool',
    title: 'Easy',
    year: 2019,
    youtubeId: 'I3RFlRzrVSM',
  }),

  // Bobi Wine
  ugMusicVideo({
    slug: 'bobi-wine-kyarenga',
    artist: 'Bobi Wine',
    title: 'Kyarenga',
    year: 2018,
    youtubeId: '5cpY_mMDLcc',
  }),
  ugMusicVideo({
    slug: 'bobi-wine-tuliyambala-engule',
    artist: 'Bobi Wine',
    title: 'Tuliyambala Engule',
    year: 2019,
    youtubeId: 'jJcqew3dQ9g',
  }),
  ugMusicVideo({
    slug: 'bobi-wine-kiwani',
    artist: 'Bobi Wine',
    title: 'Kiwani',
    year: 2007,
    youtubeId: 'a4JjtiG1DK4',
  }),
  ugMusicVideo({
    slug: 'bobi-wine-specioza',
    artist: 'Bobi Wine',
    title: 'Specioza',
    year: 2017,
    youtubeId: 'tGd-5ZZbycU',
  }),

  // Sheebah
  ugMusicVideo({
    slug: 'sheebah-nkwatako',
    artist: 'Sheebah',
    title: 'Nkwatako',
    year: 2016,
    youtubeId: 'FBl2bEerZlw',
  }),
  ugMusicVideo({
    slug: 'sheebah-nakyuka',
    artist: 'Sheebah',
    title: 'Nakyuka',
    year: 2020,
    youtubeId: 'xEZYvafRcaE',
  }),
  ugMusicVideo({
    slug: 'sheebah-muwe',
    artist: 'Sheebah',
    title: 'Muwe',
    year: 2017,
    youtubeId: 'HWAhHUqZevM',
  }),
  ugMusicVideo({
    slug: 'sheebah-wankona',
    artist: 'Sheebah',
    title: 'Wankona',
    year: 2018,
    youtubeId: 'rpsEAw4fCGI',
  }),

  // Spice Diana
  ugMusicVideo({
    slug: 'spice-diana-siri-regular',
    artist: 'Spice Diana',
    title: 'Siri Regular',
    year: 2022,
    youtubeId: 'wKJ-JZFQlYw',
  }),
  ugMusicVideo({
    slug: 'spice-diana-body',
    artist: 'Spice Diana',
    title: 'Body (ft. Nince Henry)',
    year: 2021,
    youtubeId: 'HX5VIB0Soe8',
  }),
  ugMusicVideo({
    slug: 'spice-diana-jangu-ondabe',
    artist: 'Spice Diana',
    title: 'Jangu Ondabe',
    year: 2019,
    youtubeId: 'YUYGcuW0oNM',
  }),
  ugMusicVideo({
    slug: 'spice-diana-kwata-wano',
    artist: 'Spice Diana',
    title: 'Kwata Wano',
    year: 2020,
    youtubeId: 'Lf7LqAvQrDI',
  }),

  // Azawi
  ugMusicVideo({
    slug: 'azawi-slow-dancing',
    artist: 'Azawi',
    title: 'Slow Dancing',
    year: 2021,
    youtubeId: '2kcvIQfH3HU',
  }),
  ugMusicVideo({
    slug: 'azawi-quinamino',
    artist: 'Azawi',
    title: 'Quinamino',
    year: 2020,
    youtubeId: 'jqdoFumhwxw',
  }),
  ugMusicVideo({
    slug: 'azawi-repeat-it',
    artist: 'Azawi',
    title: 'Repeat It',
    year: 2020,
    youtubeId: '2vuoQIBQ7xA',
  }),
  ugMusicVideo({
    slug: 'azawi-bamututte',
    artist: 'Azawi',
    title: 'Bamututte',
    year: 2021,
    youtubeId: 't9qOVGJ4_9Y',
  }),

  // Winnie Nwagi
  ugMusicVideo({
    slug: 'winnie-nwagi-musawo',
    artist: 'Winnie Nwagi',
    title: 'Musawo',
    year: 2016,
    youtubeId: 'sYoVWW-x0O0',
  }),
  ugMusicVideo({
    slug: 'winnie-nwagi-matala',
    artist: 'Winnie Nwagi',
    title: 'Matala',
    year: 2018,
    youtubeId: 'C2UIcaOs6qo',
  }),
  ugMusicVideo({
    slug: 'winnie-nwagi-jangu',
    artist: 'Winnie Nwagi',
    title: 'Jangu',
    year: 2019,
    youtubeId: 'TiGuohZoqb4',
  }),
  ugMusicVideo({
    slug: 'winnie-nwagi-fire-dancer',
    artist: 'Winnie Nwagi',
    title: 'Fire Dancer (ft. Slim Prince)',
    year: 2018,
    youtubeId: 'YRCZ2fFc19k',
  }),

  // Fik Fameica
  ugMusicVideo({
    slug: 'fik-fameica-property',
    artist: 'Fik Fameica',
    title: 'Property',
    year: 2018,
    youtubeId: 'y-Zk9Y04iPc',
  }),
  ugMusicVideo({
    slug: 'fik-fameica-omu-bwati',
    artist: 'Fik Fameica',
    title: 'Omu Bwati (ft. Patoranking)',
    year: 2019,
    youtubeId: 'l6SheuC1peA',
  }),
  ugMusicVideo({
    slug: 'fik-fameica-kutama',
    artist: 'Fik Fameica',
    title: 'Kutama',
    year: 2018,
    youtubeId: 'DX6Ex06Cx2Y',
  }),
  ugMusicVideo({
    slug: 'fik-fameica-tonsukuma',
    artist: 'Fik Fameica',
    title: 'Tonsukuma',
    year: 2018,
    youtubeId: '5itl0lazqd8',
  }),

  // Alien Skin
  ugMusicVideo({
    slug: 'alien-skin-sitya-danger',
    artist: 'Alien Skin',
    title: 'Sitya Danger',
    year: 2022,
    youtubeId: 'u1-N44Vhh04',
  }),
  ugMusicVideo({
    slug: 'alien-skin-party',
    artist: 'Alien Skin',
    title: 'Party',
    year: 2023,
    youtubeId: 'QU3ZaHnx410',
  }),
  ugMusicVideo({
    slug: 'alien-skin-tonkaka',
    artist: 'Alien Skin',
    title: 'Tonkaka',
    year: 2022,
    youtubeId: '9i2bXIs5z8s',
  }),
  ugMusicVideo({
    slug: 'alien-skin-tulabise',
    artist: 'Alien Skin',
    title: 'Tulabise',
    year: 2022,
    youtubeId: 'WciD0_hvXMU',
  }),
];

export const CATALOG_ITEMS: CatalogItem[] = [];

export const GENRE_FILTERS = ['All', 'Action', 'Romance', 'Historical', 'Drama', 'Thriller', 'Sci-Fi', 'Fantasy'] as const;
