import { Building2, Lock } from 'lucide-react'

export default function HouseContractsTab() {
  return (
    <div className="no-print">
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Building2 size={18} color="var(--accent)" />
              House Contracts
            </h2>
            <p className="card-subtitle">Owner-only project &amp; site ledger</p>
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
            <Building2
              size={28}
              color="var(--accent)"
              style={{ marginBottom: 10 }}
            />
            <div style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--ink)' }}>
              House &amp; Site Contract Tracking — Coming Soon
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
