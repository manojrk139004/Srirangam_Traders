import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileText,
  Hash,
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
import InvoicePrintView, { PaperBillSyncBadge } from './InvoicePrintView'
import RecentBillsList from './RecentBillsList'
import {
  type ApprovalRules,
  type DraftBillRecord,
  type EstimatorSnapshotData,
} from '../lib/approvalWorkflow'
import {
  applyBillBoxReturn,
  type BillLineItem,
  computeBillReturnPreview,
  createDefaultProfitTiers,
  getBillCreditStatus,
  type InventoryItem,
  matchTilesByPrefix,
  normalizeCreditPersonKey,
  type PaymentMode,
  type ProfitThresholdTier,
  type SavedBill,
  STANDARD_TILE_SIZES,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'
import {
  type BillingHeader,
  normalizeDecimalOnBlur,
  sanitizeDecimalInput,
  sanitizeWholeIntInput,
  useBillingForm,
} from '../hooks/useBillingForm'

export type { BillingHeader }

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
  // V2 optional props (backwards-compatible)
  userRole?: 'owner' | 'employee'
  onUpdateNextInvoiceSerial?: (nextSerial: number) => Promise<void>
  hasMoreBills?: boolean
  loadingOlderBills?: boolean
  onLoadOlderBills?: () => Promise<void> | void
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
  userRole,
  onUpdateNextInvoiceSerial,
  hasMoreBills = false,
  loadingOlderBills = false,
  onLoadOlderBills,
}: BillingTabProps) {
  const [openDropdownRowId, setOpenDropdownRowId] = useState<string | null>(null)
  const [highlightedIdx, setHighlightedIdx] = useState(0)
  const [confirmedBanner, setConfirmedBanner] = useState<SavedBill | null>(null)
  const [popupBill, setPopupBill] = useState<SavedBill | null>(null)
  const [cancelBill, setCancelBill] = useState<SavedBill | null>(null)
  const [actionNote, setActionNote] = useState('')
  const [ledgerPersonToOpen, setLedgerPersonToOpen] = useState<string | null>(null)
  const [showThresholdSettings, setShowThresholdSettings] = useState(false)
  const [showPartialReturnForm, setShowPartialReturnForm] = useState(false)
  const [partialReturnQtyByIdx, setPartialReturnQtyByIdx] = useState<
    Record<number, number>
  >({})
  const [partialReturnDate, setPartialReturnDate] = useState(todayDate)
  const [savingDraft, setSavingDraft] = useState(false)

  // Owner paper bill serial control state
  const [editingSerial, setEditingSerial] = useState(false)
  const [serialInput, setSerialInput] = useState(String(nextInvoiceSerial))
  const [savingSerial, setSavingSerial] = useState(false)

  const form = useBillingForm({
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
    estimatorData,
    editingDraft,
  })

  useEffect(() => {
    setSerialInput(String(nextInvoiceSerial))
  }, [nextInvoiceSerial])

  useEffect(() => {
    if (carryOverNote || editingDraft) {
      setConfirmedBanner(null)
      setPopupBill(null)
    }
  }, [carryOverNote, editingDraft])

  useEffect(() => {
    setShowPartialReturnForm(false)
    setPartialReturnQtyByIdx({})
    setPartialReturnDate(todayDate)
  }, [popupBill?.id, todayDate])

  const isLockedForEmployee =
    isEmployeeMode && form.approvalEval.requiresOwnerApproval
  const canConfirm = form.canConfirmBase && !confirmedBanner

  async function handleSaveDraftBill() {
    if (
      !onSaveDraftBill ||
      savingDraft ||
      !form.hasValidDate ||
      lineItems.length === 0
    ) {
      return
    }
    setSavingDraft(true)
    try {
      await onSaveDraftBill({
        items: lineItems,
        header: {
          ...header,
          paymentMode: form.paymentCalc.effectivePaymentMode,
        },
        amountPaidInitial: form.paymentCalc.effectivePaidNowDec.toFixed(2),
        bargainTotal: form.overrideFinalTotal,
        freeSampleWarranty: form.isFreeSampleOrWarranty,
        subtotal: form.profitEval.calculatedSubtotal.toFixed(2),
        finalTotal: form.profitEval.finalTotal.toFixed(2),
        totalBoxes: form.totalBoxes,
        estimatorData: form.attachedEstimatorData,
        existingDraftId: editingDraft?.id,
      })
    } finally {
      setSavingDraft(false)
    }
  }

  async function handleSaveSerial() {
    if (!onUpdateNextInvoiceSerial || savingSerial) return
    const parsed = Number(serialInput)
    if (!Number.isInteger(parsed) || parsed < 1) return
    setSavingSerial(true)
    try {
      await onUpdateNextInvoiceSerial(parsed)
      setEditingSerial(false)
      setActionNote(`Paper bill serial updated to #${parsed}.`)
    } finally {
      setSavingSerial(false)
    }
  }

  function handleUpdateTier(
    tierId: string,
    field: 'minBillAmount' | 'minProfitPct',
    rawVal: string,
  ) {
    const clean = sanitizeDecimalInput(rawVal)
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
    const bill = form.buildBillSnapshot()
    onConfirmBill(bill)
    if (
      form.paymentCalc.payingNowExceedsTotal &&
      form.recordExcessAsAdvance &&
      form.paymentCalc.excessAdvanceDec.gt(0)
    ) {
      const personKey = normalizeCreditPersonKey(
        bill.customerName,
        bill.customerPhone,
      )
      onRecordCustomerAdvance?.(
        personKey,
        form.paymentCalc.excessAdvanceDec.toFixed(2),
        bill.date,
        form.paymentCalc.dominantPaidMode,
        `Advance from ${bill.invoiceNumber}`,
      )
      setActionNote(
        `Bill ${bill.invoiceNumber} confirmed & excess ${formatINRExactTwoDecimals(form.paymentCalc.excessAdvanceDec)} recorded as Customer Advance.`,
      )
    }
    setConfirmedBanner(bill)
    setPopupBill(bill)
  }

  function handleStartNewBill() {
    setConfirmedBanner(null)
    setPopupBill(null)
    form.resetFormState()
    onResetBillDraft()
  }

  const showSplitFields =
    form.isSplitCustomized ||
    header.paymentMode === 'Credit / Balance' ||
    form.paymentCalc.creditPendingDec.gt(0)

  const printBill: SavedBill | null =
    popupBill ??
    confirmedBanner ??
    (lineItems.length > 0 ? form.buildBillSnapshot() : null)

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
          <div
            className="bill-confirmed-banner"
            role="status"
            style={{ flexWrap: 'wrap', gap: 12 }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <CheckCircle2 size={22} color="#15803d" />
              <div>
                <strong>
                  Bill Confirmed &amp; Stock Deducted ({confirmedBanner.invoiceNumber})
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
                <div style={{ marginTop: 8 }}>
                  <PaperBillSyncBadge
                    invoiceNumber={confirmedBanner.invoiceNumber}
                    serialNumber={nextInvoiceSerial}
                    compact
                  />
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
                onClick={handleStartNewBill}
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
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                fontWeight: 600,
              }}
            >
              <FileText size={16} />
              Editing Draft: {editingDraft.customerName || 'Walk-in Customer'}
            </span>
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={() => {
                setConfirmedBanner(null)
                form.resetFormState()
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
              {form.attachedEstimatorData && (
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
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              {userRole === 'owner' && (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 10px',
                    borderRadius: 8,
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.8rem',
                  }}
                >
                  <Hash size={13} color="var(--accent)" />
                  <span>
                    Paper Bill Serial:{' '}
                    <strong className="mono">#{nextInvoiceSerial}</strong>
                  </span>
                  {onUpdateNextInvoiceSerial && !editingSerial && (
                    <button
                      type="button"
                      className="btn btn-light btn-xs"
                      onClick={() => {
                        setSerialInput(String(nextInvoiceSerial))
                        setEditingSerial(true)
                      }}
                    >
                      Set Serial
                    </button>
                  )}
                  {onUpdateNextInvoiceSerial && editingSerial && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <input
                        type="text"
                        inputMode="numeric"
                        aria-label="Next paper bill serial number"
                        className="mono"
                        style={{ width: 68, padding: '2px 6px' }}
                        value={serialInput}
                        onChange={(e) => {
                          const clean = sanitizeWholeIntInput(e.target.value)
                          if (clean !== null) setSerialInput(clean)
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-xs"
                        disabled={
                          savingSerial ||
                          !serialInput ||
                          Number(serialInput) < 1
                        }
                        onClick={() => void handleSaveSerial()}
                      >
                        {savingSerial ? 'Saving…' : 'Save'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-light btn-xs"
                        onClick={() => setEditingSerial(false)}
                      >
                        Cancel
                      </button>
                    </span>
                  )}
                </div>
              )}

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
                onClick={handleStartNewBill}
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
                  onChange={(e) => form.handleCustomerNameChange(e.target.value)}
                />
                {form.existingCustomers.length > 0 && (
                  <datalist id="billing-existing-customers">
                    {form.existingCustomers.map((c) => (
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
                  Phone Number (Optional)
                </label>
                <input
                  id="bill-cust-phone"
                  type="text"
                  placeholder="Optional (e.g. 98450 XXXXX)"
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
                  value={
                    form.isSplitCustomized
                      ? form.paymentCalc.effectivePaymentMode
                      : header.paymentMode
                  }
                  onChange={(e) => {
                    form.applyQuickFill(e.target.value as PaymentMode)
                  }}
                >
                  <option value="Cash">Cash</option>
                  <option value="UPI">UPI</option>
                  <option value="Credit / Balance">Credit / Balance</option>
                </select>
              </div>
            </div>

            {/* Split Payment Quick-Fill & Simultaneous Cash + UPI + Credit */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                marginTop: 12,
              }}
            >
              <span
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: 'var(--ink-muted)',
                }}
              >
                Quick Payment:
              </span>
              <button
                type="button"
                className={`btn btn-xs ${
                  !form.isSplitCustomized && header.paymentMode === 'Cash'
                    ? 'btn-primary'
                    : 'btn-light'
                }`}
                onClick={() => form.applyQuickFill('Cash')}
              >
                Full Cash
              </button>
              <button
                type="button"
                className={`btn btn-xs ${
                  !form.isSplitCustomized && header.paymentMode === 'UPI'
                    ? 'btn-primary'
                    : 'btn-light'
                }`}
                onClick={() => form.applyQuickFill('UPI')}
              >
                Full UPI
              </button>
              <button
                type="button"
                className={`btn btn-xs ${
                  !form.isSplitCustomized &&
                  header.paymentMode === 'Credit / Balance'
                    ? 'btn-primary'
                    : 'btn-light'
                }`}
                onClick={() => form.applyQuickFill('Credit / Balance')}
              >
                Full Credit
              </button>
              <button
                type="button"
                className={`btn btn-xs ${
                  form.isSplitCustomized ? 'btn-primary' : 'btn-light'
                }`}
                onClick={() => form.enableCustomSplit()}
              >
                Split (Cash + UPI + Credit)
              </button>
            </div>

            {showSplitFields && (
              <div className="credit-split-box" style={{ marginTop: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    gap: 12,
                    flexWrap: 'wrap',
                    alignItems: 'flex-end',
                  }}
                >
                  <div>
                    <label
                      className="field-label"
                      htmlFor="bill-split-cash"
                    >
                      Cash Paid Now (₹)
                    </label>
                    <div className="price-input-wrap" style={{ maxWidth: 190 }}>
                      <span className="price-prefix">₹</span>
                      <input
                        id="bill-split-cash"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={form.splitCashInput}
                        onChange={(e) => {
                          const clean = sanitizeDecimalInput(e.target.value)
                          if (clean === null) return
                          form.setIsSplitCustomized(true)
                          form.setSplitCashInput(clean)
                        }}
                        onBlur={() =>
                          form.setSplitCashInput((v) =>
                            normalizeDecimalOnBlur(v),
                          )
                        }
                      />
                    </div>
                  </div>
                  <div>
                    <label
                      className="field-label"
                      htmlFor="bill-split-upi"
                    >
                      UPI Paid Now (₹)
                    </label>
                    <div className="price-input-wrap" style={{ maxWidth: 190 }}>
                      <span className="price-prefix">₹</span>
                      <input
                        id="bill-split-upi"
                        type="text"
                        inputMode="decimal"
                        placeholder="0.00"
                        value={form.splitUpiInput}
                        onChange={(e) => {
                          const clean = sanitizeDecimalInput(e.target.value)
                          if (clean === null) return
                          form.setIsSplitCustomized(true)
                          form.setSplitUpiInput(clean)
                        }}
                        onBlur={() =>
                          form.setSplitUpiInput((v) =>
                            normalizeDecimalOnBlur(v),
                          )
                        }
                      />
                    </div>
                  </div>
                </div>

                {form.paymentCalc.payingNowExceedsTotal && (
                  <div
                    style={{
                      fontSize: '0.8rem',
                      color: form.recordExcessAsAdvance
                        ? 'var(--emerald)'
                        : 'var(--danger)',
                      marginTop: 8,
                      fontWeight: 600,
                    }}
                  >
                    <div>
                      Cash + UPI exceeds bill total (
                      {formatINRExactTwoDecimals(form.profitEval.finalTotal)}) by{' '}
                      <strong className="mono">
                        {formatINRExactTwoDecimals(
                          form.paymentCalc.excessAdvanceDec,
                        )}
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
                        checked={form.recordExcessAsAdvance}
                        onChange={(e) =>
                          form.setRecordExcessAsAdvance(e.target.checked)
                        }
                      />
                      <span>
                        Record excess (
                        {formatINRExactTwoDecimals(
                          form.paymentCalc.excessAdvanceDec,
                        )}
                        ) as Customer Advance
                      </span>
                    </label>
                  </div>
                )}

                <div className="credit-split-metrics">
                  <div className="credit-split-stat">
                    <span>Cash Paid</span>
                    <strong className="mono" style={{ color: 'var(--emerald)' }}>
                      {formatINRExactTwoDecimals(
                        form.paymentCalc.effectiveCashDec,
                      )}
                    </strong>
                  </div>
                  <div className="credit-split-stat">
                    <span>UPI Paid</span>
                    <strong className="mono" style={{ color: 'var(--emerald)' }}>
                      {formatINRExactTwoDecimals(
                        form.paymentCalc.effectiveUpiDec,
                      )}
                    </strong>
                  </div>
                  <div className="credit-split-stat">
                    <span>Pending Balance (Credit)</span>
                    <strong
                      className="mono"
                      style={{
                        color: form.paymentCalc.creditPendingDec.gt(0)
                          ? 'var(--danger)'
                          : 'var(--emerald)',
                      }}
                    >
                      {formatINRExactTwoDecimals(
                        form.paymentCalc.creditPendingDec,
                      )}
                    </strong>
                  </div>
                </div>

                <div className="credit-split-hint">
                  {form.profitEval.costedItemCount > 0 ? (
                    <>
                      Earned Profit:{' '}
                      <strong className="mono">
                        {formatINRExactTwoDecimals(
                          form.profitEval.totalNetProfit,
                        )}
                      </strong>{' '}
                      · Realized now on paid amount:{' '}
                      <strong
                        className="mono"
                        style={{ color: 'var(--emerald)' }}
                      >
                        {formatINRExactTwoDecimals(form.creditRealizedProfitDec)}
                      </strong>{' '}
                      · Unlocks on credit recovery:{' '}
                      <strong
                        className="mono"
                        style={{ color: 'var(--accent-hover)' }}
                      >
                        {formatINRExactTwoDecimals(form.creditLockedProfitDec)}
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
              <h2 className="card-title">Bill Items &amp; Stock Check</h2>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-light"
                onClick={() => {
                  form.handleAddGeneralItem()
                  setConfirmedBanner(null)
                }}
              >
                <Plus size={15} />
                Add General / Hardware Item
              </button>
              <button
                type="button"
                className="btn btn-light"
                onClick={() => {
                  form.handleAddManualItem()
                  setConfirmedBanner(null)
                }}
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
                      <th>Tile Design (Prefix Search) &amp; Stock Status</th>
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
                      const validation = form.stockValidation[line.id]
                      const lineAmount =
                        form.lineTotals[line.id] ?? parseNonNegativeDecimal('0')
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
                          <td
                            data-label="Tile Size"
                            className={
                              line.isManual ? 'mobile-stack-cell' : undefined
                            }
                          >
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
                                      form.handleSelectInventoryTile(
                                        line.id,
                                        chosen,
                                      )
                                      setOpenDropdownRowId(null)
                                    }
                                  } else if (e.key === 'Escape') {
                                    setOpenDropdownRowId(null)
                                  }
                                }}
                                onChange={(e) => {
                                  form.handleQueryChange(line.id, e.target.value)
                                  setOpenDropdownRowId(line.id)
                                  setHighlightedIdx(0)
                                }}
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
                                        form.handleSelectInventoryTile(
                                          line.id,
                                          tile,
                                        )
                                        setOpenDropdownRowId(null)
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
                                              : 'boxes'}
                                          )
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
                                    {form.nonStockLineIds[line.id]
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
                                      checked={Boolean(
                                        form.nonStockLineIds[line.id],
                                      )}
                                      onChange={(e) =>
                                        form.setNonStockLineIds((prev) => ({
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
                                const clean = sanitizeWholeIntInput(
                                  e.target.value,
                                )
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
                          <td
                            className="num mobile-stack-cell"
                            data-label="Rate / Box (₹)"
                          >
                            <div className="price-input-wrap">
                              <span className="price-prefix">₹</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Rate per box for ${line.label}`}
                                placeholder="0"
                                value={line.ratePerBox}
                                onChange={(e) => {
                                  const clean = sanitizeDecimalInput(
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
                            {!isEmployeeMode &&
                              (() => {
                                const lp =
                                  form.profitEval.lineEvaluations[line.id]
                                if (!lp || !lp.hasFactoryCost) return null
                                const pctStr =
                                  lp.netProfitPct !== null
                                    ? `${lp.netProfitPct.toFixed(1)}%`
                                    : '—'
                                return (
                                  <div className="row-margin-slot">
                                    {form.profitEval.hasOverride && (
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
                                        {form.profitEval.thresholdPct}%)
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
                              onClick={() => form.handleRemoveLine(line.id)}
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

              {form.hasStockError && (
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
                (form.profitEval.isBillLoss ||
                  form.profitEval.isBillBelowThreshold) && (
                  <div
                    className={
                      form.profitEval.isBillLoss
                        ? 'bill-stock-alert'
                        : 'bill-profit-warn'
                    }
                    role="alert"
                  >
                    <AlertTriangle size={18} />
                    <span>
                      {form.profitEval.isBillLoss
                        ? `LOSS WARNING: Final total ${formatINRExactTwoDecimals(form.profitEval.finalTotal)} is below factory cost (${formatINRExactTwoDecimals(form.profitEval.totalFactoryCost)}) — net loss of ${formatINRExactTwoDecimals(form.profitEval.totalNetProfit.abs())}!`
                        : `PROFIT THRESHOLD WARNING: Net profit is ${form.profitEval.billNetProfitPct?.toFixed(1)}% (${formatINRExactTwoDecimals(form.profitEval.totalNetProfit)}), below your ${form.profitEval.thresholdPct}% target for this bill size.`}
                      {form.profitEval.minSafeFinalTotal && (
                        <>
                          {' '}
                          Minimum safe total for {form.profitEval.thresholdPct}
                          %:{' '}
                          <strong className="mono">
                            {formatINRExactTwoDecimals(
                              form.profitEval.minSafeFinalTotal,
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
                    <strong className="mono">{form.totalBoxes}</strong>
                  </div>
                  <div className="stat-item">
                    <span>Calculated Subtotal</span>
                    <strong className="mono">
                      {formatINRExactTwoDecimals(
                        form.profitEval.calculatedSubtotal,
                      )}
                    </strong>
                  </div>
                  {!isEmployeeMode && form.profitEval.costedItemCount > 0 && (
                    <div className="stat-item">
                      <span>
                        Net Profit (Target ≥ {form.profitEval.thresholdPct}%)
                      </span>
                      <strong
                        className="mono"
                        style={{
                          color: form.profitEval.isBillLoss
                            ? 'var(--danger)'
                            : form.profitEval.isBillBelowThreshold
                              ? 'var(--accent-hover)'
                              : 'var(--emerald)',
                        }}
                      >
                        {formatINRExactTwoDecimals(
                          form.profitEval.totalNetProfit,
                        )}{' '}
                        ({form.profitEval.billNetProfitPct?.toFixed(1)}%)
                      </strong>
                    </div>
                  )}
                  {showSplitFields && (
                    <>
                      <div className="stat-item">
                        <span>Paying Now (Cash + UPI)</span>
                        <strong
                          className="mono"
                          style={{ color: 'var(--emerald)' }}
                        >
                          {formatINRExactTwoDecimals(
                            form.paymentCalc.effectivePaidNowDec,
                          )}
                        </strong>
                      </div>
                      <div className="stat-item">
                        <span>Pending Balance</span>
                        <strong className="mono" style={{ color: 'var(--danger)' }}>
                          {formatINRExactTwoDecimals(
                            form.paymentCalc.creditPendingDec,
                          )}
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
                        placeholder={form.profitEval.calculatedSubtotal.toFixed(
                          0,
                        )}
                        value={form.overrideFinalTotal}
                        onChange={(e) => {
                          const clean = sanitizeDecimalInput(e.target.value)
                          if (clean !== null) form.setOverrideFinalTotal(clean)
                        }}
                        onBlur={() =>
                          form.setOverrideFinalTotal((v) =>
                            normalizeDecimalOnBlur(v),
                          )
                        }
                      />
                    </div>
                    {form.profitEval.hasOverride && (
                      <div className="bargain-diff-line">
                        <span className="mono">
                          {form.profitEval.bargainDiscount.gte(0)
                            ? `Bargain Discount: -${formatINRExactTwoDecimals(form.profitEval.bargainDiscount)}`
                            : `Extra: +${formatINRExactTwoDecimals(form.profitEval.bargainDiscount.abs())}`}
                        </span>
                        <button
                          type="button"
                          className="link-reset-btn"
                          onClick={() => form.setOverrideFinalTotal('')}
                        >
                          Reset
                        </button>
                      </div>
                    )}
                    {form.profitEval.finalTotal.lte(0) && (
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
                          checked={form.isFreeSampleOrWarranty}
                          onChange={(e) =>
                            form.setIsFreeSampleOrWarranty(e.target.checked)
                          }
                        />
                        <span>Free Sample / Warranty (₹0.00 bill)</span>
                      </label>
                    )}
                  </div>

                  <div className="grand-amount">
                    <span>Bill Grand Total</span>
                    <strong className="mono">
                      {formatINRExactTwoDecimals(form.profitEval.finalTotal)}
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
            {form.approvalEval.requiresOwnerApproval && (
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
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <ShieldAlert size={15} />
                  Requires Owner Approval
                </span>
                {form.approvalEval.triggerLabels.map((label) => (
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
                {!form.hasValidDate
                  ? 'Set a valid Invoice Date (YYYY-MM-DD) to confirm.'
                  : form.hasUnlinkedLines
                    ? 'Link every item to godown stock or check "Non-Stock Item".'
                    : !form.hasValidTotal
                      ? 'Bill total must be > ₹0.00 (or check "Free Sample / Warranty").'
                      : form.hasBlockedOverpayment
                        ? 'Reduce Cash + UPI or check "Record excess as Customer Advance".'
                        : form.hasStockError
                          ? 'Resolve stock shortages before confirming.'
                          : ''}
              </div>
            )}
            {form.hasValidDate && onSaveDraftBill && (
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
                disabled={!onSaveDraftBill || !form.hasValidDate || savingDraft}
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
                Confirm Bill &amp; Deduct Stock
              </button>
            )}
          </div>
        )}

        {/* Recent Bills List */}
        <RecentBillsList
          savedBills={savedBills}
          isEmployeeMode={isEmployeeMode}
          onOpenLedger={(pk) => setLedgerPersonToOpen(pk)}
          onViewBill={(bill) => setPopupBill(bill)}
          onRequestCancelBill={(bill) => setCancelBill(bill)}
          hasMoreBills={hasMoreBills}
          loadingOlderBills={loadingOlderBills}
          onLoadOlderBills={onLoadOlderBills}
        />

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

            <div style={{ marginBottom: 12 }}>
              <PaperBillSyncBadge
                invoiceNumber={popupBill.invoiceNumber}
                serialNumber={nextInvoiceSerial}
              />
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
                          popupBill.subtotalBeforeDiscount ??
                            popupBill.grandTotal,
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
              {!isEmployeeMode && popupBill.paymentSplit && (
                <>
                  {parseNonNegativeDecimal(popupBill.paymentSplit.cashPaid).gt(
                    0,
                  ) && (
                    <div>
                      <span>Cash Paid</span>
                      <strong
                        className="mono"
                        style={{ color: 'var(--emerald)' }}
                      >
                        {formatINRExactTwoDecimals(
                          parseNonNegativeDecimal(
                            popupBill.paymentSplit.cashPaid,
                          ),
                        )}
                      </strong>
                    </div>
                  )}
                  {parseNonNegativeDecimal(popupBill.paymentSplit.upiPaid).gt(
                    0,
                  ) && (
                    <div>
                      <span>UPI Paid</span>
                      <strong
                        className="mono"
                        style={{ color: 'var(--emerald)' }}
                      >
                        {formatINRExactTwoDecimals(
                          parseNonNegativeDecimal(
                            popupBill.paymentSplit.upiPaid,
                          ),
                        )}
                      </strong>
                    </div>
                  )}
                </>
              )}
              {!isEmployeeMode &&
                getBillCreditStatus(popupBill).isCreditBill &&
                (() => {
                  const st = getBillCreditStatus(popupBill)
                  return (
                    <>
                      <div>
                        <span>Total Paid</span>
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

            {!isEmployeeMode &&
              showPartialReturnForm &&
              (() => {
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
                      <div
                        style={{
                          display: 'flex',
                          gap: 8,
                          alignItems: 'center',
                        }}
                      >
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
                                <span
                                  className="mono"
                                  style={{ fontSize: '0.76rem' }}
                                >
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
                                    const clean = sanitizeWholeIntInput(
                                      e.target.value,
                                    )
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
                          {formatINRExactTwoDecimals(
                            preview.refundDueToCustomer,
                          )}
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
                  onClick={handleStartNewBill}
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
              Total:{' '}
              <strong className="mono">{cancelBill.totalBoxes} boxes</strong> (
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
      <InvoicePrintView
        bill={printBill}
        isEmployeeMode={isEmployeeMode}
        serialNumber={nextInvoiceSerial}
      />
    </>
  )
}
