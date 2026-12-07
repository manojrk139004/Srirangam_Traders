import { type FormEvent, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  EyeOff,
  Grid2x2,
  Loader2,
  Lock,
  LogOut,
  Mail,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'

export default function LoginScreen() {
  const { user, role, isConfigured, loading, error, signIn, signOutUser } =
    useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)

  const displayError = localError || error

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const trimmedEmail = email.trim()
    if (!trimmedEmail || !password) {
      setLocalError('Please enter both email and password.')
      return
    }
    setLocalError(null)
    setSubmitting(true)
    try {
      await signIn(trimmedEmail, password)
    } catch (err) {
      if (err instanceof Error && err.message) {
        setLocalError(err.message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="login-page">
      <div className="login-shell">
        <aside className="login-hero">
          <div className="login-hero-top">
            <div className="login-brand-row">
              <div className="login-brand-mark">
                <Grid2x2 size={24} />
              </div>
              <div>
                <h1 className="login-brand-title">Sri Rangam Traders</h1>
                <p className="login-brand-sub">
                  Pavagada · Tiles Showroom &amp; Godown
                </p>
              </div>
            </div>
            <p className="login-hero-tagline">
              Smart showroom billing, room &amp; bathroom tile estimation, live
              godown stock, and instant owner approvals.
            </p>
          </div>

          <ul className="login-hero-features">
            <li>
              <CheckCircle2 size={16} />
              <span>Real-time stock sync across counter &amp; mobile</span>
            </li>
            <li>
              <CheckCircle2 size={16} />
              <span>Room, skirting &amp; 4-wall bathroom calculators</span>
            </li>
            <li>
              <ShieldCheck size={16} />
              <span>Role-secured Owner &amp; Counter Staff access</span>
            </li>
          </ul>
        </aside>

        <div className="login-form-panel">
          {!isConfigured && (
            <div
              role="alert"
              style={{
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
                padding: '12px 14px',
                borderRadius: 10,
                background: '#fef3c7',
                border: '1px solid #f59e0b',
                color: '#92400e',
                fontSize: '0.86rem',
                marginBottom: 18,
              }}
            >
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Firebase Configuration Missing</strong>
                <div style={{ marginTop: 4 }}>
                  Set <code>VITE_FIREBASE_API_KEY</code>,{' '}
                  <code>VITE_FIREBASE_AUTH_DOMAIN</code>,{' '}
                  <code>VITE_FIREBASE_PROJECT_ID</code>, and related env vars in{' '}
                  <code>.env.local</code> to enable sign-in.
                </div>
              </div>
            </div>
          )}

          {user && !role ? (
            <div>
              <div
                role="alert"
                style={{
                  display: 'flex',
                  gap: 10,
                  alignItems: 'flex-start',
                  padding: '14px',
                  borderRadius: 10,
                  background: '#fee2e2',
                  border: '1px solid #ef4444',
                  color: '#991b1b',
                  fontSize: '0.88rem',
                  marginBottom: 16,
                }}
              >
                <AlertTriangle
                  size={18}
                  style={{ flexShrink: 0, marginTop: 2 }}
                />
                <div>
                  <strong>Account not provisioned — contact Owner</strong>
                  <div style={{ marginTop: 4 }}>
                    Signed in as <strong>{user.email || user.uid}</strong>, but
                    no role has been assigned in Firestore{' '}
                    <code>users/{user.uid}</code>.
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="btn btn-dark"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => void signOutUser()}
              >
                <LogOut size={16} />
                Sign Out
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              <h2
                style={{
                  margin: '0 0 6px',
                  fontSize: '1.05rem',
                  fontWeight: 700,
                }}
              >
                Staff &amp; Owner Sign In
              </h2>
              <p
                style={{
                  margin: '0 0 18px',
                  fontSize: '0.84rem',
                  color: 'var(--ink-muted, #57534e)',
                }}
              >
                Sign in with your Sri Rangam Traders account to continue.
              </p>

              {displayError && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'flex-start',
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#fee2e2',
                    border: '1px solid #ef4444',
                    color: '#991b1b',
                    fontSize: '0.85rem',
                    marginBottom: 16,
                  }}
                >
                  <AlertTriangle
                    size={16}
                    style={{ flexShrink: 0, marginTop: 2 }}
                  />
                  <span>{displayError}</span>
                </div>
              )}

              <div style={{ marginBottom: 14 }}>
                <label className="field-label" htmlFor="login-email">
                  Email Address
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--ink-muted, #78716c)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    placeholder="owner@srirangamtraders.in"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={!isConfigured || submitting || loading}
                    style={{ paddingLeft: 38, width: '100%' }}
                    required
                  />
                </div>
              </div>

              <div style={{ marginBottom: 20 }}>
                <label className="field-label" htmlFor="login-password">
                  Password
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--ink-muted, #78716c)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={!isConfigured || submitting || loading}
                    style={{
                      paddingLeft: 38,
                      paddingRight: 42,
                      width: '100%',
                    }}
                    required
                  />
                  <button
                    type="button"
                    aria-label={
                      showPassword ? 'Hide password' : 'Show password'
                    }
                    onClick={() => setShowPassword((s) => !s)}
                    disabled={!isConfigured || submitting}
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'transparent',
                      border: 'none',
                      padding: 6,
                      cursor: 'pointer',
                      color: 'var(--ink-muted, #78716c)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={!isConfigured || submitting || loading}
                style={{
                  width: '100%',
                  justifyContent: 'center',
                  padding: '12px 16px',
                  fontSize: '0.95rem',
                }}
              >
                {submitting ? (
                  <>
                    <Loader2 size={16} className="spin" />
                    Signing In...
                  </>
                ) : (
                  'Sign In'
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
