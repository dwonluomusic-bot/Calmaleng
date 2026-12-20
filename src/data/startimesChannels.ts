import type { CatalogItem } from './catalog';

export const STARTIMES_CATEGORIES = [
  'All',
  'Local & East Africa',
  'Entertainment',
  'Sports',
  'News & Business',
  'Docs & Lifestyle',
  'Kids & Family',
  'Drama & Novelas',
  'Faith',
  'Music',
] as const;

export type StarTimesCategory = (typeof STARTIMES_CATEGORIES)[number];

export interface StarTimesChannelMeta {
  channelNumber: number;
  monogram: string;
  accent: string;
  bgFrom: string;
  bgTo: string;
  streamFormat: 'HLS' | 'LIVE';
  region?: string;
}

const CATEGORY_THEME: Record<
  Exclude<StarTimesCategory, 'All'>,
  { accent: string; bgFrom: string; bgTo: string }
> = {
  'Local & East Africa': { accent: '#fb923c', bgFrom: '#332114', bgTo: '#1f140c' },
  Entertainment: { accent: '#fdba74', bgFrom: '#362316', bgTo: '#1f140c' },
  Sports: { accent: '#f97316', bgFrom: '#352214', bgTo: '#1f140c' },
  'News & Business': { accent: '#fdba74', bgFrom: '#332114', bgTo: '#1f140c' },
  'Docs & Lifestyle': { accent: '#fed7aa', bgFrom: '#342417', bgTo: '#1f140c' },
  'Kids & Family': { accent: '#fdba74', bgFrom: '#382518', bgTo: '#1f140c' },
  'Drama & Novelas': { accent: '#f97316', bgFrom: '#352214', bgTo: '#1f140c' },
  Faith: { accent: '#fed7aa', bgFrom: '#332114', bgTo: '#1f140c' },
  Music: { accent: '#fb923c', bgFrom: '#362316', bgTo: '#1f140c' },
};

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildPosterDataUri(opts: {
  channelNumber: number;
  title: string;
  monogram: string;
  genre: Exclude<StarTimesCategory, 'All'>;
}): string {
  const theme = CATEGORY_THEME[opts.genre];
  const chText = `CH ${opts.channelNumber}`;
  const safeMono = escapeXml(opts.monogram.slice(0, 5));
  const safeTitle = escapeXml(opts.title.slice(0, 22));
  const safeGenre = escapeXml(opts.genre.slice(0, 22));
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 240">`,
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="${theme.bgFrom}"/>`,
    `<stop offset="100%" stop-color="${theme.bgTo}"/>`,
    `</linearGradient></defs>`,
    `<rect width="400" height="240" fill="url(#g)"/>`,
    `<rect x="0" y="0" width="400" height="4" fill="${theme.accent}"/>`,
    `<circle cx="350" cy="40" r="95" fill="${theme.accent}" fill-opacity="0.09"/>`,
    `<text x="24" y="38" fill="${theme.accent}" font-family="Arial,sans-serif" font-size="16" font-weight="800" letter-spacing="1">${chText}</text>`,
    `<text x="376" y="38" text-anchor="end" fill="#ffffff" fill-opacity="0.65" font-family="Arial,sans-serif" font-size="12" font-weight="700" letter-spacing="1.2">STARTIMES</text>`,
    `<text x="200" y="138" text-anchor="middle" fill="#ffffff" font-family="Arial,sans-serif" font-size="60" font-weight="900" letter-spacing="-1">${safeMono}</text>`,
    `<text x="200" y="182" text-anchor="middle" fill="#f8fafc" font-family="Arial,sans-serif" font-size="18" font-weight="700">${safeTitle}</text>`,
    `<text x="200" y="206" text-anchor="middle" fill="${theme.accent}" font-family="Arial,sans-serif" font-size="12" font-weight="700" letter-spacing="0.8">${safeGenre.toUpperCase()}</text>`,
    `</svg>`,
  ].join('');
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const STARTIMES_CHANNEL_META: Record<string, StarTimesChannelMeta> = {};

function makeMonogram(title: string): string {
  const cleaned = title.replace(/[^a-zA-Z0-9\s+]/g, '').trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length === 1) return words[0].slice(0, 4).toUpperCase();
  if (words[0].length <= 3 && words[1]?.length <= 2) {
    return `${words[0]}${words[1]}`.slice(0, 5).toUpperCase();
  }
  return words
    .map((w) => w[0])
    .join('')
    .slice(0, 4)
    .toUpperCase();
}

function stChannel(opts: {
  slug: string;
  title: string;
  channelNumber: number;
  genre: Exclude<StarTimesCategory, 'All'>;
  synopsis: string;
  streamUrl: string;
  monogram?: string;
  region?: string;
  tags?: string[];
}): CatalogItem {
  const id = `startimes-${opts.slug}`;
  const theme = CATEGORY_THEME[opts.genre];
  const monogram = (opts.monogram || makeMonogram(opts.title)).toUpperCase();
  const isHls = /\.m3u8(\?|$)/i.test(opts.streamUrl);
  STARTIMES_CHANNEL_META[id] = {
    channelNumber: opts.channelNumber,
    monogram,
    accent: theme.accent,
    bgFrom: theme.bgFrom,
    bgTo: theme.bgTo,
    streamFormat: isHls ? 'HLS' : 'LIVE',
    region: opts.region,
  };
  const chLabel = `StarTimes Ch ${opts.channelNumber}`;
  return {
    id,
    title: opts.title,
    year: 2026,
    type: 'live-tv',
    genre: opts.genre,
    duration: chLabel,
    rating: 'LIVE',
    poster: buildPosterDataUri({
      channelNumber: opts.channelNumber,
      title: opts.title,
      monogram,
      genre: opts.genre,
    }),
    cast: [chLabel, 'StarTimes', opts.genre, ...(opts.tags ?? [])],
    synopsis: opts.synopsis,
    streamUrl: opts.streamUrl,
  };
}

export const STARTIMES_DECODER_CHANNELS: CatalogItem[] = [
  // Local & East Africa — Uganda National & Regional
  stChannel({
    slug: 'ubc',
    title: 'UBC TV',
    channelNumber: 101,
    monogram: 'UBC',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 101 · UBC Television Uganda live national news, sports, public affairs, and cultural broadcasts.',
    streamUrl: 'https://www.youtube.com/@ubctvuganda/live',
    tags: ['Uganda', 'National'],
  }),
  stChannel({
    slug: 'ntv-uganda',
    title: 'NTV UGANDA',
    channelNumber: 102,
    monogram: 'NTV',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 102 · NTV Uganda live breaking news, current affairs, talk shows, and prime-time entertainment.',
    streamUrl: 'https://www.youtube.com/@ntvuganda/live',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'nbs-tv',
    title: 'NBS TV',
    channelNumber: 104,
    monogram: 'NBS',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 104 · NBS Television Uganda live news, political analysis, sports, and prime-time entertainment.',
    streamUrl: 'https://www.youtube.com/@nbstvuganda/live',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'k24',
    title: 'K24 TV',
    channelNumber: 105,
    monogram: 'K24',
    genre: 'Local & East Africa',
    region: 'Kenya',
    synopsis: 'StarTimes Ch 105 · Live Kenyan news, Swahili bulletins, political debate, and East African entertainment.',
    streamUrl: 'https://livecdn.premiumfree.tv/afxpstr/K24Backup/index.m3u8',
    tags: ['Kenya', 'East Africa'],
  }),
  stChannel({
    slug: 'inooro-tv',
    title: 'INOORO TV',
    channelNumber: 106,
    monogram: 'INO',
    genre: 'Local & East Africa',
    region: 'Kenya',
    synopsis: 'StarTimes Ch 106 · Live East African regional news, cultural programming, and prime-time entertainment.',
    streamUrl: 'https://live-onesignal.royalmedia.co.ke/live/T-MxRsFebq6zx7k2QFMbLw.m3u8',
    tags: ['Kenya', 'East Africa'],
  }),
  stChannel({
    slug: 'kameme-tv',
    title: 'KAMEME TV',
    channelNumber: 107,
    monogram: 'KMM',
    genre: 'Local & East Africa',
    region: 'Kenya',
    synopsis: 'StarTimes Ch 107 · Live East African news, community talk, music, and cultural shows.',
    streamUrl: 'https://kamemetv.co.ke/hls/ktv.m3u8',
    tags: ['Kenya', 'East Africa'],
  }),
  stChannel({
    slug: 'bukedde-tv-1',
    title: 'BUKEDDE TV 1',
    channelNumber: 108,
    monogram: 'BK1',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 108 · Bukedde TV 1 live Luganda news bulletins, community stories, drama, and entertainment.',
    streamUrl: 'https://stream.hydeinnovations.com/bukedde1flussonic/index.m3u8',
    tags: ['Uganda', 'Luganda'],
  }),
  stChannel({
    slug: 'bukedde-tv-2',
    title: 'BUKEDDE TV 2',
    channelNumber: 110,
    monogram: 'BK2',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 110 · Live Ugandan Luganda entertainment, community news, comedy, and cultural dramas.',
    streamUrl: 'https://stream.hydeinnovations.com/bukedde2flussonic/index.m3u8',
    tags: ['Uganda', 'Luganda'],
  }),
  stChannel({
    slug: 'wanluo-tv',
    title: 'WANLUO TV',
    channelNumber: 112,
    monogram: 'WLT',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 112 · Wan Luo TV live 24/7 featuring Northern Uganda news, culture, films, and family entertainment.',
    streamUrl: 'https://stream.hydeinnovations.com/luotv-flussonic/tracks-v1a1/mono.m3u8',
    tags: ['Uganda', 'Luo'],
  }),
  stChannel({
    slug: 'tooro-tv',
    title: 'TOORO TV',
    channelNumber: 116,
    monogram: 'TRO',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 116 · Live Western Uganda regional news, Rutooro programming, music, and community stories.',
    streamUrl: 'https://media.hydeinnovations.com/Tooro_TV-srt/index.m3u8',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'tv-west',
    title: 'TV WEST',
    channelNumber: 117,
    monogram: 'TVW',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 117 · Western Uganda news, Runyankore-Rukiga programming, culture, and community stories.',
    streamUrl: 'https://stream.hydeinnovations.com/tvwest-flussonic/index.m3u8',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'tayari-west-tv',
    title: 'TAYARI WEST TV',
    channelNumber: 118,
    monogram: 'TYW',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 118 · Live Western Uganda broadcast featuring regional news, entertainment, and talk shows.',
    streamUrl: 'https://stream.hydeinnovations.com/tarari-west/index.m3u8',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'krc-tv',
    title: 'KRC TV',
    channelNumber: 119,
    monogram: 'KRC',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 119 · Live Fort Portal & Rwenzori community television with news, music, and public affairs.',
    streamUrl: 'https://channels.ad-ug.com/live/ch03/index.m3u8',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'spark-tv',
    title: 'SPARK TV',
    channelNumber: 121,
    monogram: 'SPK',
    genre: 'Entertainment',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 121 · Live Ugandan lifestyle, showbiz, talk shows, music, and prime-time entertainment.',
    streamUrl: 'https://ams-2629.antmedia.cloud/LiveApp/streams/spark2026_adaptive.m3u8',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'tv10-rwanda',
    title: 'TV10 RWANDA',
    channelNumber: 122,
    monogram: 'TV10',
    genre: 'Local & East Africa',
    region: 'Rwanda',
    synopsis: 'StarTimes Ch 122 · Live Rwandan news, East African entertainment, music, and live sports talk.',
    streamUrl: 'https://5c46fa289c89f.streamlock.net/pub1live/mystream/playlist.m3u8',
    tags: ['Rwanda', 'East Africa'],
  }),
  stChannel({
    slug: 'isibo-tv',
    title: 'ISIBO TV',
    channelNumber: 123,
    monogram: 'ISB',
    genre: 'Local & East Africa',
    region: 'Rwanda',
    synopsis: 'StarTimes Ch 123 · Live East African urban entertainment, youth shows, music, and culture.',
    streamUrl: 'https://5c46fa289c89f.streamlock.net/pub2live/myStream/playlist.m3u8',
    tags: ['Rwanda', 'East Africa'],
  }),
  stChannel({
    slug: 'baba-tv',
    title: 'BABA TV',
    channelNumber: 124,
    monogram: 'BABA',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 124 · Live Jinja & Uganda news bulletins, current affairs, political talk, and local culture.',
    streamUrl: 'https://www.youtube.com/@babatvuganda/live',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'fort-tv',
    title: 'FORT TV',
    channelNumber: 125,
    monogram: 'FRT',
    genre: 'Entertainment',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 125 · Live Ugandan entertainment, music videos, youth talk shows, and regional broadcasts.',
    streamUrl: 'https://www.youtube.com/@fortportaltv/live',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'btv-uganda',
    title: 'BTV UGANDA',
    channelNumber: 127,
    monogram: 'BTV',
    genre: 'Entertainment',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 127 · Live Ugandan entertainment, urban music, lifestyle features, and local drama.',
    streamUrl: 'https://www.youtube.com/@Bstvuganda/live',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'btn-tv',
    title: 'BTN TV',
    channelNumber: 128,
    monogram: 'BTN',
    genre: 'Local & East Africa',
    region: 'Rwanda',
    synopsis: 'StarTimes Ch 128 · Live East African television featuring regional stories, entertainment, and music.',
    streamUrl: 'https://tv.btnrwanda.com:3973/live/btnv2live.m3u8',
    tags: ['Rwanda', 'East Africa'],
  }),
  stChannel({
    slug: 'urban-tv',
    title: 'URBAN TV',
    channelNumber: 130,
    monogram: 'URB',
    genre: 'Entertainment',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 130 · Youth-focused Ugandan television featuring urban music, entertainment, and talk.',
    streamUrl: 'https://www.youtube.com/@UrbanTVUG/live',
    tags: ['Uganda'],
  }),
  stChannel({
    slug: 'galaxy-tv-ng',
    title: 'GALAXY TV',
    channelNumber: 132,
    monogram: 'GLX',
    genre: 'Entertainment',
    region: 'Nigeria',
    synopsis: 'StarTimes Ch 132 · Live Nigerian entertainment, Nollywood features, news, and talk programming.',
    streamUrl: 'https://www.galaxytvonline.com/hls/flip/master.m3u8',
    tags: ['Nigeria', 'Africa'],
  }),
  stChannel({
    slug: 'ktv-uganda',
    title: 'KTV UGANDA',
    channelNumber: 142,
    monogram: 'KTV',
    genre: 'Local & East Africa',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 142 · Live Ugandan community programming, news, cultural shows, and family broadcasts.',
    streamUrl: 'https://www.youtube.com/@KKTvUganda/live',
    tags: ['Uganda'],
  }),

  // Drama & Novelas
  stChannel({
    slug: 'zee-world',
    title: 'ZEE WORLD',
    channelNumber: 166,
    monogram: 'ZEE',
    genre: 'Drama & Novelas',
    synopsis: 'StarTimes Ch 166 · Bollywood movies and hit Indian drama series tailored for African audiences.',
    streamUrl: 'https://www.youtube.com/@ZeeWorldOfficial/live',
    tags: ['Drama', 'Bollywood'],
  }),
  stChannel({
    slug: 'star-life',
    title: 'STAR LIFE',
    channelNumber: 167,
    monogram: 'SLF',
    genre: 'Drama & Novelas',
    synopsis: 'StarTimes Ch 167 · Top Indian family dramas, romances, and entertainment specials.',
    streamUrl: 'https://www.youtube.com/@StarLifeAfrica/live',
    tags: ['Drama'],
  }),

  // Sports
  stChannel({
    slug: 'africa-24-sport',
    title: 'AFRICA 24 SPORT',
    channelNumber: 215,
    monogram: 'A24S',
    genre: 'Sports',
    synopsis: 'StarTimes Ch 215 · African and international football coverage, athletics, basketball, and live sports updates.',
    streamUrl: 'https://africa24.vedge.infomaniak.com/livecast/ik:africa24sport/manifest.m3u8',
    tags: ['Football', 'Sports'],
  }),
  stChannel({
    slug: 'red-bull-tv',
    title: 'RED BULL TV',
    channelNumber: 216,
    monogram: 'RBT',
    genre: 'Sports',
    synopsis: 'StarTimes Ch 216 · Motorsport rallies, championship competitions, extreme sports, and athlete docs.',
    streamUrl: 'https://3ea22335.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWdiX1JlZEJ1bGxUVl9ITFM/playlist.m3u8',
    tags: ['Motorsport', 'Sports'],
  }),
  stChannel({
    slug: 'espn',
    title: 'ESPN',
    channelNumber: 218,
    monogram: 'ESPN',
    genre: 'Sports',
    synopsis: 'StarTimes Ch 218 · NBA basketball, NFL, MLB, college sports, and SportsCenter.',
    streamUrl: 'https://www.youtube.com/@ESPN/live',
    tags: ['Sports'],
  }),
  stChannel({
    slug: 'espn-2',
    title: 'ESPN 2',
    channelNumber: 219,
    monogram: 'ESP2',
    genre: 'Sports',
    synopsis: 'StarTimes Ch 219 · Live international football, boxing, basketball, and ESPN documentaries.',
    streamUrl: 'https://www.youtube.com/@ESPNFC/live',
    tags: ['Football', 'Sports'],
  }),
  stChannel({
    slug: 'real-madrid-tv',
    title: 'REAL MADRID TV',
    channelNumber: 244,
    monogram: 'RMTV',
    genre: 'Sports',
    synopsis: 'StarTimes Ch 244 · Official football coverage, training sessions, match previews, and club specials.',
    streamUrl: 'https://rmtv.akamaized.net/hls/live/2043154/rmtv-en-web/master.m3u8',
    tags: ['Football', 'Sports'],
  }),
  stChannel({
    slug: 'fifa-plus',
    title: 'FIFA+',
    channelNumber: 245,
    monogram: 'FIFA+',
    genre: 'Sports',
    synopsis: 'StarTimes Ch 245 · 24/7 global football channel with matches, World Cup classics, and originals.',
    streamUrl: 'https://95cedebd.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/Vml6aW9fRklGQVBsdXNFbmdsaXNoX0hMUw/playlist.m3u8',
    tags: ['Football', 'Sports'],
  }),

  // Docs & Lifestyle
  stChannel({
    slug: 'cgtn-documentary',
    title: 'CGTN DOCUMENTARY',
    channelNumber: 220,
    monogram: 'CDOC',
    genre: 'Docs & Lifestyle',
    synopsis: 'StarTimes Ch 220 · 24/7 English-language documentary network covering nature, history, and culture.',
    streamUrl: 'https://amg00405-rakutentv-cgtndocumentary-rakuten-0ql8j.amagi.tv/master.m3u8',
    tags: ['Documentary'],
  }),
  stChannel({
    slug: 'documentary-plus',
    title: 'DOCUMENTARY+',
    channelNumber: 222,
    monogram: 'DOC+',
    genre: 'Docs & Lifestyle',
    synopsis: 'StarTimes Ch 222 · Non-fiction feature films, investigative stories, and acclaimed documentaries.',
    streamUrl: 'https://ef79b15c8c7c46c7a9de9d33001dbd07.mediatailor.us-west-2.amazonaws.com/v1/master/ba62fe743df0fe93366eba3a257d792884136c7f/LINEAR-859-DOCUMENTARYPLUS-DOCUMENTARYPLUS/mt/documentaryplus/859/hls/master/playlist.m3u8',
    tags: ['Documentary'],
  }),
  stChannel({
    slug: 'national-geographic',
    title: 'NATIONAL GEOGRAPHIC',
    channelNumber: 224,
    monogram: 'NGEO',
    genre: 'Docs & Lifestyle',
    synopsis: 'StarTimes Ch 224 · Acclaimed nature documentaries, space exploration, and global science specials.',
    streamUrl: 'https://www.youtube.com/@NatGeo/live',
    tags: ['Nature', 'Science'],
  }),
  stChannel({
    slug: 'nat-geo-wild',
    title: 'NAT GEO WILD',
    channelNumber: 225,
    monogram: 'WILD',
    genre: 'Docs & Lifestyle',
    synopsis: 'StarTimes Ch 225 · Celebrating African and global wildlife with breathtaking safari documentaries.',
    streamUrl: 'https://www.youtube.com/@NatGeoAnimals/live',
    tags: ['Wildlife'],
  }),
  stChannel({
    slug: 'discovery-channel',
    title: 'DISCOVERY CHANNEL',
    channelNumber: 226,
    monogram: 'DISC',
    genre: 'Docs & Lifestyle',
    synopsis: 'StarTimes Ch 226 · Engineering marvels, survival adventures, and real-world science.',
    streamUrl: 'https://www.youtube.com/@Discovery/live',
    tags: ['Science'],
  }),

  // News & Business
  stChannel({
    slug: 'euronews',
    title: 'EURONEWS',
    channelNumber: 255,
    monogram: 'EURO',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 255 · 24-hour European and international breaking news, business, and world affairs.',
    streamUrl: 'https://dash4.antik.sk/live/test_euronews/playlist.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'africa-24',
    title: 'AFRICA 24',
    channelNumber: 256,
    monogram: 'A24',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 256 · Live pan-African news, economy, politics, and continental interviews.',
    streamUrl: 'https://edge20.vedge.infomaniak.com/livecast/ik:africa24english/manifest.m3u8',
    tags: ['Africa', 'News'],
  }),
  stChannel({
    slug: 'nhk-world',
    title: 'NHK WORLD',
    channelNumber: 264,
    monogram: 'NHK',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 264 · International English news, Asia-Pacific reports, technology, and documentaries.',
    streamUrl: 'https://media-tyo.hls.nhkworld.jp/hls/wp/live/master.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'voa-tv',
    title: 'VOA TV',
    channelNumber: 268,
    monogram: 'VOA',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 268 · Voice of America English world news, Straight Talk Africa, and global affairs.',
    streamUrl: 'https://voa-ingest.akamaized.net/hls/live/2033874/tvmc06/playlist.m3u8',
    tags: ['News', 'Africa'],
  }),
  stChannel({
    slug: 'news-central',
    title: 'NEWS CENTRAL',
    channelNumber: 274,
    monogram: 'NCTV',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 274 · Pan-African newsroom broadcasting African current affairs, markets, and talk.',
    streamUrl: 'https://wf.newscentral.ng:8443/hls/stream.m3u8',
    tags: ['Africa', 'News'],
  }),
  stChannel({
    slug: 'bbc-world-news',
    title: 'BBC NEWS',
    channelNumber: 400,
    monogram: 'BBC',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 400 · Trusted 24-hour global breaking news, Focus on Africa, and current affairs.',
    streamUrl: 'https://vs-hls-push-ww-live.akamaized.net/x=4/i=urn:bbc:pips:service:bbc_news_channel_hd/iptv_hd_abr_v1.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'sky-news',
    title: 'SKY NEWS',
    channelNumber: 402,
    monogram: 'SKY',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 402 · Live UK and international breaking news coverage around the clock.',
    streamUrl: 'https://dash4.antik.sk/live/test_skynews/playlist.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'al-jazeera',
    title: 'AL JAZEERA',
    channelNumber: 406,
    monogram: 'AJE',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 406 · International news network covering global affairs, Africa, and documentaries.',
    streamUrl: 'https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'cgtn',
    title: 'CGTN',
    channelNumber: 409,
    monogram: 'CGTN',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 409 · Global English news network featuring CGTN Africa reports and business analysis.',
    streamUrl: 'https://amg00405-rakutentv-cgtn-rakuten-i9tar.amagi.tv/master.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'bloomberg',
    title: 'BLOOMBERG TV',
    channelNumber: 411,
    monogram: 'BBG',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 411 · Live global financial markets, tech coverage, and economic news.',
    streamUrl: 'https://d8975dc3.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/U2Ftc3VuZy1nYl9CbG9vbWJlcmdUVlBsdXNfSExT/playlist.m3u8',
    tags: ['Business', 'News'],
  }),
  stChannel({
    slug: 'france-24',
    title: 'FRANCE 24',
    channelNumber: 414,
    monogram: 'F24',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 414 · International news channel with in-depth African and European current affairs.',
    streamUrl: 'https://amg00106-france24-france24-samsunguk-qvpp8.amagi.tv/playlist/amg00106-france24-france24-samsunguk/playlist.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'africanews',
    title: 'AFRICANEWS',
    channelNumber: 417,
    monogram: 'AFN',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 417 · Pan-African multilingual news channel covering stories from across the continent.',
    streamUrl: 'https://cdn-euronews.akamaized.net/live/eds/africanews-en/25049/index.m3u8',
    tags: ['Africa', 'News'],
  }),
  stChannel({
    slug: 'channels-tv',
    title: 'CHANNELS TV',
    channelNumber: 420,
    monogram: 'CHTV',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 420 · Nigerian and West African breaking news, politics, and business programming.',
    streamUrl: 'https://www.youtube.com/@channelstelevision/live',
    tags: ['Nigeria', 'News'],
  }),
  stChannel({
    slug: 'trt-world',
    title: 'TRT WORLD',
    channelNumber: 444,
    monogram: 'TRT',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 444 · International news, humanitarian stories, and global documentaries.',
    streamUrl: 'https://tv-trtworld.medya.trt.com.tr/master.m3u8',
    tags: ['News'],
  }),
  stChannel({
    slug: 'dw-news',
    title: 'DW NEWS',
    channelNumber: 446,
    monogram: 'DW',
    genre: 'News & Business',
    synopsis: 'StarTimes Ch 446 · Deutsche Welle English broadcasting world news, science, and Africa Link.',
    streamUrl: 'https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8',
    tags: ['News'],
  }),

  // Kids & Family
  stChannel({
    slug: 'nickelodeon',
    title: 'NICKELODEON',
    channelNumber: 305,
    monogram: 'NICK',
    genre: 'Kids & Family',
    synopsis: 'StarTimes Ch 305 · Home of SpongeBob SquarePants, The Loud House, and live-action kids hits.',
    streamUrl: 'https://www.youtube.com/@Nickelodeon/live',
    tags: ['Kids'],
  }),
  stChannel({
    slug: 'cbeebies',
    title: 'CBEEBIES',
    channelNumber: 306,
    monogram: 'CBEE',
    genre: 'Kids & Family',
    synopsis: 'StarTimes Ch 306 · BBC preschool programming designed to inspire creativity and early learning.',
    streamUrl: 'https://www.youtube.com/@CBeebies/live',
    tags: ['Kids'],
  }),
  stChannel({
    slug: 'akili-kids',
    title: 'AKILI KIDS!',
    channelNumber: 310,
    monogram: 'AKL',
    genre: 'Kids & Family',
    region: 'East Africa',
    synopsis: 'StarTimes Ch 310 · Live East African children’s educational and animated learning channel.',
    streamUrl: 'https://m6.livecdn.io/akilikids.co.ke/akilikids.smil/playlist.m3u8',
    tags: ['Kids', 'East Africa'],
  }),

  // Music
  stChannel({
    slug: 'channel-o',
    title: 'CHANNEL O',
    channelNumber: 320,
    monogram: 'CH O',
    genre: 'Music',
    synopsis: 'StarTimes Ch 320 · African hip-hop, Amapiano, Afrobeats, and urban music videos.',
    streamUrl: 'https://www.youtube.com/@ChannelO/live',
    tags: ['Music', 'Africa'],
  }),

  // Faith & Gospel
  stChannel({
    slug: 'channel-44',
    title: 'CHANNEL 44 TV',
    channelNumber: 138,
    monogram: 'CH44',
    genre: 'Faith',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 138 · Miracle Television Uganda broadcasting sermons, gospel worship, and faith ministry.',
    streamUrl: 'https://www.youtube.com/@channel44tvug/live',
    tags: ['Uganda', 'Faith'],
  }),
  stChannel({
    slug: 'dream-tv',
    title: 'DREAM TV',
    channelNumber: 139,
    monogram: 'DRM',
    genre: 'Faith',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 139 · Live Ugandan inspirational teaching, gospel worship, and family programming.',
    streamUrl: 'https://www.youtube.com/@dreamtvuganda/live',
    tags: ['Uganda', 'Faith'],
  }),
  stChannel({
    slug: 'ark-tv',
    title: 'ARK TV',
    channelNumber: 141,
    monogram: 'ARK',
    genre: 'Faith',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 141 · Live Ugandan Christian programming, praise services, and inspirational messages.',
    streamUrl: 'https://stream.hydeinnovations.com/arktv-international/index.fmp4.m3u8',
    tags: ['Uganda', 'Faith'],
  }),
  stChannel({
    slug: 'glorious-times-tv',
    title: 'GLORIOUS TIMES TV',
    channelNumber: 143,
    monogram: 'GTTV',
    genre: 'Faith',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 143 · Live Ugandan gospel broadcasts, church services, and community outreach.',
    streamUrl: 'https://gttv-cdn.cybercdn.live/GTTV/Live/playlist.m3u8',
    tags: ['Uganda', 'Faith'],
  }),
  stChannel({
    slug: 'alpha-digital',
    title: 'ALPHA DIGITAL',
    channelNumber: 144,
    monogram: 'ALPH',
    genre: 'Faith',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 144 · Live Ugandan faith programming, gospel music, and inspirational talk.',
    streamUrl: 'https://www.youtube.com/@AlphaTVUganda/live',
    tags: ['Uganda', 'Faith'],
  }),
  stChannel({
    slug: 'doxa-tv',
    title: 'DOXA TV',
    channelNumber: 145,
    monogram: 'DOXA',
    genre: 'Faith',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 145 · Live Ugandan Christian worship, Bible teaching, and family ministry.',
    streamUrl: 'https://www.youtube.com/@DOXATVUGANDA/live',
    tags: ['Uganda', 'Faith'],
  }),
  stChannel({
    slug: 'daystar',
    title: 'DAYSTAR',
    channelNumber: 342,
    monogram: 'DAY',
    genre: 'Faith',
    synopsis: 'StarTimes Ch 342 · Faith-based programming, live worship services, and inspirational teaching.',
    streamUrl: 'https://live-mcl.cdn01.net/smarttv/48vy43564/playlist.m3u8',
    tags: ['Faith'],
  }),
  stChannel({
    slug: 'tbn-africa',
    title: 'TBN AFRICA',
    channelNumber: 343,
    monogram: 'TBN',
    genre: 'Faith',
    synopsis: 'StarTimes Ch 343 · Trinity Broadcasting Network Africa featuring worship, sermons, and Christian cinema.',
    streamUrl: 'https://www.youtube.com/@TBN/live',
    tags: ['Faith'],
  }),
  stChannel({
    slug: 'ewtn',
    title: 'EWTN',
    channelNumber: 348,
    monogram: 'EWTN',
    genre: 'Faith',
    synopsis: 'StarTimes Ch 348 · Global Catholic television network broadcasting live Mass, devotions, and teaching.',
    streamUrl: 'https://cdn3.wowza.com/1/ZVBYYXFLLzE0c3NC/Qk1FMURC/hls/live/playlist.m3u8',
    tags: ['Faith'],
  }),
  stChannel({
    slug: 'loveworld-sat',
    title: 'LOVEWORLDSAT',
    channelNumber: 365,
    monogram: 'LWS',
    genre: 'Faith',
    synopsis: 'StarTimes Ch 365 · 24/7 Christian lifestyle, worship broadcasts, and inspirational programming.',
    streamUrl: 'https://cdnstack.internetmultimediaonline.org/lwsat/lwsat.stream/index.m3u8',
    tags: ['Faith'],
  }),
  stChannel({
    slug: 'emmanuel-tv',
    title: 'EMMANUEL TV',
    channelNumber: 390,
    monogram: 'EMTV',
    genre: 'Faith',
    synopsis: 'StarTimes Ch 390 · 24/7 Christian ministry broadcasts, prayer services, and faith outreach.',
    streamUrl: 'https://www.youtube.com/@EmmanuelTV/live',
    tags: ['Faith'],
  }),
  stChannel({
    slug: 'salt-tv',
    title: 'SALT TV',
    channelNumber: 456,
    monogram: 'SALT',
    genre: 'Faith',
    region: 'Uganda',
    synopsis: 'StarTimes Ch 456 · Inspirational Ugandan programming, community news, music, and family broadcasts.',
    streamUrl: 'https://www.youtube.com/@salttv/live',
    tags: ['Uganda', 'Faith'],
  }),
];

export function getStarTimesChannelNumber(item: CatalogItem): number {
  const meta = STARTIMES_CHANNEL_META[item.id];
  if (meta) return meta.channelNumber;
  const match = /\b(\d{2,4})\b/.exec(item.duration || '');
  return match ? Number(match[1]) : 999;
}
