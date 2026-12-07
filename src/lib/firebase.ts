import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app'
import { getAuth, type Auth } from 'firebase/auth'
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore'
import { getMessaging, isSupported, type Messaging } from 'firebase/messaging'

const meta = import.meta as ImportMeta & {
  env?: Record<string, string | undefined>
}
const env: Record<string, string | undefined> =
  typeof import.meta !== 'undefined' && meta.env ? meta.env : {}

const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY ?? '').trim(),
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN ?? '').trim(),
  projectId: (env.VITE_FIREBASE_PROJECT_ID ?? '').trim(),
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET ?? '').trim(),
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID ?? '').trim(),
  appId: (env.VITE_FIREBASE_APP_ID ?? '').trim(),
}

export const isFirebaseConfigured: boolean =
  firebaseConfig.apiKey.length > 0 && firebaseConfig.projectId.length > 0

let app: FirebaseApp | null = null
let db: Firestore | null = null
let auth: Auth | null = null

if (isFirebaseConfigured) {
  app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig)
  auth = getAuth(app)
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    })
  } catch {
    // Fallback if Firestore was already initialized (e.g. during Vite HMR)
    db = getFirestore(app)
  }
}

export { app, db, auth }

let messagingPromise: Promise<Messaging | null> | null = null

/**
 * Lazily initializes Firebase Cloud Messaging only when Firebase is configured
 * and the current browser supports Web Push / Notification APIs.
 */
export function getMessagingInstance(): Promise<Messaging | null> {
  if (!isFirebaseConfigured || !app || typeof window === 'undefined') {
    return Promise.resolve(null)
  }
  if (!messagingPromise) {
    messagingPromise = isSupported()
      .then((supported) => (supported && app ? getMessaging(app) : null))
      .catch(() => null)
  }
  return messagingPromise
}
