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

function getTodayFormatted(): string {
  const now = new Date()
  const dd = String(now.getDate()).padStart(2, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const yyyy = now.getFullYear()
  return `${dd}-${mm}-${yyyy}`
}

export default function LoginScreen() {
  const { user, role, isConfigured, loading, error, signIn, signOutUser } =
    useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [roleHint, setRoleHint] = useState<'owner' | 'staff'>('owner')

  const displayError = localError || error
  const isOnline =
    typeof navigator === 'undefined' ? true : navigator.onLine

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
      {/* Left Architectural Hero Panel */}
      <section className="login-hero-col">
        <div className="login-hero-card">
          <img
            src="/shop-bg.jpg"
            alt="Sri Rangam Traders showroom display in Pavagada"
            className="login-hero-img"
          />
          <div className="login-hero-overlay" />

          <header className="login-hero-top">
            <div className="login-hero-brand">
              <div className="login-hero-crest">
                <Grid2x2 size={21} />
              </div>
              <div>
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
                <div style={{ fontSize: '0.76rem', color: '#F3EFEA' }}>
                  Pavagada, Karnataka
                </div>
              </div>
            </div>

            <span className="login-hero-pwa-pill" role="status">
              <span
                className={`arch-pwa-dot ${isOnline ? '' : 'offline'}`}
                aria-hidden="true"
              />
              {isOnline ? 'Offline-Ready PWA • Synced' : 'Offline Mode • Local Cache'}
            </span>
          </header>

          <div className="login-hero-bottom">
            <div>
              <p className="login-hero-eyebrow">
                Architectural Tiles &amp; Sanitaryware
              </p>
              <h1 className="login-hero-title">
                Sri Rangam Traders — Pavagada
              </h1>
              <p className="login-hero-sub">
                Precision Billing, Live Godown Control &amp; Showroom Intelligence.
              </p>
            </div>

            <div className="login-hero-meta">
              <div>
                <div className="login-hero-meta-label">Showroom Tier</div>
                <div className="login-hero-meta-val">V2 Live</div>
              </div>
              <div>
                <div className="login-hero-meta-label">Showroom Date</div>
                <div className="login-hero-meta-val">{getTodayFormatted()}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Right Centered Porcelain Login Card */}
      <section className="login-panel-col">
        <article className="login-card">
          <header style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="login-card-top">
              <span
                style={{
                  fontSize: '0.72rem',
                  fontWeight: 600,
                  textTransform: 'uppercase',
                  letterSpacing: '0.08em',
                  color: 'var(--ink-subtle)',
                }}
              >
                Counter Access
              </span>
              <div
                className="login-role-pills"
                role="group"
                aria-label="Role selector"
              >
                <button
                  type="button"
                  className={`login-role-pill ${roleHint === 'owner' ? 'active' : ''}`}
                  onClick={() => setRoleHint('owner')}
                >
                  Owner
                </button>
                <button
                  type="button"
                  className={`login-role-pill ${roleHint === 'staff' ? 'active' : ''}`}
                  onClick={() => setRoleHint('staff')}
                >
                  Floor Staff
                </button>
              </div>
            </div>

            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: '1.5rem',
                  fontWeight: 600,
                  letterSpacing: '-0.02em',
                  color: 'var(--ink)',
                }}
              >
                Showroom Sign In
              </h2>
              <p
                style={{
                  margin: '6px 0 0',
                  fontSize: '0.86rem',
                  color: 'var(--ink-subtle)',
                  lineHeight: 1.45,
                }}
              >
                Sync today&apos;s paper bill serial and live godown stock.
              </p>
            </div>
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
                    placeholder={
                      roleHint === 'owner'
                        ? 'owner@srirangamtraders.in'
                        : 'staff@srirangamtraders.in'
                    }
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
                  'Sign In to Counter'
                )}
              </button>
            </form>
          )}
        </article>
      </section>
    </main>
  )
}
