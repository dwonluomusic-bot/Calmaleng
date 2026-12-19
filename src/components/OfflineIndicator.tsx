import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(70px+env(safe-area-inset-bottom))] left-4 z-50 flex items-center gap-2 rounded-full border border-[#eab308]/40 bg-[#0b192c]/95 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur-md"
    >
      <WifiOff className="h-3.5 w-3.5 text-[#facc15]" aria-hidden="true" />
      <span>Offline Mode — Cached app is active</span>
    </div>
  );
}
