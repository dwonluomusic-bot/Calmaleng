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
    <span className={`inline-flex items-center justify-center shrink-0 ${className ?? ''}`} aria-hidden="true">
      <img
        src="/images/home-page-icon.png"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="h-full w-full scale-[1.22] object-contain select-none pointer-events-none"
      />
    </span>
  );
}

function MoviesIcon({ className }: IconProps) {
  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className ?? ''}`} aria-hidden="true">
      <img
        src="/images/nigeria-logo-icon.svg"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="h-full w-full object-contain select-none pointer-events-none"
      />
    </span>
  );
}

function SeriesIcon({ className }: IconProps) {
  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className ?? ''}`} aria-hidden="true">
      <img
        src="/assets/aistudio/pngtree-3d-movie-clapper-icon-for-video-editing-app-png-image_17975365_ee18159a.webp"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="h-full w-full scale-[1.08] object-contain select-none pointer-events-none"
      />
    </span>
  );
}

function LiveTvIcon({ className }: IconProps) {
  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className ?? ''}`} aria-hidden="true">
      <img
        src="/images/startimes-icon.png"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="h-full w-full scale-[0.93] object-contain select-none pointer-events-none"
      />
    </span>
  );
}

function MusicIcon({ className }: IconProps) {
  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className ?? ''}`} aria-hidden="true">
      <img
        src="/images/agent-group-icon.png"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="h-full w-full scale-[0.84] object-contain select-none pointer-events-none"
      />
    </span>
  );
}

function LoginIcon({ className }: IconProps) {
  return (
    <span className={`inline-flex items-center justify-center shrink-0 ${className ?? ''}`} aria-hidden="true">
      <img
        src="/assets/aistudio/11284777_a8b93ea8.png"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="h-full w-full object-contain select-none pointer-events-none"
      />
    </span>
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


export const NAVIGATION_ICON_OPTIONS: { id: NavigationIconId; label: string }[] = [
  { id: 'home', label: 'Home' },
  { id: 'movies', label: 'Nigerians' },
  { id: 'series', label: 'Action' },
  { id: 'live-tv', label: 'Live Tv' },
  { id: 'music', label: 'Agents' },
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
