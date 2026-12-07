import Decimal from 'decimal.js'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentData,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore'
import { auth, db, isFirebaseConfigured } from './firebase'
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
  type CreditPaymentEntry,
  type CustomerRecord,
  type EmployeeProfile,
  type ExpenseEntry,
  type InventoryItem,
  type ProfitThresholdTier,
  type QuarantinedRecord,
  type SavedBill,
  type TileReturnRecord,
} from './inventoryStore'
import {
  DEFAULT_APPROVAL_RULES,
  type ApprovalRules,
  type DraftBillRecord,
  type DraftBillStatus,
} from './approvalWorkflow'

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
  onReturns?: (returns: TileReturnRecord[]) => void
  onCounters?: (counters: ShopCounters) => void
  onExpenses?: (expenses: ExpenseEntry[]) => void
  onEmployees?: (employees: EmployeeProfile[]) => void
  onCustomers?: (customers: CustomerRecord[]) => void
  onSettings?: (settings: ShopSettings) => void
  onApprovalRules?: (rules: ApprovalRules) => void
  onDraftBills?: (drafts: DraftBillRecord[]) => void
  onQuarantine?: (records: QuarantinedRecord[]) => void
  onError?: (scope: string, error: Error) => void
}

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
    factoryRate: typeof data.factoryRate === 'string' ? data.factoryRate : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : new Date().toISOString(),
    addedAt: typeof data.addedAt === 'string' ? data.addedAt : undefined,
    itemType: data.itemType === 'general' ? 'general' : undefined,
    unitLabel: typeof data.unitLabel === 'string' ? data.unitLabel : undefined,
    weight: typeof data.weight === 'string' ? data.weight : undefined,
  }
}

/**
 * Subscribes to Firestore collections scoped strictly by user role and query limits
 * to stay well within the Spark free-tier daily read quota.
 */
export function subscribeShopData(
  role: UserRole,
  handlers: ShopSyncHandlers,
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

  // 2. Recent bills (bounded by limit(100); employees only query their own bills without composite index)
  const billsQuery =
    role === 'employee' && currentUid
      ? query(
          collection(db, 'bills'),
          where('createdByUid', '==', currentUid),
          limit(100),
        )
      : query(collection(db, 'bills'), orderBy('date', 'desc'), limit(100))

  if (role === 'owner' || currentUid) {
    unsubs.push(
      onSnapshot(
        billsQuery,
        (snap) => {
          const bills = snap.docs
            .map((d) => ({ ...(d.data() as SavedBill), id: d.id }))
            .sort((a, b) => b.date.localeCompare(a.date))
          handlers.onBills?.(bills)
        },
        handleErr('bills'),
      ),
    )
  }

  // 3. Recent returns (bounded by limit(100); employees only query their own returns without composite index)
  const returnsQuery =
    role === 'employee' && currentUid
      ? query(
          collection(db, 'returns'),
          where('createdByUid', '==', currentUid),
          limit(100),
        )
      : query(collection(db, 'returns'), orderBy('date', 'desc'), limit(100))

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
  }
}

/**
 * Atomically allocates the next invoice serial, validates live stock inside the
 * transaction (throwing on insufficient stock), deducts inventory, and writes
 * the bill with deterministic idempotency key `bill_${invoiceNumber}`.
 */
export async function confirmBillTransaction(
  input: ConfirmBillInput,
): Promise<SavedBill> {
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

    const now = new Date().toISOString()
    const savedBill: SavedBill = {
      ...bill,
      id: billId,
      invoiceNumber,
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
    tx.set(
      billRef,
      stripUndefined({
        ...savedBill,
        createdByUid: auth?.currentUser?.uid ?? null,
      }),
    )

    return savedBill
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
  const payDec = new Decimal(paymentInput.amount || 0)
  if (!payDec.isFinite() || payDec.lte(0)) {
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

    if (overpayment.gt(0) && paymentInput.customerId) {
      const custRef = doc(firestore, 'customers', paymentInput.customerId)
      const custSnap = await tx.get(custRef)
      const currentAdvance = custSnap.exists()
        ? new Decimal(String(custSnap.data().advanceBalance ?? '0'))
        : new Decimal(0)
      const nextAdvance = currentAdvance.plus(overpayment).toFixed(2)
      tx.set(
        custRef,
        {
          id: paymentInput.customerId,
          name: bill.customerName,
          phone: bill.customerPhone,
          villageSite: bill.villageSite,
          advanceBalance: nextAdvance,
          updatedAt: now,
        },
        { merge: true },
      )
    }

    tx.set(billRef, stripUndefined(updatedBill))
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
  if (restoreStock && targetBill) {
    await runTransaction(firestore, async (tx) => {
      const billRef = doc(firestore, 'bills', billId)
      const now = new Date().toISOString()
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
      tx.delete(billRef)
    })
  } else {
    await deleteDoc(doc(firestore, 'bills', billId))
  }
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

    const now = new Date().toISOString()
    const subtotalDec = new Decimal(draft.subtotal || 0)
    const finalDec = new Decimal(draft.finalTotal || 0)
    const discountDec = Decimal.max(0, subtotalDec.minus(finalDec))
    const totalBoxes =
      draft.totalBoxes > 0
        ? draft.totalBoxes
        : draft.items.reduce((sum, it) => sum + Math.max(0, Math.floor(it.boxes) || 0), 0)

    const savedBill: SavedBill = {
      id: billId,
      invoiceNumber,
      date: draft.date,
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
      villageSite: draft.villageSite,
      paymentMode: draft.paymentMode,
      items: draft.items.map((it) => {
        const boxes = Math.max(0, Math.floor(it.boxes) || 0)
        const rateDec = new Decimal(it.ratePerBox || 0)
        return {
          id: it.id,
          label: it.label,
          tileSize: it.tileSize,
          tileDesignName: it.tileDesignQuery || it.label,
          boxes,
          soldBoxes: boxes,
          returnedBoxes: 0,
          ratePerBox: it.ratePerBox,
          lineTotal: rateDec.times(boxes).toFixed(2),
          inventoryItemId: it.inventoryItemId,
        }
      }),
      totalBoxes,
      subtotalBeforeDiscount: subtotalDec.toFixed(2),
      discountAmount: discountDec.gt(0) ? discountDec.toFixed(2) : undefined,
      grandTotal: finalDec.toFixed(2),
      amountPaidInitial:
        draft.paymentMode === 'Credit / Balance'
          ? draft.amountPaidInitial || '0'
          : undefined,
      createdAt: now,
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
      billRef,
      stripUndefined({
        ...savedBill,
        createdByUid: draft.createdByUid || auth?.currentUser?.uid || null,
      }),
    )
    tx.set(draftRef, stripUndefined(updatedDraft), { merge: true })

    return { bill: savedBill, draft: updatedDraft }
  })
}

export async function deleteDraftBillFromFirestore(draftId: string): Promise<void> {
  if (!isFirebaseConfigured || !db) return
  await deleteDoc(doc(db, 'draftBills', draftId))
}
