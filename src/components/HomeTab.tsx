import { useMemo } from 'react'
import {
  BarChart3,
  BellRing,
  CheckCircle2,
  CreditCard,
  Package,
  Receipt,
  TrendingDown,
  TrendingUp,
  Trophy,
} from 'lucide-react'
import { computeBillAnalytics } from '../lib/billAnalytics'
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
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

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

  const totalBoxesInStock = useMemo(
    () => inventory.reduce((s, i) => s + i.boxes, 0),
    [inventory],
  )
  const outOfStockCount = useMemo(
    () => inventory.filter((i) => i.boxes === 0).length,
    [inventory],
  )
  const lowStockItems = useMemo(
    () =>
      [...inventory]
        .filter((i) => i.boxes < 20)
        .sort((a, b) => a.boxes - b.boxes)
        .slice(0, 4),
    [inventory],
  )
  const lowOnlyCount = useMemo(
    () => inventory.filter((i) => i.boxes > 0 && i.boxes < 20).length,
    [inventory],
  )
  const recentBills = useMemo(() => bills.slice(0, 5), [bills])

  return (
    <div className="home-wrap no-print">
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
            marginBottom: 14,
            background: '#fffbeb',
            borderColor: '#fde68a',
            color: '#92400e',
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

      {/* Owner Pulse KPIs */}
      <section className="sum-kpi-grid" aria-label="Owner daily pulse">
        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Today ({report.referenceDate})</span>
            <TrendingUp size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {report.today.revenue.lt(0) ? '−' : ''}
            {formatINRExactTwoDecimals(report.today.revenue.abs())}
          </div>
          <div className="sum-kpi-sub mono">
            {report.today.billCount}{' '}
            {report.today.billCount === 1 ? 'bill' : 'bills'} ·{' '}
            {report.today.boxes} boxes
            {(report.today.profitTrackedBills > 0 ||
              !report.today.trackedNetProfit.eq(0)) && (
              <>
                {' · '}
                <strong
                  style={{
                    color: report.today.trackedNetProfit.gte(0)
                      ? 'var(--emerald)'
                      : 'var(--danger)',
                  }}
                >
                  Net {report.today.trackedNetProfit.lt(0) ? '−' : ''}
                  {formatINRExactTwoDecimals(
                    report.today.trackedNetProfit.abs(),
                  )}
                  {report.today.trackedNetProfitPct !== null
                    ? ` (${report.today.trackedNetProfitPct.toFixed(1)}%)`
                    : ''}
                </strong>
              </>
            )}
            {(!report.today.collectedAmount.eq(report.today.revenue) ||
              report.today.returnsRefunded.gt(0)) && (
              <div>
                Cash/UPI:{' '}
                <strong>
                  {report.today.collectedAmount.lt(0) ? '−' : ''}
                  {formatINRExactTwoDecimals(
                    report.today.collectedAmount.abs(),
                  )}
                </strong>
                {report.today.returnsRefunded.gt(0) && (
                  <>
                    {' · '}
                    Ret −
                    {formatINRExactTwoDecimals(report.today.returnsRefunded)}
                  </>
                )}
                {report.today.pendingCreditProfit.gt(0) && (
                  <>
                    {' · '}
                    Credit Net +{formatINRExactTwoDecimals(report.today.pendingCreditProfit)}
                  </>
                )}
              </div>
            )}
            {report.today.collectedAmount.eq(report.today.revenue) &&
              report.today.returnsRefunded.eq(0) &&
              report.today.pendingCreditProfit.gt(0) && (
                <div>
                  Earned: {formatINRExactTwoDecimals(report.today.earnedNetProfit)} · +
                  {formatINRExactTwoDecimals(report.today.pendingCreditProfit)} on credit
                </div>
              )}
          </div>
          <div className="sum-kpi-compare">
            <span>
              Yesterday:{' '}
              <strong className="mono">
                {formatINRExactTwoDecimals(report.yesterday.revenue)}
              </strong>
            </span>
            {report.revenuePctVsYesterday !== null && (
              <span
                className={`sum-delta ${
                  report.revenueDeltaVsYesterday.gte(0) ? 'up' : 'down'
                }`}
              >
                {report.revenueDeltaVsYesterday.gte(0) ? (
                  <TrendingUp size={12} />
                ) : (
                  <TrendingDown size={12} />
                )}
                {report.revenueDeltaVsYesterday.gte(0) ? '+' : ''}
                {report.revenuePctVsYesterday.toFixed(1)}%
              </span>
            )}
          </div>
        </div>

        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">{report.currentMonth.label}</span>
            <BarChart3 size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {report.currentMonth.revenue.lt(0) ? '−' : ''}
            {formatINRExactTwoDecimals(report.currentMonth.revenue.abs())}
          </div>
          <div className="sum-kpi-sub mono">
            {report.currentMonth.billCount}{' '}
            {report.currentMonth.billCount === 1 ? 'bill' : 'bills'} ·{' '}
            {report.currentMonth.boxes} boxes
            {(report.currentMonth.profitTrackedBills > 0 ||
              !report.currentMonth.trackedNetProfit.eq(0)) && (
              <>
                {' · '}
                <strong
                  style={{
                    color: report.currentMonth.trackedNetProfit.gte(0)
                      ? 'var(--emerald)'
                      : 'var(--danger)',
                  }}
                >
                  Net {report.currentMonth.trackedNetProfit.lt(0) ? '−' : ''}
                  {formatINRExactTwoDecimals(
                    report.currentMonth.trackedNetProfit.abs(),
                  )}
                  {report.currentMonth.trackedNetProfitPct !== null
                    ? ` (${report.currentMonth.trackedNetProfitPct.toFixed(1)}%)`
                    : ''}
                </strong>
              </>
            )}
            {(!report.currentMonth.collectedAmount.eq(
              report.currentMonth.revenue,
            ) ||
              report.currentMonth.returnsRefunded.gt(0)) && (
              <div>
                Cash/UPI:{' '}
                <strong>
                  {formatINRExactTwoDecimals(
                    report.currentMonth.collectedAmount,
                  )}
                </strong>
                {report.currentMonth.returnsRefunded.gt(0) && (
                  <>
                    {' · '}
                    Ret −
                    {formatINRExactTwoDecimals(
                      report.currentMonth.returnsRefunded,
                    )}
                  </>
                )}
                {report.currentMonth.pendingCreditProfit.gt(0) && (
                  <>
                    {' · '}
                    Credit Net +{formatINRExactTwoDecimals(report.currentMonth.pendingCreditProfit)}
                  </>
                )}
              </div>
            )}
          </div>
          <div className="sum-kpi-compare">
            {report.monthOperations.totalOverhead.gt(0) ? (
              <>
                <span>
                  In Hand:{' '}
                  <strong
                    className="mono"
                    style={{
                      color: report.monthPureNetInHand.gte(0)
                        ? 'var(--emerald)'
                        : 'var(--danger)',
                    }}
                  >
                    {report.monthPureNetInHand.lt(0) ? '−' : ''}
                    {formatINRExactTwoDecimals(report.monthPureNetInHand.abs())}
                  </strong>
                </span>
                <span className="mono">
                  −{formatINRExactTwoDecimals(report.monthOperations.totalOverhead)} exp
                </span>
              </>
            ) : (
              <>
                <span>
                  Avg bill:{' '}
                  <strong className="mono">
                    {formatINRExactTwoDecimals(report.currentMonth.avgBillValue)}
                  </strong>
                </span>
                {report.highestInvoiceInMonth && (
                  <span className="mono">
                    Top:{' '}
                    {formatINRExactTwoDecimals(
                      parseNonNegativeDecimal(report.highestInvoiceInMonth.grandTotal),
                    )}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          className="sum-kpi-card home-kpi clickable"
          onClick={() => onNavigate('summary')}
        >
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Credits Pending</span>
            <CreditCard size={16} color="var(--accent)" />
          </div>
          <div
            className="sum-kpi-val mono"
            style={{
              color: report.totalCreditAmount.gt(0)
                ? 'var(--danger)'
                : 'var(--emerald)',
            }}
          >
            {formatINRExactTwoDecimals(report.totalCreditAmount)}
          </div>
          <div className="sum-kpi-sub mono">
            Given {formatINRExactTwoDecimals(report.totalCreditsGiven)} ·
            Recovered{' '}
            <strong style={{ color: 'var(--emerald)' }}>
              {formatINRExactTwoDecimals(report.totalCreditRecovered)}
            </strong>
          </div>
          <div className="sum-kpi-compare">
            <span>
              {report.pendingCreditBills.length} open{' '}
              {report.pendingCreditBills.length === 1 ? 'bill' : 'bills'}
            </span>
            {report.creditRemindersDue.length > 0 ? (
              <span className="stock-badge out">
                {report.creditRemindersDue.length} 7d due
              </span>
            ) : (
              <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                Open Ledger →
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          className="sum-kpi-card home-kpi clickable"
          onClick={() => onNavigate('inventory')}
        >
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Godown Stock Value</span>
            <Package size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {formatINRExactTwoDecimals(report.totalGodownValue)}
          </div>
          <div className="sum-kpi-sub mono">
            {totalBoxesInStock} boxes across {inventory.length} designs
          </div>
          <div className="sum-kpi-compare">
            <span>
              {outOfStockCount} out · {lowOnlyCount} low (&lt;20)
            </span>
            {report.deadStockItems.length > 0 && (
              <span className="stock-badge warn">
                {report.deadStockItems.length} idle &gt;30d
              </span>
            )}
          </div>
        </button>

        <button
          type="button"
          className="sum-kpi-card home-kpi clickable"
          onClick={() => onNavigate('advances')}
        >
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Active Advances Held</span>
            <Receipt size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {formatINRExactTwoDecimals(report.activeAdvancesHeldTotal)}
          </div>
          <div className="sum-kpi-sub mono">
            {report.activeAdvancesCount} active stock{' '}
            {report.activeAdvancesCount === 1 ? 'hold' : 'holds'}
          </div>
          <div className="sum-kpi-compare">
            <span>Held liability · Isolated from Gross Sales</span>
          </div>
        </button>
      </section>

      {/* Owner Focus: Priority Actions & Cash/Bills Flow */}
      <div className="sum-two-col">
        {/* Left: Shop Priorities (Top Seller, 7d Reminders, Reorders) */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <BellRing size={17} color="var(--accent)" />
              Shop Priorities &amp; Reorders
            </h2>
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={() => onNavigate('inventory')}
            >
              Manage Stock →
            </button>
          </div>
          <div className="card-body">
            {report.bestSellingDesign && (
              <div className="home-spotlight-strip">
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Trophy size={18} color="var(--accent)" />
                  <div>
                    <strong>
                      Top Seller: {report.bestSellingDesign.name}
                    </strong>
                    <span className="mono">
                      {report.bestSellingDesign.size} ·{' '}
                      {report.bestSellingDesign.boxesSold} boxes sold ·{' '}
                      {formatINRExactTwoDecimals(
                        report.bestSellingDesign.revenue,
                      )}
                    </span>
                  </div>
                </div>
                {report.bestSellingDesign.currentStock !== null && (
                  <span
                    className={`stock-badge ${
                      report.bestSellingDesign.currentStock === 0
                        ? 'out'
                        : report.bestSellingDesign.currentStock < 20
                          ? 'warn'
                          : 'ok'
                    }`}
                  >
                    {report.bestSellingDesign.currentStock} left
                  </span>
                )}
              </div>
            )}

            {report.creditRemindersDue.length === 0 &&
            lowStockItems.length === 0 ? (
              <div className="home-clear-state">
                <CheckCircle2 size={18} color="var(--emerald)" />
                <span>
                  All clear — no 7-day credit reminders or urgent stockouts.
                </span>
              </div>
            ) : (
              <>
                {report.creditRemindersDue.length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    <div className="home-section-label">
                      7-Day Credit Collection Due
                    </div>
                    <div className="credit-list">
                      {report.creditRemindersDue.slice(0, 3).map((c) => (
                        <div key={c.personKey} className="credit-row">
                          <div>
                            <strong>{c.customerName}</strong>
                            <span className="mono">
                              {' '}
                              · {c.daysSincePendingAnchor}d due
                            </span>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <strong
                              className="mono"
                              style={{ color: 'var(--danger)' }}
                            >
                              {formatINRExactTwoDecimals(c.totalPending)}
                            </strong>
                            <button
                              type="button"
                              className="btn btn-primary btn-xs"
                              onClick={() => onNavigate('summary')}
                            >
                              Ledger
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {lowStockItems.length > 0 && (
                  <div>
                    <div className="home-section-label">
                      Stock to Reorder (Out / Low &lt; 20)
                    </div>
                    <div className="credit-list">
                      {lowStockItems.map((item) => (
                        <div key={item.id} className="credit-row">
                          <div>
                            <strong>{item.name}</strong>
                            <span className="mono"> · {item.size}</span>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <span
                              className={`stock-badge ${
                                item.boxes === 0 ? 'out' : 'warn'
                              }`}
                            >
                              {item.boxes === 0
                                ? 'Out of Stock'
                                : `${item.boxes} left`}
                            </span>
                            <button
                              type="button"
                              className="btn btn-light btn-xs"
                              onClick={() => onNavigate('inventory')}
                            >
                              Restock
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {/* Right: Cash/UPI/Credit Split + Recent Bills */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Receipt size={17} color="var(--accent)" />
              Collections &amp; Recent Bills ({bills.length})
            </h2>
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={() => onNavigate('billing')}
            >
              Open Billing →
            </button>
          </div>
          <div className="card-body">
            <div className="home-section-label">Payment Mode Split</div>
            {report.paymentBreakdown.map((pm) => (
              <div key={pm.mode} className="mix-row">
                <div className="mix-top">
                  <strong>
                    {pm.mode} ({pm.billCount})
                  </strong>
                  <span className="mono">
                    {formatINRExactTwoDecimals(pm.revenue)} (
                    {pm.sharePct.toFixed(0)}%)
                  </span>
                </div>
                <div className="mix-bar">
                  <div
                    className={`mix-fill ${
                      pm.mode === 'Credit / Balance' ? 'credit' : ''
                    }`}
                    style={{ width: `${Math.min(100, pm.sharePct)}%` }}
                  />
                </div>
              </div>
            ))}

            <hr className="home-divider" />

            <div className="home-section-label">Latest 5 Bills</div>
            {recentBills.length === 0 ? (
              <div className="empty-state" style={{ padding: '14px 0' }}>
                No bills confirmed yet.
              </div>
            ) : (
              <div className="rooms-table-wrap">
                <table className="sum-mini-table">
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Date</th>
                      <th>Status</th>
                      <th className="num">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {recentBills.map((b) => {
                      const creditSt = getBillCreditStatus(b)
                      return (
                        <tr key={b.id}>
                          <td style={{ fontWeight: 600 }}>{b.customerName}</td>
                          <td className="mono">{b.date}</td>
                          <td>
                            <span className="cat-pill">{b.paymentMode}</span>
                            {creditSt.isCreditBill && (
                              <span
                                className="mono"
                                style={{
                                  fontSize: '0.72rem',
                                  color: creditSt.isSettled
                                    ? 'var(--emerald)'
                                    : 'var(--danger)',
                                  marginLeft: 6,
                                  fontWeight: 700,
                                }}
                              >
                                {creditSt.isSettled
                                  ? 'Settled ✓'
                                  : `Due ${formatINRExactTwoDecimals(creditSt.pending)}`}
                              </span>
                            )}
                          </td>
                          <td className="num mono" style={{ fontWeight: 700 }}>
                            {formatINRExactTwoDecimals(
                              parseNonNegativeDecimal(b.grandTotal),
                            )}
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
    </div>
  )
}
