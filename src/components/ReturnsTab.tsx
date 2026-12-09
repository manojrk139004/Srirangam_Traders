import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Plus,
  Receipt,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import {
  analyzeStandaloneTileReturn,
  type InventoryItem,
  matchTilesByPrefix,
  type PaymentSplit,
  type ReturnedExchangeItem,
  type SavedBill,
  type TileReturnRecord,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'
import Decimal from 'decimal.js'

export type ReturnRefundMode =
  | 'Cash'
  | 'UPI'
  | 'Adjust Against Pending Credit'

export interface ExchangeConfirmInput {
  customerName: string
  customerPhone?: string
  villageSite: string
  linkedBillId?: string
  linkedInvoiceNumber?: string
  returnedItems: ReturnedExchangeItem[]
  newItems: Array<{
    inventoryItemId: string | null
    tileDesignName: string
    tileSize: string
    boxes: number
    ratePerBox: string
    lineTotal: string
  }>
  returnCreditTotal: string
  newItemsTotal: string
  netPayable: string
  paymentSplit: PaymentSplit
  refundAmount?: string
  refundMode?: 'Cash' | 'UPI'
  date: string
}

interface ReturnsTabProps {
  inventory: InventoryItem[]
  tileReturns: TileReturnRecord[]
  todayDate: string
  onRecordReturn: (record: TileReturnRecord) => void
  onDeleteReturn: (returnId: string) => void
  savedBills?: SavedBill[]
  isEmployeeMode?: boolean
  onConfirmExchange?: (
    input: ExchangeConfirmInput,
  ) => Promise<{ invoiceNumber: string; serial: number } | void>
}

interface ExchangeReturnedRow {
  rowId: string
  inventoryItemId: string | null
  tileDesignName: string
  tileSize: string
  boxesStr: string
  ratePerBoxStr: string
  maxBillBoxes?: number
}

interface ExchangeNewRow {
  rowId: string
  inventoryItemId: string | null
  tileDesignName: string
  tileSize: string
  boxesStr: string
  ratePerBoxStr: string
  availableStock?: number
}

function computeLineTotalDecimal(boxes: number, rateStr: string): Decimal {
  if (boxes <= 0) return new Decimal(0)
  const rate = parseNonNegativeDecimal(rateStr)
  return new Decimal(boxes)
    .mul(rate)
    .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
}

function matchesSavedBillLookup(bill: SavedBill, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return false
  const digits = q.replace(/\D/g, '')

  if (bill.customerName.toLowerCase().includes(q)) return true
  if (bill.villageSite && bill.villageSite.toLowerCase().includes(q)) return true
  if (bill.invoiceNumber.toLowerCase().includes(q)) return true

  if (bill.customerPhone) {
    const phoneLower = bill.customerPhone.toLowerCase()
    if (phoneLower.includes(q)) return true
    if (digits.length >= 3) {
      const phoneDigits = bill.customerPhone.replace(/\D/g, '')
      if (phoneDigits.includes(digits)) return true
    }
  }

  if (digits.length > 0) {
    const invParts = bill.invoiceNumber.split('-')
    const trailing = invParts[invParts.length - 1] ?? ''
    if (trailing === digits || trailing.endsWith(digits) || trailing.startsWith(digits)) {
      return true
    }
  }

  return false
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

const REASON_PRESETS = [
  'Days delay / waiting charge',
  'Loading & unloading charge',
  'Restocking / handling deduction',
  'Full refund',
]

export default function ReturnsTab({
  inventory,
  tileReturns,
  todayDate,
  onRecordReturn,
  onDeleteReturn,
  savedBills = [],
  isEmployeeMode = false,
  onConfirmExchange,
}: ReturnsTabProps) {
  const [mode, setMode] = useState<'standard' | 'exchange'>('standard')

  const [tileQuery, setTileQuery] = useState('')
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [boxesStr, setBoxesStr] = useState('1')
  const [sellingRateStr, setSellingRateStr] = useState('')
  const [amountPaidBackStr, setAmountPaidBackStr] = useState('')
  const [refundMode, setRefundMode] = useState<ReturnRefundMode>('Cash')
  const [returnDate, setReturnDate] = useState(todayDate)
  const [reason, setReason] = useState('')
  const [linkedBillId, setLinkedBillId] = useState('')
  const [overRefundOverrideReason, setOverRefundOverrideReason] = useState('')
  const [deleteConfirmRecord, setDeleteConfirmRecord] =
    useState<TileReturnRecord | null>(null)
  const [banner, setBanner] = useState('')

  // --- Tile-for-Tile Exchange State ---
  const [billLookupQuery, setBillLookupQuery] = useState('')
  const [billLookupOpen, setBillLookupOpen] = useState(false)
  const [exchangeLinkedBillId, setExchangeLinkedBillId] = useState<string | undefined>(undefined)
  const [exchangeLinkedInvoiceNumber, setExchangeLinkedInvoiceNumber] = useState<string | undefined>(undefined)
  const [exchangeCustomerName, setExchangeCustomerName] = useState('')
  const [exchangeCustomerPhone, setExchangeCustomerPhone] = useState('')
  const [exchangeVillageSite, setExchangeVillageSite] = useState('')
  const [exchangeDate, setExchangeDate] = useState(todayDate)

  const [returnedRows, setReturnedRows] = useState<ExchangeReturnedRow[]>([])
  const [exRetTileQuery, setExRetTileQuery] = useState('')
  const [exRetDropdownOpen, setExRetDropdownOpen] = useState(false)

  const [newRows, setNewRows] = useState<ExchangeNewRow[]>([])
  const [exNewTileQuery, setExNewTileQuery] = useState('')
  const [exNewDropdownOpen, setExNewDropdownOpen] = useState(false)

  const [cashPaidStr, setCashPaidStr] = useState('0.00')
  const [upiPaidStr, setUpiPaidStr] = useState('0.00')
  const [creditBalanceStr, setCreditBalanceStr] = useState('0.00')
  const [exchangeRefundMode, setExchangeRefundMode] = useState<'Cash' | 'UPI'>('Cash')

  const [isSubmittingExchange, setIsSubmittingExchange] = useState(false)
  const [exchangeError, setExchangeError] = useState('')
  const [exchangeConfirmation, setExchangeConfirmation] = useState<{
    invoiceNumber: string
    serial: number | null
    customerName: string
    returnedBoxes: number
    newBoxes: number
    netDifference: string
  } | null>(null)

  const exchangeLinkedBill = useMemo(
    () =>
      exchangeLinkedBillId
        ? savedBills.find((b) => b.id === exchangeLinkedBillId) ?? null
        : null,
    [savedBills, exchangeLinkedBillId],
  )

  const matchedBills = useMemo(() => {
    const q = billLookupQuery.trim()
    if (!q) return savedBills.slice(0, 8)
    return savedBills.filter((b) => matchesSavedBillLookup(b, q)).slice(0, 10)
  }, [savedBills, billLookupQuery])

  const exRetMatches = useMemo(
    () => matchTilesByPrefix(inventory, exRetTileQuery),
    [inventory, exRetTileQuery],
  )

  const exNewMatches = useMemo(
    () => matchTilesByPrefix(inventory, exNewTileQuery),
    [inventory, exNewTileQuery],
  )

  const returnCreditTotalDec = useMemo(() => {
    let total = new Decimal(0)
    for (const row of returnedRows) {
      const boxes = Math.max(0, Math.floor(Number(row.boxesStr) || 0))
      total = total.plus(computeLineTotalDecimal(boxes, row.ratePerBoxStr))
    }
    return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  }, [returnedRows])

  const newItemsTotalDec = useMemo(() => {
    let total = new Decimal(0)
    for (const row of newRows) {
      const boxes = Math.max(0, Math.floor(Number(row.boxesStr) || 0))
      total = total.plus(computeLineTotalDecimal(boxes, row.ratePerBoxStr))
    }
    return total.toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  }, [newRows])

  const netDifferenceDec = useMemo(
    () =>
      newItemsTotalDec
        .minus(returnCreditTotalDec)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
    [newItemsTotalDec, returnCreditTotalDec],
  )

  const splitSumDec = useMemo(() => {
    const cash = parseNonNegativeDecimal(cashPaidStr)
    const upi = parseNonNegativeDecimal(upiPaidStr)
    const credit = parseNonNegativeDecimal(creditBalanceStr)
    return cash.plus(upi).plus(credit).toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  }, [cashPaidStr, upiPaidStr, creditBalanceStr])

  const splitRemainingDec = useMemo(() => {
    if (!netDifferenceDec.gt(0)) return new Decimal(0)
    return netDifferenceDec
      .minus(splitSumDec)
      .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
  }, [netDifferenceDec, splitSumDec])

  function handleSelectExchangeBill(bill: SavedBill) {
    setExchangeLinkedBillId(bill.id)
    setExchangeLinkedInvoiceNumber(bill.invoiceNumber)
    setExchangeCustomerName(bill.customerName)
    setExchangeCustomerPhone(bill.customerPhone || '')
    setExchangeVillageSite(bill.villageSite || '')
    setBillLookupQuery('')
    setBillLookupOpen(false)
    setExchangeError('')
  }

  function handleClearExchangeBill() {
    setExchangeLinkedBillId(undefined)
    setExchangeLinkedInvoiceNumber(undefined)
  }

  function handleAddReturnedFromBillItem(
    item: SavedBill['items'][number],
  ) {
    const rowId = `exret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    const invItem = item.inventoryItemId
      ? inventory.find((i) => i.id === item.inventoryItemId)
      : inventory.find(
          (i) =>
            i.name.trim().toLowerCase() ===
            item.tileDesignName.trim().toLowerCase(),
        )
    setReturnedRows((prev) => [
      ...prev,
      {
        rowId,
        inventoryItemId: invItem ? invItem.id : item.inventoryItemId,
        tileDesignName: item.tileDesignName,
        tileSize: item.tileSize,
        boxesStr: '1',
        ratePerBoxStr: parseNonNegativeDecimal(item.ratePerBox).toFixed(2),
        maxBillBoxes: item.boxes,
      },
    ])
    setExchangeError('')
  }

  function handleAddReturnedFromInventory(tile: InventoryItem) {
    const rowId = `exret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    setReturnedRows((prev) => [
      ...prev,
      {
        rowId,
        inventoryItemId: tile.id,
        tileDesignName: tile.name,
        tileSize: tile.size,
        boxesStr: '1',
        ratePerBoxStr: tile.defaultRate
          ? parseNonNegativeDecimal(tile.defaultRate).toFixed(2)
          : '0.00',
      },
    ])
    setExRetTileQuery('')
    setExRetDropdownOpen(false)
    setExchangeError('')
  }

  function handleAddNewFromInventory(tile: InventoryItem) {
    const rowId = `exnew-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
    setNewRows((prev) => [
      ...prev,
      {
        rowId,
        inventoryItemId: tile.id,
        tileDesignName: tile.name,
        tileSize: tile.size,
        boxesStr: '1',
        ratePerBoxStr: tile.defaultRate
          ? parseNonNegativeDecimal(tile.defaultRate).toFixed(2)
          : '0.00',
        availableStock: tile.boxes,
      },
    ])
    setExNewTileQuery('')
    setExNewDropdownOpen(false)
    setExchangeError('')
  }

  function handleFillSplitPreset(target: 'cash' | 'upi' | 'credit') {
    if (!netDifferenceDec.gt(0)) return
    const amt = netDifferenceDec.toFixed(2)
    setCashPaidStr(target === 'cash' ? amt : '0.00')
    setUpiPaidStr(target === 'upi' ? amt : '0.00')
    setCreditBalanceStr(target === 'credit' ? amt : '0.00')
  }

  const returnedValid =
    returnedRows.length > 0 &&
    returnedRows.every((r) => Math.floor(Number(r.boxesStr) || 0) > 0)
  const newValid =
    newRows.length > 0 &&
    newRows.every((r) => Math.floor(Number(r.boxesStr) || 0) > 0)
  const splitValid =
    !netDifferenceDec.gt(0) ||
    splitSumDec.minus(netDifferenceDec).abs().lte(0.01)
  const canSubmitExchange = Boolean(
    exchangeCustomerName.trim().length > 0 &&
      returnedValid &&
      newValid &&
      splitValid &&
      !isSubmittingExchange,
  )

  async function handleConfirmExchangeSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!canSubmitExchange) return
    if (!onConfirmExchange) {
      setExchangeError(
        'Exchange handler is not connected yet. Please update App.tsx to pass onConfirmExchange.',
      )
      return
    }

    setIsSubmittingExchange(true)
    setExchangeError('')
    try {
      const returnedItems: ReturnedExchangeItem[] = returnedRows.map((r) => {
        const boxesReturned = Math.max(1, Math.floor(Number(r.boxesStr) || 1))
        const rateDec = parseNonNegativeDecimal(r.ratePerBoxStr)
        const lineTotalDec = computeLineTotalDecimal(boxesReturned, r.ratePerBoxStr)
        return {
          id: r.rowId,
          inventoryItemId: r.inventoryItemId,
          tileDesignName: r.tileDesignName,
          tileSize: r.tileSize,
          boxesReturned,
          ratePerBox: rateDec.toFixed(2),
          lineTotal: lineTotalDec.toFixed(2),
        }
      })

      const newItems = newRows.map((r) => {
        const boxes = Math.max(1, Math.floor(Number(r.boxesStr) || 1))
        const rateDec = parseNonNegativeDecimal(r.ratePerBoxStr)
        const lineTotalDec = computeLineTotalDecimal(boxes, r.ratePerBoxStr)
        return {
          inventoryItemId: r.inventoryItemId,
          tileDesignName: r.tileDesignName,
          tileSize: r.tileSize,
          boxes,
          ratePerBox: rateDec.toFixed(2),
          lineTotal: lineTotalDec.toFixed(2),
        }
      })

      const isExtraPayable = netDifferenceDec.gt(0)
      const isRefundDue = netDifferenceDec.lt(0)

      const paymentSplit: PaymentSplit = isExtraPayable
        ? {
            cashPaid: parseNonNegativeDecimal(cashPaidStr).toFixed(2),
            upiPaid: parseNonNegativeDecimal(upiPaidStr).toFixed(2),
            creditBalance: parseNonNegativeDecimal(creditBalanceStr).toFixed(2),
          }
        : { cashPaid: '0.00', upiPaid: '0.00', creditBalance: '0.00' }

      const result = await onConfirmExchange({
        customerName: exchangeCustomerName.trim(),
        customerPhone: exchangeCustomerPhone.trim() || undefined,
        villageSite: exchangeVillageSite.trim(),
        linkedBillId: exchangeLinkedBillId,
        linkedInvoiceNumber: exchangeLinkedInvoiceNumber,
        returnedItems,
        newItems,
        returnCreditTotal: returnCreditTotalDec.toFixed(2),
        newItemsTotal: newItemsTotalDec.toFixed(2),
        netPayable: isExtraPayable ? netDifferenceDec.toFixed(2) : '0.00',
        paymentSplit,
        refundAmount: isRefundDue ? netDifferenceDec.abs().toFixed(2) : undefined,
        refundMode: isRefundDue ? exchangeRefundMode : undefined,
        date: exchangeDate || todayDate,
      })

      const totalReturnedBoxes = returnedItems.reduce(
        (sum, it) => sum + it.boxesReturned,
        0,
      )
      const totalNewBoxes = newItems.reduce((sum, it) => sum + it.boxes, 0)

      setExchangeConfirmation({
        invoiceNumber: result?.invoiceNumber ?? 'EXCHANGE-RECORDED',
        serial: result?.serial ?? null,
        customerName: exchangeCustomerName.trim(),
        returnedBoxes: totalReturnedBoxes,
        newBoxes: totalNewBoxes,
        netDifference: netDifferenceDec.toFixed(2),
      })

      // Reset form for next exchange
      setBillLookupQuery('')
      setExchangeLinkedBillId(undefined)
      setExchangeLinkedInvoiceNumber(undefined)
      setExchangeCustomerName('')
      setExchangeCustomerPhone('')
      setExchangeVillageSite('')
      setReturnedRows([])
      setNewRows([])
      setCashPaidStr('0.00')
      setUpiPaidStr('0.00')
      setCreditBalanceStr('0.00')
    } catch (err) {
      setExchangeError(
        err instanceof Error
          ? err.message
          : 'Failed to record tile-for-tile exchange.',
      )
    } finally {
      setIsSubmittingExchange(false)
    }
  }

  const selectedTile = useMemo(
    () => inventory.find((i) => i.id === selectedTileId) ?? null,
    [inventory, selectedTileId],
  )

  const matches = useMemo(
    () => matchTilesByPrefix(inventory, tileQuery),
    [inventory, tileQuery],
  )

  const boxesNum = Math.max(0, Math.floor(Number(boxesStr) || 0))
  const analysis = useMemo(
    () =>
      analyzeStandaloneTileReturn(
        selectedTile,
        boxesNum,
        amountPaidBackStr,
        sellingRateStr,
      ),
    [selectedTile, boxesNum, amountPaidBackStr, sellingRateStr],
  )

  const linkedBill = useMemo(
    () => savedBills.find((b) => b.id === linkedBillId) ?? null,
    [savedBills, linkedBillId],
  )

  const linkedBillMatch = useMemo(() => {
    if (!linkedBill || !selectedTile) return null
    const matchingItems = linkedBill.items.filter(
      (it) =>
        it.inventoryItemId === selectedTile.id ||
        it.tileDesignName.trim().toLowerCase() ===
          selectedTile.name.trim().toLowerCase(),
    )
    const netReturnableBoxes = matchingItems.reduce((sum, it) => sum + it.boxes, 0)
    const billedValueForTile = matchingItems.reduce(
      (sum, it) => sum.plus(parseNonNegativeDecimal(it.lineTotal)),
      new Decimal(0),
    )
    const billGrandTotal = parseNonNegativeDecimal(linkedBill.grandTotal)
    return {
      netReturnableBoxes,
      billedValueForTile:
        billedValueForTile.gt(0) ? billedValueForTile : billGrandTotal,
    }
  }, [linkedBill, selectedTile])

  const exceedsSellingValue = !isEmployeeMode && analysis.status === 'overpaid'
  const exceedsLinkedBillBoxes = Boolean(
    linkedBillMatch && boxesNum > linkedBillMatch.netReturnableBoxes,
  )
  const exceedsLinkedBillValue = Boolean(
    !isEmployeeMode &&
      linkedBillMatch &&
      analysis.amountReturnedTotal.gt(linkedBillMatch.billedValueForTile),
  )
  const needsOverRefundOverride =
    exceedsSellingValue || exceedsLinkedBillBoxes || exceedsLinkedBillValue
  const hasOverRefundOverride = overRefundOverrideReason.trim().length > 0

  const totals = useMemo(() => {
    let totalBoxes = 0
    let totalRefunded = new Decimal(0)
    let totalRetained = new Decimal(0)
    for (const r of tileReturns) {
      totalBoxes += r.boxesReturned
      totalRefunded = totalRefunded.plus(
        parseNonNegativeDecimal(r.amountReturnedTotal),
      )
      try {
        totalRetained = totalRetained.plus(
          new Decimal(r.handlingRetainedTotal || '0'),
        )
      } catch {
        // Ignore non-numeric legacy entries
      }
    }
    return { totalBoxes, totalRefunded, totalRetained }
  }, [tileReturns])

  function handleSelectTile(tile: InventoryItem) {
    setSelectedTileId(tile.id)
    setTileQuery(tile.name)
    if (!isEmployeeMode) {
      setSellingRateStr(tile.defaultRate || '')
    }
    setDropdownOpen(false)
    setBanner('')
  }

  const canConfirm = Boolean(
    selectedTile &&
      boxesNum > 0 &&
      (!needsOverRefundOverride || (!isEmployeeMode && hasOverRefundOverride)),
  )

  function handleConfirmReturn(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedTile || boxesNum <= 0 || !canConfirm) return

    const baseReason =
      reason.trim() ||
      (isEmployeeMode
        ? 'Customer tile return'
        : analysis.status === 'deducted'
          ? 'Handling / delay deduction'
          : analysis.status === 'full_refund'
            ? 'Full refund'
            : 'Customer tile return')

    const reasonParts = [baseReason]
    if (linkedBill) {
      reasonParts.push(`Invoice: ${linkedBill.invoiceNumber}`)
    }
    if (needsOverRefundOverride && hasOverRefundOverride) {
      reasonParts.push(`Owner Override: ${overRefundOverrideReason.trim()}`)
    }
    const finalReason = reasonParts.join(' · ')

    const record: TileReturnRecord = {
      id: `tret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: returnDate || todayDate,
      inventoryItemId: selectedTile.id,
      tileDesignName: selectedTile.name,
      tileSize: selectedTile.size,
      boxesReturned: boxesNum,
      amountReturnedTotal: isEmployeeMode
        ? '0.00'
        : analysis.amountReturnedTotal.toFixed(2),
      returnedPerBox: isEmployeeMode
        ? '0.00'
        : analysis.returnedPerBox.toFixed(2),
      normalSellingRate: isEmployeeMode
        ? '0.00'
        : analysis.sellingRate.toFixed(2),
      factoryRate: isEmployeeMode ? '0.00' : analysis.factoryRate.toFixed(2),
      handlingRetainedTotal: isEmployeeMode
        ? '0.00'
        : analysis.handlingRetainedTotal.toFixed(2),
      handlingRetainedPerBox: isEmployeeMode
        ? '0.00'
        : analysis.handlingRetainedPerBox.toFixed(2),
      reason: finalReason,
      refundMode: (isEmployeeMode
        ? 'Cash'
        : refundMode) as TileReturnRecord['refundMode'],
      createdAt: new Date().toISOString(),
    }

    onRecordReturn(record)
    setBanner(
      isEmployeeMode
        ? `Added +${boxesNum} ${boxesNum === 1 ? 'box' : 'boxes'} of "${selectedTile.name}" back to godown stock.`
        : `Added +${boxesNum} ${boxesNum === 1 ? 'box' : 'boxes'} of "${selectedTile.name}" back to godown stock · ${refundMode}: ${formatINRExactTwoDecimals(analysis.amountReturnedTotal)}.`,
    )
    setTileQuery('')
    setSelectedTileId(null)
    setBoxesStr('1')
    setSellingRateStr('')
    setAmountPaidBackStr('')
    setReason('')
    setLinkedBillId('')
    setOverRefundOverrideReason('')
  }

  return (
    <div className="no-print">
      {/* Mode Toggle: Standard Return | Tile-for-Tile Exchange */}
      <div
        className="mode-tabs"
        role="tablist"
        aria-label="Return or Exchange mode"
        style={{ marginBottom: 18 }}
      >
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'standard'}
          className={`mode-tab ${mode === 'standard' ? 'active' : ''}`}
          onClick={() => setMode('standard')}
        >
          <RotateCcw size={15} />
          Standard Return
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'exchange'}
          className={`mode-tab ${mode === 'exchange' ? 'active' : ''}`}
          onClick={() => setMode('exchange')}
        >
          <ArrowLeftRight size={15} />
          Tile-for-Tile Exchange
        </button>
      </div>

      {mode === 'standard' && (
        <>
          {banner && (
            <div className="inv-banner ok" role="status">
              <CheckCircle2 size={16} />
              <span>{banner}</span>
            </div>
          )}

      {/* Compact Return KPI Strip */}
      <div className="sum-kpi-grid" style={{ marginBottom: 22 }}>
        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Boxes Returned to Stock</span>
            <RotateCcw size={16} color="var(--accent)" />
          </div>
          <div className="sum-kpi-val mono">{totals.totalBoxes}</div>
          <div className="sum-kpi-sub mono">
            {tileReturns.length}{' '}
            {tileReturns.length === 1 ? 'return entry' : 'return entries'}
          </div>
        </div>

        {!isEmployeeMode && (
          <>
            <div className="sum-kpi-card home-kpi">
              <div className="sum-kpi-top">
                <span className="sum-kpi-label">Total Paid Back</span>
              </div>
              <div className="sum-kpi-val mono">
                {formatINRExactTwoDecimals(totals.totalRefunded)}
              </div>
              <div className="sum-kpi-sub">
                Cash / UPI / Credit Adj. returned to customers
              </div>
            </div>

            <div className="sum-kpi-card home-kpi">
              <div className="sum-kpi-top">
                <span className="sum-kpi-label">
                  Handling / Waiting Retained
                </span>
              </div>
              <div
                className="sum-kpi-val mono"
                style={{
                  color: totals.totalRetained.gte(0)
                    ? 'var(--emerald)'
                    : 'var(--danger)',
                }}
              >
                {totals.totalRetained.gte(0) ? '+' : '−'}
                {formatINRExactTwoDecimals(totals.totalRetained.abs())}
              </div>
              <div className="sum-kpi-sub">
                Difference vs normal selling price kept for unloading/delay
              </div>
            </div>
          </>
        )}
      </div>

      {/* Add Returned Tiles Form */}
      <section className="card allow-overflow">
        <div className="card-header">
          <h2 className="card-title">
            <RotateCcw size={18} color="var(--accent)" />
            {isEmployeeMode
              ? 'Tile Return Stock Log'
              : 'Tile Return & Refund Check'}
          </h2>
        </div>

        <form className="card-body" onSubmit={handleConfirmReturn}>
          <div className="return-form-grid">
            <div className="autocomplete-wrap">
              <label className="field-label" htmlFor="ret-tile-search">
                Tile Design
              </label>
              <input
                id="ret-tile-search"
                type="text"
                placeholder="Type starting letters (e.g. A)..."
                autoComplete="off"
                value={tileQuery}
                onFocus={() => setDropdownOpen(true)}
                onBlur={() => {
                  window.setTimeout(() => setDropdownOpen(false), 160)
                }}
                onChange={(e) => {
                  setTileQuery(e.target.value)
                  setSelectedTileId(null)
                  setDropdownOpen(true)
                }}
              />

              {dropdownOpen && (
                <div
                  className="autocomplete-dropdown"
                  style={{ minWidth: 340 }}
                  role="listbox"
                >
                  {matches.length === 0 ? (
                    <div
                      style={{
                        padding: '12px 14px',
                        fontSize: '0.84rem',
                        color: 'var(--ink-subtle)',
                      }}
                    >
                      No matching tile in godown inventory.
                    </div>
                  ) : (
                    matches.slice(0, 8).map((tile) => (
                      <button
                        key={tile.id}
                        type="button"
                        className={`autocomplete-option ${
                          tile.boxes === 0 ? 'is-out' : ''
                        }`}
                        onMouseDown={(e) => {
                          e.preventDefault()
                          handleSelectTile(tile)
                        }}
                      >
                        <div>
                          <strong>{tile.name}</strong>
                          <div className="opt-meta">
                            {tile.size} · {tile.category}
                          </div>
                        </div>
                        <span className="opt-count mono">
                          {tile.boxes} boxes
                          {!isEmployeeMode && ` · ₹${tile.defaultRate || '0'}`}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
              {selectedTile && (
                <div
                  className="mono"
                  style={{
                    fontSize: '0.75rem',
                    color: 'var(--ink-muted)',
                    marginTop: 4,
                  }}
                >
                  {selectedTile.size} · Stock: {selectedTile.boxes} boxes
                  {!isEmployeeMode && selectedTile.factoryRate
                    ? ` · Factory ₹${selectedTile.factoryRate}`
                    : ''}
                </div>
              )}
            </div>

            <div>
              <label className="field-label" htmlFor="ret-boxes">
                Return Boxes
              </label>
              <input
                id="ret-boxes"
                type="text"
                inputMode="numeric"
                className="mono"
                placeholder="1"
                value={boxesStr}
                onChange={(e) => {
                  const clean = sanitizeWholeInt(e.target.value)
                  if (clean !== null) setBoxesStr(clean)
                }}
              />
            </div>

            {!isEmployeeMode && (
              <>
                <div>
                  <label className="field-label" htmlFor="ret-sell-rate">
                    Sold Rate (₹)
                  </label>
                  <div className="price-input-wrap" style={{ width: '100%' }}>
                    <span className="price-prefix">₹</span>
                    <input
                      id="ret-sell-rate"
                      type="text"
                      inputMode="decimal"
                      className="mono"
                      placeholder="750"
                      value={sellingRateStr}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null) setSellingRateStr(clean)
                      }}
                      onBlur={() =>
                        setSellingRateStr((v) => normalizeDecimalOnBlur(v))
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="field-label" htmlFor="ret-amt-paid">
                    Paid Back (₹)
                  </label>
                  <div className="price-input-wrap" style={{ width: '100%' }}>
                    <span className="price-prefix">₹</span>
                    <input
                      id="ret-amt-paid"
                      type="text"
                      inputMode="decimal"
                      className="mono"
                      placeholder="720"
                      value={amountPaidBackStr}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null) setAmountPaidBackStr(clean)
                      }}
                      onBlur={() =>
                        setAmountPaidBackStr((v) => normalizeDecimalOnBlur(v))
                      }
                    />
                  </div>
                </div>

                <div>
                  <label className="field-label" htmlFor="ret-mode">
                    Refund Mode
                  </label>
                  <select
                    id="ret-mode"
                    value={refundMode}
                    onChange={(e) =>
                      setRefundMode(e.target.value as ReturnRefundMode)
                    }
                  >
                    <option value="Cash">Cash</option>
                    <option value="UPI">UPI</option>
                    <option value="Adjust Against Pending Credit">
                      Adjust Against Pending Credit
                    </option>
                  </select>
                </div>
              </>
            )}

            {savedBills.length > 0 && (
              <div>
                <label className="field-label" htmlFor="ret-linked-bill">
                  Linked Invoice (Optional)
                </label>
                <select
                  id="ret-linked-bill"
                  value={linkedBillId}
                  onChange={(e) => setLinkedBillId(e.target.value)}
                >
                  <option value="">Standalone (No linked bill)</option>
                  {savedBills.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.invoiceNumber} — {b.customerName} ({b.totalBoxes} boxes)
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label className="field-label" htmlFor="ret-date">
                Return Date
              </label>
              <input
                id="ret-date"
                type="date"
                value={returnDate}
                onChange={(e) => setReturnDate(e.target.value)}
              />
            </div>
          </div>

          <div style={{ marginTop: 12 }}>
            <label className="field-label" htmlFor="ret-reason">
              Reason / Note (Optional)
            </label>
            <input
              id="ret-reason"
              type="text"
              placeholder="e.g. 5 days late — ₹30 unloading / waiting deduction"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="quick-presets" style={{ marginTop: 8 }}>
              {REASON_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className="chip-btn"
                  onClick={() => setReason(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Live Price & Stock Match Analysis */}
          {selectedTile && boxesNum > 0 && (
            <div
              className={`return-analysis-box ${
                !isEmployeeMode && needsOverRefundOverride ? 'warn' : ''
              }`}
              role="status"
            >
              <div className="return-analysis-grid">
                <div>
                  <span>Stock Update</span>
                  <strong className="mono" style={{ color: 'var(--emerald)' }}>
                    {selectedTile.boxes} → {selectedTile.boxes + boxesNum}{' '}
                    boxes (+{boxesNum})
                  </strong>
                </div>
                {!isEmployeeMode && (
                  <>
                    <div>
                      <span>Sold Value ({boxesNum} box)</span>
                      <strong className="mono">
                        {formatINRExactTwoDecimals(analysis.expectedSellingTotal)}
                      </strong>
                    </div>
                    <div>
                      <span>Paid Back ({refundMode})</span>
                      <strong className="mono">
                        {formatINRExactTwoDecimals(analysis.amountReturnedTotal)} (
                        {formatINRExactTwoDecimals(analysis.returnedPerBox)}/box)
                      </strong>
                    </div>
                    <div>
                      <span>
                        {analysis.status === 'overpaid'
                          ? 'Extra Overpaid'
                          : 'Retained (Handling / Delay)'}
                      </span>
                      <strong
                        className="mono"
                        style={{
                          color:
                            analysis.status === 'overpaid'
                              ? 'var(--danger)'
                              : 'var(--emerald)',
                        }}
                      >
                        {analysis.status === 'overpaid' ? '−' : '+'}
                        {formatINRExactTwoDecimals(
                          analysis.handlingRetainedTotal.abs(),
                        )}{' '}
                        ({formatINRExactTwoDecimals(analysis.handlingRetainedPerBox.abs())}
                        /box)
                      </strong>
                    </div>
                  </>
                )}
              </div>

              {!isEmployeeMode && (
                <div className="return-analysis-note">
                  {analysis.status === 'deducted' && (
                    <span>
                      You kept{' '}
                      <strong className="mono">
                        {formatINRExactTwoDecimals(analysis.handlingRetainedTotal)}
                      </strong>{' '}
                      ({analysis.handlingRetainedPct.toFixed(1)}%) against the ₹
                      {analysis.sellingRate.toFixed(0)}/box rate for waiting /
                      loading / handling.
                      {analysis.factoryRate.gt(0) && (
                        <>
                          {' '}
                          Factory cost: ₹{analysis.factoryRate.toFixed(0)}/box
                          {analysis.diffVsFactoryTotal.gte(0)
                            ? ` (refund is ${formatINRExactTwoDecimals(analysis.diffVsFactoryTotal)} above factory cost).`
                            : ` (refund is ${formatINRExactTwoDecimals(analysis.diffVsFactoryTotal.abs())} below factory cost!).`}
                        </>
                      )}
                    </span>
                  )}
                  {analysis.status === 'full_refund' && (
                    <span>
                      Full selling rate refunded (₹
                      {analysis.sellingRate.toFixed(0)}/box). ₹0.00 handling
                      deduction kept.
                    </span>
                  )}
                  {needsOverRefundOverride && (
                    <div style={{ marginTop: 6 }}>
                      <span style={{ color: 'var(--danger)', fontWeight: 700 }}>
                        <AlertTriangle
                          size={14}
                          style={{ verticalAlign: 'middle', marginRight: 5 }}
                        />
                        {exceedsLinkedBillBoxes && linkedBillMatch
                          ? `Return boxes (${boxesNum}) exceed net returnable boxes (${linkedBillMatch.netReturnableBoxes}) on linked invoice ${linkedBill?.invoiceNumber}. `
                          : ''}
                        {exceedsSellingValue
                          ? `Paid back (${formatINRExactTwoDecimals(analysis.amountReturnedTotal)}) exceeds sold value (${formatINRExactTwoDecimals(analysis.expectedSellingTotal)}). `
                          : ''}
                        {exceedsLinkedBillValue && linkedBillMatch
                          ? `Refund exceeds linked bill value (${formatINRExactTwoDecimals(linkedBillMatch.billedValueForTile)}). `
                          : ''}
                        Enter an Owner Override Reason below to proceed.
                      </span>
                      <div style={{ marginTop: 8 }}>
                        <label
                          className="field-label"
                          htmlFor="ret-override-reason"
                        >
                          Owner Override Reason (Required)
                        </label>
                        <input
                          id="ret-override-reason"
                          type="text"
                          placeholder="e.g. Owner approved transport/damage goodwill refund"
                          value={overRefundOverrideReason}
                          onChange={(e) =>
                            setOverRefundOverrideReason(e.target.value)
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isEmployeeMode && exceedsLinkedBillBoxes && linkedBillMatch && (
                <div className="return-analysis-note">
                  <span style={{ color: 'var(--danger)', fontWeight: 700 }}>
                    <AlertTriangle
                      size={14}
                      style={{ verticalAlign: 'middle', marginRight: 5 }}
                    />
                    Return boxes ({boxesNum}) exceed net returnable boxes (
                    {linkedBillMatch.netReturnableBoxes}) on linked invoice{' '}
                    {linkedBill?.invoiceNumber}. Ask the Owner to override.
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="inv-form-actions" style={{ marginTop: 14 }}>
            <button
              type="submit"
              className="btn btn-primary mobile-full-btn"
              disabled={!canConfirm}
            >
              <RotateCcw size={15} />
              Confirm Return &amp; Add {boxesNum > 0 ? `+${boxesNum} ` : ''}to
              Stock
            </button>
          </div>
        </form>
      </section>

      {/* Return History Log */}
      <section className="card">
        <div className="card-header">
          <h2 className="card-title">
            Return Log ({tileReturns.length})
          </h2>
        </div>

        {tileReturns.length === 0 ? (
          <div className="empty-state">
            No tile returns recorded yet. Pick a tile above when a customer
            brings leftover boxes back.
          </div>
        ) : (
          <div className="rooms-table-wrap">
            <table className="inv-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Tile Design &amp; Size</th>
                  <th className="num">Boxes (+Stock)</th>
                  {!isEmployeeMode && (
                    <>
                      <th className="num">Sold Rate</th>
                      <th className="num">Paid Back</th>
                      <th className="num">Retained Diff</th>
                    </>
                  )}
                  <th>{isEmployeeMode ? 'Reason' : 'Reason / Mode'}</th>
                  {!isEmployeeMode && <th className="num">Action</th>}
                </tr>
              </thead>
              <tbody>
                {tileReturns.map((r) => {
                  const retained = new Decimal(r.handlingRetainedTotal || '0')
                  return (
                    <tr key={r.id}>
                      <td className="mono" data-label="Date">{r.date}</td>
                      <td data-label="Tile Design & Size">
                        <div style={{ fontWeight: 700 }}>
                          {r.tileDesignName}
                        </div>
                        <div
                          className="mono"
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--ink-subtle)',
                          }}
                        >
                          {r.tileSize}
                        </div>
                      </td>
                      <td className="num mono" data-label="Boxes (+Stock)" style={{ fontWeight: 700, color: 'var(--emerald)' }}>
                        +{r.boxesReturned}
                      </td>
                      {!isEmployeeMode && (
                        <>
                          <td className="num mono" data-label="Sold Rate">
                            {formatINRExactTwoDecimals(
                              parseNonNegativeDecimal(r.normalSellingRate),
                            )}
                          </td>
                          <td className="num mono" data-label="Paid Back" style={{ fontWeight: 700 }}>
                            {formatINRExactTwoDecimals(
                              parseNonNegativeDecimal(r.amountReturnedTotal),
                            )}
                            <div
                              style={{
                                fontSize: '0.72rem',
                                color: 'var(--ink-subtle)',
                                fontWeight: 500,
                              }}
                            >
                              {formatINRExactTwoDecimals(
                                parseNonNegativeDecimal(r.returnedPerBox),
                              )}
                              /box
                            </div>
                          </td>
                          <td
                            className="num mono"
                            data-label="Retained Diff"
                            style={{
                              fontWeight: 700,
                              color: retained.gte(0)
                                ? 'var(--emerald)'
                                : 'var(--danger)',
                            }}
                          >
                            {retained.gte(0) ? '+' : '−'}
                            {formatINRExactTwoDecimals(retained.abs())}
                          </td>
                        </>
                      )}
                      <td data-label={isEmployeeMode ? 'Reason' : 'Reason / Mode'}>
                        {!isEmployeeMode && (
                          <span className="cat-pill">{r.refundMode}</span>
                        )}
                        <div
                          style={{
                            fontSize: '0.76rem',
                            color: 'var(--ink-muted)',
                            marginTop: isEmployeeMode ? 0 : 3,
                          }}
                        >
                          {r.reason}
                        </div>
                      </td>
                      {!isEmployeeMode && (
                        <td className="num" data-label="Action">
                          <button
                            type="button"
                            className="btn-icon"
                            title="Delete return & reverse added stock"
                            aria-label={`Delete return entry for ${r.tileDesignName}`}
                            onClick={() => setDeleteConfirmRecord(r)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {deleteConfirmRecord && !isEmployeeMode && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-return-title"
        >
          <div className="bill-modal-box" style={{ maxWidth: 440 }}>
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">Confirm Return Deletion</div>
                <h3 id="delete-return-title" style={{ margin: '4px 0 0' }}>
                  Delete Return for {deleteConfirmRecord.tileDesignName}?
                </h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close delete return modal"
                onClick={() => setDeleteConfirmRecord(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
              Date: <strong className="mono">{deleteConfirmRecord.date}</strong> ·
              Boxes:{' '}
              <strong className="mono">
                +{deleteConfirmRecord.boxesReturned}
              </strong>{' '}
              (will be reversed from stock).
            </p>
            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setDeleteConfirmRecord(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onDeleteReturn(deleteConfirmRecord.id)
                  setDeleteConfirmRecord(null)
                }}
              >
                <Trash2 size={14} />
                Delete Return Record
              </button>
            </div>
          </div>
        </div>
      )}
        </>
      )}

      {mode === 'exchange' && (
        <form onSubmit={handleConfirmExchangeSubmit}>
          {/* Prominent Paper Bill Confirmation Badge */}
          {exchangeConfirmation && (
            <div
              className="inv-banner ok"
              role="status"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: '14px 16px',
                marginBottom: 18,
                border: '2px solid var(--emerald)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <CheckCircle2 size={20} />
                <div>
                  <div
                    className="mono"
                    style={{
                      fontSize: '1.05rem',
                      fontWeight: 800,
                      letterSpacing: '0.02em',
                    }}
                  >
                    {exchangeConfirmation.serial !== null
                      ? `Write on Paper Bill: #${exchangeConfirmation.serial} | ${exchangeConfirmation.invoiceNumber}`
                      : `Write on Paper Bill: #${exchangeConfirmation.invoiceNumber.split('-').pop() ?? ''} | ${exchangeConfirmation.invoiceNumber}`}
                  </div>
                  <div style={{ fontSize: '0.84rem', marginTop: 2 }}>
                    Exchange recorded for <strong>{exchangeConfirmation.customerName}</strong> ·
                    Returned {exchangeConfirmation.returnedBoxes} boxes → Issued {exchangeConfirmation.newBoxes} boxes ·
                    Net:{' '}
                    <span className="mono">
                      {new Decimal(exchangeConfirmation.netDifference).gt(0)
                        ? `Paid ${formatINRExactTwoDecimals(new Decimal(exchangeConfirmation.netDifference))}`
                        : new Decimal(exchangeConfirmation.netDifference).lt(0)
                          ? `Refunded ${formatINRExactTwoDecimals(new Decimal(exchangeConfirmation.netDifference).abs())}`
                          : 'Even Exchange (₹0.00)'}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Dismiss confirmation"
                onClick={() => setExchangeConfirmation(null)}
              >
                <X size={16} />
              </button>
            </div>
          )}

          {exchangeError && (
            <div className="inv-banner err" role="alert" style={{ marginBottom: 16 }}>
              <AlertTriangle size={16} />
              <span>{exchangeError}</span>
            </div>
          )}

          {/* 1. Instant Bill / Customer Lookup */}
          <section className="card allow-overflow" style={{ marginBottom: 18 }}>
            <div className="card-header">
              <h2 className="card-title">
                <Search size={18} color="var(--accent)" />
                1. Instant Bill / Customer Lookup
              </h2>
              {exchangeLinkedBill && (
                <button
                  type="button"
                  className="btn btn-light btn-xs"
                  onClick={handleClearExchangeBill}
                >
                  <X size={13} />
                  Unlink Bill
                </button>
              )}
            </div>

            <div className="card-body">
              <div className="autocomplete-wrap" style={{ marginBottom: 14 }}>
                <label className="field-label" htmlFor="ex-bill-search">
                  Find Previous Bill (10-digit Phone, Customer Name, or Trailing Bill # like 1042)
                </label>
                <input
                  id="ex-bill-search"
                  type="text"
                  autoComplete="off"
                  placeholder="Type phone number (e.g. 9876543210), name, or serial (e.g. 1042)..."
                  value={billLookupQuery}
                  onFocus={() => setBillLookupOpen(true)}
                  onBlur={() => {
                    window.setTimeout(() => setBillLookupOpen(false), 180)
                  }}
                  onChange={(e) => {
                    setBillLookupQuery(e.target.value)
                    setBillLookupOpen(true)
                  }}
                />

                {billLookupOpen && savedBills.length > 0 && (
                  <div
                    className="autocomplete-dropdown"
                    style={{ width: '100%', maxHeight: 280, overflowY: 'auto' }}
                    role="listbox"
                  >
                    {matchedBills.length === 0 ? (
                      <div
                        style={{
                          padding: '12px 14px',
                          fontSize: '0.84rem',
                          color: 'var(--ink-subtle)',
                        }}
                      >
                        No saved bill matches &ldquo;{billLookupQuery}&rdquo;. You can still enter customer details below.
                      </div>
                    ) : (
                      matchedBills.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          className="autocomplete-option"
                          onMouseDown={(e) => {
                            e.preventDefault()
                            handleSelectExchangeBill(b)
                          }}
                        >
                          <div>
                            <strong>{b.customerName}</strong>
                            {b.customerPhone && (
                              <span className="mono" style={{ marginLeft: 8, fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                                {b.customerPhone}
                              </span>
                            )}
                            <div className="opt-meta">
                              <span className="mono">{b.invoiceNumber}</span> · {b.date}
                              {b.villageSite ? ` · ${b.villageSite}` : ''}
                            </div>
                          </div>
                          <span className="opt-count mono">
                            {b.totalBoxes} boxes · {formatINRExactTwoDecimals(parseNonNegativeDecimal(b.grandTotal))}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {exchangeLinkedBill && (
                <div
                  style={{
                    background: 'var(--surface-subtle, #f8fafc)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: '10px 12px',
                    marginBottom: 14,
                  }}
                >
                  <div style={{ fontSize: '0.82rem', fontWeight: 700, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Receipt size={14} color="var(--accent)" />
                    Linked Bill: <span className="mono">{exchangeLinkedBill.invoiceNumber}</span> ({exchangeLinkedBill.date}) — Click any tile below to add to Returned Items:
                  </div>
                  <div className="quick-presets" style={{ flexWrap: 'wrap' }}>
                    {exchangeLinkedBill.items.map((item, idx) => (
                      <button
                        key={item.id ?? `${item.tileDesignName}-${idx}`}
                        type="button"
                        className="chip-btn"
                        onClick={() => handleAddReturnedFromBillItem(item)}
                      >
                        <Plus size={12} style={{ marginRight: 4 }} />
                        {item.tileDesignName} ({item.tileSize}) · {item.boxes} boxes @ ₹{parseNonNegativeDecimal(item.ratePerBox).toFixed(0)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="return-form-grid">
                <div>
                  <label className="field-label" htmlFor="ex-cust-name">
                    Customer Name *
                  </label>
                  <input
                    id="ex-cust-name"
                    type="text"
                    placeholder="Customer / Mason name"
                    value={exchangeCustomerName}
                    onChange={(e) => setExchangeCustomerName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ex-cust-phone">
                    Phone Number (Optional)
                  </label>
                  <input
                    id="ex-cust-phone"
                    type="tel"
                    className="mono"
                    placeholder="10-digit mobile (optional)"
                    value={exchangeCustomerPhone}
                    onChange={(e) => setExchangeCustomerPhone(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ex-village">
                    Village / Site (Optional)
                  </label>
                  <input
                    id="ex-village"
                    type="text"
                    placeholder="e.g. Srirangam"
                    value={exchangeVillageSite}
                    onChange={(e) => setExchangeVillageSite(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ex-date">
                    Exchange Date
                  </label>
                  <input
                    id="ex-date"
                    type="date"
                    value={exchangeDate}
                    onChange={(e) => setExchangeDate(e.target.value)}
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 2. Returned Tiles (Credit to Customer) */}
          <section className="card allow-overflow" style={{ marginBottom: 18 }}>
            <div className="card-header">
              <h2 className="card-title">
                <RotateCcw size={18} color="var(--emerald)" />
                2. Returned Tiles (Credit to Customer)
              </h2>
              <span className="mono" style={{ fontWeight: 700, color: 'var(--emerald)' }}>
                Credit: {formatINRExactTwoDecimals(returnCreditTotalDec)}
              </span>
            </div>

            <div className="card-body">
              <div className="autocomplete-wrap" style={{ marginBottom: 12 }}>
                <label className="field-label" htmlFor="ex-ret-tile-search">
                  Add Returned Tile from Inventory
                </label>
                <input
                  id="ex-ret-tile-search"
                  type="text"
                  autoComplete="off"
                  placeholder="Type tile name to add returned boxes..."
                  value={exRetTileQuery}
                  onFocus={() => setExRetDropdownOpen(true)}
                  onBlur={() => {
                    window.setTimeout(() => setExRetDropdownOpen(false), 160)
                  }}
                  onChange={(e) => {
                    setExRetTileQuery(e.target.value)
                    setExRetDropdownOpen(true)
                  }}
                />
                {exRetDropdownOpen && (
                  <div className="autocomplete-dropdown" style={{ minWidth: 320 }} role="listbox">
                    {exRetMatches.length === 0 ? (
                      <div style={{ padding: '10px 14px', fontSize: '0.84rem', color: 'var(--ink-subtle)' }}>
                        No matching tile in inventory.
                      </div>
                    ) : (
                      exRetMatches.slice(0, 8).map((tile) => (
                        <button
                          key={tile.id}
                          type="button"
                          className="autocomplete-option"
                          onMouseDown={(e) => {
                            e.preventDefault()
                            handleAddReturnedFromInventory(tile)
                          }}
                        >
                          <div>
                            <strong>{tile.name}</strong>
                            <div className="opt-meta">{tile.size} · {tile.category}</div>
                          </div>
                          <span className="opt-count mono">
                            {tile.boxes} boxes · ₹{tile.defaultRate || '0'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {returnedRows.length === 0 ? (
                <div className="empty-state" style={{ padding: '16px 12px' }}>
                  No returned tiles added yet. Click an item from the linked bill above or search inventory.
                </div>
              ) : (
                <div className="rooms-table-wrap">
                  <table className="inv-table">
                    <thead>
                      <tr>
                        <th>Returned Tile</th>
                        <th className="num">Boxes</th>
                        <th className="num">Credit Rate / Box (₹)</th>
                        <th className="num">Line Credit</th>
                        <th className="num">Remove</th>
                      </tr>
                    </thead>
                    <tbody>
                      {returnedRows.map((row) => {
                        const boxes = Math.max(0, Math.floor(Number(row.boxesStr) || 0))
                        const lineDec = computeLineTotalDecimal(boxes, row.ratePerBoxStr)
                        return (
                          <tr key={row.rowId}>
                            <td data-label="Returned Tile">
                              <div style={{ fontWeight: 700 }}>{row.tileDesignName}</div>
                              <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--ink-subtle)' }}>
                                {row.tileSize}
                                {row.maxBillBoxes !== undefined ? ` · Billed: ${row.maxBillBoxes} boxes` : ''}
                              </div>
                            </td>
                            <td className="num" data-label="Boxes">
                              <input
                                type="text"
                                inputMode="numeric"
                                className="mono"
                                style={{ width: 76, textAlign: 'right' }}
                                aria-label={`Returned boxes for ${row.tileDesignName}`}
                                value={row.boxesStr}
                                onChange={(e) => {
                                  const clean = sanitizeWholeInt(e.target.value)
                                  if (clean === null) return
                                  setReturnedRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, boxesStr: clean } : r,
                                    ),
                                  )
                                }}
                              />
                            </td>
                            <td className="num" data-label="Credit Rate / Box">
                              <input
                                type="text"
                                inputMode="decimal"
                                className="mono"
                                style={{ width: 100, textAlign: 'right' }}
                                aria-label={`Credit rate for ${row.tileDesignName}`}
                                value={row.ratePerBoxStr}
                                onChange={(e) => {
                                  const clean = sanitizeDecimal(e.target.value)
                                  if (clean === null) return
                                  setReturnedRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, ratePerBoxStr: clean } : r,
                                    ),
                                  )
                                }}
                                onBlur={() =>
                                  setReturnedRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, ratePerBoxStr: normalizeDecimalOnBlur(r.ratePerBoxStr) || '0.00' }
                                        : r,
                                    ),
                                  )
                                }
                              />
                            </td>
                            <td className="num mono" data-label="Line Credit" style={{ fontWeight: 700, color: 'var(--emerald)' }}>
                              {formatINRExactTwoDecimals(lineDec)}
                            </td>
                            <td className="num" data-label="Remove">
                              <button
                                type="button"
                                className="btn-icon"
                                aria-label={`Remove ${row.tileDesignName}`}
                                onClick={() =>
                                  setReturnedRows((prev) =>
                                    prev.filter((r) => r.rowId !== row.rowId),
                                  )
                                }
                              >
                                <Trash2 size={14} />
                              </button>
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

          {/* 3. New Replacement Tiles (Taken by Customer) */}
          <section className="card allow-overflow" style={{ marginBottom: 18 }}>
            <div className="card-header">
              <h2 className="card-title">
                <ArrowLeftRight size={18} color="var(--accent)" />
                3. New Replacement Tiles (Taken by Customer)
              </h2>
              <span className="mono" style={{ fontWeight: 700 }}>
                New Total: {formatINRExactTwoDecimals(newItemsTotalDec)}
              </span>
            </div>

            <div className="card-body">
              <div className="autocomplete-wrap" style={{ marginBottom: 12 }}>
                <label className="field-label" htmlFor="ex-new-tile-search">
                  Add Replacement Tile from Inventory
                </label>
                <input
                  id="ex-new-tile-search"
                  type="text"
                  autoComplete="off"
                  placeholder="Type tile name to add replacement boxes..."
                  value={exNewTileQuery}
                  onFocus={() => setExNewDropdownOpen(true)}
                  onBlur={() => {
                    window.setTimeout(() => setExNewDropdownOpen(false), 160)
                  }}
                  onChange={(e) => {
                    setExNewTileQuery(e.target.value)
                    setExNewDropdownOpen(true)
                  }}
                />
                {exNewDropdownOpen && (
                  <div className="autocomplete-dropdown" style={{ minWidth: 320 }} role="listbox">
                    {exNewMatches.length === 0 ? (
                      <div style={{ padding: '10px 14px', fontSize: '0.84rem', color: 'var(--ink-subtle)' }}>
                        No matching tile in inventory.
                      </div>
                    ) : (
                      exNewMatches.slice(0, 8).map((tile) => (
                        <button
                          key={tile.id}
                          type="button"
                          className={`autocomplete-option ${tile.boxes === 0 ? 'is-out' : ''}`}
                          onMouseDown={(e) => {
                            e.preventDefault()
                            handleAddNewFromInventory(tile)
                          }}
                        >
                          <div>
                            <strong>{tile.name}</strong>
                            <div className="opt-meta">{tile.size} · {tile.category}</div>
                          </div>
                          <span className="opt-count mono">
                            {tile.boxes} boxes · ₹{tile.defaultRate || '0'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>

              {newRows.length === 0 ? (
                <div className="empty-state" style={{ padding: '16px 12px' }}>
                  No replacement tiles added yet. Search inventory above to select new tiles.
                </div>
              ) : (
                <div className="rooms-table-wrap">
                  <table className="inv-table">
                    <thead>
                      <tr>
                        <th>New Tile</th>
                        <th className="num">Boxes</th>
                        <th className="num">Rate / Box (₹)</th>
                        <th className="num">Line Total</th>
                        <th className="num">Remove</th>
                      </tr>
                    </thead>
                    <tbody>
                      {newRows.map((row) => {
                        const boxes = Math.max(0, Math.floor(Number(row.boxesStr) || 0))
                        const lineDec = computeLineTotalDecimal(boxes, row.ratePerBoxStr)
                        return (
                          <tr key={row.rowId}>
                            <td data-label="New Tile">
                              <div style={{ fontWeight: 700 }}>{row.tileDesignName}</div>
                              <div className="mono" style={{ fontSize: '0.75rem', color: 'var(--ink-subtle)' }}>
                                {row.tileSize}
                                {row.availableStock !== undefined ? ` · Stock: ${row.availableStock} boxes` : ''}
                              </div>
                            </td>
                            <td className="num" data-label="Boxes">
                              <input
                                type="text"
                                inputMode="numeric"
                                className="mono"
                                style={{ width: 76, textAlign: 'right' }}
                                aria-label={`New boxes for ${row.tileDesignName}`}
                                value={row.boxesStr}
                                onChange={(e) => {
                                  const clean = sanitizeWholeInt(e.target.value)
                                  if (clean === null) return
                                  setNewRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, boxesStr: clean } : r,
                                    ),
                                  )
                                }}
                              />
                            </td>
                            <td className="num" data-label="Rate / Box">
                              <input
                                type="text"
                                inputMode="decimal"
                                className="mono"
                                style={{ width: 100, textAlign: 'right' }}
                                aria-label={`Rate for ${row.tileDesignName}`}
                                value={row.ratePerBoxStr}
                                onChange={(e) => {
                                  const clean = sanitizeDecimal(e.target.value)
                                  if (clean === null) return
                                  setNewRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId ? { ...r, ratePerBoxStr: clean } : r,
                                    ),
                                  )
                                }}
                                onBlur={() =>
                                  setNewRows((prev) =>
                                    prev.map((r) =>
                                      r.rowId === row.rowId
                                        ? { ...r, ratePerBoxStr: normalizeDecimalOnBlur(r.ratePerBoxStr) || '0.00' }
                                        : r,
                                    ),
                                  )
                                }
                              />
                            </td>
                            <td className="num mono" data-label="Line Total" style={{ fontWeight: 700 }}>
                              {formatINRExactTwoDecimals(lineDec)}
                            </td>
                            <td className="num" data-label="Remove">
                              <button
                                type="button"
                                className="btn-icon"
                                aria-label={`Remove ${row.tileDesignName}`}
                                onClick={() =>
                                  setNewRows((prev) =>
                                    prev.filter((r) => r.rowId !== row.rowId),
                                  )
                                }
                              >
                                <Trash2 size={14} />
                              </button>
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

          {/* 4. Live Settlement Calculator */}
          <section className="card" style={{ marginBottom: 18 }}>
            <div className="card-header">
              <h2 className="card-title">4. Live Settlement Calculator</h2>
            </div>

            <div className="card-body">
              <div className="return-analysis-box" style={{ marginBottom: 14 }}>
                <div className="return-analysis-grid">
                  <div>
                    <span>New Tiles Total</span>
                    <strong className="mono">{formatINRExactTwoDecimals(newItemsTotalDec)}</strong>
                  </div>
                  <div>
                    <span>Return Credit</span>
                    <strong className="mono" style={{ color: 'var(--emerald)' }}>
                      −{formatINRExactTwoDecimals(returnCreditTotalDec)}
                    </strong>
                  </div>
                  <div>
                    <span>
                      {netDifferenceDec.gt(0)
                        ? 'Extra Payable by Customer'
                        : netDifferenceDec.lt(0)
                          ? 'Refund Due to Customer'
                          : 'Even Exchange'}
                    </span>
                    <strong
                      className="mono"
                      style={{
                        color: netDifferenceDec.gt(0)
                          ? 'var(--accent)'
                          : netDifferenceDec.lt(0)
                            ? 'var(--emerald)'
                            : 'var(--ink)',
                      }}
                    >
                      {netDifferenceDec.eq(0)
                        ? '₹0.00 (Even Exchange)'
                        : formatINRExactTwoDecimals(netDifferenceDec.abs())}
                    </strong>
                  </div>
                </div>
              </div>

              {netDifferenceDec.gt(0) && (
                <div
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 14,
                    marginBottom: 14,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 8,
                      marginBottom: 10,
                    }}
                  >
                    <strong style={{ fontSize: '0.9rem' }}>
                      Split Payment for Extra Payable ({formatINRExactTwoDecimals(netDifferenceDec)})
                    </strong>
                    <div className="quick-presets">
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => handleFillSplitPreset('cash')}
                      >
                        Full Cash
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => handleFillSplitPreset('upi')}
                      >
                        Full UPI
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => handleFillSplitPreset('credit')}
                      >
                        Full Credit
                      </button>
                    </div>
                  </div>

                  <div className="return-form-grid">
                    <div>
                      <label className="field-label" htmlFor="ex-split-cash">
                        Cash (₹)
                      </label>
                      <input
                        id="ex-split-cash"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        value={cashPaidStr}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) setCashPaidStr(clean)
                        }}
                        onBlur={() =>
                          setCashPaidStr((v) => normalizeDecimalOnBlur(v) || '0.00')
                        }
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="ex-split-upi">
                        UPI (₹)
                      </label>
                      <input
                        id="ex-split-upi"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        value={upiPaidStr}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) setUpiPaidStr(clean)
                        }}
                        onBlur={() =>
                          setUpiPaidStr((v) => normalizeDecimalOnBlur(v) || '0.00')
                        }
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="ex-split-credit">
                        Credit Balance (₹)
                      </label>
                      <input
                        id="ex-split-credit"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        value={creditBalanceStr}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) setCreditBalanceStr(clean)
                        }}
                        onBlur={() =>
                          setCreditBalanceStr((v) => normalizeDecimalOnBlur(v) || '0.00')
                        }
                      />
                    </div>
                  </div>

                  <div
                    className="mono"
                    style={{
                      marginTop: 8,
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      color: splitValid ? 'var(--emerald)' : 'var(--danger)',
                    }}
                  >
                    {splitValid
                      ? `Split matched: ${formatINRExactTwoDecimals(splitSumDec)}`
                      : splitRemainingDec.gt(0)
                        ? `Remaining to allocate: ${formatINRExactTwoDecimals(splitRemainingDec)}`
                        : `Split exceeds payable by ${formatINRExactTwoDecimals(splitRemainingDec.abs())}`}
                  </div>
                </div>
              )}

              {netDifferenceDec.lt(0) && (
                <div
                  style={{
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    padding: 14,
                    marginBottom: 14,
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', marginBottom: 8 }}>
                    Refund Due to Customer: <span className="mono">{formatINRExactTwoDecimals(netDifferenceDec.abs())}</span>
                  </div>
                  <div style={{ maxWidth: 260 }}>
                    <label className="field-label" htmlFor="ex-refund-mode">
                      Refund Mode
                    </label>
                    <select
                      id="ex-refund-mode"
                      value={exchangeRefundMode}
                      onChange={(e) =>
                        setExchangeRefundMode(e.target.value as 'Cash' | 'UPI')
                      }
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                    </select>
                  </div>
                </div>
              )}

              {netDifferenceDec.eq(0) && returnedRows.length > 0 && newRows.length > 0 && (
                <div
                  style={{
                    fontSize: '0.88rem',
                    fontWeight: 700,
                    color: 'var(--emerald)',
                    marginBottom: 14,
                  }}
                >
                  Even exchange! Return credit exactly matches new replacement tiles (₹0.00 difference).
                </div>
              )}

              <div className="inv-form-actions">
                <button
                  type="submit"
                  className="btn btn-primary mobile-full-btn"
                  disabled={!canSubmitExchange}
                >
                  <ArrowLeftRight size={15} />
                  {isSubmittingExchange
                    ? 'Recording Exchange...'
                    : 'Confirm Tile-for-Tile Exchange'}
                </button>
              </div>
            </div>
          </section>
        </form>
      )}
    </div>
  )
}
