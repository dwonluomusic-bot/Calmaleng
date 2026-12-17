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
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M2.33537 7.87495C1.79491 9.00229 1.98463 10.3208 2.36407 12.9579L2.64284 14.8952C3.13025 18.2827 3.37396 19.9764 4.54903 20.9882C5.72409 22 7.44737 22 10.8939 22H13.1061C16.5526 22 18.2759 22 19.451 20.9882C20.626 19.9764 20.8697 18.2827 21.3572 14.8952L21.6359 12.9579C22.0154 10.3208 22.2051 9.00229 21.6646 7.87495C21.1242 6.7476 19.9738 6.06234 17.6731 4.69181L16.2882 3.86687C14.199 2.62229 13.1543 2 12 2C10.8457 2 9.80104 2.62229 7.71175 3.86687L6.32691 4.69181C4.02619 6.06234 2.87583 6.7476 2.33537 7.87495ZM8.2501 17.9998C8.2501 17.5856 8.58589 17.2498 9.0001 17.2498H15.0001C15.4143 17.2498 15.7501 17.5856 15.7501 17.9998C15.7501 18.414 15.4143 18.7498 15.0001 18.7498H9.0001C8.58589 18.7498 8.2501 18.414 8.2501 17.9998Z"
        fill="currentColor"
      />
    </svg>
  );
}

function MoviesIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M14.7295 2H9.26953V6.36H14.7295V2Z" fill="currentColor" />
      <path d="M16.2305 2V6.36H21.8705C21.3605 3.61 19.3305 2.01 16.2305 2Z" fill="currentColor" />
      <path
        d="M2 7.85938V16.1894C2 19.8294 4.17 21.9994 7.81 21.9994H16.19C19.83 21.9994 22 19.8294 22 16.1894V7.85938H2ZM14.44 16.1794L12.36 17.3794C11.92 17.6294 11.49 17.7594 11.09 17.7594C10.79 17.7594 10.52 17.6894 10.27 17.5494C9.69 17.2194 9.37 16.5394 9.37 15.6594V13.2594C9.37 12.3794 9.69 11.6994 10.27 11.3694C10.85 11.0294 11.59 11.0894 12.36 11.5394L14.44 12.7394C15.21 13.1794 15.63 13.7994 15.63 14.4694C15.63 15.1394 15.2 15.7294 14.44 16.1794Z"
        fill="currentColor"
      />
      <path d="M7.76891 2C4.66891 2.01 2.63891 3.61 2.12891 6.36H7.76891V2Z" fill="currentColor" />
    </svg>
  );
}

function SeriesIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M8 10.4656V13.5344C8 15.6412 10.2299 16.4543 11.6609 15.7205L14.6534 14.1861C16.4489 13.2655 16.4488 10.7345 14.6534 9.81391L11.6609 8.27949C10.2299 7.54573 8 8.3588 8 10.4656ZM10 13.5344C10 13.8889 10.4126 14.113 10.7484 13.9408L13.7409 12.4064C14.0864 12.2293 14.0864 11.7707 13.7409 11.5936L10.7484 10.0592C10.4126 9.88702 10 10.1111 10 10.4656V13.5344Z"
        fill="currentColor"
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M7 2C4.23858 2 2 4.23858 2 7V17C2 19.7614 4.23858 22 7 22H17C19.7614 22 22 19.7614 22 17V7C22 4.23858 19.7614 2 17 2H7ZM4 7C4 5.34315 5.34315 4 7 4H17C18.6569 4 20 5.34315 20 7V17C20 18.6569 18.6569 20 17 20H7C5.34315 20 4 18.6569 4 17V7Z"
        fill="currentColor"
      />
    </svg>
  );
}

function LiveTvIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M16,19 C16.5523,19 17,19.4477 17,20 C17,20.51285 16.613973,20.9355092 16.1166239,20.9932725 L16,21 L8,21 C7.44772,21 7,20.5523 7,20 C7,19.48715 7.38604429,19.0644908 7.88337975,19.0067275 L8,19 L16,19 Z M20,4 C21.0543909,4 21.9181678,4.81587733 21.9945144,5.85073759 L22,6 L22,16 C22,17.0543909 21.18415,17.9181678 20.1492661,17.9945144 L20,18 L4,18 C2.94563773,18 2.08183483,17.18415 2.00548573,16.1492661 L2,16 L2,6 C2,4.94563773 2.81587733,4.08183483 3.85073759,4.00548573 L4,4 L20,4 Z"
        fill="currentColor"
      />
    </svg>
  );
}

function MusicIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M8.50989 2.00001H15.49C15.7225 1.99995 15.9007 1.99991 16.0565 2.01515C17.1643 2.12352 18.0711 2.78958 18.4556 3.68678H5.54428C5.92879 2.78958 6.83555 2.12352 7.94337 2.01515C8.09917 1.99991 8.27741 1.99995 8.50989 2.00001Z"
        fill="currentColor"
      />
      <path
        d="M6.31052 4.72312C4.91989 4.72312 3.77963 5.56287 3.3991 6.67691C3.39117 6.70013 3.38356 6.72348 3.37629 6.74693C3.77444 6.62636 4.18881 6.54759 4.60827 6.49382C5.68865 6.35531 7.05399 6.35538 8.64002 6.35547H15.5321C17.1181 6.35538 18.4835 6.35531 19.5639 6.49382C19.9833 6.54759 20.3977 6.62636 20.7958 6.74693C20.7886 6.72348 20.781 6.70013 20.773 6.67691C20.3925 5.56287 19.2522 4.72312 17.8616 4.72312H6.31052Z"
        fill="currentColor"
      />
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M15.3276 7.54204H8.67239C5.29758 7.54204 3.61017 7.54204 2.66232 8.52887C1.71447 9.5157 1.93748 11.0403 2.38351 14.0896L2.80648 16.9811C3.15626 19.3724 3.33115 20.568 4.22834 21.284C5.12553 22 6.4488 22 9.09534 22H14.9046C17.5512 22 18.8745 22 19.7717 21.284C20.6689 20.568 20.8437 19.3724 21.1935 16.9811L21.6165 14.0896C22.0625 11.0404 22.2855 9.51569 21.3377 8.52887C20.3898 7.54204 18.7024 7.54204 15.3276 7.54204ZM14.5885 10.1651C13.3569 9.63888 11.9428 10.4305 11.8607 11.6925C11.8571 11.7476 11.8571 11.8164 11.8571 11.8994L11.8571 11.9262C11.8571 11.9559 11.8571 11.9823 11.8578 12.0077L11.8574 15.5219C11.4791 15.3177 11.0399 15.2008 10.5714 15.2008C9.15135 15.2008 8 16.275 8 17.6004C8 18.9257 9.15135 20 10.5714 20C11.9915 20 13.1428 18.9257 13.1429 17.6004L13.1433 13.6814L14.0713 14.1433C14.1497 14.1823 14.2149 14.2148 14.2686 14.2377C15.5003 14.7639 16.9144 13.9723 16.9965 12.7103C17 12.6552 17 12.5864 17 12.5034L17 12.4766C17 12.4427 17 12.413 16.999 12.3841C16.9778 11.7607 16.6121 11.1919 16.0326 10.8811C16.0057 10.8667 15.9777 10.8527 15.9456 10.8367L14.7858 10.2595C14.7074 10.2205 14.6423 10.188 14.5885 10.1651Z"
        fill="currentColor"
      />
      <path
        d="M14.0533 11.2561C13.6426 11.0807 13.1714 11.3447 13.144 11.7651C13.1432 11.7783 13.1429 11.8057 13.1429 11.9191C13.1429 11.9641 13.1429 11.9733 13.1432 11.9805C13.1503 12.1883 13.2721 12.3778 13.4653 12.4814C13.472 12.4851 13.4807 12.4895 13.5232 12.5106L14.6576 13.0752C14.7649 13.1286 14.7909 13.1412 14.8038 13.1467C15.2145 13.3221 15.6858 13.0581 15.7131 12.6377C15.714 12.6245 15.7143 12.5971 15.7143 12.4837C15.7143 12.4387 15.7142 12.4296 15.714 12.4223C15.7069 12.2146 15.585 12.025 15.3919 11.9214L14.0533 11.2561Z"
        fill="currentColor"
      />
      <path
        d="M10.5714 16.4007C11.2816 16.4007 11.8571 16.9378 11.8571 17.6003C11.8571 18.2628 11.2816 18.8001 10.5714 18.8001C9.86127 18.8001 9.28571 18.2629 9.28571 17.6004C9.28571 16.9379 9.86127 16.4007 10.5714 16.4007Z"
        fill="currentColor"
      />
    </svg>
  );
}

function LoginIcon({ className }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="8" r="4" fill="currentColor" />
      <path
        d="M12 13.75C7.85786 13.75 4.5 16.1005 4.5 19C4.5 20.1046 5.39543 21 6.5 21H17.5C18.6046 21 19.5 20.1046 19.5 19C19.5 16.1005 16.1421 13.75 12 13.75Z"
        fill="currentColor"
      />
    </svg>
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
  { id: 'live-tv', label: 'Live TV' },
  { id: 'music', label: 'Music' },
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
