import { useCallback, useEffect, useMemo, useState } from 'react'
import Decimal from 'decimal.js'
import {
  type ApprovalRules,
  DEFAULT_APPROVAL_RULES,
  type DraftBillRecord,
  type EstimatorSnapshotData,
  evaluateDraftApprovalRequirements,
} from '../lib/approvalWorkflow'
import {
  type BillLineItem,
  calculateBillTotals,
  evaluateBillProfit,
  formatAutoInvoiceNumber,
  type InventoryItem,
  type PaymentMode,
  type PaymentSplit,
  type ProfitThresholdTier,
  type SavedBill,
  validateBillStock,
} from '../lib/inventoryStore'
import { parseNonNegativeDecimal } from '../lib/tileCalculator'

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP })

export interface BillingHeader {
  date: string
  customerName: string
  customerPhone: string
  villageSite: string
  paymentMode: PaymentMode
}

export function sanitizeDecimalInput(value: string): string | null {
  if (value === '') return ''
  const stripped = value.replace(/,/g, '').trim()
  if (stripped === '') return ''
  if (/^\d*\.?\d*$/.test(stripped)) return stripped
  return null
}

export function sanitizeWholeIntInput(value: string): string | null {
  if (value === '') return ''
  if (/^\d*$/.test(value)) return value
  return null
}

export function normalizeDecimalOnBlur(value: string): string {
  const trimmed = value.trim()
  if (trimmed === '') return ''
  return parseNonNegativeDecimal(trimmed).toFixed(2)
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  )
}

export interface UseBillingFormParams {
  inventory: InventoryItem[]
  lineItems: BillLineItem[]
  onChangeLineItems: (items: BillLineItem[]) => void
  header: BillingHeader
  onChangeHeader: (header: BillingHeader) => void
  nextInvoiceSerial: number
  profitTiers: ProfitThresholdTier[]
  savedBills: SavedBill[]
  carryOverNote?: string
  approvalRules?: ApprovalRules
  estimatorData?: EstimatorSnapshotData | null
  editingDraft?: DraftBillRecord | null
}

export function useBillingForm({
  inventory,
  lineItems,
  onChangeLineItems,
  header,
  onChangeHeader,
  nextInvoiceSerial,
  profitTiers,
  savedBills,
  carryOverNote,
  approvalRules,
  estimatorData = null,
  editingDraft = null,
}: UseBillingFormParams) {
  const [overrideFinalTotal, setOverrideFinalTotal] = useState('')
  const [splitCashInput, setSplitCashInput] = useState('')
  const [splitUpiInput, setSplitUpiInput] = useState('')
  const [isSplitCustomized, setIsSplitCustomized] = useState(false)
  const [isCreditToggleOn, setIsCreditToggleOn] = useState(false)
  const [isFreeSampleOrWarranty, setIsFreeSampleOrWarranty] = useState(false)
  const [nonStockLineIds, setNonStockLineIds] = useState<Record<string, boolean>>({})
  const [recordExcessAsAdvance, setRecordExcessAsAdvance] = useState(false)

  const resetFormState = useCallback(() => {
    setOverrideFinalTotal('')
    setSplitCashInput('')
    setSplitUpiInput('')
    setIsSplitCustomized(false)
    setIsCreditToggleOn(false)
    setIsFreeSampleOrWarranty(false)
    setNonStockLineIds({})
    setRecordExcessAsAdvance(false)
  }, [])

  useEffect(() => {
    if (carryOverNote) {
      resetFormState()
    }
  }, [carryOverNote, resetFormState])

  useEffect(() => {
    if (editingDraft) {
      setOverrideFinalTotal(
        editingDraft.bargainTotal
          ? (sanitizeDecimalInput(editingDraft.bargainTotal) ?? '')
          : '',
      )
      const initialPaid = editingDraft.amountPaidInitial || ''
      if (editingDraft.paymentMode === 'UPI') {
        setSplitCashInput('')
        setSplitUpiInput(initialPaid)
      } else {
        setSplitCashInput(initialPaid)
        setSplitUpiInput('')
      }
      setIsSplitCustomized(false)
      setIsCreditToggleOn(editingDraft.paymentMode === 'Credit / Balance')
      setIsFreeSampleOrWarranty(Boolean(editingDraft.freeSampleWarranty))
      setNonStockLineIds({})
      setRecordExcessAsAdvance(false)
    }
  }, [editingDraft])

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

  const cleanOverrideFinalTotal = useMemo(
    () => overrideFinalTotal.replace(/,/g, '').trim(),
    [overrideFinalTotal],
  )

  const profitEval = useMemo(
    () =>
      evaluateBillProfit(
        lineItems,
        inventory,
        profitTiers,
        cleanOverrideFinalTotal,
      ),
    [lineItems, inventory, profitTiers, cleanOverrideFinalTotal],
  )

  // Split payment calculations using Decimal (precision 30, ROUND_HALF_UP)
  const paymentCalc = useMemo(() => {
    const finalTotal = profitEval.finalTotal
    let rawCashDec: Decimal
    let rawUpiDec: Decimal

    if (!isSplitCustomized && !isCreditToggleOn && header.paymentMode === 'Cash') {
      rawCashDec = finalTotal
      rawUpiDec = new Decimal(0)
    } else if (!isSplitCustomized && !isCreditToggleOn && header.paymentMode === 'UPI') {
      rawCashDec = new Decimal(0)
      rawUpiDec = finalTotal
    } else {
      rawCashDec = parseNonNegativeDecimal(splitCashInput)
      rawUpiDec = parseNonNegativeDecimal(splitUpiInput)
    }

    const totalPaidInputDec = rawCashDec.plus(rawUpiDec)
    const payingNowExceedsTotal = totalPaidInputDec.gt(finalTotal)
    const excessAdvanceDec = payingNowExceedsTotal
      ? totalPaidInputDec.minus(finalTotal)
      : new Decimal(0)

    let effectiveCashDec = rawCashDec
    let effectiveUpiDec = rawUpiDec
    if (payingNowExceedsTotal) {
      effectiveCashDec = Decimal.min(rawCashDec, finalTotal)
      const remainingCap = Decimal.max(0, finalTotal.minus(effectiveCashDec))
      effectiveUpiDec = Decimal.min(rawUpiDec, remainingCap)
    }

    const effectivePaidNowDec = effectiveCashDec.plus(effectiveUpiDec)
    const creditPendingDec = Decimal.max(0, finalTotal.minus(effectivePaidNowDec))

    const effectivePaymentMode: PaymentMode = creditPendingDec.gt(0)
      ? 'Credit / Balance'
      : effectiveUpiDec.gt(0) && effectiveCashDec.eq(0)
        ? 'UPI'
        : isSplitCustomized && effectiveUpiDec.gt(0) && effectiveCashDec.gt(0)
          ? 'Cash'
          : header.paymentMode === 'Credit / Balance' && creditPendingDec.eq(0) && effectiveUpiDec.gt(0) && effectiveCashDec.eq(0)
            ? 'UPI'
            : header.paymentMode === 'Credit / Balance' && creditPendingDec.eq(0) && effectiveCashDec.gt(0)
              ? 'Cash'
              : header.paymentMode

    const paymentSplit: PaymentSplit = {
      cashPaid: effectiveCashDec.toFixed(2),
      upiPaid: effectiveUpiDec.toFixed(2),
      creditBalance: creditPendingDec.toFixed(2),
    }

    const dominantPaidMode: 'Cash' | 'UPI' =
      effectiveUpiDec.gt(effectiveCashDec) || (rawUpiDec.gt(rawCashDec) && effectiveCashDec.eq(0))
        ? 'UPI'
        : 'Cash'

    return {
      rawCashDec,
      rawUpiDec,
      totalPaidInputDec,
      payingNowExceedsTotal,
      excessAdvanceDec,
      effectiveCashDec,
      effectiveUpiDec,
      effectivePaidNowDec,
      creditPendingDec,
      effectivePaymentMode,
      paymentSplit,
      dominantPaidMode,
    }
  }, [
    profitEval.finalTotal,
    isSplitCustomized,
    isCreditToggleOn,
    header.paymentMode,
    splitCashInput,
    splitUpiInput,
  ])

  const approvalEval = useMemo(
    () =>
      evaluateDraftApprovalRequirements({
        items: lineItems,
        inventory,
        paymentMode: paymentCalc.effectivePaymentMode,
        finalTotal: profitEval.finalTotal.toNumber(),
        subtotal: profitEval.calculatedSubtotal.toNumber(),
        rules: approvalRules ?? DEFAULT_APPROVAL_RULES,
      }),
    [
      lineItems,
      inventory,
      paymentCalc.effectivePaymentMode,
      profitEval.finalTotal,
      profitEval.calculatedSubtotal,
      approvalRules,
    ],
  )

  const attachedEstimatorData = estimatorData ?? editingDraft?.estimatorData ?? null

  const isCreditBill =
    paymentCalc.effectivePaymentMode === 'Credit / Balance' ||
    paymentCalc.creditPendingDec.gt(0)

  const creditRealizedProfitDec = isCreditBill
    ? profitEval.costedItemCount > 0
      ? profitEval.totalNetProfit.gte(0)
        ? Decimal.min(profitEval.totalNetProfit, paymentCalc.effectivePaidNowDec)
        : profitEval.totalNetProfit
      : new Decimal(0)
    : profitEval.totalNetProfit

  const creditLockedProfitDec = isCreditBill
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
  const hasValidTotal = profitEval.finalTotal.gt(0) || isFreeSampleOrWarranty
  const hasBlockedOverpayment =
    paymentCalc.payingNowExceedsTotal && !recordExcessAsAdvance
  const hasUpwardOverrideError =
    profitEval.hasOverride &&
    profitEval.finalTotal.gt(profitEval.calculatedSubtotal)
  const hasShortfallError =
    !isCreditToggleOn &&
    !isFreeSampleOrWarranty &&
    profitEval.finalTotal.gt(0) &&
    paymentCalc.effectivePaidNowDec.plus('0.01').lt(profitEval.finalTotal)
  const hasStockError = stockIssues.length > 0

  const canConfirmBase =
    lineItems.length > 0 &&
    totalBoxes > 0 &&
    hasValidDate &&
    hasValidTotal &&
    !hasUnlinkedLines &&
    !hasBlockedOverpayment &&
    !hasShortfallError &&
    !hasStockError &&
    !hasUpwardOverrideError

  function toggleCreditMode() {
    const next = !isCreditToggleOn
    setIsCreditToggleOn(next)
    setRecordExcessAsAdvance(false)
    if (next) {
      setIsSplitCustomized(true)
      onChangeHeader({ ...header, paymentMode: 'Credit / Balance' })
    } else {
      if (!splitCashInput.trim() && !splitUpiInput.trim()) {
        setIsSplitCustomized(false)
      }
      onChangeHeader({ ...header, paymentMode: 'Cash' })
    }
  }

  function applyQuickFill(mode: PaymentMode) {
    setIsSplitCustomized(false)
    setRecordExcessAsAdvance(false)
    if (mode === 'Cash') {
      setSplitCashInput(profitEval.finalTotal.toFixed(2))
      setSplitUpiInput('')
    } else if (mode === 'UPI') {
      setSplitCashInput('')
      setSplitUpiInput(profitEval.finalTotal.toFixed(2))
    } else {
      setSplitCashInput('')
      setSplitUpiInput('')
    }
    onChangeHeader({
      ...header,
      paymentMode: mode,
    })
  }

  function enableCustomSplit() {
    if (!isSplitCustomized) {
      if (header.paymentMode === 'Cash') {
        setSplitCashInput(
          profitEval.finalTotal.gt(0) ? profitEval.finalTotal.toFixed(2) : '',
        )
        setSplitUpiInput('')
      } else if (header.paymentMode === 'UPI') {
        setSplitCashInput('')
        setSplitUpiInput(
          profitEval.finalTotal.gt(0) ? profitEval.finalTotal.toFixed(2) : '',
        )
      }
      setIsSplitCustomized(true)
    }
  }

  function handleCustomerNameChange(nextName: string) {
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
  }

  function handleQueryChange(lineId: string, value: string) {
    onChangeLineItems(
      lineItems.map((item) =>
        item.id === lineId
          ? {
              ...item,
              tileDesignQuery: value,
              inventoryItemId: value.trim() === '' ? null : item.inventoryItemId,
            }
          : item,
      ),
    )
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
  }

  function handleRemoveLine(lineId: string) {
    onChangeLineItems(lineItems.filter((l) => l.id !== lineId))
  }

  function buildBillSnapshot(): SavedBill {
    const invMap = new Map(inventory.map((i) => [i.id, i]))
    const excessAdvanceAmount =
      recordExcessAsAdvance &&
      paymentCalc.payingNowExceedsTotal &&
      paymentCalc.excessAdvanceDec.gt(0)
        ? paymentCalc.excessAdvanceDec.toFixed(2)
        : undefined
    return {
      id: `bill-${Date.now()}`,
      invoiceNumber: formatAutoInvoiceNumber(header.date, nextInvoiceSerial),
      date: header.date,
      customerName: header.customerName.trim() || 'Walk-in Customer',
      customerPhone: header.customerPhone.trim(),
      villageSite: header.villageSite.trim(),
      paymentMode: paymentCalc.effectivePaymentMode,
      paymentSplit: paymentCalc.paymentSplit,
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
      amountPaidInitial: paymentCalc.effectivePaidNowDec.toFixed(2),
      initialPaidMode: isCreditBill ? paymentCalc.dominantPaidMode : undefined,
      creditPayments: isCreditBill ? [] : undefined,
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
      ...(excessAdvanceAmount !== undefined ? { excessAdvanceAmount } : {}),
      createdAt: new Date().toISOString(),
    }
  }

  return {
    overrideFinalTotal,
    setOverrideFinalTotal,
    splitCashInput,
    setSplitCashInput,
    splitUpiInput,
    setSplitUpiInput,
    isSplitCustomized,
    setIsSplitCustomized,
    isCreditToggleOn,
    toggleCreditMode,
    hasShortfallError,
    isFreeSampleOrWarranty,
    setIsFreeSampleOrWarranty,
    nonStockLineIds,
    setNonStockLineIds,
    recordExcessAsAdvance,
    setRecordExcessAsAdvance,
    existingCustomers,
    stockValidation,
    totalBoxes,
    lineTotals,
    profitEval,
    paymentCalc,
    approvalEval,
    attachedEstimatorData,
    isCreditBill,
    creditRealizedProfitDec,
    creditLockedProfitDec,
    stockIssues,
    hasValidDate,
    hasUnlinkedLines,
    hasValidTotal,
    hasBlockedOverpayment,
    hasUpwardOverrideError,
    hasStockError,
    canConfirmBase,
    applyQuickFill,
    enableCustomSplit,
    handleCustomerNameChange,
    handleSelectInventoryTile,
    handleQueryChange,
    handleAddManualItem,
    handleAddGeneralItem,
    handleRemoveLine,
    buildBillSnapshot,
    resetFormState,
  }
}
