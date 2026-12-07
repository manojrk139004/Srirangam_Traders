import { getApp, getApps } from 'firebase/app'
import { doc, serverTimestamp, setDoc } from 'firebase/firestore'
import {
  getMessaging,
  getToken,
  isSupported,
  onMessage,
  type Messaging,
} from 'firebase/messaging'
import { db, isFirebaseConfigured } from './firebase'

export interface OwnerNotificationToast {
  title: string
  body: string
}

/**
 * Safely returns the Firebase Messaging instance if supported in this browser
 * and Firebase has been configured/initialized.
 */
export async function getMessagingInstance(): Promise<Messaging | null> {
  if (typeof window === 'undefined' || !isFirebaseConfigured) return null
  try {
    const supported = await isSupported()
    if (!supported || getApps().length === 0) return null
    return getMessaging(getApp())
  } catch {
    return null
  }
}

/**
 * Registers browser push notifications strictly for Owner accounts.
 * Saves the FCM registration token under `users/{ownerUid}/fcmTokens/{token}`.
 */
export async function registerOwnerNotifications(
  ownerUid: string,
  role: string = 'owner'
): Promise<string | null> {
  if (role !== 'owner') return null
  if (!isFirebaseConfigured || !db || !ownerUid) return null
  if (
    typeof window === 'undefined' ||
    !('Notification' in window) ||
    !('serviceWorker' in navigator)
  ) {
    return null
  }

  try {
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return null

    const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js')
    const messaging = await getMessagingInstance()
    if (!messaging) return null

    const meta = import.meta as ImportMeta & {
      env?: Record<string, string | undefined>
    }
    const vapidKey = meta.env?.VITE_FIREBASE_VAPID_KEY
    if (!vapidKey) {
      console.warn('VITE_FIREBASE_VAPID_KEY is missing; skipping FCM token registration.')
      return null
    }

    const token = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    })

    if (!token) return null

    await setDoc(
      doc(db, 'users', ownerUid, 'fcmTokens', token),
      {
        token,
        platform: 'web',
        userAgent: navigator.userAgent,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    )

    return token
  } catch (err) {
    console.warn('Failed to register owner notifications:', err)
    return null
  }
}

/**
 * Subscribes to foreground FCM messages so the Owner sees instant in-app toast banners
 * when the app is open. Returns an unsubscribe callback.
 */
export function listenForegroundOwnerNotifications(
  onToast: (payload: OwnerNotificationToast) => void
): () => void {
  let active = true
  let unsubscribeMessaging: (() => void) | null = null

  void getMessagingInstance().then((messaging) => {
    if (!active || !messaging) return
    unsubscribeMessaging = onMessage(messaging, (payload) => {
      const title =
        payload.notification?.title ??
        (typeof payload.data?.title === 'string' ? payload.data.title : 'Sri Rangam Traders')
      const body =
        payload.notification?.body ??
        (typeof payload.data?.body === 'string' ? payload.data.body : 'New shop update.')

      onToast({ title, body })
    })
  })

  return () => {
    active = false
    if (unsubscribeMessaging) {
      unsubscribeMessaging()
      unsubscribeMessaging = null
    }
  }
}
