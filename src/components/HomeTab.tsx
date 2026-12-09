import { useMemo } from 'react'
import {
  ArrowUpRight,
  BellRing,
  BookmarkCheck,
  Calculator,
  Package,
  Receipt,
  RotateCcw,
} from 'lucide-react'
import { computeBillAnalytics, formatBillQuantitySummary } from '../lib/billAnalytics'
import {
  type AdvanceBooking,
  type EmployeeProfile,
  type ExpenseEntry,
  getBillCreditStatus,
  type InventoryItem,
  type SavedBill,
  type StockAdjustment,
  type TileReturnRecord,
} from '../lib/inventoryStore'
import { formatINRExactTwoDecimals } from '../lib/tileCalculator'

export type AppTabId =
  | 'home'
  | 'rooms'
  | 'bathroom'
  | 'billing'
  | 'advances'
  | 'drafts'
  | 'returns'
  | 'inventory'
  | 'expenses'
  | 'summary'
  | 'gstTally'
  | 'houseContracts'

interface HomeTabProps {
  inventory: InventoryItem[]
  bills: SavedBill[]
  employees?: EmployeeProfile[]
  expenses?: ExpenseEntry[]
  tileReturns?: TileReturnRecord[]
  advanceBookings?: AdvanceBooking[]
  stockAdjustments?: StockAdjustment[]
  todayDate: string
  pendingDraftsCount?: number
  onNavigate: (tab: AppTabId) => void
}

export default function HomeTab({
  inventory,
  bills,
  employees = [],
  expenses = [],
  tileReturns = [],
  advanceBookings = [],
  stockAdjustments = [],
  todayDate,
  pendingDraftsCount = 0,
  onNavigate,
}: HomeTabProps) {
  const report = useMemo(
    () =>
      computeBillAnalytics(bills, inventory, {
        referenceDate: todayDate,
        deadStockDays: 30,
        employees,
        expenses,
        tileReturns,
        advanceBookings,
        stockAdjustments,
      }),
    [
      bills,
      inventory,
      todayDate,
      employees,
      expenses,
      tileReturns,
      advanceBookings,
      stockAdjustments,
    ],
  )

  const lowStockCount = useMemo(
    () => inventory.filter((i) => i.boxes < 20).length,
    [inventory],
  )

  const activeLockedBoxes = useMemo(
    () =>
      advanceBookings
        .filter((b) => b.status === 'active')
        .reduce(
          (sum, b) =>
            sum + b.items.reduce((s, it) => s + Math.max(0, it.boxes || 0), 0),
          0,
        ),
    [advanceBookings],
  )

  const expiringSoonCount = useMemo(
    () =>
      advanceBookings.filter(
        (b) => b.status === 'active' && b.expiresAt <= todayDate,
      ).length,
    [advanceBookings, todayDate],
  )

  const todaySplit = useMemo(() => {
    const todayBills = bills.filter((b) => b.date === todayDate)
    let cash = 0
    let upi = 0
    let credit = 0
    for (const b of todayBills) {
      if (b.paymentSplit) {
        cash += Number(b.paymentSplit.cashPaid || 0) || 0
        upi += Number(b.paymentSplit.upiPaid || 0) || 0
        credit += Number(b.paymentSplit.creditBalance || 0) || 0
      } else if (b.paymentMode === 'UPI') {
        upi += Number(b.grandTotal || 0) || 0
      } else if (b.paymentMode === 'Credit / Balance') {
        const st = getBillCreditStatus(b)
        cash += st.initialPaid.toNumber()
        credit += st.pending.toNumber()
      } else {
        cash += Number(b.grandTotal || 0) || 0
      }
    }
    const total = cash + upi + credit
    const instantPct = total > 0 ? Math.round(((cash + upi) / total) * 100) : 100
    const cashPct = total > 0 ? (cash / total) * 100 : 0
    const upiPct = total > 0 ? (upi / total) * 100 : 0
    const creditPct = total > 0 ? (credit / total) * 100 : 0
    return { cash, upi, credit, total, instantPct, cashPct, upiPct, creditPct }
  }, [bills, todayDate])

  const recentBills = useMemo(() => bills.slice(0, 6), [bills])

  return (
    <div className="home-arch-wrap no-print">
      {pendingDraftsCount > 0 && (
        <div
          className="inv-banner"
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            background: 'var(--amber-bg)',
            borderColor: 'rgba(180, 83, 9, 0.25)',
            color: 'var(--amber-text)',
            borderRadius: 14,
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
            <BellRing size={16} />
            {pendingDraftsCount} Draft Bill{pendingDraftsCount === 1 ? '' : 's'} Pending Owner Approval
          </span>
          <button
            type="button"
            className="btn btn-primary btn-xs"
            onClick={() => onNavigate('drafts')}
          >
            Review Drafts
          </button>
        </div>
      )}

      {/* 4 Symmetrical Architectural KPI Cards */}
      <section className="home-kpi-grid" aria-label="Key showroom metrics">
        {/* KPI 1: Today's Sales & Profit */}
        <article className="home-kpi-card">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--ink-subtle)' }}>
              Today&apos;s Sales &amp; Profit
            </span>
            <span className="home-kpi-badge emerald">
              {report.today.trackedNetProfitPct !== null
                ? `${report.today.trackedNetProfitPct.toFixed(1)}% Net Margin`
                : 'Live Counter'}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
            <div className="home-kpi-hero">
              {report.today.revenue.lt(0) ? '−' : ''}
              {formatINRExactTwoDecimals(report.today.revenue.abs())}
            </div>
            {(report.today.profitTrackedBills > 0 || !report.today.trackedNetProfit.eq(0)) && (
              <span
                className="mono"
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: report.today.trackedNetProfit.gte(0) ? 'var(--emerald)' : 'var(--danger)',
                }}
              >
                {report.today.trackedNetProfit.gte(0) ? '+' : '−'}
                {formatINRExactTwoDecimals(report.today.trackedNetProfit.abs())}
              </span>
            )}
          </div>
          <div style={{ fontSize: '0.76rem', fontWeight: 500, color: 'var(--ink-subtle)' }}>
            {report.today.billCount} {report.today.billCount === 1 ? 'bill' : 'bills'} · {report.today.boxes} units closed
          </div>
        </article>

        {/* KPI 2: Cash vs UPI vs Credit Split */}
        <article className="home-kpi-card">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--ink-subtle)' }}>
              Cash vs. UPI vs. Credit
            </span>
            <span className="home-kpi-badge subtle">{todaySplit.instantPct}% Instant</span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="home-split-track">
              <div style={{ width: `${todaySplit.cashPct}%`, background: 'var(--emerald)' }} />
              <div style={{ width: `${todaySplit.upiPct}%`, background: 'var(--accent)' }} />
              <div style={{ width: `${todaySplit.creditPct}%`, background: 'var(--danger)' }} />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 6 }}>
              <span className="mono" style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--emerald)' }}>
                ₹{Math.round(todaySplit.cash).toLocaleString('en-IN')}
              </span>
              <span className="mono" style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--accent-hover)' }}>
                ₹{Math.round(todaySplit.upi).toLocaleString('en-IN')}
              </span>
              <span className="mono" style={{ fontSize: '0.74rem', fontWeight: 600, color: 'var(--danger)' }}>
                ₹{Math.round(todaySplit.credit).toLocaleString('en-IN')}
              </span>
            </div>
          </div>
          <div style={{ fontSize: '0.76rem', fontWeight: 500, color: 'var(--ink-subtle)' }}>
            Cash • UPI • Credit split today
          </div>
        </article>

        {/* KPI 3: Active Advances Held (Isolated in Warm Amber) */}
        <article
          className="home-kpi-card amber-isolated"
          style={{ cursor: 'pointer' }}
          onClick={() => onNavigate('advances')}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--amber-text)' }}>
              Active Advances Held
            </span>
            <BookmarkCheck size={17} color="var(--amber-text)" />
          </div>
          <div>
            <div className="home-kpi-hero">
              {formatINRExactTwoDecimals(report.activeAdvancesHeldTotal)}
            </div>
            <div className="mono" style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--amber-text)', marginTop: 4 }}>
              {activeLockedBoxes} Boxes Locked
            </div>
          </div>
          <div style={{ fontSize: '0.76rem', fontWeight: 500, color: 'var(--amber-text)' }}>
            {report.activeAdvancesCount} active holds
            {expiringSoonCount > 0 ? ` · ${expiringSoonCount} due/expired` : ''}
          </div>
        </article>

        {/* KPI 4: Low Stock & Approvals */}
        <article className="home-kpi-card">
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 }}>
            <span style={{ fontSize: '0.78rem', fontWeight: 500, color: 'var(--ink-subtle)' }}>
              Low Stock &amp; Approvals
            </span>
            <span className={`home-kpi-badge ${lowStockCount > 0 || pendingDraftsCount > 0 ? 'coral' : 'emerald'}`}>
              {lowStockCount > 0 || pendingDraftsCount > 0 ? 'Action Needed' : 'All Clear'}
            </span>
          </div>
          <div>
            <div
              className="home-kpi-hero"
              style={{ color: lowStockCount > 0 ? 'var(--danger)' : 'var(--ink)' }}
            >
              {lowStockCount} {lowStockCount === 1 ? 'Design' : 'Designs'} Low
            </div>
            <div className="mono" style={{ fontSize: '0.76rem', fontWeight: 600, color: 'var(--amber-text)', marginTop: 4 }}>
              {pendingDraftsCount} {pendingDraftsCount === 1 ? 'Draft' : 'Drafts'} Waiting
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('inventory')}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              textAlign: 'left',
              fontFamily: 'inherit',
              fontSize: '0.78rem',
              fontWeight: 600,
              color: 'var(--accent-hover)',
              cursor: 'pointer',
            }}
          >
            Review godown stock →
          </button>
        </article>
      </section>

      {/* Quick Action Launchers */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600, color: 'var(--ink)' }}>
          Quick Actions
        </h2>
        <div className="home-quick-grid">
          <button type="button" className="home-quick-card" onClick={() => onNavigate('billing')}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span className="home-quick-icon" style={{ background: 'var(--accent-soft)', color: 'var(--accent-hover)' }}>
                <Receipt size={21} />
              </span>
              <ArrowUpRight size={17} color="var(--ink-muted)" />
            </div>
            <div>
              <div style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--ink)' }}>
                New Counter Bill
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-subtle)', marginTop: 4 }}>
                Issue invoice with live godown lock.
              </div>
            </div>
          </button>

          <button type="button" className="home-quick-card" onClick={() => onNavigate('advances')}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span className="home-quick-icon" style={{ background: 'var(--amber-bg)', color: 'var(--amber-text)' }}>
                <BookmarkCheck size={21} />
              </span>
              <ArrowUpRight size={17} color="var(--ink-muted)" />
            </div>
            <div>
              <div style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--ink)' }}>
                Lock Advance Stock
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-subtle)', marginTop: 4 }}>
                Hold boxes &amp; track expiry timers.
              </div>
            </div>
          </button>

          <button type="button" className="home-quick-card" onClick={() => onNavigate('returns')}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span className="home-quick-icon" style={{ background: 'var(--emerald-soft)', color: 'var(--emerald)' }}>
                <RotateCcw size={21} />
              </span>
              <ArrowUpRight size={17} color="var(--ink-muted)" />
            </div>
            <div>
              <div style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--ink)' }}>
                Tile Exchange &amp; Returns
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-subtle)', marginTop: 4 }}>
                Swap boxes &amp; settle difference.
              </div>
            </div>
          </button>

          <button type="button" className="home-quick-card" onClick={() => onNavigate('rooms')}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
              <span className="home-quick-icon" style={{ background: 'var(--surface-muted)', color: 'var(--ink)' }}>
                <Calculator size={21} />
              </span>
              <ArrowUpRight size={17} color="var(--ink-muted)" />
            </div>
            <div>
              <div style={{ fontSize: '0.94rem', fontWeight: 600, color: 'var(--ink)' }}>
                Room Box Calculator
              </div>
              <div style={{ fontSize: '0.82rem', color: 'var(--ink-subtle)', marginTop: 4 }}>
                Convert sq. ft into exact boxes.
              </div>
            </div>
          </button>
        </div>
      </section>

      {/* Today's / Recent Counter Activity */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 600, color: 'var(--ink)' }}>
            Recent Counter Activity
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('summary')}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              fontFamily: 'inherit',
              fontSize: '0.82rem',
              fontWeight: 600,
              color: 'var(--accent-hover)',
              cursor: 'pointer',
            }}
          >
            View full ledger →
          </button>
        </div>

        <div className="home-table-card">
          {recentBills.length === 0 ? (
            <div style={{ padding: 28, textAlign: 'center', color: 'var(--ink-subtle)', fontSize: '0.88rem' }}>
              <Package size={24} style={{ opacity: 0.4, marginBottom: 6 }} />
              <div>No bills recorded yet. Issue your first counter bill to see live activity.</div>
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table className="home-table">
                <thead>
                  <tr>
                    <th>Bill Serial</th>
                    <th>Customer &amp; Village</th>
                    <th>Qty / Units</th>
                    <th>Settlement</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {recentBills.map((b) => {
                    const creditSt = getBillCreditStatus(b)
                    const isPending = creditSt.isCreditBill && !creditSt.isSettled
                    return (
                      <tr key={b.id}>
                        <td>
                          <span className="mono" style={{ fontWeight: 600, color: 'var(--ink)' }}>
                            {b.invoiceNumber || b.date}
                          </span>
                        </td>
                        <td>
                          <span style={{ fontWeight: 600, color: 'var(--ink)' }}>
                            {b.customerName}
                          </span>
                          {b.villageSite ? (
                            <span style={{ color: 'var(--ink-subtle)' }}> • {b.villageSite}</span>
                          ) : null}
                        </td>
                        <td>
                          <span className="mono" style={{ fontSize: '0.8rem', color: 'var(--ink-subtle)' }}>
                            {formatBillQuantitySummary(b, inventory)}
                          </span>
                        </td>
                        <td>
                          {isPending ? (
                            <span className="home-kpi-badge coral">
                              {formatINRExactTwoDecimals(creditSt.pending)} Credit
                            </span>
                          ) : (
                            <span className="home-kpi-badge emerald">
                              Paid (
                              {b.paymentMode === 'Credit / Balance'
                                ? 'Settled'
                                : b.paymentSplit
                                  ? [
                                      Number(b.paymentSplit.cashPaid || 0) > 0 ? 'Cash' : '',
                                      Number(b.paymentSplit.upiPaid || 0) > 0 ? 'UPI' : '',
                                    ]
                                      .filter(Boolean)
                                      .join(' + ') || b.paymentMode
                                  : b.paymentMode}
                              )
                            </span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <span className="mono" style={{ fontWeight: 600, color: 'var(--ink)' }}>
                            {formatINRExactTwoDecimals(
                              creditSt.grandTotal,
                            )}
                          </span>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
