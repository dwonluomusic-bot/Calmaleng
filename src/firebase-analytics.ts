import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAnalytics, isSupported } from 'firebase/analytics';

const firebaseConfig = {
  apiKey: 'AIzaSyCVSW9TIJJ8ZPBidd65qR3yGGNj6MPl-sY',
  authDomain: 'wanluo-movies-3f48b.firebaseapp.com',
  projectId: 'wanluo-movies-3f48b',
  storageBucket: 'wanluo-movies-3f48b.firebasestorage.app',
  messagingSenderId: '973471943059',
  appId: '1:973471943059:web:b12f95cf9d8a5536d84066',
  measurementId: 'G-Y8W4B40T5E',
};

let analyticsInitialization: Promise<void> | undefined;

export function initializeFirebaseAnalytics(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();

  analyticsInitialization ??= isSupported()
    .then((supported) => {
      if (!supported) return;
      const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
      getAnalytics(app);
    })
    .catch(() => undefined);

  return analyticsInitialization;
}
