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
    <main className="login-split">
      {/* Left Showroom Photo Panel */}
      <section className="login-hero-col">
        <div className="login-hero-card">
          <img
            src="/shop-bg.jpg"
            alt="Sri Rangam Traders showroom in Pavagada"
            className="login-hero-img"
          />
          <div className="login-hero-overlay" />

          <header className="login-hero-top">
            <div className="login-hero-brand">
              <div className="login-hero-crest">
                <Grid2x2 size={21} />
              </div>
              <div
                style={{
                  fontSize: '0.95rem',
                  fontWeight: 700,
                  color: '#FFFFFF',
                  letterSpacing: '-0.01em',
                }}
              >
                Sri Rangam Traders
              </div>
            </div>
          </header>

          <div className="login-hero-bottom">
            <h1 className="login-hero-title">Sri Rangam Traders</h1>
          </div>
        </div>
      </section>

      {/* Right Centered Sign In Card */}
      <section className="login-panel-col">
        <article className="login-card">
          <header>
            <h2
              style={{
                margin: 0,
                fontSize: '1.5rem',
                fontWeight: 600,
                letterSpacing: '-0.02em',
                color: 'var(--ink)',
              }}
            >
              Sign In
            </h2>
          </header>

          {!isConfigured && (
            <div
              role="alert"
              style={{
                display: 'flex',
                gap: 10,
                alignItems: 'flex-start',
                padding: '12px 14px',
                borderRadius: 12,
                background: 'var(--amber-bg)',
                border: '1px solid rgba(180, 83, 9, 0.25)',
                color: 'var(--amber-text)',
                fontSize: '0.84rem',
              }}
            >
              <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <strong>Firebase Configuration Missing</strong>
                <div style={{ marginTop: 4 }}>
                  Set <code>VITE_FIREBASE_API_KEY</code> and project variables in{' '}
                  <code>.env.local</code> to enable sign-in.
                </div>
              </div>
            </div>
          )}

          {user && !role ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div
                role="alert"
                style={{
                  display: 'flex',
                  gap: 10,
                  alignItems: 'flex-start',
                  padding: '14px',
                  borderRadius: 12,
                  background: 'var(--danger-soft)',
                  border: '1px solid rgba(185, 28, 28, 0.25)',
                  color: 'var(--danger)',
                  fontSize: '0.86rem',
                }}
              >
                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Account not provisioned — contact Owner</strong>
                  <div style={{ marginTop: 4 }}>
                    Signed in as <strong>{user.email || user.uid}</strong>, but no
                    role has been assigned in Firestore{' '}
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
            <form
              onSubmit={handleSubmit}
              noValidate
              style={{ display: 'flex', flexDirection: 'column', gap: 16 }}
            >
              {displayError && (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    gap: 8,
                    alignItems: 'flex-start',
                    padding: '10px 12px',
                    borderRadius: 12,
                    background: 'var(--danger-soft)',
                    border: '1px solid rgba(185, 28, 28, 0.25)',
                    color: 'var(--danger)',
                    fontSize: '0.84rem',
                  }}
                >
                  <AlertTriangle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
                  <span>{displayError}</span>
                </div>
              )}

              <div>
                <label className="field-label" htmlFor="login-email">
                  Email Address
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 13,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--ink-muted)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    className="login-input"
                    placeholder="you@srirangamtraders.in"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={!isConfigured || submitting || loading}
                    style={{ paddingLeft: 40 }}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="field-label" htmlFor="login-password">
                  Password
                </label>
                <div style={{ position: 'relative' }}>
                  <Lock
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 13,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--ink-muted)',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    className="login-input"
                    placeholder="Enter password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    disabled={!isConfigured || submitting || loading}
                    style={{ paddingLeft: 40, paddingRight: 42 }}
                    required
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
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
                      color: 'var(--ink-muted)',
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
                  fontSize: '0.94rem',
                  borderRadius: 12,
                  marginTop: 4,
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
        </article>
      </section>
    </main>
  )
}
