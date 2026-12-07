import { Component, type ErrorInfo, type ReactNode, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { AuthProvider } from './contexts/AuthContext.tsx'
import './styles.css'

interface ErrorBoundaryState {
  hasError: boolean
  errorMessage: string
}

class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = {
    hasError: false,
    errorMessage: '',
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || 'An unexpected application error occurred.',
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught application error:', error, info)
  }

  handleExportEmergencyCache = () => {
    try {
      const dump: Record<string, unknown> = {}
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i)
        if (!key) continue
        const raw = window.localStorage.getItem(key)
        if (raw === null) continue
        try {
          dump[key] = JSON.parse(raw)
        } catch {
          dump[key] = raw
        }
      }
      const payload = {
        exportedAt: new Date().toISOString(),
        app: 'Sri Rangam Traders',
        localStorage: dump,
      }
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json',
      })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `sri-rangam-emergency-cache-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
    } catch (exportErr) {
      console.error('Emergency cache export failed:', exportErr)
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            background: '#f4f1ec',
            fontFamily: 'system-ui, -apple-system, sans-serif',
          }}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 480,
              background: '#fff',
              borderRadius: 16,
              padding: 24,
              border: '1px solid #e5e0d8',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.08)',
            }}
          >
            <h1 style={{ margin: '0 0 8px', fontSize: '1.25rem', color: '#991b1b' }}>
              Something went wrong
            </h1>
            <p style={{ margin: '0 0 14px', fontSize: '0.9rem', color: '#57534e' }}>
              Sri Rangam Traders encountered an unexpected error. You can export
              your local cache before reloading.
            </p>
            <pre
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                borderRadius: 8,
                padding: 12,
                fontSize: '0.8rem',
                color: '#7f1d1d',
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
                margin: '0 0 18px',
              }}
            >
              {this.state.errorMessage}
            </pre>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => window.location.reload()}
              >
                Reload App
              </button>
              <button
                type="button"
                className="btn btn-light"
                onClick={this.handleExportEmergencyCache}
              >
                Export Emergency Local Cache
              </button>
            </div>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <AuthProvider>
        <App />
      </AuthProvider>
    </ErrorBoundary>
  </StrictMode>,
)
