import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import { getMessaging, getToken, onMessage, isSupported, Messaging } from 'firebase/messaging';

// Firebase web config is not secret (it identifies the project, it does not grant access),
// but it can be overridden per environment with VITE_FIREBASE_* variables.
const env = import.meta.env;
const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyC6w89q55MtGeZannvWbN0q7kyHyFC2Gz4',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'vibe-281a7.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'vibe-281a7',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'vibe-281a7.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '1061556019702',
  appId: env.VITE_FIREBASE_APP_ID || '1:1061556019702:web:b90be7cb4a9f91f08627d7',
};

const VAPID_KEY: string =
  env.VITE_FIREBASE_VAPID_KEY || 'BMxe4pBG12tJ9-fVib-59AWVr7iBElNh-QbNulmiJ3asClrzxlroNTIy9s5iWauGc5ueXsHb6We_nepNo_gtMxU';

let messagingPromise: Promise<Messaging | null> | null = null;

// Messaging is unsupported in some browsers (e.g. iOS Safari outside an installed PWA),
// so check first instead of throwing at import time.
const getMessagingSafe = (): Promise<Messaging | null> => {
  if (!messagingPromise) {
    messagingPromise = (async () => {
      try {
        if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
        if (!(await isSupported())) return null;
        const app: FirebaseApp = getApps()[0] ?? initializeApp(firebaseConfig);
        return getMessaging(app);
      } catch (error) {
        console.warn('Firebase messaging unavailable', error);
        return null;
      }
    })();
  }
  return messagingPromise;
};

export const requestForToken = async (): Promise<string | null> => {
  const messaging = await getMessagingSafe();
  if (!messaging) return null;
  try {
    // Reuse the app's own service worker (public/sw.js), which also handles background pushes.
    const registration = await navigator.serviceWorker.ready;
    const currentToken = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
    return currentToken || null;
  } catch (err) {
    console.warn('An error occurred while retrieving token.', err);
    return null;
  }
};

export const onMessageListener = async (callback: (payload: unknown) => void): Promise<() => void> => {
  const messaging = await getMessagingSafe();
  if (!messaging) return () => {};
  return onMessage(messaging, callback);
};
