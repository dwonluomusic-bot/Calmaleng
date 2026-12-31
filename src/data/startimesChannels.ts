import type { CatalogItem } from './catalog';

export const STARTIMES_CATEGORIES = [
  'All',
  'Local & East Africa',
  'Entertainment',
  'Sports',
  'News & Business',
  'Docs & Lifestyle',
  'Kids & Family',
  'Faith',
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
  hasBackdropPoster?: boolean;
}

export const TV_CATEGORY_POSTERS: Record<Exclude<StarTimesCategory, 'All'>, string> = {
  'Local & East Africa': '/src/assets/images/tv_poster_east_africa_1798711748070.jpg',
  Entertainment: '/src/assets/images/tv_poster_entertainment_1798711747526.jpg',
  Sports: '/src/assets/images/tv_poster_sports_1798711748426.jpg',
  'News & Business': '/src/assets/images/tv_poster_news_1798711748350.jpg',
  'Docs & Lifestyle': '/src/assets/images/tv_poster_docs_1798711749142.jpg',
  'Kids & Family': '',
  Faith: '/src/assets/images/tv_poster_faith_1798711749207.jpg',
};

const BUILTIN_TV_POSTER_SET = new Set<string>(
  Object.values(TV_CATEGORY_POSTERS).filter(Boolean)
);

export function isBuiltinTvPoster(url?: string | null): boolean {
  if (!url) return false;
  return BUILTIN_TV_POSTER_SET.has(url.trim());
}

const CATEGORY_THEME: Record<
  Exclude<StarTimesCategory, 'All'>,
  { accent: string; bgFrom: string; bgTo: string }
> = {
  'Local & East Africa': { accent: '#fb923c', bgFrom: '#1e293b', bgTo: '#431407' },
  Entertainment: { accent: '#f472b6', bgFrom: '#3b0764', bgTo: '#1f102e' },
  Sports: { accent: '#4ade80', bgFrom: '#064e3b', bgTo: '#091e1a' },
  'News & Business': { accent: '#60a5fa', bgFrom: '#0f172a', bgTo: '#1e3a8a' },
  'Docs & Lifestyle': { accent: '#fbbf24', bgFrom: '#3b2506', bgTo: '#1a1207' },
  'Kids & Family': { accent: '#fde047', bgFrom: '#0891b2', bgTo: '#155e75' },
  Faith: { accent: '#fcd34d', bgFrom: '#1e293b', bgTo: '#451a03' },
};

const CHANNEL_BRAND_PALETTE: Record<
  string,
  { accent: string; bgFrom: string; bgTo: string }
> = {
  k24: { accent: '#f87171', bgFrom: '#7f1d1d', bgTo: '#0f172a' },
  'inooro-tv': { accent: '#38bdf8', bgFrom: '#0c4a6e', bgTo: '#172554' },
  'kameme-tv': { accent: '#fb923c', bgFrom: '#7c2d12', bgTo: '#1c1917' },
  'bukedde-tv-1': { accent: '#34d399', bgFrom: '#065f46', bgTo: '#0f172a' },
  'bukedde-tv-2': { accent: '#facc15', bgFrom: '#047857', bgTo: '#1c1917' },
  'wanluo-tv': { accent: '#fb923c', bgFrom: '#9a3412', bgTo: '#1f1308' },
  'tooro-tv': { accent: '#a78bfa', bgFrom: '#4c1d95', bgTo: '#1e1b4b' },
  'tv-west': { accent: '#fbbf24', bgFrom: '#1e3a8a', bgTo: '#0f172a' },
  'tayari-west-tv': { accent: '#f97316', bgFrom: '#7c2d12', bgTo: '#0c4a6e' },
  'krc-tv': { accent: '#2dd4bf', bgFrom: '#115e59', bgTo: '#0f172a' },
  'spark-tv': { accent: '#f472b6', bgFrom: '#831843', bgTo: '#3b0764' },
  'tv10-rwanda': { accent: '#60a5fa', bgFrom: '#1d4ed8', bgTo: '#0f172a' },
  'isibo-tv': { accent: '#fbbf24', bgFrom: '#92400e', bgTo: '#1e1b4b' },
  'btn-tv': { accent: '#4ade80', bgFrom: '#14532d', bgTo: '#0f172a' },
  'galaxy-tv-ng': { accent: '#c084fc', bgFrom: '#581c87', bgTo: '#0f172a' },
  'africa-24-sport': { accent: '#4ade80', bgFrom: '#14532d', bgTo: '#0c4a6e' },
  'red-bull-tv': { accent: '#f87171', bgFrom: '#1e1b4b', bgTo: '#7f1d1d' },
  'real-madrid-tv': { accent: '#fde047', bgFrom: '#1e293b', bgTo: '#451a03' },
  'fifa-plus': { accent: '#38bdf8', bgFrom: '#0c4a6e', bgTo: '#052e16' },
  'cgtn-documentary': { accent: '#fbbf24', bgFrom: '#1c1917', bgTo: '#713f12' },
  'documentary-plus': { accent: '#f59e0b', bgFrom: '#0f172a', bgTo: '#78350f' },
  euronews: { accent: '#38bdf8', bgFrom: '#0f172a', bgTo: '#0369a1' },
  'africa-24': { accent: '#fbbf24', bgFrom: '#1e3a8a', bgTo: '#7c2d12' },
  'nhk-world': { accent: '#fb7185', bgFrom: '#1e3a8a', bgTo: '#0f172a' },
  'voa-tv': { accent: '#60a5fa', bgFrom: '#172554', bgTo: '#7f1d1d' },
  'news-central': { accent: '#f97316', bgFrom: '#0f172a', bgTo: '#7c2d12' },
  'bbc-world-news': { accent: '#ef4444', bgFrom: '#7f1d1d', bgTo: '#18181b' },
  'sky-news': { accent: '#38bdf8', bgFrom: '#0369a1', bgTo: '#1e1b4b' },
  'al-jazeera': { accent: '#fbbf24', bgFrom: '#1c1917', bgTo: '#92400e' },
  cgtn: { accent: '#60a5fa', bgFrom: '#1e3a8a', bgTo: '#1e293b' },
  bloomberg: { accent: '#34d399', bgFrom: '#09090b', bgTo: '#064e3b' },
  'france-24': { accent: '#60a5fa', bgFrom: '#1d4ed8', bgTo: '#0284c7' },
  africanews: { accent: '#fb923c', bgFrom: '#064e3b', bgTo: '#7c2d12' },
  'trt-world': { accent: '#22d3ee', bgFrom: '#0e7490', bgTo: '#0f172a' },
  'dw-news': { accent: '#38bdf8', bgFrom: '#075985', bgTo: '#0f172a' },
  'akili-kids': { accent: '#fde047', bgFrom: '#0891b2', bgTo: '#0284c7' },
  'ark-tv': { accent: '#fcd34d', bgFrom: '#1e3a8a', bgTo: '#713f12' },
  'glorious-times-tv': { accent: '#f59e0b', bgFrom: '#451a03', bgTo: '#1e293b' },
  daystar: { accent: '#7dd3fc', bgFrom: '#0c4a6e', bgTo: '#1e293b' },
  ewtn: { accent: '#fbbf24', bgFrom: '#7f1d1d', bgTo: '#292524' },
  'loveworld-sat': { accent: '#a78bfa', bgFrom: '#312e81', bgTo: '#4c1d95' },
};

function buildKidsPosterDataUri(): string {
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360">`,
    `<defs>`,
    `<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1">`,
    `<stop offset="0%" stop-color="#06b6d4"/>`,
    `<stop offset="55%" stop-color="#0284c7"/>`,
    `<stop offset="100%" stop-color="#2563eb"/>`,
    `</linearGradient>`,
    `<radialGradient id="sun" cx="84%" cy="18%" r="42%">`,
    `<stop offset="0%" stop-color="#fde047" stop-opacity="0.95"/>`,
    `<stop offset="55%" stop-color="#facc15" stop-opacity="0.28"/>`,
    `<stop offset="100%" stop-color="#facc15" stop-opacity="0"/>`,
    `</radialGradient>`,
    `</defs>`,
    `<rect width="640" height="360" fill="url(#sky)"/>`,
    `<rect width="640" height="360" fill="url(#sun)"/>`,
    `<circle cx="96" cy="292" r="110" fill="#34d399" fill-opacity="0.55"/>`,
    `<circle cx="535" cy="316" r="130" fill="#a78bfa" fill-opacity="0.42"/>`,
    `<circle cx="110" cy="76" r="18" fill="#fde047" fill-opacity="0.88"/>`,
    `<circle cx="144" cy="54" r="10" fill="#f472b6" fill-opacity="0.85"/>`,
    `<circle cx="516" cy="116" r="14" fill="#fb923c" fill-opacity="0.88"/>`,
    `<path d="M548 56 l6 16 l17 1 l-13 10 l4 16 l-14 -9 l-14 9 l4 -16 l-13 -10 l17 -1 z" fill="#fde047" fill-opacity="0.9"/>`,
    `<path d="M74 160 l4 10 l11 1 l-8 7 l2 10 l-9 -5 l-9 5 l2 -10 l-8 -7 l11 -1 z" fill="#ffffff" fill-opacity="0.72"/>`,
    `<ellipse cx="320" cy="356" rx="340" ry="70" fill="#0f766e" fill-opacity="0.32"/>`,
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
  const theme = CHANNEL_BRAND_PALETTE[opts.slug] ?? CATEGORY_THEME[opts.genre];
  const monogram = (opts.monogram || makeMonogram(opts.title)).toUpperCase();
  const isHls = /\.m3u8(\?|$)/i.test(opts.streamUrl);
  const categoryPoster = TV_CATEGORY_POSTERS[opts.genre] || buildKidsPosterDataUri();
  STARTIMES_CHANNEL_META[id] = {
    channelNumber: opts.channelNumber,
    monogram,
    accent: theme.accent,
    bgFrom: theme.bgFrom,
    bgTo: theme.bgTo,
    streamFormat: isHls ? 'HLS' : 'LIVE',
    region: opts.region,
    hasBackdropPoster: true,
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
    poster: categoryPoster,
    cast: [chLabel, 'StarTimes', opts.genre, ...(opts.tags ?? [])],
    synopsis: opts.synopsis,
    streamUrl: opts.streamUrl,
  };
}

export const STARTIMES_DECODER_CHANNELS: CatalogItem[] = [
  // Local & East Africa — Uganda National & Regional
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

  // Faith & Gospel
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
];

export function getStarTimesChannelNumber(item: CatalogItem): number {
  const meta = STARTIMES_CHANNEL_META[item.id];
  if (meta) return meta.channelNumber;
  const match = /\b(\d{2,4})\b/.exec(item.duration || '');
  return match ? Number(match[1]) : 999;
}
