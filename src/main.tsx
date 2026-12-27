import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { StandaloneRadioShell } from './components/StandaloneRadioShell.tsx';
import { RadioEmbedPlayer } from './components/RadioEmbedPlayer.tsx';
import './index.css';

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  if (import.meta.env.PROD) {
    registerSW({
      immediate: true,
      onRegisterError() {
        // Ignore registration issues in restricted environments
      },
    });
  } else {
    void navigator.serviceWorker
      .getRegistrations()
      .then((registrations) => {
        for (const registration of registrations) {
          if (registration.active?.scriptURL?.includes('dev-sw.js')) {
            void registration.unregister();
          }
        }
      })
      .catch(() => undefined);
  }
}

const currentPath =
  typeof window !== 'undefined'
    ? window.location.pathname.replace(/\/+$/, '').toLowerCase()
    : '';

const rootView =
  currentPath === '/embed/radio' ? (
    <RadioEmbedPlayer />
  ) : currentPath === '/listen' || currentPath === '/radio' ? (
    <StandaloneRadioShell />
  ) : (
    <App />
  );

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>{rootView}</ErrorBoundary>
);
