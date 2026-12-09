import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'
import {
  browserSessionPersistence,
  onAuthStateChanged,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db, isFirebaseConfigured } from '../lib/firebase'

export type UserRole = 'owner' | 'employee'

interface FirestoreUserDoc {
  role?: unknown
  displayName?: unknown
  email?: unknown
}

export interface AuthContextValue {
  user: User | null
  role: UserRole | null
  displayName: string | null
  isOwner: boolean
  isEmployee: boolean
  isConfigured: boolean
  loading: boolean
  error: string | null
  signIn: (email: string, password: string) => Promise<void>
  signOutUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

function mapAuthError(err: unknown): string {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = String((err as { code: unknown }).code)
    switch (code) {
      case 'auth/invalid-email':
        return 'Please enter a valid email address.'
      case 'auth/user-disabled':
        return 'This account has been disabled. Contact the Owner.'
      case 'auth/user-not-found':
      case 'auth/wrong-password':
      case 'auth/invalid-credential':
        return 'Incorrect email or password.'
      case 'auth/too-many-requests':
        return 'Too many failed attempts. Please wait a few minutes and try again.'
      case 'auth/network-request-failed':
        return 'Network error. Check your internet connection and try again.'
      default:
        return `Sign-in failed (${code}).`
    }
  }
  if (err instanceof Error && err.message) {
    return err.message
  }
  return 'Sign-in failed. Please try again.'
}

const ACTIVE_SESSION_KEY = 'srt_active_session'

function getNext10PmCutoffMs(nowMs: number): number {
  const dt = new Date(nowMs)
  const tenPmToday = new Date(
    dt.getFullYear(),
    dt.getMonth(),
    dt.getDate(),
    22,
    0,
    0,
    0,
  ).getTime()
  return nowMs < tenPmToday ? tenPmToday : tenPmToday + 24 * 60 * 60 * 1000
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [role, setRole] = useState<UserRole | null>(null)
  const [displayName, setDisplayName] = useState<string | null>(null)
  const [loading, setLoading] = useState<boolean>(isFirebaseConfigured)
  const [error, setError] = useState<string | null>(
    isFirebaseConfigured
      ? null
      : 'Firebase is not configured. Add VITE_FIREBASE_* environment variables to enable login.',
  )

  useEffect(() => {
    if (!isFirebaseConfigured || !auth || !db) {
      setLoading(false)
      return
    }

    const firestore = db
    const firebaseAuth = auth
    let cancelled = false

    void setPersistence(firebaseAuth, browserSessionPersistence).catch(() => {
      // Ignore persistence setup error in restricted storage environments
    })

    const unsubscribe = onAuthStateChanged(firebaseAuth, async (nextUser) => {
      if (cancelled) return

      if (!nextUser) {
        setUser(null)
        setRole(null)
        setDisplayName(null)
        setError(null)
        setLoading(false)
        return
      }

      // Enforce session-only login across browser/PWA close & reopen
      try {
        if (window.sessionStorage.getItem(ACTIVE_SESSION_KEY) !== '1') {
          await signOut(firebaseAuth)
          return
        }
      } catch {
        // Ignore sessionStorage access errors
      }

      setUser(nextUser)
      setLoading(true)
      setError(null)

      try {
        const userSnap = await getDoc(doc(firestore, 'users', nextUser.uid))
        if (cancelled) return

        if (!userSnap.exists()) {
          setRole(null)
          setDisplayName(nextUser.displayName ?? nextUser.email ?? null)
          setError('Account not provisioned — contact Owner.')
          setLoading(false)
          return
        }

        const data = userSnap.data() as FirestoreUserDoc
        if (data.role === 'owner' || data.role === 'employee') {
          setRole(data.role)
          const resolvedName =
            typeof data.displayName === 'string' && data.displayName.trim()
              ? data.displayName.trim()
              : (nextUser.displayName ?? nextUser.email ?? null)
          setDisplayName(resolvedName)
          setError(null)
        } else {
          // Never default to owner if role field is missing or invalid
          setRole(null)
          setDisplayName(nextUser.displayName ?? nextUser.email ?? null)
          setError('Account role is not provisioned — contact Owner.')
        }
      } catch (err) {
        if (cancelled) return
        setRole(null)
        setError(
          err instanceof Error
            ? `Failed to verify account role: ${err.message}`
            : 'Failed to verify account role — contact Owner.',
        )
      } finally {
        if (!cancelled) {
          setLoading(false)
        }
      }
    })

    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  // Auto log out every day at 10:00 PM (22:00 local time)
  useEffect(() => {
    if (!isFirebaseConfigured || !auth || !user) return
    const firebaseAuth = auth
    const cutoffMs = getNext10PmCutoffMs(Date.now())

    const performAutoLogout = () => {
      try {
        window.sessionStorage.removeItem(ACTIVE_SESSION_KEY)
      } catch {
        // Ignore storage errors
      }
      void signOut(firebaseAuth)
    }

    const checkCutoff = () => {
      if (Date.now() >= cutoffMs) {
        performAutoLogout()
      }
    }

    const delayMs = Math.max(1000, cutoffMs - Date.now())
    const timeoutId = window.setTimeout(performAutoLogout, delayMs)
    const intervalId = window.setInterval(checkCutoff, 30_000)
    window.addEventListener('focus', checkCutoff)
    document.addEventListener('visibilitychange', checkCutoff)

    return () => {
      window.clearTimeout(timeoutId)
      window.clearInterval(intervalId)
      window.removeEventListener('focus', checkCutoff)
      document.removeEventListener('visibilitychange', checkCutoff)
    }
  }, [user?.uid])

  const signIn = useCallback(async (email: string, password: string) => {
    if (!isFirebaseConfigured || !auth) {
      const msg =
        'Firebase is not configured. Please contact the administrator.'
      setError(msg)
      throw new Error(msg)
    }

    setError(null)
    try {
      await setPersistence(auth, browserSessionPersistence)
      try {
        window.sessionStorage.setItem(ACTIVE_SESSION_KEY, '1')
      } catch {
        // Ignore storage errors
      }
      await signInWithEmailAndPassword(auth, email.trim(), password)
    } catch (err) {
      try {
        window.sessionStorage.removeItem(ACTIVE_SESSION_KEY)
      } catch {
        // Ignore storage errors
      }
      const msg = mapAuthError(err)
      setError(msg)
      throw new Error(msg)
    }
  }, [])

  const signOutUser = useCallback(async () => {
    try {
      window.sessionStorage.removeItem(ACTIVE_SESSION_KEY)
    } catch {
      // Ignore storage errors
    }
    if (!auth) {
      setUser(null)
      setRole(null)
      setDisplayName(null)
      return
    }
    setError(null)
    await signOut(auth)
  }, [])

  const value: AuthContextValue = {
    user,
    role,
    displayName,
    isOwner: role === 'owner',
    isEmployee: role === 'employee',
    isConfigured: isFirebaseConfigured,
    loading,
    error,
    signIn,
    signOutUser,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) {
    throw new Error('useAuth must be used inside an <AuthProvider>.')
  }
  return ctx
}
