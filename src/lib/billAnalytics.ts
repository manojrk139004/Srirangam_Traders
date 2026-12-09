import Decimal from 'decimal.js'
import {
  type AdvanceBooking,
  type EmployeeProfile,
  type EmployeeSalaryHistoryEntry,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseEntry,
  getBillCreditStatus,
  getEmployeeDaysWorkedForMonth,
  normalizeCreditPersonKey,
  type InventoryItem,
  type PaymentMode,
  type SavedBill,
  type StockAdjustment,
  type TileReturnRecord,
} from './inventoryStore'
import { parseNonNegativeDecimal } from './tileCalculator'

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP })

export type ExtendedEmployeeProfile = EmployeeProfile & {
  effectiveFrom?: string
  deletedAt?: string
}

export type ExtendedExpenseEntry = ExpenseEntry

export type ExtendedInventoryItem = InventoryItem & {
  lastRestockedAt?: string
}

export function doesExpenseApplyToMonthExtended(
  expense: ExtendedExpenseEntry,
  monthKey: string,
): boolean {
  if (expense.deletedAt) return false
  const startMonth = (expense.effectiveFrom || expense.date).slice(0, 7)
  if (expense.frequency === 'monthly') {
    const endMonth = expense.effectiveTo ? expense.effectiveTo.slice(0, 7) : null
    return startMonth <= monthKey && (!endMonth || monthKey <= endMonth)
  }
  return startMonth === monthKey
}

export function computeEmployeeSalaryForMonthExtended(
  employee: ExtendedEmployeeProfile,
  monthKey: string,
): Decimal {
  if (!employee.isActive || employee.deletedAt || employee.deactivatedAt) {
    return new Decimal(0)
  }
  const startDate = employee.effectiveFrom || employee.joiningDate
  if (startDate && startDate.slice(0, 7) > monthKey) {
    return new Decimal(0)
  }

  let baseSalary = parseNonNegativeDecimal(employee.monthlySalary)
  const salHistory: EmployeeSalaryHistoryEntry[] | undefined =
    employee.salaryHistory
  if (salHistory && salHistory.length > 0) {
    const applicable = salHistory
      .filter((h) => h.effectiveFrom && h.effectiveFrom.slice(0, 7) <= monthKey)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
    if (applicable.length > 0) {
      baseSalary = parseNonNegativeDecimal(applicable[0].monthlySalary)
    } else if (employee.hikeHistory && employee.hikeHistory.length > 0) {
      const earliestFuture = [...employee.hikeHistory].sort((a, b) =>
        a.date.localeCompare(b.date),
      )[0]
      if (earliestFuture?.previousSalary) {
        baseSalary = parseNonNegativeDecimal(earliestFuture.previousSalary)
      }
    }
  } else if (employee.hikeHistory && employee.hikeHistory.length > 0) {
    const applicableHikes = employee.hikeHistory
      .filter((h) => h.date && h.date.slice(0, 7) <= monthKey)
      .sort((a, b) => b.date.localeCompare(a.date))
    if (applicableHikes.length > 0) {
      baseSalary = parseNonNegativeDecimal(applicableHikes[0].newSalary)
    } else {
      const earliestFuture = [...employee.hikeHistory].sort((a, b) =>
        a.date.localeCompare(b.date),
      )[0]
      if (earliestFuture?.previousSalary) {
        baseSalary = parseNonNegativeDecimal(earliestFuture.previousSalary)
      }
    }
  }

  if (baseSalary.lte(0)) return new Decimal(0)
  const days = getEmployeeDaysWorkedForMonth(employee, monthKey)
  if (days <= 0) return new Decimal(0)
  const ratio = Decimal.min(1, new Decimal(days).div(30))
  return baseSalary.times(ratio).toDecimalPlaces(2)
}

export interface PeriodMetrics {
  label: string
  revenue: Decimal
  collectedAmount: Decimal
  boxes: number
  billCount: number
  returnsBoxes: number
  returnsRefunded: Decimal
  avgBillValue: Decimal
  earnedNetProfit: Decimal
  pendingCreditProfit: Decimal
  trackedNetProfit: Decimal
  costedRevenue: Decimal
  uncostedRevenue: Decimal
  trackedNetProfitPct: number | null
  profitTrackedBills: number
}

export interface DailyTrendPoint {
  day: number
  date: string
  revenue: Decimal
  boxes: number
  billCount: number
}

export interface MonthlyTrendPoint {
  monthIndex: number // 0-11
  monthKey: string // YYYY-MM
  shortLabel: string
  revenue: Decimal
  boxes: number
  billCount: number
}

export interface TilePerformanceRow {
  key: string
  inventoryItemId: string | null
  name: string
  size: string
  itemType?: 'tile' | 'general'
  unitLabel?: string
  boxesSold: number
  revenue: Decimal
  billCount: number
  currentStock: number | null
}

export function isGeneralHardwareItem(
  inv: InventoryItem | null | undefined,
  tileSize?: string,
): boolean {
  if (inv?.itemType === 'general') return true
  if (
    inv?.category === 'General / Hardware' ||
    inv?.category === 'Sanitary / Fittings'
  ) {
    return true
  }
  const normalizedSize = (tileSize || inv?.size || '').trim().toLowerCase()
  return normalizedSize === 'general'
}

export function formatBillQuantitySummary(
  bill: SavedBill,
  inventory: InventoryItem[],
): string {
  const invById = new Map<string, InventoryItem>()
  const invByName = new Map<string, InventoryItem>()
  for (const inv of inventory) {
    invById.set(inv.id, inv)
    invByName.set(inv.name.trim().toLowerCase(), inv)
  }
  let tileBoxes = 0
  let generalQty = 0
  const generalUnits = new Set<string>()
  for (const item of bill.items) {
    const qty = Math.max(0, item.boxes || 0)
    const matchedInv =
      (item.inventoryItemId ? invById.get(item.inventoryItemId) : null) ??
      invByName.get((item.tileDesignName || '').trim().toLowerCase()) ??
      null
    if (isGeneralHardwareItem(matchedInv, item.tileSize)) {
      generalQty += qty
      if (matchedInv?.unitLabel) generalUnits.add(matchedInv.unitLabel)
    } else {
      tileBoxes += qty
    }
  }
  if (tileBoxes > 0 && generalQty === 0) {
    return `${tileBoxes} ${tileBoxes === 1 ? 'box' : 'boxes'}`
  }
  if (generalQty > 0 && tileBoxes === 0) {
    const rawUnit =
      generalUnits.size === 1 ? Array.from(generalUnits)[0] : 'qty'
    const unit =
      generalQty > 1 &&
      rawUnit !== 'qty' &&
      rawUnit.toLowerCase() !== 'kg' &&
      !rawUnit.endsWith('s')
        ? rawUnit === 'Box'
          ? 'Boxes'
          : `${rawUnit}s`
        : rawUnit
    return `${generalQty} ${unit}`
  }
  if (tileBoxes > 0 && generalQty > 0) {
    return `${tileBoxes} boxes + ${generalQty} qty`
  }
  return `${bill.totalBoxes} qty`
}

export interface SizeSalesRow {
  size: string
  boxesSold: number
  revenue: Decimal
  sharePct: number
}

export type StockAgeSeverity = 'none' | 'medium' | 'serious'

export interface InventoryHealthRow {
  item: InventoryItem
  boxesSoldAllTime: number
  boxesSoldLast30Days: number
  revenueAllTime: Decimal
  lastSoldDate: string | null
  daysSinceLastSold: number | null
  daysInGodown: number
  deadIdleDays: number
  deadSeverity: StockAgeSeverity
  turnoverSeverity: StockAgeSeverity
  stockValue: Decimal
  turnoverPct: number
  daysOfStockLeft: number | null
}

export interface PaymentModeRow {
  mode: PaymentMode
  billCount: number
  revenue: Decimal
  sharePct: number
}

export interface VillageSalesRow {
  village: string
  billCount: number
  boxes: number
  revenue: Decimal
}

export interface CreditPersonSummary {
  personKey: string
  customerName: string
  customerPhone: string
  villageSite: string
  totalCreditBills: number
  openCreditBills: number
  totalBilledAmount: Decimal
  totalInitialPaid: Decimal
  totalCreditsGiven: Decimal
  totalLaterPaid: Decimal
  totalPending: Decimal
  oldestPendingDate: string | null
  lastPaymentDate: string | null
  lastReminderDate: string | null
  reminderAnchorDate: string | null
  daysSincePendingAnchor: number
  isReminderDue: boolean
  reminderCycle: number
  nextReminderInDays: number
  bills: SavedBill[]
}

export interface MonthOperationsSummary {
  monthKey: string
  activeEmployeeCount: number
  staffPayroll: Decimal
  categoryTotals: Record<ExpenseCategory, Decimal>
  operatingExpenses: Decimal
  totalOverhead: Decimal
}

export interface BillAnalyticsReport {
  referenceDate: string
  yesterdayDate: string
  selectedMonth: string
  previousMonth: string
  selectedYear: string
  availableYears: string[]
  availableMonths: string[]

  today: PeriodMetrics
  yesterday: PeriodMetrics
  revenueDeltaVsYesterday: Decimal
  revenuePctVsYesterday: number | null

  currentMonth: PeriodMetrics
  previousMonthMetrics: PeriodMetrics
  revenueDeltaVsPrevMonth: Decimal
  revenuePctVsPrevMonth: number | null

  dailyTrendInMonth: DailyTrendPoint[]
  highestInvoiceInMonth: SavedBill | null

  yearTotalRevenue: Decimal
  yearCollectedAmount: Decimal
  yearTotalBoxes: number
  yearTotalBills: number
  yearReturnsBoxes: number
  yearReturnsRefunded: Decimal
  yearTrackedNetProfit: Decimal
  yearCostedRevenue: Decimal
  yearUncostedRevenue: Decimal
  yearTrackedNetProfitPct: number | null
  yearProfitTrackedBills: number
  monthlyTrendInYear: MonthlyTrendPoint[]

  allTimeRevenue: Decimal
  allTimeBoxes: number
  allTimeBills: number

  bestSellingDesign: TilePerformanceRow | null
  topRevenueDesign: TilePerformanceRow | null
  topSellingTiles: TilePerformanceRow[]
  bestSellingGeneralItem: TilePerformanceRow | null
  topSellingGeneralItems: TilePerformanceRow[]
  sizeBreakdown: SizeSalesRow[]

  deadStockItems: InventoryHealthRow[]
  slowMovingItems: InventoryHealthRow[]
  fastReorderAlerts: InventoryHealthRow[]
  totalGodownValue: Decimal
  totalDeadStockValue: Decimal

  paymentBreakdown: PaymentModeRow[]
  pendingCreditBills: SavedBill[]
  totalCreditAmount: Decimal
  totalCreditsGiven: Decimal
  totalCreditRecovered: Decimal
  totalOutstandingLockedMargin: Decimal
  outstandingLockedMarginBillCount: number
  creditBillCount: number
  creditLedger: CreditPersonSummary[]
  creditRemindersDue: CreditPersonSummary[]
  monthOperations: MonthOperationsSummary
  monthPureNetInHand: Decimal
  yearTotalOverhead: Decimal
  yearPureNetInHand: Decimal
  topVillages: VillageSalesRow[]

  activeAdvancesHeldTotal: Decimal
  activeAdvancesCount: number
  damagedBoxesTotal: number
  damagedCostLossTotal: Decimal
  monthDamagedBoxes: number
  monthDamagedCostLoss: Decimal
  yearDamagedBoxes: number
  yearDamagedCostLoss: Decimal
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]

export function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  const dd = String(dt.getUTCDate()).padStart(2, '0')
  return `${yy}-${mm}-${dd}`
}

export function getPreviousMonthKey(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 2, 1))
  const yy = dt.getUTCFullYear()
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0')
  return `${yy}-${mm}`
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number)
  if (!y || !m || m < 1 || m > 12) return monthKey
  return `${MONTH_SHORT_NAMES[m - 1]} ${y}`
}

export function diffDaysBetweenIso(earlierIso: string, laterIso: string): number {
  const [y1, m1, d1] = earlierIso.slice(0, 10).split('-').map(Number)
  const [y2, m2, d2] = laterIso.slice(0, 10).split('-').map(Number)
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0
  const t1 = Date.UTC(y1, m1 - 1, d1)
  const t2 = Date.UTC(y2, m2 - 1, d2)
  return Math.max(0, Math.round((t2 - t1) / 86_400_000))
}

export function computeCreditLedger(
  bills: SavedBill[],
  referenceDate: string,
): {
  totalCreditsGiven: Decimal
  totalCreditRecovered: Decimal
  totalCreditPending: Decimal
  creditBillCount: number
  creditLedger: CreditPersonSummary[]
  creditRemindersDue: CreditPersonSummary[]
} {
  let totalCreditsGiven = new Decimal(0)
  let totalCreditRecovered = new Decimal(0)
  let totalCreditPending = new Decimal(0)
  let creditBillCount = 0

  const byPerson = new Map<
    string,
    {
      personKey: string
      customerName: string
      customerPhone: string
      villageSite: string
      totalCreditBills: number
      openCreditBills: number
      totalBilledAmount: Decimal
      totalInitialPaid: Decimal
      totalCreditsGiven: Decimal
      totalLaterPaid: Decimal
      totalPending: Decimal
      oldestPendingDate: string | null
      lastPaymentDate: string | null
      lastReminderDate: string | null
      bills: SavedBill[]
    }
  >()

  for (const bill of bills) {
    const st = getBillCreditStatus(bill)
    if (!st.isCreditBill) continue
    creditBillCount += 1
    totalCreditsGiven = totalCreditsGiven.plus(st.creditGiven)
    totalCreditRecovered = totalCreditRecovered.plus(st.laterPaid)
    totalCreditPending = totalCreditPending.plus(st.pending)

    const personKey = normalizeCreditPersonKey(
      bill.customerName,
      bill.customerPhone,
    )
    const entry = byPerson.get(personKey) ?? {
      personKey,
      customerName: bill.customerName.trim() || 'Walk-in Customer',
      customerPhone: bill.customerPhone.trim(),
      villageSite: bill.villageSite.trim(),
      totalCreditBills: 0,
      openCreditBills: 0,
      totalBilledAmount: new Decimal(0),
      totalInitialPaid: new Decimal(0),
      totalCreditsGiven: new Decimal(0),
      totalLaterPaid: new Decimal(0),
      totalPending: new Decimal(0),
      oldestPendingDate: null,
      lastPaymentDate: null,
      lastReminderDate: null,
      bills: [],
    }

    if (!entry.customerPhone && bill.customerPhone.trim()) {
      entry.customerPhone = bill.customerPhone.trim()
    }
    if (!entry.villageSite && bill.villageSite.trim()) {
      entry.villageSite = bill.villageSite.trim()
    }

    entry.totalCreditBills += 1
    if (!st.isSettled) {
      entry.openCreditBills += 1
      if (
        !entry.oldestPendingDate ||
        bill.date < entry.oldestPendingDate
      ) {
        entry.oldestPendingDate = bill.date
      }
      if (
        bill.lastReminderDate &&
        (!entry.lastReminderDate || bill.lastReminderDate > entry.lastReminderDate)
      ) {
        entry.lastReminderDate = bill.lastReminderDate
      }
    }

    entry.totalBilledAmount = entry.totalBilledAmount.plus(st.grandTotal)
    entry.totalInitialPaid = entry.totalInitialPaid.plus(st.initialPaid)
    entry.totalCreditsGiven = entry.totalCreditsGiven.plus(st.creditGiven)
    entry.totalLaterPaid = entry.totalLaterPaid.plus(st.laterPaid)
    entry.totalPending = entry.totalPending.plus(st.pending)

    if (
      st.lastPaymentDate &&
      (!entry.lastPaymentDate || st.lastPaymentDate > entry.lastPaymentDate)
    ) {
      entry.lastPaymentDate = st.lastPaymentDate
    }

    entry.bills.push(bill)
    byPerson.set(personKey, entry)
  }

  const creditLedger: CreditPersonSummary[] = Array.from(byPerson.values())
    .map((p) => {
      const sortedBills = [...p.bills].sort(
        (a, b) =>
          b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt),
      )

      const isSettled = p.totalPending.lte(0)
      let reminderAnchorDate: string | null = p.oldestPendingDate
      if (
        p.lastPaymentDate &&
        (!reminderAnchorDate || p.lastPaymentDate > reminderAnchorDate)
      ) {
        reminderAnchorDate = p.lastPaymentDate
      }
      if (
        p.lastReminderDate &&
        (!reminderAnchorDate || p.lastReminderDate > reminderAnchorDate)
      ) {
        reminderAnchorDate = p.lastReminderDate
      }

      const daysSincePendingAnchor =
        !isSettled && reminderAnchorDate
          ? diffDaysBetweenIso(reminderAnchorDate, referenceDate)
          : 0
      const isReminderDue = !isSettled && daysSincePendingAnchor >= 7
      const reminderCycle = isReminderDue
        ? Math.floor(daysSincePendingAnchor / 7)
        : 0
      const nextReminderInDays = isSettled
        ? 0
        : Math.max(0, 7 - daysSincePendingAnchor)

      return {
        ...p,
        bills: sortedBills,
        reminderAnchorDate,
        daysSincePendingAnchor,
        isReminderDue,
        reminderCycle,
        nextReminderInDays,
      }
    })
    .sort((a, b) => {
      if (a.isReminderDue !== b.isReminderDue) {
        return a.isReminderDue ? -1 : 1
      }
      const pendingCmp = b.totalPending.comparedTo(a.totalPending)
      if (pendingCmp !== 0) return pendingCmp
      return a.customerName.localeCompare(b.customerName)
    })

  const creditRemindersDue = creditLedger.filter((c) => c.isReminderDue)

  return {
    totalCreditsGiven,
    totalCreditRecovered,
    totalCreditPending,
    creditBillCount,
    creditLedger,
    creditRemindersDue,
  }
}

function parseSignedDecimal(val?: string): Decimal | null {
  if (val === undefined || val.trim() === '') return null
  try {
    const d = new Decimal(val)
    return d.isFinite() ? d : null
  } catch {
    return null
  }
}

function summarizePeriod(
  allBills: SavedBill[],
  allReturns: TileReturnRecord[],
  inPeriod: (isoDate: string) => boolean,
  periodEnd: string,
  label: string,
): PeriodMetrics {
  let billedSales = new Decimal(0)
  let collectedAmount = new Decimal(0)
  let billedBoxes = 0
  let billCount = 0
  let earnedNetProfit = new Decimal(0)
  let pendingCreditProfit = new Decimal(0)
  let trackedNetProfit = new Decimal(0)
  let costedRevenue = new Decimal(0)
  let uncostedRevenue = new Decimal(0)
  let profitTrackedBills = 0

  for (const b of allBills) {
    const grandTotal = parseNonNegativeDecimal(b.grandTotal)
    const net = parseSignedDecimal(b.netProfit)
    const cost = parseSignedDecimal(b.totalFactoryCost)
    const hasProfit = net !== null && cost !== null && cost.gt(0)
    const costedTotal = hasProfit
      ? Decimal.max(0, cost.plus(net))
      : new Decimal(0)

    const billInPeriod = inPeriod(b.date)
    if (billInPeriod) {
      billedSales = billedSales.plus(grandTotal)
      billedBoxes += b.totalBoxes || 0
      billCount += 1
      uncostedRevenue = uncostedRevenue.plus(
        Decimal.max(0, grandTotal.minus(costedTotal)),
      )
      if (hasProfit) {
        earnedNetProfit = earnedNetProfit.plus(net!)
      }
    }

    const creditSt = getBillCreditStatus(b)
    if (!creditSt.isCreditBill) {
      if (billInPeriod) {
        collectedAmount = collectedAmount.plus(grandTotal)
        if (hasProfit) {
          trackedNetProfit = trackedNetProfit.plus(net!)
          costedRevenue = costedRevenue.plus(costedTotal)
          profitTrackedBills += 1
        }
      }
    } else {
      let countedThisBill = false

      if (hasProfit && net!.gt(0)) {
        // Profit-First on Cash/UPI received: realize earned bill profit up to money collected as of periodEnd
        if (billInPeriod) {
          let paidAsOfPeriod = creditSt.initialPaid
          for (const cp of b.creditPayments ?? []) {
            if (!cp.date || cp.date <= periodEnd) {
              paidAsOfPeriod = paidAsOfPeriod.plus(
                parseNonNegativeDecimal(cp.amount),
              )
            }
          }
          const totalRealizedOnBill = Decimal.min(net!, paidAsOfPeriod)
          const stillLockedProfit = Decimal.max(
            0,
            net!.minus(totalRealizedOnBill),
          )
          pendingCreditProfit = pendingCreditProfit.plus(stillLockedProfit)
        }

        let runningPaid = creditSt.initialPaid
        let runningProfit = Decimal.min(net!, runningPaid)

        if (billInPeriod && creditSt.initialPaid.gt(0)) {
          collectedAmount = collectedAmount.plus(creditSt.initialPaid)
          if (runningProfit.gt(0)) {
            trackedNetProfit = trackedNetProfit.plus(runningProfit)
            costedRevenue = costedRevenue.plus(
              costedTotal.times(runningProfit.div(net!)),
            )
            profitTrackedBills += 1
            countedThisBill = true
          }
        }

        for (const cp of b.creditPayments ?? []) {
          const cpAmt = parseNonNegativeDecimal(cp.amount)
          if (cpAmt.lte(0)) continue
          const nextPaid = runningPaid.plus(cpAmt)
          const nextProfit = Decimal.min(net!, nextPaid)
          const profitDelta = Decimal.max(0, nextProfit.minus(runningProfit))
          runningPaid = nextPaid
          runningProfit = nextProfit

          if (!inPeriod(cp.date)) continue
          collectedAmount = collectedAmount.plus(cpAmt)
          if (profitDelta.gt(0)) {
            trackedNetProfit = trackedNetProfit.plus(profitDelta)
            costedRevenue = costedRevenue.plus(
              costedTotal.times(profitDelta.div(net!)),
            )
            if (!countedThisBill) {
              profitTrackedBills += 1
              countedThisBill = true
            }
          }
        }
      } else {
        if (billInPeriod) {
          if (creditSt.initialPaid.gt(0)) {
            collectedAmount = collectedAmount.plus(creditSt.initialPaid)
          }
          if (hasProfit) {
            trackedNetProfit = trackedNetProfit.plus(net!)
            costedRevenue = costedRevenue.plus(costedTotal)
            profitTrackedBills += 1
          }
        }
        for (const cp of b.creditPayments ?? []) {
          if (!inPeriod(cp.date)) continue
          const cpAmt = parseNonNegativeDecimal(cp.amount)
          if (cpAmt.gt(0)) {
            collectedAmount = collectedAmount.plus(cpAmt)
          }
        }
      }
    }
  }

  let returnsBoxes = 0
  let returnsRefunded = new Decimal(0)
  for (const r of allReturns) {
    if (!inPeriod(r.date)) continue
    const refund = parseNonNegativeDecimal(r.amountReturnedTotal)
    const restoredFactory = parseNonNegativeDecimal(r.factoryRate).times(
      Math.max(0, r.boxesReturned || 0),
    )
    returnsBoxes += Math.max(0, r.boxesReturned || 0)
    returnsRefunded = returnsRefunded.plus(refund)
    collectedAmount = collectedAmount.minus(refund)

    // Profit impact: if factory cost is tracked, returning a tile restores factory inventory value minus cash refunded.
    // For standalone returns without tracked factory cost, adjust revenue/collected cash only.
    if (restoredFactory.gt(0)) {
      const profitAdj = restoredFactory.minus(refund)
      earnedNetProfit = earnedNetProfit.plus(profitAdj)
      trackedNetProfit = trackedNetProfit.plus(profitAdj)
      costedRevenue = Decimal.max(0, costedRevenue.minus(refund))
    }
  }

  const revenue = billedSales.minus(returnsRefunded)
  const boxes = Math.max(0, billedBoxes - returnsBoxes)
  const avgBillValue = billCount > 0 ? billedSales.div(billCount) : new Decimal(0)
  const trackedNetProfitPct = costedRevenue.gt(0)
    ? trackedNetProfit.div(costedRevenue).times(100).toNumber()
    : null

  return {
    label,
    revenue,
    collectedAmount,
    boxes,
    billCount,
    returnsBoxes,
    returnsRefunded,
    avgBillValue,
    earnedNetProfit,
    pendingCreditProfit,
    trackedNetProfit,
    costedRevenue,
    uncostedRevenue,
    trackedNetProfitPct,
    profitTrackedBills,
  }
}

function calcPctChange(current: Decimal, previous: Decimal): number | null {
  if (previous.lte(0)) return null
  return current.minus(previous).div(previous).times(100).toNumber()
}

export function summarizeMonthOperations(
  employees: EmployeeProfile[],
  expenses: ExpenseEntry[],
  monthKey: string,
): MonthOperationsSummary {
  let activeEmployeeCount = 0
  let staffPayroll = new Decimal(0)
  for (const emp of employees as ExtendedEmployeeProfile[]) {
    if (!emp.isActive || emp.deletedAt || emp.deactivatedAt) continue
    const startDate = emp.effectiveFrom || emp.joiningDate
    if (startDate && startDate.slice(0, 7) > monthKey) continue
    activeEmployeeCount += 1
    staffPayroll = staffPayroll.plus(
      computeEmployeeSalaryForMonthExtended(emp, monthKey),
    )
  }

  const categoryTotals = {} as Record<ExpenseCategory, Decimal>
  for (const cat of EXPENSE_CATEGORIES) {
    categoryTotals[cat] = new Decimal(0)
  }

  let operatingExpenses = new Decimal(0)
  for (const exp of expenses as ExtendedExpenseEntry[]) {
    if (!doesExpenseApplyToMonthExtended(exp, monthKey)) continue
    const amt = parseNonNegativeDecimal(exp.amount)
    if (amt.gt(0)) {
      categoryTotals[exp.category] = (
        categoryTotals[exp.category] ?? new Decimal(0)
      ).plus(amt)
      operatingExpenses = operatingExpenses.plus(amt)
    }
  }

  return {
    monthKey,
    activeEmployeeCount,
    staffPayroll,
    categoryTotals,
    operatingExpenses,
    totalOverhead: staffPayroll.plus(operatingExpenses),
  }
}

export function summarizeActiveAdvances(
  advanceBookings: AdvanceBooking[],
): { activeAdvancesHeldTotal: Decimal; activeAdvancesCount: number } {
  let activeAdvancesHeldTotal = new Decimal(0)
  let activeAdvancesCount = 0
  for (const booking of advanceBookings) {
    if (booking.status !== 'active') continue
    activeAdvancesCount += 1
    activeAdvancesHeldTotal = activeAdvancesHeldTotal.plus(
      parseNonNegativeDecimal(booking.advanceAmount),
    )
  }
  return { activeAdvancesHeldTotal, activeAdvancesCount }
}

export function summarizeStockAdjustments(
  stockAdjustments: StockAdjustment[],
  datePrefix?: string,
): { damagedBoxesTotal: number; damagedCostLossTotal: Decimal } {
  let damagedBoxesTotal = 0
  let damagedCostLossTotal = new Decimal(0)
  for (const adj of stockAdjustments) {
    if (datePrefix && !adj.date.startsWith(datePrefix)) continue
    damagedBoxesTotal += Math.max(0, adj.damagedBoxes || 0)
    damagedCostLossTotal = damagedCostLossTotal.plus(
      parseNonNegativeDecimal(adj.factoryCostLoss),
    )
  }
  return { damagedBoxesTotal, damagedCostLossTotal }
}

export interface BillAnalyticsOptions {
  referenceDate?: string
  selectedMonth?: string
  selectedYear?: string
  deadStockDays?: number
  employees?: EmployeeProfile[]
  expenses?: ExpenseEntry[]
  tileReturns?: TileReturnRecord[]
  advanceBookings?: AdvanceBooking[]
  stockAdjustments?: StockAdjustment[]
}

export function computeBillAnalytics(
  bills: SavedBill[],
  inventory: InventoryItem[],
  options: BillAnalyticsOptions = {},
): BillAnalyticsReport {
  const referenceDate =
    options.referenceDate ?? new Date().toISOString().slice(0, 10)
  const yesterdayDate = shiftIsoDate(referenceDate, -1)
  const selectedMonth = options.selectedMonth ?? referenceDate.slice(0, 7)
  const previousMonth = getPreviousMonthKey(selectedMonth)
  const selectedYear = options.selectedYear ?? selectedMonth.slice(0, 4)
  const deadStockDays = Math.max(30, options.deadStockDays ?? 30)
  const employees = options.employees ?? []
  const expenses = options.expenses ?? []
  const tileReturns = options.tileReturns ?? []
  const advanceBookings = options.advanceBookings ?? []
  const stockAdjustments = options.stockAdjustments ?? []

  // Available years & months
  const yearSet = new Set<string>([referenceDate.slice(0, 4), selectedYear])
  const monthSet = new Set<string>([referenceDate.slice(0, 7), selectedMonth])
  for (const b of bills) {
    if (b.date.length >= 7) {
      yearSet.add(b.date.slice(0, 4))
      monthSet.add(b.date.slice(0, 7))
    }
    for (const cp of b.creditPayments ?? []) {
      if (cp.date && cp.date.length >= 7) {
        yearSet.add(cp.date.slice(0, 4))
        monthSet.add(cp.date.slice(0, 7))
      }
    }
  }
  for (const ex of expenses as ExtendedExpenseEntry[]) {
    if (ex.deletedAt) continue
    if (ex.date.length >= 7) {
      yearSet.add(ex.date.slice(0, 4))
      monthSet.add(ex.date.slice(0, 7))
    }
  }
  for (const ret of tileReturns) {
    if (ret.date.length >= 7) {
      yearSet.add(ret.date.slice(0, 4))
      monthSet.add(ret.date.slice(0, 7))
    }
  }
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a))
  const availableMonths = Array.from(monthSet).sort((a, b) =>
    b.localeCompare(a),
  )

  // Day-over-day
  const today = summarizePeriod(
    bills,
    tileReturns,
    (d) => d === referenceDate,
    referenceDate,
    referenceDate,
  )
  const yesterday = summarizePeriod(
    bills,
    tileReturns,
    (d) => d === yesterdayDate,
    yesterdayDate,
    yesterdayDate,
  )
  const revenueDeltaVsYesterday = today.revenue.minus(yesterday.revenue)
  const revenuePctVsYesterday = calcPctChange(today.revenue, yesterday.revenue)

  // Month-over-month
  const currentMonthBills = bills.filter((b) =>
    b.date.startsWith(selectedMonth),
  )
  const currentMonth = summarizePeriod(
    bills,
    tileReturns,
    (d) => d.startsWith(selectedMonth),
    `${selectedMonth}-31`,
    formatMonthLabel(selectedMonth),
  )
  const previousMonthMetrics = summarizePeriod(
    bills,
    tileReturns,
    (d) => d.startsWith(previousMonth),
    `${previousMonth}-31`,
    formatMonthLabel(previousMonth),
  )
  const revenueDeltaVsPrevMonth = currentMonth.revenue.minus(
    previousMonthMetrics.revenue,
  )
  const revenuePctVsPrevMonth = calcPctChange(
    currentMonth.revenue,
    previousMonthMetrics.revenue,
  )

  // Highest invoice sale in selected month
  let highestInvoiceInMonth: SavedBill | null = null
  let highestVal = new Decimal(-1)
  for (const b of currentMonthBills) {
    const val = parseNonNegativeDecimal(b.grandTotal)
    if (val.gt(highestVal)) {
      highestVal = val
      highestInvoiceInMonth = b
    }
  }

  // Daily trend inside selectedMonth
  const [selY, selM] = selectedMonth.split('-').map(Number)
  const daysInMonth =
    selY && selM ? new Date(Date.UTC(selY, selM, 0)).getUTCDate() : 30
  const dailyMap = new Map<string, { revenue: Decimal; boxes: number; billCount: number }>()
  for (const b of currentMonthBills) {
    const cur = dailyMap.get(b.date) ?? {
      revenue: new Decimal(0),
      boxes: 0,
      billCount: 0,
    }
    cur.revenue = cur.revenue.plus(parseNonNegativeDecimal(b.grandTotal))
    cur.boxes += b.totalBoxes || 0
    cur.billCount += 1
    dailyMap.set(b.date, cur)
  }

  for (const r of tileReturns) {
    if (!r.date.startsWith(selectedMonth)) continue
    const cur = dailyMap.get(r.date) ?? {
      revenue: new Decimal(0),
      boxes: 0,
      billCount: 0,
    }
    cur.revenue = cur.revenue.minus(
      parseNonNegativeDecimal(r.amountReturnedTotal),
    )
    cur.boxes = Math.max(0, cur.boxes - Math.max(0, r.boxesReturned || 0))
    dailyMap.set(r.date, cur)
  }

  const dailyTrendInMonth: DailyTrendPoint[] = []
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${selectedMonth}-${String(d).padStart(2, '0')}`
    const hit = dailyMap.get(iso)
    dailyTrendInMonth.push({
      day: d,
      date: iso,
      revenue: hit ? hit.revenue : new Decimal(0),
      boxes: hit ? hit.boxes : 0,
      billCount: hit ? hit.billCount : 0,
    })
  }

  // Whole year monthly trend (12 months of selectedYear)
  const yearBills = bills.filter((b) => b.date.startsWith(`${selectedYear}-`))
  const yearSummary = summarizePeriod(
    bills,
    tileReturns,
    (d) => d.startsWith(`${selectedYear}-`),
    `${selectedYear}-12-31`,
    selectedYear,
  )
  const monthBuckets: Array<{
    revenue: Decimal
    boxes: number
    billCount: number
  }> = Array.from({ length: 12 }, () => ({
    revenue: new Decimal(0),
    boxes: 0,
    billCount: 0,
  }))

  for (const b of yearBills) {
    const monthNum = Number(b.date.slice(5, 7))
    if (monthNum >= 1 && monthNum <= 12) {
      const bucket = monthBuckets[monthNum - 1]
      const amt = parseNonNegativeDecimal(b.grandTotal)
      bucket.revenue = bucket.revenue.plus(amt)
      bucket.boxes += b.totalBoxes || 0
      bucket.billCount += 1
    }
  }
  for (const r of tileReturns) {
    if (!r.date.startsWith(`${selectedYear}-`)) continue
    const monthNum = Number(r.date.slice(5, 7))
    if (monthNum >= 1 && monthNum <= 12) {
      const bucket = monthBuckets[monthNum - 1]
      bucket.revenue = bucket.revenue.minus(
        parseNonNegativeDecimal(r.amountReturnedTotal),
      )
      bucket.boxes = Math.max(0, bucket.boxes - Math.max(0, r.boxesReturned || 0))
    }
  }

  const yearTotalRevenue = yearSummary.revenue
  const yearTotalBoxes = yearSummary.boxes

  const monthlyTrendInYear: MonthlyTrendPoint[] = monthBuckets.map((b, idx) => ({
    monthIndex: idx,
    monthKey: `${selectedYear}-${String(idx + 1).padStart(2, '0')}`,
    shortLabel: MONTH_SHORT_NAMES[idx],
    revenue: b.revenue,
    boxes: b.boxes,
    billCount: b.billCount,
  }))

  // All-time totals + Tile Design performance + Size breakdown + Payment mode + Villages
  const invById = new Map(inventory.map((i) => [i.id, i]))
  const invByName = new Map(
    inventory.map((i) => [i.name.trim().toLowerCase(), i]),
  )

  const tilePerfMap = new Map<
    string,
    {
      key: string
      inventoryItemId: string | null
      name: string
      size: string
      boxesSold: number
      revenue: Decimal
      billIds: Set<string>
    }
  >()

  const sizeMap = new Map<string, { boxesSold: number; revenue: Decimal }>()
  const paymentMap = new Map<
    PaymentMode,
    { billCount: number; revenue: Decimal }
  >([
    ['Cash', { billCount: 0, revenue: new Decimal(0) }],
    ['UPI', { billCount: 0, revenue: new Decimal(0) }],
    ['Credit / Balance', { billCount: 0, revenue: new Decimal(0) }],
  ])
  const villageMap = new Map<
    string,
    { billCount: number; boxes: number; revenue: Decimal }
  >()

  // Per-inventory sales tracking for Dead / Slow / Velocity
  const invSalesMap = new Map<
    string,
    {
      boxesSoldAllTime: number
      boxesSoldLast30Days: number
      revenueAllTime: Decimal
      lastSoldDate: string | null
    }
  >()
  const cutoff30 = shiftIsoDate(referenceDate, -30)

  let allTimeRevenue = new Decimal(0)
  let allTimeBoxes = 0
  const pendingCreditBills: SavedBill[] = []
  let totalCreditAmount = new Decimal(0)

  for (const bill of bills) {
    const billAmt = parseNonNegativeDecimal(bill.grandTotal)
    allTimeRevenue = allTimeRevenue.plus(billAmt)
    allTimeBoxes += bill.totalBoxes || 0

    // Payment mode (split Credit bills and paymentSplit bills into real Cash/UPI received vs still pending Credit)
    if (bill.paymentSplit) {
      const splitCash = parseNonNegativeDecimal(bill.paymentSplit.cashPaid)
      const splitUpi = parseNonNegativeDecimal(bill.paymentSplit.upiPaid)
      const splitCredit = parseNonNegativeDecimal(bill.paymentSplit.creditBalance)
      const isCredit = bill.paymentMode === 'Credit / Balance' || splitCredit.gt(0)

      if (isCredit) {
        const creditSt = getBillCreditStatus(bill)
        const initialCash = Decimal.min(creditSt.initialPaid, splitCash)
        const initialUpi = Decimal.min(
          Decimal.max(0, creditSt.initialPaid.minus(initialCash)),
          splitUpi,
        )
        if (initialCash.gt(0)) {
          const cashBucket = paymentMap.get('Cash')!
          cashBucket.revenue = cashBucket.revenue.plus(initialCash)
          paymentMap.set('Cash', cashBucket)
        }
        if (initialUpi.gt(0)) {
          const upiBucket = paymentMap.get('UPI')!
          upiBucket.revenue = upiBucket.revenue.plus(initialUpi)
          paymentMap.set('UPI', upiBucket)
        }
        for (const cp of bill.creditPayments ?? []) {
          const cpAmt = parseNonNegativeDecimal(cp.amount)
          if (cpAmt.lte(0)) continue
          const cpBucket = paymentMap.get(cp.mode)!
          cpBucket.revenue = cpBucket.revenue.plus(cpAmt)
          paymentMap.set(cp.mode, cpBucket)
        }
        if (!creditSt.isSettled) {
          pendingCreditBills.push(bill)
          totalCreditAmount = totalCreditAmount.plus(creditSt.pending)
          const crBucket = paymentMap.get('Credit / Balance')!
          crBucket.billCount += 1
          crBucket.revenue = crBucket.revenue.plus(creditSt.pending)
          paymentMap.set('Credit / Balance', crBucket)
        }
      } else if (splitCash.gt(0) || splitUpi.gt(0)) {
        if (splitCash.gt(0)) {
          const cashBucket = paymentMap.get('Cash')!
          cashBucket.billCount += 1
          cashBucket.revenue = cashBucket.revenue.plus(splitCash)
          paymentMap.set('Cash', cashBucket)
        }
        if (splitUpi.gt(0)) {
          const upiBucket = paymentMap.get('UPI')!
          upiBucket.billCount += 1
          upiBucket.revenue = upiBucket.revenue.plus(splitUpi)
          paymentMap.set('UPI', upiBucket)
        }
      } else {
        const pBucket = paymentMap.get(bill.paymentMode) ?? {
          billCount: 0,
          revenue: new Decimal(0),
        }
        pBucket.billCount += 1
        pBucket.revenue = pBucket.revenue.plus(billAmt)
        paymentMap.set(bill.paymentMode, pBucket)
      }
    } else if (bill.paymentMode !== 'Credit / Balance') {
      const pBucket = paymentMap.get(bill.paymentMode) ?? {
        billCount: 0,
        revenue: new Decimal(0),
      }
      pBucket.billCount += 1
      pBucket.revenue = pBucket.revenue.plus(billAmt)
      paymentMap.set(bill.paymentMode, pBucket)
    } else {
      const creditSt = getBillCreditStatus(bill)
      if (creditSt.initialPaid.gt(0)) {
        const initMode = bill.initialPaidMode === 'UPI' ? 'UPI' : 'Cash'
        const initBucket = paymentMap.get(initMode)!
        initBucket.revenue = initBucket.revenue.plus(creditSt.initialPaid)
        paymentMap.set(initMode, initBucket)
      }
      for (const cp of bill.creditPayments ?? []) {
        const cpAmt = parseNonNegativeDecimal(cp.amount)
        if (cpAmt.lte(0)) continue
        const cpBucket = paymentMap.get(cp.mode)!
        cpBucket.revenue = cpBucket.revenue.plus(cpAmt)
        paymentMap.set(cp.mode, cpBucket)
      }
      if (!creditSt.isSettled) {
        pendingCreditBills.push(bill)
        totalCreditAmount = totalCreditAmount.plus(creditSt.pending)
        const crBucket = paymentMap.get('Credit / Balance')!
        crBucket.billCount += 1
        crBucket.revenue = crBucket.revenue.plus(creditSt.pending)
        paymentMap.set('Credit / Balance', crBucket)
      }
    }

    // Village / Site
    const villageName = bill.villageSite.trim() || 'Counter / Local'
    const vBucket = villageMap.get(villageName) ?? {
      billCount: 0,
      boxes: 0,
      revenue: new Decimal(0),
    }
    vBucket.billCount += 1
    vBucket.boxes += bill.totalBoxes || 0
    vBucket.revenue = vBucket.revenue.plus(billAmt)
    villageMap.set(villageName, vBucket)

    let itemsListedSum = new Decimal(0)
    for (const it of bill.items) {
      itemsListedSum = itemsListedSum.plus(parseNonNegativeDecimal(it.lineTotal))
    }
    const itemRevenueScale =
      itemsListedSum.gt(0) && !itemsListedSum.eq(billAmt)
        ? billAmt.div(itemsListedSum)
        : new Decimal(1)

    for (const item of bill.items) {
      const qty = Math.max(0, item.boxes || 0)
      const lineAmt = parseNonNegativeDecimal(item.lineTotal).times(
        itemRevenueScale,
      )
      const designName = item.tileDesignName.trim() || 'Unspecified Item'
      const matchedInv =
        (item.inventoryItemId ? invById.get(item.inventoryItemId) : null) ??
        invByName.get(designName.toLowerCase()) ??
        null

      const perfKey = matchedInv
        ? `inv:${matchedInv.id}`
        : `name:${designName.toLowerCase()}|${item.tileSize}`

      const perf = tilePerfMap.get(perfKey) ?? {
        key: perfKey,
        inventoryItemId: matchedInv?.id ?? item.inventoryItemId ?? null,
        name: matchedInv?.name ?? designName,
        size: item.tileSize || matchedInv?.size || '-',
        itemType: isGeneralHardwareItem(matchedInv, item.tileSize)
          ? ('general' as const)
          : ('tile' as const),
        unitLabel:
          matchedInv?.unitLabel ||
          (isGeneralHardwareItem(matchedInv, item.tileSize) ? 'Qty' : 'Boxes'),
        boxesSold: 0,
        revenue: new Decimal(0),
        billIds: new Set<string>(),
      }
      perf.boxesSold += qty
      perf.revenue = perf.revenue.plus(lineAmt)
      perf.billIds.add(bill.id)
      tilePerfMap.set(perfKey, perf)

      // Size breakdown (tiles only — exclude General / Hardware items)
      if (!isGeneralHardwareItem(matchedInv, item.tileSize)) {
        const sizeKey = item.tileSize || matchedInv?.size || 'Other'
        const sBucket = sizeMap.get(sizeKey) ?? {
          boxesSold: 0,
          revenue: new Decimal(0),
        }
        sBucket.boxesSold += qty
        sBucket.revenue = sBucket.revenue.plus(lineAmt)
        sizeMap.set(sizeKey, sBucket)
      }

      // Inventory health stats
      if (matchedInv) {
        const invStat = invSalesMap.get(matchedInv.id) ?? {
          boxesSoldAllTime: 0,
          boxesSoldLast30Days: 0,
          revenueAllTime: new Decimal(0),
          lastSoldDate: null,
        }
        invStat.boxesSoldAllTime += qty
        if (bill.date >= cutoff30 && bill.date <= referenceDate) {
          invStat.boxesSoldLast30Days += qty
        }
        invStat.revenueAllTime = invStat.revenueAllTime.plus(lineAmt)
        if (!invStat.lastSoldDate || bill.date > invStat.lastSoldDate) {
          invStat.lastSoldDate = bill.date
        }
        invSalesMap.set(matchedInv.id, invStat)
      }
    }
  }

  // Deduct standalone tile returns from Payment Split, Tile Performance, Size Breakdown & Inventory Health
  for (const r of tileReturns) {
    const retQty = Math.max(0, r.boxesReturned || 0)
    const retAmt = parseNonNegativeDecimal(r.amountReturnedTotal)
    const retMode = r.refundMode === 'UPI' ? 'UPI' : 'Cash'
    const pBucket = paymentMap.get(retMode)
    if (pBucket) {
      pBucket.revenue = pBucket.revenue.minus(retAmt)
      paymentMap.set(retMode, pBucket)
    }

    const designName = r.tileDesignName.trim() || 'Unspecified Item'
    const matchedInv =
      (r.inventoryItemId ? invById.get(r.inventoryItemId) : null) ??
      invByName.get(designName.toLowerCase()) ??
      null
    const perfKey = matchedInv
      ? `inv:${matchedInv.id}`
      : `name:${designName.toLowerCase()}|${r.tileSize}`
    const perf = tilePerfMap.get(perfKey)
    if (perf) {
      perf.boxesSold = Math.max(0, perf.boxesSold - retQty)
      perf.revenue = Decimal.max(0, perf.revenue.minus(retAmt))
      tilePerfMap.set(perfKey, perf)
    }

    const sizeKey = r.tileSize || matchedInv?.size || 'Other'
    const sBucket = sizeMap.get(sizeKey)
    if (sBucket) {
      sBucket.boxesSold = Math.max(0, sBucket.boxesSold - retQty)
      sBucket.revenue = Decimal.max(0, sBucket.revenue.minus(retAmt))
      sizeMap.set(sizeKey, sBucket)
    }

    if (matchedInv) {
      const invStat = invSalesMap.get(matchedInv.id)
      if (invStat) {
        invStat.boxesSoldAllTime = Math.max(0, invStat.boxesSoldAllTime - retQty)
        if (r.date >= cutoff30 && r.date <= referenceDate) {
          invStat.boxesSoldLast30Days = Math.max(
            0,
            invStat.boxesSoldLast30Days - retQty,
          )
        }
        invStat.revenueAllTime = Decimal.max(
          0,
          invStat.revenueAllTime.minus(retAmt),
        )
        invSalesMap.set(matchedInv.id, invStat)
      }
    }
  }

  const totalReturnedAllTime = tileReturns.reduce(
    (s, r) => s.plus(parseNonNegativeDecimal(r.amountReturnedTotal)),
    new Decimal(0),
  )
  const totalReturnBoxesAllTime = tileReturns.reduce(
    (s, r) => s + Math.max(0, r.boxesReturned || 0),
    0,
  )
  const netAllTimeRevenue = allTimeRevenue.minus(totalReturnedAllTime)

  const allRows: TilePerformanceRow[] = Array.from(tilePerfMap.values())
    .filter((p) => p.boxesSold > 0 || p.revenue.gt(0))
    .map((p) => ({
      key: p.key,
      inventoryItemId: p.inventoryItemId,
      name: p.name,
      size: p.size,
      itemType: (p as { itemType?: 'tile' | 'general' }).itemType ?? 'tile',
      unitLabel: (p as { unitLabel?: string }).unitLabel ?? 'Boxes',
      boxesSold: p.boxesSold,
      revenue: p.revenue,
      billCount: p.billIds.size,
      currentStock: p.inventoryItemId
        ? (invById.get(p.inventoryItemId)?.boxes ?? null)
        : null,
    }))

  const tileOnlyRows = allRows.filter((r) => r.itemType !== 'general')
  const generalOnlyRows = allRows.filter((r) => r.itemType === 'general')

  const byBoxes = [...tileOnlyRows].sort(
    (a, b) =>
      b.boxesSold - a.boxesSold ||
      b.revenue.comparedTo(a.revenue) ||
      a.name.localeCompare(b.name),
  )
  const byRevenue = [...tileOnlyRows].sort(
    (a, b) =>
      b.revenue.comparedTo(a.revenue) ||
      b.boxesSold - a.boxesSold ||
      a.name.localeCompare(b.name),
  )
  const generalByQty = [...generalOnlyRows].sort(
    (a, b) =>
      b.boxesSold - a.boxesSold ||
      b.revenue.comparedTo(a.revenue) ||
      a.name.localeCompare(b.name),
  )

  const bestSellingDesign = byBoxes[0] ?? null
  const topRevenueDesign = byRevenue[0] ?? null
  const topSellingTiles = byBoxes.slice(0, 6)
  const bestSellingGeneralItem = generalByQty[0] ?? null
  const topSellingGeneralItems = generalByQty.slice(0, 6)

  const sizeBreakdown: SizeSalesRow[] = Array.from(sizeMap.entries())
    .filter(([, s]) => s.boxesSold > 0 || s.revenue.gt(0))
    .map(([size, s]) => ({
      size,
      boxesSold: s.boxesSold,
      revenue: s.revenue,
      sharePct: netAllTimeRevenue.gt(0)
        ? s.revenue.div(netAllTimeRevenue).times(100).toNumber()
        : 0,
    }))
    .sort((a, b) => b.boxesSold - a.boxesSold)

  function classifyAgeSeverity(days: number): StockAgeSeverity {
    if (days > 60) return 'serious'
    if (days > 30) return 'medium'
    return 'none'
  }

  // Inventory health: Dead stock, Slow-moving, Fast reorder alerts
  let totalGodownValue = new Decimal(0)
  const healthRows: InventoryHealthRow[] = inventory.map((item) => {
    const stat = invSalesMap.get(item.id)
    const boxesSoldAllTime = stat?.boxesSoldAllTime ?? 0
    const boxesSoldLast30Days = stat?.boxesSoldLast30Days ?? 0
    const revenueAllTime = stat?.revenueAllTime ?? new Decimal(0)
    const lastSoldDate = stat?.lastSoldDate ?? null
    const daysSinceLastSold = lastSoldDate
      ? diffDaysBetweenIso(lastSoldDate, referenceDate)
      : null
    const lastRestockedAt = (item as ExtendedInventoryItem).lastRestockedAt
    const originIso = (
      lastRestockedAt ??
      item.addedAt ??
      item.updatedAt ??
      referenceDate
    ).slice(0, 10)
    const daysInGodown = diffDaysBetweenIso(originIso, referenceDate)
    const deadIdleDays =
      daysSinceLastSold !== null
        ? lastRestockedAt
          ? Math.min(daysSinceLastSold, daysInGodown)
          : daysSinceLastSold
        : daysInGodown
    const deadSeverity = classifyAgeSeverity(deadIdleDays)
    const turnoverSeverity = classifyAgeSeverity(daysInGodown)
    const rate = parseNonNegativeDecimal(item.defaultRate)
    const stockValue = rate.times(item.boxes)
    totalGodownValue = totalGodownValue.plus(stockValue)

    const denom = boxesSoldAllTime + item.boxes
    const turnoverPct = denom > 0 ? (boxesSoldAllTime / denom) * 100 : 0
    const dailyVelocity = boxesSoldLast30Days / 30
    const daysOfStockLeft =
      dailyVelocity > 0 && item.boxes > 0
        ? Math.floor(item.boxes / dailyVelocity)
        : null

    return {
      item,
      boxesSoldAllTime,
      boxesSoldLast30Days,
      revenueAllTime,
      lastSoldDate,
      daysSinceLastSold,
      daysInGodown,
      deadIdleDays,
      deadSeverity,
      turnoverSeverity,
      stockValue,
      turnoverPct,
      daysOfStockLeft,
    }
  })

  const severityRank = (s: StockAgeSeverity): number =>
    s === 'serious' ? 2 : s === 'medium' ? 1 : 0

  const deadStockItems = healthRows
    .filter(
      (h) =>
        h.item.boxes > 0 &&
        h.deadIdleDays > deadStockDays &&
        h.deadSeverity !== 'none',
    )
    .sort(
      (a, b) =>
        severityRank(b.deadSeverity) - severityRank(a.deadSeverity) ||
        b.stockValue.comparedTo(a.stockValue) ||
        b.item.boxes - a.item.boxes,
    )

  const totalDeadStockValue = deadStockItems.reduce(
    (sum, r) => sum.plus(r.stockValue),
    new Decimal(0),
  )

  const slowMovingItems = healthRows
    .filter(
      (h) =>
        h.item.boxes > 0 &&
        h.boxesSoldAllTime > 0 &&
        h.turnoverPct < 35 &&
        h.daysInGodown > deadStockDays &&
        h.turnoverSeverity !== 'none',
    )
    .sort(
      (a, b) =>
        severityRank(b.turnoverSeverity) - severityRank(a.turnoverSeverity) ||
        a.turnoverPct - b.turnoverPct ||
        b.stockValue.comparedTo(a.stockValue),
    )

  const fastReorderAlerts = healthRows
    .filter(
      (h) =>
        h.item.boxes === 0 ||
        (h.daysOfStockLeft !== null && h.daysOfStockLeft <= 14),
    )
    .sort((a, b) => (a.daysOfStockLeft ?? -1) - (b.daysOfStockLeft ?? -1))

  const paymentBreakdown: PaymentModeRow[] = (
    ['Cash', 'UPI', 'Credit / Balance'] as PaymentMode[]
  ).map((mode) => {
    const p = paymentMap.get(mode)!
    return {
      mode,
      billCount: p.billCount,
      revenue: p.revenue,
      sharePct: netAllTimeRevenue.gt(0)
        ? Decimal.max(0, p.revenue)
            .div(netAllTimeRevenue)
            .times(100)
            .toNumber()
        : 0,
    }
  })

  const topVillages: VillageSalesRow[] = Array.from(villageMap.entries())
    .map(([village, v]) => ({
      village,
      billCount: v.billCount,
      boxes: v.boxes,
      revenue: v.revenue,
    }))
    .sort((a, b) => b.revenue.comparedTo(a.revenue))
    .slice(0, 6)

  const { activeAdvancesHeldTotal, activeAdvancesCount } =
    summarizeActiveAdvances(advanceBookings)
  const { damagedBoxesTotal, damagedCostLossTotal } =
    summarizeStockAdjustments(stockAdjustments)
  const {
    damagedBoxesTotal: monthDamagedBoxes,
    damagedCostLossTotal: monthDamagedCostLoss,
  } = summarizeStockAdjustments(stockAdjustments, selectedMonth)
  const {
    damagedBoxesTotal: yearDamagedBoxes,
    damagedCostLossTotal: yearDamagedCostLoss,
  } = summarizeStockAdjustments(stockAdjustments, `${selectedYear}-`)

  const creditSummary = computeCreditLedger(bills, referenceDate)
  const monthOperations = summarizeMonthOperations(
    employees,
    expenses,
    selectedMonth,
  )
  const monthPureNetInHand = currentMonth.trackedNetProfit
    .minus(monthOperations.totalOverhead)
    .minus(monthDamagedCostLoss)

  const refYear = referenceDate.slice(0, 4)
  const refMonthNum = Number(referenceDate.slice(5, 7)) || 12
  const maxYearMonthNum =
    selectedYear < refYear
      ? 12
      : selectedYear === refYear
        ? refMonthNum
        : 0
  let yearTotalOverhead = new Decimal(0)
  for (let m = 1; m <= 12; m++) {
    const mKey = `${selectedYear}-${String(m).padStart(2, '0')}`
    const hasBillsInMonth = yearBills.some((b) => b.date.startsWith(mKey))
    const hasOneTimeExpInMonth = (expenses as ExtendedExpenseEntry[]).some(
      (ex) =>
        !ex.deletedAt &&
        ex.frequency === 'one-time' &&
        ex.date.startsWith(mKey),
    )
    if (m <= maxYearMonthNum || hasBillsInMonth || hasOneTimeExpInMonth) {
      const mOps = summarizeMonthOperations(employees, expenses, mKey)
      yearTotalOverhead = yearTotalOverhead.plus(mOps.totalOverhead)
    }
  }
  const yearPureNetInHand = yearSummary.trackedNetProfit
    .minus(yearTotalOverhead)
    .minus(yearDamagedCostLoss)

  let totalOutstandingLockedMargin = new Decimal(0)
  let outstandingLockedMarginBillCount = 0
  for (const b of bills) {
    const creditSt = getBillCreditStatus(b)
    if (!creditSt.isCreditBill) continue
    const net = parseSignedDecimal(b.netProfit)
    const cost = parseSignedDecimal(b.totalFactoryCost)
    if (net === null || cost === null || cost.lte(0) || net.lte(0)) continue
    const realized = Decimal.min(net, creditSt.totalPaid)
    const locked = Decimal.max(0, net.minus(realized))
    if (locked.gt(0)) {
      totalOutstandingLockedMargin = totalOutstandingLockedMargin.plus(locked)
      outstandingLockedMarginBillCount += 1
    }
  }

  return {
    referenceDate,
    yesterdayDate,
    selectedMonth,
    previousMonth,
    selectedYear,
    availableYears,
    availableMonths,
    today,
    yesterday,
    revenueDeltaVsYesterday,
    revenuePctVsYesterday,
    currentMonth,
    previousMonthMetrics,
    revenueDeltaVsPrevMonth,
    revenuePctVsPrevMonth,
    dailyTrendInMonth,
    highestInvoiceInMonth,
    yearTotalRevenue,
    yearCollectedAmount: yearSummary.collectedAmount,
    yearTotalBoxes,
    yearTotalBills: yearBills.length,
    yearReturnsBoxes: yearSummary.returnsBoxes,
    yearReturnsRefunded: yearSummary.returnsRefunded,
    yearTrackedNetProfit: yearSummary.trackedNetProfit,
    yearCostedRevenue: yearSummary.costedRevenue,
    yearUncostedRevenue: yearSummary.uncostedRevenue,
    yearTrackedNetProfitPct: yearSummary.trackedNetProfitPct,
    yearProfitTrackedBills: yearSummary.profitTrackedBills,
    monthlyTrendInYear,
    allTimeRevenue: netAllTimeRevenue,
    allTimeBoxes: Math.max(0, allTimeBoxes - totalReturnBoxesAllTime),
    allTimeBills: bills.length,
    bestSellingDesign,
    topRevenueDesign,
    topSellingTiles,
    bestSellingGeneralItem,
    topSellingGeneralItems,
    sizeBreakdown,
    deadStockItems,
    slowMovingItems,
    fastReorderAlerts,
    totalGodownValue,
    totalDeadStockValue,
    paymentBreakdown,
    pendingCreditBills,
    totalCreditAmount,
    totalCreditsGiven: creditSummary.totalCreditsGiven,
    totalCreditRecovered: creditSummary.totalCreditRecovered,
    totalOutstandingLockedMargin,
    outstandingLockedMarginBillCount,
    creditBillCount: creditSummary.creditBillCount,
    creditLedger: creditSummary.creditLedger,
    creditRemindersDue: creditSummary.creditRemindersDue,
    monthOperations,
    monthPureNetInHand,
    yearTotalOverhead,
    yearPureNetInHand,
    topVillages,
    activeAdvancesHeldTotal,
    activeAdvancesCount,
    damagedBoxesTotal,
    damagedCostLossTotal,
    monthDamagedBoxes,
    monthDamagedCostLoss,
    yearDamagedBoxes,
    yearDamagedCostLoss,
  }
}
