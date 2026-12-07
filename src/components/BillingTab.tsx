import { useEffect, useMemo, useState } from 'react'
import Decimal from 'decimal.js'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Ruler,
  Save,
  Send,
  ShieldAlert,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import CreditLedgerSection, { type CustomerMasterRecord } from './CreditLedgerSection'
import {
  type ApprovalRules,
  DEFAULT_APPROVAL_RULES,
  type DraftBillRecord,
  type EstimatorSnapshotData,
  evaluateDraftApprovalRequirements,
} from '../lib/approvalWorkflow'
import {
  applyBillBoxReturn,
  type BillLineItem,
  calculateBillTotals,
  computeBillReturnPreview,
  createDefaultProfitTiers,
  evaluateBillProfit,
  formatAutoInvoiceNumber,
  getBillCreditStatus,
  type InventoryItem,
  matchTilesByPrefix,
  normalizeCreditPersonKey,
  type PaymentMode,
  type ProfitThresholdTier,
  type SavedBill,
  STANDARD_TILE_SIZES,
  validateBillStock,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

export interface BillingHeader {
  date: string
  customerName: string
  customerPhone: string
  villageSite: string
  paymentMode: PaymentMode
}

interface BillingTabProps {
  inventory: InventoryItem[]
  lineItems: BillLineItem[]
  onChangeLineItems: (items: BillLineItem[]) => void
  header: BillingHeader
  onChangeHeader: (header: BillingHeader) => void
  nextInvoiceSerial: number
  profitTiers: ProfitThresholdTier[]
  onChangeProfitTiers: (tiers: ProfitThresholdTier[]) => void
  savedBills: SavedBill[]
  onConfirmBill: (bill: SavedBill) => void
  onDeleteSavedBill: (billId: string, restoreStock: boolean) => void
  onRecordCreditPayment: (
    personKey: string,
    amount: string,
    date: string,
    mode: 'Cash' | 'UPI',
    note?: string,
  ) => void
  onMarkCreditReminded: (personKey: string, reminderDate: string) => void
  onResetBillDraft: () => void
  carryOverNote?: string
  todayDate: string
  isEmployeeMode?: boolean
  onRecordCustomerAdvance?: (
    personKey: string,
    amount: string,
    date: string,
    mode: 'Cash' | 'UPI',
    note?: string,
  ) => void
  onApplyBillPartialReturn?: (
    billId: string,
    updatedBill: SavedBill,
    updatedInventory: InventoryItem[],
  ) => void
  onEditCreditPayment?: (
    billId: string,
    paymentId: string,
    updated: { amount: string; date: string; mode: 'Cash' | 'UPI'; note?: string },
    auditReason: string,
  ) => void
  onReverseCreditPayment?: (
    billId: string,
    paymentId: string,
    auditReason: string,
  ) => void
  customers?: CustomerMasterRecord[]
  onUpdateCustomer?: (
    customerId: string,
    updates: { name?: string; phone?: string; villageSite?: string },
  ) => void
  customerAdvances?: Record<string, string>
  approvalRules?: ApprovalRules
  estimatorData?: EstimatorSnapshotData | null
  editingDraft?: DraftBillRecord | null
  onSaveDraftBill?: (draftInput: {
    items: BillLineItem[]
    header: BillingHeader
    amountPaidInitial: string
    bargainTotal: string
    freeSampleWarranty: boolean
    subtotal: string
    finalTotal: string
    totalBoxes: number
    estimatorData: EstimatorSnapshotData | null
    existingDraftId?: string
  }) => Promise<void> | void
  onClearEditingDraft?: () => void
}

function sanitizeDecimal(value: string): string | null {
  if (value === '') return ''
  if (/^\d*\.?\d*$/.test(value)) return value
  return null
}

function sanitizeWholeInt(value: string): string | null {
  if (value === '') return ''
  if (/^\d*$/.test(value)) return value
  return null
}

function normalizeDecimalOnBlur(value: string): string {
  const trimmed = value.trim()
  if (trimmed === '') return ''
  return parseNonNegativeDecimal(trimmed).toFixed(2)
}

function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  )
}

export default function BillingTab({
  inventory,
  lineItems,
  onChangeLineItems,
  header,
  onChangeHeader,
  nextInvoiceSerial,
  profitTiers,
  onChangeProfitTiers,
  savedBills,
  onConfirmBill,
  onDeleteSavedBill,
  onRecordCreditPayment,
  onMarkCreditReminded,
  onResetBillDraft,
  carryOverNote,
  todayDate,
  isEmployeeMode = false,
  onRecordCustomerAdvance,
  onApplyBillPartialReturn,
  onEditCreditPayment,
  onReverseCreditPayment,
  customers,
  onUpdateCustomer,
  customerAdvances,
  approvalRules,
  estimatorData = null,
  editingDraft = null,
  onSaveDraftBill,
  onClearEditingDraft,
}: BillingTabProps) {
  const [openDropdownRowId, setOpenDropdownRowId] = useState<string | null>(
    null,
  )
  const [highlightedIdx, setHighlightedIdx] = useState(0)
  const [confirmedBanner, setConfirmedBanner] = useState<SavedBill | null>(null)
  const [popupBill, setPopupBill] = useState<SavedBill | null>(null)
  const [cancelBill, setCancelBill] = useState<SavedBill | null>(null)
  const [actionNote, setActionNote] = useState('')
  const [overrideFinalTotal, setOverrideFinalTotal] = useState('')
  const [creditPayingNow, setCreditPayingNow] = useState('')
  const [creditPayingMode, setCreditPayingMode] = useState<'Cash' | 'UPI'>('Cash')
  const [ledgerPersonToOpen, setLedgerPersonToOpen] = useState<string | null>(
    null,
  )
  const [showThresholdSettings, setShowThresholdSettings] = useState(false)
  const [isFreeSampleOrWarranty, setIsFreeSampleOrWarranty] = useState(false)
  const [nonStockLineIds, setNonStockLineIds] = useState<
    Record<string, boolean>
  >({})
  const [recordExcessAsAdvance, setRecordExcessAsAdvance] = useState(false)
  const [showPartialReturnForm, setShowPartialReturnForm] = useState(false)
  const [partialReturnQtyByIdx, setPartialReturnQtyByIdx] = useState<
    Record<number, number>
  >({})
  const [partialReturnDate, setPartialReturnDate] = useState(todayDate)
  const [savingDraft, setSavingDraft] = useState(false)

  useEffect(() => {
    if (carryOverNote) {
      setConfirmedBanner(null)
      setPopupBill(null)
      setOverrideFinalTotal('')
      setCreditPayingNow('')
      setCreditPayingMode('Cash')
      setIsFreeSampleOrWarranty(false)
      setNonStockLineIds({})
      setRecordExcessAsAdvance(false)
    }
  }, [carryOverNote])

  useEffect(() => {
    if (editingDraft) {
      setConfirmedBanner(null)
      setPopupBill(null)
      setOverrideFinalTotal(editingDraft.bargainTotal || '')
      setCreditPayingNow(editingDraft.amountPaidInitial || '')
      setCreditPayingMode('Cash')
      setIsFreeSampleOrWarranty(Boolean(editingDraft.freeSampleWarranty))
      setNonStockLineIds({})
      setRecordExcessAsAdvance(false)
    }
  }, [editingDraft])

  useEffect(() => {
    setShowPartialReturnForm(false)
    setPartialReturnQtyByIdx({})
    setPartialReturnDate(todayDate)
  }, [popupBill?.id, todayDate])

  const existingCustomers = useMemo(() => {
    const map = new Map<string, { name: string; phone: string; village: string }>()
    for (const bill of savedBills) {
      const cleanName = bill.customerName.trim()
      if (!cleanName || cleanName.toLowerCase() === 'walk-in customer') continue
      const key = cleanName.toLowerCase()
      const prev = map.get(key)
      map.set(key, {
        name: cleanName,
        phone: bill.customerPhone.trim() || prev?.phone || '',
        village: bill.villageSite.trim() || prev?.village || '',
      })
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [savedBills])

  const stockValidation = useMemo(
    () => validateBillStock(lineItems, inventory),
    [lineItems, inventory],
  )

  const { totalBoxes, lineTotals } = useMemo(
    () => calculateBillTotals(lineItems),
    [lineItems],
  )

  const profitEval = useMemo(
    () =>
      evaluateBillProfit(lineItems, inventory, profitTiers, overrideFinalTotal),
    [lineItems, inventory, profitTiers, overrideFinalTotal],
  )

  const approvalEval = useMemo(
    () =>
      evaluateDraftApprovalRequirements({
        items: lineItems,
        inventory,
        paymentMode: header.paymentMode,
        finalTotal: profitEval.finalTotal.toNumber(),
        subtotal: profitEval.calculatedSubtotal.toNumber(),
        rules: approvalRules ?? DEFAULT_APPROVAL_RULES,
      }),
    [
      lineItems,
      inventory,
      header.paymentMode,
      profitEval.finalTotal,
      profitEval.calculatedSubtotal,
      approvalRules,
    ],
  )

  const attachedEstimatorData = estimatorData ?? editingDraft?.estimatorData ?? null
  const isLockedForEmployee = isEmployeeMode && approvalEval.requiresOwnerApproval

  const isCreditMode = header.paymentMode === 'Credit / Balance'
  const rawPayingNowDec = parseNonNegativeDecimal(creditPayingNow)
  const payingNowExceedsTotal =
    isCreditMode && rawPayingNowDec.gt(profitEval.finalTotal)
  const excessAdvanceDec = payingNowExceedsTotal
    ? rawPayingNowDec.minus(profitEval.finalTotal)
    : new Decimal(0)
  const creditPaidNowDec = isCreditMode
    ? payingNowExceedsTotal
      ? profitEval.finalTotal
      : rawPayingNowDec
    : profitEval.finalTotal
  const creditPendingDec = isCreditMode
    ? Decimal.max(0, profitEval.finalTotal.minus(creditPaidNowDec))
    : new Decimal(0)
  const creditRealizedProfitDec = isCreditMode
    ? profitEval.costedItemCount > 0
      ? profitEval.totalNetProfit.gte(0)
        ? Decimal.min(profitEval.totalNetProfit, creditPaidNowDec)
        : profitEval.totalNetProfit
      : new Decimal(0)
    : profitEval.totalNetProfit
  const creditLockedProfitDec = isCreditMode
    ? Decimal.max(0, profitEval.totalNetProfit.minus(creditRealizedProfitDec))
    : new Decimal(0)

  const stockIssues = useMemo(() => {
    return lineItems.filter((line) => {
      const v = stockValidation[line.id]
      return v && (v.status === 'out_of_stock' || v.status === 'insufficient')
    })
  }, [lineItems, stockValidation])

  const hasValidDate = isValidIsoDate(header.date)
  const hasUnlinkedLines = lineItems.some(
    (line) => !line.inventoryItemId && !nonStockLineIds[line.id],
  )
  const hasValidTotal =
    profitEval.finalTotal.gt(0) ||
    isFreeSampleOrWarranty
  const hasBlockedOverpayment =
    payingNowExceedsTotal && !recordExcessAsAdvance

  const hasStockError = stockIssues.length > 0
  const canConfirm =
    lineItems.length > 0 &&
    totalBoxes > 0 &&
    hasValidDate &&
    hasValidTotal &&
    !hasUnlinkedLines &&
    !hasBlockedOverpayment &&
    !hasStockError &&
    !confirmedBanner

  async function handleSaveDraftBill() {
    if (!onSaveDraftBill || savingDraft || !hasValidDate || lineItems.length === 0) return
    setSavingDraft(true)
    try {
      await onSaveDraftBill({
        items: lineItems,
        header,
        amountPaidInitial: creditPayingNow,
        bargainTotal: overrideFinalTotal,
        freeSampleWarranty: isFreeSampleOrWarranty,
        subtotal: profitEval.calculatedSubtotal.toFixed(2),
        finalTotal: profitEval.finalTotal.toFixed(2),
        totalBoxes,
        estimatorData: attachedEstimatorData,
        existingDraftId: editingDraft?.id,
      })
    } finally {
      setSavingDraft(false)
    }
  }

  function handleSelectInventoryTile(lineId: string, tile: InventoryItem) {
    onChangeLineItems(
      lineItems.map((item) =>
        item.id === lineId
          ? {
              ...item,
              inventoryItemId: tile.id,
              tileDesignQuery: tile.name,
              tileSize:
                item.isManual && !item.tileSize
                  ? tile.itemType === 'general'
                    ? 'General'
                    : tile.size
                  : item.tileSize,
              ratePerBox:
                item.ratePerBox.trim() !== ''
                  ? item.ratePerBox
                  : tile.defaultRate || '',
            }
          : item,
      ),
    )
    setNonStockLineIds((prev) => {
      if (!prev[lineId]) return prev
      const next = { ...prev }
      delete next[lineId]
      return next
    })
    setOpenDropdownRowId(null)
  }

  function handleQueryChange(lineId: string, value: string) {
    onChangeLineItems(
      lineItems.map((item) =>
        item.id === lineId
          ? {
              ...item,
              tileDesignQuery: value,
              // Keep inventoryItemId linked while tweaking text unless explicitly cleared to empty
              inventoryItemId: value.trim() === '' ? null : item.inventoryItemId,
            }
          : item,
      ),
    )
    setOpenDropdownRowId(lineId)
    setHighlightedIdx(0)
  }

  function handleAddManualItem() {
    const newLine: BillLineItem = {
      id: `bill-manual-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'Extra / Adhesive / Tile',
      tileSize: '',
      boxes: 1,
      inventoryItemId: null,
      tileDesignQuery: '',
      ratePerBox: '',
      isManual: true,
    }
    onChangeLineItems([...lineItems, newLine])
    setConfirmedBanner(null)
  }

  function handleAddGeneralItem() {
    const newLine: BillLineItem = {
      id: `bill-general-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: 'Cement / Hardware / Sanitary',
      tileSize: 'General',
      boxes: 1,
      inventoryItemId: null,
      tileDesignQuery: '',
      ratePerBox: '',
      isManual: true,
    }
    onChangeLineItems([...lineItems, newLine])
    setConfirmedBanner(null)
  }

  function handleRemoveLine(lineId: string) {
    onChangeLineItems(lineItems.filter((l) => l.id !== lineId))
  }

  function buildBillSnapshot(): SavedBill {
    const invMap = new Map(inventory.map((i) => [i.id, i]))
    return {
      id: `bill-${Date.now()}`,
      invoiceNumber: formatAutoInvoiceNumber(header.date, nextInvoiceSerial),
      date: header.date,
      customerName: header.customerName.trim() || 'Walk-in Customer',
      customerPhone: header.customerPhone.trim(),
      villageSite: header.villageSite.trim(),
      paymentMode: header.paymentMode,
      items: lineItems.map((line) => {
        const inv = line.inventoryItemId
          ? invMap.get(line.inventoryItemId)
          : null
        const designName =
          inv?.name || line.tileDesignQuery.trim() || 'Unspecified Item'
        const qty = Math.max(0, Math.floor(line.boxes) || 0)
        const rateDec = parseNonNegativeDecimal(line.ratePerBox)
        const lineTotalDec = lineTotals[line.id] ?? rateDec.times(qty)
        return {
          label: line.label.trim() || 'Item',
          tileSize: line.tileSize || inv?.size || '-',
          tileDesignName: designName,
          boxes: qty,
          ratePerBox: rateDec.toFixed(2),
          lineTotal: lineTotalDec.toFixed(2),
          inventoryItemId: line.inventoryItemId,
        }
      }),
      totalBoxes,
      subtotalBeforeDiscount: profitEval.calculatedSubtotal.toFixed(2),
      discountAmount: profitEval.bargainDiscount.toFixed(2),
      grandTotal: profitEval.finalTotal.toFixed(2),
      amountPaidInitial: isCreditMode
        ? creditPaidNowDec.toFixed(2)
        : profitEval.finalTotal.toFixed(2),
      initialPaidMode: isCreditMode ? creditPayingMode : undefined,
      creditPayments: isCreditMode ? [] : undefined,
      totalFactoryCost:
        profitEval.costedItemCount > 0
          ? profitEval.totalFactoryCost.toFixed(2)
          : undefined,
      netProfit:
        profitEval.costedItemCount > 0
          ? profitEval.totalNetProfit.toFixed(2)
          : undefined,
      netProfitPct:
        profitEval.billNetProfitPct !== null
          ? profitEval.billNetProfitPct.toFixed(2)
          : undefined,
      createdAt: new Date().toISOString(),
    }
  }

  function handleUpdateTier(
    tierId: string,
    field: 'minBillAmount' | 'minProfitPct',
    rawVal: string,
  ) {
    const clean = sanitizeDecimal(rawVal)
    if (clean === null) return
    const num = clean === '' ? 0 : Number(clean)
    onChangeProfitTiers(
      profitTiers.map((t) =>
        t.id === tierId
          ? {
              ...t,
              [field]:
                field === 'minProfitPct' ? Math.min(99, num) : Math.max(0, num),
            }
          : t,
      ),
    )
  }

  function handleAddTier() {
    const maxAmount = profitTiers.reduce(
      (m, t) => Math.max(m, t.minBillAmount),
      0,
    )
    onChangeProfitTiers([
      ...profitTiers,
      {
        id: `tier-${Date.now()}`,
        minBillAmount: maxAmount + 10000,
        minProfitPct: 10,
      },
    ])
  }

  function handleRemoveTier(tierId: string) {
    if (profitTiers.length <= 1) return
    onChangeProfitTiers(profitTiers.filter((t) => t.id !== tierId))
  }

  const tierSummaryLabel = useMemo(() => {
    const sorted = [...profitTiers].sort(
      (a, b) => a.minBillAmount - b.minBillAmount,
    )
    return sorted.map((t) => `${t.minProfitPct}%`).join(' / ')
  }, [profitTiers])

  function handleConfirmAndDeduct() {
    if (!canConfirm) return
    const bill = buildBillSnapshot()
    onConfirmBill(bill)
    if (
      payingNowExceedsTotal &&
      recordExcessAsAdvance &&
      excessAdvanceDec.gt(0)
    ) {
      const personKey = normalizeCreditPersonKey(
        bill.customerName,
        bill.customerPhone,
      )
      onRecordCustomerAdvance?.(
        personKey,
        excessAdvanceDec.toFixed(2),
        bill.date,
        creditPayingMode,
        `Advance from ${bill.invoiceNumber}`,
      )
      setActionNote(
        `Bill ${bill.invoiceNumber} confirmed & excess ${formatINRExactTwoDecimals(excessAdvanceDec)} recorded as Customer Advance.`,
      )
    }
    setConfirmedBanner(bill)
    setPopupBill(bill)
  }

  return (
    <>
      <div className="no-print">
        {carryOverNote && !confirmedBanner && (
          <div className="inv-banner ok" role="status">
            <span>{carryOverNote}</span>
          </div>
        )}

        {actionNote && (
          <div className="inv-banner ok" role="status">
            <CheckCircle2 size={16} />
            <span>{actionNote}</span>
          </div>
        )}

        {!isEmployeeMode && (
          <CreditLedgerSection
            bills={savedBills}
            referenceDate={todayDate}
            onRecordPayment={onRecordCreditPayment}
            onMarkReminded={onMarkCreditReminded}
            displayPart="reminders-only"
            onQuickOpenPerson={(pk) => setLedgerPersonToOpen(pk)}
            isEmployeeMode={isEmployeeMode}
            customerAdvances={customerAdvances}
            onRecordCustomerAdvance={onRecordCustomerAdvance}
            onEditCreditPayment={onEditCreditPayment}
            onReverseCreditPayment={onReverseCreditPayment}
            customers={customers}
            onUpdateCustomer={onUpdateCustomer}
          />
        )}

        {confirmedBanner && (
          <div className="bill-confirmed-banner" role="status">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <CheckCircle2 size={22} color="#15803d" />
              <div>
                <strong>
                  Bill Confirmed & Stock Deducted ({confirmedBanner.invoiceNumber})
                </strong>
                <div style={{ fontSize: '0.82rem', color: '#166534' }}>
                  Deducted {confirmedBanner.totalBoxes} boxes from godown
                  inventory
                  {!isEmployeeMode && (
                    <>
                      {' '}
                      · Grand Total:{' '}
                      <strong className="mono">
                        {formatINRExactTwoDecimals(
                          parseNonNegativeDecimal(confirmedBanner.grandTotal),
                        )}
                      </strong>
                    </>
                  )}
                </div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-light btn-xs"
                onClick={() => setPopupBill(confirmedBanner)}
              >
                <Eye size={14} />
                View Bill Summary
              </button>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                onClick={() => {
                  setConfirmedBanner(null)
                  setPopupBill(null)
                  setOverrideFinalTotal('')
                  setCreditPayingNow('')
                  setCreditPayingMode('Cash')
                  setIsFreeSampleOrWarranty(false)
                  setNonStockLineIds({})
                  setRecordExcessAsAdvance(false)
                  onResetBillDraft()
                }}
              >
                Start New Bill
              </button>
            </div>
          </div>
        )}

        {editingDraft && (
          <div
            className="inv-banner"
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexWrap: 'wrap',
              marginBottom: 12,
              background: '#eff6ff',
              borderColor: '#bfdbfe',
              color: '#1e40af',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
              <FileText size={16} />
              Editing Draft: {editingDraft.customerName || 'Walk-in Customer'}
            </span>
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={() => {
                setConfirmedBanner(null)
                setOverrideFinalTotal('')
                setCreditPayingNow('')
                setCreditPayingMode('Cash')
                setIsFreeSampleOrWarranty(false)
                setNonStockLineIds({})
                setRecordExcessAsAdvance(false)
                onClearEditingDraft?.()
              }}
            >
              <X size={14} />
              Clear
            </button>
          </div>
        )}

        {/* Customer & Invoice Header */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Receipt size={18} color="var(--accent)" />
                {isEmployeeMode
                  ? 'Customer & Dispatch Details'
                  : 'Customer & Payment'}
              </h2>
              {attachedEstimatorData && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    marginTop: 6,
                    padding: '3px 9px',
                    borderRadius: 999,
                    background: '#f0fdf4',
                    border: '1px solid #bbf7d0',
                    color: '#166534',
                    fontSize: '0.75rem',
                    fontWeight: 600,
                  }}
                >
                  <Ruler size={13} />
                  Estimator Measurements Attached
                </div>
              )}
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {!isEmployeeMode && (
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => setShowThresholdSettings((s) => !s)}
                >
                  <SlidersHorizontal size={15} />
                  Profit Thresholds ({tierSummaryLabel})
                </button>
              )}
              <button
                type="button"
                className="btn btn-light"
                onClick={() => {
                  setConfirmedBanner(null)
                  setOverrideFinalTotal('')
                  setCreditPayingNow('')
                  setCreditPayingMode('Cash')
                  setIsFreeSampleOrWarranty(false)
                  setNonStockLineIds({})
                  setRecordExcessAsAdvance(false)
                  onResetBillDraft()
                }}
              >
                Clear / New Bill
              </button>
            </div>
          </div>

          {!isEmployeeMode && showThresholdSettings && (
            <div className="profit-settings-drawer">
              <div className="profit-settings-head">
                <div>
                  <strong>Net Profit Threshold Rules</strong>
                  <span>
                    Warn automatically when a bill&apos;s net profit % (after
                    rate reduction or total bargain) falls below the target for
                    that bill size.
                  </span>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    onClick={() =>
                      onChangeProfitTiers(createDefaultProfitTiers())
                    }
                  >
                    Reset Defaults
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={handleAddTier}
                  >
                    <Plus size={13} />
                    Add Tier
                  </button>
                </div>
              </div>

              <div className="profit-tiers-grid">
                {[...profitTiers]
                  .sort((a, b) => a.minBillAmount - b.minBillAmount)
                  .map((tier) => (
                    <div key={tier.id} className="profit-tier-row">
                      <div>
                        <label
                          className="field-label"
                          htmlFor={`tier-amt-${tier.id}`}
                        >
                          Bill Amount ≥ (₹)
                        </label>
                        <input
                          id={`tier-amt-${tier.id}`}
                          type="text"
                          inputMode="numeric"
                          className="mono"
                          value={String(tier.minBillAmount)}
                          onChange={(e) =>
                            handleUpdateTier(
                              tier.id,
                              'minBillAmount',
                              e.target.value,
                            )
                          }
                        />
                      </div>
                      <div>
                        <label
                          className="field-label"
                          htmlFor={`tier-pct-${tier.id}`}
                        >
                          Min Net Profit (%)
                        </label>
                        <input
                          id={`tier-pct-${tier.id}`}
                          type="text"
                          inputMode="decimal"
                          className="mono"
                          value={String(tier.minProfitPct)}
                          onChange={(e) =>
                            handleUpdateTier(
                              tier.id,
                              'minProfitPct',
                              e.target.value,
                            )
                          }
                        />
                      </div>
                      <button
                        type="button"
                        className="btn-icon"
                        disabled={profitTiers.length <= 1}
                        aria-label="Remove threshold tier"
                        onClick={() => handleRemoveTier(tier.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="card-body">
            <div className="bill-header-grid">
              <div>
                <label className="field-label" htmlFor="bill-cust-name">
                  Customer Name
                </label>
                <input
                  id="bill-cust-name"
                  type="text"
                  list="billing-existing-customers"
                  placeholder="e.g. Ramesh Kumar"
                  value={header.customerName}
                  onChange={(e) => {
                    const nextName = e.target.value
                    const matched = existingCustomers.find(
                      (c) => c.name.toLowerCase() === nextName.trim().toLowerCase(),
                    )
                    onChangeHeader({
                      ...header,
                      customerName: nextName,
                      customerPhone:
                        header.customerPhone.trim() || !matched
                          ? header.customerPhone
                          : matched.phone,
                      villageSite:
                        header.villageSite.trim() || !matched
                          ? header.villageSite
                          : matched.village,
                    })
                  }}
                />
                {existingCustomers.length > 0 && (
                  <datalist id="billing-existing-customers">
                    {existingCustomers.map((c) => (
                      <option
                        key={c.name}
                        value={c.name}
                        label={[c.phone, c.village].filter(Boolean).join(' · ')}
                      />
                    ))}
                  </datalist>
                )}
              </div>
              <div>
                <label className="field-label" htmlFor="bill-cust-phone">
                  Phone Number
                </label>
                <input
                  id="bill-cust-phone"
                  type="text"
                  placeholder="e.g. 98450 XXXXX"
                  value={header.customerPhone}
                  onChange={(e) =>
                    onChangeHeader({ ...header, customerPhone: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="bill-village">
                  Village / Site
                </label>
                <input
                  id="bill-village"
                  type="text"
                  placeholder="e.g. Pavagada / YN Hosakote"
                  value={header.villageSite}
                  onChange={(e) =>
                    onChangeHeader({ ...header, villageSite: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="bill-date">
                  Invoice Date
                </label>
                <input
                  id="bill-date"
                  type="date"
                  value={header.date}
                  onChange={(e) =>
                    onChangeHeader({ ...header, date: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="bill-payment">
                  Payment Mode
                </label>
                <select
                  id="bill-payment"
                  value={header.paymentMode}
                  onChange={(e) => {
                    const nextMode = e.target.value as PaymentMode
                    if (nextMode !== 'Credit / Balance') {
                      setCreditPayingNow('')
                      setRecordExcessAsAdvance(false)
                    }
                    onChangeHeader({
                      ...header,
                      paymentMode: nextMode,
                    })
                  }}
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Credit / Balance">Credit / Balance</option>
                </select>
              </div>
            </div>

            {isCreditMode && (
              <div className="credit-split-box">
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                  <div>
                    <label
                      className="field-label"
                      htmlFor="bill-credit-paying-now"
                    >
                      Customer Paying Now (₹)
                    </label>
                    <div className="price-input-wrap" style={{ maxWidth: 210 }}>
                      <span className="price-prefix">₹</span>
                      <input
                        id="bill-credit-paying-now"
                        type="text"
                        inputMode="decimal"
                        placeholder="0 (full amount on credit)"
                        value={creditPayingNow}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) setCreditPayingNow(clean)
                        }}
                        onBlur={() =>
                          setCreditPayingNow((v) => normalizeDecimalOnBlur(v))
                        }
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      className="field-label"
                      htmlFor="bill-credit-paying-mode"
                    >
                      Received As
                    </label>
                    <select
                      id="bill-credit-paying-mode"
                      value={creditPayingMode}
                      onChange={(e) =>
                        setCreditPayingMode(e.target.value as 'Cash' | 'UPI')
                      }
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                    </select>
                  </div>
                </div>
                {payingNowExceedsTotal && (
                  <div
                    style={{
                      fontSize: '0.8rem',
                      color: recordExcessAsAdvance
                        ? 'var(--emerald)'
                        : 'var(--danger)',
                      marginTop: 6,
                      fontWeight: 600,
                    }}
                  >
                    <div>
                      Paying Now exceeds bill total (
                      {formatINRExactTwoDecimals(profitEval.finalTotal)}) by{' '}
                      <strong className="mono">
                        {formatINRExactTwoDecimals(excessAdvanceDec)}
                      </strong>
                      .
                    </div>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        marginTop: 4,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={recordExcessAsAdvance}
                        onChange={(e) =>
                          setRecordExcessAsAdvance(e.target.checked)
                        }
                      />
                      <span>
                        Record excess (
                        {formatINRExactTwoDecimals(excessAdvanceDec)}) as
                        Customer Advance
                      </span>
                    </label>
                  </div>
                )}

                <div className="credit-split-metrics">
                  <div className="credit-split-stat">
                    <span>Paying Now ({creditPayingMode})</span>
                    <strong
                      className="mono"
                      style={{ color: 'var(--emerald)' }}
                    >
                      {formatINRExactTwoDecimals(creditPaidNowDec)}
                    </strong>
                  </div>
                  <div className="credit-split-stat">
                    <span>Pending Balance (Credit)</span>
                    <strong
                      className="mono"
                      style={{
                        color: creditPendingDec.gt(0)
                          ? 'var(--danger)'
                          : 'var(--emerald)',
                      }}
                    >
                      {formatINRExactTwoDecimals(creditPendingDec)}
                    </strong>
                  </div>
                </div>

                <div className="credit-split-hint">
                  {profitEval.costedItemCount > 0 ? (
                    <>
                      Earned Profit:{' '}
                      <strong className="mono">
                        {formatINRExactTwoDecimals(profitEval.totalNetProfit)}
                      </strong>{' '}
                      · Realized now on {creditPayingMode} paid:{' '}
                      <strong className="mono" style={{ color: 'var(--emerald)' }}>
                        {formatINRExactTwoDecimals(creditRealizedProfitDec)}
                      </strong>{' '}
                      · Unlocks on credit recovery:{' '}
                      <strong className="mono" style={{ color: 'var(--accent-hover)' }}>
                        {formatINRExactTwoDecimals(creditLockedProfitDec)}
                      </strong>
                    </>
                  ) : (
                    '7-day reminder tracks pending balance automatically per customer.'
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Bill Items & Prefix Tile Design Selector */}
        <section className="card allow-overflow">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                Bill Items &amp; Stock Check
              </h2>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-light"
                onClick={handleAddGeneralItem}
              >
                <Plus size={15} />
                Add General / Hardware Item
              </button>
              <button
                type="button"
                className="btn btn-light"
                onClick={handleAddManualItem}
              >
                <Plus size={15} />
                Add Manual Tile
              </button>
            </div>
          </div>

          {lineItems.length === 0 ? (
            <div className="empty-state">
              No items on this bill yet. Click{' '}
              <strong>Proceed to Billing →</strong> from an estimate tab, or
              click <strong>+ Add Manual Item</strong> above.
            </div>
          ) : (
            <>
              <div className="bill-table-wrap">
                <table className="bill-table">
                  <thead>
                    <tr>
                      <th style={{ width: 170 }}>Room / Item</th>
                      <th style={{ width: 115 }}>Tile Size</th>
                      <th>Tile Design (Prefix Search) & Stock Status</th>
                      <th className="num" style={{ width: 95 }}>
                        Boxes
                      </th>
                      <th className="num" style={{ width: 130 }}>
                        Rate / Box (₹)
                      </th>
                      <th className="num" style={{ width: 130 }}>
                        Amount (₹)
                      </th>
                      <th style={{ width: 42 }}></th>
                    </tr>
                  </thead>
                  <tbody>
                    {lineItems.map((line) => {
                      const matches = matchTilesByPrefix(
                        inventory,
                        line.tileDesignQuery,
                        line.tileSize || undefined,
                      )
                      const validation = stockValidation[line.id]
                      const lineAmount =
                        lineTotals[line.id] ?? parseNonNegativeDecimal('0')
                      const isOpen = openDropdownRowId === line.id

                      return (
                        <tr key={line.id}>
                          <td data-label="Room / Item" className="mobile-stack-cell">
                            <input
                              type="text"
                              aria-label="Room or item label"
                              value={line.label}
                              onChange={(e) =>
                                onChangeLineItems(
                                  lineItems.map((l) =>
                                    l.id === line.id
                                      ? { ...l, label: e.target.value }
                                      : l,
                                  ),
                                )
                              }
                            />
                          </td>
                          <td data-label="Tile Size" className={line.isManual ? 'mobile-stack-cell' : undefined}>
                            {line.isManual ? (
                              <select
                                aria-label="Manual item tile size"
                                value={line.tileSize}
                                onChange={(e) =>
                                  onChangeLineItems(
                                    lineItems.map((l) =>
                                      l.id === line.id
                                        ? {
                                            ...l,
                                            tileSize: e.target.value,
                                            inventoryItemId: null,
                                          }
                                        : l,
                                    ),
                                  )
                                }
                              >
                                <option value="">Any / Non-tile</option>
                                <option value="General">General / Hardware</option>
                                {STANDARD_TILE_SIZES.map((sz) => (
                                  <option key={sz} value={sz}>
                                    {sz}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <span className="size-badge mono">
                                {line.tileSize}
                              </span>
                            )}
                          </td>
                          <td data-label="Tile Design" className="mobile-stack-cell">
                            <div className="autocomplete-wrap">
                              <input
                                type="text"
                                aria-label={`Tile design for ${line.label}`}
                                placeholder={
                                  line.tileSize
                                    ? `Type prefix for ${line.tileSize}...`
                                    : 'Type tile or item name...'
                                }
                                value={line.tileDesignQuery}
                                onFocus={() => {
                                  setOpenDropdownRowId(line.id)
                                  setHighlightedIdx(0)
                                }}
                                onBlur={() => {
                                  window.setTimeout(() => {
                                    setOpenDropdownRowId((cur) =>
                                      cur === line.id ? null : cur,
                                    )
                                  }, 160)
                                }}
                                onKeyDown={(e) => {
                                  if (!isOpen || matches.length === 0) return
                                  if (e.key === 'ArrowDown') {
                                    e.preventDefault()
                                    setHighlightedIdx((i) =>
                                      Math.min(matches.length - 1, i + 1),
                                    )
                                  } else if (e.key === 'ArrowUp') {
                                    e.preventDefault()
                                    setHighlightedIdx((i) => Math.max(0, i - 1))
                                  } else if (e.key === 'Enter') {
                                    e.preventDefault()
                                    const chosen = matches[highlightedIdx]
                                    if (chosen) {
                                      handleSelectInventoryTile(line.id, chosen)
                                    }
                                  } else if (e.key === 'Escape') {
                                    setOpenDropdownRowId(null)
                                  }
                                }}
                                onChange={(e) =>
                                  handleQueryChange(line.id, e.target.value)
                                }
                              />

                              {isOpen && matches.length > 0 && (
                                <div
                                  className="autocomplete-dropdown"
                                  role="listbox"
                                >
                                  {matches.map((tile, idx) => (
                                    <button
                                      key={tile.id}
                                      type="button"
                                      role="option"
                                      aria-selected={idx === highlightedIdx}
                                      className={`autocomplete-option ${
                                        idx === highlightedIdx ? 'active' : ''
                                      } ${tile.boxes === 0 ? 'is-out' : ''}`}
                                      onMouseDown={(e) => {
                                        e.preventDefault()
                                        handleSelectInventoryTile(line.id, tile)
                                      }}
                                    >
                                      <span>
                                        <strong>{tile.name}</strong>{' '}
                                        <span className="opt-count mono">
                                          ({tile.boxes}{' '}
                                          {tile.itemType === 'general'
                                            ? tile.unitLabel || 'units'
                                            : tile.boxes === 1
                                              ? 'box'
                                              : 'boxes'})
                                        </span>
                                      </span>
                                      <span className="opt-meta mono">
                                        {tile.size}
                                        {tile.defaultRate
                                          ? ` · ₹${tile.defaultRate}`
                                          : ''}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                              )}
                            </div>

                            {/* Live Stock Status Badge */}
                            <div className="stock-status-slot">
                              {validation?.status === 'out_of_stock' && (
                                <span className="stock-badge out">
                                  OUT OF STOCK (0 boxes available)
                                </span>
                              )}
                              {validation?.status === 'insufficient' && (
                                <span className="stock-badge warn">
                                  INSUFFICIENT STOCK: Need{' '}
                                  {validation.totalRequired} boxes, only{' '}
                                  {validation.available} in stock (Short by{' '}
                                  {validation.shortBy} boxes)
                                </span>
                              )}
                              {validation?.status === 'ok' && (
                                <span className="stock-badge ok">
                                  In Stock ({validation.available} boxes left)
                                </span>
                              )}
                              {validation?.status === 'none' && (
                                <div
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 8,
                                    flexWrap: 'wrap',
                                  }}
                                >
                                  <span className="stock-badge neutral">
                                    {nonStockLineIds[line.id]
                                      ? 'Non-Stock Item (Confirmed)'
                                      : 'Pick a tile design from godown stock'}
                                  </span>
                                  <label
                                    style={{
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                      fontSize: '0.75rem',
                                      fontWeight: 600,
                                      cursor: 'pointer',
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      checked={Boolean(nonStockLineIds[line.id])}
                                      onChange={(e) =>
                                        setNonStockLineIds((prev) => ({
                                          ...prev,
                                          [line.id]: e.target.checked,
                                        }))
                                      }
                                    />
                                    <span>Non-Stock Item</span>
                                  </label>
                                </div>
                              )}
                            </div>
                          </td>
                          <td className="num mobile-stack-cell" data-label="Boxes">
                            <input
                              type="text"
                              inputMode="numeric"
                              className="mono"
                              style={{ textAlign: 'right' }}
                              aria-label={`Boxes for ${line.label}`}
                              value={line.boxes === 0 ? '' : String(line.boxes)}
                              onChange={(e) => {
                                const clean = sanitizeWholeInt(e.target.value)
                                if (clean === null) return
                                const num = clean === '' ? 0 : Number(clean)
                                onChangeLineItems(
                                  lineItems.map((l) =>
                                    l.id === line.id ? { ...l, boxes: num } : l,
                                  ),
                                )
                              }}
                            />
                          </td>
                          <td className="num mobile-stack-cell" data-label="Rate / Box (₹)">
                            <div className="price-input-wrap">
                              <span className="price-prefix">₹</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Rate per box for ${line.label}`}
                                placeholder="0"
                                value={line.ratePerBox}
                                onChange={(e) => {
                                  const clean = sanitizeDecimal(
                                    e.target.value,
                                  )
                                  if (clean === null) return
                                  onChangeLineItems(
                                    lineItems.map((l) =>
                                      l.id === line.id
                                        ? { ...l, ratePerBox: clean }
                                        : l,
                                    ),
                                  )
                                }}
                                onBlur={() => {
                                  const normalized = normalizeDecimalOnBlur(
                                    line.ratePerBox,
                                  )
                                  if (normalized !== line.ratePerBox) {
                                    onChangeLineItems(
                                      lineItems.map((l) =>
                                        l.id === line.id
                                          ? { ...l, ratePerBox: normalized }
                                          : l,
                                      ),
                                    )
                                  }
                                }}
                              />
                            </div>
                            {!isEmployeeMode && (() => {
                              const lp = profitEval.lineEvaluations[line.id]
                              if (!lp || !lp.hasFactoryCost) return null
                              const pctStr =
                                lp.netProfitPct !== null
                                  ? `${lp.netProfitPct.toFixed(1)}%`
                                  : '—'
                              return (
                                <div className="row-margin-slot">
                                  {profitEval.hasOverride && (
                                    <div className="eff-rate-hint mono">
                                      Eff: ₹{lp.effectiveRate.toFixed(0)}/box
                                    </div>
                                  )}
                                  {lp.isLoss ? (
                                    <span className="stock-badge out">
                                      LOSS: Below factory (₹
                                      {lp.factoryRate.toFixed(0)}) · {pctStr}
                                    </span>
                                  ) : lp.isBelowThreshold ? (
                                    <span className="stock-badge warn">
                                      Low Margin: {pctStr} (&lt;{' '}
                                      {profitEval.thresholdPct}%)
                                    </span>
                                  ) : (
                                    <span className="stock-badge ok">
                                      Net: {pctStr}
                                    </span>
                                  )}
                                </div>
                              )
                            })()}
                          </td>
                          <td
                            className="num mono"
                            data-label="Amount (₹)"
                            style={{ fontWeight: 700, fontSize: '0.96rem' }}
                          >
                            {lineAmount.gt(0)
                              ? formatINRExactTwoDecimals(lineAmount)
                              : '—'}
                          </td>
                          <td data-label="Remove">
                            <button
                              type="button"
                              className="btn-icon"
                              aria-label={`Remove ${line.label}`}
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

              {hasStockError && (
                <div className="bill-stock-alert">
                  <AlertTriangle size={18} />
                  <span>
                    One or more selected tiles exceed available godown stock.
                    Adjust box quantities, pick another design, or add incoming
                    stock in the Stock Inventory tab before confirming.
                  </span>
                </div>
              )}

              {!isEmployeeMode &&
                (profitEval.isBillLoss || profitEval.isBillBelowThreshold) && (
                <div
                  className={
                    profitEval.isBillLoss
                      ? 'bill-stock-alert'
                      : 'bill-profit-warn'
                  }
                  role="alert"
                >
                  <AlertTriangle size={18} />
                  <span>
                    {profitEval.isBillLoss
                      ? `LOSS WARNING: Final total ${formatINRExactTwoDecimals(profitEval.finalTotal)} is below factory cost (${formatINRExactTwoDecimals(profitEval.totalFactoryCost)}) — net loss of ${formatINRExactTwoDecimals(profitEval.totalNetProfit.abs())}!`
                      : `PROFIT THRESHOLD WARNING: Net profit is ${profitEval.billNetProfitPct?.toFixed(1)}% (${formatINRExactTwoDecimals(profitEval.totalNetProfit)}), below your ${profitEval.thresholdPct}% target for this bill size.`}
                    {profitEval.minSafeFinalTotal && (
                      <>
                        {' '}
                        Minimum safe total for {profitEval.thresholdPct}%:{' '}
                        <strong className="mono">
                          {formatINRExactTwoDecimals(
                            profitEval.minSafeFinalTotal,
                          )}
                        </strong>
                      </>
                    )}
                  </span>
                </div>
              )}

              <div className="grand-total-bar bargain-footer">
                <div className="total-stats">
                  <div className="stat-item">
                    <span>Total Boxes</span>
                    <strong className="mono">{totalBoxes}</strong>
                  </div>
                  <div className="stat-item">
                    <span>Calculated Subtotal</span>
                    <strong className="mono">
                      {formatINRExactTwoDecimals(
                        profitEval.calculatedSubtotal,
                      )}
                    </strong>
                  </div>
                  {!isEmployeeMode && profitEval.costedItemCount > 0 && (
                    <div className="stat-item">
                      <span>
                        Net Profit (Target ≥ {profitEval.thresholdPct}%)
                      </span>
                      <strong
                        className="mono"
                        style={{
                          color: profitEval.isBillLoss
                            ? 'var(--danger)'
                            : profitEval.isBillBelowThreshold
                              ? 'var(--accent-hover)'
                              : 'var(--emerald)',
                        }}
                      >
                        {formatINRExactTwoDecimals(profitEval.totalNetProfit)} (
                        {profitEval.billNetProfitPct?.toFixed(1)}%)
                      </strong>
                    </div>
                  )}
                  {isCreditMode && (
                    <>
                      <div className="stat-item">
                        <span>Paying Now</span>
                        <strong
                          className="mono"
                          style={{ color: 'var(--emerald)' }}
                        >
                          {formatINRExactTwoDecimals(creditPaidNowDec)}
                        </strong>
                      </div>
                      <div className="stat-item">
                        <span>Pending Balance</span>
                        <strong
                          className="mono"
                          style={{ color: 'var(--danger)' }}
                        >
                          {formatINRExactTwoDecimals(creditPendingDec)}
                        </strong>
                      </div>
                    </>
                  )}
                </div>

                <div className="bargain-total-box">
                    <div>
                      <label
                        className="field-label"
                        htmlFor="bill-final-override"
                      >
                        Final Agreed Total / Bargain (₹)
                      </label>
                      <div className="price-input-wrap" style={{ maxWidth: 180 }}>
                        <span className="price-prefix">₹</span>
                        <input
                          id="bill-final-override"
                          type="text"
                          inputMode="decimal"
                          placeholder={profitEval.calculatedSubtotal.toFixed(0)}
                          value={overrideFinalTotal}
                          onChange={(e) => {
                            const clean = sanitizeDecimal(e.target.value)
                            if (clean !== null) setOverrideFinalTotal(clean)
                          }}
                          onBlur={() =>
                            setOverrideFinalTotal((v) =>
                              normalizeDecimalOnBlur(v),
                            )
                          }
                        />
                      </div>
                      {profitEval.hasOverride && (
                        <div className="bargain-diff-line">
                          <span className="mono">
                            {profitEval.bargainDiscount.gte(0)
                              ? `Bargain Discount: -${formatINRExactTwoDecimals(profitEval.bargainDiscount)}`
                              : `Extra: +${formatINRExactTwoDecimals(profitEval.bargainDiscount.abs())}`}
                          </span>
                          <button
                            type="button"
                            className="link-reset-btn"
                            onClick={() => setOverrideFinalTotal('')}
                          >
                            Reset
                          </button>
                        </div>
                      )}
                      {profitEval.finalTotal.lte(0) && (
                        <label
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: '0.78rem',
                            fontWeight: 600,
                            marginTop: 6,
                            cursor: 'pointer',
                          }}
                        >
                          <input
                            type="checkbox"
                            checked={isFreeSampleOrWarranty}
                            onChange={(e) =>
                              setIsFreeSampleOrWarranty(e.target.checked)
                            }
                          />
                          <span>Free Sample / Warranty (₹0.00 bill)</span>
                        </label>
                      )}
                    </div>

                    <div className="grand-amount">
                      <span>Bill Grand Total</span>
                      <strong className="mono">
                        {formatINRExactTwoDecimals(profitEval.finalTotal)}
                      </strong>
                    </div>
                  </div>
              </div>
            </>
          )}
        </section>

        {/* Bill Action Buttons */}
        {lineItems.length > 0 && (
          <div className="bill-action-bar" style={{ flexWrap: 'wrap', gap: 10 }}>
            {approvalEval.requiresOwnerApproval && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexWrap: 'wrap',
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  color: '#92400e',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  <ShieldAlert size={15} />
                  Requires Owner Approval
                </span>
                {approvalEval.triggerLabels.map((label) => (
                  <span
                    key={label}
                    style={{
                      padding: '2px 8px',
                      borderRadius: 999,
                      background: '#fef3c7',
                      border: '1px solid #fcd34d',
                      fontSize: '0.74rem',
                      fontWeight: 600,
                    }}
                  >
                    {label}
                  </span>
                ))}
              </div>
            )}
            {!isLockedForEmployee && !canConfirm && !confirmedBanner && (
              <div
                style={{
                  fontSize: '0.8rem',
                  color: 'var(--danger)',
                  fontWeight: 600,
                }}
              >
                {!hasValidDate
                  ? 'Set a valid Invoice Date (YYYY-MM-DD) to confirm.'
                  : hasUnlinkedLines
                    ? 'Link every item to godown stock or check "Non-Stock Item".'
                    : !hasValidTotal
                      ? 'Bill total must be > ₹0.00 (or check "Free Sample / Warranty").'
                      : hasBlockedOverpayment
                        ? 'Reduce Paying Now or check "Record excess as Customer Advance".'
                        : hasStockError
                          ? 'Resolve stock shortages before confirming.'
                          : ''}
              </div>
            )}
            {hasValidDate && onSaveDraftBill && (
              <button
                type="button"
                className="btn btn-light mobile-full-btn"
                disabled={savingDraft}
                onClick={handleSaveDraftBill}
              >
                <Save size={16} />
                {savingDraft
                  ? 'Saving Draft…'
                  : isEmployeeMode
                    ? 'Save as Draft & Notify Owner'
                    : 'Save as Draft'}
              </button>
            )}
            {isLockedForEmployee ? (
              <button
                type="button"
                className="btn btn-primary mobile-full-btn"
                disabled={!onSaveDraftBill || !hasValidDate || savingDraft}
                onClick={handleSaveDraftBill}
              >
                <Send size={16} />
                {savingDraft ? 'Sending…' : 'Send for Owner Approval'}
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-primary mobile-full-btn"
                disabled={!canConfirm}
                onClick={handleConfirmAndDeduct}
              >
                <CheckCircle2 size={16} />
                Confirm Bill & Deduct Stock
              </button>
            )}
          </div>
        )}

        {/* Recent Bills List */}
        <section className="card" style={{ marginTop: 22 }}>
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <FileText size={18} color="var(--accent)" />
                Recent Bills ({savedBills.length})
              </h2>
            </div>
          </div>

          {savedBills.length === 0 ? (
            <div className="empty-state">
              No confirmed bills yet. Click{' '}
              <strong>Confirm Bill & Deduct Stock</strong> above to save a bill.
            </div>
          ) : (
            <div className="rooms-table-wrap">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th>Date</th>
                    <th>Customer & Village</th>
                    <th>Payment</th>
                    <th className="num">Boxes</th>
                    <th className="num">Grand Total</th>
                    <th className="num">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {savedBills.map((bill) => {
                    const creditSt = getBillCreditStatus(bill)
                    const personKey = normalizeCreditPersonKey(
                      bill.customerName,
                      bill.customerPhone,
                    )
                    return (
                      <tr key={bill.id}>
                        <td className="mono" data-label="Invoice #" style={{ fontWeight: 700 }}>
                          {bill.invoiceNumber}
                        </td>
                        <td className="mono" data-label="Date">{bill.date}</td>
                        <td data-label="Customer & Village">
                          <div style={{ fontWeight: 700 }}>
                            {bill.customerName}
                          </div>
                          <div
                            style={{
                              fontSize: '0.76rem',
                              color: 'var(--ink-muted)',
                            }}
                          >
                            {[bill.customerPhone, bill.villageSite]
                              .filter(Boolean)
                              .join(' · ') || 'Counter Sale'}
                          </div>
                        </td>
                        <td data-label="Payment">
                          <span className="cat-pill">{bill.paymentMode}</span>
                          {creditSt.isCreditBill && (
                            <div
                              className="mono"
                              style={{
                                fontSize: '0.74rem',
                                marginTop: 3,
                                fontWeight: 700,
                                color: creditSt.isSettled
                                  ? 'var(--emerald)'
                                  : 'var(--danger)',
                              }}
                            >
                              {creditSt.isSettled
                                ? 'Settled ✓'
                                : `Pending: ${formatINRExactTwoDecimals(creditSt.pending)}`}
                            </div>
                          )}
                        </td>
                        <td className="num mono" data-label="Boxes" style={{ fontWeight: 700 }}>
                          {bill.totalBoxes}
                        </td>
                        <td className="num mono" data-label="Grand Total" style={{ fontWeight: 700 }}>
                          {formatINRExactTwoDecimals(
                            parseNonNegativeDecimal(bill.grandTotal),
                          )}
                        </td>
                        <td className="num" data-label="Actions">
                          <div className="inv-row-actions">
                            {!isEmployeeMode && creditSt.isCreditBill && (
                              <button
                                type="button"
                                className="btn btn-light btn-xs"
                                onClick={() => setLedgerPersonToOpen(personKey)}
                              >
                                {creditSt.isSettled ? 'Ledger' : 'Pay / Ledger'}
                              </button>
                            )}
                            <button
                              type="button"
                              className="btn btn-light btn-xs"
                              onClick={() => setPopupBill(bill)}
                            >
                              <Eye size={13} />
                              View Bill
                            </button>
                            {!isEmployeeMode && (
                              <button
                                type="button"
                                className="btn-icon"
                                aria-label={`Cancel or delete bill ${bill.invoiceNumber}`}
                                onClick={() => setCancelBill(bill)}
                              >
                                <Trash2 size={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Customer Credit Ledger */}
        {!isEmployeeMode && (
          <CreditLedgerSection
            bills={savedBills}
            referenceDate={todayDate}
            onRecordPayment={onRecordCreditPayment}
            onMarkReminded={onMarkCreditReminded}
            externalOpenPersonKey={ledgerPersonToOpen}
            onClearExternalOpen={() => setLedgerPersonToOpen(null)}
            displayPart="table-only"
            isEmployeeMode={isEmployeeMode}
            customerAdvances={customerAdvances}
            onRecordCustomerAdvance={onRecordCustomerAdvance}
            onEditCreditPayment={onEditCreditPayment}
            onReverseCreditPayment={onReverseCreditPayment}
            customers={customers}
            onUpdateCustomer={onUpdateCustomer}
          />
        )}
      </div>

      {/* Paper Bill Reference Pop-up Modal */}
      {popupBill && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="bill-popup-title"
        >
          <div className="bill-modal-box">
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">
                  {confirmedBanner?.id === popupBill.id
                    ? 'Stock Deducted · Copy to Paper Bill'
                    : 'Saved Bill Summary'}
                </div>
                <h3 id="bill-popup-title" style={{ margin: '4px 0 0' }}>
                  Sri Rangam Traders — {popupBill.invoiceNumber}
                </h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close bill popup"
                onClick={() => setPopupBill(null)}
              >
                <X size={18} />
              </button>
            </div>

            <div className="bill-modal-meta">
              <div>
                <span>Customer</span>
                <strong>{popupBill.customerName}</strong>
              </div>
              {popupBill.customerPhone && (
                <div>
                  <span>Phone</span>
                  <strong className="mono">{popupBill.customerPhone}</strong>
                </div>
              )}
              {popupBill.villageSite && (
                <div>
                  <span>Village / Site</span>
                  <strong>{popupBill.villageSite}</strong>
                </div>
              )}
              <div>
                <span>Date</span>
                <strong className="mono">{popupBill.date}</strong>
              </div>
              {!isEmployeeMode && (
                <div>
                  <span>Payment</span>
                  <strong>{popupBill.paymentMode}</strong>
                </div>
              )}
            </div>

            <div className="rooms-table-wrap" style={{ marginTop: 12 }}>
              <table className="bill-popup-table">
                <thead>
                  <tr>
                    <th style={{ width: 28 }}>#</th>
                    <th>Room / Item</th>
                    <th>Tile Design</th>
                    <th>Size</th>
                    <th className="num">Boxes</th>
                    {!isEmployeeMode && (
                      <>
                        <th className="num">Rate (₹)</th>
                        <th className="num">Amount (₹)</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {popupBill.items.map((it, idx) => (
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
                      {!isEmployeeMode && (
                        <>
                          <td className="num mono">
                            {Number(it.ratePerBox) > 0
                              ? formatINRExactTwoDecimals(
                                  parseNonNegativeDecimal(it.ratePerBox),
                                )
                              : '—'}
                          </td>
                          <td className="num mono">
                            <strong>
                              {Number(it.lineTotal) > 0
                                ? formatINRExactTwoDecimals(
                                    parseNonNegativeDecimal(it.lineTotal),
                                  )
                                : '—'}
                            </strong>
                          </td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bill-modal-totals">
              <div>
                <span>Total Boxes</span>
                <strong className="mono">{popupBill.totalBoxes} Boxes</strong>
              </div>
              {!isEmployeeMode &&
                popupBill.discountAmount &&
                Number(popupBill.discountAmount) > 0 && (
                  <div>
                    <span>Subtotal / Bargain Discount</span>
                    <strong className="mono">
                      {formatINRExactTwoDecimals(
                        parseNonNegativeDecimal(
                          popupBill.subtotalBeforeDiscount ?? popupBill.grandTotal,
                        ),
                      )}{' '}
                      (−
                      {formatINRExactTwoDecimals(
                        parseNonNegativeDecimal(popupBill.discountAmount),
                      )}
                      )
                    </strong>
                  </div>
                )}
              {!isEmployeeMode && (
                <div className="grand">
                  <span>Grand Total to Write on Paper Bill</span>
                  <strong className="mono">
                    {formatINRExactTwoDecimals(
                      parseNonNegativeDecimal(popupBill.grandTotal),
                    )}
                  </strong>
                </div>
              )}
              {!isEmployeeMode &&
                popupBill.paymentMode === 'Credit / Balance' &&
                (() => {
                const st = getBillCreditStatus(popupBill)
                return (
                  <>
                    <div>
                      <span>
                        Paid Today ({popupBill.initialPaidMode ?? 'Cash'}) / Total Paid
                      </span>
                      <strong
                        className="mono"
                        style={{ color: 'var(--emerald)' }}
                      >
                        {formatINRExactTwoDecimals(st.totalPaid)}
                      </strong>
                    </div>
                    <div>
                      <span>Pending Balance (Credit)</span>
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

            {!isEmployeeMode && (popupBill.returns?.length ?? 0) > 0 && (
              <div style={{ marginTop: 12 }}>
                <div className="sum-sub-heading">
                  Linked Partial Returns ({popupBill.returns!.length})
                </div>
                <div className="ledger-history-list">
                  {popupBill.returns!.map((ret) => (
                    <div key={ret.id} className="ledger-history-row">
                      <span className="mono">
                        <strong>{ret.date}</strong> · Returned{' '}
                        {ret.boxesReturned} boxes
                      </span>
                      <span className="mono" style={{ color: 'var(--emerald)' }}>
                        Adj:{' '}
                        {formatINRExactTwoDecimals(
                          parseNonNegativeDecimal(ret.amountAdjusted),
                        )}{' '}
                        · Refund Due:{' '}
                        {formatINRExactTwoDecimals(
                          parseNonNegativeDecimal(ret.refundDue),
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {!isEmployeeMode && showPartialReturnForm && (() => {
              const preview = computeBillReturnPreview(
                popupBill,
                partialReturnQtyByIdx,
              )
              return (
                <div
                  className="ledger-pay-box"
                  style={{ marginTop: 14, borderColor: 'var(--accent)' }}
                >
                  <div className="ledger-pay-head">
                    <strong>
                      Partial Return on {popupBill.invoiceNumber}
                    </strong>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <input
                        type="date"
                        aria-label="Partial return date"
                        value={partialReturnDate}
                        onChange={(e) => setPartialReturnDate(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn btn-light btn-xs"
                        onClick={() => setShowPartialReturnForm(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  <div className="rooms-table-wrap" style={{ marginTop: 8 }}>
                    <table className="bill-popup-table">
                      <thead>
                        <tr>
                          <th>Tile Design</th>
                          <th className="num">Billed Boxes</th>
                          <th className="num" style={{ width: 110 }}>
                            Return Boxes
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {popupBill.items.map((it, idx) => (
                          <tr key={`${it.label}-${idx}`}>
                            <td>
                              <strong>{it.tileDesignName}</strong>{' '}
                              <span className="mono" style={{ fontSize: '0.76rem' }}>
                                ({it.tileSize})
                              </span>
                            </td>
                            <td className="num mono">{it.boxes}</td>
                            <td className="num">
                              <input
                                type="text"
                                inputMode="numeric"
                                className="mono"
                                style={{ width: 76, textAlign: 'right' }}
                                aria-label={`Return boxes for ${it.tileDesignName}`}
                                value={
                                  partialReturnQtyByIdx[idx]
                                    ? String(partialReturnQtyByIdx[idx])
                                    : ''
                                }
                                placeholder="0"
                                onChange={(e) => {
                                  const clean = sanitizeWholeInt(e.target.value)
                                  if (clean === null) return
                                  const num =
                                    clean === ''
                                      ? 0
                                      : Math.min(it.boxes, Number(clean))
                                  setPartialReturnQtyByIdx((prev) => ({
                                    ...prev,
                                    [idx]: num,
                                  }))
                                }}
                              />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="ledger-pay-footer">
                    <div className="mono" style={{ fontSize: '0.82rem' }}>
                      Returning <strong>{preview.totalBoxesReturned}</strong>{' '}
                      boxes · New Bill Total:{' '}
                      <strong>
                        {formatINRExactTwoDecimals(preview.newGrandTotal)}
                      </strong>{' '}
                      · Refund Due:{' '}
                      <strong style={{ color: 'var(--emerald)' }}>
                        {formatINRExactTwoDecimals(preview.refundDueToCustomer)}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={preview.totalBoxesReturned <= 0}
                      onClick={() => {
                        const result = applyBillBoxReturn(
                          inventory,
                          popupBill,
                          partialReturnQtyByIdx,
                          partialReturnDate || todayDate,
                        )
                        onApplyBillPartialReturn?.(
                          popupBill.id,
                          result.updatedBill,
                          result.updatedInventory,
                        )
                        setPopupBill(result.updatedBill)
                        setShowPartialReturnForm(false)
                        setPartialReturnQtyByIdx({})
                        setActionNote(
                          `Recorded partial return of ${result.preview.totalBoxesReturned} boxes on ${popupBill.invoiceNumber}.`,
                        )
                      }}
                    >
                      <RotateCcw size={13} />
                      Confirm Partial Return
                    </button>
                  </div>
                </div>
              )
            })()}

            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => window.print()}
              >
                <Printer size={15} />
                Print / PDF
              </button>
              {!isEmployeeMode &&
                popupBill.totalBoxes > 0 &&
                !showPartialReturnForm && (
                  <button
                    type="button"
                    className="btn btn-light"
                    onClick={() => setShowPartialReturnForm(true)}
                  >
                    <RotateCcw size={15} />
                    Partial Return
                  </button>
                )}
              {confirmedBanner?.id === popupBill.id && (
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => {
                    setPopupBill(null)
                    setConfirmedBanner(null)
                    setOverrideFinalTotal('')
                    setCreditPayingNow('')
                    setCreditPayingMode('Cash')
                    setIsFreeSampleOrWarranty(false)
                    setNonStockLineIds({})
                    setRecordExcessAsAdvance(false)
                    onResetBillDraft()
                  }}
                >
                  Start New Bill
                </button>
              )}
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setPopupBill(null)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel / Delete Bill with Stock Restore Modal */}
      {cancelBill && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-bill-title"
        >
          <div className="bill-modal-box" style={{ maxWidth: 480 }}>
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">Cancel or Delete Bill</div>
                <h3 id="cancel-bill-title" style={{ margin: '4px 0 0' }}>
                  {cancelBill.invoiceNumber} — {cancelBill.customerName}
                </h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close cancel bill modal"
                onClick={() => setCancelBill(null)}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
              Total: <strong className="mono">{cancelBill.totalBoxes} boxes</strong>{' '}
              (
              <strong className="mono">
                {formatINRExactTwoDecimals(
                  parseNonNegativeDecimal(cancelBill.grandTotal),
                )}
              </strong>
              ). Would you like to put these boxes back into godown stock?
            </p>

            <div
              className="bill-modal-actions"
              style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}
            >
              <button
                type="button"
                className="btn btn-light btn-xs"
                onClick={() => {
                  onDeleteSavedBill(cancelBill.id, false)
                  setActionNote(
                    `Deleted record ${cancelBill.invoiceNumber} (godown stock left unchanged).`,
                  )
                  setCancelBill(null)
                }}
              >
                Delete Record Only
              </button>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => setCancelBill(null)}
                >
                  Keep Bill
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    onDeleteSavedBill(cancelBill.id, true)
                    setActionNote(
                      `Cancelled bill ${cancelBill.invoiceNumber} and restored ${cancelBill.totalBoxes} boxes back to godown stock.`,
                    )
                    setCancelBill(null)
                  }}
                >
                  <RotateCcw size={14} />
                  Cancel &amp; Restore Stock
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* Printable Invoice / PDF Export Layout */}
      {(() => {
        const printBill: SavedBill | null =
          popupBill ??
          confirmedBanner ??
          (lineItems.length > 0 ? buildBillSnapshot() : null)
        if (!printBill) return null
        const printCreditSt = getBillCreditStatus(printBill)
        return (
          <div className="print-sheet">
            <div className="print-header">
              <div>
                <h1>Sri Rangam Traders</h1>
                <p>
                  {isEmployeeMode
                    ? 'Godown Dispatch & Loading Slip'
                    : 'Tiles & Sanitaryware · Tax / Counter Invoice'}
                </p>
              </div>
              <div className="print-meta-right">
                <div>
                  <strong>Invoice #:</strong> {printBill.invoiceNumber}
                </div>
                <div>
                  <strong>Date:</strong> {printBill.date}
                </div>
                {!isEmployeeMode && (
                  <div>
                    <strong>Payment:</strong> {printBill.paymentMode}
                  </div>
                )}
              </div>
            </div>

            <div className="print-customer">
              <div>
                <strong>Customer:</strong> {printBill.customerName}
                {printBill.customerPhone ? ` · ${printBill.customerPhone}` : ''}
              </div>
              <div>
                <strong>Site / Village:</strong>{' '}
                {printBill.villageSite || 'Counter'}
              </div>
            </div>

            <div className="print-section-title">
              {isEmployeeMode ? 'Dispatch Items' : 'Invoice Items'}
            </div>
            <table className="print-table">
              <thead>
                <tr>
                  <th style={{ width: 28 }}>#</th>
                  <th>Room / Item</th>
                  <th>Tile Design</th>
                  <th>Size</th>
                  <th className="num">Boxes</th>
                  {!isEmployeeMode && (
                    <>
                      <th className="num">Rate (₹)</th>
                      <th className="num">Amount (₹)</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {printBill.items.map((it, idx) => (
                  <tr key={`print-${it.label}-${idx}`}>
                    <td>{idx + 1}</td>
                    <td>{it.label}</td>
                    <td>{it.tileDesignName}</td>
                    <td>{it.tileSize}</td>
                    <td className="num">{it.boxes}</td>
                    {!isEmployeeMode && (
                      <>
                        <td className="num">
                          {Number(it.ratePerBox) > 0
                            ? formatINRExactTwoDecimals(
                                parseNonNegativeDecimal(it.ratePerBox),
                              )
                            : '—'}
                        </td>
                        <td className="num">
                          {Number(it.lineTotal) > 0
                            ? formatINRExactTwoDecimals(
                                parseNonNegativeDecimal(it.lineTotal),
                              )
                            : '—'}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="print-total-box">
              <div className="print-total-row">
                <span>Total Boxes</span>
                <strong>{printBill.totalBoxes} Boxes</strong>
              </div>
              {!isEmployeeMode && (
                <>
                  {printBill.discountAmount &&
                    Number(printBill.discountAmount) > 0 && (
                      <>
                        <div className="print-total-row">
                          <span>Subtotal</span>
                          <span>
                            {formatINRExactTwoDecimals(
                              parseNonNegativeDecimal(
                                printBill.subtotalBeforeDiscount ??
                                  printBill.grandTotal,
                              ),
                            )}
                          </span>
                        </div>
                        <div className="print-total-row">
                          <span>Discount</span>
                          <span>
                            −
                            {formatINRExactTwoDecimals(
                              parseNonNegativeDecimal(printBill.discountAmount),
                            )}
                          </span>
                        </div>
                      </>
                    )}
                  <div className="print-total-row grand">
                    <span>Grand Total</span>
                    <span>
                      {formatINRExactTwoDecimals(
                        parseNonNegativeDecimal(printBill.grandTotal),
                      )}
                    </span>
                  </div>
                  {printCreditSt.isCreditBill && (
                    <>
                      <div className="print-total-row" style={{ marginTop: 6 }}>
                        <span>Paid</span>
                        <span>
                          {formatINRExactTwoDecimals(printCreditSt.totalPaid)}
                        </span>
                      </div>
                      <div className="print-total-row">
                        <span>Pending Credit</span>
                        <strong>
                          {formatINRExactTwoDecimals(printCreditSt.pending)}
                        </strong>
                      </div>
                    </>
                  )}
                </>
              )}
            </div>

            <div className="print-footer">
              <span>Thank you for your business — Sri Rangam Traders</span>
              <span>Authorised Signatory</span>
            </div>
          </div>
        )
      })()}
    </>
  )
}
