import { useEffect, useState } from 'react';
import { Download, Share, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const GET_APP_VISIBLE_MS = 6000;
const GET_APP_HIDDEN_MS = 10000;

interface PWAInstallButtonProps {
  variant?: 'header' | 'banner' | 'card';
  onDismiss?: () => void;
  autoCycle?: boolean;
  cyclePaused?: boolean;
}

export function PWAInstallButton({
  variant = 'header',
  onDismiss,
  autoCycle = false,
  cyclePaused = false,
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [guideTab, setGuideTab] = useState<'android' | 'ios'>(() =>
    isIOS ? 'ios' : 'android'
  );
  const [isCycleVisible, setIsCycleVisible] = useState(true);

  useEffect(() => {
    if (!autoCycle || isInstalled || cyclePaused || showGuideModal) {
      return;
    }

    const delayMs = isCycleVisible ? GET_APP_VISIBLE_MS : GET_APP_HIDDEN_MS;
    const timer = window.setTimeout(() => {
      setIsCycleVisible((prev) => !prev);
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [autoCycle, isInstalled, cyclePaused, showGuideModal, isCycleVisible]);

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
          aria-label="Download WANLUOMOVIES app"
          title="Download App for Android, Tablet & iPhone"
          className="hidden sm:inline-flex h-11 px-3.5 rounded-full bg-[#131925] hover:bg-[#1a2232] border border-[#ef4444]/50 text-white text-sm font-semibold whitespace-nowrap shrink-0 items-center gap-1.5 transition-colors active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#ef4444]"
        >
          <Download className="w-4 h-4 text-[#ef4444]" aria-hidden="true" />
          <span>Get App</span>
        </button>
      )}

      {isTriggerVisible && variant === 'banner' && (
        <div className="sm:hidden border-b border-white/10 bg-[#0d141d] px-3 py-2">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/pwa-192x192.png"
                alt="WANLUOMOVIES app icon"
                className="h-9 w-9 shrink-0 rounded-lg border border-white/15 object-cover"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-white">
                  Install WANLUOMOVIES App
                </p>
                <p className="truncate text-[11px] text-[#8e98ad]">
                  Android phone, tablet &amp; iPhone
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleInstallAction()}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-[#ef4444] px-3.5 text-xs font-bold text-[#06120d] transition-transform active:scale-95"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Dismiss app download banner"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[#8e98ad] hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {isTriggerVisible && variant === 'card' && (
        <div className="p-3.5 rounded-xl bg-[#0e151f] border border-[#ef4444]/30 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="WANLUOMOVIES app icon"
              className="w-10 h-10 rounded-xl border border-white/10 shrink-0 object-cover"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-white truncate">
                Download WANLUOMOVIES App
              </p>
              <p className="text-[11px] text-[#8e98ad] truncate">
                Install on Android phone, tablet, or iPhone
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallAction()}
            className="h-9 px-3.5 rounded-full bg-[#ef4444] hover:bg-[#19eab0] text-[#06120d] text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors active:scale-95"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Install</span>
          </button>
        </div>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={() => setShowGuideModal(false)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
        >
          <div
            className="w-full max-w-md rounded-t-3xl sm:rounded-2xl bg-[#131a26] border border-[#242e42] p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="WANLUOMOVIES icon"
                  className="w-11 h-11 rounded-xl border border-white/15 shrink-0 object-cover"
                />
                <div>
                  <h3
                    id="pwa-install-guide-title"
                    className="font-display text-lg font-bold text-white"
                  >
                    Download WANLUOMOVIES App
                  </h3>
                  <p className="text-xs text-[#8e98ad]">
                    Runs full-screen on Android, Tablet &amp; iPhone
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="Close download instructions"
                className="w-9 h-9 rounded-full bg-[#1b2333] hover:bg-[#242f45] text-[#94a3b8] hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInstallable && (
              <button
                type="button"
                onClick={() => void handleInstallAction()}
                className="w-full h-11 rounded-full bg-gradient-to-b from-[#ef4444] to-[#dc2626] text-[#06120d] text-sm font-bold inline-flex items-center justify-center gap-2 transition-transform active:scale-[0.98]"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Install Now</span>
              </button>
            )}

            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0e151f] border border-[#20293b]">
              <button
                type="button"
                onClick={() => setGuideTab('android')}
                className={`h-9 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                  guideTab === 'android'
                    ? 'bg-[#1c2538] text-white'
                    : 'text-[#7c869a] hover:text-white'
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
                    ? 'bg-[#1c2538] text-white'
                    : 'text-[#7c869a] hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                <span>iPhone &amp; iPad</span>
              </button>
            </div>

            {guideTab === 'ios' ? (
              <ol className="space-y-2.5 rounded-xl bg-[#0e151f] border border-[#222c40] p-4 text-xs text-[#cbd5e1]">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ef4444]/20 text-[11px] font-bold text-[#ef4444]">
                    1
                  </span>
                  <span>
                    Open <strong className="text-white">WANLUOMOVIES</strong> in <strong className="text-white">Safari</strong> on your iPhone or iPad.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ef4444]/20 text-[11px] font-bold text-[#ef4444]">
                    2
                  </span>
                  <span className="inline-flex flex-wrap items-center gap-1">
                    Tap the <strong className="text-white inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 text-[#ef4444]" /> Share</strong> button in the Safari toolbar.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ef4444]/20 text-[11px] font-bold text-[#ef4444]">
                    3
                  </span>
                  <span>
                    Scroll down, tap <strong className="text-white">Add to Home Screen</strong>, then tap <strong className="text-white">Add</strong>.
                  </span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 rounded-xl bg-[#0e151f] border border-[#222c40] p-4 text-xs text-[#cbd5e1]">
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ef4444]/20 text-[11px] font-bold text-[#ef4444]">
                    1
                  </span>
                  <span>
                    Open <strong className="text-white">WANLUOMOVIES</strong> in <strong className="text-white">Chrome</strong>, <strong className="text-white">Edge</strong>, or <strong className="text-white">Samsung Internet</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ef4444]/20 text-[11px] font-bold text-[#ef4444]">
                    2
                  </span>
                  <span>
                    Tap the browser menu (<strong className="text-white">&#8942;</strong> or <strong className="text-white">&#8801;</strong>) in the corner.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#ef4444]/20 text-[11px] font-bold text-[#ef4444]">
                    3
                  </span>
                  <span>
                    Tap <strong className="text-white">Install app</strong> or <strong className="text-white">Add to Home screen</strong>, then tap <strong className="text-white">Install</strong>.
                  </span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full h-11 rounded-full bg-[#1b2333] hover:bg-[#253045] text-sm font-semibold text-white transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
