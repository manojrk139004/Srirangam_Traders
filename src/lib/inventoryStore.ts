import Decimal from 'decimal.js'
import {
  type EstimateSummary,
  parseNonNegativeDecimal,
} from './tileCalculator'
import {
  type BathroomCalculation,
  type BathroomState,
  LAYER_ORDER,
  TILE_LAYERS,
} from './bathroomCalculator'

export type TileCategory =
  | 'Floor'
  | 'Wall - Dark'
  | 'Wall - Light'
  | 'Wall - HL/Design'
  | 'Wall - Top'
  | 'Parking'
  | 'Sanitary / Fittings'
  | 'General / Hardware'

export const TILE_CATEGORIES: TileCategory[] = [
  'Floor',
  'Wall - Dark',
  'Wall - Light',
  'Wall - HL/Design',
  'Wall - Top',
  'Parking',
  'Sanitary / Fittings',
  'General / Hardware',
]

export const STANDARD_TILE_SIZES = [
  '2 × 4 ft',
  '2 × 2 ft',
  '1 × 1.5 ft',
  '16 × 16 in',
  '1 × 1 ft',
] as const

export const GENERAL_UNIT_OPTIONS = [
  'Piece',
  'Bag',
  'Bottle',
  'Pack',
  'Set',
  'Kg',
  'Litre',
  'Box',
] as const

export interface InventoryItem {
  id: string
  name: string
  size: string
  category: TileCategory
  boxes: number
  factoryRate?: string
  defaultRate: string
  updatedAt: string
  addedAt?: string
  itemType?: 'tile' | 'general'
  unitLabel?: string
  weight?: string
}

export interface ProfitThresholdTier {
  id: string
  minBillAmount: number
  minProfitPct: number
}

export type StockLevelFilter =
  | 'all'
  | 'out'
  | 'low'
  | 'medium'
  | 'high'
  | 'bulk'

export type CustomBoxOperator = 'none' | 'lt' | 'gt'

export interface InventoryFilterOptions {
  level: StockLevelFilter
  customOp: CustomBoxOperator
  customThreshold: string
  searchQuery: string
  sizeFilter: string
}

export type PaymentMode = 'Cash' | 'UPI' | 'Credit / Balance'

export interface PaymentSplit {
  cashPaid: string
  upiPaid: string
  creditBalance: string
}

export interface AdvanceBookingItem {
  id: string
  inventoryItemId: string | null
  tileDesignName: string
  tileSize: string
  boxes: number
  ratePerBox: string
  lineTotal: string
}

export type AdvanceBookingStatus =
  | 'active'
  | 'converted'
  | 'expired_released'
  | 'cancelled'

export interface AdvanceBooking {
  id: string
  customerName: string
  customerPhone?: string
  villageSite: string
  items: AdvanceBookingItem[]
  subtotal: string
  advanceAmount: string
  paymentSplit: PaymentSplit
  holdDays: number
  bookedDate: string
  expiresAt: string
  status: AdvanceBookingStatus
  finalBillId?: string
  createdAt: string
  createdByUid: string
}

export type StockAdjustmentReason =
  | 'Unloading'
  | 'Godown Handling'
  | 'Cracked'

export interface StockAdjustment {
  id: string
  date: string
  inventoryItemId: string
  tileDesignName: string
  tileSize: string
  damagedBoxes: number
  reason: StockAdjustmentReason
  factoryCostLoss: string
  costPendingOwnerReview?: boolean
  createdAt: string
  createdByUid: string
}

export interface AuditLogEntry {
  id: string
  action: string
  entityType: string
  entityId: string
  details: string
  performedByUid: string
  createdAt: string
}

export interface ReturnedExchangeItem {
  id?: string
  inventoryItemId: string | null
  tileDesignName: string
  tileSize: string
  boxesReturned: number
  ratePerBox: string
  lineTotal: string
}

export interface CreditPaymentEntry {
  id: string
  date: string
  amount: string
  mode: 'Cash' | 'UPI'
  note?: string
  createdAt: string
}

export interface BillReturnEntry {
  id: string
  date: string
  boxesReturned: number
  amountAdjusted: string
  refundDue: string
  createdAt: string
}

export interface TileReturnRecord {
  id: string
  date: string
  inventoryItemId: string | null
  tileDesignName: string
  tileSize: string
  boxesReturned: number
  amountReturnedTotal: string
  returnedPerBox: string
  normalSellingRate: string
  factoryRate: string
  handlingRetainedTotal: string
  handlingRetainedPerBox: string
  reason: string
  refundMode: 'Cash' | 'UPI'
  linkedBillId?: string
  linkedBillItemId?: string
  overrideReason?: string
  createdAt: string
}

export interface EmployeeHikeEntry {
  id: string
  date: string
  previousSalary: string
  newSalary: string
  note?: string
}

export interface EmployeeSalaryHistoryEntry {
  monthlySalary: string
  effectiveFrom: string
  note?: string
}

export interface EmployeeProfile {
  id: string
  name: string
  role: string
  joiningDate: string
  monthlySalary: string
  defaultWorkingDays: number
  daysWorkedByMonth?: Record<string, number>
  hikeCount: number
  hikeHistory: EmployeeHikeEntry[]
  salaryHistory?: EmployeeSalaryHistoryEntry[]
  isActive: boolean
  deactivatedAt?: string
  createdAt: string
}

export type ExpenseCategory =
  | 'Shop Rent'
  | 'Godown Rent'
  | 'Electricity'
  | 'EMI'
  | 'Miscellaneous'

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Shop Rent',
  'Godown Rent',
  'Electricity',
  'EMI',
  'Miscellaneous',
]

export type ExpenseFrequency = 'monthly' | 'one-time'

export interface ExpenseEntry {
  id: string
  title: string
  category: ExpenseCategory
  amount: string
  frequency: ExpenseFrequency
  date: string
  effectiveFrom?: string
  effectiveTo?: string
  deletedAt?: string
  note?: string
  createdAt: string
}

export interface CustomerRecord {
  id: string
  name: string
  phone: string
  villageSite?: string
  advanceBalance: string
  updatedAt: string
}

export interface QuarantinedRecord {
  id: string
  collection: string
  reason: string
  raw: unknown
  quarantinedAt: string
}

export interface FullShopBackup {
  version: 1
  exportedAt: string
  checksum?: string
  inventory: InventoryItem[]
  bills: SavedBill[]
  nextInvoiceSerial: number
  profitTiers: ProfitThresholdTier[]
  tileReturns?: TileReturnRecord[]
  employees?: EmployeeProfile[]
  expenses?: ExpenseEntry[]
  customers?: CustomerRecord[]
  customTileSpecs?: unknown[]
  rooms?: unknown[]
  billDraft?: unknown
}

export interface BillLineItem {
  id: string
  label: string
  tileSize: string
  boxes: number
  inventoryItemId: string | null
  tileDesignQuery: string
  ratePerBox: string
  isManual?: boolean
}

export interface SavedBill {
  id: string
  invoiceNumber: string
  date: string
  customerName: string
  customerPhone: string
  villageSite: string
  paymentMode: PaymentMode
  billType?: 'standard' | 'exchange' | 'advance_converted'
  paymentSplit?: PaymentSplit
  customerId?: string
  returnedItems?: ReturnedExchangeItem[]
  returnCreditTotal?: string
  newItemsTotal?: string
  netPayable?: string
  linkedAdvanceId?: string
  excessAdvanceAmount?: string
  smsSent?: boolean
  smsStatus?: 'pending' | 'sent' | 'skipped_no_phone'
  smsSentAt?: string | null
  smsSkippedReason?: string
  smsTextPreview?: string
  createdByUid?: string
  items: Array<{
    id?: string
    label: string
    tileSize: string
    tileDesignName: string
    boxes: number
    soldBoxes?: number
    returnedBoxes?: number
    ratePerBox: string
    lineTotal: string
    inventoryItemId: string | null
  }>
  totalBoxes: number
  subtotalBeforeDiscount?: string
  discountAmount?: string
  grandTotal: string
  amountPaidInitial?: string
  initialPaidMode?: 'Cash' | 'UPI'
  creditPayments?: CreditPaymentEntry[]
  lastReminderDate?: string
  returns?: BillReturnEntry[]
  totalFactoryCost?: string
  netProfit?: string
  netProfitPct?: string
  createdAt: string
}

export type BillRecord = SavedBill

export const INVENTORY_STORAGE_KEY = 'sri_rangam_traders_inventory_v1'
export const BILLS_STORAGE_KEY = 'sri_rangam_traders_bills_v1'
export const INVOICE_SEQ_STORAGE_KEY = 'sri_rangam_traders_invoice_seq_v1'
export const PROFIT_TIERS_STORAGE_KEY = 'sri_rangam_traders_profit_tiers_v1'
export const TILE_RETURNS_STORAGE_KEY = 'sri_rangam_traders_returns_v1'
export const EMPLOYEES_STORAGE_KEY = 'sri_rangam_traders_employees_v1'
export const EXPENSES_STORAGE_KEY = 'sri_rangam_traders_expenses_v1'
export const CUSTOMERS_STORAGE_KEY = 'sri_rangam_traders_customers_v1'
export const QUARANTINE_STORAGE_KEY = 'sri_rangam_traders_quarantine_v1'

export function generateId(prefix = ''): string {
  const uuid =
    typeof globalThis !== 'undefined' &&
    globalThis.crypto &&
    typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`
  return prefix ? `${prefix}-${uuid}` : uuid
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

export function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const dt = new Date(Date.UTC(year, month - 1, day))
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  )
}

function isIsoDateString(value: unknown): value is string {
  return isValidIsoDate(value)
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function toNumericString(value: unknown): string | null {
  const numeric = toFiniteNumber(value)
  if (numeric === null) return null
  return typeof value === 'string' ? value.trim() : String(numeric)
}

function safeIsoDate(value: unknown, fallback: string): string {
  if (typeof value === 'string' && value.trim()) {
    const timestamp = Date.parse(value)
    if (Number.isFinite(timestamp)) {
      return new Date(timestamp).toISOString()
    }
  }
  return fallback
}

function normalizeCreditPayment(
  raw: unknown,
  fallbackId: string,
): CreditPaymentEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const cp = raw as Record<string, unknown>
  const amount = toNumericString(cp.amount)
  if (!isValidIsoDate(cp.date) || amount === null) {
    return null
  }
  if (cp.mode !== 'Cash' && cp.mode !== 'UPI') return null
  const now = new Date().toISOString()
  return {
    id: isNonEmptyString(cp.id) ? cp.id : fallbackId,
    date: cp.date.trim(),
    amount,
    mode: cp.mode,
    note: typeof cp.note === 'string' ? cp.note : undefined,
    createdAt:
      typeof cp.createdAt === 'string' && cp.createdAt.trim()
        ? cp.createdAt
        : safeIsoDate(cp.date, now),
  }
}

function normalizeBillReturn(raw: unknown): BillReturnEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isNonEmptyString(r.id) || !isIsoDateString(r.date)) return null
  const boxesReturned = toFiniteNumber(r.boxesReturned)
  if (boxesReturned === null || boxesReturned < 0) return null
  return {
    id: r.id,
    date: r.date,
    boxesReturned,
    amountAdjusted: toNumericString(r.amountAdjusted) ?? '0.00',
    refundDue: toNumericString(r.refundDue) ?? '0.00',
    createdAt:
      typeof r.createdAt === 'string' && r.createdAt.trim()
        ? r.createdAt
        : safeIsoDate(r.date, new Date().toISOString()),
  }
}

function normalizeTileReturn(raw: unknown): TileReturnRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!isNonEmptyString(r.id) || !isIsoDateString(r.date)) return null
  const boxesReturned = toFiniteNumber(r.boxesReturned)
  const handlingRetainedTotal = toNumericString(r.handlingRetainedTotal)
  if (
    boxesReturned === null ||
    boxesReturned < 0 ||
    handlingRetainedTotal === null
  ) {
    return null
  }
  return {
    id: r.id,
    date: r.date,
    inventoryItemId:
      typeof r.inventoryItemId === 'string' ? r.inventoryItemId : null,
    tileDesignName:
      typeof r.tileDesignName === 'string' ? r.tileDesignName : 'Tile',
    tileSize: typeof r.tileSize === 'string' ? r.tileSize : '-',
    boxesReturned,
    amountReturnedTotal: toNumericString(r.amountReturnedTotal) ?? '0.00',
    returnedPerBox: toNumericString(r.returnedPerBox) ?? '0.00',
    normalSellingRate: toNumericString(r.normalSellingRate) ?? '0.00',
    factoryRate: toNumericString(r.factoryRate) ?? '0.00',
    handlingRetainedTotal,
    handlingRetainedPerBox:
      toNumericString(r.handlingRetainedPerBox) ?? '0.00',
    reason: typeof r.reason === 'string' ? r.reason : '',
    refundMode: r.refundMode === 'UPI' ? 'UPI' : 'Cash',
    linkedBillId: isNonEmptyString(r.linkedBillId) ? r.linkedBillId : undefined,
    linkedBillItemId: isNonEmptyString(r.linkedBillItemId)
      ? r.linkedBillItemId
      : undefined,
    overrideReason: isNonEmptyString(r.overrideReason)
      ? r.overrideReason
      : undefined,
    createdAt:
      typeof r.createdAt === 'string' && r.createdAt.trim()
        ? r.createdAt
        : safeIsoDate(r.date, new Date().toISOString()),
  }
}

function normalizeEmployeeHike(raw: unknown): EmployeeHikeEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const h = raw as Record<string, unknown>
  if (!isNonEmptyString(h.id) || typeof h.date !== 'string') return null
  const previousSalary = toNumericString(h.previousSalary)
  const newSalary = toNumericString(h.newSalary)
  if (previousSalary === null || newSalary === null) return null
  return {
    id: h.id,
    date: h.date,
    previousSalary,
    newSalary,
    note: typeof h.note === 'string' ? h.note : undefined,
  }
}

function normalizeEmployee(raw: unknown): EmployeeProfile | null {
  if (!raw || typeof raw !== 'object') return null
  const e = raw as Record<string, unknown>
  if (!isNonEmptyString(e.id) || !isNonEmptyString(e.name)) return null
  if (!isNonEmptyString(e.joiningDate)) return null
  const monthlySalary = toNumericString(e.monthlySalary)
  if (monthlySalary === null) return null

  const hikeHistory = Array.isArray(e.hikeHistory)
    ? e.hikeHistory
        .map((h) => normalizeEmployeeHike(h))
        .filter((h): h is EmployeeHikeEntry => h !== null)
    : []

  let daysWorkedByMonth: Record<string, number> | undefined
  if (
    e.daysWorkedByMonth &&
    typeof e.daysWorkedByMonth === 'object' &&
    !Array.isArray(e.daysWorkedByMonth)
  ) {
    const entries = Object.entries(
      e.daysWorkedByMonth as Record<string, unknown>,
    )
      .map(([month, value]) => [month, toFiniteNumber(value)] as const)
      .filter((entry): entry is readonly [string, number] => entry[1] !== null)
    if (entries.length > 0) {
      daysWorkedByMonth = Object.fromEntries(entries)
    }
  }

  const defaultWorkingDays = toFiniteNumber(e.defaultWorkingDays)
  const hikeCount = toFiniteNumber(e.hikeCount)

  const salaryHistory = Array.isArray(e.salaryHistory)
    ? e.salaryHistory
        .filter(
          (s): s is Record<string, unknown> =>
            Boolean(s && typeof s === 'object'),
        )
        .map((s): EmployeeSalaryHistoryEntry | null => {
          const sal = toNumericString(s.monthlySalary)
          if (sal === null || !isValidIsoDate(s.effectiveFrom)) return null
          return {
            monthlySalary: sal,
            effectiveFrom: s.effectiveFrom.trim(),
            note: typeof s.note === 'string' ? s.note : undefined,
          }
        })
        .filter((s): s is EmployeeSalaryHistoryEntry => s !== null)
    : undefined

  return {
    id: e.id,
    name: e.name,
    role: typeof e.role === 'string' ? e.role : '',
    joiningDate: e.joiningDate,
    monthlySalary,
    defaultWorkingDays:
      defaultWorkingDays === null
        ? 30
        : Math.max(0, Math.min(31, Math.floor(defaultWorkingDays))),
    daysWorkedByMonth,
    hikeCount:
      hikeCount === null
        ? hikeHistory.length
        : Math.max(0, Math.floor(hikeCount)),
    hikeHistory,
    salaryHistory,
    isActive: typeof e.isActive === 'boolean' ? e.isActive : true,
    deactivatedAt: isValidIsoDate(e.deactivatedAt) ? e.deactivatedAt : undefined,
    createdAt:
      typeof e.createdAt === 'string' && e.createdAt.trim()
        ? e.createdAt
        : `${e.joiningDate}T10:00:00.000Z`,
  }
}

function normalizeExpense(raw: unknown): ExpenseEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const ex = raw as Record<string, unknown>
  if (!isNonEmptyString(ex.id) || !isNonEmptyString(ex.title)) return null
  if (!isIsoDateString(ex.date)) return null
  const amount = toNumericString(ex.amount)
  if (amount === null) return null
  if (ex.frequency !== 'monthly' && ex.frequency !== 'one-time') return null
  const category = EXPENSE_CATEGORIES.includes(ex.category as ExpenseCategory)
    ? (ex.category as ExpenseCategory)
    : 'Miscellaneous'
  return {
    id: ex.id,
    title: ex.title,
    category,
    amount,
    frequency: ex.frequency,
    date: ex.date,
    effectiveFrom: isValidIsoDate(ex.effectiveFrom)
      ? ex.effectiveFrom
      : undefined,
    effectiveTo: isValidIsoDate(ex.effectiveTo) ? ex.effectiveTo : undefined,
    deletedAt:
      typeof ex.deletedAt === 'string' && ex.deletedAt.trim()
        ? ex.deletedAt
        : undefined,
    note: typeof ex.note === 'string' ? ex.note : undefined,
    createdAt:
      typeof ex.createdAt === 'string' && ex.createdAt.trim()
        ? ex.createdAt
        : `${ex.date}T10:00:00.000Z`,
  }
}

function normalizeCustomerRecord(raw: unknown): CustomerRecord | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Record<string, unknown>
  if (!isNonEmptyString(c.id) || !isNonEmptyString(c.name)) return null
  const adv = toNumericString(c.advanceBalance ?? '0')
  if (adv === null) return null
  return {
    id: c.id,
    name: c.name.trim(),
    phone: typeof c.phone === 'string' ? c.phone : '',
    villageSite: typeof c.villageSite === 'string' ? c.villageSite : undefined,
    advanceBalance: adv,
    updatedAt:
      typeof c.updatedAt === 'string' && c.updatedAt.trim()
        ? c.updatedAt
        : new Date().toISOString(),
  }
}

function normalizeSavedBill(raw: unknown): SavedBill | null {
  if (!raw || typeof raw !== 'object') return null
  const b = raw as Record<string, unknown>
  if (!isNonEmptyString(b.id) || !isIsoDateString(b.date)) return null
  if (!Array.isArray(b.items)) return null

  const mode: PaymentMode =
    b.paymentMode === 'UPI' || b.paymentMode === 'Credit / Balance'
      ? b.paymentMode
      : 'Cash'
  const items: SavedBill['items'] = b.items
    .filter(
      (it): it is Record<string, unknown> =>
        Boolean(it && typeof it === 'object'),
    )
    .map((it) => ({
      id: isNonEmptyString(it.id) ? it.id : undefined,
      label: typeof it.label === 'string' ? it.label : 'Item',
      tileSize: typeof it.tileSize === 'string' ? it.tileSize : '-',
      tileDesignName:
        typeof it.tileDesignName === 'string' ? it.tileDesignName : 'Tile',
      boxes: Math.max(0, Math.floor(Number(it.boxes) || 0)),
      soldBoxes:
        toFiniteNumber(it.soldBoxes) !== null
          ? Math.max(0, Math.floor(Number(it.soldBoxes)))
          : undefined,
      returnedBoxes:
        toFiniteNumber(it.returnedBoxes) !== null
          ? Math.max(0, Math.floor(Number(it.returnedBoxes)))
          : undefined,
      ratePerBox:
        typeof it.ratePerBox === 'string' || typeof it.ratePerBox === 'number'
          ? String(it.ratePerBox)
          : '0.00',
      lineTotal:
        typeof it.lineTotal === 'string' || typeof it.lineTotal === 'number'
          ? String(it.lineTotal)
          : '0.00',
      inventoryItemId:
        typeof it.inventoryItemId === 'string' ? it.inventoryItemId : null,
    }))

  const creditPayments = Array.isArray(b.creditPayments)
    ? b.creditPayments
        .map((cp, index) =>
          normalizeCreditPayment(cp, `${b.id}-credit-${index}`),
        )
        .filter((cp): cp is CreditPaymentEntry => cp !== null)
    : undefined

  const returns = Array.isArray(b.returns)
    ? b.returns
        .map((r) => normalizeBillReturn(r))
        .filter((r): r is BillReturnEntry => r !== null)
    : undefined

  const billType: SavedBill['billType'] =
    b.billType === 'standard' ||
    b.billType === 'exchange' ||
    b.billType === 'advance_converted'
      ? b.billType
      : undefined

  let paymentSplit: PaymentSplit | undefined
  if (b.paymentSplit && typeof b.paymentSplit === 'object') {
    const ps = b.paymentSplit as Record<string, unknown>
    paymentSplit = {
      cashPaid: toNumericString(ps.cashPaid) ?? '0.00',
      upiPaid: toNumericString(ps.upiPaid) ?? '0.00',
      creditBalance: toNumericString(ps.creditBalance) ?? '0.00',
    }
  }

  const returnedItems: ReturnedExchangeItem[] | undefined = Array.isArray(
    b.returnedItems,
  )
    ? b.returnedItems
        .filter(
          (it): it is Record<string, unknown> =>
            Boolean(it && typeof it === 'object'),
        )
        .map((it) => ({
          id: isNonEmptyString(it.id) ? it.id : undefined,
          inventoryItemId:
            typeof it.inventoryItemId === 'string' ? it.inventoryItemId : null,
          tileDesignName:
            typeof it.tileDesignName === 'string' ? it.tileDesignName : 'Tile',
          tileSize: typeof it.tileSize === 'string' ? it.tileSize : '-',
          boxesReturned: Math.max(
            0,
            Math.floor(Number(it.boxesReturned) || 0),
          ),
          ratePerBox: toNumericString(it.ratePerBox) ?? '0.00',
          lineTotal: toNumericString(it.lineTotal) ?? '0.00',
        }))
    : undefined

  const smsStatus: SavedBill['smsStatus'] =
    b.smsStatus === 'pending' ||
    b.smsStatus === 'sent' ||
    b.smsStatus === 'skipped_no_phone'
      ? b.smsStatus
      : undefined

  return {
    id: b.id,
    invoiceNumber:
      typeof b.invoiceNumber === 'string' ? b.invoiceNumber : '',
    date: b.date,
    customerName:
      typeof b.customerName === 'string' && b.customerName.trim()
        ? b.customerName
        : 'Walk-in Customer',
    customerPhone: typeof b.customerPhone === 'string' ? b.customerPhone : '',
    villageSite: typeof b.villageSite === 'string' ? b.villageSite : '',
    paymentMode: mode,
    ...(billType ? { billType } : {}),
    ...(paymentSplit ? { paymentSplit } : {}),
    ...(isNonEmptyString(b.customerId) ? { customerId: b.customerId } : {}),
    ...(returnedItems ? { returnedItems } : {}),
    ...(typeof b.returnCreditTotal === 'string'
      ? { returnCreditTotal: b.returnCreditTotal }
      : toNumericString(b.returnCreditTotal) !== null
        ? { returnCreditTotal: toNumericString(b.returnCreditTotal)! }
        : {}),
    ...(typeof b.newItemsTotal === 'string'
      ? { newItemsTotal: b.newItemsTotal }
      : toNumericString(b.newItemsTotal) !== null
        ? { newItemsTotal: toNumericString(b.newItemsTotal)! }
        : {}),
    ...(typeof b.netPayable === 'string'
      ? { netPayable: b.netPayable }
      : toNumericString(b.netPayable) !== null
        ? { netPayable: toNumericString(b.netPayable)! }
        : {}),
    ...(isNonEmptyString(b.linkedAdvanceId)
      ? { linkedAdvanceId: b.linkedAdvanceId }
      : {}),
    ...(typeof b.excessAdvanceAmount === 'string'
      ? { excessAdvanceAmount: b.excessAdvanceAmount }
      : toNumericString(b.excessAdvanceAmount) !== null
        ? { excessAdvanceAmount: toNumericString(b.excessAdvanceAmount)! }
        : {}),
    ...(typeof b.smsSent === 'boolean' ? { smsSent: b.smsSent } : {}),
    ...(smsStatus ? { smsStatus } : {}),
    ...(b.smsSentAt === null || typeof b.smsSentAt === 'string'
      ? { smsSentAt: b.smsSentAt }
      : {}),
    ...(typeof b.smsSkippedReason === 'string'
      ? { smsSkippedReason: b.smsSkippedReason }
      : {}),
    ...(typeof b.smsTextPreview === 'string'
      ? { smsTextPreview: b.smsTextPreview }
      : {}),
    ...(isNonEmptyString(b.createdByUid)
      ? { createdByUid: b.createdByUid }
      : {}),
    items,
    totalBoxes: Math.max(
      0,
      Math.floor(
        Number(b.totalBoxes) || items.reduce((s, x) => s + x.boxes, 0),
      ),
    ),
    subtotalBeforeDiscount:
      typeof b.subtotalBeforeDiscount === 'string'
        ? b.subtotalBeforeDiscount
        : undefined,
    discountAmount:
      typeof b.discountAmount === 'string' ? b.discountAmount : undefined,
    grandTotal:
      typeof b.grandTotal === 'string'
        ? b.grandTotal
        : (toNumericString(b.grandTotal) ?? '0.00'),
    amountPaidInitial:
      typeof b.amountPaidInitial === 'string'
        ? b.amountPaidInitial
        : typeof b.amountPaidInitial === 'number' &&
            Number.isFinite(b.amountPaidInitial)
          ? b.amountPaidInitial.toFixed(2)
          : undefined,
    initialPaidMode:
      b.initialPaidMode === 'UPI'
        ? 'UPI'
        : b.initialPaidMode === 'Cash'
          ? 'Cash'
          : undefined,
    creditPayments,
    lastReminderDate:
      typeof b.lastReminderDate === 'string' ? b.lastReminderDate : undefined,
    returns,
    totalFactoryCost:
      typeof b.totalFactoryCost === 'string' ? b.totalFactoryCost : undefined,
    netProfit: typeof b.netProfit === 'string' ? b.netProfit : undefined,
    netProfitPct:
      typeof b.netProfitPct === 'string' ? b.netProfitPct : undefined,
    createdAt:
      typeof b.createdAt === 'string'
        ? b.createdAt
        : `${b.date}T10:00:00.000Z`,
  }
}

export function loadEmployees(): EmployeeProfile[] {
  try {
    const raw = window.localStorage.getItem(EMPLOYEES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed
          .map((e) => normalizeEmployee(e))
          .filter((e): e is EmployeeProfile => e !== null)
      : []
  } catch {
    return []
  }
}

export function saveEmployees(employees: EmployeeProfile[]): void {
  try {
    window.localStorage.setItem(EMPLOYEES_STORAGE_KEY, JSON.stringify(employees))
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadExpenses(): ExpenseEntry[] {
  try {
    const raw = window.localStorage.getItem(EXPENSES_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed
          .map((ex) => normalizeExpense(ex))
          .filter((ex): ex is ExpenseEntry => ex !== null)
      : []
  } catch {
    return []
  }
}

export function saveExpenses(expenses: ExpenseEntry[]): void {
  try {
    window.localStorage.setItem(EXPENSES_STORAGE_KEY, JSON.stringify(expenses))
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadTileReturns(): TileReturnRecord[] {
  try {
    const raw = window.localStorage.getItem(TILE_RETURNS_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed
          .map((r) => normalizeTileReturn(r))
          .filter((r): r is TileReturnRecord => r !== null)
      : []
  } catch {
    return []
  }
}

export function saveTileReturns(returns: TileReturnRecord[]): void {
  try {
    window.localStorage.setItem(
      TILE_RETURNS_STORAGE_KEY,
      JSON.stringify(returns),
    )
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function createDefaultProfitTiers(): ProfitThresholdTier[] {
  return [
    { id: 'tier-10k', minBillAmount: 0, minProfitPct: 15 },
    { id: 'tier-25k', minBillAmount: 25000, minProfitPct: 13 },
    { id: 'tier-35k', minBillAmount: 35000, minProfitPct: 10 },
  ]
}

export function loadProfitTiers(): ProfitThresholdTier[] {
  try {
    const raw = window.localStorage.getItem(PROFIT_TIERS_STORAGE_KEY)
    if (!raw) return createDefaultProfitTiers()
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return createDefaultProfitTiers()
    }
    const valid = parsed.filter(
      (t): t is ProfitThresholdTier =>
        t &&
        typeof t === 'object' &&
        typeof t.id === 'string' &&
        Number.isFinite(Number(t.minBillAmount)) &&
        Number.isFinite(Number(t.minProfitPct)),
    )
    return valid.length > 0
      ? valid.map((t) => ({
          id: t.id,
          minBillAmount: Math.max(0, Number(t.minBillAmount)),
          minProfitPct: Math.max(0, Math.min(99, Number(t.minProfitPct))),
        }))
      : createDefaultProfitTiers()
  } catch {
    return createDefaultProfitTiers()
  }
}

export function saveProfitTiers(tiers: ProfitThresholdTier[]): void {
  try {
    window.localStorage.setItem(PROFIT_TIERS_STORAGE_KEY, JSON.stringify(tiers))
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function formatAutoInvoiceNumber(
  isoDate: string,
  serialNumber: number,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim())
  const seq = Math.max(1, Math.floor(serialNumber) || 1)
  if (match) {
    const [, yyyy, mm, dd] = match
    return `${dd}-${mm}-${yyyy}-${seq}`
  }
  const now = new Date()
  const dd = String(now.getDate()).padStart(2, '0')
  const mm = String(now.getMonth() + 1).padStart(2, '0')
  const yyyy = now.getFullYear()
  return `${dd}-${mm}-${yyyy}-${seq}`
}

export function loadNextInvoiceSerial(): number {
  try {
    const raw = window.localStorage.getItem(INVOICE_SEQ_STORAGE_KEY)
    if (!raw) return 1
    const parsed = Number(raw)
    return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1
  } catch {
    return 1
  }
}

export function saveNextInvoiceSerial(nextSerial: number): void {
  try {
    window.localStorage.setItem(
      INVOICE_SEQ_STORAGE_KEY,
      String(Math.max(1, Math.floor(nextSerial) || 1)),
    )
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function createInitialSampleInventory(): InventoryItem[] {
  const now = new Date().toISOString()
  return [
    {
      id: 'inv-armani-grey',
      name: 'Armani Grey Glossy',
      size: '2 × 4 ft',
      category: 'Floor',
      boxes: 42,
      factoryRate: '560',
      defaultRate: '720',
      updatedAt: now,
    },
    {
      id: 'inv-alabaster-white',
      name: 'Alabaster White',
      size: '2 × 4 ft',
      category: 'Floor',
      boxes: 115,
      factoryRate: '530',
      defaultRate: '680',
      updatedAt: now,
    },
    {
      id: 'inv-statuario-gold',
      name: 'Statuario Gold',
      size: '2 × 4 ft',
      category: 'Floor',
      boxes: 14,
      factoryRate: '600',
      defaultRate: '780',
      updatedAt: now,
    },
    {
      id: 'inv-carrara-ivory',
      name: 'Carrara Ivory Matt',
      size: '2 × 2 ft',
      category: 'Floor',
      boxes: 28,
      factoryRate: '440',
      defaultRate: '560',
      updatedAt: now,
    },
    {
      id: 'inv-teak-wood',
      name: 'Teak Wood Plank',
      size: '2 × 2 ft',
      category: 'Floor',
      boxes: 0,
      factoryRate: '460',
      defaultRate: '590',
      updatedAt: now,
    },
    {
      id: 'inv-moroccan-hl',
      name: 'Moroccan Blue HL',
      size: '1 × 1.5 ft',
      category: 'Wall - HL/Design',
      boxes: 18,
      factoryRate: '350',
      defaultRate: '460',
      updatedAt: now,
    },
    {
      id: 'inv-pearl-ivory',
      name: 'Pearl Ivory Light',
      size: '1 × 1.5 ft',
      category: 'Wall - Light',
      boxes: 64,
      factoryRate: '325',
      defaultRate: '420',
      updatedAt: now,
    },
    {
      id: 'inv-charcoal-slate',
      name: 'Charcoal Slate Dark',
      size: '1 × 1.5 ft',
      category: 'Wall - Dark',
      boxes: 32,
      factoryRate: '340',
      defaultRate: '440',
      updatedAt: now,
    },
    {
      id: 'inv-crema-top',
      name: 'Crema Marfil Top',
      size: '1 × 1.5 ft',
      category: 'Wall - Top',
      boxes: 24,
      factoryRate: '335',
      defaultRate: '430',
      updatedAt: now,
    },
    {
      id: 'inv-rustic-terracotta',
      name: 'Rustic Terracotta',
      size: '16 × 16 in',
      category: 'Parking',
      boxes: 48,
      factoryRate: '375',
      defaultRate: '480',
      updatedAt: now,
    },
    {
      id: 'inv-antiskid-pebble',
      name: 'Anti-Skid Grey Pebble',
      size: '1 × 1 ft',
      category: 'Floor',
      boxes: 16,
      factoryRate: '320',
      defaultRate: '410',
      updatedAt: now,
    },
  ]
}

export const SAMPLE_INVENTORY_ITEMS: InventoryItem[] = createInitialSampleInventory()

export function createSampleInventorySeed(): InventoryItem[] {
  return createInitialSampleInventory()
}

export function loadInventory(): InventoryItem[] {
  try {
    const raw = window.localStorage.getItem(INVENTORY_STORAGE_KEY)
    if (!raw) {
      return []
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      // Preserve corrupted raw storage instead of overwriting it with seed data.
      return []
    }
    const validated = validateImportedInventory(parsed)
    if (!validated) {
      // Corrupted/malformed storage: keep the raw string untouched and fail safe.
      return []
    }
    return validated
  } catch {
    return []
  }
}

export function saveInventory(items: InventoryItem[]): void {
  try {
    window.localStorage.setItem(INVENTORY_STORAGE_KEY, JSON.stringify(items))
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function loadSavedBillsWithQuarantine(): {
  bills: SavedBill[]
  quarantine: QuarantinedRecord[]
} {
  try {
    const raw = window.localStorage.getItem(BILLS_STORAGE_KEY)
    if (!raw) return { bills: [], quarantine: [] }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return {
        bills: [],
        quarantine: [
          {
            id: generateId('quar'),
            collection: 'bills',
            reason: 'Bills storage payload is not an array',
            raw: parsed,
            quarantinedAt: new Date().toISOString(),
          },
        ],
      }
    }
    const bills: SavedBill[] = []
    const quarantine: QuarantinedRecord[] = []
    for (const entry of parsed) {
      const normalized = normalizeSavedBill(entry)
      if (normalized) {
        bills.push(normalized)
      } else {
        quarantine.push({
          id: generateId('quar'),
          collection: 'bills',
          reason: 'Malformed bill or invalid YYYY-MM-DD date',
          raw: entry,
          quarantinedAt: new Date().toISOString(),
        })
      }
    }
    return { bills, quarantine }
  } catch {
    return { bills: [], quarantine: [] }
  }
}

export function loadSavedBills(): SavedBill[] {
  return loadSavedBillsWithQuarantine().bills
}

export function buildBillSnapshot(
  input: Omit<SavedBill, 'id' | 'createdAt'> & {
    id?: string
    createdAt?: string
  },
): SavedBill {
  if (!isValidIsoDate(input.date)) {
    throw new Error(`Invalid bill date "${input.date}". Expected YYYY-MM-DD.`)
  }
  const now = new Date().toISOString()
  return {
    ...input,
    id: input.id && input.id.trim() ? input.id.trim() : generateId('bill'),
    createdAt: input.createdAt && input.createdAt.trim() ? input.createdAt : now,
  }
}

export function saveBills(bills: SavedBill[]): void {
  try {
    window.localStorage.setItem(BILLS_STORAGE_KEY, JSON.stringify(bills))
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function normalizeTileSize(size: string): string {
  return size.toLowerCase().replace(/x/g, '×').replace(/\s+/g, '').trim()
}

export function filterInventoryItems(
  items: InventoryItem[],
  opts: InventoryFilterOptions,
): InventoryItem[] {
  const q = opts.searchQuery.trim().toLowerCase()
  const sizeNorm =
    opts.sizeFilter && opts.sizeFilter !== 'all'
      ? normalizeTileSize(opts.sizeFilter)
      : ''

  const thresholdNum = Number(opts.customThreshold)
  const hasThreshold =
    opts.customOp !== 'none' &&
    opts.customThreshold.trim() !== '' &&
    !Number.isNaN(thresholdNum) &&
    thresholdNum >= 0

  const filtered = items.filter((item) => {
    // Level pill filter
    if (opts.level === 'out' && item.boxes !== 0) return false
    if (opts.level === 'low' && item.boxes >= 20) return false
    if (opts.level === 'medium' && (item.boxes < 20 || item.boxes > 35))
      return false
    if (opts.level === 'high' && item.boxes <= 35) return false
    if (opts.level === 'bulk' && item.boxes < 100) return false

    // Custom box filter
    if (hasThreshold) {
      if (opts.customOp === 'lt' && !(item.boxes < thresholdNum)) return false
      if (opts.customOp === 'gt' && !(item.boxes > thresholdNum)) return false
    }

    // Size filter
    if (sizeNorm && normalizeTileSize(item.size) !== sizeNorm) return false

    // Search query
    if (q) {
      const nameLower = item.name.toLowerCase()
      const catLower = item.category.toLowerCase()
      if (!nameLower.includes(q) && !catLower.includes(q)) return false
    }

    return true
  })

  if (!q) return filtered

  // Prioritize prefix matches first
  return [...filtered].sort((a, b) => {
    const aStarts = a.name.toLowerCase().startsWith(q) ? 0 : 1
    const bStarts = b.name.toLowerCase().startsWith(q) ? 0 : 1
    if (aStarts !== bStarts) return aStarts - bStarts
    return a.name.localeCompare(b.name)
  })
}

/**
 * Prefix-first autocomplete matcher for Billing tile design selection.
 * Filters by tile size (when provided) and prioritizes names starting with the typed prefix.
 */
export function matchTilesByPrefix(
  items: InventoryItem[],
  query: string,
  tileSizeFilter?: string,
): InventoryItem[] {
  const q = query.trim().toLowerCase()
  const sizeNorm = tileSizeFilter ? normalizeTileSize(tileSizeFilter) : ''

  const sizeMatches =
    tileSizeFilter === 'General'
      ? items.filter((i) => i.itemType === 'general' || i.size === 'General')
      : sizeNorm
        ? items.filter((i) => normalizeTileSize(i.size) === sizeNorm)
        : items

  const prefixMatches: InventoryItem[] = []
  const substringMatches: InventoryItem[] = []

  for (const item of sizeMatches) {
    const lower = item.name.toLowerCase()
    if (!q) {
      prefixMatches.push(item)
    } else if (lower.startsWith(q)) {
      prefixMatches.push(item)
    } else if (lower.includes(q)) {
      substringMatches.push(item)
    }
  }

  prefixMatches.sort((a, b) => a.name.localeCompare(b.name))
  substringMatches.sort((a, b) => a.name.localeCompare(b.name))

  return [...prefixMatches, ...substringMatches]
}

export interface StockValidationResult {
  item: InventoryItem | null
  totalRequired: number
  available: number
  status: 'none' | 'ok' | 'insufficient' | 'out_of_stock'
  shortBy: number
}

/**
 * Computes real-time stock status for each line item on a bill,
 * summing requiredBoxes across multiple rooms that share the same tile design.
 */
export function validateBillStock(
  lineItems: BillLineItem[],
  inventory: InventoryItem[],
): Record<string, StockValidationResult> {
  const invMap = new Map(inventory.map((i) => [i.id, i]))
  const requiredByInvId = new Map<string, number>()

  for (const line of lineItems) {
    if (!line.inventoryItemId) continue
    const qty = Math.max(0, Math.floor(line.boxes) || 0)
    requiredByInvId.set(
      line.inventoryItemId,
      (requiredByInvId.get(line.inventoryItemId) ?? 0) + qty,
    )
  }

  const results: Record<string, StockValidationResult> = {}
  for (const line of lineItems) {
    if (!line.inventoryItemId) {
      results[line.id] = {
        item: null,
        totalRequired: line.boxes,
        available: 0,
        status: 'none',
        shortBy: 0,
      }
      continue
    }

    const item = invMap.get(line.inventoryItemId) ?? null
    if (!item) {
      results[line.id] = {
        item: null,
        totalRequired: line.boxes,
        available: 0,
        status: 'out_of_stock',
        shortBy: line.boxes,
      }
      continue
    }

    const totalRequired = requiredByInvId.get(item.id) ?? line.boxes
    const available = item.boxes

    if (available === 0) {
      results[line.id] = {
        item,
        totalRequired,
        available,
        status: 'out_of_stock',
        shortBy: totalRequired,
      }
    } else if (totalRequired > available) {
      results[line.id] = {
        item,
        totalRequired,
        available,
        status: 'insufficient',
        shortBy: totalRequired - available,
      }
    } else {
      results[line.id] = {
        item,
        totalRequired,
        available,
        status: 'ok',
        shortBy: 0,
      }
    }
  }

  return results
}

function nextBillLineId(prefix: string): string {
  return generateId(prefix)
}

export interface BathroomBillLayerOverrides {
  wallTileSize?: string
  floorTileSize?: string
  layerRates?: Partial<Record<'dark' | 'design' | 'light' | 'top' | 'floor', string>>
  layerDesigns?: Partial<Record<'dark' | 'design' | 'light' | 'top' | 'floor', string>>
}

/**
 * Auto-matches an inventory item for an estimator row by tile size and optional design/category hint.
 */
export function matchInventoryItemForEstimator(
  inventory: InventoryItem[] | undefined,
  tileSize: string,
  designHint?: string,
  categoryHint?: TileCategory,
): InventoryItem | null {
  if (!inventory || inventory.length === 0) return null
  const sizeNorm = normalizeTileSize(tileSize)
  const sizeMatches = inventory.filter(
    (item) => normalizeTileSize(item.size) === sizeNorm,
  )
  if (sizeMatches.length === 0) return null

  const hint = designHint?.trim().toLowerCase() ?? ''
  if (hint) {
    const exact = sizeMatches.find((i) => i.name.toLowerCase() === hint)
    if (exact) return exact
    const prefix = sizeMatches.find((i) => i.name.toLowerCase().startsWith(hint))
    if (prefix) return prefix
    const substr = sizeMatches.find((i) => i.name.toLowerCase().includes(hint))
    if (substr) return substr
  }

  if (categoryHint) {
    const catMatch = sizeMatches.find((i) => i.category === categoryHint)
    if (catMatch) return catMatch
  }

  return sizeMatches.length === 1 ? sizeMatches[0] : null
}

export function buildBillItemsFromRoomSummary(
  summary: EstimateSummary,
  excludeRoomIds?: string | Set<string>,
  inventory?: InventoryItem[],
): BillLineItem[] {
  const items: BillLineItem[] = []
  const excluded =
    typeof excludeRoomIds === 'string'
      ? new Set([excludeRoomIds])
      : excludeRoomIds

  for (const row of summary.sizeRows) {
    if (excluded?.has(row.id)) continue
    if (row.finalBoxes <= 0) continue

    const label = row.includeSkirting
      ? `${row.roomName} (incl. 4" Skirting)`
      : row.roomName

    const matched = matchInventoryItemForEstimator(
      inventory,
      row.tile.name,
      row.roomName,
    )
    const initialRate = row.pricePerBox.gt(0)
      ? row.pricePerBox.toString()
      : matched?.defaultRate ?? ''

    items.push({
      id: nextBillLineId('bill-line'),
      label,
      tileSize: row.tile.name,
      boxes: row.finalBoxes,
      inventoryItemId: matched?.id ?? null,
      tileDesignQuery: matched?.name ?? '',
      ratePerBox: initialRate,
    })
  }

  return items
}

const BATH_LAYER_TO_CATEGORY: Record<'dark' | 'design' | 'light' | 'top', TileCategory> = {
  dark: 'Wall - Dark',
  design: 'Wall - HL/Design',
  light: 'Wall - Light',
  top: 'Wall - Top',
}

export function buildBillItemsFromBathroom(
  state: BathroomState,
  calc: BathroomCalculation,
  roomLabelPrefix = 'Bathroom',
  inventory?: InventoryItem[],
  overrides?: BathroomBillLayerOverrides,
): BillLineItem[] {
  const items: BillLineItem[] = []
  const fallbackRate = calc.boxRate.gt(0) ? calc.boxRate.toString() : ''
  const prefix = roomLabelPrefix.trim() || 'Bathroom'
  const wallSize = overrides?.wallTileSize?.trim() || '1 × 1.5 ft'
  const floorSize = overrides?.floorTileSize?.trim() || '1 × 1 ft'

  for (const key of LAYER_ORDER) {
    const cat = calc.categoryStats[key]
    if (cat.rows.length === 0 || cat.boxesNeeded <= 0) continue
    const designHint = overrides?.layerDesigns?.[key]
    const matched = matchInventoryItemForEstimator(
      inventory,
      wallSize,
      designHint,
      BATH_LAYER_TO_CATEGORY[key],
    )
    const layerRate =
      overrides?.layerRates?.[key]?.trim() ||
      fallbackRate ||
      matched?.defaultRate ||
      ''
    items.push({
      id: nextBillLineId('bill-bath'),
      label: `${prefix} — ${TILE_LAYERS[key].label}`,
      tileSize: wallSize,
      boxes: cat.boxesNeeded,
      inventoryItemId: matched?.id ?? null,
      tileDesignQuery: matched?.name ?? designHint ?? '',
      ratePerBox: layerRate,
    })
  }

  if (calc.floorResult && calc.floorResult.boxesNeeded > 0) {
    const floorDesignHint = overrides?.layerDesigns?.floor
    const matchedFloor = matchInventoryItemForEstimator(
      inventory,
      floorSize,
      floorDesignHint,
      'Floor',
    )
    const floorRate =
      overrides?.layerRates?.floor?.trim() ||
      fallbackRate ||
      matchedFloor?.defaultRate ||
      ''
    items.push({
      id: nextBillLineId('bill-bath'),
      label: `${prefix} — Anti-Skid Floor (${state.floorLength || 0}×${state.floorBreadth || 0} ft)`,
      tileSize: floorSize,
      boxes: calc.floorResult.boxesNeeded,
      inventoryItemId: matchedFloor?.id ?? null,
      tileDesignQuery: matchedFloor?.name ?? floorDesignHint ?? '',
      ratePerBox: floorRate,
    })
  }

  return items
}

export function buildCombinedRoomAndBathroomBillItems(
  summary: EstimateSummary,
  replacedBathroomRoomId: string,
  bathState: BathroomState,
  bathCalc: BathroomCalculation,
  bathroomLabelPrefix?: string,
  inventory?: InventoryItem[],
  overrides?: BathroomBillLayerOverrides,
): BillLineItem[] {
  const otherRoomItems = buildBillItemsFromRoomSummary(
    summary,
    replacedBathroomRoomId,
    inventory,
  )
  const bathItems = buildBillItemsFromBathroom(
    bathState,
    bathCalc,
    bathroomLabelPrefix,
    inventory,
    overrides,
  )
  return [...otherRoomItems, ...bathItems]
}

export function buildMultiBathroomAndRoomsBillItems(
  summary: EstimateSummary | null,
  replacedBathroomRoomIds: Set<string>,
  bathrooms: Array<{
    label: string
    state: BathroomState
    calc: BathroomCalculation
    overrides?: BathroomBillLayerOverrides
  }>,
  inventory?: InventoryItem[],
): BillLineItem[] {
  const otherRoomItems = summary
    ? buildBillItemsFromRoomSummary(summary, replacedBathroomRoomIds, inventory)
    : []
  const allBathItems = bathrooms.flatMap((b) =>
    buildBillItemsFromBathroom(b.state, b.calc, b.label, inventory, b.overrides),
  )
  return [...otherRoomItems, ...allBathItems]
}

export function calculateBillTotals(lineItems: BillLineItem[]): {
  totalBoxes: number
  grandTotal: Decimal
  lineTotals: Record<string, Decimal>
} {
  let totalBoxes = 0
  let grandTotal = new Decimal(0)
  const lineTotals: Record<string, Decimal> = {}

  for (const line of lineItems) {
    const qty = Math.max(0, Math.floor(line.boxes) || 0)
    const rate = parseNonNegativeDecimal(line.ratePerBox)
    const lineTotal = rate.times(qty)
    lineTotals[line.id] = lineTotal
    totalBoxes += qty
    grandTotal = grandTotal.plus(lineTotal)
  }

  return { totalBoxes, grandTotal, lineTotals }
}

export function deductInventoryStock(
  inventory: InventoryItem[],
  lineItems: BillLineItem[],
): InventoryItem[] {
  const deductMap = new Map<string, number>()
  for (const line of lineItems) {
    if (!line.inventoryItemId) continue
    const qty = Math.max(0, Math.floor(line.boxes) || 0)
    deductMap.set(
      line.inventoryItemId,
      (deductMap.get(line.inventoryItemId) ?? 0) + qty,
    )
  }

  const now = new Date().toISOString()
  return inventory.map((item) => {
    const used = deductMap.get(item.id)
    if (!used) return item
    return {
      ...item,
      boxes: Math.max(0, item.boxes - used),
      addedAt: item.addedAt ?? item.updatedAt ?? now,
      updatedAt: now,
    }
  })
}

export function validateImportedInventory(data: unknown): InventoryItem[] | null {
  if (!Array.isArray(data)) return null
  const valid: InventoryItem[] = []
  const now = new Date().toISOString()

  for (const raw of data) {
    if (!raw || typeof raw !== 'object') return null
    const rec = raw as Record<string, unknown>
    if (typeof rec.name !== 'string' || !rec.name.trim()) return null
    if (typeof rec.size !== 'string' || !rec.size.trim()) return null
    const boxes = Number(rec.boxes)
    if (!Number.isFinite(boxes) || boxes < 0) return null

    const category = TILE_CATEGORIES.includes(rec.category as TileCategory)
      ? (rec.category as TileCategory)
      : 'Floor'

    valid.push({
      id:
        typeof rec.id === 'string' && rec.id.trim()
          ? rec.id
          : generateId('inv'),
      name: rec.name.trim(),
      size: rec.size.trim(),
      category,
      boxes: Math.floor(boxes),
      defaultRate:
        typeof rec.defaultRate === 'string' || typeof rec.defaultRate === 'number'
          ? String(rec.defaultRate)
          : '',
      factoryRate:
        typeof rec.factoryRate === 'string' || typeof rec.factoryRate === 'number'
          ? String(rec.factoryRate)
          : '',
      addedAt:
        typeof rec.addedAt === 'string' && rec.addedAt.trim()
          ? rec.addedAt
          : typeof rec.updatedAt === 'string' && rec.updatedAt.trim()
            ? rec.updatedAt
            : now,
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
    })
  }
  return valid
}

export interface TileProfitMetrics {
  selling: Decimal
  factory: Decimal
  profitPerBox: Decimal
  netProfitPct: Decimal
  isLoss: boolean
}

export function computeTileNetProfit(
  sellingRateStr: string,
  factoryRateStr: string | undefined,
): TileProfitMetrics | null {
  const selling = parseNonNegativeDecimal(sellingRateStr)
  const factory = parseNonNegativeDecimal(factoryRateStr ?? '')
  if (selling.lte(0) || factory.lte(0)) return null
  const profitPerBox = selling.minus(factory)
  const netProfitPct = profitPerBox.div(selling).times(100)
  return {
    selling,
    factory,
    profitPerBox,
    netProfitPct,
    isLoss: profitPerBox.lt(0),
  }
}

export function getApplicableProfitTier(
  billAmount: Decimal,
  tiers: ProfitThresholdTier[],
): ProfitThresholdTier | null {
  if (tiers.length === 0) return null
  const sorted = [...tiers].sort((a, b) => a.minBillAmount - b.minBillAmount)
  let matched = sorted[0]
  for (const tier of sorted) {
    if (billAmount.gte(tier.minBillAmount)) {
      matched = tier
    }
  }
  return matched
}

export interface LineProfitEvaluation {
  lineId: string
  hasFactoryCost: boolean
  factoryRate: Decimal
  listedRate: Decimal
  effectiveRate: Decimal
  listedSubtotal: Decimal
  effectiveSubtotal: Decimal
  costSubtotal: Decimal
  profitSubtotal: Decimal
  netProfitPct: Decimal | null
  isLoss: boolean
  isBelowThreshold: boolean
}

export interface BillProfitEvaluation {
  calculatedSubtotal: Decimal
  finalTotal: Decimal
  hasOverride: boolean
  bargainDiscount: Decimal
  applicableTier: ProfitThresholdTier | null
  thresholdPct: number
  costedItemCount: number
  uncostedItemCount: number
  costedEffectiveRevenue: Decimal
  totalFactoryCost: Decimal
  totalNetProfit: Decimal
  billNetProfitPct: Decimal | null
  overallMarginPct?: Decimal | null
  isBillLoss: boolean
  isBillBelowThreshold: boolean
  minSafeFinalTotal: Decimal | null
  lineEvaluations: Record<string, LineProfitEvaluation>
}

export function evaluateBillProfit(
  lineItems: BillLineItem[],
  inventory: InventoryItem[],
  tiers: ProfitThresholdTier[],
  overrideFinalTotalStr: string,
): BillProfitEvaluation {
  const invMap = new Map(inventory.map((i) => [i.id, i]))
  const { grandTotal: calculatedSubtotal, lineTotals } =
    calculateBillTotals(lineItems)

  const trimmedOverride = overrideFinalTotalStr.replace(/,/g, '').trim()
  const hasOverride =
    trimmedOverride !== '' &&
    /^(\d+(\.\d*)?|\.\d+)$/.test(trimmedOverride)
  const parsedOverride = hasOverride
    ? parseNonNegativeDecimal(trimmedOverride)
    : calculatedSubtotal
  const finalTotal =
    hasOverride && calculatedSubtotal.gt(0)
      ? Decimal.min(parsedOverride, calculatedSubtotal)
      : hasOverride
        ? parsedOverride
        : calculatedSubtotal
  const bargainDiscount = Decimal.max(0, calculatedSubtotal.minus(finalTotal))

  const discountRatio =
    hasOverride && calculatedSubtotal.gt(0)
      ? finalTotal.div(calculatedSubtotal)
      : new Decimal(1)

  const applicableTier = getApplicableProfitTier(finalTotal, tiers)
  const thresholdPct = applicableTier?.minProfitPct ?? 0

  let costedItemCount = 0
  let uncostedItemCount = 0
  let costedListedSubtotal = new Decimal(0)
  let costedEffectiveRevenue = new Decimal(0)
  let totalFactoryCost = new Decimal(0)
  const lineEvaluations: Record<string, LineProfitEvaluation> = {}

  for (const line of lineItems) {
    const qty = Math.max(0, Math.floor(line.boxes) || 0)
    const listedRate = parseNonNegativeDecimal(line.ratePerBox)
    const listedSubtotal = lineTotals[line.id] ?? listedRate.times(qty)
    const effectiveSubtotal = hasOverride
      ? listedSubtotal.times(discountRatio)
      : listedSubtotal
    const effectiveRate = qty > 0 ? effectiveSubtotal.div(qty) : new Decimal(0)

    const inv = line.inventoryItemId ? invMap.get(line.inventoryItemId) : null
    const factoryRate = inv
      ? parseNonNegativeDecimal(inv.factoryRate ?? '')
      : new Decimal(0)
    const hasFactoryCost = factoryRate.gt(0) && qty > 0

    if (hasFactoryCost) {
      costedItemCount++
      const costSubtotal = factoryRate.times(qty)
      const profitSubtotal = effectiveSubtotal.minus(costSubtotal)
      const netProfitPct = effectiveSubtotal.gt(0)
        ? profitSubtotal.div(effectiveSubtotal).times(100)
        : new Decimal(-100)
      const isLoss = profitSubtotal.lt(0)
      const isBelowThreshold = netProfitPct.lt(thresholdPct)

      costedListedSubtotal = costedListedSubtotal.plus(listedSubtotal)
      costedEffectiveRevenue = costedEffectiveRevenue.plus(effectiveSubtotal)
      totalFactoryCost = totalFactoryCost.plus(costSubtotal)

      lineEvaluations[line.id] = {
        lineId: line.id,
        hasFactoryCost: true,
        factoryRate,
        listedRate,
        effectiveRate,
        listedSubtotal,
        effectiveSubtotal,
        costSubtotal,
        profitSubtotal,
        netProfitPct,
        isLoss,
        isBelowThreshold,
      }
    } else {
      if (qty > 0) uncostedItemCount++
      lineEvaluations[line.id] = {
        lineId: line.id,
        hasFactoryCost: false,
        factoryRate: new Decimal(0),
        listedRate,
        effectiveRate,
        listedSubtotal,
        effectiveSubtotal,
        costSubtotal: new Decimal(0),
        profitSubtotal: new Decimal(0),
        netProfitPct: null,
        isLoss: false,
        isBelowThreshold: false,
      }
    }
  }

  const totalNetProfit = costedEffectiveRevenue.minus(totalFactoryCost)
  const billNetProfitPct =
    costedItemCount > 0 && costedEffectiveRevenue.gt(0)
      ? totalNetProfit.div(costedEffectiveRevenue).times(100)
      : costedItemCount > 0 && totalFactoryCost.gt(0) && finalTotal.eq(0)
        ? new Decimal(-100)
        : null
  const overallMarginPct =
    costedItemCount > 0 && finalTotal.gt(0)
      ? totalNetProfit.div(finalTotal).times(100)
      : costedItemCount > 0 && totalFactoryCost.gt(0) && finalTotal.eq(0)
        ? new Decimal(-100)
        : null

  const isBillLoss = costedItemCount > 0 && totalNetProfit.lt(0)
  const isBillBelowThreshold =
    billNetProfitPct !== null && billNetProfitPct.lt(thresholdPct)

  let minSafeFinalTotal: Decimal | null = null
  if (
    costedItemCount > 0 &&
    totalFactoryCost.gt(0) &&
    costedListedSubtotal.gt(0) &&
    thresholdPct >= 0 &&
    thresholdPct < 100
  ) {
    const divisor = new Decimal(1).minus(new Decimal(thresholdPct).div(100))
    const minCostedRevenue = totalFactoryCost.div(divisor)
    minSafeFinalTotal = minCostedRevenue.times(
      calculatedSubtotal.div(costedListedSubtotal),
    )
  }

  return {
    calculatedSubtotal,
    finalTotal,
    hasOverride,
    bargainDiscount,
    applicableTier,
    thresholdPct,
    costedItemCount,
    uncostedItemCount,
    costedEffectiveRevenue,
    totalFactoryCost,
    totalNetProfit,
    billNetProfitPct,
    overallMarginPct,
    isBillLoss,
    isBillBelowThreshold,
    minSafeFinalTotal,
    lineEvaluations,
  }
}

export interface BillCreditStatus {
  isCreditBill: boolean
  grandTotal: Decimal
  initialPaid: Decimal
  creditGiven: Decimal
  laterPaid: Decimal
  totalPaid: Decimal
  pending: Decimal
  isSettled: boolean
  lastPaymentDate: string | null
}

export function normalizeCreditPersonKey(
  customerName: string,
  customerPhone = '',
): string {
  const nameKey =
    customerName.trim().toLowerCase().replace(/\s+/g, ' ') ||
    'walk-in customer'
  let phoneDigits = customerPhone.replace(/\D/g, '')
  if (phoneDigits.length === 12 && phoneDigits.startsWith('91')) {
    phoneDigits = phoneDigits.slice(2)
  } else if (phoneDigits.length === 11 && phoneDigits.startsWith('0')) {
    phoneDigits = phoneDigits.slice(1)
  }
  return phoneDigits ? `${nameKey}|${phoneDigits}` : nameKey
}

export function getBillCreditStatus(bill: SavedBill): BillCreditStatus {
  const grandTotal = parseNonNegativeDecimal(bill.grandTotal)
  const splitCash = bill.paymentSplit
    ? parseNonNegativeDecimal(bill.paymentSplit.cashPaid)
    : new Decimal(0)
  const splitUpi = bill.paymentSplit
    ? parseNonNegativeDecimal(bill.paymentSplit.upiPaid)
    : new Decimal(0)
  const splitCredit = bill.paymentSplit
    ? parseNonNegativeDecimal(bill.paymentSplit.creditBalance)
    : new Decimal(0)
  const isCreditBill =
    bill.paymentMode === 'Credit / Balance' || splitCredit.gt(0)
  if (!isCreditBill) {
    return {
      isCreditBill: false,
      grandTotal,
      initialPaid: grandTotal,
      creditGiven: new Decimal(0),
      laterPaid: new Decimal(0),
      totalPaid: grandTotal,
      pending: new Decimal(0),
      isSettled: true,
      lastPaymentDate: null,
    }
  }

  const rawInitial = bill.paymentSplit
    ? splitCash.plus(splitUpi)
    : parseNonNegativeDecimal(bill.amountPaidInitial ?? '0')
  const initialPaid = Decimal.min(grandTotal, rawInitial)
  const creditGiven = Decimal.max(0, grandTotal.minus(initialPaid))

  let laterPaid = new Decimal(0)
  let lastPaymentDate: string | null = null
  for (const entry of bill.creditPayments ?? []) {
    const amt = parseNonNegativeDecimal(entry.amount)
    if (amt.gt(0)) {
      laterPaid = laterPaid.plus(amt)
      if (!lastPaymentDate || entry.date > lastPaymentDate) {
        lastPaymentDate = entry.date
      }
    }
  }

  const totalPaid = Decimal.min(grandTotal, initialPaid.plus(laterPaid))
  const pending = Decimal.max(0, grandTotal.minus(totalPaid))

  return {
    isCreditBill: true,
    grandTotal,
    initialPaid,
    creditGiven,
    laterPaid: Decimal.min(creditGiven, laterPaid),
    totalPaid,
    pending,
    isSettled: pending.lte(0),
    lastPaymentDate,
  }
}

/**
 * Allocates a customer's credit payment FIFO across their oldest unpaid credit bills.
 */
export function applyCustomerCreditPayment(
  bills: SavedBill[],
  personKey: string,
  paymentAmount: number | string | Decimal,
  paymentDate: string,
  mode: 'Cash' | 'UPI',
  note?: string,
): SavedBill[] {
  const payDec =
    paymentAmount instanceof Decimal
      ? Decimal.max(0, paymentAmount)
      : parseNonNegativeDecimal(String(paymentAmount))
  if (payDec.lte(0)) return bills

  const matchingOpen = bills
    .filter((b) => {
      if (normalizeCreditPersonKey(b.customerName, b.customerPhone) !== personKey)
        return false
      const st = getBillCreditStatus(b)
      return st.isCreditBill && st.pending.gt(0)
    })
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt),
    )

  if (matchingOpen.length === 0) return bills

  let remaining = payDec
  const additions = new Map<string, CreditPaymentEntry>()
  const nowIso = new Date().toISOString()

  for (const bill of matchingOpen) {
    if (remaining.lte(0)) break
    const status = getBillCreditStatus(bill)
    if (status.pending.lte(0)) continue
    const applied = Decimal.min(remaining, status.pending)
    if (applied.gt(0)) {
      additions.set(bill.id, {
        id: generateId('cpay'),
        date: paymentDate,
        amount: applied.toFixed(2),
        mode,
        note: note?.trim() || undefined,
        createdAt: nowIso,
      })
      remaining = remaining.minus(applied)
    }
  }

  if (additions.size === 0) return bills

  return bills.map((b) => {
    const entry = additions.get(b.id)
    if (!entry) return b
    return {
      ...b,
      creditPayments: [...(b.creditPayments ?? []), entry],
    }
  })
}

export function markCustomerCreditReminded(
  bills: SavedBill[],
  personKey: string,
  reminderDate: string,
): SavedBill[] {
  return bills.map((b) => {
    if (normalizeCreditPersonKey(b.customerName, b.customerPhone) !== personKey)
      return b
    const st = getBillCreditStatus(b)
    if (!st.isCreditBill || st.pending.lte(0)) return b
    return {
      ...b,
      lastReminderDate: reminderDate,
    }
  })
}

function computeBackupChecksum(payload: Omit<FullShopBackup, 'checksum'>): string {
  const json = JSON.stringify(payload)
  let hash = 0x811c9dc5
  for (let i = 0; i < json.length; i++) {
    hash ^= json.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

function hasDuplicateIds(records: Array<{ id: string }>): boolean {
  const seen = new Set<string>()
  for (const item of records) {
    if (seen.has(item.id)) return true
    seen.add(item.id)
  }
  return false
}

function parseStrictNonNegativeRate(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return ''
  if (typeof value !== 'string' && typeof value !== 'number') return null
  const str = String(value).trim()
  if (str === '') return ''
  if (!/^\d+(\.\d+)?$/.test(str)) return null
  return parseNonNegativeDecimal(str).toString()
}

export function createFullShopBackup(
  inventory: InventoryItem[],
  bills: SavedBill[],
  nextInvoiceSerial: number,
  profitTiers: ProfitThresholdTier[],
  tileReturns: TileReturnRecord[] = [],
  employees: EmployeeProfile[] = [],
  expenses: ExpenseEntry[] = [],
  extras?: {
    customers?: CustomerRecord[]
    customTileSpecs?: unknown[]
    rooms?: unknown[]
    billDraft?: unknown
  },
): FullShopBackup {
  const base: Omit<FullShopBackup, 'checksum'> = {
    version: 1,
    exportedAt: new Date().toISOString(),
    inventory,
    bills,
    nextInvoiceSerial: Math.max(1, Math.floor(nextInvoiceSerial) || 1),
    profitTiers,
    tileReturns,
    employees,
    expenses,
    ...(extras?.customers ? { customers: extras.customers } : {}),
    ...(extras?.customTileSpecs
      ? { customTileSpecs: extras.customTileSpecs }
      : {}),
    ...(extras?.rooms ? { rooms: extras.rooms } : {}),
    ...(extras?.billDraft !== undefined ? { billDraft: extras.billDraft } : {}),
  }
  return {
    ...base,
    checksum: computeBackupChecksum(base),
  }
}

export function validateFullShopBackupDetailed(data: unknown): {
  backup: FullShopBackup | null
  quarantine: QuarantinedRecord[]
  errors: string[]
} {
  const errors: string[] = []
  const quarantine: QuarantinedRecord[] = []
  if (!data || typeof data !== 'object') {
    return { backup: null, quarantine, errors: ['Backup payload is not an object'] }
  }
  const rec = data as Record<string, unknown>
  if (rec.version !== undefined && rec.version !== 1) {
    return {
      backup: null,
      quarantine,
      errors: [`Unsupported backup version: ${String(rec.version)}`],
    }
  }

  const validatedInv = validateImportedInventory(rec.inventory)
  if (!validatedInv || !Array.isArray(rec.bills)) {
    return {
      backup: null,
      quarantine,
      errors: ['Missing or invalid inventory/bills arrays'],
    }
  }

  // Strict rate validation & duplicate ID check on inventory
  for (const item of validatedInv) {
    if (
      parseStrictNonNegativeRate(item.defaultRate) === null ||
      parseStrictNonNegativeRate(item.factoryRate) === null
    ) {
      errors.push(`Invalid rate on inventory item ${item.id}`)
      return { backup: null, quarantine, errors }
    }
  }
  if (hasDuplicateIds(validatedInv)) {
    errors.push('Duplicate inventory item IDs detected')
    return { backup: null, quarantine, errors }
  }

  const invIdSet = new Set(validatedInv.map((i) => i.id))
  const validBills: SavedBill[] = []
  for (const rawBill of rec.bills) {
    const bill = normalizeSavedBill(rawBill)
    if (!bill) {
      quarantine.push({
        id: generateId('quar'),
        collection: 'bills',
        reason: 'Malformed bill in backup',
        raw: rawBill,
        quarantinedAt: new Date().toISOString(),
      })
      continue
    }
    // Check referential integrity of inventoryItemId and numeric rates
    let badRef = false
    for (const line of bill.items) {
      if (
        parseStrictNonNegativeRate(line.ratePerBox) === null ||
        parseStrictNonNegativeRate(line.lineTotal) === null
      ) {
        badRef = true
        break
      }
      if (line.inventoryItemId && !invIdSet.has(line.inventoryItemId)) {
        badRef = true
        break
      }
    }
    if (badRef) {
      quarantine.push({
        id: generateId('quar'),
        collection: 'bills',
        reason: 'Dangling inventoryItemId or invalid rate in bill items',
        raw: rawBill,
        quarantinedAt: new Date().toISOString(),
      })
      continue
    }
    validBills.push(bill)
  }

  if (hasDuplicateIds(validBills)) {
    errors.push('Duplicate bill IDs detected')
    return { backup: null, quarantine, errors }
  }

  const rawSerial = Number(rec.nextInvoiceSerial)
  const nextInvoiceSerial =
    Number.isInteger(rawSerial) && rawSerial >= 1
      ? rawSerial
      : validBills.length + 1

  const tiers: ProfitThresholdTier[] = []
  if (Array.isArray(rec.profitTiers)) {
    for (const rawTier of rec.profitTiers) {
      const t = rawTier as ProfitThresholdTier | null | undefined
      if (
        t &&
        typeof t === 'object' &&
        typeof t.id === 'string' &&
        Number.isFinite(Number(t.minBillAmount)) &&
        Number.isFinite(Number(t.minProfitPct))
      ) {
        tiers.push(t)
      } else {
        quarantine.push({
          id: generateId('quar'),
          collection: 'profitTiers',
          reason: 'Malformed profitTier in backup',
          raw: rawTier,
          quarantinedAt: new Date().toISOString(),
        })
      }
    }
  } else {
    tiers.push(...createDefaultProfitTiers())
  }

  const tileReturns: TileReturnRecord[] = []
  if (Array.isArray(rec.tileReturns)) {
    for (const rawRet of rec.tileReturns) {
      const normalized = normalizeTileReturn(rawRet)
      if (normalized) {
        tileReturns.push(normalized)
      } else {
        quarantine.push({
          id: generateId('quar'),
          collection: 'tileReturns',
          reason: 'Malformed tileReturn in backup',
          raw: rawRet,
          quarantinedAt: new Date().toISOString(),
        })
      }
    }
  }
  if (hasDuplicateIds(tileReturns)) {
    errors.push('Duplicate tileReturn IDs detected')
    return { backup: null, quarantine, errors }
  }

  const employees: EmployeeProfile[] = []
  if (Array.isArray(rec.employees)) {
    for (const rawEmp of rec.employees) {
      const normalized = normalizeEmployee(rawEmp)
      if (normalized) {
        employees.push(normalized)
      } else {
        quarantine.push({
          id: generateId('quar'),
          collection: 'employees',
          reason: 'Malformed employee in backup',
          raw: rawEmp,
          quarantinedAt: new Date().toISOString(),
        })
      }
    }
  }
  if (hasDuplicateIds(employees)) {
    errors.push('Duplicate employee IDs detected')
    return { backup: null, quarantine, errors }
  }

  const expenses: ExpenseEntry[] = []
  if (Array.isArray(rec.expenses)) {
    for (const rawExp of rec.expenses) {
      const normalized = normalizeExpense(rawExp)
      if (normalized) {
        expenses.push(normalized)
      } else {
        quarantine.push({
          id: generateId('quar'),
          collection: 'expenses',
          reason: 'Malformed expense in backup',
          raw: rawExp,
          quarantinedAt: new Date().toISOString(),
        })
      }
    }
  }
  if (hasDuplicateIds(expenses)) {
    errors.push('Duplicate expense IDs detected')
    return { backup: null, quarantine, errors }
  }

  let customers: CustomerRecord[] | undefined = undefined
  if (Array.isArray(rec.customers)) {
    customers = []
    for (const rawCust of rec.customers) {
      const normalized = normalizeCustomerRecord(rawCust)
      if (normalized) {
        customers.push(normalized)
      } else {
        quarantine.push({
          id: generateId('quar'),
          collection: 'customers',
          reason: 'Malformed customer in backup',
          raw: rawCust,
          quarantinedAt: new Date().toISOString(),
        })
      }
    }
  }
  if (customers && hasDuplicateIds(customers)) {
    errors.push('Duplicate customer IDs detected')
    return { backup: null, quarantine, errors }
  }

  // Verify checksum when present in backup
  if (typeof rec.checksum === 'string' && rec.checksum.trim()) {
    const { checksum: _ignored, ...withoutChecksum } = rec
    const expected = computeBackupChecksum(
      withoutChecksum as Omit<FullShopBackup, 'checksum'>,
    )
    if (expected !== rec.checksum.trim()) {
      errors.push('Backup checksum mismatch')
      return { backup: null, quarantine, errors }
    }
  }

  const backup: FullShopBackup = {
    version: 1,
    exportedAt:
      typeof rec.exportedAt === 'string'
        ? rec.exportedAt
        : new Date().toISOString(),
    inventory: validatedInv,
    bills: validBills,
    nextInvoiceSerial,
    profitTiers: tiers.length > 0 ? tiers : createDefaultProfitTiers(),
    tileReturns,
    employees,
    expenses,
    ...(customers ? { customers } : {}),
    ...(Array.isArray(rec.customTileSpecs)
      ? { customTileSpecs: rec.customTileSpecs }
      : {}),
    ...(Array.isArray(rec.rooms) ? { rooms: rec.rooms } : {}),
    ...(rec.billDraft !== undefined ? { billDraft: rec.billDraft } : {}),
    ...(typeof rec.checksum === 'string' ? { checksum: rec.checksum } : {}),
  }

  return { backup, quarantine, errors }
}

export function validateFullShopBackup(data: unknown): FullShopBackup | null {
  return validateFullShopBackupDetailed(data).backup
}

export function getEmployeeDaysWorkedForMonth(
  employee: EmployeeProfile,
  monthKey: string,
): number {
  const raw = employee.daysWorkedByMonth?.[monthKey] ?? employee.defaultWorkingDays
  return Math.max(0, Math.min(31, Math.floor(Number(raw) || 0)))
}

function getEffectiveSalaryForMonth(
  employee: EmployeeProfile,
  monthKey: string,
): Decimal {
  const history = employee.salaryHistory ?? []
  if (history.length > 0) {
    const applicable = history
      .filter((h) => h.effectiveFrom.slice(0, 7) <= monthKey)
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom))
    if (applicable.length > 0) {
      return parseNonNegativeDecimal(applicable[0].monthlySalary)
    }
    // If all salaryHistory entries are after monthKey, fall back to earliest hike's previousSalary
    const earliestHike = [...(employee.hikeHistory ?? [])].sort((a, b) =>
      a.date.localeCompare(b.date),
    )[0]
    if (earliestHike && earliestHike.date.slice(0, 7) > monthKey) {
      return parseNonNegativeDecimal(earliestHike.previousSalary)
    }
  } else if ((employee.hikeHistory ?? []).length > 0) {
    // Infer historical salary from hikeHistory when salaryHistory wasn't explicitly populated
    const sortedHikes = [...employee.hikeHistory].sort((a, b) =>
      a.date.localeCompare(b.date),
    )
    const futureHike = sortedHikes.find((h) => h.date.slice(0, 7) > monthKey)
    if (futureHike) {
      return parseNonNegativeDecimal(futureHike.previousSalary)
    }
  }
  return parseNonNegativeDecimal(employee.monthlySalary)
}

export function computeEmployeeSalaryForMonth(
  employee: EmployeeProfile,
  monthKey: string,
): Decimal {
  if (!employee.isActive) {
    if (employee.deactivatedAt) {
      if (monthKey > employee.deactivatedAt.slice(0, 7)) {
        return new Decimal(0)
      }
    } else {
      const currentMonthKey = new Date().toISOString().slice(0, 7)
      const hasExplicitDays = (employee.daysWorkedByMonth?.[monthKey] ?? 0) > 0
      if (monthKey >= currentMonthKey && !hasExplicitDays) {
        return new Decimal(0)
      }
    }
  }
  if (employee.joiningDate && employee.joiningDate.slice(0, 7) > monthKey) {
    return new Decimal(0)
  }
  const baseSalary = getEffectiveSalaryForMonth(employee, monthKey)
  if (baseSalary.lte(0)) return new Decimal(0)

  let days = getEmployeeDaysWorkedForMonth(employee, monthKey)
  let divisorDays = 30

  // Prorate mid-month joiners by calendar days worked in their joining month
  if (employee.joiningDate && employee.joiningDate.slice(0, 7) === monthKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(employee.joiningDate)
    if (match) {
      const year = Number(match[1])
      const month = Number(match[2])
      const joinDay = Number(match[3])
      const calendarDaysInMonth = new Date(year, month, 0).getDate()
      if (joinDay > 1 && joinDay <= calendarDaysInMonth) {
        const eligibleCalendarDays = calendarDaysInMonth - joinDay + 1
        days = Math.min(days, eligibleCalendarDays)
        divisorDays = calendarDaysInMonth
      }
    }
  }

  if (days <= 0) return new Decimal(0)
  const ratio = Decimal.min(1, new Decimal(days).div(divisorDays))
  return baseSalary.times(ratio).toDecimalPlaces(2)
}

export function applyEmployeeHike(
  employee: EmployeeProfile,
  newSalaryStr: string,
  hikeDate: string,
  note?: string,
): EmployeeProfile {
  const newSal = parseNonNegativeDecimal(newSalaryStr)
  if (newSal.lte(0)) return employee
  const prevSalStr = parseNonNegativeDecimal(employee.monthlySalary).toFixed(2)
  const entry: EmployeeHikeEntry = {
    id: generateId('hike'),
    date: hikeDate,
    previousSalary: prevSalStr,
    newSalary: newSal.toFixed(2),
    note: note?.trim() || undefined,
  }
  const existingHistory = employee.salaryHistory ?? [
    {
      monthlySalary: prevSalStr,
      effectiveFrom: employee.joiningDate,
      note: 'Initial salary',
    },
  ]
  const nextSalaryHistory: EmployeeSalaryHistoryEntry[] = [
    ...existingHistory,
    {
      monthlySalary: newSal.toFixed(2),
      effectiveFrom: hikeDate,
      note: note?.trim() || undefined,
    },
  ]
  return {
    ...employee,
    monthlySalary: newSal.toFixed(2),
    hikeCount: (employee.hikeCount || 0) + 1,
    hikeHistory: [entry, ...(employee.hikeHistory ?? [])],
    salaryHistory: nextSalaryHistory,
  }
}

export function doesExpenseApplyToMonth(
  expense: ExpenseEntry,
  monthKey: string,
): boolean {
  if (expense.deletedAt) return false
  const startMonth = (expense.effectiveFrom ?? expense.date).slice(0, 7)
  if (expense.effectiveTo && monthKey > expense.effectiveTo.slice(0, 7)) {
    return false
  }
  if (expense.frequency === 'monthly') {
    return startMonth <= monthKey
  }
  return startMonth === monthKey
}

export interface StandaloneReturnAnalysis {
  boxes: number
  sellingRate: Decimal
  expectedSellingTotal: Decimal
  amountReturnedTotal: Decimal
  returnedPerBox: Decimal
  factoryRate: Decimal
  factoryTotal: Decimal
  handlingRetainedTotal: Decimal
  handlingRetainedPerBox: Decimal
  handlingRetainedPct: number
  diffVsFactoryTotal: Decimal
  status: 'deducted' | 'full_refund' | 'overpaid' | 'empty'
}

export function analyzeStandaloneTileReturn(
  tile: InventoryItem | null,
  boxesCount: number,
  amountReturnedStr: string,
  soldRateOverrideStr = '',
): StandaloneReturnAnalysis {
  const boxes = Math.max(0, Math.floor(boxesCount) || 0)
  const sellingRate =
    soldRateOverrideStr.trim() !== ''
      ? parseNonNegativeDecimal(soldRateOverrideStr)
      : parseNonNegativeDecimal(tile?.defaultRate ?? '')
  const factoryRate = parseNonNegativeDecimal(tile?.factoryRate ?? '')
  const expectedSellingTotal = sellingRate.times(boxes)
  const factoryTotal = factoryRate.times(boxes)
  const amountReturnedTotal = parseNonNegativeDecimal(amountReturnedStr)
  const returnedPerBox =
    boxes > 0 ? amountReturnedTotal.div(boxes) : new Decimal(0)

  const handlingRetainedTotal =
    expectedSellingTotal.gt(0) && boxes > 0
      ? expectedSellingTotal.minus(amountReturnedTotal)
      : new Decimal(0)
  const handlingRetainedPerBox =
    boxes > 0 ? handlingRetainedTotal.div(boxes) : new Decimal(0)
  const handlingRetainedPct = expectedSellingTotal.gt(0)
    ? handlingRetainedTotal.div(expectedSellingTotal).times(100).toNumber()
    : 0
  const diffVsFactoryTotal =
    factoryTotal.gt(0) && boxes > 0
      ? amountReturnedTotal.minus(factoryTotal)
      : new Decimal(0)

  let status: StandaloneReturnAnalysis['status'] = 'empty'
  if (boxes > 0 && amountReturnedTotal.gt(0) && expectedSellingTotal.gt(0)) {
    if (handlingRetainedTotal.gt(0)) status = 'deducted'
    else if (handlingRetainedTotal.eq(0)) status = 'full_refund'
    else status = 'overpaid'
  }

  return {
    boxes,
    sellingRate,
    expectedSellingTotal,
    amountReturnedTotal,
    returnedPerBox,
    factoryRate,
    factoryTotal,
    handlingRetainedTotal,
    handlingRetainedPerBox,
    handlingRetainedPct,
    diffVsFactoryTotal,
    status,
  }
}

export function addReturnedBoxesToInventoryChecked(
  inventory: InventoryItem[],
  inventoryItemId: string | null,
  boxesReturned: number,
): { items: InventoryItem[]; discrepancy?: string } {
  const add = Math.max(0, Math.floor(boxesReturned) || 0)
  if (!inventoryItemId || add <= 0) return { items: inventory }
  const exists = inventory.some((item) => item.id === inventoryItemId)
  if (!exists) {
    return {
      items: inventory,
      discrepancy: `Inventory item ${inventoryItemId} not found while adding ${add} returned box(es).`,
    }
  }
  const now = new Date().toISOString()
  return {
    items: inventory.map((item) =>
      item.id === inventoryItemId
        ? {
            ...item,
            boxes: item.boxes + add,
            addedAt: item.addedAt ?? item.updatedAt ?? now,
            updatedAt: now,
          }
        : item,
    ),
  }
}

export function addReturnedBoxesToInventory(
  inventory: InventoryItem[],
  inventoryItemId: string | null,
  boxesReturned: number,
): InventoryItem[] {
  return addReturnedBoxesToInventoryChecked(
    inventory,
    inventoryItemId,
    boxesReturned,
  ).items
}

export function reverseReturnedBoxesFromInventoryChecked(
  inventory: InventoryItem[],
  inventoryItemId: string | null,
  boxesToRemove: number,
): { items: InventoryItem[]; discrepancy?: string } {
  const sub = Math.max(0, Math.floor(boxesToRemove) || 0)
  if (!inventoryItemId || sub <= 0) return { items: inventory }
  const target = inventory.find((item) => item.id === inventoryItemId)
  if (!target) {
    return {
      items: inventory,
      discrepancy: `Inventory item ${inventoryItemId} not found while reversing ${sub} returned box(es).`,
    }
  }
  const discrepancy =
    target.boxes < sub
      ? `Inventory item "${target.name}" only has ${target.boxes} boxes; cannot cleanly reverse ${sub} boxes.`
      : undefined
  const now = new Date().toISOString()
  return {
    items: inventory.map((item) =>
      item.id === inventoryItemId
        ? {
            ...item,
            boxes: Math.max(0, item.boxes - sub),
            addedAt: item.addedAt ?? item.updatedAt ?? now,
            updatedAt: now,
          }
        : item,
    ),
    discrepancy,
  }
}

export function reverseReturnedBoxesFromInventory(
  inventory: InventoryItem[],
  inventoryItemId: string | null,
  boxesToRemove: number,
): InventoryItem[] {
  return reverseReturnedBoxesFromInventoryChecked(
    inventory,
    inventoryItemId,
    boxesToRemove,
  ).items
}

export function validateLinkedReturnBoxes(
  bill: SavedBill,
  itemIndexOrId: number | string,
  requestedBoxes: number,
  alreadyReturnedBoxes = 0,
  overrideReason?: string,
): { valid: boolean; maxReturnable: number; error?: string } {
  const item =
    typeof itemIndexOrId === 'number'
      ? bill.items[itemIndexOrId]
      : bill.items.find(
          (it) =>
            it.id === itemIndexOrId || it.inventoryItemId === itemIndexOrId,
        )
  if (!item) {
    return {
      valid: false,
      maxReturnable: 0,
      error: 'Linked bill item not found.',
    }
  }
  const sold = item.soldBoxes ?? item.boxes
  const returnedSoFar = Math.max(
    alreadyReturnedBoxes,
    item.returnedBoxes ?? 0,
  )
  const maxReturnable = Math.max(0, sold - returnedSoFar)
  if (requestedBoxes <= maxReturnable || (overrideReason && overrideReason.trim().length > 0)) {
    return { valid: true, maxReturnable }
  }
  return {
    valid: false,
    maxReturnable,
    error: `Requested ${requestedBoxes} boxes exceeds net returnable ${maxReturnable} boxes (sold ${sold}, already returned ${returnedSoFar}). Provide an override reason to proceed.`,
  }
}

export function restoreInventoryFromBill(
  inventory: InventoryItem[],
  bill: SavedBill,
): InventoryItem[] {
  const restoreMap = new Map<string, number>()
  for (const item of bill.items) {
    if (!item.inventoryItemId) continue
    const netBoxes =
      item.soldBoxes !== undefined
        ? Math.max(0, item.soldBoxes - (item.returnedBoxes ?? 0))
        : Math.max(0, item.boxes)
    if (netBoxes <= 0) continue
    restoreMap.set(
      item.inventoryItemId,
      (restoreMap.get(item.inventoryItemId) ?? 0) + netBoxes,
    )
  }
  if (restoreMap.size === 0) return inventory

  const now = new Date().toISOString()
  return inventory.map((inv) => {
    const add = restoreMap.get(inv.id)
    if (!add) return inv
    return {
      ...inv,
      boxes: inv.boxes + add,
      addedAt: inv.addedAt ?? inv.updatedAt ?? now,
      updatedAt: now,
    }
  })
}

export interface BillReturnPreview {
  totalBoxesReturned: number
  remainingTotalBoxes: number
  returnListedValue: Decimal
  returnEffectiveAmount: Decimal
  newSubtotalBeforeDiscount: Decimal
  newGrandTotal: Decimal
  newDiscountAmount: Decimal
  newPendingCredit: Decimal
  refundDueToCustomer: Decimal
}

export function computeBillReturnPreview(
  bill: SavedBill,
  returnQtyByIndex: Record<number, number>,
): BillReturnPreview {
  const oldGrandTotal = parseNonNegativeDecimal(bill.grandTotal)
  let oldListedSum = new Decimal(0)
  for (const it of bill.items) {
    oldListedSum = oldListedSum.plus(parseNonNegativeDecimal(it.lineTotal))
  }
  const effectiveRatio =
    oldListedSum.gt(0) && !oldListedSum.eq(oldGrandTotal)
      ? oldGrandTotal.div(oldListedSum)
      : new Decimal(1)

  let totalBoxesReturned = 0
  let remainingTotalBoxes = 0
  let returnListedValue = new Decimal(0)
  let newSubtotalBeforeDiscount = new Decimal(0)

  bill.items.forEach((it, idx) => {
    const req = Math.floor(returnQtyByIndex[idx] || 0)
    const retQty = Math.max(0, Math.min(it.boxes, req))
    const keptQty = Math.max(0, it.boxes - retQty)
    const rateDec = parseNonNegativeDecimal(it.ratePerBox)

    totalBoxesReturned += retQty
    remainingTotalBoxes += keptQty
    returnListedValue = returnListedValue.plus(rateDec.times(retQty))
    newSubtotalBeforeDiscount = newSubtotalBeforeDiscount.plus(
      rateDec.times(keptQty),
    )
  })

  const returnEffectiveAmount =
    remainingTotalBoxes === 0
      ? oldGrandTotal
      : Decimal.min(
          oldGrandTotal,
          returnListedValue.times(effectiveRatio).toDecimalPlaces(2),
        )
  const newGrandTotal = Decimal.max(0, oldGrandTotal.minus(returnEffectiveAmount))
  const newDiscountAmount = Decimal.max(
    0,
    newSubtotalBeforeDiscount.minus(newGrandTotal),
  )

  const creditSt = getBillCreditStatus(bill)
  let newPendingCredit = new Decimal(0)
  let refundDueToCustomer = new Decimal(0)

  if (creditSt.isCreditBill) {
    if (creditSt.totalPaid.gt(newGrandTotal)) {
      refundDueToCustomer = creditSt.totalPaid.minus(newGrandTotal)
      newPendingCredit = new Decimal(0)
    } else {
      newPendingCredit = newGrandTotal.minus(creditSt.totalPaid)
    }
  } else {
    refundDueToCustomer = returnEffectiveAmount
  }

  return {
    totalBoxesReturned,
    remainingTotalBoxes,
    returnListedValue,
    returnEffectiveAmount,
    newSubtotalBeforeDiscount,
    newGrandTotal,
    newDiscountAmount,
    newPendingCredit,
    refundDueToCustomer,
  }
}

export function applyBillBoxReturn(
  inventory: InventoryItem[],
  bill: SavedBill,
  returnQtyByIndex: Record<number, number>,
  returnDate: string,
): {
  updatedInventory: InventoryItem[]
  updatedBill: SavedBill
  preview: BillReturnPreview
} {
  const preview = computeBillReturnPreview(bill, returnQtyByIndex)
  if (preview.totalBoxesReturned <= 0) {
    return { updatedInventory: inventory, updatedBill: bill, preview }
  }

  const restoreMap = new Map<string, number>()
  const invMap = new Map(inventory.map((i) => [i.id, i]))
  const oldGrandTotal = parseNonNegativeDecimal(bill.grandTotal)
  let oldListedSum = new Decimal(0)
  for (const it of bill.items) {
    oldListedSum = oldListedSum.plus(parseNonNegativeDecimal(it.lineTotal))
  }
  const effectiveRatio =
    oldListedSum.gt(0) && !oldListedSum.eq(oldGrandTotal)
      ? oldGrandTotal.div(oldListedSum)
      : new Decimal(1)

  const updatedItems = bill.items.map((it, idx) => {
    const req = Math.floor(returnQtyByIndex[idx] || 0)
    const retQty = Math.max(0, Math.min(it.boxes, req))
    if (retQty > 0 && it.inventoryItemId) {
      restoreMap.set(
        it.inventoryItemId,
        (restoreMap.get(it.inventoryItemId) ?? 0) + retQty,
      )
    }
    const keptQty = Math.max(0, it.boxes - retQty)
    const rateDec = parseNonNegativeDecimal(it.ratePerBox)
    const soldBoxes = it.soldBoxes ?? it.boxes
    const returnedBoxes = (it.returnedBoxes ?? 0) + retQty
    return {
      ...it,
      boxes: keptQty,
      soldBoxes,
      returnedBoxes,
      lineTotal: rateDec.times(keptQty).toFixed(2),
    }
  })

  const now = new Date().toISOString()
  const updatedInventory = inventory.map((inv) => {
    const add = restoreMap.get(inv.id)
    if (!add) return inv
    return {
      ...inv,
      boxes: inv.boxes + add,
      addedAt: inv.addedAt ?? inv.updatedAt ?? now,
      updatedAt: now,
    }
  })

  // Recompute tracked factory cost & profit cleanly on remaining items
  let totalFactoryCost: string | undefined = bill.totalFactoryCost
  let netProfit: string | undefined = bill.netProfit
  let netProfitPct: string | undefined = bill.netProfitPct

  if (bill.totalFactoryCost !== undefined) {
    let costedCost = new Decimal(0)
    let costedEffectiveRev = new Decimal(0)
    let costedCount = 0
    for (const it of updatedItems) {
      if (it.boxes <= 0 || !it.inventoryItemId) continue
      const inv = invMap.get(it.inventoryItemId)
      const fRate = inv ? parseNonNegativeDecimal(inv.factoryRate ?? '') : new Decimal(0)
      if (fRate.gt(0)) {
        costedCount++
        costedCost = costedCost.plus(fRate.times(it.boxes))
        costedEffectiveRev = costedEffectiveRev.plus(
          parseNonNegativeDecimal(it.lineTotal).times(effectiveRatio),
        )
      }
    }
    if (costedCount > 0 && costedCost.gt(0)) {
      const np = costedEffectiveRev.minus(costedCost)
      totalFactoryCost = costedCost.toFixed(2)
      netProfit = np.toFixed(2)
      netProfitPct = costedEffectiveRev.gt(0)
        ? np.div(costedEffectiveRev).times(100).toFixed(2)
        : '0.00'
    } else if (preview.remainingTotalBoxes === 0) {
      totalFactoryCost = '0.00'
      netProfit = '0.00'
      netProfitPct = '0.00'
    }
  }

  // Adjust initial / ledger payments if credit bill's new grandTotal dropped below paid total
  let amountPaidInitial = bill.amountPaidInitial
  let creditPayments = bill.creditPayments
  let paymentSplit = bill.paymentSplit
  const st = getBillCreditStatus(bill)
  if (st.isCreditBill) {
    if (st.totalPaid.gt(preview.newGrandTotal)) {
      let allowedPaid = preview.newGrandTotal
      const adjInit = Decimal.min(st.initialPaid, allowedPaid)
      amountPaidInitial = adjInit.toFixed(2)
      allowedPaid = allowedPaid.minus(adjInit)

      if (bill.paymentSplit) {
        const cashDec = parseNonNegativeDecimal(bill.paymentSplit.cashPaid)
        const upiDec = parseNonNegativeDecimal(bill.paymentSplit.upiPaid)
        const keptCash = Decimal.min(cashDec, adjInit)
        const keptUpi = Decimal.min(upiDec, adjInit.minus(keptCash))
        paymentSplit = {
          cashPaid: keptCash.toFixed(2),
          upiPaid: keptUpi.toFixed(2),
          creditBalance: '0.00',
        }
      }

      if (bill.creditPayments) {
        creditPayments = bill.creditPayments.map((cp) => {
          const amt = parseNonNegativeDecimal(cp.amount)
          const kept = Decimal.min(amt, allowedPaid)
          allowedPaid = allowedPaid.minus(kept)
          return { ...cp, amount: kept.toFixed(2) }
        })
      }
    } else if (bill.paymentSplit) {
      paymentSplit = {
        ...bill.paymentSplit,
        creditBalance: preview.newPendingCredit.toFixed(2),
      }
    }
  } else {
    amountPaidInitial = preview.newGrandTotal.toFixed(2)
    if (bill.paymentSplit) {
      const cashDec = parseNonNegativeDecimal(bill.paymentSplit.cashPaid)
      const upiDec = parseNonNegativeDecimal(bill.paymentSplit.upiPaid)
      const keptCash = Decimal.min(cashDec, preview.newGrandTotal)
      const keptUpi = Decimal.min(upiDec, preview.newGrandTotal.minus(keptCash))
      paymentSplit = {
        cashPaid: keptCash.toFixed(2),
        upiPaid: keptUpi.toFixed(2),
        creditBalance: '0.00',
      }
    }
  }

  const returnLog: BillReturnEntry = {
    id: generateId('ret'),
    date: returnDate,
    boxesReturned: preview.totalBoxesReturned,
    amountAdjusted: preview.returnEffectiveAmount.toFixed(2),
    refundDue: preview.refundDueToCustomer.toFixed(2),
    createdAt: now,
  }

  const updatedBill: SavedBill = {
    ...bill,
    items: updatedItems,
    totalBoxes: preview.remainingTotalBoxes,
    subtotalBeforeDiscount: preview.newSubtotalBeforeDiscount.toFixed(2),
    discountAmount: preview.newDiscountAmount.toFixed(2),
    grandTotal: preview.newGrandTotal.toFixed(2),
    amountPaidInitial,
    ...(paymentSplit ? { paymentSplit } : {}),
    creditPayments,
    totalFactoryCost,
    netProfit,
    netProfitPct,
    returns: [...(bill.returns ?? []), returnLog],
  }

  return { updatedInventory, updatedBill, preview }
}
