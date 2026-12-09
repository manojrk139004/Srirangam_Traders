import { useMemo, useState } from 'react'
import {
  Check,
  Copy,
  Eye,
  FileText,
  MessageSquare,
  Search,
  Trash2,
} from 'lucide-react'
import { formatBillQuantitySummary } from '../lib/billAnalytics'
import {
  getBillCreditStatus,
  type InventoryItem,
  normalizeCreditPersonKey,
  type SavedBill,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

interface RecentBillsListProps {
  savedBills: SavedBill[]
  inventory?: InventoryItem[]
  isEmployeeMode?: boolean
  onOpenLedger: (personKey: string) => void
  onViewBill: (bill: SavedBill) => void
  onRequestCancelBill: (bill: SavedBill) => void
  hasMoreBills?: boolean
  loadingOlderBills?: boolean
  onLoadOlderBills?: () => Promise<void> | void
}

function buildBillSmsMessage(bill: SavedBill): string {
  if (bill.smsTextPreview && bill.smsTextPreview.trim()) {
    return bill.smsTextPreview.trim()
  }
  const creditSt = getBillCreditStatus(bill)
  const pendingPart =
    creditSt.isCreditBill && creditSt.pending.gt(0)
      ? ` | Pending Bal: Rs.${creditSt.pending.toFixed(2)}`
      : ''
  return `Sri Rangam Traders - Bill ${bill.invoiceNumber} (${bill.date}): ${bill.totalBoxes} boxes, Total Rs.${bill.grandTotal}${pendingPart}. Thank you!`
}

function formatWhatsAppDigits(rawPhone: string): string | null {
  const digits = rawPhone.replace(/\D/g, '')
  if (digits.length < 10) return null
  if (digits.length === 10) return `91${digits}`
  return digits
}

export default function RecentBillsList({
  savedBills,
  inventory = [],
  isEmployeeMode = false,
  onOpenLedger,
  onViewBill,
  onRequestCancelBill,
  hasMoreBills = false,
  loadingOlderBills = false,
  onLoadOlderBills,
}: RecentBillsListProps) {
  const [searchQuery, setSearchQuery] = useState('')
  const [smsPreviewBillId, setSmsPreviewBillId] = useState<string | null>(null)
  const [copiedBillId, setCopiedBillId] = useState<string | null>(null)

  const filteredBills = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return savedBills
    return savedBills.filter((bill) => {
      return (
        bill.invoiceNumber.toLowerCase().includes(q) ||
        bill.customerName.toLowerCase().includes(q) ||
        bill.customerPhone.toLowerCase().includes(q) ||
        bill.villageSite.toLowerCase().includes(q)
      )
    })
  }, [savedBills, searchQuery])

  async function handleCopySms(billId: string, text: string) {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedBillId(billId)
      window.setTimeout(() => {
        setCopiedBillId((cur) => (cur === billId ? null : cur))
      }, 2000)
    } catch {
      // Clipboard API unavailable
    }
  }

  return (
    <section className="card" style={{ marginTop: 22 }}>
      <div className="card-header" style={{ flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h2 className="card-title">
            <FileText size={18} color="var(--accent)" />
            Recent Bills ({filteredBills.length}
            {searchQuery.trim() ? ` of ${savedBills.length}` : ''})
          </h2>
        </div>
        {savedBills.length > 0 && (
          <div style={{ position: 'relative', minWidth: 230, flex: '0 1 280px' }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--ink-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              type="search"
              aria-label="Search recent bills"
              placeholder="Search invoice, customer, phone..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ paddingLeft: 30, width: '100%' }}
            />
          </div>
        )}
      </div>

      {savedBills.length === 0 ? (
        <div className="empty-state">
          No confirmed bills yet. Click{' '}
          <strong>Confirm Bill & Deduct Stock</strong> above to save a bill.
        </div>
      ) : filteredBills.length === 0 ? (
        <div className="empty-state">
          No bills match &ldquo;{searchQuery.trim()}&rdquo;.
        </div>
      ) : (
        <div className="rooms-table-wrap">
          <table className="inv-table">
            <thead>
              <tr>
                <th>Invoice #</th>
                <th>Date</th>
                <th>Customer &amp; Village</th>
                <th>Payment</th>
                <th className="num">Qty / Units</th>
                <th className="num">Grand Total</th>
                <th className="num">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredBills.map((bill) => {
                const creditSt = getBillCreditStatus(bill)
                const personKey = normalizeCreditPersonKey(
                  bill.customerName,
                  bill.customerPhone,
                )
                const phoneDigits = bill.customerPhone.replace(/\D/g, '')
                const hasPhone = phoneDigits.length >= 10
                const waDigits = hasPhone
                  ? formatWhatsAppDigits(bill.customerPhone)
                  : null
                const smsText = buildBillSmsMessage(bill)
                const isPreviewOpen = smsPreviewBillId === bill.id

                const split = bill.paymentSplit
                const splitCash = split
                  ? parseNonNegativeDecimal(split.cashPaid)
                  : null
                const splitUpi = split
                  ? parseNonNegativeDecimal(split.upiPaid)
                  : null

                return (
                  <tr key={bill.id}>
                    <td
                      className="mono"
                      data-label="Invoice #"
                      style={{ fontWeight: 700 }}
                    >
                      {bill.invoiceNumber}
                    </td>
                    <td className="mono" data-label="Date">
                      {bill.date}
                    </td>
                    <td data-label="Customer & Village">
                      <div style={{ fontWeight: 700 }}>{bill.customerName}</div>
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
                      {isPreviewOpen && (
                        <div
                          style={{
                            marginTop: 6,
                            padding: '6px 8px',
                            borderRadius: 6,
                            background: '#f8fafc',
                            border: '1px solid #e2e8f0',
                            fontSize: '0.75rem',
                            color: '#334155',
                          }}
                        >
                          <div style={{ marginBottom: 4 }}>{smsText}</div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-light btn-xs"
                              onClick={() => handleCopySms(bill.id, smsText)}
                            >
                              {copiedBillId === bill.id ? (
                                <>
                                  <Check size={12} />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy size={12} />
                                  Copy SMS
                                </>
                              )}
                            </button>
                            {waDigits && (
                              <a
                                className="btn btn-light btn-xs"
                                href={`https://wa.me/${waDigits}?text=${encodeURIComponent(smsText)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                WhatsApp
                              </a>
                            )}
                            {hasPhone && (
                              <a
                                className="btn btn-light btn-xs"
                                href={`sms:${phoneDigits}?body=${encodeURIComponent(smsText)}`}
                              >
                                Send SMS
                              </a>
                            )}
                          </div>
                        </div>
                      )}
                    </td>
                    <td data-label="Payment">
                      <span className="cat-pill">
                        {split
                          ? [
                              splitCash?.gt(0) ? 'Cash' : '',
                              splitUpi?.gt(0) ? 'UPI' : '',
                              parseNonNegativeDecimal(split.creditBalance).gt(0)
                                ? 'Credit / Balance'
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' + ') || bill.paymentMode
                          : bill.paymentMode}
                      </span>
                      {split &&
                        splitCash &&
                        splitUpi &&
                        splitCash.gt(0) &&
                        splitUpi.gt(0) && (
                          <div
                            className="mono"
                            style={{
                              fontSize: '0.72rem',
                              marginTop: 3,
                              color: 'var(--ink-muted)',
                            }}
                          >
                            Cash {formatINRExactTwoDecimals(splitCash)} + UPI{' '}
                            {formatINRExactTwoDecimals(splitUpi)}
                          </div>
                        )}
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
                    <td
                      className="num mono"
                      data-label="Qty / Units"
                      style={{ fontWeight: 700 }}
                    >
                      {formatBillQuantitySummary(bill, inventory)}
                    </td>
                    <td
                      className="num mono"
                      data-label="Grand Total"
                      style={{ fontWeight: 700 }}
                    >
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
                            onClick={() => onOpenLedger(personKey)}
                          >
                            {creditSt.isSettled ? 'Ledger' : 'Pay / Ledger'}
                          </button>
                        )}
                        {hasPhone && (
                          <button
                            type="button"
                            className="btn btn-light btn-xs"
                            onClick={() =>
                              setSmsPreviewBillId((cur) =>
                                cur === bill.id ? null : bill.id,
                              )
                            }
                            title="SMS / WhatsApp Preview"
                          >
                            <MessageSquare size={13} />
                            SMS
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-light btn-xs"
                          onClick={() => onViewBill(bill)}
                        >
                          <Eye size={13} />
                          View Bill
                        </button>
                        {!isEmployeeMode && (
                          <button
                            type="button"
                            className="btn-icon"
                            aria-label={`Cancel or delete bill ${bill.invoiceNumber}`}
                            onClick={() => onRequestCancelBill(bill)}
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

      {hasMoreBills && onLoadOlderBills && (
        <div
          style={{
            display: 'flex',
            justifyContent: 'center',
            padding: '12px 16px 4px',
          }}
        >
          <button
            type="button"
            className="btn btn-light"
            disabled={loadingOlderBills}
            onClick={() => {
              void onLoadOlderBills()
            }}
          >
            {loadingOlderBills ? 'Loading Older Bills…' : 'Load Older Bills'}
          </button>
        </div>
      )}
    </section>
  )
}
