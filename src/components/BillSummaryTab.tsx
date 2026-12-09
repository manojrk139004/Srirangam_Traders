import { useMemo, useState } from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Award,
  BarChart3,
  Calendar,
  CreditCard,
  Eye,
  Flame,
  MapPin,
  PackageX,
  TrendingDown,
  TrendingUp,
  Trophy,
  Wallet,
  X,
} from 'lucide-react'
import {
  computeBillAnalytics,
  formatBillQuantitySummary,
  formatMonthLabel,
} from '../lib/billAnalytics'
import {
  type AdvanceBooking,
  type EmployeeProfile,
  type ExpenseEntry,
  getBillCreditStatus,
  type InventoryItem,
  normalizeCreditPersonKey,
  type SavedBill,
  type StockAdjustment,
  type TileReturnRecord,
} from '../lib/inventoryStore'
import CreditLedgerSection from './CreditLedgerSection'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

interface BillSummaryTabProps {
  bills: SavedBill[]
  inventory: InventoryItem[]
  employees?: EmployeeProfile[]
  expenses?: ExpenseEntry[]
  tileReturns?: TileReturnRecord[]
  advanceBookings?: AdvanceBooking[]
  stockAdjustments?: StockAdjustment[]
  todayDate: string
  onRecordCreditPayment: (
    personKey: string,
    amount: string,
    date: string,
    mode: 'Cash' | 'UPI',
    note?: string,
  ) => void
  onMarkCreditReminded: (personKey: string, reminderDate: string) => void
}

export default function BillSummaryTab({
  bills,
  inventory,
  employees = [],
  expenses = [],
  tileReturns = [],
  advanceBookings = [],
  stockAdjustments = [],
  todayDate,
  onRecordCreditPayment,
  onMarkCreditReminded,
}: BillSummaryTabProps) {
  const [selectedMonth, setSelectedMonth] = useState(() =>
    todayDate.slice(0, 7),
  )
  const [selectedYear, setSelectedYear] = useState(() => todayDate.slice(0, 4))
  const [deadStockDays, setDeadStockDays] = useState<number>(30)
  const [inspectBill, setInspectBill] = useState<SavedBill | null>(null)
  const [ledgerPersonToOpen, setLedgerPersonToOpen] = useState<string | null>(
    null,
  )

  const report = useMemo(
    () =>
      computeBillAnalytics(bills, inventory, {
        referenceDate: todayDate,
        selectedMonth,
        selectedYear,
        deadStockDays,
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
      selectedMonth,
      selectedYear,
      deadStockDays,
      employees,
      expenses,
      tileReturns,
      advanceBookings,
      stockAdjustments,
    ],
  )

  const maxDailyRev = useMemo(() => {
    let m = 0
    for (const d of report.dailyTrendInMonth) {
      const v = d.revenue.toNumber()
      if (v > m) m = v
    }
    return m
  }, [report.dailyTrendInMonth])

  const maxMonthlyRev = useMemo(() => {
    let m = 0
    for (const pt of report.monthlyTrendInYear) {
      const v = pt.revenue.toNumber()
      if (v > m) m = v
    }
    return m
  }, [report.monthlyTrendInYear])

  return (
    <div className="no-print">
      {/* Controls & Period Header */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <BarChart3 size={18} color="var(--accent)" />
              Shop Summary
            </h2>
          </div>

          <div className="sum-controls">
            <div>
              <label className="field-label" htmlFor="sum-month">
                Month
              </label>
              <select
                id="sum-month"
                value={selectedMonth}
                onChange={(e) => {
                  const val = e.target.value
                  setSelectedMonth(val)
                  setSelectedYear(val.slice(0, 4))
                }}
              >
                {report.availableMonths.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLabel(m)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="sum-year">
                Year
              </label>
              <select
                id="sum-year"
                value={selectedYear}
                onChange={(e) => {
                  const newYear = e.target.value
                  setSelectedYear(newYear)
                  if (!selectedMonth.startsWith(`${newYear}-`)) {
                    const currentMM = selectedMonth.slice(5, 7) || '01'
                    const candidate = `${newYear}-${currentMM}`
                    const matchingInYear = report.availableMonths.filter((m) =>
                      m.startsWith(`${newYear}-`),
                    )
                    if (report.availableMonths.includes(candidate)) {
                      setSelectedMonth(candidate)
                    } else if (matchingInYear.length > 0) {
                      setSelectedMonth(matchingInYear[0])
                    } else {
                      setSelectedMonth(candidate)
                    }
                  }
                }}
              >
                {report.availableYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="sum-dead-days">
                Dead &amp; Slow Window
              </label>
              <select
                id="sum-dead-days"
                value={deadStockDays}
                onChange={(e) => setDeadStockDays(Number(e.target.value))}
              >
                <option value={30}>Above 30 Days (Medium + Serious)</option>
                <option value={60}>Above 60 Days (Serious Only)</option>
                <option value={90}>Above 90 Days (Critical 90d+)</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      <CreditLedgerSection
        bills={bills}
        referenceDate={todayDate}
        onRecordPayment={onRecordCreditPayment}
        onMarkReminded={onMarkCreditReminded}
        displayPart="reminders-only"
        onQuickOpenPerson={(pk) => setLedgerPersonToOpen(pk)}
      />

      {/* Primary KPI Pulse Grid */}
      <div className="sum-kpi-grid">
        {/* Today vs Yesterday */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Today ({report.referenceDate})</span>
            <Calendar size={16} color="var(--accent)" />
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
                Collected:{' '}
                <strong>
                  {report.today.collectedAmount.lt(0) ? '−' : ''}
                  {formatINRExactTwoDecimals(
                    report.today.collectedAmount.abs(),
                  )}
                </strong>
                {report.today.returnsRefunded.gt(0) &&
                  ` · Returns −${formatINRExactTwoDecimals(report.today.returnsRefunded)}`}
                {report.today.pendingCreditProfit.gt(0) &&
                  ` · Earned ${formatINRExactTwoDecimals(report.today.earnedNetProfit)} (+${formatINRExactTwoDecimals(report.today.pendingCreditProfit)} in credit)`}
              </div>
            )}
          </div>
          <div className="sum-kpi-compare">
            <span>
              Yesterday ({report.yesterdayDate}):{' '}
              <strong className="mono">
                {formatINRExactTwoDecimals(report.yesterday.revenue)}
              </strong>{' '}
              ({report.yesterday.boxes} boxes)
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

        {/* Selected Month vs Previous Month */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">
              Month ({report.currentMonth.label})
            </span>
            <TrendingUp size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {report.currentMonth.revenue.lt(0) ? '−' : ''}
            {formatINRExactTwoDecimals(report.currentMonth.revenue.abs())}
          </div>
          <div className="sum-kpi-sub mono">
            {report.currentMonth.billCount}{' '}
            {report.currentMonth.billCount === 1 ? 'bill' : 'bills'} ·{' '}
            {report.currentMonth.boxes} boxes · Avg{' '}
            {formatINRExactTwoDecimals(report.currentMonth.avgBillValue)}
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
                Collected:{' '}
                <strong>
                  {formatINRExactTwoDecimals(
                    report.currentMonth.collectedAmount,
                  )}
                </strong>
                {report.currentMonth.returnsRefunded.gt(0) &&
                  ` · Returns −${formatINRExactTwoDecimals(report.currentMonth.returnsRefunded)}`}
                {report.currentMonth.pendingCreditProfit.gt(0) &&
                  ` · Earned ${formatINRExactTwoDecimals(report.currentMonth.earnedNetProfit)} (+${formatINRExactTwoDecimals(report.currentMonth.pendingCreditProfit)} in credit)`}
              </div>
            )}
          </div>
          <div className="sum-kpi-compare">
            <span>
              Prev ({report.previousMonthMetrics.label}):{' '}
              <strong className="mono">
                {formatINRExactTwoDecimals(report.previousMonthMetrics.revenue)}
              </strong>
            </span>
            {report.revenuePctVsPrevMonth !== null && (
              <span
                className={`sum-delta ${
                  report.revenueDeltaVsPrevMonth.gte(0) ? 'up' : 'down'
                }`}
              >
                {report.revenueDeltaVsPrevMonth.gte(0) ? '+' : ''}
                {report.revenuePctVsPrevMonth.toFixed(1)}%
              </span>
            )}
          </div>
        </div>

        {/* Whole Year */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">
              Whole Year ({report.selectedYear})
            </span>
            <BarChart3 size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {formatINRExactTwoDecimals(report.yearTotalRevenue)}
          </div>
          <div className="sum-kpi-sub mono">
            {report.yearTotalBills}{' '}
            {report.yearTotalBills === 1 ? 'bill' : 'bills'} ·{' '}
            {report.yearTotalBoxes} boxes
            {report.yearProfitTrackedBills > 0 &&
              report.yearTrackedNetProfitPct !== null && (
                <>
                  {' · '}
                  <strong
                    style={{
                      color: report.yearTrackedNetProfit.gte(0)
                        ? 'var(--emerald)'
                        : 'var(--danger)',
                    }}
                  >
                    Net {formatINRExactTwoDecimals(report.yearTrackedNetProfit)}{' '}
                    ({report.yearTrackedNetProfitPct.toFixed(1)}%)
                  </strong>
                </>
              )}
          </div>
          <div className="sum-kpi-compare">
            <span>
              All-time total:{' '}
              <strong className="mono">
                {formatINRExactTwoDecimals(report.allTimeRevenue)}
              </strong>{' '}
              ({report.allTimeBills} bills)
            </span>
          </div>
        </div>

        {/* Godown Stock Value & Pending Credit */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Godown Value &amp; Credit</span>
            <Wallet size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {formatINRExactTwoDecimals(report.totalGodownValue)}
          </div>
          <div className="sum-kpi-sub">
            Total value of unsold tiles in stock
          </div>
          <div className="sum-kpi-compare">
            <span>
              Pending credit balance:{' '}
              <strong
                className="mono"
                style={{
                  color: report.totalCreditAmount.gt(0)
                    ? 'var(--danger)'
                    : 'var(--emerald)',
                }}
              >
                {formatINRExactTwoDecimals(report.totalCreditAmount)}
              </strong>{' '}
              ({report.pendingCreditBills.length})
            </span>
          </div>
        </div>

        {/* Credits Given KPI */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Credits Given</span>
            <CreditCard size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {formatINRExactTwoDecimals(report.totalCreditsGiven)}
          </div>
          <div className="sum-kpi-sub mono">
            {report.creditBillCount}{' '}
            {report.creditBillCount === 1 ? 'credit bill' : 'credit bills'} ·
            Recovered{' '}
            <strong style={{ color: 'var(--emerald)' }}>
              {formatINRExactTwoDecimals(report.totalCreditRecovered)}
            </strong>
          </div>
          <div className="sum-kpi-compare">
            <span>
              Still pending:{' '}
              <strong
                className="mono"
                style={{
                  color: report.totalCreditAmount.gt(0)
                    ? 'var(--danger)'
                    : 'var(--emerald)',
                }}
              >
                {formatINRExactTwoDecimals(report.totalCreditAmount)}
              </strong>
            </span>
            {report.creditRemindersDue.length > 0 && (
              <span className="stock-badge out">
                {report.creditRemindersDue.length} 7d due
              </span>
            )}
          </div>
        </div>

        {/* Total Outstanding Locked Margin (All-Time) */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">
              Total Outstanding Locked Margin
            </span>
            <CreditCard size={16} color="var(--accent)" />
          </div>
          <div
            className="sum-kpi-val mono"
            style={{
              color: report.totalOutstandingLockedMargin.gt(0)
                ? 'var(--accent)'
                : 'var(--emerald)',
            }}
          >
            {formatINRExactTwoDecimals(report.totalOutstandingLockedMargin)}
          </div>
          <div className="sum-kpi-sub mono">
            {report.outstandingLockedMarginBillCount}{' '}
            {report.outstandingLockedMarginBillCount === 1 ? 'bill' : 'bills'}{' '}
            with locked profit (all months)
          </div>
          <div className="sum-kpi-compare">
            <span>Unlocks automatically as credit payments are collected</span>
          </div>
        </div>

        {/* Pure Net Profit In Hand KPI */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">
              Pure Net In Hand ({report.currentMonth.label})
            </span>
            <Wallet size={16} color="var(--emerald)" />
          </div>
          <div
            className="sum-kpi-val mono"
            style={{
              color: report.monthPureNetInHand.gte(0)
                ? 'var(--emerald)'
                : 'var(--danger)',
            }}
          >
            {report.monthPureNetInHand.lt(0) ? '−' : ''}
            {formatINRExactTwoDecimals(report.monthPureNetInHand.abs())}
          </div>
          <div className="sum-kpi-sub mono">
            Realized Tile Net{' '}
            {formatINRExactTwoDecimals(report.currentMonth.trackedNetProfit)} −
            Staff{' '}
            {formatINRExactTwoDecimals(report.monthOperations.staffPayroll)} −
            Exp{' '}
            {formatINRExactTwoDecimals(
              report.monthOperations.operatingExpenses,
            )}
            {report.monthDamagedCostLoss.gt(0) &&
              ` − Damaged ${formatINRExactTwoDecimals(report.monthDamagedCostLoss)}`}
            {report.currentMonth.pendingCreditProfit.gt(0) &&
              ` · +${formatINRExactTwoDecimals(report.currentMonth.pendingCreditProfit)} unlocks on credit recovery`}
          </div>
          <div className="sum-kpi-compare">
            <span>
              Year In Hand ({report.selectedYear}):{' '}
              <strong
                className="mono"
                style={{
                  whiteSpace: 'nowrap',
                  color: report.yearPureNetInHand.gte(0)
                    ? 'var(--emerald)'
                    : 'var(--danger)',
                }}
              >
                {report.yearPureNetInHand.lt(0) ? '−' : ''}
                {formatINRExactTwoDecimals(report.yearPureNetInHand.abs())}
              </strong>
            </span>
          </div>
        </div>

        {/* Active Advances Held (Standalone Held Liability KPI) */}
        <div className="sum-kpi-card">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Active Advances Held</span>
            <Wallet size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">
            {formatINRExactTwoDecimals(report.activeAdvancesHeldTotal)}
          </div>
          <div className="sum-kpi-sub mono">
            {report.activeAdvancesCount}{' '}
            {report.activeAdvancesCount === 1
              ? 'active booking'
              : 'active bookings'}
          </div>
          <div className="sum-kpi-compare">
            <span>Held liability · Not counted in Gross Sales or Profit</span>
          </div>
        </div>
      </div>

      {/* Spotlight Row: Best-Selling Tile & Highest Invoice Sale */}
      <div className="sum-two-col">
        <section className="card sum-spotlight-card">
          <div className="card-header">
            <h3 className="card-title">
              <Trophy size={18} color="var(--accent)" />
              Best-Selling Tile Design
            </h3>
          </div>
          <div className="card-body">
            {!report.bestSellingDesign ? (
              <div className="empty-state" style={{ padding: '16px 0' }}>
                Confirm at least one bill in Billing to track your best-selling
                tile design.
              </div>
            ) : (
              <div>
                <div className="spotlight-hero">
                  <div>
                    <div className="spotlight-name">
                      {report.bestSellingDesign.name}
                    </div>
                    <div className="spotlight-meta">
                      Size: <strong className="mono">{report.bestSellingDesign.size}</strong>{' '}
                      · Sold in{' '}
                      <strong className="mono">
                        {report.bestSellingDesign.billCount}
                      </strong>{' '}
                      {report.bestSellingDesign.billCount === 1 ? 'bill' : 'bills'}
                      {report.bestSellingDesign.currentStock !== null && (
                        <>
                          {' '}
                          · Left in stock:{' '}
                          <strong className="mono">
                            {report.bestSellingDesign.currentStock} boxes
                          </strong>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="spotlight-stat">
                    <strong className="mono">
                      {report.bestSellingDesign.boxesSold} Boxes
                    </strong>
                    <span className="mono">
                      {formatINRExactTwoDecimals(
                        report.bestSellingDesign.revenue,
                      )}
                    </span>
                  </div>
                </div>

                {report.topRevenueDesign &&
                  report.topRevenueDesign.key !==
                    report.bestSellingDesign.key && (
                    <div className="spotlight-secondary">
                      Highest revenue tile:{' '}
                      <strong>{report.topRevenueDesign.name}</strong> (
                      <span className="mono">
                        {formatINRExactTwoDecimals(
                          report.topRevenueDesign.revenue,
                        )}
                      </span>{' '}
                      across{' '}
                      <span className="mono">
                        {report.topRevenueDesign.boxesSold}
                      </span>{' '}
                      boxes)
                    </div>
                  )}
                {report.bestSellingGeneralItem && (
                  <div className="spotlight-secondary">
                    Top Hardware / General:{' '}
                    <strong>{report.bestSellingGeneralItem.name}</strong> (
                    <span className="mono">
                      {report.bestSellingGeneralItem.boxesSold}{' '}
                      {report.bestSellingGeneralItem.unitLabel || 'Qty'}
                    </span>{' '}
                    ·{' '}
                    <span className="mono">
                      {formatINRExactTwoDecimals(
                        report.bestSellingGeneralItem.revenue,
                      )}
                    </span>
                    )
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        <section className="card sum-spotlight-card">
          <div className="card-header">
            <h3 className="card-title">
              <Award size={18} color="var(--accent)" />
              Highest Invoice Sale ({report.currentMonth.label})
            </h3>
          </div>
          <div className="card-body">
            {!report.highestInvoiceInMonth ? (
              <div className="empty-state" style={{ padding: '16px 0' }}>
                No invoices recorded in {report.currentMonth.label} yet.
              </div>
            ) : (
              <div className="spotlight-hero">
                <div>
                  <div className="spotlight-name">
                    {report.highestInvoiceInMonth.customerName}
                  </div>
                  <div className="spotlight-meta">
                    Invoice{' '}
                    <strong className="mono">
                      {report.highestInvoiceInMonth.invoiceNumber}
                    </strong>{' '}
                    · {report.highestInvoiceInMonth.date} ·{' '}
                    {report.highestInvoiceInMonth.paymentMode}
                    {report.highestInvoiceInMonth.villageSite && (
                      <> · {report.highestInvoiceInMonth.villageSite}</>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    style={{ marginTop: 8 }}
                    onClick={() => setInspectBill(report.highestInvoiceInMonth)}
                  >
                    <Eye size={13} />
                    View Invoice Details
                  </button>
                </div>
                <div className="spotlight-stat">
                  <strong className="mono">
                    {formatINRExactTwoDecimals(
                      parseNonNegativeDecimal(
                        report.highestInvoiceInMonth.grandTotal,
                      ),
                    )}
                  </strong>
                  <span className="mono">
                    {formatBillQuantitySummary(
                      report.highestInvoiceInMonth,
                      inventory,
                    )}
                  </span>
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Trends: Daily in Selected Month & Monthly in Selected Year */}
      <div className="sum-two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                Daily Sales Trend — {report.currentMonth.label}
              </h3>
              <p className="card-subtitle">
                Day-by-day revenue across {report.currentMonth.label}
              </p>
            </div>
          </div>
          <div className="card-body">
            <div className="bar-chart daily">
              {report.dailyTrendInMonth.map((pt) => {
                const val = pt.revenue.toNumber()
                const heightPct =
                  maxDailyRev > 0 ? Math.max(val > 0 ? 8 : 0, (val / maxDailyRev) * 100) : 0
                return (
                  <div
                    key={pt.date}
                    className="bar-col"
                    title={`${pt.date}: ${formatINRExactTwoDecimals(pt.revenue)} (${pt.boxes} boxes, ${pt.billCount} bills)`}
                  >
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${
                          pt.date === report.referenceDate ? 'today' : ''
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="bar-lbl mono">
                      {pt.day === 1 || pt.day % 5 === 0 ? pt.day : ''}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                Whole Year Trend — {report.selectedYear}
              </h3>
              <p className="card-subtitle">
                Click any month bar to inspect that month
              </p>
            </div>
          </div>
          <div className="card-body">
            <div className="bar-chart yearly">
              {report.monthlyTrendInYear.map((pt) => {
                const val = pt.revenue.toNumber()
                const heightPct =
                  maxMonthlyRev > 0
                    ? Math.max(val > 0 ? 8 : 0, (val / maxMonthlyRev) * 100)
                    : 0
                const isSelected = pt.monthKey === selectedMonth
                return (
                  <button
                    key={pt.monthKey}
                    type="button"
                    className={`bar-col clickable ${isSelected ? 'selected' : ''}`}
                    title={`${formatMonthLabel(pt.monthKey)}: ${formatINRExactTwoDecimals(pt.revenue)} (${pt.boxes} boxes, ${pt.billCount} bills)`}
                    onClick={() => {
                      setSelectedMonth(pt.monthKey)
                      setSelectedYear(pt.monthKey.slice(0, 4))
                    }}
                  >
                    <div className="bar-track">
                      <div
                        className={`bar-fill ${isSelected ? 'active' : ''}`}
                        style={{ height: `${heightPct}%` }}
                      />
                    </div>
                    <span className="bar-lbl">{pt.shortLabel}</span>
                  </button>
                )
              })}
            </div>
          </div>
        </section>
      </div>

      {/* Top Selling Leaderboard + Size Mix & Payment/Credit/Villages */}
      <div className="sum-two-col">
        <section className="card">
          <div className="card-header">
            <h3 className="card-title">
              <Flame size={18} color="var(--accent)" />
              Top Selling Designs &amp; Size Mix
            </h3>
          </div>
          <div className="card-body">
            {report.topSellingTiles.length === 0 ? (
              <div className="empty-state">No sales data yet.</div>
            ) : (
              <>
                <div className="rooms-table-wrap">
                  <table className="sum-mini-table">
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Tile Design</th>
                        <th>Size</th>
                        <th className="num">Sold</th>
                        <th className="num">Revenue</th>
                        <th className="num">Stock Left</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.topSellingTiles.map((t, idx) => (
                        <tr key={t.key}>
                          <td className="mono" data-label="#">{idx + 1}</td>
                          <td data-label="Tile Design" style={{ fontWeight: 700 }}>{t.name}</td>
                          <td className="mono" data-label="Size">{t.size}</td>
                          <td className="num mono" data-label="Sold">
                            <strong>{t.boxesSold}</strong>
                          </td>
                          <td className="num mono" data-label="Revenue">
                            {formatINRExactTwoDecimals(t.revenue)}
                          </td>
                          <td className="num mono" data-label="Stock Left">
                            {t.currentStock !== null ? t.currentStock : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {report.sizeBreakdown.length > 0 && (
                  <div className="size-mix-box">
                    <div className="sum-sub-heading">
                      Sales by Tile Size
                    </div>
                    {report.sizeBreakdown.map((sz) => (
                      <div key={sz.size} className="mix-row">
                        <div className="mix-top">
                          <strong className="mono">{sz.size}</strong>
                          <span className="mono">
                            {sz.boxesSold} boxes ·{' '}
                            {formatINRExactTwoDecimals(sz.revenue)} (
                            {sz.sharePct.toFixed(0)}%)
                          </span>
                        </div>
                        <div className="mix-bar">
                          <div
                            className="mix-fill"
                            style={{
                              width: `${Math.max(0, Math.min(100, sz.sharePct))}%`,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <h3 className="card-title">
              <CreditCard size={18} color="var(--accent)" />
              Payment Modes, Credit &amp; Top Villages
            </h3>
          </div>
          <div className="card-body">
            <div className="sum-sub-heading">Payment Mode Split</div>
            {report.paymentBreakdown.map((pm) => {
              const clampedSharePct = Math.max(0, Math.min(100, pm.sharePct))
              const clampedRevenue = pm.revenue.lt(0) ? pm.revenue.abs() : pm.revenue
              const isNegative = pm.revenue.lt(0)
              return (
                <div key={pm.mode} className="mix-row">
                  <div className="mix-top">
                    <strong>
                      {pm.mode} ({pm.billCount})
                    </strong>
                    <span className="mono">
                      {isNegative ? '−' : ''}
                      {formatINRExactTwoDecimals(clampedRevenue)} (
                      {clampedSharePct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="mix-bar">
                    <div
                      className={`mix-fill ${
                        pm.mode === 'Credit / Balance' ? 'credit' : ''
                      }`}
                      style={{ width: `${clampedSharePct}%` }}
                    />
                  </div>
                </div>
              )
            })}
            {tileReturns.length > 0 && (() => {
              const totalRefunded = tileReturns.reduce(
                (sum, r) =>
                  sum.plus(parseNonNegativeDecimal(r.amountReturnedTotal)),
                parseNonNegativeDecimal('0'),
              )
              if (totalRefunded.lte(0)) return null
              return (
                <div
                  className="mono"
                  style={{
                    fontSize: '0.78rem',
                    color: 'var(--danger)',
                    marginTop: 6,
                  }}
                >
                  Return Refunds Deducted: −
                  {formatINRExactTwoDecimals(totalRefunded)} (
                  {tileReturns.length}{' '}
                  {tileReturns.length === 1 ? 'return' : 'returns'})
                </div>
              )
            })()}

            {report.pendingCreditBills.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div className="sum-sub-heading" style={{ color: 'var(--danger)' }}>
                  Pending Credit / Balance Bills ({report.pendingCreditBills.length})
                </div>
                <div className="credit-list">
                  {report.pendingCreditBills.slice(0, 5).map((b) => {
                    const st = getBillCreditStatus(b)
                    const pk = normalizeCreditPersonKey(
                      b.customerName,
                      b.customerPhone,
                    )
                    return (
                      <div key={b.id} className="credit-row">
                        <div>
                          <strong>{b.customerName}</strong>
                          <span className="mono">
                            {' '}
                            · {b.invoiceNumber} ({b.date})
                          </span>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <strong className="mono" style={{ color: 'var(--danger)' }}>
                            {formatINRExactTwoDecimals(st.pending)}
                          </strong>
                          <button
                            type="button"
                            className="btn btn-light btn-xs"
                            onClick={() => setLedgerPersonToOpen(pk)}
                          >
                            Ledger
                          </button>
                          <button
                            type="button"
                            className="btn btn-light btn-xs"
                            onClick={() => setInspectBill(b)}
                          >
                            View
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            {report.topVillages.length > 0 && (
              <div style={{ marginTop: 16 }}>
                <div className="sum-sub-heading">
                  <MapPin size={13} style={{ verticalAlign: 'middle' }} /> Top
                  Villages / Sites
                </div>
                <div className="village-chips">
                  {report.topVillages.map((v) => (
                    <div key={v.village} className="village-chip">
                      <strong>{v.village}</strong>
                      <span className="mono">
                        {v.billCount} {v.billCount === 1 ? 'bill' : 'bills'} ·{' '}
                        {formatINRExactTwoDecimals(v.revenue)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Dead Stock & Slow-Moving / Fast Reorder Alerts */}
      <div className="sum-two-col">
        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                <PackageX size={18} color="var(--danger)" />
                Dead Stock Detector ({report.deadStockItems.length})
              </h3>
              <p className="card-subtitle">
                Only tiles unsold above {deadStockDays} days (31–60d Medium ·
                &gt;60d Serious Dead Stock) · Locked Capital:{' '}
                <strong className="mono" style={{ color: 'var(--danger)' }}>
                  {formatINRExactTwoDecimals(report.totalDeadStockValue)}
                </strong>
              </p>
            </div>
          </div>
          <div className="card-body">
            {report.deadStockItems.length === 0 ? (
              <div className="empty-state">
                No items have been idle above {deadStockDays} days. Fresh stock
                (≤ {deadStockDays} days) is excluded.
              </div>
            ) : (
              <div className="rooms-table-wrap">
                <table className="sum-mini-table">
                  <thead>
                    <tr>
                      <th>Tile Design</th>
                      <th>Size</th>
                      <th className="num">In Stock</th>
                      <th className="num">Locked Value</th>
                      <th className="num">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.deadStockItems.map((d) => (
                      <tr key={d.item.id}>
                        <td data-label="Tile Design" style={{ fontWeight: 700 }}>{d.item.name}</td>
                        <td className="mono" data-label="Size">{d.item.size}</td>
                        <td className="num mono" data-label="In Stock">{d.item.boxes}</td>
                        <td className="num mono" data-label="Locked Value" style={{ color: 'var(--danger)' }}>
                          {d.stockValue.gt(0)
                            ? formatINRExactTwoDecimals(d.stockValue)
                            : '—'}
                        </td>
                        <td className="num" data-label="Status">
                          <span
                            className={`stock-badge ${
                              d.deadSeverity === 'serious' ? 'out' : 'warn'
                            }`}
                          >
                            {d.deadSeverity === 'serious' ? 'Serious' : 'Medium'}{' '}
                            ·{' '}
                            {d.lastSoldDate
                              ? `${d.deadIdleDays}d idle`
                              : `0 sold (${d.deadIdleDays}d)`}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                <AlertTriangle size={18} color="var(--accent)" />
                Slow-Moving &amp; Reorders
              </h3>
              <p className="card-subtitle">
                &lt; 35% turnover (&gt;{deadStockDays}d) &amp; low-stock alerts
              </p>
            </div>
          </div>
          <div className="card-body">
            <div className="sum-sub-heading">
              Slow-Moving Tiles (&lt; 35% Turnover · Above {deadStockDays}d)
            </div>
            {report.slowMovingItems.length === 0 ? (
              <div
                style={{
                  fontSize: '0.84rem',
                  color: 'var(--ink-subtle)',
                  marginBottom: 14,
                }}
              >
                No slow-moving tiles older than {deadStockDays} days detected
                yet.
              </div>
            ) : (
              <div className="rooms-table-wrap" style={{ marginBottom: 14 }}>
                <table className="sum-mini-table">
                  <thead>
                    <tr>
                      <th>Tile Design</th>
                      <th className="num">Sold</th>
                      <th className="num">In Stock</th>
                      <th className="num">Turnover</th>
                      <th className="num">Status</th>
                      <th className="num">Stock Value</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.slowMovingItems.slice(0, 6).map((s) => (
                      <tr key={s.item.id}>
                        <td data-label="Tile Design" style={{ fontWeight: 700 }}>
                          {s.item.name}{' '}
                          <span
                            className="mono"
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--ink-subtle)',
                            }}
                          >
                            ({s.item.size})
                          </span>
                        </td>
                        <td className="num mono" data-label="Sold">{s.boxesSoldAllTime}</td>
                        <td className="num mono" data-label="In Stock">{s.item.boxes}</td>
                        <td className="num mono" data-label="Turnover">
                          {s.turnoverPct.toFixed(0)}%
                        </td>
                        <td className="num" data-label="Status">
                          <span
                            className={`stock-badge ${
                              s.turnoverSeverity === 'serious' ? 'out' : 'warn'
                            }`}
                          >
                            {s.turnoverSeverity === 'serious'
                              ? 'Serious'
                              : 'Medium'}{' '}
                            · {s.daysInGodown}d
                          </span>
                        </td>
                        <td className="num mono" data-label="Stock Value">
                          {s.stockValue.gt(0)
                            ? formatINRExactTwoDecimals(s.stockValue)
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="sum-sub-heading">
              <AlertCircle size={13} style={{ verticalAlign: 'middle' }} />{' '}
              Fast Reorder Alerts (Out or ≤ 14 Days Left)
            </div>
            {report.fastReorderAlerts.length === 0 ? (
              <div style={{ fontSize: '0.84rem', color: 'var(--ink-subtle)' }}>
                All active designs have &gt; 14 days of stock left.
              </div>
            ) : (
              <div className="credit-list">
                {report.fastReorderAlerts.slice(0, 5).map((r) => (
                  <div key={r.item.id} className="credit-row">
                    <div>
                      <strong>{r.item.name}</strong>{' '}
                      <span className="mono" style={{ fontSize: '0.78rem' }}>
                        ({r.item.size})
                      </span>
                    </div>
                    <span
                      className={`stock-badge ${
                        r.item.boxes === 0 ? 'out' : 'warn'
                      }`}
                    >
                      {r.item.boxes === 0
                        ? 'OUT OF STOCK'
                        : `${r.item.boxes} left (~${r.daysOfStockLeft}d)`}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <CreditLedgerSection
        bills={bills}
        referenceDate={todayDate}
        onRecordPayment={onRecordCreditPayment}
        onMarkReminded={onMarkCreditReminded}
        externalOpenPersonKey={ledgerPersonToOpen}
        onClearExternalOpen={() => setLedgerPersonToOpen(null)}
        displayPart="table-only"
      />

      {/* Damaged Stock Bottom KPI */}
      <section className="card" style={{ marginTop: 16 }}>
        <div
          className="card-body"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            padding: '12px 16px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertTriangle size={16} color="var(--danger)" />
            <span className="mono" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
              Damaged Stock: {report.damagedBoxesTotal}{' '}
              {report.damagedBoxesTotal === 1 ? 'Box' : 'Boxes'} | Cost Loss:{' '}
              {formatINRExactTwoDecimals(report.damagedCostLossTotal)}
            </span>
          </div>
          <span style={{ fontSize: '0.8rem', color: 'var(--ink-subtle)' }}>
            Factory cost loss is deducted from Pure Net In Hand
          </span>
        </div>
      </section>

      {/* Inspect Bill Modal */}
      {inspectBill && (
        <div
          className="bill-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sum-bill-title"
        >
          <div className="bill-modal-box">
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">Saved Invoice Summary</div>
                <h3 id="sum-bill-title" style={{ margin: '4px 0 0' }}>
                  Sri Rangam Traders — {inspectBill.invoiceNumber}
                </h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close invoice popup"
                onClick={() => setInspectBill(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="bill-modal-meta">
              <div>
                <span>Customer</span>
                <strong>{inspectBill.customerName}</strong>
              </div>
              {inspectBill.villageSite && (
                <div>
                  <span>Village / Site</span>
                  <strong>{inspectBill.villageSite}</strong>
                </div>
              )}
              <div>
                <span>Date</span>
                <strong className="mono">{inspectBill.date}</strong>
              </div>
              <div>
                <span>Payment</span>
                <strong>{inspectBill.paymentMode}</strong>
              </div>
            </div>

            <div className="rooms-table-wrap" style={{ marginTop: 12 }}>
              <table className="bill-popup-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Room / Item</th>
                    <th>Tile Design</th>
                    <th>Size</th>
                    <th className="num">Boxes</th>
                    <th className="num">Rate (₹)</th>
                    <th className="num">Amount (₹)</th>
                  </tr>
                </thead>
                <tbody>
                  {inspectBill.items.map((it, idx) => (
                    <tr key={`${it.label}-${idx}`}>
                      <td className="mono">{idx + 1}</td>
                      <td>{it.label}</td>
                      <td>
                        <strong>{it.tileDesignName}</strong>
                      </td>
                      <td className="mono">{it.tileSize}</td>
                      <td className="num mono">
                        <strong>{it.boxes}</strong>
                      </td>
                      <td className="num mono">
                        {formatINRExactTwoDecimals(
                          parseNonNegativeDecimal(it.ratePerBox),
                        )}
                      </td>
                      <td className="num mono">
                        <strong>
                          {formatINRExactTwoDecimals(
                            parseNonNegativeDecimal(it.lineTotal),
                          )}
                        </strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bill-modal-totals">
              <div>
                <span>Total Boxes</span>
                <strong className="mono">{inspectBill.totalBoxes} Boxes</strong>
              </div>
              <div className="grand">
                <span>Grand Total</span>
                <strong className="mono">
                  {formatINRExactTwoDecimals(
                    parseNonNegativeDecimal(inspectBill.grandTotal),
                  )}
                </strong>
              </div>
              {inspectBill.paymentMode === 'Credit / Balance' && (() => {
                const st = getBillCreditStatus(inspectBill)
                return (
                  <>
                    <div>
                      <span>Paid Total</span>
                      <strong
                        className="mono"
                        style={{ color: 'var(--emerald)' }}
                      >
                        {formatINRExactTwoDecimals(st.totalPaid)}
                      </strong>
                    </div>
                    <div>
                      <span>Still Pending</span>
                      <strong
                        className="mono"
                        style={{
                          color: st.isSettled
                            ? 'var(--emerald)'
                            : 'var(--danger)',
                        }}
                      >
                        {st.isSettled
                          ? '₹0.00 (Settled ✓)'
                          : formatINRExactTwoDecimals(st.pending)}
                      </strong>
                    </div>
                  </>
                )
              })()}
            </div>

            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setInspectBill(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
