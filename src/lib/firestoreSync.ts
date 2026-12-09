import Decimal from 'decimal.js'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type QueryDocumentSnapshot,
  type Transaction,
  type Unsubscribe,
} from 'firebase/firestore'
import { auth, db, isFirebaseConfigured } from './firebase'
import { parseNonNegativeDecimal, tryParseNonNegativeDecimal } from './tileCalculator'
import {
  BILLS_STORAGE_KEY,
  createDefaultProfitTiers,
  createSampleInventorySeed,
  EMPLOYEES_STORAGE_KEY,
  EXPENSES_STORAGE_KEY,
  formatAutoInvoiceNumber,
  generateId,
  getBillCreditStatus,
  INVENTORY_STORAGE_KEY,
  INVOICE_SEQ_STORAGE_KEY,
  isValidIsoDate,
  loadEmployees,
  loadExpenses,
  loadInventory,
  loadNextInvoiceSerial,
  loadProfitTiers,
  loadSavedBillsWithQuarantine,
  loadTileReturns,
  PROFIT_TIERS_STORAGE_KEY,
  QUARANTINE_STORAGE_KEY,
  TILE_RETURNS_STORAGE_KEY,
  validateLinkedReturnBoxes,
  type AdvanceBooking,
  type AdvanceBookingItem,
  type AdvanceBookingStatus,
  type AuditLogEntry,
  type CreditPaymentEntry,
  type CustomerRecord,
  type EmployeeProfile,
  type ExpenseEntry,
  type InventoryItem,
  type PaymentMode,
  type PaymentSplit,
  type ProfitThresholdTier,
  type QuarantinedRecord,
  type ReturnedExchangeItem,
  type SavedBill,
  type StockAdjustment,
  type StockAdjustmentReason,
  type TileReturnRecord,
} from './inventoryStore'
import {
  DEFAULT_APPROVAL_RULES,
  type ApprovalRules,
  type DraftBillRecord,
  type DraftBillStatus,
} from './approvalWorkflow'

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP })

export type UserRole = 'owner' | 'employee'

export interface ShopCounters {
  nextInvoiceSerial: number
  updatedAt?: string
}

export interface ShopSettings {
  profitTiers: ProfitThresholdTier[]
  shopName?: string
  updatedAt?: string
}

export interface ShopSyncHandlers {
  onInventoryPublic?: (items: InventoryItem[]) => void
  onTilesPricing?: (pricingById: Record<string, { factoryRate?: string; defaultRate?: string }>) => void
  onBills?: (bills: SavedBill[]) => void
  onBillsCursor?: (cursor: QueryDocumentSnapshot<DocumentData> | null, hasMore: boolean) => void
  onReturns?: (returns: TileReturnRecord[]) => void
  onCounters?: (counters: ShopCounters) => void
  onExpenses?: (expenses: ExpenseEntry[]) => void
  onEmployees?: (employees: EmployeeProfile[]) => void
  onCustomers?: (customers: CustomerRecord[]) => void
  onSettings?: (settings: ShopSettings) => void
  onApprovalRules?: (rules: ApprovalRules) => void
  onDraftBills?: (drafts: DraftBillRecord[]) => void
  onAdvanceBookings?: (bookings: AdvanceBooking[]) => void
  onStockAdjustments?: (adjustments: StockAdjustment[]) => void
  onAuditLog?: (entries: AuditLogEntry[]) => void
  onQuarantine?: (records: QuarantinedRecord[]) => void
  onError?: (scope: string, error: Error) => void
}

export interface SubscribeShopDataOptions {
  billsWindowDays?: number
  billsStartDate?: string
  billsPageSize?: number
}

const DEFAULT_BILLS_WINDOW_DAYS = 90
const DEFAULT_BILLS_PAGE_SIZE = 100

const MIGRATION_LOCAL_FLAG = 'sri_rangam_traders_firestore_migrated_v1'

function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefined(item)) as unknown as T
  }
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v)
      }
    }
    return out as T
  }
  return value
}

function mapPublicTileDoc(id: string, data: DocumentData): InventoryItem {
  const boxes =
    typeof data.boxesInStock === 'number'
      ? data.boxesInStock
      : typeof data.boxes === 'number'
        ? data.boxes
        : 0
  return {
    id,
    name: typeof data.name === 'string' ? data.name : 'Tile',
    size: typeof data.size === 'string' ? data.size : '2 × 4 ft',
    category: typeof data.category === 'string' ? (data.category as InventoryItem['category']) : 'Floor',
    boxes: Math.max(0, Math.floor(boxes)),
    defaultRate: typeof data.defaultRate === 'string' ? data.defaultRate : String(data.defaultRate ?? ''),
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
    addedAt: typeof data.addedAt === 'string' ? data.addedAt : undefined,
    itemType: data.itemType === 'general' ? 'general' : undefined,
    unitLabel: typeof data.unitLabel === 'string' ? data.unitLabel : undefined,
    weight: typeof data.weight === 'string' ? data.weight : undefined,
  }
}

export function normalizeCustomerDocId(
  customerName: string,
  customerPhone?: string,
): string {
  const digits = (customerPhone ?? '').replace(/\D/g, '')
  if (digits.length >= 10) {
    return `cust_${digits.slice(-10)}`
  }
  const slug = (customerName ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
  if (slug) {
    return `cust_name_${slug}`
  }
  if (digits.length > 0) {
    return `cust_${digits}`
  }
  return 'cust_name_walk_in'
}

export function formatBillSmsPreview(bill: {
  invoiceNumber: string
  customerName: string
  grandTotal: string
  paymentSplit?: PaymentSplit
  billType?: string
}): string {
  const name = bill.customerName?.trim() || 'Customer'
  const total = parseNonNegativeDecimal(String(bill.grandTotal ?? '0')).toFixed(2)
  const typeTag =
    bill.billType === 'exchange'
      ? ' (Exchange)'
      : bill.billType === 'advance_converted'
        ? ' (Advance Converted)'
        : ''

  const parts: string[] = []
  if (bill.paymentSplit) {
    const cash = parseNonNegativeDecimal(String(bill.paymentSplit.cashPaid ?? '0'))
    const upi = parseNonNegativeDecimal(String(bill.paymentSplit.upiPaid ?? '0'))
    const credit = parseNonNegativeDecimal(String(bill.paymentSplit.creditBalance ?? '0'))
    if (cash.gt(0)) parts.push(`Cash Rs.${cash.toFixed(2)}`)
    if (upi.gt(0)) parts.push(`UPI Rs.${upi.toFixed(2)}`)
    if (credit.gt(0)) parts.push(`Balance Due Rs.${credit.toFixed(2)}`)
  }
  const splitSummary = parts.length > 0 ? ` [${parts.join(', ')}]` : ''
  return `Sri Rangam Traders: Thank you ${name}! Invoice ${bill.invoiceNumber}${typeTag} Total Rs.${total}${splitSummary}.`
}

function buildSmsMetadata(bill: {
  invoiceNumber: string
  customerName: string
  customerPhone?: string
  grandTotal: string
  paymentSplit?: PaymentSplit
  billType?: string
}): {
  smsSent: boolean
  smsStatus: 'pending' | 'sent' | 'skipped_no_phone'
  smsSentAt: string | null
  smsSkippedReason?: string
  smsTextPreview: string
} {
  const smsTextPreview = formatBillSmsPreview(bill)
  const phoneDigits = (bill.customerPhone ?? '').replace(/\D/g, '')
  if (phoneDigits.length < 10) {
    return {
      smsSent: false,
      smsStatus: 'skipped_no_phone',
      smsSentAt: null,
      smsSkippedReason: 'no_phone',
      smsTextPreview,
    }
  }
  return {
    smsSent: false,
    smsStatus: 'pending',
    smsSentAt: null,
    smsTextPreview,
  }
}

function writeAuditLogInTx(
  tx: Transaction,
  firestore: Firestore,
  entry: {
    action: string
    entityType: string
    entityId: string
    details: string
    performedByUid?: string
    now: string
  },
): void {
  const logId = generateId('audit')
  const logRef = doc(firestore, 'auditLog', logId)
  tx.set(logRef, {
    id: logId,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    details: entry.details,
    performedByUid: entry.performedByUid || auth?.currentUser?.uid || 'system',
    createdAt: entry.now,
    createdAtServer: serverTimestamp(),
  })
}

function requireNonNegativeDecimal(
  value: string | number | undefined | null,
  fieldName = 'amount',
  defaultWhenEmpty = '0',
): Decimal {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
    const fallback = tryParseNonNegativeDecimal(defaultWhenEmpty)
    if (!fallback) {
      throw new Error(`Invalid decimal ${fieldName}: "${String(value ?? '')}"`)
    }
    return fallback
  }
  const parsed = tryParseNonNegativeDecimal(value)
  if (!parsed) {
    throw new Error(`Invalid decimal ${fieldName}: "${String(value)}"`)
  }
  return parsed
}

function normalizePaymentSplit(split: PaymentSplit): PaymentSplit {
  return {
    cashPaid: requireNonNegativeDecimal(split.cashPaid, 'cashPaid').toFixed(2),
    upiPaid: requireNonNegativeDecimal(split.upiPaid, 'upiPaid').toFixed(2),
    creditBalance: requireNonNegativeDecimal(split.creditBalance, 'creditBalance').toFixed(2),
  }
}

function resolvePaymentSplit(bill: {
  paymentMode: PaymentMode
  grandTotal: string
  paymentSplit?: PaymentSplit
  amountPaidInitial?: string
  initialPaidMode?: 'Cash' | 'UPI'
}): PaymentSplit {
  if (bill.paymentSplit) {
    return normalizePaymentSplit(bill.paymentSplit)
  }
  const grandDec = requireNonNegativeDecimal(bill.grandTotal, 'grandTotal')
  if (bill.paymentMode === 'UPI') {
    return { cashPaid: '0.00', upiPaid: grandDec.toFixed(2), creditBalance: '0.00' }
  }
  if (bill.paymentMode === 'Credit / Balance') {
    const paidInit = Decimal.min(
      grandDec,
      requireNonNegativeDecimal(bill.amountPaidInitial, 'amountPaidInitial'),
    )
    const creditBal = Decimal.max(0, grandDec.minus(paidInit))
    if (bill.initialPaidMode === 'UPI') {
      return {
        cashPaid: '0.00',
        upiPaid: paidInit.toFixed(2),
        creditBalance: creditBal.toFixed(2),
      }
    }
    return {
      cashPaid: paidInit.toFixed(2),
      upiPaid: '0.00',
      creditBalance: creditBal.toFixed(2),
    }
  }
  return { cashPaid: grandDec.toFixed(2), upiPaid: '0.00', creditBalance: '0.00' }
}

export function computeAdvanceBookingStockDeltas(
  oldItems: AdvanceBookingItem[],
  newItems: AdvanceBookingItem[],
): Map<string, number> {
  const oldByItem = new Map<string, number>()
  for (const item of oldItems) {
    if (!item.inventoryItemId) continue
    const qty = Math.max(0, Math.floor(item.boxes) || 0)
    oldByItem.set(item.inventoryItemId, (oldByItem.get(item.inventoryItemId) ?? 0) + qty)
  }

  const newByItem = new Map<string, number>()
  for (const item of newItems) {
    if (!item.inventoryItemId) continue
    const qty = Math.max(0, Math.floor(item.boxes) || 0)
    newByItem.set(item.inventoryItemId, (newByItem.get(item.inventoryItemId) ?? 0) + qty)
  }

  const allIds = new Set([...oldByItem.keys(), ...newByItem.keys()])
  const deltas = new Map<string, number>()
  for (const id of allIds) {
    const delta = (newByItem.get(id) ?? 0) - (oldByItem.get(id) ?? 0)
    if (delta !== 0) {
      deltas.set(id, delta)
    }
  }
  return deltas
}

export function computeExchangeTotals(
  returnedItems: ReturnedExchangeItem[],
  newItems: Array<{ boxes: number; ratePerBox: string; lineTotal?: string }>,
  discountAmount = '0',
): {
  returnCreditTotal: string
  newItemsTotal: string
  discountAmount: string
  netPayable: string
} {
  let returnCreditDec = new Decimal(0)
  for (const ret of returnedItems) {
    const line =
      ret.lineTotal !== undefined && ret.lineTotal !== ''
        ? requireNonNegativeDecimal(ret.lineTotal, 'returnedItem.lineTotal')
        : requireNonNegativeDecimal(ret.ratePerBox, 'returnedItem.ratePerBox').times(
            Math.max(0, Math.floor(ret.boxesReturned) || 0),
          )
    returnCreditDec = returnCreditDec.plus(line)
  }

  let newItemsDec = new Decimal(0)
  for (const item of newItems) {
    const line =
      item.lineTotal !== undefined && item.lineTotal !== ''
        ? requireNonNegativeDecimal(item.lineTotal, 'newItem.lineTotal')
        : requireNonNegativeDecimal(item.ratePerBox, 'newItem.ratePerBox').times(
            Math.max(0, Math.floor(item.boxes) || 0),
          )
    newItemsDec = newItemsDec.plus(line)
  }

  const discountDec = requireNonNegativeDecimal(discountAmount, 'discountAmount')
  const netPayableDec = Decimal.max(0, newItemsDec.minus(discountDec).minus(returnCreditDec))

  return {
    returnCreditTotal: returnCreditDec.toFixed(2),
    newItemsTotal: newItemsDec.toFixed(2),
    discountAmount: discountDec.toFixed(2),
    netPayable: netPayableDec.toFixed(2),
  }
}

export function computeBillsCutoffDate(windowDays = DEFAULT_BILLS_WINDOW_DAYS): string {
  const days = Math.max(1, Math.floor(windowDays))
  const dt = new Date()
  dt.setUTCDate(dt.getUTCDate() - days)
  return dt.toISOString().slice(0, 10)
}

export interface FetchOlderBillsOptions {
  role?: UserRole
  pageSize?: number
  cursor?: QueryDocumentSnapshot<DocumentData> | null
  beforeDate?: string
  uid?: string | null
}

export interface FetchOlderBillsResult {
  bills: SavedBill[]
  lastCursor: QueryDocumentSnapshot<DocumentData> | null
  hasMore: boolean
}

/**
 * Fetches an older page of bills using Firestore `startAfter` cursor pagination.
 */
export async function fetchOlderBills(
  options: FetchOlderBillsOptions = {},
): Promise<FetchOlderBillsResult> {
  if (!isFirebaseConfigured || !db) {
    return { bills: [], lastCursor: null, hasMore: false }
  }
  const pageSize = Math.max(1, Math.floor(options.pageSize ?? 50))
  const constraints = []

  if (options.role === 'employee' && options.uid) {
    constraints.push(where('createdByUid', '==', options.uid))
  }
  if (options.beforeDate && isValidIsoDate(options.beforeDate)) {
    constraints.push(where('date', '<', options.beforeDate))
  }
  constraints.push(orderBy('date', 'desc'))
  if (options.cursor) {
    constraints.push(startAfter(options.cursor))
  }
  constraints.push(limit(pageSize + 1))

  const snap = await getDocs(query(collection(db, 'bills'), ...constraints))
  const hasMore = snap.docs.length > pageSize
  const pageDocs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs
  const bills = pageDocs.map((d) => ({ ...(d.data() as SavedBill), id: d.id }))
  const lastCursor = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null

  return { bills, lastCursor, hasMore }
}

/**
 * Subscribes to Firestore collections scoped strictly by user role.
 * Uses configurable date-window + cursor pagination for bills while keeping
 * all unpaid credit bills and all active advance bookings loaded.
 */
export function subscribeShopData(
  role: UserRole,
  handlers: ShopSyncHandlers,
  options: SubscribeShopDataOptions = {},
): () => void {
  if (!isFirebaseConfigured || !db) {
    return () => {}
  }

  const unsubs: Unsubscribe[] = []
  const handleErr = (scope: string) => (err: Error) => {
    handlers.onError?.(scope, err)
  }

  // 1. Public tile catalog & live stock (both roles)
  unsubs.push(
    onSnapshot(
      collection(db, 'tiles_public'),
      (snap) => {
        const items = snap.docs.map((d) => mapPublicTileDoc(d.id, d.data()))
        handlers.onInventoryPublic?.(items)
      },
      handleErr('tiles_public'),
    ),
  )

  const currentUid = auth?.currentUser?.uid ?? null
  const cutoffDate =
    options.billsStartDate && isValidIsoDate(options.billsStartDate)
      ? options.billsStartDate
      : computeBillsCutoffDate(options.billsWindowDays ?? DEFAULT_BILLS_WINDOW_DAYS)
  const billsPageSize = Math.max(1, Math.floor(options.billsPageSize ?? DEFAULT_BILLS_PAGE_SIZE))

  // 2. Bills: configurable date-windowed query + all unpaid credit bills merged by id
  if (role === 'owner' || currentUid) {
    let windowBills: SavedBill[] = []
    let creditBills: SavedBill[] = []

    const emitMergedBills = () => {
      const merged = new Map<string, SavedBill>()
      for (const b of creditBills) {
        merged.set(b.id, b)
      }
      for (const b of windowBills) {
        merged.set(b.id, b)
      }
      const sorted = Array.from(merged.values()).sort((a, b) =>
        b.date.localeCompare(a.date),
      )
      handlers.onBills?.(sorted)
    }

    const windowBillsQuery =
      role === 'employee' && currentUid
        ? query(
            collection(db, 'bills'),
            where('createdByUid', '==', currentUid),
          )
        : query(
            collection(db, 'bills'),
            where('date', '>=', cutoffDate),
            orderBy('date', 'desc'),
            limit(billsPageSize + 1),
          )

    unsubs.push(
      onSnapshot(
        windowBillsQuery,
        (snap) => {
          if (role === 'owner') {
            const hasMore = snap.docs.length > billsPageSize
            const docs = hasMore ? snap.docs.slice(0, billsPageSize) : snap.docs
            windowBills = docs.map((d) => ({ ...(d.data() as SavedBill), id: d.id }))
            const cursor = docs.length > 0 ? docs[docs.length - 1] : null
            handlers.onBillsCursor?.(cursor, hasMore)
          } else {
            windowBills = snap.docs.map((d) => ({ ...(d.data() as SavedBill), id: d.id }))
            handlers.onBillsCursor?.(null, false)
          }
          emitMergedBills()
        },
        handleErr('bills'),
      ),
    )

    if (role === 'owner') {
      const unpaidCreditQuery = query(
        collection(db, 'bills'),
        where('paymentMode', '==', 'Credit / Balance'),
      )
      unsubs.push(
        onSnapshot(
          unpaidCreditQuery,
          (snap) => {
            creditBills = snap.docs.map((d) => ({ ...(d.data() as SavedBill), id: d.id }))
            emitMergedBills()
          },
          handleErr('bills_credit'),
        ),
      )
    }
  }

  // 3. Returns
  const returnsQuery =
    role === 'employee' && currentUid
      ? query(
          collection(db, 'returns'),
          where('createdByUid', '==', currentUid),
        )
      : query(collection(db, 'returns'), orderBy('date', 'desc'))

  if (role === 'owner' || currentUid) {
    unsubs.push(
      onSnapshot(
        returnsQuery,
        (snap) => {
          const returns = snap.docs
            .map((d) => ({ ...(d.data() as TileReturnRecord), id: d.id }))
            .sort((a, b) => b.date.localeCompare(a.date))
          handlers.onReturns?.(returns)
        },
        handleErr('returns'),
      ),
    )
  }

  // 4. Counters (invoice serial)
  unsubs.push(
    onSnapshot(
      doc(db, 'meta', 'counters'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data()
          const serial =
            typeof data.nextInvoiceSerial === 'number' && data.nextInvoiceSerial >= 1
              ? Math.floor(data.nextInvoiceSerial)
              : 1
          handlers.onCounters?.({
            nextInvoiceSerial: serial,
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
          })
        } else {
          handlers.onCounters?.({ nextInvoiceSerial: 1 })
        }
      },
      handleErr('meta/counters'),
    ),
  )

  // 5. Approval rules (both roles; defaults to DEFAULT_APPROVAL_RULES if doc doesn't exist)
  unsubs.push(
    onSnapshot(
      doc(db, 'settings', 'approvalRules'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data()
          handlers.onApprovalRules?.({
            highValueLimit:
              typeof data.highValueLimit === 'number' && Number.isFinite(data.highValueLimit)
                ? data.highValueLimit
                : DEFAULT_APPROVAL_RULES.highValueLimit,
            minMarginRetentionPercent:
              typeof data.minMarginRetentionPercent === 'number' &&
              Number.isFinite(data.minMarginRetentionPercent)
                ? data.minMarginRetentionPercent
                : DEFAULT_APPROVAL_RULES.minMarginRetentionPercent,
            requireApprovalOnCredit:
              typeof data.requireApprovalOnCredit === 'boolean'
                ? data.requireApprovalOnCredit
                : DEFAULT_APPROVAL_RULES.requireApprovalOnCredit,
            updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
          })
        } else {
          handlers.onApprovalRules?.(DEFAULT_APPROVAL_RULES)
        }
      },
      handleErr('settings/approvalRules'),
    ),
  )

  // 6. Draft bills & approval queue (bounded by limit(100); employees only query their own without composite index)
  const draftBillsQuery =
    role === 'employee' && currentUid
      ? query(
          collection(db, 'draftBills'),
          where('createdByUid', '==', currentUid),
          limit(100),
        )
      : query(collection(db, 'draftBills'), orderBy('updatedAt', 'desc'), limit(100))

  if (role === 'owner' || currentUid) {
    unsubs.push(
      onSnapshot(
        draftBillsQuery,
        (snap) => {
          const drafts = snap.docs
            .map((d) => ({ ...(d.data() as DraftBillRecord), id: d.id }))
            .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''))
          handlers.onDraftBills?.(drafts)
        },
        handleErr('draftBills'),
      ),
    )

    // 7. Advance bookings (all active bookings kept fully loaded for both roles; owner gets full history)
    const advanceBookingsQuery =
      role === 'owner'
        ? query(collection(db, 'advanceBookings'), orderBy('createdAt', 'desc'))
        : query(collection(db, 'advanceBookings'), where('status', '==', 'active'))

    unsubs.push(
      onSnapshot(
        advanceBookingsQuery,
        (snap) => {
          const bookings = snap.docs
            .map((d) => ({ ...(d.data() as AdvanceBooking), id: d.id }))
            .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
          handlers.onAdvanceBookings?.(bookings)
        },
        handleErr('advanceBookings'),
      ),
    )

    // 8. Stock adjustments (damage / breakage logs)
    const stockAdjustmentsQuery =
      role === 'owner'
        ? query(collection(db, 'stockAdjustments'), orderBy('createdAt', 'desc'))
        : query(
            collection(db, 'stockAdjustments'),
            where('createdByUid', '==', currentUid),
          )

    unsubs.push(
      onSnapshot(
        stockAdjustmentsQuery,
        (snap) => {
          const adjustments = snap.docs
            .map((d) => ({ ...(d.data() as StockAdjustment), id: d.id }))
            .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
          handlers.onStockAdjustments?.(adjustments)
        },
        handleErr('stockAdjustments'),
      ),
    )
  }

  // Owner-only private collections
  if (role === 'owner') {
    unsubs.push(
      onSnapshot(
        collection(db, 'tiles_pricing'),
        (snap) => {
          const pricing: Record<string, { factoryRate?: string; defaultRate?: string }> = {}
          for (const d of snap.docs) {
            const data = d.data()
            pricing[d.id] = {
              factoryRate: typeof data.factoryRate === 'string' ? data.factoryRate : undefined,
              defaultRate: typeof data.defaultRate === 'string' ? data.defaultRate : undefined,
            }
          }
          handlers.onTilesPricing?.(pricing)
        },
        handleErr('tiles_pricing'),
      ),
    )

    unsubs.push(
      onSnapshot(
        query(collection(db, 'expenses'), orderBy('date', 'desc'), limit(300)),
        (snap) => {
          const expenses = snap.docs
            .map((d) => ({ ...(d.data() as ExpenseEntry), id: d.id }))
            .filter((e) => !e.deletedAt)
          handlers.onExpenses?.(expenses)
        },
        handleErr('expenses'),
      ),
    )

    unsubs.push(
      onSnapshot(
        collection(db, 'employees'),
        (snap) => {
          const employees = snap.docs.map((d) => ({
            ...(d.data() as EmployeeProfile),
            id: d.id,
          }))
          handlers.onEmployees?.(employees)
        },
        handleErr('employees'),
      ),
    )

    unsubs.push(
      onSnapshot(
        collection(db, 'customers'),
        (snap) => {
          const customers = snap.docs.map((d) => ({
            ...(d.data() as CustomerRecord),
            id: d.id,
          }))
          handlers.onCustomers?.(customers)
        },
        handleErr('customers'),
      ),
    )

    unsubs.push(
      onSnapshot(
        doc(db, 'settings', 'shop'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data()
            handlers.onSettings?.({
              profitTiers: Array.isArray(data.profitTiers)
                ? (data.profitTiers as ProfitThresholdTier[])
                : createDefaultProfitTiers(),
              shopName: typeof data.shopName === 'string' ? data.shopName : undefined,
              updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
            })
          }
        },
        handleErr('settings/shop'),
      ),
    )

    unsubs.push(
      onSnapshot(
        query(collection(db, 'quarantine'), orderBy('quarantinedAt', 'desc'), limit(100)),
        (snap) => {
          const records = snap.docs.map((d) => ({
            ...(d.data() as QuarantinedRecord),
            id: d.id,
          }))
          handlers.onQuarantine?.(records)
        },
        handleErr('quarantine'),
      ),
    )

    unsubs.push(
      onSnapshot(
        query(collection(db, 'auditLog'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => {
          const entries = snap.docs.map((d) => ({
            ...(d.data() as AuditLogEntry),
            id: d.id,
          }))
          handlers.onAuditLog?.(entries)
        },
        handleErr('auditLog'),
      ),
    )
  }

  return () => {
    for (const unsub of unsubs) {
      unsub()
    }
  }
}

export interface DebouncedBatchWriter {
  enqueue: (
    ref: DocumentReference<DocumentData>,
    data: Record<string, unknown>,
    merge?: boolean,
  ) => void
  flush: () => Promise<void>
  cancel: () => void
}

/**
 * Coalesces rapid non-critical edits (drafts, room estimates, custom tile specs)
 * into a single Firestore writeBatch after settling.
 */
export function createDebouncedBatchWriter(delayMs = 1200): DebouncedBatchWriter {
  let timer: ReturnType<typeof setTimeout> | null = null
  const pending = new Map<
    string,
    { ref: DocumentReference<DocumentData>; data: Record<string, unknown>; merge: boolean }
  >()

  const flush = async (): Promise<void> => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    if (!isFirebaseConfigured || !db || pending.size === 0) {
      pending.clear()
      return
    }
    const entries = Array.from(pending.values())
    pending.clear()
    // Firestore writeBatch supports up to 500 operations
    for (let i = 0; i < entries.length; i += 450) {
      const batch = writeBatch(db)
      for (const item of entries.slice(i, i + 450)) {
        batch.set(item.ref, item.data, { merge: item.merge })
      }
      await batch.commit()
    }
  }

  const enqueue = (
    ref: DocumentReference<DocumentData>,
    data: Record<string, unknown>,
    merge = true,
  ): void => {
    pending.set(ref.path, { ref, data, merge })
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      void flush()
    }, delayMs)
  }

  const cancel = (): void => {
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    pending.clear()
  }

  return { enqueue, flush, cancel }
}

const draftWriter = createDebouncedBatchWriter(1200)

export function saveDraftDebounced(
  draftKey: string,
  payload: Record<string, unknown>,
): void {
  if (!isFirebaseConfigured || !db) return
  const ref = doc(db, 'drafts', draftKey)
  draftWriter.enqueue(
    ref,
    {
      ...payload,
      updatedAt: new Date().toISOString(),
    },
    true,
  )
}

export interface ConfirmBillInput {
  bill: Omit<SavedBill, 'id' | 'invoiceNumber' | 'createdAt'> & {
    invoiceNumber?: string
    createdAt?: string
    excessAdvanceAmount?: string
  }
  paymentSplit?: PaymentSplit
  excessAdvanceAmount?: string
}

export interface ConfirmBillResult {
  bill: SavedBill
  invoiceNumber: string
  serial: number
}

function readLiveBoxes(data: DocumentData): number {
  if (typeof data.boxesInStock === 'number') return data.boxesInStock
  if (typeof data.boxes === 'number') return data.boxes
  return 0
}

/**
 * Atomically allocates the next invoice serial, validates live stock inside the
 * transaction (throwing on insufficient stock), deducts inventory, upserts the
 * canonical customer record, and writes the bill with SMS preview metadata.
 */
export async function confirmBillTransaction(
  input: ConfirmBillInput,
): Promise<ConfirmBillResult> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db
  const { bill } = input
  if (!isValidIsoDate(bill.date)) {
    throw new Error(`Invalid bill date "${bill.date}". Expected YYYY-MM-DD.`)
  }

  return runTransaction(firestore, async (tx) => {
    const countersRef = doc(firestore, 'meta', 'counters')
    const countersSnap = await tx.get(countersRef)
    const currentSerial = countersSnap.exists()
      ? Math.max(1, Math.floor(Number(countersSnap.data().nextInvoiceSerial) || 1))
      : 1

    const invoiceNumber =
      bill.invoiceNumber && bill.invoiceNumber.trim()
        ? bill.invoiceNumber.trim()
        : formatAutoInvoiceNumber(bill.date, currentSerial)
    const billId = `bill_${invoiceNumber}`
    const billRef = doc(firestore, 'bills', billId)

    // Idempotency check
    const existingBillSnap = await tx.get(billRef)
    if (existingBillSnap.exists()) {
      throw new Error(`Duplicate bill detected for invoice ${invoiceNumber}.`)
    }

    // Aggregate required boxes per inventoryItemId
    const requiredByItem = new Map<string, number>()
    for (const line of bill.items) {
      if (!line.inventoryItemId) continue
      const qty = Math.max(0, Math.floor(line.boxes) || 0)
      if (qty > 0) {
        requiredByItem.set(
          line.inventoryItemId,
          (requiredByItem.get(line.inventoryItemId) ?? 0) + qty,
        )
      }
    }

    // Read & validate live stock for all referenced items BEFORE any writes
    const stockUpdates: Array<{
      ref: DocumentReference<DocumentData>
      nextBoxes: number
    }> = []

    for (const [itemId, requiredQty] of requiredByItem.entries()) {
      const tileRef = doc(firestore, 'tiles_public', itemId)
      const tileSnap = await tx.get(tileRef)
      if (!tileSnap.exists()) {
        throw new Error(`Inventory item "${itemId}" no longer exists.`)
      }
      const data = tileSnap.data()
      const liveBoxes = readLiveBoxes(data)
      if (liveBoxes < requiredQty) {
        const name = typeof data.name === 'string' ? data.name : itemId
        throw new Error(
          `Insufficient stock for "${name}": requested ${requiredQty} boxes, only ${liveBoxes} available.`,
        )
      }
      stockUpdates.push({ ref: tileRef, nextBoxes: liveBoxes - requiredQty })
    }

    const customerId =
      bill.customerId && bill.customerId.trim()
        ? bill.customerId.trim()
        : normalizeCustomerDocId(bill.customerName, bill.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = await tx.get(custRef)

    const paymentSplit = resolvePaymentSplit({
      paymentMode: bill.paymentMode,
      grandTotal: bill.grandTotal,
      paymentSplit: input.paymentSplit ?? bill.paymentSplit,
      amountPaidInitial: bill.amountPaidInitial,
      initialPaidMode: bill.initialPaidMode,
    })

    const grandTotalDec = requireNonNegativeDecimal(bill.grandTotal, 'grandTotal')
    if (grandTotalDec.gt(0)) {
      const cashDec = requireNonNegativeDecimal(paymentSplit.cashPaid, 'cashPaid')
      const upiDec = requireNonNegativeDecimal(paymentSplit.upiPaid, 'upiPaid')
      const creditDec = requireNonNegativeDecimal(paymentSplit.creditBalance, 'creditBalance')
      const splitTotal = cashDec.plus(upiDec).plus(creditDec)
      if (splitTotal.minus(grandTotalDec).abs().gt(0.01)) {
        throw new Error(
          `Payment split mismatch: Cash (${cashDec.toFixed(2)}) + UPI (${upiDec.toFixed(2)}) + Credit (${creditDec.toFixed(2)}) = ${splitTotal.toFixed(2)} must equal Grand Total (${grandTotalDec.toFixed(2)}) within ±0.01.`,
        )
      }
    }

    const rawExcessAdvance = input.excessAdvanceAmount ?? bill.excessAdvanceAmount
    const excessAdvanceDec =
      rawExcessAdvance !== undefined
        ? requireNonNegativeDecimal(rawExcessAdvance, 'excessAdvanceAmount')
        : new Decimal(0)

    const smsMeta = buildSmsMetadata({
      invoiceNumber,
      customerName: bill.customerName,
      customerPhone: bill.customerPhone,
      grandTotal: bill.grandTotal,
      paymentSplit,
      billType: bill.billType ?? 'standard',
    })

    const now = new Date().toISOString()
    const savedBill: SavedBill & { excessAdvanceAmount?: string } = {
      ...bill,
      id: billId,
      invoiceNumber,
      billType: bill.billType ?? 'standard',
      customerId,
      paymentSplit,
      ...(excessAdvanceDec.gt(0) ? { excessAdvanceAmount: excessAdvanceDec.toFixed(2) } : {}),
      ...smsMeta,
      items: bill.items.map((it) => ({
        ...it,
        soldBoxes: it.soldBoxes ?? it.boxes,
        returnedBoxes: it.returnedBoxes ?? 0,
      })),
      createdAt: bill.createdAt ?? now,
    }

    // Perform all writes atomically
    tx.set(
      countersRef,
      {
        nextInvoiceSerial: currentSerial + 1,
        updatedAt: now,
      },
      { merge: true },
    )
    for (const upd of stockUpdates) {
      tx.update(upd.ref, {
        boxesInStock: upd.nextBoxes,
        boxes: upd.nextBoxes,
        updatedAt: now,
      })
    }
    const existingAdvBal = custSnap.exists()
      ? parseNonNegativeDecimal(String(custSnap.data().advanceBalance ?? '0'))
      : new Decimal(0)
    const nextAdvBal = existingAdvBal.plus(excessAdvanceDec).toFixed(2)
    tx.set(
      custRef,
      stripUndefined({
        id: customerId,
        name: bill.customerName?.trim() || 'Walk-in Customer',
        phone: bill.customerPhone?.trim() || '',
        villageSite: bill.villageSite?.trim() || undefined,
        advanceBalance: nextAdvBal,
        updatedAt: now,
      }),
      { merge: true },
    )
    tx.set(
      billRef,
      stripUndefined({
        ...savedBill,
        createdByUid: bill.createdByUid ?? auth?.currentUser?.uid ?? null,
      }),
    )
    writeAuditLogInTx(tx, firestore, {
      action: 'bill_confirmed',
      entityType: 'bill',
      entityId: billId,
      details: `Confirmed bill ${invoiceNumber} for ${savedBill.customerName || 'Walk-in'} (Rs.${savedBill.grandTotal})`,
      performedByUid: bill.createdByUid,
      now,
    })

    return {
      bill: savedBill,
      invoiceNumber,
      serial: currentSerial,
    }
  })
}

export async function updateNextInvoiceSerial(nextSerial: number): Promise<void> {
  if (!Number.isFinite(nextSerial) || nextSerial < 1) {
    throw new Error('Next invoice serial must be at least 1.')
  }
  if (!isFirebaseConfigured || !db) return
  const cleanSerial = Math.max(1, Math.floor(nextSerial))
  await setDoc(
    doc(db, 'meta', 'counters'),
    {
      nextInvoiceSerial: cleanSerial,
      updatedAt: new Date().toISOString(),
    },
    { merge: true },
  )
}

export interface CreateAdvanceBookingInput {
  id?: string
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
  createdAt?: string
  createdByUid?: string
}

/**
 * Atomically creates an advance booking and locks (deducts) stock from `tiles_public`.
 */
export async function createAdvanceBookingTransaction(
  input: CreateAdvanceBookingInput,
): Promise<AdvanceBooking> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db
  if (!isValidIsoDate(input.bookedDate)) {
    throw new Error(`Invalid booked date "${input.bookedDate}". Expected YYYY-MM-DD.`)
  }
  const bookingId = input.id && input.id.trim() ? input.id.trim() : generateId('adv')

  return runTransaction(firestore, async (tx) => {
    const advRef = doc(firestore, 'advanceBookings', bookingId)
    const existingSnap = await tx.get(advRef)
    if (existingSnap.exists()) {
      throw new Error(`Duplicate advance booking (${bookingId}).`)
    }

    const deltas = computeAdvanceBookingStockDeltas([], input.items)
    const stockUpdates: Array<{
      ref: DocumentReference<DocumentData>
      nextBoxes: number
    }> = []

    for (const [itemId, qty] of deltas.entries()) {
      const tileRef = doc(firestore, 'tiles_public', itemId)
      const tileSnap = await tx.get(tileRef)
      if (!tileSnap.exists()) {
        throw new Error(`Inventory item "${itemId}" no longer exists.`)
      }
      const data = tileSnap.data()
      const liveBoxes = readLiveBoxes(data)
      if (liveBoxes < qty) {
        const name = typeof data.name === 'string' ? data.name : itemId
        throw new Error(
          `Insufficient stock for "${name}": requested ${qty} boxes, only ${liveBoxes} available.`,
        )
      }
      stockUpdates.push({ ref: tileRef, nextBoxes: liveBoxes - qty })
    }

    const customerId = normalizeCustomerDocId(input.customerName, input.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = await tx.get(custRef)

    const now = new Date().toISOString()
    const booking: AdvanceBooking = {
      id: bookingId,
      customerName: input.customerName.trim() || 'Walk-in Customer',
      customerPhone: input.customerPhone?.trim() || undefined,
      villageSite: input.villageSite.trim(),
      items: input.items.map((it) => ({
        ...it,
        boxes: Math.max(0, Math.floor(it.boxes) || 0),
        ratePerBox: requireNonNegativeDecimal(it.ratePerBox, 'item.ratePerBox').toFixed(2),
        lineTotal: requireNonNegativeDecimal(it.lineTotal, 'item.lineTotal').toFixed(2),
      })),
      subtotal: requireNonNegativeDecimal(input.subtotal, 'subtotal').toFixed(2),
      advanceAmount: requireNonNegativeDecimal(input.advanceAmount, 'advanceAmount').toFixed(2),
      paymentSplit: normalizePaymentSplit(input.paymentSplit),
      holdDays: Math.max(1, Math.floor(input.holdDays) || 1),
      bookedDate: input.bookedDate,
      expiresAt: input.expiresAt,
      status: 'active',
      createdAt: input.createdAt ?? now,
      createdByUid: input.createdByUid ?? auth?.currentUser?.uid ?? '',
    }

    for (const upd of stockUpdates) {
      tx.update(upd.ref, {
        boxesInStock: upd.nextBoxes,
        boxes: upd.nextBoxes,
        updatedAt: now,
      })
    }
    const existingAdvBal = custSnap.exists()
      ? parseNonNegativeDecimal(String(custSnap.data().advanceBalance ?? '0'))
      : new Decimal(0)
    const nextAdvBal = existingAdvBal
      .plus(parseNonNegativeDecimal(booking.advanceAmount))
      .toFixed(2)
    tx.set(
      custRef,
      stripUndefined({
        id: customerId,
        name: booking.customerName,
        phone: booking.customerPhone ?? '',
        villageSite: booking.villageSite || undefined,
        advanceBalance: nextAdvBal,
        updatedAt: now,
      }),
      { merge: true },
    )
    tx.set(advRef, stripUndefined(booking))
    writeAuditLogInTx(tx, firestore, {
      action: 'advance_created',
      entityType: 'advanceBooking',
      entityId: bookingId,
      details: `Created advance booking for ${booking.customerName} (Advance Rs.${booking.advanceAmount}, ${booking.holdDays}d hold)`,
      performedByUid: booking.createdByUid,
      now,
    })

    return booking
  })
}

export interface UpdateAdvanceBookingInput {
  customerName?: string
  customerPhone?: string
  villageSite?: string
  items?: AdvanceBookingItem[]
  subtotal?: string
  advanceAmount?: string
  paymentSplit?: PaymentSplit
  holdDays?: number
  expiresAt?: string
}

/**
 * Atomically updates an active advance booking, computing `newBoxes - oldBoxes`
 * per `inventoryItemId` and adjusting `tiles_public` (throwing on insufficient stock).
 */
export async function updateAdvanceBookingTransaction(
  bookingId: string,
  updates: UpdateAdvanceBookingInput,
): Promise<AdvanceBooking> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db

  return runTransaction(firestore, async (tx) => {
    const advRef = doc(firestore, 'advanceBookings', bookingId)
    const advSnap = await tx.get(advRef)
    if (!advSnap.exists()) {
      throw new Error(`Advance booking "${bookingId}" not found.`)
    }
    const existing = { ...(advSnap.data() as AdvanceBooking), id: advSnap.id }
    if (existing.status !== 'active') {
      throw new Error(`Cannot edit advance booking "${bookingId}" with status "${existing.status}".`)
    }

    const nextItems = updates.items ?? existing.items
    const deltas = computeAdvanceBookingStockDeltas(existing.items, nextItems)

    const stockUpdates: Array<{
      ref: DocumentReference<DocumentData>
      nextBoxes: number
    }> = []

    for (const [itemId, delta] of deltas.entries()) {
      const tileRef = doc(firestore, 'tiles_public', itemId)
      const tileSnap = await tx.get(tileRef)
      if (!tileSnap.exists()) {
        throw new Error(`Inventory item "${itemId}" no longer exists.`)
      }
      const data = tileSnap.data()
      const liveBoxes = readLiveBoxes(data)
      if (delta > 0 && liveBoxes < delta) {
        const name = typeof data.name === 'string' ? data.name : itemId
        throw new Error(
          `Insufficient stock for "${name}": need ${delta} additional boxes, only ${liveBoxes} available.`,
        )
      }
      stockUpdates.push({
        ref: tileRef,
        nextBoxes: Math.max(0, liveBoxes - delta),
      })
    }

    const customerId = normalizeCustomerDocId(existing.customerName, existing.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = await tx.get(custRef)

    const now = new Date().toISOString()
    const updatedBooking: AdvanceBooking = {
      ...existing,
      customerName: updates.customerName !== undefined ? updates.customerName.trim() : existing.customerName,
      customerPhone: updates.customerPhone !== undefined ? updates.customerPhone.trim() || undefined : existing.customerPhone,
      villageSite: updates.villageSite !== undefined ? updates.villageSite.trim() : existing.villageSite,
      items: nextItems.map((it) => ({
        ...it,
        boxes: Math.max(0, Math.floor(it.boxes) || 0),
        ratePerBox: requireNonNegativeDecimal(it.ratePerBox, 'item.ratePerBox').toFixed(2),
        lineTotal: requireNonNegativeDecimal(it.lineTotal, 'item.lineTotal').toFixed(2),
      })),
      subtotal:
        updates.subtotal !== undefined
          ? requireNonNegativeDecimal(updates.subtotal, 'subtotal').toFixed(2)
          : existing.subtotal,
      advanceAmount:
        updates.advanceAmount !== undefined
          ? requireNonNegativeDecimal(updates.advanceAmount, 'advanceAmount').toFixed(2)
          : existing.advanceAmount,
      paymentSplit: updates.paymentSplit ? normalizePaymentSplit(updates.paymentSplit) : existing.paymentSplit,
      holdDays: updates.holdDays !== undefined ? Math.max(1, Math.floor(updates.holdDays) || 1) : existing.holdDays,
      expiresAt: updates.expiresAt ?? existing.expiresAt,
    }

    const oldAdvanceDec = parseNonNegativeDecimal(existing.advanceAmount)
    const newAdvanceDec = requireNonNegativeDecimal(updatedBooking.advanceAmount, 'advanceAmount')
    const advDelta = newAdvanceDec.minus(oldAdvanceDec)
    let nextAdvBalStr: string | null = null
    if (!advDelta.isZero()) {
      const existingAdvBal = custSnap.exists()
        ? parseNonNegativeDecimal(String(custSnap.data().advanceBalance ?? '0'))
        : new Decimal(0)
      const nextAdvBal = existingAdvBal.plus(advDelta)
      if (nextAdvBal.lt(0)) {
        throw new Error(
          `Cannot reduce advance by Rs.${advDelta.abs().toFixed(2)}: customer advanceBalance (Rs.${existingAdvBal.toFixed(2)}) would go negative.`,
        )
      }
      nextAdvBalStr = nextAdvBal.toFixed(2)
    }

    for (const upd of stockUpdates) {
      tx.update(upd.ref, {
        boxesInStock: upd.nextBoxes,
        boxes: upd.nextBoxes,
        updatedAt: now,
      })
    }
    if (nextAdvBalStr !== null) {
      tx.set(
        custRef,
        stripUndefined({
          id: customerId,
          name: updatedBooking.customerName,
          phone: updatedBooking.customerPhone ?? '',
          villageSite: updatedBooking.villageSite || undefined,
          advanceBalance: nextAdvBalStr,
          updatedAt: now,
        }),
        { merge: true },
      )
    }
    tx.set(advRef, stripUndefined({ ...updatedBooking, updatedAt: now }), { merge: true })
    writeAuditLogInTx(tx, firestore, {
      action: 'advance_updated',
      entityType: 'advanceBooking',
      entityId: bookingId,
      details: `Updated advance booking for ${updatedBooking.customerName} (Subtotal Rs.${updatedBooking.subtotal}, Advance Rs.${updatedBooking.advanceAmount})`,
      now,
    })

    return updatedBooking
  })
}

/**
 * Restores locked boxes from an active advance booking back to `tiles_public`
 * and marks the booking status as `'expired_released'` or `'cancelled'`.
 */
export async function releaseAdvanceBookingTransaction(
  bookingId: string,
  nextStatus: Extract<AdvanceBookingStatus, 'expired_released' | 'cancelled'> = 'cancelled',
): Promise<AdvanceBooking> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db

  return runTransaction(firestore, async (tx) => {
    const advRef = doc(firestore, 'advanceBookings', bookingId)
    const advSnap = await tx.get(advRef)
    if (!advSnap.exists()) {
      throw new Error(`Advance booking "${bookingId}" not found.`)
    }
    const existing = { ...(advSnap.data() as AdvanceBooking), id: advSnap.id }
    if (existing.status !== 'active') {
      throw new Error(`Advance booking "${bookingId}" is already ${existing.status}.`)
    }

    const restoreByItem = new Map<string, number>()
    for (const item of existing.items) {
      if (!item.inventoryItemId) continue
      const qty = Math.max(0, Math.floor(item.boxes) || 0)
      if (qty > 0) {
        restoreByItem.set(
          item.inventoryItemId,
          (restoreByItem.get(item.inventoryItemId) ?? 0) + qty,
        )
      }
    }

    const stockUpdates: Array<{
      ref: DocumentReference<DocumentData>
      nextBoxes: number
    }> = []

    for (const [itemId, qty] of restoreByItem.entries()) {
      const tileRef = doc(firestore, 'tiles_public', itemId)
      const tileSnap = await tx.get(tileRef)
      if (tileSnap.exists()) {
        const liveBoxes = readLiveBoxes(tileSnap.data())
        stockUpdates.push({ ref: tileRef, nextBoxes: liveBoxes + qty })
      }
    }

    const customerId = normalizeCustomerDocId(existing.customerName, existing.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = await tx.get(custRef)

    const now = new Date().toISOString()
    const updatedBooking: AdvanceBooking = {
      ...existing,
      status: nextStatus,
    }

    const bookingAdvDec = parseNonNegativeDecimal(existing.advanceAmount)
    const existingAdvBal = custSnap.exists()
      ? parseNonNegativeDecimal(String(custSnap.data().advanceBalance ?? '0'))
      : new Decimal(0)
    const nextAdvBal = Decimal.max(0, existingAdvBal.minus(bookingAdvDec)).toFixed(2)

    for (const upd of stockUpdates) {
      tx.update(upd.ref, {
        boxesInStock: upd.nextBoxes,
        boxes: upd.nextBoxes,
        updatedAt: now,
      })
    }
    if (custSnap.exists() || bookingAdvDec.gt(0)) {
      tx.set(
        custRef,
        stripUndefined({
          id: customerId,
          name: existing.customerName,
          phone: existing.customerPhone ?? '',
          villageSite: existing.villageSite || undefined,
          advanceBalance: nextAdvBal,
          updatedAt: now,
        }),
        { merge: true },
      )
    }
    tx.set(advRef, stripUndefined({ ...updatedBooking, updatedAt: now }), { merge: true })
    writeAuditLogInTx(tx, firestore, {
      action: 'advance_released',
      entityType: 'advanceBooking',
      entityId: bookingId,
      details: `Released advance booking (${nextStatus}) for ${existing.customerName}, restoring locked stock and decrementing advanceBalance by Rs.${bookingAdvDec.toFixed(2)}`,
      now,
    })

    return updatedBooking
  })
}

/**
 * Converts an active advance booking into a confirmed bill (`billType: 'advance_converted'`,
 * `linkedAdvanceId: bookingId`), applying `advanceAmount` toward paid total without
 * double-deducting already-locked stock.
 */
export async function convertAdvanceToBillTransaction(
  bookingId: string,
  finalPaymentSplit?: PaymentSplit,
): Promise<{ bill: SavedBill; booking: AdvanceBooking }> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db

  return runTransaction(firestore, async (tx) => {
    const advRef = doc(firestore, 'advanceBookings', bookingId)
    const advSnap = await tx.get(advRef)
    if (!advSnap.exists()) {
      throw new Error(`Advance booking "${bookingId}" not found.`)
    }
    const booking = { ...(advSnap.data() as AdvanceBooking), id: advSnap.id }
    if (booking.status !== 'active') {
      throw new Error(`Advance booking "${bookingId}" is not active (status: ${booking.status}).`)
    }

    const countersRef = doc(firestore, 'meta', 'counters')
    const countersSnap = await tx.get(countersRef)
    const currentSerial = countersSnap.exists()
      ? Math.max(1, Math.floor(Number(countersSnap.data().nextInvoiceSerial) || 1))
      : 1

    const now = new Date().toISOString()
    const billDate = now.slice(0, 10)
    const invoiceNumber = formatAutoInvoiceNumber(billDate, currentSerial)
    const billId = `bill_${invoiceNumber}`
    const billRef = doc(firestore, 'bills', billId)

    const existingBillSnap = await tx.get(billRef)
    if (existingBillSnap.exists()) {
      throw new Error(`Duplicate bill detected for invoice ${invoiceNumber}.`)
    }

    const customerId = normalizeCustomerDocId(booking.customerName, booking.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = await tx.get(custRef)

    const itemsTotalDec = booking.items.reduce(
      (sum, it) =>
        sum.plus(
          it.lineTotal !== undefined && it.lineTotal !== ''
            ? requireNonNegativeDecimal(it.lineTotal, 'item.lineTotal')
            : requireNonNegativeDecimal(it.ratePerBox, 'item.ratePerBox').times(
                Math.max(0, Math.floor(it.boxes) || 0),
              ),
        ),
      new Decimal(0),
    )
    const grandTotalDec =
      booking.subtotal !== undefined && booking.subtotal !== ''
        ? requireNonNegativeDecimal(booking.subtotal, 'subtotal')
        : itemsTotalDec
    const advanceDec = requireNonNegativeDecimal(booking.advanceAmount, 'advanceAmount')
    const remainingAfterAdvance = Decimal.max(0, grandTotalDec.minus(advanceDec))

    const advCash = requireNonNegativeDecimal(booking.paymentSplit?.cashPaid, 'advanceCashPaid')
    const advUpi = requireNonNegativeDecimal(booking.paymentSplit?.upiPaid, 'advanceUpiPaid')

    let paymentSplit: PaymentSplit
    if (finalPaymentSplit) {
      const finCash = requireNonNegativeDecimal(finalPaymentSplit.cashPaid, 'cashPaid')
      const finUpi = requireNonNegativeDecimal(finalPaymentSplit.upiPaid, 'upiPaid')
      const finCredit = requireNonNegativeDecimal(finalPaymentSplit.creditBalance, 'creditBalance')
      const finSum = finCash.plus(finUpi).plus(finCredit)
      // If caller passed only the balance settlement beyond advanceAmount, combine with booking split
      if (
        advanceDec.gt(0) &&
        finSum.lt(grandTotalDec) &&
        finSum.minus(remainingAfterAdvance).abs().lte(0.01)
      ) {
        paymentSplit = {
          cashPaid: advCash.plus(finCash).toFixed(2),
          upiPaid: advUpi.plus(finUpi).toFixed(2),
          creditBalance: finCredit.toFixed(2),
        }
      } else {
        paymentSplit = normalizePaymentSplit(finalPaymentSplit)
      }
    } else {
      const advPaidTotal = advCash.plus(advUpi)
      const cashPaid = advPaidTotal.gt(0) ? advCash : advanceDec
      const upiPaid = advPaidTotal.gt(0) ? advUpi : new Decimal(0)
      const totalPaid = cashPaid.plus(upiPaid)
      const creditBalance = Decimal.max(0, grandTotalDec.minus(totalPaid))
      paymentSplit = {
        cashPaid: cashPaid.toFixed(2),
        upiPaid: upiPaid.toFixed(2),
        creditBalance: creditBalance.toFixed(2),
      }
    }

    const creditDec = new Decimal(paymentSplit.creditBalance)
    const cashDec = new Decimal(paymentSplit.cashPaid)
    const upiDec = new Decimal(paymentSplit.upiPaid)
    const splitTotal = cashDec.plus(upiDec).plus(creditDec)
    if (splitTotal.minus(grandTotalDec).abs().gt(0.01)) {
      throw new Error(
        `Payment split mismatch on advance conversion: Cash (${cashDec.toFixed(2)}) + UPI (${upiDec.toFixed(2)}) + Credit (${creditDec.toFixed(2)}) = ${splitTotal.toFixed(2)} must equal Grand Total (${grandTotalDec.toFixed(2)}) within ±0.01.`,
      )
    }
    const paymentMode: PaymentMode = creditDec.gt(0)
      ? 'Credit / Balance'
      : upiDec.gt(0) && cashDec.eq(0)
        ? 'UPI'
        : 'Cash'

    const smsMeta = buildSmsMetadata({
      invoiceNumber,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone,
      grandTotal: grandTotalDec.toFixed(2),
      paymentSplit,
      billType: 'advance_converted',
    })

    const billItems: SavedBill['items'] = booking.items.map((it) => {
      const boxes = Math.max(0, Math.floor(it.boxes) || 0)
      return {
        id: it.id,
        label: it.tileDesignName,
        tileSize: it.tileSize,
        tileDesignName: it.tileDesignName,
        boxes,
        soldBoxes: boxes,
        returnedBoxes: 0,
        ratePerBox: requireNonNegativeDecimal(it.ratePerBox, 'item.ratePerBox').toFixed(2),
        lineTotal: requireNonNegativeDecimal(it.lineTotal, 'item.lineTotal').toFixed(2),
        inventoryItemId: it.inventoryItemId,
      }
    })

    const totalBoxes = billItems.reduce((sum, it) => sum + it.boxes, 0)
    const savedBill: SavedBill = {
      id: billId,
      invoiceNumber,
      date: billDate,
      customerName: booking.customerName,
      customerPhone: booking.customerPhone ?? '',
      villageSite: booking.villageSite,
      paymentMode,
      billType: 'advance_converted',
      paymentSplit,
      customerId,
      linkedAdvanceId: bookingId,
      ...smsMeta,
      items: billItems,
      totalBoxes,
      grandTotal: grandTotalDec.toFixed(2),
      amountPaidInitial: creditDec.gt(0) ? cashDec.plus(upiDec).toFixed(2) : undefined,
      initialPaidMode: upiDec.gt(cashDec) ? 'UPI' : 'Cash',
      createdAt: now,
      createdByUid: auth?.currentUser?.uid ?? booking.createdByUid,
    }

    const updatedBooking: AdvanceBooking = {
      ...booking,
      status: 'converted',
      finalBillId: billId,
    }

    tx.set(
      countersRef,
      {
        nextInvoiceSerial: currentSerial + 1,
        updatedAt: now,
      },
      { merge: true },
    )
    const existingAdvBal = custSnap.exists()
      ? parseNonNegativeDecimal(String(custSnap.data().advanceBalance ?? '0'))
      : new Decimal(0)
    const nextAdvBal = Decimal.max(0, existingAdvBal.minus(advanceDec)).toFixed(2)
    tx.set(
      custRef,
      stripUndefined({
        id: customerId,
        name: booking.customerName,
        phone: booking.customerPhone ?? '',
        villageSite: booking.villageSite || undefined,
        advanceBalance: nextAdvBal,
        updatedAt: now,
      }),
      { merge: true },
    )
    tx.set(billRef, stripUndefined(savedBill))
    tx.set(advRef, stripUndefined({ ...updatedBooking, updatedAt: now }), { merge: true })
    writeAuditLogInTx(tx, firestore, {
      action: 'advance_converted',
      entityType: 'advanceBooking',
      entityId: bookingId,
      details: `Converted advance booking ${bookingId} to bill ${invoiceNumber} (Grand Total Rs.${grandTotalDec.toFixed(2)}, Advance consumed Rs.${advanceDec.toFixed(2)})`,
      performedByUid: savedBill.createdByUid,
      now,
    })

    return { bill: savedBill, booking: updatedBooking }
  })
}

export interface ConfirmExchangeBillInput {
  date: string
  customerName: string
  customerPhone?: string
  villageSite?: string
  returnedItems: ReturnedExchangeItem[]
  newItems: SavedBill['items']
  paymentSplit: PaymentSplit
  paymentMode?: PaymentMode
  discountAmount?: string
  invoiceNumber?: string
  createdByUid?: string
}

/**
 * Atomically processes a tile exchange: increments `+boxesReturned` on returned items
 * in `tiles_public`, decrements `-boxes` on replacement items in `tiles_public`,
 * and writes a confirmed `bills/{billId}` (`billType: 'exchange'`).
 */
export async function confirmExchangeBillTransaction(
  input: ConfirmExchangeBillInput,
): Promise<ConfirmBillResult> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db
  if (!isValidIsoDate(input.date)) {
    throw new Error(`Invalid bill date "${input.date}". Expected YYYY-MM-DD.`)
  }

  return runTransaction(firestore, async (tx) => {
    const countersRef = doc(firestore, 'meta', 'counters')
    const countersSnap = await tx.get(countersRef)
    const currentSerial = countersSnap.exists()
      ? Math.max(1, Math.floor(Number(countersSnap.data().nextInvoiceSerial) || 1))
      : 1

    const invoiceNumber =
      input.invoiceNumber && input.invoiceNumber.trim()
        ? input.invoiceNumber.trim()
        : formatAutoInvoiceNumber(input.date, currentSerial)
    const billId = `bill_${invoiceNumber}`
    const billRef = doc(firestore, 'bills', billId)

    const existingBillSnap = await tx.get(billRef)
    if (existingBillSnap.exists()) {
      throw new Error(`Duplicate bill detected for invoice ${invoiceNumber}.`)
    }

    // Positive delta = stock increases (returned), negative delta = stock decreases (sold)
    const stockDeltaByItem = new Map<string, number>()
    for (const ret of input.returnedItems) {
      if (!ret.inventoryItemId) continue
      const qty = Math.max(0, Math.floor(ret.boxesReturned) || 0)
      if (qty > 0) {
        stockDeltaByItem.set(
          ret.inventoryItemId,
          (stockDeltaByItem.get(ret.inventoryItemId) ?? 0) + qty,
        )
      }
    }
    for (const line of input.newItems) {
      if (!line.inventoryItemId) continue
      const qty = Math.max(0, Math.floor(line.boxes) || 0)
      if (qty > 0) {
        stockDeltaByItem.set(
          line.inventoryItemId,
          (stockDeltaByItem.get(line.inventoryItemId) ?? 0) - qty,
        )
      }
    }

    const stockUpdates: Array<{
      ref: DocumentReference<DocumentData>
      nextBoxes: number
    }> = []

    for (const [itemId, delta] of stockDeltaByItem.entries()) {
      const tileRef = doc(firestore, 'tiles_public', itemId)
      const tileSnap = await tx.get(tileRef)
      if (!tileSnap.exists()) {
        throw new Error(`Inventory item "${itemId}" no longer exists.`)
      }
      const data = tileSnap.data()
      const liveBoxes = readLiveBoxes(data)
      const nextBoxes = liveBoxes + delta
      if (nextBoxes < 0) {
        const name = typeof data.name === 'string' ? data.name : itemId
        throw new Error(
          `Insufficient stock for "${name}": requested ${Math.abs(delta)} net boxes, only ${liveBoxes} available.`,
        )
      }
      stockUpdates.push({ ref: tileRef, nextBoxes })
    }

    const customerId = normalizeCustomerDocId(input.customerName, input.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = await tx.get(custRef)

    const totals = computeExchangeTotals(
      input.returnedItems,
      input.newItems,
      input.discountAmount ?? '0',
    )
    const paymentSplit = normalizePaymentSplit(input.paymentSplit)
    const creditDec = new Decimal(paymentSplit.creditBalance)
    const cashDec = new Decimal(paymentSplit.cashPaid)
    const upiDec = new Decimal(paymentSplit.upiPaid)
    const netPayableDec = parseNonNegativeDecimal(totals.netPayable)
    if (netPayableDec.gt(0)) {
      const splitTotal = cashDec.plus(upiDec).plus(creditDec)
      if (splitTotal.minus(netPayableDec).abs().gt(0.01)) {
        throw new Error(
          `Payment split mismatch on exchange: Cash (${cashDec.toFixed(2)}) + UPI (${upiDec.toFixed(2)}) + Credit (${creditDec.toFixed(2)}) = ${splitTotal.toFixed(2)} must equal Net Payable (${netPayableDec.toFixed(2)}) within ±0.01.`,
        )
      }
    }
    const paymentMode: PaymentMode =
      input.paymentMode ??
      (creditDec.gt(0)
        ? 'Credit / Balance'
        : upiDec.gt(0) && cashDec.eq(0)
          ? 'UPI'
          : 'Cash')

    const smsMeta = buildSmsMetadata({
      invoiceNumber,
      customerName: input.customerName,
      customerPhone: input.customerPhone,
      grandTotal: totals.netPayable,
      paymentSplit,
      billType: 'exchange',
    })

    const now = new Date().toISOString()
    const totalBoxes = input.newItems.reduce(
      (sum, it) => sum + Math.max(0, Math.floor(it.boxes) || 0),
      0,
    )

    const savedBill: SavedBill = {
      id: billId,
      invoiceNumber,
      date: input.date,
      customerName: input.customerName.trim() || 'Walk-in Customer',
      customerPhone: input.customerPhone?.trim() || '',
      villageSite: input.villageSite?.trim() || '',
      paymentMode,
      billType: 'exchange',
      paymentSplit,
      customerId,
      returnedItems: input.returnedItems,
      returnCreditTotal: totals.returnCreditTotal,
      newItemsTotal: totals.newItemsTotal,
      netPayable: totals.netPayable,
      ...smsMeta,
      items: input.newItems.map((it) => ({
        ...it,
        soldBoxes: it.soldBoxes ?? it.boxes,
        returnedBoxes: it.returnedBoxes ?? 0,
      })),
      totalBoxes,
      subtotalBeforeDiscount: totals.newItemsTotal,
      discountAmount: new Decimal(totals.discountAmount).gt(0)
        ? totals.discountAmount
        : undefined,
      grandTotal: totals.netPayable,
      amountPaidInitial: creditDec.gt(0) ? cashDec.plus(upiDec).toFixed(2) : undefined,
      initialPaidMode: upiDec.gt(cashDec) ? 'UPI' : 'Cash',
      createdAt: now,
      createdByUid: input.createdByUid ?? auth?.currentUser?.uid ?? undefined,
    }

    tx.set(
      countersRef,
      {
        nextInvoiceSerial: currentSerial + 1,
        updatedAt: now,
      },
      { merge: true },
    )
    for (const upd of stockUpdates) {
      tx.update(upd.ref, {
        boxesInStock: upd.nextBoxes,
        boxes: upd.nextBoxes,
        updatedAt: now,
      })
    }
    tx.set(
      custRef,
      stripUndefined({
        id: customerId,
        name: savedBill.customerName,
        phone: savedBill.customerPhone,
        villageSite: savedBill.villageSite || undefined,
        advanceBalance: custSnap.exists()
          ? String(custSnap.data().advanceBalance ?? '0.00')
          : '0.00',
        updatedAt: now,
      }),
      { merge: true },
    )
    tx.set(billRef, stripUndefined(savedBill))
    writeAuditLogInTx(tx, firestore, {
      action: 'exchange_confirmed',
      entityType: 'bill',
      entityId: billId,
      details: `Confirmed exchange bill ${invoiceNumber} for ${savedBill.customerName} (Net Payable Rs.${savedBill.grandTotal})`,
      performedByUid: savedBill.createdByUid,
      now,
    })

    return {
      bill: savedBill,
      invoiceNumber,
      serial: currentSerial,
    }
  })
}

export interface LogDamagedStockInput {
  id?: string
  date: string
  inventoryItemId: string
  tileDesignName?: string
  tileSize?: string
  damagedBoxes: number
  reason: StockAdjustmentReason
  factoryRate?: string
  createdByUid?: string
}

/**
 * Atomically deducts `damagedBoxes` from `tiles_public`, computes `factoryCostLoss`
 * using `Decimal` and `tiles_pricing` (or passed `factoryRate`), and writes to `stockAdjustments`.
 */
export async function logDamagedStockTransaction(
  input: LogDamagedStockInput,
): Promise<StockAdjustment> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db
  if (!isValidIsoDate(input.date)) {
    throw new Error(`Invalid date "${input.date}". Expected YYYY-MM-DD.`)
  }
  const damagedBoxes = Math.floor(input.damagedBoxes)
  if (!Number.isFinite(damagedBoxes) || damagedBoxes <= 0) {
    throw new Error('Damaged boxes must be greater than zero.')
  }
  const adjId = input.id && input.id.trim() ? input.id.trim() : generateId('adj')

  return runTransaction(firestore, async (tx) => {
    const tileRef = doc(firestore, 'tiles_public', input.inventoryItemId)
    const pricingRef = doc(firestore, 'tiles_pricing', input.inventoryItemId)
    const adjRef = doc(firestore, 'stockAdjustments', adjId)

    const [tileSnap, existingAdjSnap] = await Promise.all([
      tx.get(tileRef),
      tx.get(adjRef),
    ])
    let pricingSnap: Awaited<ReturnType<typeof tx.get>> | null = null
    let pricingPermissionDenied = false
    try {
      pricingSnap = await tx.get(pricingRef)
    } catch {
      pricingPermissionDenied = true
    }

    if (existingAdjSnap.exists()) {
      throw new Error(`Duplicate stock adjustment (${adjId}).`)
    }
    if (!tileSnap.exists()) {
      throw new Error(`Inventory item "${input.inventoryItemId}" not found.`)
    }

    const tileData = tileSnap.data()
    const liveBoxes = readLiveBoxes(tileData)
    if (liveBoxes < damagedBoxes) {
      const name = typeof tileData.name === 'string' ? tileData.name : input.inventoryItemId
      throw new Error(
        `Insufficient stock for "${name}": damaged ${damagedBoxes} boxes exceeds ${liveBoxes} in stock.`,
      )
    }

    const pricingRate = pricingSnap?.exists()
      ? (pricingSnap.data() as Record<string, unknown> | undefined)?.factoryRate
      : undefined
    let factoryCostLoss = '0.00'
    let costPendingOwnerReview = false
    if (pricingPermissionDenied && !input.factoryRate) {
      factoryCostLoss = '0.00'
      costPendingOwnerReview = true
    } else {
      const rawRate =
        (typeof pricingRate === 'string' && pricingRate.trim() ? pricingRate : undefined) ??
        input.factoryRate ??
        '0'
      const rateDec = requireNonNegativeDecimal(rawRate, 'factoryRate')
      factoryCostLoss = rateDec.times(damagedBoxes).toFixed(2)
    }

    const now = new Date().toISOString()
    const adjustment: StockAdjustment & { costPendingOwnerReview?: boolean } = {
      id: adjId,
      date: input.date,
      inventoryItemId: input.inventoryItemId,
      tileDesignName:
        input.tileDesignName?.trim() ||
        (typeof tileData.name === 'string' ? tileData.name : 'Tile'),
      tileSize:
        input.tileSize?.trim() ||
        (typeof tileData.size === 'string' ? tileData.size : '-'),
      damagedBoxes,
      reason: input.reason,
      factoryCostLoss,
      ...(costPendingOwnerReview ? { costPendingOwnerReview: true } : {}),
      createdAt: now,
      createdByUid: input.createdByUid ?? auth?.currentUser?.uid ?? '',
    }

    const nextBoxes = liveBoxes - damagedBoxes
    tx.update(tileRef, {
      boxesInStock: nextBoxes,
      boxes: nextBoxes,
      updatedAt: now,
    })
    tx.set(adjRef, stripUndefined(adjustment))
    writeAuditLogInTx(tx, firestore, {
      action: 'damaged_stock_logged',
      entityType: 'stockAdjustment',
      entityId: adjId,
      details: `Logged ${damagedBoxes} damaged boxes for ${adjustment.tileDesignName} (${input.reason}, loss Rs.${factoryCostLoss}${costPendingOwnerReview ? ', pending owner review' : ''})`,
      performedByUid: adjustment.createdByUid,
      now,
    })

    return adjustment
  })
}

/**
 * Atomically deletes a bill, restores stock (reversing exchange returns if needed),
 * reverts any linked converted advance booking back to active, and logs an AuditLogEntry.
 */
export async function deleteBillTransaction(
  billId: string,
  performedByUid: string,
): Promise<AuditLogEntry> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db

  return runTransaction(firestore, async (tx) => {
    const billRef = doc(firestore, 'bills', billId)
    const billSnap = await tx.get(billRef)
    if (!billSnap.exists()) {
      throw new Error(`Bill "${billId}" not found.`)
    }
    const bill = { ...(billSnap.data() as SavedBill), id: billSnap.id }

    let advRef: DocumentReference<DocumentData> | null = null
    let advData: AdvanceBooking | null = null
    if (bill.linkedAdvanceId) {
      advRef = doc(firestore, 'advanceBookings', bill.linkedAdvanceId)
      const advSnap = await tx.get(advRef)
      if (advSnap.exists()) {
        advData = { ...(advSnap.data() as AdvanceBooking), id: advSnap.id }
      }
    }

    const stockDeltaByItem = new Map<string, number>()
    const shouldRestoreItems = !(bill.billType === 'advance_converted' && advData)
    if (shouldRestoreItems) {
      for (const line of bill.items) {
        if (!line.inventoryItemId) continue
        const sold = line.soldBoxes ?? line.boxes
        const returned = line.returnedBoxes ?? 0
        const net = Math.max(0, sold - returned)
        if (net > 0) {
          stockDeltaByItem.set(
            line.inventoryItemId,
            (stockDeltaByItem.get(line.inventoryItemId) ?? 0) + net,
          )
        }
      }
    }

    if (bill.billType === 'exchange' && Array.isArray(bill.returnedItems)) {
      for (const ret of bill.returnedItems) {
        if (!ret.inventoryItemId) continue
        const qty = Math.max(0, Math.floor(ret.boxesReturned) || 0)
        if (qty > 0) {
          stockDeltaByItem.set(
            ret.inventoryItemId,
            (stockDeltaByItem.get(ret.inventoryItemId) ?? 0) - qty,
          )
        }
      }
    }

    const tileUpdates: Array<{
      ref: DocumentReference<DocumentData>
      nextBoxes: number
    }> = []
    const missingTiles: Array<{ itemId: string; delta: number }> = []

    for (const [itemId, delta] of stockDeltaByItem.entries()) {
      const tileRef = doc(firestore, 'tiles_public', itemId)
      const tileSnap = await tx.get(tileRef)
      if (tileSnap.exists()) {
        const liveBoxes = readLiveBoxes(tileSnap.data())
        tileUpdates.push({
          ref: tileRef,
          nextBoxes: Math.max(0, liveBoxes + delta),
        })
      } else {
        missingTiles.push({ itemId, delta })
      }
    }

    const creditStatus = getBillCreditStatus(bill)
    const billExcessAdvanceRaw = (bill as SavedBill & { excessAdvanceAmount?: string })
      .excessAdvanceAmount
    const billExcessAdvanceDec = parseNonNegativeDecimal(String(billExcessAdvanceRaw ?? '0'))
    const isRevertingConvertedAdvance = Boolean(
      bill.billType === 'advance_converted' && advRef && advData && advData.status === 'converted',
    )
    const needsCustomerReconcile =
      isRevertingConvertedAdvance || creditStatus.totalPaid.gt(0) || billExcessAdvanceDec.gt(0)

    const customerId =
      bill.customerId && bill.customerId.trim()
        ? bill.customerId.trim()
        : normalizeCustomerDocId(bill.customerName, bill.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = needsCustomerReconcile ? await tx.get(custRef) : null

    const now = new Date().toISOString()
    const detailNotes: string[] = [
      `Deleted invoice ${bill.invoiceNumber || billId} (${bill.customerName}, Rs.${bill.grandTotal})`,
    ]

    let nextCustomerAdvBal: string | null = null
    if (needsCustomerReconcile) {
      let balDec =
        custSnap && custSnap.exists()
          ? parseNonNegativeDecimal(String(custSnap.data().advanceBalance ?? '0'))
          : new Decimal(0)

      if (isRevertingConvertedAdvance && advData) {
        const restoredAdv = parseNonNegativeDecimal(String(advData.advanceAmount ?? '0'))
        balDec = balDec.plus(restoredAdv)
        nextCustomerAdvBal = balDec.toFixed(2)
        detailNotes.push(
          `Reverted advance booking ${advData.id} to active and restored Rs.${restoredAdv.toFixed(2)} to customer ${customerId} advanceBalance`,
        )
      }

      if (creditStatus.totalPaid.gt(0)) {
        const installmentCount = bill.creditPayments?.length ?? 0
        detailNotes.push(
          `Reversed paid amount Rs.${creditStatus.totalPaid.toFixed(2)} (${installmentCount} credit installment(s))`,
        )
      }

      if (billExcessAdvanceDec.gt(0)) {
        balDec = Decimal.max(0, balDec.minus(billExcessAdvanceDec))
        nextCustomerAdvBal = balDec.toFixed(2)
        detailNotes.push(
          `Subtracted excessAdvanceAmount Rs.${billExcessAdvanceDec.toFixed(2)} from customer ${customerId} advanceBalance`,
        )
      }
    }

    const auditId = generateId('audit')
    const auditEntry: AuditLogEntry = {
      id: auditId,
      action: 'delete_bill',
      entityType: 'bill',
      entityId: billId,
      details: detailNotes.join(' | '),
      performedByUid,
      createdAt: now,
    }

    for (const upd of tileUpdates) {
      tx.update(upd.ref, {
        boxesInStock: upd.nextBoxes,
        boxes: upd.nextBoxes,
        updatedAt: now,
      })
    }
    for (const missing of missingTiles) {
      writeAuditLogInTx(tx, firestore, {
        action: 'stock_restore_missing_tile',
        entityType: 'tile',
        entityId: missing.itemId,
        details: `Skipped stock restoration for missing tile "${missing.itemId}" (delta ${missing.delta}) while deleting bill ${bill.invoiceNumber || billId}`,
        performedByUid,
        now,
      })
    }
    if (advRef && advData && advData.status === 'converted') {
      tx.set(
        advRef,
        stripUndefined({
          status: 'active',
          finalBillId: null,
          updatedAt: now,
        }),
        { merge: true },
      )
    }
    if (nextCustomerAdvBal !== null) {
      tx.set(
        custRef,
        stripUndefined({
          id: customerId,
          name: bill.customerName?.trim() || 'Walk-in Customer',
          phone: bill.customerPhone?.trim() || '',
          villageSite: bill.villageSite?.trim() || undefined,
          advanceBalance: nextCustomerAdvBal,
          updatedAt: now,
        }),
        { merge: true },
      )
    }
    tx.delete(billRef)
    tx.set(doc(firestore, 'auditLog', auditId), stripUndefined(auditEntry))

    return auditEntry
  })
}

export interface LogReturnInput {
  returnRecord: Omit<TileReturnRecord, 'id' | 'createdAt'> & {
    id?: string
    createdAt?: string
  }
}

/**
 * Atomically logs a tile return with deterministic key `return_${uuid}`,
 * validates linked bill net returnable boxes (unless `overrideReason` is set),
 * and increments `tiles_public/{itemId}.boxesInStock`.
 */
export async function logReturnTransaction(
  input: LogReturnInput,
): Promise<TileReturnRecord> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db
  const rec = input.returnRecord
  if (!isValidIsoDate(rec.date)) {
    throw new Error(`Invalid return date "${rec.date}". Expected YYYY-MM-DD.`)
  }
  const uuid = rec.id && rec.id.trim() ? rec.id.trim() : generateId()
  const docId = uuid.startsWith('return_') ? uuid : `return_${uuid}`

  return runTransaction(firestore, async (tx) => {
    const returnRef = doc(firestore, 'returns', docId)
    const existingSnap = await tx.get(returnRef)
    if (existingSnap.exists()) {
      throw new Error(`Duplicate return submission (${docId}).`)
    }

    let billRef: DocumentReference<DocumentData> | null = null
    let updatedBillData: SavedBill | null = null

    if (rec.linkedBillId) {
      billRef = doc(firestore, 'bills', rec.linkedBillId)
      const billSnap = await tx.get(billRef)
      if (!billSnap.exists()) {
        throw new Error(`Linked bill "${rec.linkedBillId}" not found.`)
      }
      const bill = { ...(billSnap.data() as SavedBill), id: billSnap.id }
      const itemKey = rec.linkedBillItemId ?? rec.inventoryItemId ?? 0
      const check = validateLinkedReturnBoxes(
        bill,
        itemKey,
        rec.boxesReturned,
        0,
        rec.overrideReason,
      )
      if (!check.valid) {
        throw new Error(check.error ?? 'Return exceeds sold quantity.')
      }
      updatedBillData = {
        ...bill,
        items: bill.items.map((it) => {
          const matches =
            it.id === itemKey ||
            (rec.inventoryItemId !== null && it.inventoryItemId === rec.inventoryItemId)
          if (!matches) return it
          return {
            ...it,
            returnedBoxes: (it.returnedBoxes ?? 0) + rec.boxesReturned,
          }
        }),
      }
    }

    let tileRef: DocumentReference<DocumentData> | null = null
    let nextBoxes = 0
    if (rec.inventoryItemId && rec.boxesReturned > 0) {
      tileRef = doc(firestore, 'tiles_public', rec.inventoryItemId)
      const tileSnap = await tx.get(tileRef)
      if (!tileSnap.exists()) {
        throw new Error(
          `Inventory item "${rec.inventoryItemId}" not found for return stock restoration.`,
        )
      }
      const data = tileSnap.data()
      const currentBoxes =
        typeof data.boxesInStock === 'number'
          ? data.boxesInStock
          : typeof data.boxes === 'number'
            ? data.boxes
            : 0
      nextBoxes = currentBoxes + Math.max(0, Math.floor(rec.boxesReturned))
    }

    const now = new Date().toISOString()
    const savedReturn: TileReturnRecord = {
      ...rec,
      id: docId,
      createdAt: rec.createdAt ?? now,
    }

    if (tileRef) {
      tx.update(tileRef, {
        boxesInStock: nextBoxes,
        boxes: nextBoxes,
        updatedAt: now,
      })
    }
    if (billRef && updatedBillData) {
      tx.set(billRef, stripUndefined(updatedBillData))
    }
    tx.set(
      returnRef,
      stripUndefined({
        ...savedReturn,
        createdByUid: auth?.currentUser?.uid ?? null,
      }),
    )
    writeAuditLogInTx(tx, firestore, {
      action: 'return_recorded',
      entityType: 'return',
      entityId: docId,
      details: `Recorded return of ${rec.boxesReturned} boxes (${rec.tileDesignName}, Rs.${rec.amountReturnedTotal}, reason: ${rec.reason || 'n/a'})${rec.linkedBillId ? ` on bill ${rec.linkedBillId}` : ''}`,
      now,
    })

    return savedReturn
  })
}

export interface LogCreditPaymentInput {
  id?: string
  date: string
  amount: string
  mode: 'Cash' | 'UPI'
  note?: string
  customerId?: string
}

/**
 * Atomically records a credit payment against a bill and credits any overpayment
 * to `customers/{customerId}.advanceBalance`.
 */
export async function logCreditPaymentTransaction(
  billId: string,
  paymentInput: LogCreditPaymentInput,
): Promise<{ bill: SavedBill; advanceAdded: string }> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  const firestore = db
  if (!isValidIsoDate(paymentInput.date)) {
    throw new Error(`Invalid payment date "${paymentInput.date}". Expected YYYY-MM-DD.`)
  }
  const payDec = requireNonNegativeDecimal(paymentInput.amount, 'paymentAmount')
  if (payDec.lte(0)) {
    throw new Error('Payment amount must be greater than zero.')
  }

  return runTransaction(firestore, async (tx) => {
    const billRef = doc(firestore, 'bills', billId)
    const billSnap = await tx.get(billRef)
    if (!billSnap.exists()) {
      throw new Error(`Bill "${billId}" not found.`)
    }
    const bill = { ...(billSnap.data() as SavedBill), id: billSnap.id }
    const status = getBillCreditStatus(bill)
    const applied = Decimal.min(payDec, status.pending)
    const overpayment = Decimal.max(0, payDec.minus(applied))

    const now = new Date().toISOString()
    const paymentId = paymentInput.id ?? generateId('cpay')
    const existingPayments = bill.creditPayments ?? []
    if (existingPayments.some((p) => p.id === paymentId)) {
      throw new Error(`Duplicate credit payment (${paymentId}).`)
    }

    const updatedBill: SavedBill = {
      ...bill,
      creditPayments: applied.gt(0)
        ? [
            ...existingPayments,
            {
              id: paymentId,
              date: paymentInput.date,
              amount: applied.toFixed(2),
              mode: paymentInput.mode,
              note: paymentInput.note?.trim() || undefined,
              createdAt: now,
            } satisfies CreditPaymentEntry,
          ]
        : existingPayments,
    }

    const targetCustomerId =
      (paymentInput.customerId && paymentInput.customerId.trim()) ||
      (bill.customerId && bill.customerId.trim()) ||
      normalizeCustomerDocId(bill.customerName, bill.customerPhone)

    if (overpayment.gt(0)) {
      const custRef = doc(firestore, 'customers', targetCustomerId)
      const custSnap = await tx.get(custRef)
      const currentAdvance = custSnap.exists()
        ? parseNonNegativeDecimal(String(custSnap.data().advanceBalance ?? '0'))
        : new Decimal(0)
      const nextAdvance = currentAdvance.plus(overpayment).toFixed(2)
      tx.set(
        custRef,
        stripUndefined({
          id: targetCustomerId,
          name: bill.customerName?.trim() || 'Walk-in Customer',
          phone: bill.customerPhone?.trim() || '',
          villageSite: bill.villageSite?.trim() || undefined,
          advanceBalance: nextAdvance,
          updatedAt: now,
        }),
        { merge: true },
      )
    }

    tx.set(billRef, stripUndefined(updatedBill))
    writeAuditLogInTx(tx, firestore, {
      action: 'credit_payment_recorded',
      entityType: 'bill',
      entityId: billId,
      details: `Recorded ${paymentInput.mode} credit payment Rs.${payDec.toFixed(2)} on ${bill.invoiceNumber || billId} (applied Rs.${applied.toFixed(2)}, overpayment Rs.${overpayment.toFixed(2)} to ${targetCustomerId})`,
      now,
    })
    return { bill: updatedBill, advanceAdded: overpayment.toFixed(2) }
  })
}

/**
 * Records malformed/unparseable records into `quarantine/{id}` (and localStorage
 * fallback) instead of silently dropping data.
 */
export async function quarantineMalformedRecord(
  collectionName: string,
  rawRecord: unknown,
  reason: string,
): Promise<QuarantinedRecord> {
  const record: QuarantinedRecord = {
    id: generateId('quar'),
    collection: collectionName,
    reason,
    raw: rawRecord,
    quarantinedAt: new Date().toISOString(),
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const existingRaw = window.localStorage.getItem(QUARANTINE_STORAGE_KEY)
      const existing = existingRaw ? (JSON.parse(existingRaw) as unknown[]) : []
      const next = Array.isArray(existing) ? [record, ...existing].slice(0, 200) : [record]
      window.localStorage.setItem(QUARANTINE_STORAGE_KEY, JSON.stringify(next))
    }
  } catch {
    // Ignore localStorage quota errors
  }

  if (isFirebaseConfigured && db) {
    try {
      await setDoc(doc(db, 'quarantine', record.id), {
        ...record,
        createdAt: serverTimestamp(),
      })
    } catch {
      // Best-effort quarantine write
    }
  }

  return record
}

/**
 * One-time automatic migration helper from legacy localStorage keys to Firestore.
 * Marks migration complete in `meta/migration` and `localStorage`.
 */
export async function migrateLocalStorageToFirestoreOnce(): Promise<{
  migrated: boolean
  counts: Record<string, number>
}> {
  const emptyCounts: Record<string, number> = {}
  if (!isFirebaseConfigured || !db || typeof window === 'undefined') {
    return { migrated: false, counts: emptyCounts }
  }
  if (window.localStorage.getItem(MIGRATION_LOCAL_FLAG) === '1') {
    return { migrated: false, counts: emptyCounts }
  }

  const migrationRef = doc(db, 'meta', 'migration')
  const migrationSnap = await getDoc(migrationRef)
  if (migrationSnap.exists() && migrationSnap.data().completed === true) {
    window.localStorage.setItem(MIGRATION_LOCAL_FLAG, '1')
    return { migrated: false, counts: emptyCounts }
  }

  const hasAnyLegacy =
    window.localStorage.getItem(INVENTORY_STORAGE_KEY) ||
    window.localStorage.getItem(BILLS_STORAGE_KEY) ||
    window.localStorage.getItem(TILE_RETURNS_STORAGE_KEY) ||
    window.localStorage.getItem(EMPLOYEES_STORAGE_KEY) ||
    window.localStorage.getItem(EXPENSES_STORAGE_KEY) ||
    window.localStorage.getItem(INVOICE_SEQ_STORAGE_KEY) ||
    window.localStorage.getItem(PROFIT_TIERS_STORAGE_KEY)

  if (!hasAnyLegacy) {
    window.localStorage.setItem(MIGRATION_LOCAL_FLAG, '1')
    return { migrated: false, counts: emptyCounts }
  }

  const inventory = loadInventory()
  const { bills, quarantine } = loadSavedBillsWithQuarantine()
  const returns = loadTileReturns()
  const employees = loadEmployees()
  const expenses = loadExpenses()
  const nextInvoiceSerial = loadNextInvoiceSerial()
  const profitTiers = loadProfitTiers()

  const ops: Array<{ ref: DocumentReference<DocumentData>; data: Record<string, unknown> }> = []

  for (const item of inventory) {
    ops.push({
      ref: doc(db, 'tiles_public', item.id),
      data: {
        id: item.id,
        name: item.name,
        size: item.size,
        category: item.category,
        boxesInStock: item.boxes,
        boxes: item.boxes,
        defaultRate: item.defaultRate,
        updatedAt: item.updatedAt,
        addedAt: item.addedAt ?? item.updatedAt,
      },
    })
    ops.push({
      ref: doc(db, 'tiles_pricing', item.id),
      data: {
        id: item.id,
        factoryRate: item.factoryRate ?? '',
        defaultRate: item.defaultRate,
        updatedAt: item.updatedAt,
      },
    })
  }

  for (const bill of bills) {
    ops.push({
      ref: doc(db, 'bills', bill.id),
      data: bill as unknown as Record<string, unknown>,
    })
  }
  for (const ret of returns) {
    ops.push({
      ref: doc(db, 'returns', ret.id),
      data: ret as unknown as Record<string, unknown>,
    })
  }
  for (const emp of employees) {
    ops.push({
      ref: doc(db, 'employees', emp.id),
      data: emp as unknown as Record<string, unknown>,
    })
  }
  for (const exp of expenses) {
    ops.push({
      ref: doc(db, 'expenses', exp.id),
      data: exp as unknown as Record<string, unknown>,
    })
  }
  for (const q of quarantine) {
    ops.push({
      ref: doc(db, 'quarantine', q.id),
      data: q as unknown as Record<string, unknown>,
    })
  }

  ops.push({
    ref: doc(db, 'meta', 'counters'),
    data: { nextInvoiceSerial, updatedAt: new Date().toISOString() },
  })
  ops.push({
    ref: doc(db, 'settings', 'shop'),
    data: { profitTiers, updatedAt: new Date().toISOString() },
  })
  ops.push({
    ref: migrationRef,
    data: { completed: true, migratedAt: new Date().toISOString() },
  })

  for (let i = 0; i < ops.length; i += 450) {
    const batch = writeBatch(db)
    for (const op of ops.slice(i, i + 450)) {
      batch.set(op.ref, op.data, { merge: true })
    }
    await batch.commit()
  }

  window.localStorage.setItem(MIGRATION_LOCAL_FLAG, '1')
  return {
    migrated: true,
    counts: {
      inventory: inventory.length,
      bills: bills.length,
      returns: returns.length,
      employees: employees.length,
      expenses: expenses.length,
      quarantine: quarantine.length,
    },
  }
}

/**
 * Explicit helper for the "Load Sample Data" button (never auto-seeded on fresh install).
 */
export async function loadSampleDataToFirestore(): Promise<InventoryItem[]> {
  const sample = createSampleInventorySeed()
  if (!isFirebaseConfigured || !db) {
    return sample
  }
  const batch = writeBatch(db)
  for (const item of sample) {
    batch.set(doc(db, 'tiles_public', item.id), {
      id: item.id,
      name: item.name,
      size: item.size,
      category: item.category,
      boxesInStock: item.boxes,
      boxes: item.boxes,
      defaultRate: item.defaultRate,
      updatedAt: item.updatedAt,
    })
    batch.set(doc(db, 'tiles_pricing', item.id), {
      id: item.id,
      factoryRate: item.factoryRate ?? '',
      defaultRate: item.defaultRate,
      updatedAt: item.updatedAt,
    })
  }
  await batch.commit()
  return sample
}

export async function syncInventoryToFirestore(
  prevItems: InventoryItem[],
  nextItems: InventoryItem[],
): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  const firestore = db
  const batch = writeBatch(firestore)
  const nextIds = new Set(nextItems.map((i) => i.id))

  for (const item of nextItems) {
    batch.set(
      doc(firestore, 'tiles_public', item.id),
      stripUndefined({
        id: item.id,
        name: item.name,
        size: item.size,
        category: item.category,
        boxesInStock: item.boxes,
        boxes: item.boxes,
        defaultRate: item.defaultRate,
        updatedAt: item.updatedAt,
        addedAt: item.addedAt,
        itemType: item.itemType,
        unitLabel: item.unitLabel,
        weight: item.weight,
      }),
      { merge: true },
    )
    batch.set(
      doc(firestore, 'tiles_pricing', item.id),
      stripUndefined({
        id: item.id,
        factoryRate: item.factoryRate ?? '',
        defaultRate: item.defaultRate,
        updatedAt: item.updatedAt,
      }),
      { merge: true },
    )
  }

  for (const oldItem of prevItems) {
    if (!nextIds.has(oldItem.id)) {
      batch.delete(doc(firestore, 'tiles_public', oldItem.id))
      batch.delete(doc(firestore, 'tiles_pricing', oldItem.id))
    }
  }

  await batch.commit()
}

export async function syncExpensesToFirestore(
  prevExpenses: ExpenseEntry[],
  nextExpenses: ExpenseEntry[],
): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  const firestore = db
  const batch = writeBatch(firestore)
  const nextIds = new Set(nextExpenses.map((e) => e.id))

  for (const exp of nextExpenses) {
    batch.set(doc(firestore, 'expenses', exp.id), stripUndefined(exp), { merge: true })
  }
  for (const oldExp of prevExpenses) {
    if (!nextIds.has(oldExp.id)) {
      batch.delete(doc(firestore, 'expenses', oldExp.id))
    }
  }
  await batch.commit()
}

export async function syncEmployeesToFirestore(
  prevEmployees: EmployeeProfile[],
  nextEmployees: EmployeeProfile[],
): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  const firestore = db
  const batch = writeBatch(firestore)
  const nextIds = new Set(nextEmployees.map((e) => e.id))

  for (const emp of nextEmployees) {
    batch.set(doc(firestore, 'employees', emp.id), stripUndefined(emp), { merge: true })
  }
  for (const oldEmp of prevEmployees) {
    if (!nextIds.has(oldEmp.id)) {
      batch.delete(doc(firestore, 'employees', oldEmp.id))
    }
  }
  await batch.commit()
}

export async function syncProfitTiersToFirestore(
  profitTiers: ProfitThresholdTier[],
): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  await setDoc(
    doc(db, 'settings', 'shop'),
    stripUndefined({
      profitTiers,
      updatedAt: new Date().toISOString(),
    }),
    { merge: true },
  )
}

export async function syncBillUpdateToFirestore(bill: SavedBill): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  await setDoc(doc(db, 'bills', bill.id), stripUndefined(bill), { merge: true })
}

export async function deleteBillFromFirestore(
  billId: string,
  restoreStock: boolean,
  targetBill?: SavedBill,
): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  const firestore = db
  await runTransaction(firestore, async (tx) => {
    const billRef = doc(firestore, 'bills', billId)
    const now = new Date().toISOString()
    if (restoreStock && targetBill) {
      const restoreMap = new Map<string, number>()
      for (const line of targetBill.items) {
        if (!line.inventoryItemId) continue
        const sold = line.soldBoxes ?? line.boxes
        const returned = line.returnedBoxes ?? 0
        const net = Math.max(0, sold - returned)
        if (net > 0) {
          restoreMap.set(line.inventoryItemId, (restoreMap.get(line.inventoryItemId) ?? 0) + net)
        }
      }
      const tileSnaps: Array<{ ref: DocumentReference<DocumentData>; nextBoxes: number }> = []
      for (const [itemId, qty] of restoreMap.entries()) {
        const ref = doc(firestore, 'tiles_public', itemId)
        const snap = await tx.get(ref)
        if (snap.exists()) {
          const cur = Number(snap.data().boxesInStock ?? snap.data().boxes ?? 0)
          tileSnaps.push({ ref, nextBoxes: cur + qty })
        }
      }
      for (const upd of tileSnaps) {
        tx.update(upd.ref, { boxesInStock: upd.nextBoxes, boxes: upd.nextBoxes, updatedAt: now })
      }
    }
    tx.delete(billRef)
    writeAuditLogInTx(tx, firestore, {
      action: 'legacy_bill_deleted',
      entityType: 'bill',
      entityId: billId,
      details: `Deleted bill ${targetBill?.invoiceNumber || billId} (restoreStock=${restoreStock})`,
      now,
    })
  })
}

export async function deleteReturnFromFirestore(
  returnId: string,
  targetReturn?: TileReturnRecord,
): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  const firestore = db
  if (targetReturn?.inventoryItemId && targetReturn.boxesReturned > 0) {
    await runTransaction(firestore, async (tx) => {
      const retRef = doc(firestore, 'returns', returnId)
      const tileRef = doc(firestore, 'tiles_public', targetReturn.inventoryItemId!)
      const tileSnap = await tx.get(tileRef)
      if (tileSnap.exists()) {
        const cur = Number(tileSnap.data().boxesInStock ?? tileSnap.data().boxes ?? 0)
        const next = Math.max(0, cur - Math.floor(targetReturn.boxesReturned))
        tx.update(tileRef, { boxesInStock: next, boxes: next, updatedAt: new Date().toISOString() })
      }
      tx.delete(retRef)
    })
  } else {
    await deleteDoc(doc(firestore, 'returns', returnId))
  }
}

export async function saveApprovalRulesToFirestore(rules: ApprovalRules): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  await setDoc(
    doc(db, 'settings', 'approvalRules'),
    stripUndefined({
      ...rules,
      updatedAt: new Date().toISOString(),
    }),
    { merge: true },
  )
}

export async function saveDraftBillToFirestore(
  draft: DraftBillRecord,
): Promise<DraftBillRecord> {
  const now = new Date().toISOString()
  const payload: DraftBillRecord = {
    ...draft,
    createdByUid: draft.createdByUid || auth?.currentUser?.uid || '',
    updatedAt: now,
  }
  if (!isFirebaseConfigured || !db) {
    return payload
  }
  await setDoc(
    doc(db, 'draftBills', payload.id),
    stripUndefined(payload),
    { merge: true },
  )
  return payload
}

export async function updateDraftBillStatusInFirestore(
  draftId: string,
  status: DraftBillStatus,
  ownerNote?: string,
): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  const now = new Date().toISOString()
  const updateData: Record<string, unknown> = {
    status,
    updatedAt: now,
  }
  if (ownerNote !== undefined) {
    updateData.ownerNote = ownerNote.trim() || undefined
  }
  if (status === 'reviewed_can_proceed') {
    updateData.reviewedAt = now
  } else if (status === 'rejected') {
    updateData.rejectedAt = now
  } else if (status === 'approved') {
    updateData.approvedAt = now
  }
  await setDoc(
    doc(db, 'draftBills', draftId),
    stripUndefined(updateData),
    { merge: true },
  )
}

/**
 * Atomically approves and finalizes a draft bill inside a Firestore transaction:
 * 1. Verifies the draft is not already approved.
 * 2. Allocates the next invoice serial from `meta/counters`.
 * 3. Validates & deducts `tiles_public/{itemId}.boxesInStock`.
 * 4. Writes `bills/bill_${invoiceNumber}` and increments `meta/counters`.
 * 5. Updates `draftBills/${draft.id}` to `status: 'approved'` with finalized metadata.
 */
export async function approveAndFinalizeDraftTransaction(
  draft: DraftBillRecord,
  ownerNote?: string,
): Promise<{ bill: SavedBill; draft: DraftBillRecord }> {
  if (!isFirebaseConfigured || !db) {
    throw new Error('Firebase is not configured.')
  }
  if (!isValidIsoDate(draft.date)) {
    throw new Error(`Invalid bill date "${draft.date}". Expected YYYY-MM-DD.`)
  }
  const firestore = db

  return runTransaction(firestore, async (tx) => {
    const draftRef = doc(firestore, 'draftBills', draft.id)
    const draftSnap = await tx.get(draftRef)
    if (draftSnap.exists() && draftSnap.data().status === 'approved') {
      throw new Error('This draft bill has already been approved and finalized.')
    }

    const countersRef = doc(firestore, 'meta', 'counters')
    const countersSnap = await tx.get(countersRef)
    const currentSerial = countersSnap.exists()
      ? Math.max(1, Math.floor(Number(countersSnap.data().nextInvoiceSerial) || 1))
      : 1

    const invoiceNumber = formatAutoInvoiceNumber(draft.date, currentSerial)
    const billId = `bill_${invoiceNumber}`
    const billRef = doc(firestore, 'bills', billId)

    const existingBillSnap = await tx.get(billRef)
    if (existingBillSnap.exists()) {
      throw new Error(`Duplicate bill detected for invoice ${invoiceNumber}.`)
    }

    const requiredByItem = new Map<string, number>()
    for (const line of draft.items) {
      if (!line.inventoryItemId) continue
      const qty = Math.max(0, Math.floor(line.boxes) || 0)
      if (qty > 0) {
        requiredByItem.set(
          line.inventoryItemId,
          (requiredByItem.get(line.inventoryItemId) ?? 0) + qty,
        )
      }
    }

    const stockUpdates: Array<{
      ref: DocumentReference<DocumentData>
      nextBoxes: number
    }> = []

    for (const [itemId, requiredQty] of requiredByItem.entries()) {
      const tileRef = doc(firestore, 'tiles_public', itemId)
      const tileSnap = await tx.get(tileRef)
      if (!tileSnap.exists()) {
        throw new Error(`Inventory item "${itemId}" no longer exists.`)
      }
      const data = tileSnap.data()
      const liveBoxes =
        typeof data.boxesInStock === 'number'
          ? data.boxesInStock
          : typeof data.boxes === 'number'
            ? data.boxes
            : 0
      if (liveBoxes < requiredQty) {
        const name = typeof data.name === 'string' ? data.name : itemId
        throw new Error(
          `Insufficient stock for "${name}": requested ${requiredQty} boxes, only ${liveBoxes} available.`,
        )
      }
      stockUpdates.push({ ref: tileRef, nextBoxes: liveBoxes - requiredQty })
    }

    const customerId = normalizeCustomerDocId(draft.customerName, draft.customerPhone)
    const custRef = doc(firestore, 'customers', customerId)
    const custSnap = await tx.get(custRef)

    const now = new Date().toISOString()
    const subtotalDec = requireNonNegativeDecimal(draft.subtotal, 'subtotal')
    const finalDec = requireNonNegativeDecimal(draft.finalTotal, 'finalTotal')
    const discountDec = Decimal.max(0, subtotalDec.minus(finalDec))
    const totalBoxes =
      draft.totalBoxes > 0
        ? draft.totalBoxes
        : draft.items.reduce((sum, it) => sum + Math.max(0, Math.floor(it.boxes) || 0), 0)

    const grandTotalStr = finalDec.toFixed(2)
    const paymentSplit = resolvePaymentSplit({
      paymentMode: draft.paymentMode,
      grandTotal: grandTotalStr,
      amountPaidInitial: draft.amountPaidInitial,
    })
    const smsMeta = buildSmsMetadata({
      invoiceNumber,
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
      grandTotal: grandTotalStr,
      paymentSplit,
      billType: 'standard',
    })

    const savedBill: SavedBill = {
      id: billId,
      invoiceNumber,
      date: draft.date,
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
      villageSite: draft.villageSite,
      paymentMode: draft.paymentMode,
      billType: 'standard',
      customerId,
      paymentSplit,
      ...smsMeta,
      items: draft.items.map((it) => {
        const boxes = Math.max(0, Math.floor(it.boxes) || 0)
        const rateDec = requireNonNegativeDecimal(it.ratePerBox, 'item.ratePerBox')
        return {
          id: it.id,
          label: it.label,
          tileSize: it.tileSize,
          tileDesignName: it.tileDesignQuery || it.label,
          boxes,
          soldBoxes: boxes,
          returnedBoxes: 0,
          ratePerBox: rateDec.toFixed(2),
          lineTotal: rateDec.times(boxes).toFixed(2),
          inventoryItemId: it.inventoryItemId,
        }
      }),
      totalBoxes,
      subtotalBeforeDiscount: subtotalDec.toFixed(2),
      discountAmount: discountDec.gt(0) ? discountDec.toFixed(2) : undefined,
      grandTotal: grandTotalStr,
      amountPaidInitial:
        draft.paymentMode === 'Credit / Balance'
          ? draft.amountPaidInitial || '0'
          : undefined,
      createdAt: now,
      createdByUid: draft.createdByUid || auth?.currentUser?.uid || undefined,
    }

    const cleanNote = ownerNote !== undefined ? ownerNote.trim() || undefined : draft.ownerNote
    const updatedDraft: DraftBillRecord = {
      ...draft,
      status: 'approved',
      finalizedBillId: billId,
      finalizedInvoiceNumber: invoiceNumber,
      approvedAt: now,
      updatedAt: now,
      ownerNote: cleanNote,
    }

    tx.set(
      countersRef,
      {
        nextInvoiceSerial: currentSerial + 1,
        updatedAt: now,
      },
      { merge: true },
    )
    for (const upd of stockUpdates) {
      tx.update(upd.ref, {
        boxesInStock: upd.nextBoxes,
        boxes: upd.nextBoxes,
        updatedAt: now,
      })
    }
    tx.set(
      custRef,
      stripUndefined({
        id: customerId,
        name: draft.customerName?.trim() || 'Walk-in Customer',
        phone: draft.customerPhone?.trim() || '',
        villageSite: draft.villageSite?.trim() || undefined,
        advanceBalance: custSnap.exists()
          ? String(custSnap.data().advanceBalance ?? '0.00')
          : '0.00',
        updatedAt: now,
      }),
      { merge: true },
    )
    tx.set(
      billRef,
      stripUndefined({
        ...savedBill,
        createdByUid: draft.createdByUid || auth?.currentUser?.uid || null,
      }),
    )
    tx.set(draftRef, stripUndefined(updatedDraft), { merge: true })
    writeAuditLogInTx(tx, firestore, {
      action: 'draft_approved_and_finalized',
      entityType: 'draftBill',
      entityId: draft.id,
      details: `Approved and finalized draft ${draft.id} as invoice ${invoiceNumber} for ${draft.customerName || 'Walk-in'} (Rs.${grandTotalStr})`,
      performedByUid: auth?.currentUser?.uid || draft.createdByUid,
      now,
    })

    return { bill: savedBill, draft: updatedDraft }
  })
}

export async function deleteDraftBillFromFirestore(draftId: string): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  await deleteDoc(doc(db, 'draftBills', draftId))
}
