import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Monitor, Share, Smartphone, Tablet, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

const GET_APP_VISIBLE_MS = 9000;
const GET_APP_HIDDEN_MS = 20000;
const INSTALL_PROMPT_DISMISSED_KEY = 'wanluomovies_install_prompt_closed_v1';
const INSTALL_PROMPT_COUNTDOWN_SECONDS = 9;
const INSTALL_PROMPT_REAPPEAR_MS = 20000;
const COUNTDOWN_RING_CIRCUMFERENCE = 94.25;

type InstallGuideTab = 'android' | 'ios' | 'desktop';

interface InstallGuideModalProps {
  isOpen: boolean;
  siteName: string;
  isInstallable: boolean;
  initialTab: InstallGuideTab;
  onInstallNow: () => void;
  onClose: () => void;
}

function InstallGuideModal({
  isOpen,
  siteName,
  isInstallable,
  initialTab,
  onInstallNow,
  onClose,
}: InstallGuideModalProps) {
  const [guideTab, setGuideTab] = useState<InstallGuideTab>(initialTab);

  useEffect(() => {
    if (isOpen) {
      setGuideTab(initialTab);
    }
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="pwa-install-guide-title"
    >
      <div
        className="w-full max-w-md rounded-t-[28px] sm:rounded-[28px] glass-panel-strong text-foreground border border-glass-edge p-5 sm:p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] sm:pb-6 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt={`${siteName} icon`}
              className="w-11 h-11 rounded-xl border border-subtle shrink-0 object-cover"
            />
            <div>
              <h3
                id="pwa-install-guide-title"
                className="font-display text-lg font-bold text-foreground"
              >
                Download {siteName} App
              </h3>
              <p className="text-xs text-muted">
                Works on iPhone, Android, Tablet &amp; Computer
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close download instructions"
            className="w-9 h-9 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-muted hover:text-foreground shadow-sm flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {isInstallable && (
          <button
            type="button"
            onClick={onInstallNow}
            className="w-full h-11 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-sm font-bold shadow-lg shadow-black/15 inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Install Now</span>
          </button>
        )}

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-surface border border-subtle">
          <button
            type="button"
            onClick={() => setGuideTab('android')}
            className={`h-9 rounded-lg text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors px-1 ${
              guideTab === 'android'
                ? 'bg-brand text-brand-foreground shadow-sm'
                : 'text-muted hover:text-foreground'
            }`}
          >
            <Tablet className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Android</span>
          </button>
          <button
            type="button"
            onClick={() => setGuideTab('ios')}
            className={`h-9 rounded-lg text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors px-1 ${
              guideTab === 'ios'
                ? 'bg-brand text-brand-foreground shadow-sm'
                : 'text-muted hover:text-foreground'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>iPhone</span>
          </button>
          <button
            type="button"
            onClick={() => setGuideTab('desktop')}
            className={`h-9 rounded-lg text-[11px] sm:text-xs font-semibold inline-flex items-center justify-center gap-1 transition-colors px-1 ${
              guideTab === 'desktop'
                ? 'bg-brand text-brand-foreground shadow-sm'
                : 'text-muted hover:text-foreground'
            }`}
          >
            <Monitor className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>Computer</span>
          </button>
        </div>

        {guideTab === 'ios' ? (
          <ol className="space-y-2.5 rounded-2xl glass-panel border border-subtle p-4 text-xs text-muted shadow-sm">
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                1
              </span>
              <span>
                Open <strong className="text-foreground">{siteName}</strong> in <strong className="text-foreground">Safari</strong> on your iPhone or iPad.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                2
              </span>
              <span className="inline-flex flex-wrap items-center gap-1">
                Tap the <strong className="text-foreground inline-flex items-center gap-1"><Share className="w-3.5 h-3.5 text-brand-ink" /> Share</strong> button in the Safari toolbar.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                3
              </span>
              <span>
                Scroll down, tap <strong className="text-foreground">Add to Home Screen</strong>, then tap <strong className="text-foreground">Add</strong>.
              </span>
            </li>
          </ol>
        ) : guideTab === 'desktop' ? (
          <ol className="space-y-2.5 rounded-2xl glass-panel border border-subtle p-4 text-xs text-muted shadow-sm">
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                1
              </span>
              <span>
                Open <strong className="text-foreground">{siteName}</strong> in <strong className="text-foreground">Chrome</strong>, <strong className="text-foreground">Edge</strong>, <strong className="text-foreground">Brave</strong>, or <strong className="text-foreground">Safari</strong> (Mac).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                2
              </span>
              <span>
                Click the <strong className="text-foreground">Install</strong> icon in the address bar (or <strong className="text-foreground">File &rarr; Add to Dock</strong> in Safari on Mac).
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                3
              </span>
              <span>
                Confirm <strong className="text-foreground">Install</strong> to open it anytime like a desktop app, or bookmark it in any browser.
              </span>
            </li>
          </ol>
        ) : (
          <ol className="space-y-2.5 rounded-2xl glass-panel border border-subtle p-4 text-xs text-muted shadow-sm">
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                1
              </span>
              <span>
                Open <strong className="text-foreground">{siteName}</strong> in <strong className="text-foreground">Chrome</strong>, <strong className="text-foreground">Edge</strong>, or <strong className="text-foreground">Samsung Internet</strong>.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                2
              </span>
              <span>
                Tap the browser menu (<strong className="text-foreground">&#8942;</strong> or <strong className="text-foreground">&#8801;</strong>) in the corner.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-surface-strong border border-brand/45 text-[11px] font-bold text-brand-ink">
                3
              </span>
              <span>
                Tap <strong className="text-foreground">Install app</strong> or <strong className="text-foreground">Add to Home screen</strong>, then tap <strong className="text-foreground">Install</strong>.
              </span>
            </li>
          </ol>
        )}

        <button
          type="button"
          onClick={onClose}
          className="w-full h-11 rounded-full bg-surface hover:bg-surface-hover border border-subtle text-sm font-semibold text-foreground shadow-sm transition-colors"
        >
          Got it
        </button>
      </div>
    </div>
  );
}

interface PWAInstallButtonProps {
  variant?: 'header' | 'banner' | 'card' | 'pill';
  siteName?: string;
  onDismiss?: () => void;
  autoCycle?: boolean;
  className?: string;
}

export function PWAInstallButton({
  variant = 'header',
  siteName = 'Wanluomovies',
  onDismiss,
  autoCycle = false,
  className = 'inline-flex',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isDesktop, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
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
    setShowGuideModal(true);
  };

  return (
    <>
      {isTriggerVisible && variant === 'header' && (
        <button
          type="button"
          onClick={() => void handleInstallAction()}
          aria-label="Install App"
          title="Install App for iPhone, Android, Tablet & Computer"
          className={`h-9 px-2 min-[380px]:px-2.5 sm:px-3.5 rounded-full border border-brand/45 bg-brand/15 hover:bg-brand/25 text-brand-ink items-center justify-center gap-1 sm:gap-1.5 shrink-0 text-[10.5px] min-[380px]:text-[11px] sm:text-xs font-bold tracking-[0.02em] sm:tracking-[0.04em] whitespace-nowrap transition-all active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${className}`}
        >
          <Download className="w-3 h-3 min-[380px]:w-3.5 min-[380px]:h-3.5 shrink-0" aria-hidden="true" />
          <span>Install App</span>
        </button>
      )}

      {isTriggerVisible && variant === 'pill' && (
        <button
          type="button"
          onClick={() => void handleInstallAction()}
          aria-label="Install App"
          title="Install App for iPhone, Android, Tablet & Computer"
          className={`h-9 min-w-[130px] shrink-0 rounded-full border border-subtle bg-surface hover:border-brand/50 hover:bg-surface-hover text-foreground px-3.5 text-xs font-semibold transition-colors items-center justify-center gap-1.5 whitespace-nowrap active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ${className}`}
        >
          <Download className="w-3.5 h-3.5 text-brand-ink" aria-hidden="true" />
          <span>Install App</span>
        </button>
      )}

      {isTriggerVisible && variant === 'banner' && (
        <div className="border-b border-subtle glass-panel px-3 py-2 sm:px-6">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <img
                src="/pwa-192x192.png"
                alt={`${siteName} app icon`}
                className="h-9 w-9 shrink-0 rounded-lg border border-subtle object-cover"
              />
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-foreground">
                  Install {siteName} App
                </p>
                <p className="truncate text-[11px] text-muted">
                  iPhone, Android, Tablet &amp; Computer
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleInstallAction()}
                className="inline-flex h-9 items-center gap-1 rounded-full bg-brand hover:bg-brand-bright px-3.5 text-xs font-bold text-brand-foreground shadow-sm transition-all active:scale-95"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Download</span>
              </button>
              {onDismiss && (
                <button
                  type="button"
                  onClick={onDismiss}
                  aria-label="Dismiss app download banner"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-muted hover:bg-surface-hover hover:text-foreground"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {isTriggerVisible && variant === 'card' && (
        <div className="p-3.5 rounded-2xl glass-panel border border-brand/35 shadow-sm flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt={`${siteName} app icon`}
              className="w-10 h-10 rounded-xl border border-subtle shrink-0 object-cover"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-foreground truncate">
                Download {siteName} App
              </p>
              <p className="text-[11px] text-muted truncate">
                Install on iPhone, Android, Tablet, or Computer
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleInstallAction()}
            className="h-9 px-3.5 rounded-full bg-brand hover:bg-brand-bright text-brand-foreground text-xs font-bold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 shadow-sm transition-colors active:scale-95"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Install</span>
          </button>
        </div>
      )}

      <InstallGuideModal
        isOpen={showGuideModal}
        siteName={siteName}
        isInstallable={isInstallable}
        initialTab={isIOS ? 'ios' : isDesktop ? 'desktop' : 'android'}
        onInstallNow={() => void handleInstallAction()}
        onClose={() => setShowGuideModal(false)}
      />
    </>
  );
}

interface PWAInstallPromptProps {
  siteName?: string;
  suppressed?: boolean;
  inline?: boolean;
}

export function PWAInstallPrompt({
  siteName = 'Wanluomovies',
  suppressed = false,
  inline = false,
}: PWAInstallPromptProps) {
  const { isInstallable, isInstalled, isIOS, isDesktop, install } = usePWAInstall();
  const [isVisible, setIsVisible] = useState(false);
  const [isClosing, setIsClosing] = useState(false);
  const [ringOffset, setRingOffset] = useState(0);
  const [iconFailed, setIconFailed] = useState(false);
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [hasDismissed, setHasDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return Boolean(window.localStorage.getItem(INSTALL_PROMPT_DISMISSED_KEY));
    } catch {
      return false;
    }
  });
  const hasShownOnceRef = useRef(false);
  const isVisibleRef = useRef(false);
  const isClosingRef = useRef(false);
  const showTimeoutRef = useRef<number | null>(null);
  const closeTimeoutRef = useRef<number | null>(null);
  const countdownIntervalRef = useRef<number | null>(null);
  const rafIdRef = useRef<number | null>(null);

  isVisibleRef.current = isVisible;
  isClosingRef.current = isClosing;

  const clearTimers = useCallback(() => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (showTimeoutRef.current !== null) {
      window.clearTimeout(showTimeoutRef.current);
      showTimeoutRef.current = null;
    }
    if (closeTimeoutRef.current !== null) {
      window.clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current);
      countdownIntervalRef.current = null;
    }
  }, []);

  const startVisibleCycleRef = useRef<() => void>(() => {});

  const closePrompt = useCallback(
    (persistDismissal: boolean, scheduleReappear = false) => {
      if (persistDismissal) {
        setHasDismissed(true);
        if (typeof window !== 'undefined') {
          try {
            window.localStorage.setItem(INSTALL_PROMPT_DISMISSED_KEY, '1');
          } catch {
            // Ignore storage write errors
          }
        }
      }
      clearTimers();
      isClosingRef.current = true;
      setIsClosing(true);
      closeTimeoutRef.current = window.setTimeout(() => {
        closeTimeoutRef.current = null;
        isVisibleRef.current = false;
        isClosingRef.current = false;
        setIsVisible(false);
        setIsClosing(false);
      }, 250);

      if (!persistDismissal && scheduleReappear) {
        showTimeoutRef.current = window.setTimeout(() => {
          showTimeoutRef.current = null;
          startVisibleCycleRef.current();
        }, INSTALL_PROMPT_REAPPEAR_MS);
      }
    },
    [clearTimers]
  );

  const startVisibleCycle = useCallback(() => {
    clearTimers();
    hasShownOnceRef.current = true;
    isClosingRef.current = false;
    isVisibleRef.current = true;
    setIsClosing(false);
    setRingOffset(0);
    setIsVisible(true);

    let elapsedSeconds = 0;
    rafIdRef.current = window.requestAnimationFrame(() => {
      rafIdRef.current = null;
      setRingOffset(COUNTDOWN_RING_CIRCUMFERENCE * (1 / INSTALL_PROMPT_COUNTDOWN_SECONDS));
    });

    countdownIntervalRef.current = window.setInterval(() => {
      elapsedSeconds += 1;
      if (elapsedSeconds >= INSTALL_PROMPT_COUNTDOWN_SECONDS) {
        setRingOffset(COUNTDOWN_RING_CIRCUMFERENCE);
        closePrompt(false, true);
        return;
      }
      setRingOffset(
        COUNTDOWN_RING_CIRCUMFERENCE *
          (Math.min(INSTALL_PROMPT_COUNTDOWN_SECONDS, elapsedSeconds + 1) /
            INSTALL_PROMPT_COUNTDOWN_SECONDS)
      );
    }, 1000);
  }, [clearTimers, closePrompt]);

  startVisibleCycleRef.current = startVisibleCycle;

  useEffect(() => {
    if (typeof window === 'undefined') return;

    if (isInstalled || suppressed || hasDismissed) {
      if (showTimeoutRef.current !== null) {
        window.clearTimeout(showTimeoutRef.current);
        showTimeoutRef.current = null;
      }
      if (suppressed && isVisibleRef.current && !isClosingRef.current) {
        closePrompt(false, false);
      }
      return;
    }

    if (isVisible || showTimeoutRef.current !== null) {
      return;
    }

    const delayMs = hasShownOnceRef.current ? INSTALL_PROMPT_REAPPEAR_MS : 800;
    showTimeoutRef.current = window.setTimeout(() => {
      showTimeoutRef.current = null;
      startVisibleCycle();
    }, delayMs);
  }, [isInstalled, suppressed, hasDismissed, isVisible, startVisibleCycle, closePrompt]);

  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        closePrompt(true);
        return;
      }
      if (outcome === 'dismissed') {
        closePrompt(false, true);
        return;
      }
    }
    closePrompt(true);
    setShowGuideModal(true);
  };

  return (
    <>
      {isVisible && (
        <div
          className={
            inline
              ? 'mx-auto flex w-full max-w-7xl justify-center px-4 pt-3 sm:px-6'
              : 'fixed inset-x-0 top-[calc(61px+env(safe-area-inset-top))] min-[380px]:top-[calc(65px+env(safe-area-inset-top))] sm:top-[calc(85px+env(safe-area-inset-top))] z-[45] flex justify-center px-3 pointer-events-none'
          }
        >
          <div
            role="region"
            aria-label={`Install ${siteName}`}
            className={`glass-panel-strong pointer-events-auto flex w-full ${
              inline ? 'max-w-[420px]' : 'max-w-[380px]'
            } items-center gap-2.5 rounded-2xl border border-brand/40 p-3 pr-3.5 ${
              isClosing ? 'animate-pwa-install-exit' : 'animate-pwa-install-enter'
            }`}
          >
            <div
              className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-brand/15"
            >
              {!iconFailed ? (
                <img
                  src="/pwa-192x192.png"
                  alt={siteName}
                  onError={() => setIconFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Download className="h-5 w-5 text-brand-ink" aria-hidden="true" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-bold leading-tight text-foreground">
                Install {siteName}
              </p>
              <p className="mt-0.5 truncate text-[11px] leading-tight text-muted">
                Add to home screen for quick access
              </p>
            </div>

            <button
              type="button"
              onClick={() => void handleInstallClick()}
              style={{
                background:
                  'linear-gradient(135deg, var(--brand-bright, #fed7aa), var(--brand, #fb923c))',
              }}
              className="h-8 shrink-0 rounded-lg px-3.5 text-xs font-extrabold tracking-wide text-brand-foreground shadow-sm transition-all hover:brightness-110 active:scale-95 whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              Install
            </button>

            <button
              type="button"
              onClick={() => closePrompt(true)}
              aria-label="Close install prompt"
              className="relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-muted transition-colors hover:bg-surface-hover hover:text-foreground after:absolute after:-inset-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <svg
              className="h-[30px] w-[30px] shrink-0 -rotate-90"
              viewBox="0 0 36 36"
              aria-hidden="true"
            >
              <circle
                cx="18"
                cy="18"
                r="15"
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="3"
              />
              <circle
                cx="18"
                cy="18"
                r="15"
                fill="none"
                stroke="var(--brand, #fb923c)"
                strokeWidth="3"
                strokeLinecap="round"
                strokeDasharray={COUNTDOWN_RING_CIRCUMFERENCE}
                strokeDashoffset={ringOffset}
                className="transition-[stroke-dashoffset] duration-1000 linear"
              />
            </svg>
          </div>
        </div>
      )}

      <InstallGuideModal
        isOpen={showGuideModal}
        siteName={siteName}
        isInstallable={isInstallable}
        initialTab={isIOS ? 'ios' : isDesktop ? 'desktop' : 'android'}
        onInstallNow={() => void handleInstallClick()}
        onClose={() => setShowGuideModal(false)}
      />
    </>
  );
}
