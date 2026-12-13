import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const GET_APP_VISIBLE_MS = 6000;
const GET_APP_HIDDEN_MS = 10000;

interface PWAInstallButtonProps {
  variant?: 'header' | 'banner' | 'card' | 'pill';
  onDismiss?: () => void;
  autoCycle?: boolean;
  className?: string;
}

export function PWAInstallButton({
  variant = 'header',
  onDismiss,
  autoCycle = false,
  className = 'inline-flex',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [guideTab, setGuideTab] = useState<'android' | 'ios'>(() =>
    isIOS ? 'ios' : 'android'
  );
  const [isCycleVisible, setIsCycleVisible] = useState(true);

  useEffect(() => {
    if (!autoCycle || isInstalled || showGuideModal) {
      return;
    }

    const delayMs = isCycleVisible ? GET_APP_VISIBLE_MS : GET_APP_HIDDEN_MS;
    const timer = window.setTimeout(() => {
      setIsCycleVisible((prev) => !prev);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [autoCycle, isInstalled, showGuideModal, isCycleVisible]);

  if (isInstalled) {
    return null;
  }

  const isTriggerVisible = !autoCycle || isCycleVisible || showGuideModal;

  const handleInstallAction = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        setShowGuideModal(false);
        return;
      }
      if (outcome === 'dismissed') {
        return;
      }
    }
    setGuideTab(isIOS ? 'ios' : 'android');
    setShowGuideModal(true);
  };

  return (
    <>
      {isTriggerVisible && variant === 'header' && (
        <button
          type="button"
          onClick={() => void handleInstallAction()}
          aria-label="Get App"
          title="Get App for Android, Tablet & iPhone"
          className={`w-11 h-11 rounded-full flex-col items-center justify-center gap-0.5 shrink-0 bg-[#16161b] hover:bg-[#222229] border border-[#ea580c]/60 text-white transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ea580c] ${className}`}
        >
          <Download className="w-3.5 h-3.5 text-[#f97316]" aria-hidden="true" />
          <span className="text-[8px] font-bold uppercase leading-none tracking-tight text-zinc-200">
            App
          </span>
        </button>
      )}

      {isTriggerVisible && variant === 'pill' && (
        <button
          type="button"
          onClick={() => void handleInstallAction()}
          aria-label="Get App"
          title="Get App for Android, Tablet & iPhone"
          className={`h-9 min-w-[130px] shrink-0 rounded-full border border-slate-200 bg-white hover:border-brand/50 text-slate-700 hover:text-slate-900 px-3.5 text-xs font-semibold transition-colors items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${className}`}
        >
          <Download className="w-3.5 h-3.5 text-brand" aria-hidden="true" />
          <span>Get App</span>
        </button>
      )}

      {isTriggerVisible && variant === 'banner' && (
        <div className="border-b border-white/10 bg-[#121216] px-3 py-2 sm:px-6">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/pwa-192x192.png"
                alt="Wanluomovies app icon"
                className="h-9 w-9 shrink-0 rounded-lg border border-white/15 object-cover"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white">
                  Install Wanluomovies App
                </p>
                <p className="truncate text-[11px] text-zinc-400">
                  Android phone, tablet &amp; iPhone
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleInstallAction()}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-[#ea580c] hover:bg-[#c2410c] px-3.5 text-xs font-bold text-white shadow-sm transition-all active:scale-95"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Dismiss app download banner"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {isTriggerVisible && variant === 'card' && (
        <div className="p-3.5 rounded-2xl bg-white border border-orange-200/80 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="Wanluomovies app icon"
              className="w-10 h-10 rounded-xl border border-slate-200 shrink-0 object-cover"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                Download Wanluomovies App
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Install on Android phone, tablet, or iPhone
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallAction()}
            className="h-9 px-3.5 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 shadow-sm transition-colors active:scale-95"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Install</span>
          </button>
        </div>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-md p-0 sm:p-4"
          onClick={() => setShowGuideModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div
            className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] bg-[#f4f5f8] text-slate-900 border border-white/80 p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Wanluomovies icon"
                  className="w-11 h-11 rounded-xl border border-slate-200 shrink-0 object-cover"
                />
                <div>
                  <h3
                    id="pwa-install-guide-title"
                    className="font-display text-lg font-bold text-slate-900"
                  >
                    Download Wanluomovies App
                  </h3>
                  <p className="text-xs text-slate-500">
                    Runs full-screen on Android, Tablet &amp; iPhone
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close download instructions"
                className="w-9 h-9 rounded-full bg-white hover:bg-slate-50 border border-slate-200/80 text-slate-600 hover:text-slate-900 shadow-sm flex items-center justify-center shrink-0 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstallable && (
              <button
                type="button"
                onClick={() => void handleInstallAction()}
                className="w-full h-11 rounded-full bg-[#ea580c] hover:bg-[#c2410c] text-white text-sm font-bold shadow-lg shadow-[#ea580c]/20 inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Install Now</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70 border border-slate-200">
              <button
                type="button"
                onClick={() => setGuideTab('android')}
                className={`h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  guideTab === 'android'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Tablet className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Android &amp; Tablet</span>
              </button>
              <button
                type="button"
                onClick={() => setGuideTab('ios')}
                className={`h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  guideTab === 'ios'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>iPhone &amp; iPad</span>
              </button>
            </div>

            {guideTab === 'ios' ? (
              <ol className="space-y-2.5 rounded-2xl bg-white border border-slate-200/80 p-4 text-xs text-slate-600 shadow-sm">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#ea580c]">
                    1
                  </span>
                  <span>
                    Open <strong className="text-slate-900">Wanluomovies</strong> in <strong className="text-slate-900">Safari</strong> on your iPhone or iPad.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#ea580c]">
                    2
                  </span>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    Tap the <strong className="text-slate-900 inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 text-[#ea580c]" /> Share</strong> button in the Safari toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#ea580c]">
                    3
                  </span>
                  <span>
                    Scroll down, tap <strong className="text-slate-900">Add to Home Screen</strong>, then tap <strong className="text-slate-900">Add</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 rounded-2xl bg-white border border-slate-200/80 p-4 text-xs text-slate-600 shadow-sm">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#ea580c]">
                    1
                  </span>
                  <span>
                    Open <strong className="text-slate-900">Wanluomovies</strong> in <strong className="text-slate-900">Chrome</strong>, <strong className="text-slate-900">Edge</strong>, or <strong className="text-slate-900">Samsung Internet</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#ea580c]">
                    2
                  </span>
                  <span>
                    Tap the browser menu (<strong className="text-slate-900">&#8942;</strong> or <strong className="text-slate-900">&#8801;</strong>) in the corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-orange-100 text-[11px] font-bold text-[#ea580c]">
                    3
                  </span>
                  <span>
                    Tap <strong className="text-slate-900">Install app</strong> or <strong className="text-slate-900">Add to Home screen</strong>, then tap <strong className="text-slate-900">Install</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full h-11 rounded-full bg-white hover:bg-slate-50 border border-slate-200 text-sm font-semibold text-slate-800 shadow-sm transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
