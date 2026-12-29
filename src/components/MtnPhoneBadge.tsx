import {
  AIRTEL_LOGO_SRC,
  MTN_LOGO_SRC,
  detectUgandaNetwork,
} from '../utils/ugandaPhone';

interface MtnPhoneBadgeProps {
  phone: string;
  size?: 'sm' | 'md';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<MtnPhoneBadgeProps['size']>, string> = {
  sm: 'h-6 w-6 rounded-[5px]',
  md: 'h-7 w-7 rounded-md',
};

/**
 * Compact inline network logo badge shown inside phone number inputs when a
 * Uganda MTN (76/77/78/79/39) or Airtel (70/74/75) prefix is detected.
 */
export function MtnPhoneBadge({ phone, size = 'md', className = '' }: MtnPhoneBadgeProps) {
  const network = detectUgandaNetwork(phone);
  const isVisible = network !== undefined;
  const bgClass = network === 'airtel' ? 'bg-[#ed1c24]' : 'bg-[#ffd536]';

  return (
    <span
      aria-hidden={!isVisible}
      className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex shrink-0 items-center justify-center overflow-hidden shadow-sm ring-1 ring-black/15 transition-all duration-150 motion-reduce:transition-none ${bgClass} ${SIZE_CLASSES[size]} ${
        isVisible ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
      } ${className}`}
    >
      {network === 'airtel' ? (
        <img
          src={AIRTEL_LOGO_SRC}
          alt="Airtel"
          draggable={false}
          className="pointer-events-none h-full w-full select-none object-cover object-center"
        />
      ) : (
        <img
          src={MTN_LOGO_SRC}
          alt={network === 'mtn' ? 'MTN' : ''}
          draggable={false}
          className="pointer-events-none absolute left-1/2 top-1/2 h-auto w-[230%] max-w-none -translate-x-1/2 -translate-y-1/2 select-none"
        />
      )}
    </span>
  );
}
