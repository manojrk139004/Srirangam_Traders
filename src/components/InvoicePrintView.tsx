import { getBillCreditStatus, type SavedBill } from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

export function extractInvoiceSerial(
  invoiceNumber: string,
  fallbackSerial?: number,
): string {
  const parts = invoiceNumber.trim().split('-')
  const tail = parts[parts.length - 1]
  if (tail && /^\d+$/.test(tail)) {
    return tail
  }
  if (typeof fallbackSerial === 'number' && fallbackSerial >= 1) {
    return String(Math.floor(fallbackSerial))
  }
  return '1'
}

interface PaperBillSyncBadgeProps {
  invoiceNumber: string
  serialNumber?: number
  compact?: boolean
}

export function PaperBillSyncBadge({
  invoiceNumber,
  serialNumber,
  compact = false,
}: PaperBillSyncBadgeProps) {
  const serial = extractInvoiceSerial(invoiceNumber, serialNumber)
  return (
    <div
      className="paper-bill-sync-badge"
      role="status"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 8,
        padding: compact ? '6px 12px' : '8px 14px',
        borderRadius: 8,
        background: '#0f172a',
        color: '#fef08a',
        border: '2px solid #eab308',
        fontWeight: 800,
        fontSize: compact ? '0.84rem' : '0.94rem',
        letterSpacing: '0.01em',
      }}
    >
      <span className="mono">
        Write on Paper Bill: #{serial} | {invoiceNumber}
      </span>
    </div>
  )
}

interface InvoicePrintViewProps {
  bill: SavedBill | null
  isEmployeeMode?: boolean
  serialNumber?: number
}

export default function InvoicePrintView({
  bill,
  isEmployeeMode = false,
  serialNumber,
}: InvoicePrintViewProps) {
  if (!bill) return null

  const printCreditSt = getBillCreditStatus(bill)
  const split = bill.paymentSplit
  const splitCashDec = split
    ? parseNonNegativeDecimal(split.cashPaid)
    : null
  const splitUpiDec = split
    ? parseNonNegativeDecimal(split.upiPaid)
    : null
  const splitCreditDec = split
    ? parseNonNegativeDecimal(split.creditBalance)
    : null

  return (
    <div className="print-sheet">
      <div style={{ marginBottom: 10 }}>
        <PaperBillSyncBadge
          invoiceNumber={bill.invoiceNumber}
          serialNumber={serialNumber}
        />
      </div>

      <div className="print-header">
        <div>
          <h1>Sri Rangam Traders</h1>
          <p>
            {isEmployeeMode
              ? 'Godown Dispatch & Loading Slip'
              : 'Tiles & Sanitaryware · Counter Invoice / Estimate'}
          </p>
        </div>
        <div className="print-meta-right">
          <div>
            <strong>Invoice #:</strong> {bill.invoiceNumber}
          </div>
          <div>
            <strong>Date:</strong> {bill.date}
          </div>
          {!isEmployeeMode && (
            <div>
              <strong>Payment:</strong>{' '}
              {split
                ? [
                    splitCashDec?.gt(0) ? 'Cash' : '',
                    splitUpiDec?.gt(0) ? 'UPI' : '',
                    splitCreditDec?.gt(0) ? 'Credit / Balance' : '',
                  ]
                    .filter(Boolean)
                    .join(' + ') || bill.paymentMode
                : bill.paymentMode}
            </div>
          )}
        </div>
      </div>

      <div className="print-customer">
        <div>
          <strong>Customer:</strong> {bill.customerName}
          {bill.customerPhone ? ` · ${bill.customerPhone}` : ''}
        </div>
        <div>
          <strong>Site / Village:</strong> {bill.villageSite || 'Counter'}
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
          {bill.items.map((it, idx) => (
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
          <strong>{bill.totalBoxes} Boxes</strong>
        </div>
        {!isEmployeeMode && (
          <>
            {bill.discountAmount && Number(bill.discountAmount) > 0 && (
              <>
                <div className="print-total-row">
                  <span>Subtotal</span>
                  <span>
                    {formatINRExactTwoDecimals(
                      parseNonNegativeDecimal(
                        bill.subtotalBeforeDiscount ?? bill.grandTotal,
                      ),
                    )}
                  </span>
                </div>
                <div className="print-total-row">
                  <span>Discount</span>
                  <span>
                    −
                    {formatINRExactTwoDecimals(
                      parseNonNegativeDecimal(bill.discountAmount),
                    )}
                  </span>
                </div>
              </>
            )}
            <div className="print-total-row grand">
              <span>Grand Total</span>
              <span>
                {formatINRExactTwoDecimals(
                  parseNonNegativeDecimal(bill.grandTotal),
                )}
              </span>
            </div>

            {split && (
              <div style={{ marginTop: 8, paddingTop: 6, borderTop: '1px dashed #cbd5e1' }}>
                {splitCashDec && splitCashDec.gt(0) && (
                  <div className="print-total-row">
                    <span>Cash Paid</span>
                    <span>{formatINRExactTwoDecimals(splitCashDec)}</span>
                  </div>
                )}
                {splitUpiDec && splitUpiDec.gt(0) && (
                  <div className="print-total-row">
                    <span>UPI Paid</span>
                    <span>{formatINRExactTwoDecimals(splitUpiDec)}</span>
                  </div>
                )}
                {splitCreditDec && splitCreditDec.gt(0) && (
                  <div className="print-total-row">
                    <span>Credit / Balance</span>
                    <strong>{formatINRExactTwoDecimals(splitCreditDec)}</strong>
                  </div>
                )}
              </div>
            )}

            {printCreditSt.isCreditBill && (
              <>
                <div className="print-total-row" style={{ marginTop: 6 }}>
                  <span>Total Paid</span>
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
}
