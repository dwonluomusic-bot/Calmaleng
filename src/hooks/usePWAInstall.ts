import { useEffect, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

let sharedDeferredPrompt: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<(prompt: BeforeInstallPromptEvent | null) => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    sharedDeferredPrompt = e as BeforeInstallPromptEvent;
    promptListeners.forEach((listener) => listener(sharedDeferredPrompt));
  });

  window.addEventListener('appinstalled', () => {
    sharedDeferredPrompt = null;
    promptListeners.forEach((listener) => listener(null));
  });
}

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  const matchesStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return (
    matchesStandalone ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
}

function detectDeviceFlags() {
  if (typeof window === 'undefined') {
    return { isIOS: false, isAndroid: false, isTablet: false, isDesktop: true };
  }
  const ua = (window.navigator.userAgent || '').toLowerCase();
  const maxTouchPoints = window.navigator.maxTouchPoints || 0;
  const isIPadOS = /macintosh/.test(ua) && maxTouchPoints > 1;
  const isIOS = /iphone|ipad|ipod/.test(ua) || isIPadOS;
  const isAndroid = /android/.test(ua);
  const isTablet = /ipad|tablet/.test(ua) || isIPadOS || (isAndroid && !/mobile/.test(ua));
  const isDesktop = !isIOS && !isAndroid && !isTablet;
  return { isIOS, isAndroid, isTablet, isDesktop };
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => sharedDeferredPrompt
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneMode());
  const [device] = useState(() => detectDeviceFlags());

  useEffect(() => {
    const syncPrompt = (prompt: BeforeInstallPromptEvent | null) => {
      setDeferredPrompt(prompt);
    };
    promptListeners.add(syncPrompt);
    setDeferredPrompt(sharedDeferredPrompt);

    const mediaQuery =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(display-mode: standalone)')
        : null;
    const handleDisplayChange = () => {
      setIsInstalled(detectStandaloneMode());
    };
    const handleAppInstalled = () => {
      sharedDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
    };

    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleDisplayChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(handleDisplayChange);
      }
    }
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      promptListeners.delete(syncPrompt);
      if (mediaQuery) {
        if (typeof mediaQuery.removeEventListener === 'function') {
          mediaQuery.removeEventListener('change', handleDisplayChange);
        } else if (typeof mediaQuery.removeListener === 'function') {
          mediaQuery.removeListener(handleDisplayChange);
        }
      }
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const promptEvent = deferredPrompt || sharedDeferredPrompt;
    if (!promptEvent) return 'unavailable';
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    if (outcome === 'accepted') {
      sharedDeferredPrompt = null;
      setDeferredPrompt(null);
      setIsInstalled(true);
      promptListeners.forEach((listener) => listener(null));
      return 'accepted';
    }
    return 'dismissed';
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS: device.isIOS,
    isAndroid: device.isAndroid,
    isTablet: device.isTablet,
    isDesktop: device.isDesktop,
    install,
  };
}
