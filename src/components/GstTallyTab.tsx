import { FileSpreadsheet, Lock } from 'lucide-react'

export default function GstTallyTab() {
  return (
    <div className="no-print">
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <FileSpreadsheet size={18} color="var(--accent)" />
              GST Tally
            </h2>
            <p className="card-subtitle">Owner-only reconciliation workspace</p>
          </div>
          <span className="stock-badge warn">
            <Lock size={12} style={{ marginRight: 4, verticalAlign: 'middle' }} />
            Owner Only
          </span>
        </div>
        <div className="card-body">
          <div
            style={{
              padding: '32px 20px',
              textAlign: 'center',
              color: 'var(--ink-muted)',
              border: '1px dashed var(--border)',
              borderRadius: 10,
            }}
          >
            <FileSpreadsheet
              size={28}
              color="var(--accent)"
              style={{ marginBottom: 10 }}
            />
            <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--ink)' }}>
              Evening GST Book Reconciliation — Half-Bill &amp; Input Matching Rules Coming Soon
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
