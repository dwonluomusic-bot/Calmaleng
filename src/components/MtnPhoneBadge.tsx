import { MTN_LOGO_SRC, isMtnUgandaPhone } from '../utils/ugandaPhone';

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
 * Compact inline MTN logo badge shown inside phone number inputs when a Uganda
 * MTN prefix is detected. Uses the exact uploaded brand asset tightly cropped
 * to its centered yellow square mark (3000x2000 canvas, mark occupies ~44.4% width).
 */
export function MtnPhoneBadge({ phone, size = 'md', className = '' }: MtnPhoneBadgeProps) {
  const isMtn = isMtnUgandaPhone(phone);

  return (
    <span
      aria-hidden={!isMtn}
      className={`pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 inline-flex shrink-0 items-center justify-center overflow-hidden bg-[#ffd536] shadow-sm ring-1 ring-black/15 transition-all duration-150 motion-reduce:transition-none ${SIZE_CLASSES[size]} ${
        isMtn ? 'opacity-100 scale-100' : 'opacity-0 scale-90'
      } ${className}`}
    >
      <img
        src={MTN_LOGO_SRC}
        alt={isMtn ? 'MTN' : ''}
        draggable={false}
        className="pointer-events-none absolute left-1/2 top-1/2 h-auto w-[230%] max-w-none -translate-x-1/2 -translate-y-1/2 select-none"
      />
    </span>
  );
}
