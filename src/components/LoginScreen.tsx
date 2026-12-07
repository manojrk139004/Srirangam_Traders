import { type FormEvent, useState } from 'react'
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Grid2x2,
  Loader2,
  Lock,
  LogOut,
  Mail,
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
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px 16px',
        background: 'var(--bg, #f4f1ec)',
      }}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: 420,
          margin: 0,
          boxShadow: '0 14px 36px rgba(24, 24, 27, 0.1)',
        }}
      >
        <div
          style={{
            padding: '24px 24px 18px',
            borderBottom: '1px solid var(--border, #e5e0d8)',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
          }}
        >
          <div className="brand-mark" style={{ flexShrink: 0 }}>
            <Grid2x2 size={24} />
          </div>
          <div>
            <h1
              style={{
                margin: 0,
                fontSize: '1.22rem',
                fontWeight: 800,
                color: 'var(--ink, #1c1917)',
              }}
            >
              Sri Rangam Traders
            </h1>
            <p
              style={{
                margin: '2px 0 0',
                fontSize: '0.82rem',
                color: 'var(--ink-muted, #57534e)',
              }}
            >
              Pavagada · Tiles Showroom &amp; Godown
            </p>
          </div>
        </div>

        <div className="card-body" style={{ padding: 24 }}>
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
