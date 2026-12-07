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

export const DSTV_LIVE_TV_CATEGORIES = [
  'All',
  'Local & East Africa',
  'Sports',
  'Movies',
  'Entertainment',
  'Drama & Novelas',
  'News & Business',
  'Docs & Lifestyle',
  'Kids & Family',
  'Music',
  'Faith',
] as const;

function dstvChannel(opts: {
  slug: string;
  title: string;
  channelNumber: number;
  genre: (typeof DSTV_LIVE_TV_CATEGORIES)[number];
  synopsis: string;
  streamUrl?: string;
  tags?: string[];
}): CatalogItem {
  const chTag = `DStv Ch ${opts.channelNumber}`;
  return {
    id: `dstv-${opts.slug}`,
    title: opts.title,
    year: 2026,
    type: 'live-tv',
    genre: opts.genre,
    duration: chTag,
    rating: 'LIVE',
    poster: `/images/channels/dstv-${opts.slug}.svg`,
    cast: [chTag, 'DStv', opts.genre, ...(opts.tags ?? [])],
    synopsis: opts.synopsis,
    ...(opts.streamUrl ? { streamUrl: opts.streamUrl } : {}),
  };
}

export const DEFAULT_LIVE_TV_CHANNELS: CatalogItem[] = [
  // Existing core Live TV channels (IDs preserved for compatibility)
  {
    id: 'live-ntv',
    title: 'NTV',
    year: 2026,
    type: 'live-tv',
    genre: 'Local & East Africa',
    duration: 'DStv Ch 283',
    rating: 'LIVE',
    poster: '/images/channels/ntv.svg',
    cast: ['DStv Ch 283', 'DStv', 'NTV Uganda', 'Live Broadcast'],
    synopsis: 'Watch NTV Uganda (DStv Ch 283) live for breaking news, current affairs, talk shows, and prime-time entertainment.',
    streamUrl: 'https://www.youtube.com/@ntvuganda/live',
  },
  {
    id: 'live-ubc',
    title: 'UBC',
    year: 2026,
    type: 'live-tv',
    genre: 'Local & East Africa',
    duration: 'DStv Ch 284',
    rating: 'LIVE',
    poster: '/images/channels/ubc.svg',
    cast: ['DStv Ch 284', 'DStv', 'UBC Television Uganda', 'National Broadcast'],
    synopsis: 'Watch UBC Television Uganda (DStv Ch 284) live for national news, live sports coverage, public affairs, and cultural programming.',
    streamUrl: 'https://www.youtube.com/@ubctvuganda/live',
  },
  {
    id: 'live-wanluo-tv',
    title: 'WANLUO TV',
    year: 2026,
    type: 'live-tv',
    genre: 'Local & East Africa',
    duration: 'Live 24/7',
    rating: 'LIVE',
    poster: '/images/channels/wanluo-tv.svg',
    cast: ['Wan Luo TV', '24/7 Channel', 'Local & East Africa'],
    synopsis: 'Stream Wan Luo TV live around the clock featuring Northern Uganda news, culture, films, and family entertainment.',
    streamUrl: 'https://stream.hydeinnovations.com/luotv-flussonic/index.m3u8',
  },
  {
    id: 'live-bukkede',
    title: 'BUKKEDE',
    year: 2026,
    type: 'live-tv',
    genre: 'Local & East Africa',
    duration: 'DStv Ch 287',
    rating: 'LIVE',
    poster: '/images/channels/bukkede.svg',
    cast: ['DStv Ch 287', 'DStv', 'Bukedde TV 1', 'Live Broadcast'],
    synopsis: 'Watch Bukedde TV 1 (DStv Ch 287) live for Luganda news bulletins, community stories, drama series, and local entertainment.',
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

  // --- DStv General Entertainment & Africa Magic (Live Streams Only) ---
  dstvChannel({
    slug: '1magic',
    title: '1MAGIC',
    channelNumber: 103,
    genre: 'Entertainment',
    synopsis: 'DStv Ch 103 bringing bold African dramas, reality hits, and gripping local and international storytelling.',
    streamUrl: 'https://www.youtube.com/@1Magic/live',
  }),
  dstvChannel({
    slug: 'bbc-brit',
    title: 'BBC BRIT',
    channelNumber: 120,
    genre: 'Entertainment',
    synopsis: 'DStv Ch 120 home of British factual entertainment, Top Gear, comedy, and unscripted originals.',
    streamUrl: 'https://www.youtube.com/@BBC/live',
  }),
  dstvChannel({
    slug: 'comedy-central',
    title: 'COMEDY CENTRAL',
    channelNumber: 122,
    genre: 'Entertainment',
    synopsis: 'DStv Ch 122 packed with stand-up specials, late-night satire, sitcoms, and animated comedy.',
    streamUrl: 'https://www.youtube.com/@ComedyCentral/live',
  }),
  dstvChannel({
    slug: 'e-entertainment',
    title: 'E! ENTERTAINMENT',
    channelNumber: 124,
    genre: 'Entertainment',
    synopsis: 'DStv Ch 124 covering pop culture, celebrity news, red carpets, and reality television.',
    streamUrl: 'https://www.youtube.com/@eentertainment/live',
  }),
  dstvChannel({
    slug: 'bet',
    title: 'BET',
    channelNumber: 129,
    genre: 'Entertainment',
    synopsis: 'DStv Ch 129 celebrating Black culture with music awards, original dramas, comedy, and reality series.',
    streamUrl: 'https://www.youtube.com/@BETNetworks/live',
  }),
  dstvChannel({
    slug: 'tlc',
    title: 'TLC ENTERTAINMENT',
    channelNumber: 135,
    genre: 'Entertainment',
    synopsis: 'DStv Ch 135 featuring real-life stories, weddings, transformations, and lifestyle reality shows.',
    streamUrl: 'https://www.youtube.com/@TLC/live',
  }),
  dstvChannel({
    slug: 'africa-magic-showcase',
    title: 'AFRICA MAGIC SHOWCASE',
    channelNumber: 151,
    genre: 'Entertainment',
    synopsis: 'DStv Ch 151 premiering top-tier African series, original dramas, and Nollywood blockbusters.',
    streamUrl: 'https://www.youtube.com/@AfricaMagic/live',
  }),

  // --- DStv Movies (Live Streams Only) ---
  dstvChannel({
    slug: 'mnet-movies-1',
    title: 'M-NET MOVIES 1',
    channelNumber: 104,
    genre: 'Movies',
    synopsis: 'DStv Ch 104 premiering the newest Hollywood blockbusters, award winners, and Sunday night premieres.',
    streamUrl: 'https://www.youtube.com/@MNetMovies/live',
  }),
  dstvChannel({
    slug: 'tnt-africa',
    title: 'TNT AFRICA',
    channelNumber: 137,
    genre: 'Movies',
    synopsis: 'DStv Ch 137 broadcasting Hollywood action, thriller, and blockbuster feature films 24/7.',
    streamUrl: 'https://www.youtube.com/@TNT/live',
  }),

  // --- DStv Drama, Novelas & Bollywood (Ch 118–167) ---
  dstvChannel({
    slug: 'telemundo',
    title: 'TELEMUNDO',
    channelNumber: 118,
    genre: 'Drama & Novelas',
    synopsis: 'DStv Ch 118 bringing passionate Latin telenovelas, romantic dramas, and thrilling sagas.',
    streamUrl: 'https://www.youtube.com/@Telemundo/live',
  }),
  dstvChannel({
    slug: 'tlnovelas',
    title: 'TLNOVELAS',
    channelNumber: 133,
    genre: 'Drama & Novelas',
    synopsis: 'DStv Ch 133 featuring iconic Mexican and Latin American drama serials dubbed in English.',
    streamUrl: 'https://www.youtube.com/@tlnovelas/live',
  }),
  dstvChannel({
    slug: 'kyknet-kie',
    title: 'KYKNET & KIE',
    channelNumber: 145,
    genre: 'Drama & Novelas',
    synopsis: 'DStv Ch 145 delivering popular soapies, drama series, comedies, and lifestyle shows.',
    streamUrl: 'https://www.youtube.com/@kykNET/live',
  }),
  dstvChannel({
    slug: 'zee-world',
    title: 'ZEE WORLD',
    channelNumber: 166,
    genre: 'Drama & Novelas',
    synopsis: 'DStv Ch 166 presenting Bollywood movies and hit Indian drama series tailored for African audiences.',
    streamUrl: 'https://www.youtube.com/@ZeeWorldOfficial/live',
  }),
  dstvChannel({
    slug: 'star-life',
    title: 'STAR LIFE',
    channelNumber: 167,
    genre: 'Drama & Novelas',
    synopsis: 'DStv Ch 167 broadcasting top Indian family dramas, romances, and entertainment specials.',
    streamUrl: 'https://www.youtube.com/@StarLifeAfrica/live',
  }),

  // --- DStv SuperSport & Sports (Live Streams Only) ---
  dstvChannel({
    slug: 'supersport-blitz',
    title: 'SUPERSPORT BLITZ',
    channelNumber: 200,
    genre: 'Sports',
    synopsis: 'DStv Ch 200 delivering 24/7 breaking sports news, live scores, highlights, and match analysis.',
    streamUrl: 'https://www.youtube.com/@SuperSport/live',
  }),
  dstvChannel({
    slug: 'espn',
    title: 'ESPN',
    channelNumber: 218,
    genre: 'Sports',
    synopsis: 'DStv Ch 218 featuring NBA basketball, NFL, MLB, college sports, and SportsCenter.',
    streamUrl: 'https://www.youtube.com/@ESPN/live',
  }),
  dstvChannel({
    slug: 'espn-2',
    title: 'ESPN 2',
    channelNumber: 219,
    genre: 'Sports',
    synopsis: 'DStv Ch 219 airing live international football, boxing, basketball, and ESPN documentaries.',
    streamUrl: 'https://www.youtube.com/@ESPNFC/live',
  }),

  // --- DStv Local & East Africa (Ch 141–292) ---
  dstvChannel({
    slug: 'maisha-magic-movies',
    title: 'MAISHA MAGIC MOVIES',
    channelNumber: 141,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 141 dedicated to East African cinema, Swahili films, and Ugandan/Kenyan movie premieres.',
    streamUrl: 'https://www.youtube.com/@MaishaMagicMovies/live',
  }),
  dstvChannel({
    slug: 'pearl-magic',
    title: 'PEARL MAGIC',
    channelNumber: 161,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 161 celebrating Ugandan entertainment with local dramas, music, and family shows.',
    streamUrl: 'https://www.youtube.com/@PearlMagicTV/live',
  }),
  dstvChannel({
    slug: 'maisha-magic-plus',
    title: 'MAISHA MAGIC PLUS',
    channelNumber: 163,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 163 showcasing premium East African telenovelas, reality TV, and original series.',
    streamUrl: 'https://www.youtube.com/@MaishaMagicPlus/live',
  }),
  dstvChannel({
    slug: 'ktn-home',
    title: 'KTN HOME',
    channelNumber: 275,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 275 featuring Kenyan family entertainment, talk shows, drama, and weekend shows.',
    streamUrl: 'https://www.youtube.com/@KTNHome/live',
  }),
  dstvChannel({
    slug: 'citizen-tv',
    title: 'CITIZEN TV',
    channelNumber: 280,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 280 broadcasting live East African news, Swahili bulletins, and prime-time shows.',
    streamUrl: 'https://www.youtube.com/@citizentvkenya/live',
  }),
  dstvChannel({
    slug: 'ntv-kenya',
    title: 'NTV KENYA',
    channelNumber: 281,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 281 delivering live Kenyan news, investigative journalism, and current affairs.',
    streamUrl: 'https://www.youtube.com/@ntvkenyaonline/live',
  }),
  dstvChannel({
    slug: 'nbs-tv',
    title: 'NBS TV',
    channelNumber: 285,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 285 Uganda live news, political analysis, sports, and prime-time entertainment.',
    streamUrl: 'https://www.youtube.com/@nbstvuganda/live',
  }),
  dstvChannel({
    slug: 'salt-tv',
    title: 'SALT TV',
    channelNumber: 289,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 289 inspirational Ugandan programming, community news, music, and family broadcasts.',
    streamUrl: 'https://www.youtube.com/@salttv/live',
  }),
  dstvChannel({
    slug: 'urban-tv',
    title: 'URBAN TV',
    channelNumber: 290,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 290 youth-focused Ugandan television featuring urban music, entertainment, and talk.',
    streamUrl: 'https://www.youtube.com/@UrbanTVUG/live',
  }),
  dstvChannel({
    slug: 'tv-west',
    title: 'TV WEST',
    channelNumber: 292,
    genre: 'Local & East Africa',
    synopsis: 'DStv Ch 292 Western Uganda news, Runyankore-Rukiga programming, culture, and community stories.',
    streamUrl: 'https://www.youtube.com/@tvwestuganda/live',
  }),

  // --- DStv News & Business (Ch 400–446) ---
  dstvChannel({
    slug: 'bbc-world-news',
    title: 'BBC NEWS',
    channelNumber: 400,
    genre: 'News & Business',
    synopsis: 'DStv Ch 400 providing trusted 24-hour global breaking news, Focus on Africa, and current affairs.',
    streamUrl: 'https://www.youtube.com/@BBCNews/live',
  }),
  dstvChannel({
    slug: 'cnn',
    title: 'CNN INTERNATIONAL',
    channelNumber: 401,
    genre: 'News & Business',
    synopsis: 'DStv Ch 401 broadcasting live global news, business updates, and African Voices features.',
    streamUrl: 'https://www.youtube.com/@CNN/live',
  }),
  dstvChannel({
    slug: 'sky-news',
    title: 'SKY NEWS',
    channelNumber: 402,
    genre: 'News & Business',
    synopsis: 'DStv Ch 402 live UK and international breaking news coverage around the clock.',
    streamUrl: 'https://www.youtube.com/@SkyNews/live',
  }),
  dstvChannel({
    slug: 'sabc-news',
    title: 'SABC NEWS',
    channelNumber: 404,
    genre: 'News & Business',
    synopsis: 'DStv Ch 404 South African and continental news, business reports, and live parliamentary coverage.',
    streamUrl: 'https://www.youtube.com/@sabcdigitalnews/live',
  }),
  dstvChannel({
    slug: 'newzroom-afrika',
    title: 'NEWZROOM AFRIKA',
    channelNumber: 405,
    genre: 'News & Business',
    synopsis: 'DStv Ch 405 delivering 24-hour African news, investigative journalism, and live debate.',
    streamUrl: 'https://www.youtube.com/@NewzroomAfrika405/live',
  }),
  dstvChannel({
    slug: 'al-jazeera',
    title: 'AL JAZEERA',
    channelNumber: 406,
    genre: 'News & Business',
    synopsis: 'DStv Ch 406 international news network covering global affairs, Africa, and documentaries.',
    streamUrl: 'https://www.youtube.com/@AlJazeeraEnglish/live',
  }),
  dstvChannel({
    slug: 'cgtn',
    title: 'CGTN',
    channelNumber: 409,
    genre: 'News & Business',
    synopsis: 'DStv Ch 409 global English news network featuring CGTN Africa reports and business analysis.',
    streamUrl: 'https://www.youtube.com/@cgtn/live',
  }),
  dstvChannel({
    slug: 'bloomberg',
    title: 'BLOOMBERG TV',
    channelNumber: 411,
    genre: 'News & Business',
    synopsis: 'DStv Ch 411 live global financial markets, tech coverage, and economic news.',
    streamUrl: 'https://www.youtube.com/@markets/live',
  }),
  dstvChannel({
    slug: 'france-24',
    title: 'FRANCE 24',
    channelNumber: 414,
    genre: 'News & Business',
    synopsis: 'DStv Ch 414 international news channel with in-depth African and European current affairs.',
    streamUrl: 'https://www.youtube.com/@France24_en/live',
  }),
  dstvChannel({
    slug: 'arise-news',
    title: 'ARISE NEWS',
    channelNumber: 416,
    genre: 'News & Business',
    synopsis: 'DStv Ch 416 global news network focusing on African politics, business, and culture.',
    streamUrl: 'https://www.youtube.com/@AriseNewsChannel/live',
  }),
  dstvChannel({
    slug: 'africanews',
    title: 'AFRICANEWS',
    channelNumber: 417,
    genre: 'News & Business',
    synopsis: 'DStv Ch 417 pan-African multilingual news channel covering stories from across the continent.',
    streamUrl: 'https://www.youtube.com/@africanews/live',
  }),
  dstvChannel({
    slug: 'channels-tv',
    title: 'CHANNELS TV',
    channelNumber: 420,
    genre: 'News & Business',
    synopsis: 'DStv Ch 420 Nigerian and West African breaking news, politics, and business programming.',
    streamUrl: 'https://www.youtube.com/@channelstelevision/live',
  }),
  dstvChannel({
    slug: 'trt-world',
    title: 'TRT WORLD',
    channelNumber: 444,
    genre: 'News & Business',
    synopsis: 'DStv Ch 444 international news, humanitarian stories, and global documentaries.',
    streamUrl: 'https://www.youtube.com/@trtworld/live',
  }),
  dstvChannel({
    slug: 'dw-news',
    title: 'DW NEWS',
    channelNumber: 446,
    genre: 'News & Business',
    synopsis: 'DStv Ch 446 Deutsche Welle English broadcasting world news, science, and Africa Link.',
    streamUrl: 'https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8',
  }),

  // --- DStv Documentaries & Lifestyle (Ch 121–186) ---
  dstvChannel({
    slug: 'discovery-channel',
    title: 'DISCOVERY CHANNEL',
    channelNumber: 121,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 121 exploring engineering marvels, survival adventures, and real-world science.',
    streamUrl: 'https://www.youtube.com/@Discovery/live',
  }),
  dstvChannel({
    slug: 'investigation-discovery',
    title: 'INVESTIGATION DISCOVERY',
    channelNumber: 171,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 171 true-crime documentaries, forensic mysteries, and real-life investigations.',
    streamUrl: 'https://www.youtube.com/@InvestigationDiscovery/live',
  }),
  dstvChannel({
    slug: 'food-network',
    title: 'FOOD NETWORK',
    channelNumber: 175,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 175 cooking competitions, celebrity chefs, baking shows, and global cuisine.',
    streamUrl: 'https://www.youtube.com/@FoodNetwork/live',
  }),
  dstvChannel({
    slug: 'hgtv',
    title: 'HGTV',
    channelNumber: 177,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 177 home renovation, interior design, architecture, and real estate series.',
    streamUrl: 'https://www.youtube.com/@HGTV/live',
  }),
  dstvChannel({
    slug: 'travel-channel',
    title: 'TRAVEL CHANNEL',
    channelNumber: 179,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 179 discovering world destinations, expeditions, and hidden cultural wonders.',
    streamUrl: 'https://www.youtube.com/@TravelChannel/live',
  }),
  dstvChannel({
    slug: 'national-geographic',
    title: 'NATIONAL GEOGRAPHIC',
    channelNumber: 181,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 181 acclaimed nature documentaries, space exploration, and global science specials.',
    streamUrl: 'https://www.youtube.com/@NatGeo/live',
  }),
  dstvChannel({
    slug: 'nat-geo-wild',
    title: 'NAT GEO WILD',
    channelNumber: 182,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 182 celebrating African and global wildlife with breathtaking safari documentaries.',
    streamUrl: 'https://www.youtube.com/@NatGeoAnimals/live',
  }),
  dstvChannel({
    slug: 'history',
    title: 'HISTORY',
    channelNumber: 186,
    genre: 'Docs & Lifestyle',
    synopsis: 'DStv Ch 186 bringing ancient mysteries, world wars, biographies, and Pawn Stars.',
    streamUrl: 'https://www.youtube.com/@HISTORY/live',
  }),

  // --- DStv Kids & Family (Ch 301–319) ---
  dstvChannel({
    slug: 'cartoon-network',
    title: 'CARTOON NETWORK',
    channelNumber: 301,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 301 packed with animated favorites including Ben 10, Teen Titans Go!, and Gumball.',
    streamUrl: 'https://www.youtube.com/@CartoonNetworkAfrica/live',
  }),
  dstvChannel({
    slug: 'cartoonito',
    title: 'CARTOONITO',
    channelNumber: 302,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 302 playful preschool cartoons, Tom & Jerry, and gentle learning adventures.',
    streamUrl: 'https://www.youtube.com/@Cartoonito/live',
  }),
  dstvChannel({
    slug: 'disney-channel',
    title: 'DISNEY CHANNEL',
    channelNumber: 303,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 303 featuring Disney animated series, original movies, and family comedies.',
    streamUrl: 'https://www.youtube.com/@DisneyChannel/live',
  }),
  dstvChannel({
    slug: 'nickelodeon',
    title: 'NICKELODEON',
    channelNumber: 305,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 305 home of SpongeBob SquarePants, The Loud House, and live-action kids hits.',
    streamUrl: 'https://www.youtube.com/@Nickelodeon/live',
  }),
  dstvChannel({
    slug: 'cbeebies',
    title: 'CBEEBIES',
    channelNumber: 306,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 306 BBC preschool programming designed to inspire creativity and early learning.',
    streamUrl: 'https://www.youtube.com/@CBeebies/live',
  }),
  dstvChannel({
    slug: 'nick-jr',
    title: 'NICK JR.',
    channelNumber: 307,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 307 featuring PAW Patrol, Blaze, and interactive preschool adventures.',
    streamUrl: 'https://www.youtube.com/@NickJr/live',
  }),
  dstvChannel({
    slug: 'nicktoons',
    title: 'NICKTOONS',
    channelNumber: 308,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 308 nonstop animated classics and high-energy cartoons for kids.',
    streamUrl: 'https://www.youtube.com/@Nicktoons/live',
  }),
  dstvChannel({
    slug: 'mindset-learn',
    title: 'MINDSET LEARN',
    channelNumber: 319,
    genre: 'Kids & Family',
    synopsis: 'DStv Ch 319 educational channel supporting high school math, science, and exam preparation.',
    streamUrl: 'https://www.youtube.com/@MindsetLearn/live',
  }),

  // --- DStv Music (Live Streams Only) ---
  dstvChannel({
    slug: 'channel-o',
    title: 'CHANNEL O',
    channelNumber: 320,
    genre: 'Music',
    synopsis: 'DStv Ch 320 showcasing African hip-hop, Amapiano, Afrobeats, and urban music videos.',
    streamUrl: 'https://www.youtube.com/@ChannelO/live',
  }),

  // --- DStv Faith (Ch 341–390) ---
  dstvChannel({
    slug: 'faith-broadcasting',
    title: 'FAITH BROADCASTING',
    channelNumber: 341,
    genre: 'Faith',
    synopsis: 'DStv Ch 341 Christian lifestyle, sermons, gospel music, and family ministry.',
    streamUrl: 'https://www.youtube.com/@FaithBroadcastingNetwork/live',
  }),
  dstvChannel({
    slug: 'daystar',
    title: 'DAYSTAR',
    channelNumber: 342,
    genre: 'Faith',
    synopsis: 'DStv Ch 342 faith-based programming, live worship services, and inspirational teaching.',
    streamUrl: 'https://www.youtube.com/@Daystar/live',
  }),
  dstvChannel({
    slug: 'tbn-africa',
    title: 'TBN AFRICA',
    channelNumber: 343,
    genre: 'Faith',
    synopsis: 'DStv Ch 343 Trinity Broadcasting Network Africa featuring worship, sermons, and Christian cinema.',
    streamUrl: 'https://www.youtube.com/@TBN/live',
  }),
  dstvChannel({
    slug: 'ewtn',
    title: 'EWTN',
    channelNumber: 348,
    genre: 'Faith',
    synopsis: 'DStv Ch 348 global Catholic television network broadcasting live Mass, devotions, and teaching.',
    streamUrl: 'https://www.youtube.com/@EWTN/live',
  }),
  dstvChannel({
    slug: 'emmanuel-tv',
    title: 'EMMANUEL TV',
    channelNumber: 390,
    genre: 'Faith',
    synopsis: 'DStv Ch 390 24/7 Christian ministry broadcasts, prayer services, and faith outreach.',
    streamUrl: 'https://www.youtube.com/@EmmanuelTV/live',
  }),
];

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
