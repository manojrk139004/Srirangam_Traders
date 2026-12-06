import { useEffect, useMemo, useState } from 'react'
import Decimal from 'decimal.js'
import {
  BellRing,
  BookOpen,
  CheckCircle2,
  Clock,
  IndianRupee,
  Phone,
  X,
} from 'lucide-react'
import { computeCreditLedger } from '../lib/billAnalytics'
import { getBillCreditStatus, type SavedBill } from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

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
}

function sanitizeDecimal(raw: string): string | null {
  if (raw === '') return ''
  if (/^\d*\.?\d{0,2}$/.test(raw)) return raw
  return null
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
}: CreditLedgerSectionProps) {
  const [filterMode, setFilterMode] = useState<'pending' | 'due' | 'all'>('pending')
  const [activePersonKey, setActivePersonKey] = useState<string | null>(null)
  const [payAmount, setPayAmount] = useState('')
  const [payDate, setPayDate] = useState(referenceDate)
  const [payMode, setPayMode] = useState<'Cash' | 'UPI'>('Cash')
  const [payNote, setPayNote] = useState('')
  const [justPaidNote, setJustPaidNote] = useState('')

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
  }

  function handleSavePayment() {
    if (!activePerson) return
    const payDec = parseNonNegativeDecimal(payAmount)
    if (payDec.lte(0) || payDec.gt(activePerson.totalPending)) return
    const remainingAfter = activePerson.totalPending.minus(payDec)

    onRecordPayment(
      activePerson.personKey,
      payDec.toFixed(2),
      payDate || referenceDate,
      payMode,
      payNote,
    )
    setPayAmount('')
    setPayNote('')
    setJustPaidNote(
      remainingAfter.lte(0)
        ? `Recorded ${formatINRExactTwoDecimals(payDec)} (${payMode}) — Account Fully Settled!`
        : `Recorded ${formatINRExactTwoDecimals(payDec)} (${payMode}) · Still Pending: ${formatINRExactTwoDecimals(remainingAfter)}`,
    )
  }

  if (creditData.creditLedger.length === 0) {
    return null
  }

  const typedPayDec = parseNonNegativeDecimal(payAmount)
  const isOverpay = Boolean(
    activePerson && typedPayDec.gt(activePerson.totalPending),
  )
  const previewPendingAfter = activePerson
    ? Decimal.max(0, activePerson.totalPending.minus(typedPayDec))
    : null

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
                      <td>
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
                        </div>
                      </td>
                      <td className="num mono">
                        {formatINRExactTwoDecimals(p.totalCreditsGiven)}
                      </td>
                      <td className="num mono" style={{ color: 'var(--emerald)' }}>
                        {formatINRExactTwoDecimals(totalPaidAll)}
                      </td>
                      <td
                        className="num mono"
                        style={{
                          fontWeight: 700,
                          color: isSettled ? 'var(--emerald)' : 'var(--danger)',
                        }}
                      >
                        {formatINRExactTwoDecimals(p.totalPending)}
                      </td>
                      <td>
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
                      <td className="num">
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
                </div>
                <h3 id="ledger-modal-title" style={{ margin: '4px 0 0' }}>
                  {activePerson.customerName}
                </h3>
                <div
                  className="mono"
                  style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}
                >
                  {[activePerson.customerPhone, activePerson.villageSite]
                    .filter(Boolean)
                    .join(' · ') || 'Counter Credit Account'}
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
                    {isOverpay && activePerson ? (
                      <strong style={{ color: 'var(--danger)' }}>
                        Amount exceeds still pending (
                        {formatINRExactTwoDecimals(activePerson.totalPending)}).
                        Enter {formatINRExactTwoDecimals(activePerson.totalPending)}{' '}
                        or less.
                      </strong>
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
                    disabled={typedPayDec.lte(0) || isOverpay}
                    onClick={handleSavePayment}
                  >
                    <CheckCircle2 size={15} />
                    Update Ledger &amp; Save Payment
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
                          <strong className="mono" style={{ color: 'var(--emerald)' }}>
                            +
                            {formatINRExactTwoDecimals(
                              parseNonNegativeDecimal(cp.amount),
                            )}
                          </strong>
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
