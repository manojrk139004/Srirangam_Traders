import { useMemo, useState } from 'react'
import Decimal from 'decimal.js'
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  FileCheck2,
  Lock,
  Plus,
  Search,
  Trash2,
  Unlock,
  X,
} from 'lucide-react'
import {
  type AdvanceBooking,
  type AdvanceBookingItem,
  type InventoryItem,
  matchTilesByPrefix,
  type PaymentSplit,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP })

export interface AdvancesTabProps {
  inventory: InventoryItem[]
  advanceBookings: AdvanceBooking[]
  currentUid: string
  userRole: 'owner' | 'employee'
  onCreateBooking: (input: {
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
    createdByUid: string
  }) => Promise<void>
  onUpdateBooking: (
    bookingId: string,
    updates: {
      customerName: string
      customerPhone?: string
      villageSite: string
      items: AdvanceBookingItem[]
      subtotal: string
      advanceAmount: string
      paymentSplit: PaymentSplit
      holdDays: number
      expiresAt: string
    },
  ) => Promise<void>
  onReleaseBooking: (bookingId: string) => Promise<void>
  onConvertBooking: (
    bookingId: string,
    finalPaymentSplit: PaymentSplit,
  ) => Promise<{ invoiceNumber: string; serial: number } | void>
}

interface DraftBookingLine {
  id: string
  inventoryItemId: string | null
  tileQuery: string
  tileDesignName: string
  tileSize: string
  boxesStr: string
  ratePerBoxStr: string
  dropdownOpen: boolean
}

const HOLD_DAY_PRESETS = [7, 15, 30] as const

function getTodayLocalIso(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addDaysIso(isoDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate)
  if (!match) return isoDate
  const y = Number(match[1])
  const m = Number(match[2])
  const d = Number(match[3])
  const dt = new Date(y, m - 1, d + Math.max(0, Math.floor(days)))
  const ny = dt.getFullYear()
  const nm = String(dt.getMonth() + 1).padStart(2, '0')
  const nd = String(dt.getDate()).padStart(2, '0')
  return `${ny}-${nm}-${nd}`
}

function diffDaysFromToday(expiresAt: string, todayIso: string): number {
  const m1 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(expiresAt)
  const m2 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(todayIso)
  if (!m1 || !m2) return 0
  const expUtc = Date.UTC(Number(m1[1]), Number(m1[2]) - 1, Number(m1[3]))
  const todUtc = Date.UTC(Number(m2[1]), Number(m2[2]) - 1, Number(m2[3]))
  return Math.round((expUtc - todUtc) / 86_400_000)
}

function sanitizeDecimal(raw: string): string | null {
  if (raw === '') return ''
  if (/^\d*\.?\d*$/.test(raw)) return raw
  return null
}

function sanitizeWholeInt(raw: string): string | null {
  if (raw === '') return ''
  if (/^\d*$/.test(raw)) return raw
  return null
}

function normalizeDecimalOnBlur(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  return parseNonNegativeDecimal(trimmed).toFixed(2)
}

function createEmptyLine(): DraftBookingLine {
  return {
    id: `adv-line-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    inventoryItemId: null,
    tileQuery: '',
    tileDesignName: '',
    tileSize: '',
    boxesStr: '1',
    ratePerBoxStr: '',
    dropdownOpen: false,
  }
}

function computeLineTotalDecimal(boxes: number, rateStr: string): Decimal {
  if (boxes <= 0) return new Decimal(0)
  const rate = parseNonNegativeDecimal(rateStr)
  return rate.times(boxes).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

export function AdvancesTab({
  inventory,
  advanceBookings,
  currentUid,
  userRole,
  onCreateBooking,
  onUpdateBooking,
  onReleaseBooking,
  onConvertBooking,
}: AdvancesTabProps) {
  const todayIso = useMemo(() => getTodayLocalIso(), [])

  // Form state (used for both New Booking & Live Edit)
  const [editingBookingId, setEditingBookingId] = useState<string | null>(null)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [villageSite, setVillageSite] = useState('')
  const [lines, setLines] = useState<DraftBookingLine[]>(() => [createEmptyLine()])
  const [cashPaidStr, setCashPaidStr] = useState('')
  const [upiPaidStr, setUpiPaidStr] = useState('')
  const [holdDaysMode, setHoldDaysMode] = useState<'7' | '15' | '30' | 'custom'>('15')
  const [customHoldDaysStr, setCustomHoldDaysStr] = useState('10')
  const [bookedDate, setBookedDate] = useState(todayIso)

  // List filter & action states
  const [statusFilter, setStatusFilter] = useState<'active' | 'all' | 'converted' | 'released'>('active')
  const [listSearch, setListSearch] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null)
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null)

  // Convert-to-bill modal state
  const [convertTarget, setConvertTarget] = useState<AdvanceBooking | null>(null)
  const [settleCashStr, setSettleCashStr] = useState('0.00')
  const [settleUpiStr, setSettleUpiStr] = useState('0.00')
  const [settleCreditStr, setSettleCreditStr] = useState('0.00')
  const [converting, setConverting] = useState(false)

  const editingBooking = useMemo(
    () =>
      editingBookingId
        ? advanceBookings.find((b) => b.id === editingBookingId) ?? null
        : null,
    [advanceBookings, editingBookingId],
  )

  // Map of original booked boxes per inventoryItemId when editing an active booking
  const originalBookedByInvId = useMemo(() => {
    const map = new Map<string, number>()
    if (!editingBooking) return map
    for (const item of editingBooking.items) {
      if (!item.inventoryItemId) continue
      map.set(
        item.inventoryItemId,
        (map.get(item.inventoryItemId) ?? 0) + Math.max(0, Math.floor(item.boxes) || 0),
      )
    }
    return map
  }, [editingBooking])

  const effectiveHoldDays = useMemo(() => {
    if (holdDaysMode !== 'custom') return Number(holdDaysMode)
    const parsed = Math.floor(Number(customHoldDaysStr) || 0)
    return Math.max(1, parsed)
  }, [holdDaysMode, customHoldDaysStr])

  const expiresAt = useMemo(
    () => addDaysIso(bookedDate || todayIso, effectiveHoldDays),
    [bookedDate, todayIso, effectiveHoldDays],
  )

  const inventoryMap = useMemo(
    () => new Map(inventory.map((item) => [item.id, item])),
    [inventory],
  )

  // Sum requested boxes per inventoryItemId in current form
  const requestedByInvId = useMemo(() => {
    const map = new Map<string, number>()
    for (const line of lines) {
      if (!line.inventoryItemId) continue
      const qty = Math.max(0, Math.floor(Number(line.boxesStr) || 0))
      map.set(line.inventoryItemId, (map.get(line.inventoryItemId) ?? 0) + qty)
    }
    return map
  }, [lines])

  const stockErrors = useMemo(() => {
    const errors: Record<string, string> = {}
    for (const [invId, reqQty] of requestedByInvId.entries()) {
      const inv = inventoryMap.get(invId)
      if (!inv) continue
      const available = inv.boxes + (originalBookedByInvId.get(invId) ?? 0)
      if (reqQty > available) {
        errors[invId] = `Only ${available} box(es) available for ${inv.name} (${reqQty} requested)`
      }
    }
    return errors
  }, [requestedByInvId, inventoryMap, originalBookedByInvId])

  const subtotalDec = useMemo(() => {
    let total = new Decimal(0)
    for (const line of lines) {
      const boxes = Math.max(0, Math.floor(Number(line.boxesStr) || 0))
      total = total.plus(computeLineTotalDecimal(boxes, line.ratePerBoxStr))
    }
    return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  }, [lines])

  const cashDec = useMemo(() => parseNonNegativeDecimal(cashPaidStr), [cashPaidStr])
  const upiDec = useMemo(() => parseNonNegativeDecimal(upiPaidStr), [upiPaidStr])
  const advanceDec = useMemo(
    () => cashDec.plus(upiDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    [cashDec, upiDec],
  )
  const balanceRemainingDec = useMemo(() => {
    const diff = subtotalDec.minus(advanceDec)
    return diff.gt(0)
      ? diff.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0)
  }, [subtotalDec, advanceDec])

  const advanceExceedsSubtotal = advanceDec.gt(subtotalDec) && subtotalDec.gt(0)

  // KPIs
  const kpis = useMemo(() => {
    let activeCount = 0
    let expiringSoonCount = 0
    let lockedBoxes = 0
    let totalAdvanceHeld = new Decimal(0)

    for (const b of advanceBookings) {
      if (b.status === 'active') {
        activeCount += 1
        const daysLeft = diffDaysFromToday(b.expiresAt, todayIso)
        if (daysLeft <= 2) expiringSoonCount += 1
        for (const it of b.items) {
          lockedBoxes += Math.max(0, Math.floor(it.boxes) || 0)
        }
        totalAdvanceHeld = totalAdvanceHeld.plus(parseNonNegativeDecimal(b.advanceAmount))
      }
    }

    return {
      activeCount,
      expiringSoonCount,
      lockedBoxes,
      totalAdvanceHeld: totalAdvanceHeld.toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    }
  }, [advanceBookings, todayIso])

  const filteredBookings = useMemo(() => {
    const q = listSearch.trim().toLowerCase()
    return advanceBookings
      .filter((b) => {
        if (statusFilter === 'active' && b.status !== 'active') return false
        if (statusFilter === 'converted' && b.status !== 'converted') return false
        if (
          statusFilter === 'released' &&
          b.status !== 'expired_released' &&
          b.status !== 'cancelled'
        ) {
          return false
        }
        if (!q) return true
        return (
          b.customerName.toLowerCase().includes(q) ||
          (b.customerPhone ?? '').toLowerCase().includes(q) ||
          b.villageSite.toLowerCase().includes(q) ||
          b.items.some((it) => it.tileDesignName.toLowerCase().includes(q))
        )
      })
      .slice()
      .sort((a, b) => {
        if (a.status === 'active' && b.status !== 'active') return -1
        if (a.status !== 'active' && b.status === 'active') return 1
        if (a.status === 'active' && b.status === 'active') {
          return a.expiresAt.localeCompare(b.expiresAt)
        }
        return b.createdAt.localeCompare(a.createdAt)
      })
  }, [advanceBookings, statusFilter, listSearch])

  function resetForm() {
    setEditingBookingId(null)
    setCustomerName('')
    setCustomerPhone('')
    setVillageSite('')
    setLines([createEmptyLine()])
    setCashPaidStr('')
    setUpiPaidStr('')
    setHoldDaysMode('15')
    setCustomHoldDaysStr('10')
    setBookedDate(todayIso)
  }

  function handleStartEdit(booking: AdvanceBooking) {
    if (booking.status !== 'active') return
    setEditingBookingId(booking.id)
    setCustomerName(booking.customerName)
    setCustomerPhone(booking.customerPhone ?? '')
    setVillageSite(booking.villageSite)
    setLines(
      booking.items.length > 0
        ? booking.items.map((it) => ({
            id: it.id,
            inventoryItemId: it.inventoryItemId,
            tileQuery: it.tileDesignName,
            tileDesignName: it.tileDesignName,
            tileSize: it.tileSize,
            boxesStr: String(it.boxes),
            ratePerBoxStr: it.ratePerBox,
            dropdownOpen: false,
          }))
        : [createEmptyLine()],
    )
    setCashPaidStr(booking.paymentSplit?.cashPaid || '')
    setUpiPaidStr(booking.paymentSplit?.upiPaid || '')
    if (booking.holdDays === 7 || booking.holdDays === 15 || booking.holdDays === 30) {
      setHoldDaysMode(String(booking.holdDays) as '7' | '15' | '30')
    } else {
      setHoldDaysMode('custom')
      setCustomHoldDaysStr(String(Math.max(1, booking.holdDays || 1)))
    }
    setBookedDate(booking.bookedDate || todayIso)
    setBanner(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function updateLine(lineId: string, patch: Partial<DraftBookingLine>) {
    setLines((prev) =>
      prev.map((line) => (line.id === lineId ? { ...line, ...patch } : line)),
    )
  }

  function handleSelectTile(lineId: string, tile: InventoryItem) {
    setLines((prev) =>
      prev.map((line) =>
        line.id === lineId
          ? {
              ...line,
              inventoryItemId: tile.id,
              tileQuery: tile.name,
              tileDesignName: tile.name,
              tileSize: tile.size,
              ratePerBoxStr: tile.defaultRate || line.ratePerBoxStr || '0.00',
              dropdownOpen: false,
            }
          : line,
      ),
    )
  }

  function handleAddLine() {
    setLines((prev) => [...prev, createEmptyLine()])
  }

  function handleRemoveLine(lineId: string) {
    setLines((prev) => {
      const next = prev.filter((l) => l.id !== lineId)
      return next.length > 0 ? next : [createEmptyLine()]
    })
  }

  const validItems: AdvanceBookingItem[] = useMemo(() => {
    const out: AdvanceBookingItem[] = []
    for (const line of lines) {
      const boxes = Math.max(0, Math.floor(Number(line.boxesStr) || 0))
      const name = (line.tileDesignName || line.tileQuery).trim()
      if (!name || boxes <= 0) continue
      const rateDec = parseNonNegativeDecimal(line.ratePerBoxStr)
      const lineTotalDec = rateDec
        .times(boxes)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      out.push({
        id: line.id,
        inventoryItemId: line.inventoryItemId,
        tileDesignName: name,
        tileSize: line.tileSize || 'Standard',
        boxes,
        ratePerBox: rateDec.toFixed(2),
        lineTotal: lineTotalDec.toFixed(2),
      })
    }
    return out
  }, [lines])

  const trimmedPhone = customerPhone.replace(/\D/g, '').slice(0, 10)
  const phoneInvalid =
    customerPhone.trim().length > 0 && trimmedPhone.length !== 10

  const hasStockErrors = Object.keys(stockErrors).length > 0
  const canSubmit =
    customerName.trim().length > 0 &&
    validItems.length > 0 &&
    !hasStockErrors &&
    !advanceExceedsSubtotal &&
    !phoneInvalid &&
    !submitting

  async function handleSubmitBooking(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmit) return

    setSubmitting(true)
    setBanner(null)
    try {
      const paymentSplit: PaymentSplit = {
        cashPaid: cashDec.toFixed(2),
        upiPaid: upiDec.toFixed(2),
        creditBalance: balanceRemainingDec.toFixed(2),
      }

      if (editingBookingId) {
        await onUpdateBooking(editingBookingId, {
          customerName: customerName.trim(),
          ...(trimmedPhone ? { customerPhone: trimmedPhone } : {}),
          villageSite: villageSite.trim(),
          items: validItems,
          subtotal: subtotalDec.toFixed(2),
          advanceAmount: advanceDec.toFixed(2),
          paymentSplit,
          holdDays: effectiveHoldDays,
          expiresAt,
        })
        setBanner({
          type: 'ok',
          text: `Updated advance booking for ${customerName.trim()} (${validItems.reduce((s, i) => s + i.boxes, 0)} boxes locked until ${expiresAt}).`,
        })
      } else {
        await onCreateBooking({
          customerName: customerName.trim(),
          ...(trimmedPhone ? { customerPhone: trimmedPhone } : {}),
          villageSite: villageSite.trim(),
          items: validItems,
          subtotal: subtotalDec.toFixed(2),
          advanceAmount: advanceDec.toFixed(2),
          paymentSplit,
          holdDays: effectiveHoldDays,
          bookedDate: bookedDate || todayIso,
          expiresAt,
          createdByUid: currentUid,
        })
        setBanner({
          type: 'ok',
          text: `Advance booking created for ${customerName.trim()} · ${formatINRExactTwoDecimals(advanceDec)} advance received · Stock locked until ${expiresAt}.`,
        })
      }
      resetForm()
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save advance booking.',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleRelease(booking: AdvanceBooking) {
    setBusyBookingId(booking.id)
    setBanner(null)
    try {
      await onReleaseBooking(booking.id)
      if (editingBookingId === booking.id) {
        resetForm()
      }
      setBanner({
        type: 'ok',
        text: `Released lock for ${booking.customerName} and restored booked boxes back to godown stock.`,
      })
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to release booking.',
      })
    } finally {
      setBusyBookingId(null)
    }
  }

  function openConvertModal(booking: AdvanceBooking) {
    const sub = parseNonNegativeDecimal(booking.subtotal)
    const adv = parseNonNegativeDecimal(booking.advanceAmount)
    const rem = sub.minus(adv).gt(0)
      ? sub.minus(adv).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
      : new Decimal(0)
    setConvertTarget(booking)
    setSettleCashStr(rem.toFixed(2))
    setSettleUpiStr('0.00')
    setSettleCreditStr('0.00')
    setBanner(null)
  }

  const convertBalanceDec = useMemo(() => {
    if (!convertTarget) return new Decimal(0)
    const sub = parseNonNegativeDecimal(convertTarget.subtotal)
    const adv = parseNonNegativeDecimal(convertTarget.advanceAmount)
    const rem = sub.minus(adv)
    return rem.gt(0) ? rem.toDecimalPlaces(2, Decimal.ROUND_HALF_UP) : new Decimal(0)
  }, [convertTarget])

  const settleCashDec = useMemo(() => parseNonNegativeDecimal(settleCashStr), [settleCashStr])
  const settleUpiDec = useMemo(() => parseNonNegativeDecimal(settleUpiStr), [settleUpiStr])
  const settleCreditDec = useMemo(() => parseNonNegativeDecimal(settleCreditStr), [settleCreditStr])
  const settleTotalDec = useMemo(
    () =>
      settleCashDec
        .plus(settleUpiDec)
        .plus(settleCreditDec)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    [settleCashDec, settleUpiDec, settleCreditDec],
  )
  const settleMismatch =
    convertTarget !== null && !settleTotalDec.eq(convertBalanceDec)

  async function handleConfirmConvert() {
    if (!convertTarget || settleMismatch || converting) return
    setConverting(true)
    setBanner(null)
    try {
      const result = await onConvertBooking(convertTarget.id, {
        cashPaid: settleCashDec.toFixed(2),
        upiPaid: settleUpiDec.toFixed(2),
        creditBalance: settleCreditDec.toFixed(2),
      })
      if (editingBookingId === convertTarget.id) {
        resetForm()
      }
      const invMsg =
        result && result.invoiceNumber
          ? `Confirmed Invoice ${result.invoiceNumber} (Serial #${result.serial}).`
          : 'Converted to final bill.'
      setBanner({
        type: 'ok',
        text: `${convertTarget.customerName}'s advance booking converted! ${invMsg}`,
      })
      setConvertTarget(null)
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to convert booking to final bill.',
      })
    } finally {
      setConverting(false)
    }
  }

  return (
    <div className="no-print">
      {banner && (
        <div
          className={`inv-banner ${banner.type === 'ok' ? 'ok' : 'err'}`}
          role="status"
        >
          {banner.type === 'ok' ? (
            <CheckCircle2 size={16} />
          ) : (
            <AlertTriangle size={16} />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="sum-kpi-grid" style={{ marginBottom: 22 }}>
        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Active Advances</span>
            <Lock size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">{kpis.activeCount}</div>
          <div className="sum-kpi-sub">
            Full delivery only · {userRole === 'owner' ? 'Owner' : 'Staff'} view
          </div>
        </div>

        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Boxes Locked in Godown</span>
            <CalendarClock size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">{kpis.lockedBoxes}</div>
          <div className="sum-kpi-sub">Reserved against active bookings</div>
        </div>

        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Total Advance Held</span>
          </div>
          <div className="sum-kpi-val mono" style={{ color: 'var(--emerald)' }}>
            {formatINRExactTwoDecimals(kpis.totalAdvanceHeld)}
          </div>
          <div className="sum-kpi-sub">Cash + UPI collected on active holds</div>
        </div>

        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Expiring Soon / Overdue</span>
            <AlertTriangle
              size={16}
              color={kpis.expiringSoonCount > 0 ? 'var(--danger)' : 'var(--ink-subtle)'}
            />
          </div>
          <div
            className="sum-kpi-val mono"
            style={{
              color: kpis.expiringSoonCount > 0 ? 'var(--danger)' : 'var(--ink)',
            }}
          >
            {kpis.expiringSoonCount}
          </div>
          <div className="sum-kpi-sub">Bookings with ≤ 2 days remaining</div>
        </div>
      </div>

      {/* Create / Edit Advance Booking Card */}
      <section className="card allow-overflow" style={{ marginBottom: 22 }}>
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Lock size={18} color="var(--accent)" />
              {editingBookingId
                ? `Edit Active Advance Booking — ${editingBooking?.customerName ?? ''}`
                : 'New Advance Booking (Full Delivery Only)'}
            </h2>
            <p className="card-subtitle">
              {editingBookingId
                ? 'Modify tile designs, box counts, rates, advance paid, or hold duration. Stock adjusts atomically.'
                : 'Reserve tile stock with split Cash/UPI advance and configurable hold days.'}
            </p>
          </div>
          {editingBookingId && (
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={resetForm}
            >
              <X size={14} /> Cancel Edit
            </button>
          )}
        </div>

        <form className="card-body" onSubmit={handleSubmitBooking}>
          <div className="inv-form-grid" style={{ marginBottom: 16 }}>
            <div>
              <label className="field-label" htmlFor="adv-cust-name">
                Customer Name *
              </label>
              <input
                id="adv-cust-name"
                type="text"
                placeholder="e.g. Ramesh Kumar"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="adv-cust-phone">
                Phone (Optional · 10 digits)
              </label>
              <input
                id="adv-cust-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="Optional 10-digit mobile"
                value={customerPhone}
                onChange={(e) => {
                  const clean = sanitizeWholeInt(e.target.value)
                  if (clean !== null) setCustomerPhone(clean.slice(0, 10))
                }}
              />
              {phoneInvalid && (
                <div style={{ color: 'var(--danger)', fontSize: '0.75rem', marginTop: 4 }}>
                  Enter 10 digits or leave blank
                </div>
              )}
            </div>

            <div>
              <label className="field-label" htmlFor="adv-village">
                Village / Site
              </label>
              <input
                id="adv-village"
                type="text"
                placeholder="e.g. Srirangam / Trichy Site"
                value={villageSite}
                onChange={(e) => setVillageSite(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="adv-booked-date">
                Booked Date
              </label>
              <input
                id="adv-booked-date"
                type="date"
                value={bookedDate}
                disabled={Boolean(editingBookingId)}
                onChange={(e) => setBookedDate(e.target.value)}
              />
            </div>
          </div>

          {/* Hold Days Selector */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 10,
              marginBottom: 18,
              padding: '10px 12px',
              background: 'var(--surface-muted)',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border)',
            }}
          >
            <span className="field-label" style={{ margin: 0 }}>
              Hold Days:
            </span>
            {HOLD_DAY_PRESETS.map((days) => {
              const active = holdDaysMode === String(days)
              return (
                <button
                  key={days}
                  type="button"
                  className={`btn btn-xs ${active ? 'btn-primary' : 'btn-light'}`}
                  onClick={() => setHoldDaysMode(String(days) as '7' | '15' | '30')}
                >
                  {days} Days
                </button>
              )
            })}
            <button
              type="button"
              className={`btn btn-xs ${holdDaysMode === 'custom' ? 'btn-primary' : 'btn-light'}`}
              onClick={() => setHoldDaysMode('custom')}
            >
              Custom
            </button>
            {holdDaysMode === 'custom' && (
              <input
                type="text"
                inputMode="numeric"
                aria-label="Custom hold days"
                style={{ width: 76 }}
                value={customHoldDaysStr}
                onChange={(e) => {
                  const clean = sanitizeWholeInt(e.target.value)
                  if (clean !== null) setCustomHoldDaysStr(clean)
                }}
              />
            )}
            <span
              className="mono"
              style={{
                marginLeft: 'auto',
                fontSize: '0.82rem',
                color: 'var(--ink-muted)',
                fontWeight: 600,
              }}
            >
              Expires on: <strong>{expiresAt}</strong> ({effectiveHoldDays}d hold)
            </span>
          </div>

          {/* Tile Items Table */}
          <div className="rooms-table-wrap" style={{ overflow: 'visible', marginBottom: 14 }}>
            <table className="inv-table">
              <thead>
                <tr>
                  <th style={{ minWidth: 230 }}>Tile Design (from Inventory)</th>
                  <th style={{ width: 110 }}>Size</th>
                  <th style={{ width: 100 }}>Boxes</th>
                  <th style={{ width: 130 }}>Rate / Box (₹)</th>
                  <th style={{ width: 140, textAlign: 'right' }}>Line Total</th>
                  <th style={{ width: 52 }} />
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => {
                  const matches = matchTilesByPrefix(inventory, line.tileQuery)
                  const boxesNum = Math.max(0, Math.floor(Number(line.boxesStr) || 0))
                  const lineTotal = computeLineTotalDecimal(boxesNum, line.ratePerBoxStr)
                  const inv = line.inventoryItemId
                    ? inventoryMap.get(line.inventoryItemId) ?? null
                    : null
                  const availBoxes = inv
                    ? inv.boxes + (originalBookedByInvId.get(inv.id) ?? 0)
                    : null
                  const hasErr = Boolean(
                    line.inventoryItemId && stockErrors[line.inventoryItemId],
                  )

                  return (
                    <tr key={line.id}>
                      <td>
                        <div className="autocomplete-wrap">
                          <input
                            type="text"
                            placeholder="Search tile design..."
                            autoComplete="off"
                            value={line.tileQuery}
                            onFocus={() => updateLine(line.id, { dropdownOpen: true })}
                            onBlur={() => {
                              window.setTimeout(
                                () => updateLine(line.id, { dropdownOpen: false }),
                                160,
                              )
                            }}
                            onChange={(e) =>
                              updateLine(line.id, {
                                tileQuery: e.target.value,
                                tileDesignName: e.target.value,
                                inventoryItemId: null,
                                dropdownOpen: true,
                              })
                            }
                          />
                          {line.dropdownOpen && matches.length > 0 && (
                            <div
                              className="autocomplete-dropdown"
                              style={{ maxHeight: 220, overflowY: 'auto' }}
                            >
                              {matches.slice(0, 25).map((item) => {
                                const effAvail =
                                  item.boxes + (originalBookedByInvId.get(item.id) ?? 0)
                                return (
                                  <button
                                    key={item.id}
                                    type="button"
                                    className={`autocomplete-option ${effAvail <= 0 ? 'is-out' : ''}`}
                                    onMouseDown={(ev) => {
                                      ev.preventDefault()
                                      handleSelectTile(line.id, item)
                                    }}
                                  >
                                    <div>
                                      <div style={{ fontWeight: 600 }}>{item.name}</div>
                                      <div className="opt-meta">
                                        {item.size} · ₹{item.defaultRate || '0.00'}/box
                                      </div>
                                    </div>
                                    <span className="opt-count mono">
                                      {effAvail} box{effAvail === 1 ? '' : 'es'}
                                    </span>
                                  </button>
                                )
                              })}
                            </div>
                          )}
                        </div>
                        {availBoxes !== null && (
                          <div
                            className="mono"
                            style={{
                              fontSize: '0.74rem',
                              marginTop: 4,
                              color: hasErr ? 'var(--danger)' : 'var(--ink-subtle)',
                            }}
                          >
                            Available: {availBoxes} box{availBoxes === 1 ? '' : 'es'}
                          </div>
                        )}
                      </td>

                      <td className="mono" style={{ fontSize: '0.84rem' }}>
                        {line.tileSize || '—'}
                      </td>

                      <td>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={line.boxesStr}
                          onChange={(e) => {
                            const clean = sanitizeWholeInt(e.target.value)
                            if (clean !== null) updateLine(line.id, { boxesStr: clean })
                          }}
                        />
                      </td>

                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          placeholder="0.00"
                          value={line.ratePerBoxStr}
                          onChange={(e) => {
                            const clean = sanitizeDecimal(e.target.value)
                            if (clean !== null) {
                              updateLine(line.id, { ratePerBoxStr: clean })
                            }
                          }}
                          onBlur={(e) =>
                            updateLine(line.id, {
                              ratePerBoxStr: normalizeDecimalOnBlur(e.target.value),
                            })
                          }
                        />
                      </td>

                      <td
                        className="mono"
                        style={{ textAlign: 'right', fontWeight: 700 }}
                      >
                        {formatINRExactTwoDecimals(lineTotal)}
                      </td>

                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          className="btn-icon"
                          title="Remove row"
                          onClick={() => handleRemoveLine(line.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              marginBottom: 18,
            }}
          >
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={handleAddLine}
            >
              <Plus size={14} /> Add Tile Item
            </button>
            {hasStockErrors && (
              <div style={{ color: 'var(--danger)', fontSize: '0.84rem', fontWeight: 600 }}>
                {Object.values(stockErrors)[0]}
              </div>
            )}
          </div>

          {/* Payment Split & Totals */}
          <div
            className="inv-form-grid"
            style={{
              padding: 14,
              background: 'var(--surface-muted)',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border)',
              marginBottom: 16,
            }}
          >
            <div>
              <label className="field-label" htmlFor="adv-cash-paid">
                Advance Paid — Cash (₹)
              </label>
              <input
                id="adv-cash-paid"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={cashPaidStr}
                onChange={(e) => {
                  const clean = sanitizeDecimal(e.target.value)
                  if (clean !== null) setCashPaidStr(clean)
                }}
                onBlur={(e) => setCashPaidStr(normalizeDecimalOnBlur(e.target.value))}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="adv-upi-paid">
                Advance Paid — UPI (₹)
              </label>
              <input
                id="adv-upi-paid"
                type="text"
                inputMode="decimal"
                placeholder="0.00"
                value={upiPaidStr}
                onChange={(e) => {
                  const clean = sanitizeDecimal(e.target.value)
                  if (clean !== null) setUpiPaidStr(clean)
                }}
                onBlur={(e) => setUpiPaidStr(normalizeDecimalOnBlur(e.target.value))}
              />
            </div>

            <div>
              <div className="field-label">Booking Subtotal</div>
              <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {formatINRExactTwoDecimals(subtotalDec)}
              </div>
            </div>

            <div>
              <div className="field-label">Total Advance Received</div>
              <div
                className="mono"
                style={{
                  fontSize: '1.1rem',
                  fontWeight: 700,
                  color: advanceExceedsSubtotal ? 'var(--danger)' : 'var(--emerald)',
                }}
              >
                {formatINRExactTwoDecimals(advanceDec)}
              </div>
            </div>

            <div>
              <div className="field-label">Remaining on Delivery</div>
              <div className="mono" style={{ fontSize: '1.1rem', fontWeight: 700 }}>
                {formatINRExactTwoDecimals(balanceRemainingDec)}
              </div>
            </div>
          </div>

          {advanceExceedsSubtotal && (
            <div
              className="inv-banner err"
              style={{ marginBottom: 14 }}
              role="alert"
            >
              <AlertTriangle size={16} />
              <span>
                Advance paid ({formatINRExactTwoDecimals(advanceDec)}) cannot exceed
                booking subtotal ({formatINRExactTwoDecimals(subtotalDec)}).
              </span>
            </div>
          )}

          <div className="inv-form-actions">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={!canSubmit}
            >
              {submitting
                ? 'Saving...'
                : editingBookingId
                  ? 'Save Advance Changes'
                  : 'Create Advance Booking & Lock Stock'}
            </button>
            {editingBookingId && (
              <button
                type="button"
                className="btn btn-light"
                onClick={resetForm}
              >
                Cancel
              </button>
            )}
          </div>
        </form>
      </section>

      {/* Bookings List */}
      <section className="card">
        <div className="card-header" style={{ flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h2 className="card-title">
              <Clock size={18} color="var(--accent)" />
              Advance Bookings Register
            </h2>
            <p className="card-subtitle">
              Track active stock locks, edit quantities, release expired locks, or convert to final bill.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={14}
                style={{
                  position: 'absolute',
                  left: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--ink-subtle)',
                }}
              />
              <input
                type="text"
                placeholder="Search customer, village, tile..."
                value={listSearch}
                onChange={(e) => setListSearch(e.target.value)}
                style={{ paddingLeft: 30, minWidth: 210 }}
              />
            </div>

            {(['active', 'all', 'converted', 'released'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className={`btn btn-xs ${statusFilter === tab ? 'btn-primary' : 'btn-light'}`}
                onClick={() => setStatusFilter(tab)}
              >
                {tab === 'active'
                  ? 'Active'
                  : tab === 'all'
                    ? 'All'
                    : tab === 'converted'
                      ? 'Converted'
                      : 'Released'}
              </button>
            ))}
          </div>
        </div>

        <div className="card-body">
          {filteredBookings.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                color: 'var(--ink-subtle)',
              }}
            >
              No advance bookings match this filter.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {filteredBookings.map((booking) => {
                const isActive = booking.status === 'active'
                const daysLeft = diffDaysFromToday(booking.expiresAt, todayIso)
                const isOverdue = isActive && daysLeft < 0
                const isDueToday = isActive && daysLeft === 0
                const isExpiringSoon = isActive && daysLeft > 0 && daysLeft <= 2
                const isWarning = isOverdue || isDueToday || isExpiringSoon

                const subDec = parseNonNegativeDecimal(booking.subtotal)
                const advDec = parseNonNegativeDecimal(booking.advanceAmount)
                const remDec = subDec.minus(advDec).gt(0)
                  ? subDec.minus(advDec).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
                  : new Decimal(0)

                const totalBoxes = booking.items.reduce(
                  (sum, it) => sum + Math.max(0, Math.floor(it.boxes) || 0),
                  0,
                )

                const isBusy = busyBookingId === booking.id

                return (
                  <div
                    key={booking.id}
                    style={{
                      border: `1px solid ${
                        isOverdue || isDueToday
                          ? 'var(--danger)'
                          : isExpiringSoon
                            ? '#d97706'
                            : 'var(--border)'
                      }`,
                      background: isWarning ? '#fffbeb' : 'var(--surface)',
                      borderRadius: 'var(--radius-sm)',
                      padding: 14,
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        flexWrap: 'wrap',
                        gap: 10,
                        marginBottom: 10,
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '1rem' }}>{booking.customerName}</strong>
                          {booking.customerPhone && (
                            <span className="mono" style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                              {booking.customerPhone}
                            </span>
                          )}
                          {booking.villageSite && (
                            <span style={{ fontSize: '0.82rem', color: 'var(--ink-subtle)' }}>
                              · {booking.villageSite}
                            </span>
                          )}
                        </div>
                        <div className="mono" style={{ fontSize: '0.78rem', color: 'var(--ink-subtle)', marginTop: 3 }}>
                          Booked: {booking.bookedDate} · Hold: {booking.holdDays}d · Expires: {booking.expiresAt}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {isActive ? (
                          <span
                            className="mono"
                            style={{
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              padding: '3px 9px',
                              borderRadius: 999,
                              background:
                                isOverdue || isDueToday
                                  ? 'var(--danger-soft)'
                                  : isExpiringSoon
                                    ? '#fef3c7'
                                    : 'var(--accent-soft)',
                              color:
                                isOverdue || isDueToday
                                  ? 'var(--danger)'
                                  : isExpiringSoon
                                    ? '#92400e'
                                    : 'var(--accent-hover)',
                            }}
                          >
                            {isOverdue
                              ? `Expired ${Math.abs(daysLeft)}d ago`
                              : isDueToday
                                ? 'Expires Today'
                                : isExpiringSoon
                                  ? `${daysLeft}d left — Expiring Soon`
                                  : `${daysLeft}d left`}
                          </span>
                        ) : (
                          <span
                            className="mono"
                            style={{
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              padding: '3px 9px',
                              borderRadius: 999,
                              background:
                                booking.status === 'converted'
                                  ? 'var(--emerald-soft)'
                                  : 'var(--surface-muted)',
                              color:
                                booking.status === 'converted'
                                  ? 'var(--emerald)'
                                  : 'var(--ink-muted)',
                            }}
                          >
                            {booking.status === 'converted'
                              ? 'Converted to Bill'
                              : booking.status === 'expired_released'
                                ? 'Released'
                                : 'Cancelled'}
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Items summary */}
                    <div className="rooms-table-wrap" style={{ marginBottom: 10 }}>
                      <table className="inv-table">
                        <thead>
                          <tr>
                            <th>Tile Design</th>
                            <th>Size</th>
                            <th style={{ textAlign: 'right' }}>Boxes</th>
                            <th style={{ textAlign: 'right' }}>Rate / Box</th>
                            <th style={{ textAlign: 'right' }}>Line Total</th>
                          </tr>
                        </thead>
                        <tbody>
                          {booking.items.map((it) => (
                            <tr key={it.id}>
                              <td style={{ fontWeight: 600 }}>{it.tileDesignName}</td>
                              <td className="mono">{it.tileSize}</td>
                              <td className="mono" style={{ textAlign: 'right' }}>{it.boxes}</td>
                              <td className="mono" style={{ textAlign: 'right' }}>
                                {formatINRExactTwoDecimals(parseNonNegativeDecimal(it.ratePerBox))}
                              </td>
                              <td className="mono" style={{ textAlign: 'right', fontWeight: 600 }}>
                                {formatINRExactTwoDecimals(parseNonNegativeDecimal(it.lineTotal))}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {/* Financials & Actions */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 10,
                      }}
                    >
                      <div
                        className="mono"
                        style={{
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 14,
                          fontSize: '0.84rem',
                        }}
                      >
                        <span>
                          Boxes: <strong>{totalBoxes}</strong>
                        </span>
                        <span>
                          Subtotal: <strong>{formatINRExactTwoDecimals(subDec)}</strong>
                        </span>
                        <span style={{ color: 'var(--emerald)' }}>
                          Advance: <strong>{formatINRExactTwoDecimals(advDec)}</strong> (Cash{' '}
                          {formatINRExactTwoDecimals(
                            parseNonNegativeDecimal(booking.paymentSplit?.cashPaid ?? '0'),
                          )}{' '}
                          + UPI{' '}
                          {formatINRExactTwoDecimals(
                            parseNonNegativeDecimal(booking.paymentSplit?.upiPaid ?? '0'),
                          )}
                          )
                        </span>
                        <span>
                          Balance: <strong>{formatINRExactTwoDecimals(remDec)}</strong>
                        </span>
                      </div>

                      {isActive && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                          <button
                            type="button"
                            className="btn btn-light btn-xs"
                            disabled={isBusy}
                            onClick={() => handleStartEdit(booking)}
                          >
                            <Edit3 size={13} /> Edit Advance
                          </button>

                          <button
                            type="button"
                            className="btn btn-light btn-xs"
                            style={{
                              color: isWarning ? 'var(--danger)' : undefined,
                              borderColor: isWarning ? 'var(--danger)' : undefined,
                            }}
                            disabled={isBusy}
                            onClick={() => handleRelease(booking)}
                          >
                            <Unlock size={13} />{' '}
                            {isBusy ? 'Releasing...' : 'Release Lock & Restore Stock'}
                          </button>

                          <button
                            type="button"
                            className="btn btn-primary btn-xs"
                            disabled={isBusy}
                            onClick={() => openConvertModal(booking)}
                          >
                            <FileCheck2 size={13} /> Convert to Final Bill
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </section>

      {/* Convert to Final Bill Settlement Modal */}
      {convertTarget && (
        <div className="bill-modal-backdrop no-print" role="dialog" aria-modal="true">
          <div className="bill-modal-box">
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">Convert Advance to Final Bill</div>
                <h3 style={{ margin: '6px 0 2px' }}>{convertTarget.customerName}</h3>
                <div style={{ fontSize: '0.84rem', color: 'var(--ink-subtle)' }}>
                  {convertTarget.villageSite || 'No site specified'} · Full Delivery
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                onClick={() => setConvertTarget(null)}
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            <div
              className="mono"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                gap: 10,
                padding: 12,
                background: 'var(--surface-muted)',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border)',
                marginBottom: 14,
              }}
            >
              <div>
                <div className="field-label">Subtotal</div>
                <strong>
                  {formatINRExactTwoDecimals(
                    parseNonNegativeDecimal(convertTarget.subtotal),
                  )}
                </strong>
              </div>
              <div>
                <div className="field-label">Advance Paid</div>
                <strong style={{ color: 'var(--emerald)' }}>
                  {formatINRExactTwoDecimals(
                    parseNonNegativeDecimal(convertTarget.advanceAmount),
                  )}
                </strong>
              </div>
              <div>
                <div className="field-label">Remaining Balance</div>
                <strong>{formatINRExactTwoDecimals(convertBalanceDec)}</strong>
              </div>
            </div>

            {convertBalanceDec.gt(0) ? (
              <>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: 6,
                    marginBottom: 12,
                  }}
                >
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    onClick={() => {
                      setSettleCashStr(convertBalanceDec.toFixed(2))
                      setSettleUpiStr('0.00')
                      setSettleCreditStr('0.00')
                    }}
                  >
                    Full Cash
                  </button>
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    onClick={() => {
                      setSettleCashStr('0.00')
                      setSettleUpiStr(convertBalanceDec.toFixed(2))
                      setSettleCreditStr('0.00')
                    }}
                  >
                    Full UPI
                  </button>
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    onClick={() => {
                      setSettleCashStr('0.00')
                      setSettleUpiStr('0.00')
                      setSettleCreditStr(convertBalanceDec.toFixed(2))
                    }}
                  >
                    Full Credit
                  </button>
                </div>

                <div className="inv-form-grid" style={{ marginBottom: 12 }}>
                  <div>
                    <label className="field-label" htmlFor="settle-cash">
                      Balance Cash (₹)
                    </label>
                    <input
                      id="settle-cash"
                      type="text"
                      inputMode="decimal"
                      value={settleCashStr}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null) setSettleCashStr(clean)
                      }}
                      onBlur={(e) => setSettleCashStr(normalizeDecimalOnBlur(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="settle-upi">
                      Balance UPI (₹)
                    </label>
                    <input
                      id="settle-upi"
                      type="text"
                      inputMode="decimal"
                      value={settleUpiStr}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null) setSettleUpiStr(clean)
                      }}
                      onBlur={(e) => setSettleUpiStr(normalizeDecimalOnBlur(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="settle-credit">
                      Balance Credit (₹)
                    </label>
                    <input
                      id="settle-credit"
                      type="text"
                      inputMode="decimal"
                      value={settleCreditStr}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null) setSettleCreditStr(clean)
                      }}
                      onBlur={(e) => setSettleCreditStr(normalizeDecimalOnBlur(e.target.value))}
                    />
                  </div>
                </div>

                {settleMismatch && (
                  <div className="inv-banner err" style={{ marginBottom: 12 }}>
                    <AlertTriangle size={16} />
                    <span>
                      Split total ({formatINRExactTwoDecimals(settleTotalDec)}) must equal
                      remaining balance ({formatINRExactTwoDecimals(convertBalanceDec)}).
                    </span>
                  </div>
                )}
              </>
            ) : (
              <div className="inv-banner ok" style={{ marginBottom: 12 }}>
                <CheckCircle2 size={16} />
                <span>Full amount already received via advance. Ready to generate final bill.</span>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setConvertTarget(null)}
                disabled={converting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={settleMismatch || converting}
                onClick={handleConfirmConvert}
              >
                {converting ? 'Converting...' : 'Confirm & Generate Final Bill'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default AdvancesTab
