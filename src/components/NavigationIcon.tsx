import {
  Bookmark,
  Clapperboard,
  Compass,
  ExternalLink,
  Flame,
  Folder,
  Globe,
  Heart,
  Sparkles,
  Star,
} from 'lucide-react';
import type { NavigationIconId } from '../data/siteAppearance';

interface IconProps {
  className?: string;
}

function HomeIcon({ className }: IconProps) {
  return (
    <img
      src="/images/home-gold-icon.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      className={`${className ?? ''} object-contain select-none pointer-events-none`}
    />
  );
}

function MoviesIcon({ className }: IconProps) {
  return (
    <img
      src="/images/nigerian-gold-film-icon.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      className={`${className ?? ''} object-contain select-none pointer-events-none`}
    />
  );
}

function SeriesIcon({ className }: IconProps) {
  return (
    <img
      src="/images/action-gold-film-play-icon.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      className={`${className ?? ''} object-contain select-none pointer-events-none`}
    />
  );
}

function LiveTvIcon({ className }: IconProps) {
  return (
    <img
      src="/images/startimes-icon.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      className={`${className ?? ''} object-contain select-none pointer-events-none`}
    />
  );
}

function MusicIcon({ className }: IconProps) {
  return (
    <img
      src="/images/agent-gold-people-icon.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      className={`${className ?? ''} object-contain select-none pointer-events-none`}
    />
  );
}

function LoginIcon({ className }: IconProps) {
  return (
    <img
      src="/images/profile-gold-icon.png"
      alt=""
      aria-hidden="true"
      draggable={false}
      referrerPolicy="no-referrer"
      className={`${className ?? ''} object-contain select-none pointer-events-none`}
    />
  );
}

function CartoonIcon({ className }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M5.66 10.54A2.6 2.6 0 1 1 9.04 7.16" />
      <path d="M14.96 7.16A2.6 2.6 0 1 1 18.34 10.54" />
      <circle cx="12" cy="13.5" r="7" />
      <circle cx="9.6" cy="12.5" r="1.05" fill="currentColor" stroke="none" />
      <circle cx="14.4" cy="12.5" r="1.05" fill="currentColor" stroke="none" />
      <path d="M9.1 15.5a3.2 2.9 0 0 0 5.8 0" />
    </svg>
  );
}


function ShortsIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <rect
        x="5"
        y="2"
        width="14"
        height="20"
        rx="4"
        stroke="currentColor"
        strokeWidth="2"
      />
      <path
        d="M10.2 9.4C10.2 8.88 10.78 8.56 11.22 8.84L15.1 11.44C15.5 11.71 15.5 12.29 15.1 12.56L11.22 15.16C10.78 15.44 10.2 15.12 10.2 14.6V9.4Z"
        fill="currentColor"
      />
    </svg>
  );
}

export const NAVIGATION_ICON_OPTIONS: { id: NavigationIconId; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Movies' },
  { id: 'series', label: 'Series' },
  { id: 'shorts', label: 'Shorts' },
  { id: 'live-tv', label: 'StarTimes' },
  { id: 'music', label: 'Agent' },
  { id: 'login', label: 'Profile' },
  { id: 'flame', label: 'Trending' },
  { id: 'star', label: 'Featured' },
  { id: 'sparkles', label: 'New' },
  { id: 'compass', label: 'Explore' },
  { id: 'bookmark', label: 'Saved' },
  { id: 'heart', label: 'Favorites' },
  { id: 'globe', label: 'World' },
  { id: 'clapperboard', label: 'Cinema' },
  { id: 'folder', label: 'Category' },
  { id: 'cartoon', label: 'Cartoon' },
  { id: 'external-link', label: 'Link' },
];

export function NavigationIcon({
  icon,
  className = 'w-5 h-5 shrink-0',
}: {
  icon: NavigationIconId;
  className?: string;
}) {
  switch (icon) {
    case 'home':
      return <HomeIcon className={className} />;
    case 'movies':
      return <MoviesIcon className={className} />;
    case 'series':
      return <SeriesIcon className={className} />;
    case 'shorts':
      return <ShortsIcon className={className} />;
    case 'live-tv':
      return <LiveTvIcon className={className} />;
    case 'music':
      return <MusicIcon className={className} />;
    case 'login':
      return <LoginIcon className={className} />;
    case 'flame':
      return <Flame className={className} aria-hidden="true" />;
    case 'star':
      return <Star className={className} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'compass':
      return <Compass className={className} aria-hidden="true" />;
    case 'bookmark':
      return <Bookmark className={className} aria-hidden="true" />;
    case 'heart':
      return <Heart className={className} aria-hidden="true" />;
    case 'globe':
      return <Globe className={className} aria-hidden="true" />;
    case 'clapperboard':
      return <Clapperboard className={className} aria-hidden="true" />;
    case 'folder':
      return <Folder className={className} aria-hidden="true" />;
    case 'cartoon':
      return <CartoonIcon className={className} />;
    case 'external-link':
      return <ExternalLink className={className} aria-hidden="true" />;
    default:
      return <Compass className={className} aria-hidden="true" />;
  }
}
