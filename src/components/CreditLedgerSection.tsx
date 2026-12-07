import { useEffect, useMemo, useState } from 'react'
import Decimal from 'decimal.js'
import {
  BellRing,
  BookOpen,
  CheckCircle2,
  Clock,
  IndianRupee,
  Pencil,
  Phone,
  RotateCcw,
  X,
} from 'lucide-react'
import { computeCreditLedger } from '../lib/billAnalytics'
import {
  getBillCreditStatus,
  normalizeCreditPersonKey,
  type SavedBill,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

export interface CustomerMasterRecord {
  id: string
  name: string
  phone: string
  villageSite?: string
}

interface CreditLedgerSectionProps {
  bills: SavedBill[]
  referenceDate: string
  onRecordPayment: (
    personKey: string,
    amount: string,
    date: string,
    mode: 'Cash' | 'UPI',
    note?: string,
  ) => void
  onMarkReminded: (personKey: string, reminderDate: string) => void
  externalOpenPersonKey?: string | null
  onClearExternalOpen?: () => void
  title?: string
  displayPart?: 'both' | 'reminders-only' | 'table-only'
  onQuickOpenPerson?: (personKey: string) => void
  isEmployeeMode?: boolean
  customerAdvances?: Record<string, string>
  onRecordCustomerAdvance?: (
    personKey: string,
    amount: string,
    date: string,
    mode: 'Cash' | 'UPI',
    note?: string,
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
}

interface InstallmentAuditEntry {
  id: string
  timestamp: string
  personKey: string
  action: 'Edited' | 'Reversed'
  invoiceNumber: string
  detail: string
  reason: string
}

function sanitizeDecimal(raw: string): string | null {
  if (raw === '') return ''
  if (/^\d*\.?\d{0,2}$/.test(raw)) return raw
  return null
}

function normalizeDecimalOnBlur(raw: string): string {
  const trimmed = raw.trim()
  if (trimmed === '') return ''
  return parseNonNegativeDecimal(trimmed).toFixed(2)
}

export default function CreditLedgerSection({
  bills,
  referenceDate,
  onRecordPayment,
  onMarkReminded,
  externalOpenPersonKey,
  onClearExternalOpen,
  title = 'Customer Credit Ledger & 7-Day Reminders',
  displayPart = 'both',
  onQuickOpenPerson,
  isEmployeeMode = false,
  customerAdvances,
  onRecordCustomerAdvance,
  onEditCreditPayment,
  onReverseCreditPayment,
  customers = [],
  onUpdateCustomer,
}: CreditLedgerSectionProps) {
  const [filterMode, setFilterMode] = useState<'pending' | 'due' | 'all'>('pending')
  const [activePersonKey, setActivePersonKey] = useState<string | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState(referenceDate)
  const [payMode, setPayMode] = useState<'Cash' | 'UPI'>('Cash')
  const [payNote, setPayNote] = useState('')
  const [justPaidNote, setJustPaidNote] = useState('')
  const [localAdvances, setLocalAdvances] = useState<Record<string, Decimal>>({})
  const [auditLog, setAuditLog] = useState<InstallmentAuditEntry[]>([])
  const [editingInstallment, setEditingInstallment] = useState<{
    billId: string
    invoiceNumber: string
    paymentId: string
    amount: string
    date: string
    mode: 'Cash' | 'UPI'
    note: string
    auditReason: string
  } | null>(null)
  const [reversingInstallment, setReversingInstallment] = useState<{
    billId: string
    invoiceNumber: string
    paymentId: string
    amount: string
    date: string
    auditReason: string
  } | null>(null)
  const [editingCustomer, setEditingCustomer] = useState<{
    customerId: string
    name: string
    phone: string
    villageSite: string
  } | null>(null)

  const creditData = useMemo(
    () => computeCreditLedger(bills, referenceDate),
    [bills, referenceDate],
  )

  useEffect(() => {
    if (externalOpenPersonKey) {
      setActivePersonKey(externalOpenPersonKey)
      setPayAmount('')
      setPayDate(referenceDate)
      setPayNote('')
      setJustPaidNote('')
      onClearExternalOpen?.()
    }
  }, [externalOpenPersonKey, onClearExternalOpen, referenceDate])

  const activePerson = useMemo(
    () =>
      creditData.creditLedger.find((p) => p.personKey === activePersonKey) ??
      null,
    [creditData.creditLedger, activePersonKey],
  )

  const activeCustomerMaster = useMemo(() => {
    if (!activePerson || customers.length === 0) return null
    const billWithCustomerId = activePerson.bills.find(
      (b) => (b as SavedBill & { customerId?: string }).customerId,
    ) as (SavedBill & { customerId?: string }) | undefined
    if (billWithCustomerId?.customerId) {
      const byId = customers.find((c) => c.id === billWithCustomerId.customerId)
      if (byId) return byId
    }
    return (
      customers.find(
        (c) =>
          normalizeCreditPersonKey(c.name, c.phone) === activePerson.personKey ||
          c.name.trim().toLowerCase() ===
            activePerson.customerName.trim().toLowerCase(),
      ) ?? null
    )
  }, [activePerson, customers])

  function getAdvanceBalance(personKey: string): Decimal {
    const ext = customerAdvances?.[personKey]
    const extDec = ext ? parseNonNegativeDecimal(ext) : new Decimal(0)
    const locDec = localAdvances[personKey] ?? new Decimal(0)
    return extDec.gt(0) ? extDec : locDec
  }

  const filteredPeople = useMemo(() => {
    return creditData.creditLedger.filter((p) => {
      if (filterMode === 'pending') return p.totalPending.gt(0)
      if (filterMode === 'due') return p.isReminderDue
      return true
    })
  }, [creditData.creditLedger, filterMode])

  function openPersonModal(personKey: string) {
    setActivePersonKey(personKey)
    setPayAmount('')
    setPayDate(referenceDate)
    setPayMode('Cash')
    setPayNote('')
    setJustPaidNote('')
    setEditingInstallment(null)
    setReversingInstallment(null)
    setEditingCustomer(null)
  }

  function handleSavePayment() {
    if (!activePerson) return
    const payDec = parseNonNegativeDecimal(payAmount)
    if (payDec.lte(0)) return

    const appliedDec = Decimal.min(payDec, activePerson.totalPending)
    const excessAdvanceDec = Decimal.max(
      0,
      payDec.minus(activePerson.totalPending),
    )
    const remainingAfter = Decimal.max(
      0,
      activePerson.totalPending.minus(appliedDec),
    )

    if (appliedDec.gt(0)) {
      onRecordPayment(
        activePerson.personKey,
        appliedDec.toFixed(2),
        payDate || referenceDate,
        payMode,
        payNote,
      )
    }

    if (excessAdvanceDec.gt(0)) {
      if (onRecordCustomerAdvance) {
        onRecordCustomerAdvance(
          activePerson.personKey,
          excessAdvanceDec.toFixed(2),
          payDate || referenceDate,
          payMode,
          payNote || 'Excess credit payment recorded as Customer Advance',
        )
      } else {
        setLocalAdvances((prev) => ({
          ...prev,
          [activePerson.personKey]: (
            prev[activePerson.personKey] ?? new Decimal(0)
          ).plus(excessAdvanceDec),
        }))
      }
    }

    setPayAmount('')
    setPayNote('')
    if (excessAdvanceDec.gt(0)) {
      setJustPaidNote(
        `Applied ${formatINRExactTwoDecimals(appliedDec)} (${payMode}) to settle bills · Leftover ${formatINRExactTwoDecimals(excessAdvanceDec)} recorded as Customer Advance!`,
      )
    } else {
      setJustPaidNote(
        remainingAfter.lte(0)
          ? `Recorded ${formatINRExactTwoDecimals(appliedDec)} (${payMode}) — Account Fully Settled!`
          : `Recorded ${formatINRExactTwoDecimals(appliedDec)} (${payMode}) · Still Pending: ${formatINRExactTwoDecimals(remainingAfter)}`,
      )
    }
  }

  function handleConfirmEditInstallment() {
    if (!activePerson || !editingInstallment || isEmployeeMode) return
    const newAmt = parseNonNegativeDecimal(editingInstallment.amount)
    if (newAmt.lte(0) || !editingInstallment.auditReason.trim()) return

    onEditCreditPayment?.(
      editingInstallment.billId,
      editingInstallment.paymentId,
      {
        amount: newAmt.toFixed(2),
        date: editingInstallment.date || referenceDate,
        mode: editingInstallment.mode,
        note: editingInstallment.note.trim() || undefined,
      },
      editingInstallment.auditReason.trim(),
    )

    setAuditLog((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        personKey: activePerson.personKey,
        action: 'Edited',
        invoiceNumber: editingInstallment.invoiceNumber,
        detail: `Updated to ${formatINRExactTwoDecimals(newAmt)} (${editingInstallment.mode}, ${editingInstallment.date})`,
        reason: editingInstallment.auditReason.trim(),
      },
      ...prev,
    ])
    setJustPaidNote(
      `Edited installment on ${editingInstallment.invoiceNumber} (Audit logged).`,
    )
    setEditingInstallment(null)
  }

  function handleConfirmReverseInstallment() {
    if (!activePerson || !reversingInstallment || isEmployeeMode) return
    if (!reversingInstallment.auditReason.trim()) return

    onReverseCreditPayment?.(
      reversingInstallment.billId,
      reversingInstallment.paymentId,
      reversingInstallment.auditReason.trim(),
    )

    setAuditLog((prev) => [
      {
        id: `aud-${Date.now()}`,
        timestamp: new Date().toISOString().slice(0, 16).replace('T', ' '),
        personKey: activePerson.personKey,
        action: 'Reversed',
        invoiceNumber: reversingInstallment.invoiceNumber,
        detail: `Reversed ${formatINRExactTwoDecimals(parseNonNegativeDecimal(reversingInstallment.amount))} (${reversingInstallment.date})`,
        reason: reversingInstallment.auditReason.trim(),
      },
      ...prev,
    ])
    setJustPaidNote(
      `Reversed installment on ${reversingInstallment.invoiceNumber} (Audit logged).`,
    )
    setReversingInstallment(null)
  }

  if (creditData.creditLedger.length === 0) {
    return null
  }

  const typedPayDec = parseNonNegativeDecimal(payAmount)
  const excessAdvancePreview = activePerson
    ? Decimal.max(0, typedPayDec.minus(activePerson.totalPending))
    : new Decimal(0)
  const previewPendingAfter = activePerson
    ? Decimal.max(0, activePerson.totalPending.minus(typedPayDec))
    : null
  const activeAdvanceBalance = activePerson
    ? getAdvanceBalance(activePerson.personKey)
    : new Decimal(0)
  const activePersonAuditLog = activePerson
    ? auditLog.filter((a) => a.personKey === activePerson.personKey)
    : []

  const showReminders = displayPart === 'both' || displayPart === 'reminders-only'
  const showTable = displayPart === 'both' || displayPart === 'table-only'

  return (
    <>
      {/* 7-Day Credit Reminder Banner */}
      {showReminders && creditData.creditRemindersDue.length > 0 && (
        <div className="credit-reminder-banner" role="alert">
          <div className="credit-reminder-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BellRing size={20} color="#b91c1c" />
              <div>
                <strong>
                  7-Day Credit Collection Reminder (
                  {creditData.creditRemindersDue.length}{' '}
                  {creditData.creditRemindersDue.length === 1
                    ? 'customer'
                    : 'customers'}{' '}
                  due)
                </strong>
                <div style={{ fontSize: '0.8rem', color: '#7f1d1d' }}>
                  Reminder triggers every 7 days for pending customer balances.
                </div>
              </div>
            </div>
          </div>

          <div className="credit-reminder-list">
            {creditData.creditRemindersDue.map((p) => (
              <div key={p.personKey} className="credit-reminder-row">
                <div>
                  <strong>{p.customerName}</strong>
                  {(p.customerPhone || p.villageSite) && (
                    <span className="mono credit-person-meta">
                      {' '}
                      ·{' '}
                      {[p.customerPhone, p.villageSite]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                  <div className="credit-reminder-sub mono">
                    Pending:{' '}
                    <strong style={{ color: 'var(--danger)' }}>
                      {formatINRExactTwoDecimals(p.totalPending)}
                    </strong>{' '}
                    · {p.daysSincePendingAnchor}d since last bill/contact (Week{' '}
                    {p.reminderCycle} reminder)
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    onClick={() => onMarkReminded(p.personKey, referenceDate)}
                  >
                    <Clock size={13} />
                    Mark Reminded (Next 7d)
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    onClick={() =>
                      onQuickOpenPerson
                        ? onQuickOpenPerson(p.personKey)
                        : openPersonModal(p.personKey)
                    }
                  >
                    <IndianRupee size={13} />
                    Update Ledger
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Customer Credit Ledger Card */}
      {showTable && (
        <section className="card" style={{ marginTop: 22 }}>
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <BookOpen size={18} color="var(--accent)" />
              {title}
            </h2>
            <p className="card-subtitle">
              Credits Given:{' '}
              <strong className="mono">
                {formatINRExactTwoDecimals(creditData.totalCreditsGiven)}
              </strong>{' '}
              · Collected Later:{' '}
              <strong className="mono" style={{ color: 'var(--emerald)' }}>
                {formatINRExactTwoDecimals(creditData.totalCreditRecovered)}
              </strong>{' '}
              · Still Pending:{' '}
              <strong
                className="mono"
                style={{
                  color: creditData.totalCreditPending.gt(0)
                    ? 'var(--danger)'
                    : 'var(--emerald)',
                }}
              >
                {formatINRExactTwoDecimals(creditData.totalCreditPending)}
              </strong>
            </p>
          </div>

          <div
            className="stock-pills-row"
            style={{ marginBottom: 0 }}
            role="group"
            aria-label="Filter credit ledger"
          >
            <button
              type="button"
              className={`stock-pill low ${filterMode === 'pending' ? 'active' : ''}`}
              onClick={() => setFilterMode('pending')}
            >
              Pending Only (
              {
                creditData.creditLedger.filter((p) => p.totalPending.gt(0))
                  .length
              }
              )
            </button>
            <button
              type="button"
              className={`stock-pill out ${filterMode === 'due' ? 'active' : ''}`}
              onClick={() => setFilterMode('due')}
            >
              7-Day Due ({creditData.creditRemindersDue.length})
            </button>
            <button
              type="button"
              className={`stock-pill all ${filterMode === 'all' ? 'active' : ''}`}
              onClick={() => setFilterMode('all')}
            >
              All ({creditData.creditLedger.length})
            </button>
          </div>
        </div>

        {filteredPeople.length === 0 ? (
          <div className="empty-state">
            <div>
              {filterMode === 'due'
                ? 'No 7-day credit reminders are overdue right now.'
                : 'All customer credits are settled!'}
            </div>
            {filterMode !== 'all' && creditData.creditLedger.length > 0 && (
              <button
                type="button"
                className="btn btn-light btn-xs"
                style={{ marginTop: 10 }}
                onClick={() => setFilterMode('all')}
              >
                View Settled History ({creditData.creditLedger.length})
              </button>
            )}
          </div>
        ) : (
          <div className="rooms-table-wrap">
            <table className="inv-table">
              <thead>
                <tr>
                  <th>Customer</th>
                  <th className="num">Credits Given</th>
                  <th className="num">Paid (Init + Ledger)</th>
                  <th className="num">Still Pending</th>
                  <th>7-Day Reminder</th>
                  <th className="num">Ledger Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredPeople.map((p) => {
                  const totalPaidAll = p.totalInitialPaid.plus(p.totalLaterPaid)
                  const isSettled = p.totalPending.lte(0)
                  return (
                    <tr key={p.personKey}>
                      <td data-label="Customer">
                        <div style={{ fontWeight: 700 }}>{p.customerName}</div>
                        <div
                          className="mono"
                          style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}
                        >
                          {p.customerPhone && (
                            <>
                              <Phone
                                size={11}
                                style={{ verticalAlign: 'middle', marginRight: 3 }}
                              />
                              {p.customerPhone} ·{' '}
                            </>
                          )}
                          {p.villageSite ? `${p.villageSite} · ` : ''}
                          {p.totalCreditBills}{' '}
                          {p.totalCreditBills === 1 ? 'bill' : 'bills'}
                          {p.lastPaymentDate &&
                            ` · Last paid ${p.lastPaymentDate}`}
                          {getAdvanceBalance(p.personKey).gt(0) && (
                            <span
                              style={{
                                marginLeft: 6,
                                color: 'var(--emerald)',
                                fontWeight: 700,
                              }}
                            >
                              · Advance:{' '}
                              {formatINRExactTwoDecimals(
                                getAdvanceBalance(p.personKey),
                              )}
                            </span>
                          )}
                        </div>
                      </td>
                      <td data-label="Credits Given" className="num mono">
                        {formatINRExactTwoDecimals(p.totalCreditsGiven)}
                      </td>
                      <td data-label="Paid (Init + Ledger)" className="num mono" style={{ color: 'var(--emerald)' }}>
                        {formatINRExactTwoDecimals(totalPaidAll)}
                      </td>
                      <td
                        data-label="Still Pending"
                        className="num mono"
                        style={{
                          fontWeight: 700,
                          color: isSettled ? 'var(--emerald)' : 'var(--danger)',
                        }}
                      >
                        {formatINRExactTwoDecimals(p.totalPending)}
                      </td>
                      <td data-label="7-Day Reminder">
                        {isSettled ? (
                          <span className="stock-badge ok">Settled ✓</span>
                        ) : p.isReminderDue ? (
                          <span className="stock-badge out">
                            Due ({p.daysSincePendingAnchor}d · Wk{' '}
                            {p.reminderCycle})
                          </span>
                        ) : (
                          <span className="stock-badge warn">
                            Next in {p.nextReminderInDays}d
                          </span>
                        )}
                      </td>
                      <td data-label="Ledger Action" className="num">
                        <div className="inv-row-actions">
                          {p.isReminderDue && (
                            <button
                              type="button"
                              className="btn btn-light btn-xs"
                              onClick={() =>
                                onMarkReminded(p.personKey, referenceDate)
                              }
                            >
                              Reminded
                            </button>
                          )}
                          <button
                            type="button"
                            className={`btn btn-xs ${
                              isSettled ? 'btn-light' : 'btn-primary'
                            }`}
                            onClick={() => openPersonModal(p.personKey)}
                          >
                            {isSettled ? 'View Ledger' : 'Pay / Ledger'}
                          </button>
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
      )}

      {/* Customer Credit Ledger & Record Payment Modal */}
      {showTable && activePerson && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ledger-modal-title"
        >
          <div className="bill-modal-box ledger-modal-wide">
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">
                  Customer Credit Khata / Ledger
                  {activeCustomerMaster ? ` · ID: ${activeCustomerMaster.id}` : ''}
                </div>
                <h3 id="ledger-modal-title" style={{ margin: '4px 0 0' }}>
                  {activeCustomerMaster?.name || activePerson.customerName}
                </h3>
                <div
                  className="mono"
                  style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}
                >
                  {[
                    activeCustomerMaster?.phone ?? activePerson.customerPhone,
                    activeCustomerMaster?.villageSite ?? activePerson.villageSite,
                  ]
                    .filter(Boolean)
                    .join(' · ') || 'Counter Credit Account'}
                  {!isEmployeeMode &&
                    activeCustomerMaster &&
                    onUpdateCustomer && (
                      <button
                        type="button"
                        className="link-reset-btn"
                        style={{ marginLeft: 10 }}
                        onClick={() =>
                          setEditingCustomer({
                            customerId: activeCustomerMaster.id,
                            name: activeCustomerMaster.name,
                            phone: activeCustomerMaster.phone,
                            villageSite: activeCustomerMaster.villageSite ?? '',
                          })
                        }
                      >
                        Edit Customer Info
                      </button>
                    )}
                </div>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close credit ledger modal"
                onClick={() => setActivePersonKey(null)}
              >
                <X size={18} />
              </button>
            </div>

            {editingCustomer && !isEmployeeMode && onUpdateCustomer && (
              <div
                className="ledger-pay-box"
                style={{ marginBottom: 14, borderColor: 'var(--accent)' }}
              >
                <div className="ledger-pay-head">
                  <strong>
                    Edit Customer Master Record (Preserves Credit Ledger)
                  </strong>
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    onClick={() => setEditingCustomer(null)}
                  >
                    Cancel
                  </button>
                </div>
                <div className="ledger-pay-grid">
                  <div>
                    <label className="field-label" htmlFor="cust-edit-name">
                      Name
                    </label>
                    <input
                      id="cust-edit-name"
                      type="text"
                      value={editingCustomer.name}
                      onChange={(e) =>
                        setEditingCustomer((c) =>
                          c ? { ...c, name: e.target.value } : c,
                        )
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="cust-edit-phone">
                      Phone Number
                    </label>
                    <input
                      id="cust-edit-phone"
                      type="text"
                      value={editingCustomer.phone}
                      onChange={(e) =>
                        setEditingCustomer((c) =>
                          c ? { ...c, phone: e.target.value } : c,
                        )
                      }
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="cust-edit-village">
                      Village / Site
                    </label>
                    <input
                      id="cust-edit-village"
                      type="text"
                      value={editingCustomer.villageSite}
                      onChange={(e) =>
                        setEditingCustomer((c) =>
                          c ? { ...c, villageSite: e.target.value } : c,
                        )
                      }
                    />
                  </div>
                </div>
                <div className="ledger-pay-footer">
                  <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                    Updating phone/name keeps all historical bills linked via
                    customerId.
                  </span>
                  <button
                    type="button"
                    className="btn btn-primary btn-xs"
                    disabled={!editingCustomer.name.trim()}
                    onClick={() => {
                      onUpdateCustomer(editingCustomer.customerId, {
                        name: editingCustomer.name.trim(),
                        phone: editingCustomer.phone.trim(),
                        villageSite: editingCustomer.villageSite.trim(),
                      })
                      setJustPaidNote(
                        `Updated customer record for "${editingCustomer.name.trim()}".`,
                      )
                      setEditingCustomer(null)
                    }}
                  >
                    Save Customer Info
                  </button>
                </div>
              </div>
            )}

            <div className="ledger-summary-grid">
              <div className="ledger-kpi">
                <span>Credits Given</span>
                <strong className="mono">
                  {formatINRExactTwoDecimals(activePerson.totalCreditsGiven)}
                </strong>
              </div>
              <div className="ledger-kpi">
                <span>Initial Counter Paid</span>
                <strong className="mono">
                  {formatINRExactTwoDecimals(activePerson.totalInitialPaid)}
                </strong>
              </div>
              <div className="ledger-kpi">
                <span>Ledger Payments</span>
                <strong className="mono" style={{ color: 'var(--emerald)' }}>
                  {formatINRExactTwoDecimals(activePerson.totalLaterPaid)}
                </strong>
              </div>
              <div className="ledger-kpi pending">
                <span>Still Pending</span>
                <strong
                  className="mono"
                  style={{
                    color: activePerson.totalPending.gt(0)
                      ? 'var(--danger)'
                      : 'var(--emerald)',
                  }}
                >
                  {formatINRExactTwoDecimals(activePerson.totalPending)}
                </strong>
              </div>
              {activeAdvanceBalance.gt(0) && (
                <div className="ledger-kpi">
                  <span>Customer Advance</span>
                  <strong className="mono" style={{ color: 'var(--emerald)' }}>
                    {formatINRExactTwoDecimals(activeAdvanceBalance)}
                  </strong>
                </div>
              )}
            </div>

            {justPaidNote && (
              <div className="inv-banner ok" role="status">
                <CheckCircle2 size={16} />
                <span>{justPaidNote}</span>
              </div>
            )}

            {activePerson.totalPending.gt(0) && (
              <div className="ledger-pay-box">
                <div className="ledger-pay-head">
                  <strong>Record Payment from Customer</strong>
                  <button
                    type="button"
                    className="btn btn-light btn-xs"
                    onClick={() =>
                      setPayAmount(activePerson.totalPending.toFixed(2))
                    }
                  >
                    Fill Full Pending (
                    {formatINRExactTwoDecimals(activePerson.totalPending)})
                  </button>
                </div>

                <div className="ledger-pay-grid">
                  <div>
                    <label className="field-label" htmlFor="ledger-pay-amt">
                      Amount Paying Now (₹)
                    </label>
                    <div className="price-input-wrap">
                      <span className="price-prefix">₹</span>
                      <input
                        id="ledger-pay-amt"
                        type="text"
                        inputMode="decimal"
                        placeholder="0"
                        value={payAmount}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) setPayAmount(clean)
                        }}
                        onBlur={() =>
                          setPayAmount((v) => normalizeDecimalOnBlur(v))
                        }
                      />
                    </div>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="ledger-pay-date">
                      Payment Date
                    </label>
                    <input
                      id="ledger-pay-date"
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                    />
                  </div>

                  <div>
                    <label className="field-label" htmlFor="ledger-pay-mode">
                      Received As
                    </label>
                    <select
                      id="ledger-pay-mode"
                      value={payMode}
                      onChange={(e) =>
                        setPayMode(e.target.value as 'Cash' | 'UPI')
                      }
                    >
                      <option value="Cash">Cash</option>
                      <option value="UPI">UPI</option>
                    </select>
                  </div>

                  <div>
                    <label className="field-label" htmlFor="ledger-pay-note">
                      Note (Optional)
                    </label>
                    <input
                      id="ledger-pay-note"
                      type="text"
                      placeholder="e.g. Part payment"
                      value={payNote}
                      onChange={(e) => setPayNote(e.target.value)}
                    />
                  </div>
                </div>

                <div className="ledger-pay-footer">
                  <div className="mono" style={{ fontSize: '0.84rem' }}>
                    {excessAdvancePreview.gt(0) && activePerson ? (
                      <span style={{ color: 'var(--emerald)' }}>
                        Applies{' '}
                        <strong>
                          {formatINRExactTwoDecimals(activePerson.totalPending)}
                        </strong>{' '}
                        to settle pending · Leftover{' '}
                        <strong>
                          {formatINRExactTwoDecimals(excessAdvancePreview)}
                        </strong>{' '}
                        will be recorded as Customer Advance.
                      </span>
                    ) : typedPayDec.gt(0) && previewPendingAfter ? (
                      <>
                        Still pending after this payment:{' '}
                        <strong
                          style={{
                            color: previewPendingAfter.lte(0)
                              ? 'var(--emerald)'
                              : 'var(--danger)',
                          }}
                        >
                          {previewPendingAfter.lte(0)
                            ? '₹0.00 (Settled ✓)'
                            : formatINRExactTwoDecimals(previewPendingAfter)}
                        </strong>
                      </>
                    ) : (
                      <span style={{ color: 'var(--ink-subtle)' }}>
                        Enter received amount to see updated pending balance.
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={typedPayDec.lte(0)}
                    onClick={handleSavePayment}
                  >
                    <CheckCircle2 size={15} />
                    {excessAdvancePreview.gt(0)
                      ? 'Save Payment & Record Advance'
                      : 'Update Ledger & Save Payment'}
                  </button>
                </div>
              </div>
            )}

            {/* Bills & Payment History */}
            <div style={{ marginTop: 16 }}>
              <div className="sum-sub-heading">
                Credit Bills &amp; Payment History ({activePerson.bills.length})
              </div>
              <div className="rooms-table-wrap">
                <table className="bill-popup-table">
                  <thead>
                    <tr>
                      <th>Invoice #</th>
                      <th>Date</th>
                      <th className="num">Bill Total</th>
                      <th className="num">Paid Initial</th>
                      <th className="num">Ledger Paid</th>
                      <th className="num">Pending</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activePerson.bills.map((b) => {
                      const st = getBillCreditStatus(b)
                      return (
                        <tr key={b.id}>
                          <td className="mono" style={{ fontWeight: 700 }}>
                            {b.invoiceNumber}
                          </td>
                          <td className="mono">{b.date}</td>
                          <td className="num mono">
                            {formatINRExactTwoDecimals(st.grandTotal)}
                          </td>
                          <td className="num mono">
                            {formatINRExactTwoDecimals(st.initialPaid)}
                          </td>
                          <td className="num mono" style={{ color: 'var(--emerald)' }}>
                            {formatINRExactTwoDecimals(st.laterPaid)}
                          </td>
                          <td
                            className="num mono"
                            style={{
                              fontWeight: 700,
                              color: st.isSettled
                                ? 'var(--emerald)'
                                : 'var(--danger)',
                            }}
                          >
                            {st.isSettled
                              ? 'Settled ✓'
                              : formatINRExactTwoDecimals(st.pending)}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {activePerson.bills.some(
                (b) => (b.creditPayments?.length ?? 0) > 0,
              ) && (
                <div style={{ marginTop: 12 }}>
                  <div className="sum-sub-heading">Recorded Installments</div>
                  <div className="ledger-history-list">
                    {activePerson.bills
                      .flatMap((b) =>
                        (b.creditPayments ?? []).map((cp) => ({
                          ...cp,
                          billId: b.id,
                          invoiceNumber: b.invoiceNumber,
                        })),
                      )
                      .sort((a, b) => b.date.localeCompare(a.date))
                      .map((cp) => (
                        <div key={cp.id} className="ledger-history-row">
                          <span className="mono">
                            <strong>{cp.date}</strong> · {cp.mode} ·{' '}
                            {cp.invoiceNumber}
                            {cp.note ? ` · ${cp.note}` : ''}
                          </span>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 8,
                            }}
                          >
                            <strong
                              className="mono"
                              style={{ color: 'var(--emerald)' }}
                            >
                              +
                              {formatINRExactTwoDecimals(
                                parseNonNegativeDecimal(cp.amount),
                              )}
                            </strong>
                            {!isEmployeeMode && (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-light btn-xs"
                                  title="Owner: Edit installment with audit note"
                                  onClick={() => {
                                    setReversingInstallment(null)
                                    setEditingInstallment({
                                      billId: cp.billId,
                                      invoiceNumber: cp.invoiceNumber,
                                      paymentId: cp.id,
                                      amount: cp.amount,
                                      date: cp.date,
                                      mode: cp.mode,
                                      note: cp.note ?? '',
                                      auditReason: '',
                                    })
                                  }}
                                >
                                  <Pencil size={12} />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-light btn-xs"
                                  title="Owner: Reverse installment with audit note"
                                  onClick={() => {
                                    setEditingInstallment(null)
                                    setReversingInstallment({
                                      billId: cp.billId,
                                      invoiceNumber: cp.invoiceNumber,
                                      paymentId: cp.id,
                                      amount: cp.amount,
                                      date: cp.date,
                                      auditReason: '',
                                    })
                                  }}
                                >
                                  <RotateCcw size={12} />
                                  Reverse
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              )}

              {editingInstallment && !isEmployeeMode && (
                <div
                  className="ledger-pay-box"
                  style={{ marginTop: 12, borderColor: 'var(--accent)' }}
                >
                  <div className="ledger-pay-head">
                    <strong>
                      Owner Edit Installment ({editingInstallment.invoiceNumber})
                    </strong>
                    <button
                      type="button"
                      className="btn btn-light btn-xs"
                      onClick={() => setEditingInstallment(null)}
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="ledger-pay-grid">
                    <div>
                      <label className="field-label" htmlFor="edit-inst-amt">
                        Corrected Amount (₹)
                      </label>
                      <input
                        id="edit-inst-amt"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        value={editingInstallment.amount}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) {
                            setEditingInstallment((cur) =>
                              cur ? { ...cur, amount: clean } : cur,
                            )
                          }
                        }}
                        onBlur={() =>
                          setEditingInstallment((cur) =>
                            cur
                              ? {
                                  ...cur,
                                  amount: normalizeDecimalOnBlur(cur.amount),
                                }
                              : cur,
                          )
                        }
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="edit-inst-date">
                        Date
                      </label>
                      <input
                        id="edit-inst-date"
                        type="date"
                        value={editingInstallment.date}
                        onChange={(e) =>
                          setEditingInstallment((cur) =>
                            cur ? { ...cur, date: e.target.value } : cur,
                          )
                        }
                      />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="edit-inst-mode">
                        Mode
                      </label>
                      <select
                        id="edit-inst-mode"
                        value={editingInstallment.mode}
                        onChange={(e) =>
                          setEditingInstallment((cur) =>
                            cur
                              ? {
                                  ...cur,
                                  mode: e.target.value as 'Cash' | 'UPI',
                                }
                              : cur,
                          )
                        }
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                      </select>
                    </div>
                    <div>
                      <label className="field-label" htmlFor="edit-inst-reason">
                        Audit Note / Reason (Required)
                      </label>
                      <input
                        id="edit-inst-reason"
                        type="text"
                        placeholder="e.g. Typo correction from 5000 to 500"
                        value={editingInstallment.auditReason}
                        onChange={(e) =>
                          setEditingInstallment((cur) =>
                            cur ? { ...cur, auditReason: e.target.value } : cur,
                          )
                        }
                      />
                    </div>
                  </div>
                  <div className="ledger-pay-footer">
                    <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                      Audit note is required for installment edits.
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={
                        parseNonNegativeDecimal(editingInstallment.amount).lte(0) ||
                        !editingInstallment.auditReason.trim()
                      }
                      onClick={handleConfirmEditInstallment}
                    >
                      Save Edited Installment
                    </button>
                  </div>
                </div>
              )}

              {reversingInstallment && !isEmployeeMode && (
                <div
                  className="ledger-pay-box"
                  style={{ marginTop: 12, borderColor: 'var(--danger)' }}
                >
                  <div className="ledger-pay-head">
                    <strong style={{ color: 'var(--danger)' }}>
                      Owner Reversal — {reversingInstallment.invoiceNumber} (
                      {formatINRExactTwoDecimals(
                        parseNonNegativeDecimal(reversingInstallment.amount),
                      )}
                      )
                    </strong>
                    <button
                      type="button"
                      className="btn btn-light btn-xs"
                      onClick={() => setReversingInstallment(null)}
                    >
                      Cancel
                    </button>
                  </div>
                  <div style={{ marginTop: 8 }}>
                    <label className="field-label" htmlFor="rev-inst-reason">
                      Reversal Audit Reason (Required)
                    </label>
                    <input
                      id="rev-inst-reason"
                      type="text"
                      placeholder="e.g. Wrong customer / bounced UPI transfer"
                      value={reversingInstallment.auditReason}
                      onChange={(e) =>
                        setReversingInstallment((cur) =>
                          cur ? { ...cur, auditReason: e.target.value } : cur,
                        )
                      }
                    />
                  </div>
                  <div className="ledger-pay-footer">
                    <span style={{ fontSize: '0.78rem', color: 'var(--danger)' }}>
                      Reversal restores the pending balance on this bill.
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary btn-xs"
                      disabled={!reversingInstallment.auditReason.trim()}
                      onClick={handleConfirmReverseInstallment}
                    >
                      Confirm Reversal
                    </button>
                  </div>
                </div>
              )}

              {activePersonAuditLog.length > 0 && (
                <div style={{ marginTop: 12 }}>
                  <div className="sum-sub-heading">
                    Installment Audit Log ({activePersonAuditLog.length})
                  </div>
                  <div className="ledger-history-list">
                    {activePersonAuditLog.map((entry) => (
                      <div key={entry.id} className="ledger-history-row">
                        <span className="mono" style={{ fontSize: '0.78rem' }}>
                          <strong>[{entry.action}]</strong> {entry.timestamp} ·{' '}
                          {entry.invoiceNumber} · {entry.detail} · Reason:{' '}
                          <em>{entry.reason}</em>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => setActivePersonKey(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
