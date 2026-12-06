import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import {
  analyzeStandaloneTileReturn,
  type InventoryItem,
  matchTilesByPrefix,
  type TileReturnRecord,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'
import Decimal from 'decimal.js'

interface ReturnsTabProps {
  inventory: InventoryItem[]
  tileReturns: TileReturnRecord[]
  todayDate: string
  onRecordReturn: (record: TileReturnRecord) => void
  onDeleteReturn: (returnId: string) => void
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
}: ReturnsTabProps) {
  const [tileQuery, setTileQuery] = useState('')
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null)
  const [dropdownOpen, setDropdownOpen] = useState(false)
  const [boxesStr, setBoxesStr] = useState('1')
  const [sellingRateStr, setSellingRateStr] = useState('')
  const [amountPaidBackStr, setAmountPaidBackStr] = useState('')
  const [refundMode, setRefundMode] = useState<'Cash' | 'UPI'>('Cash')
  const [returnDate, setReturnDate] = useState(todayDate)
  const [reason, setReason] = useState('')
  const [banner, setBanner] = useState('')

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
    setSellingRateStr(tile.defaultRate || '')
    setDropdownOpen(false)
    setBanner('')
  }

  function handleConfirmReturn(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedTile || boxesNum <= 0) return

    const finalReason =
      reason.trim() ||
      (analysis.status === 'deducted'
        ? 'Handling / delay deduction'
        : analysis.status === 'full_refund'
          ? 'Full refund'
          : 'Customer tile return')

    const record: TileReturnRecord = {
      id: `tret-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      date: returnDate || todayDate,
      inventoryItemId: selectedTile.id,
      tileDesignName: selectedTile.name,
      tileSize: selectedTile.size,
      boxesReturned: boxesNum,
      amountReturnedTotal: analysis.amountReturnedTotal.toFixed(2),
      returnedPerBox: analysis.returnedPerBox.toFixed(2),
      normalSellingRate: analysis.sellingRate.toFixed(2),
      factoryRate: analysis.factoryRate.toFixed(2),
      handlingRetainedTotal: analysis.handlingRetainedTotal.toFixed(2),
      handlingRetainedPerBox: analysis.handlingRetainedPerBox.toFixed(2),
      reason: finalReason,
      refundMode,
      createdAt: new Date().toISOString(),
    }

    onRecordReturn(record)
    setBanner(
      `Added +${boxesNum} ${boxesNum === 1 ? 'box' : 'boxes'} of "${selectedTile.name}" back to godown stock · Paid back ${formatINRExactTwoDecimals(analysis.amountReturnedTotal)}.`,
    )
    setTileQuery('')
    setSelectedTileId(null)
    setBoxesStr('1')
    setSellingRateStr('')
    setAmountPaidBackStr('')
    setReason('')
  }

  const canConfirm = Boolean(selectedTile && boxesNum > 0)

  return (
    <div className="no-print">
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

        <div className="sum-kpi-card home-kpi">
          <div className="sum-kpi-top">
            <span className="sum-kpi-label">Total Paid Back</span>
          </div>
          <div className="sum-kpi-val mono">
            {formatINRExactTwoDecimals(totals.totalRefunded)}
          </div>
          <div className="sum-kpi-sub">Cash / UPI returned to customers</div>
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
      </div>

      {/* Add Returned Tiles Form */}
      <section className="card allow-overflow">
        <div className="card-header">
          <h2 className="card-title">
            <RotateCcw size={18} color="var(--accent)" />
            Tile Return &amp; Refund Check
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
                          {tile.boxes} boxes · ₹{tile.defaultRate || '0'}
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
                  {selectedTile.factoryRate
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
                  setRefundMode(e.target.value as 'Cash' | 'UPI')
                }
              >
                <option value="Cash">Cash</option>
                <option value="UPI">UPI</option>
              </select>
            </div>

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
                analysis.status === 'overpaid' ? 'warn' : ''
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
              </div>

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
                {analysis.status === 'overpaid' && (
                  <span style={{ color: 'var(--danger)', fontWeight: 700 }}>
                    <AlertTriangle
                      size={14}
                      style={{ verticalAlign: 'middle', marginRight: 5 }}
                    />
                    Paid back{' '}
                    {formatINRExactTwoDecimals(
                      analysis.handlingRetainedTotal.abs(),
                    )}{' '}
                    MORE than the ₹{analysis.sellingRate.toFixed(0)}/box
                    selling price! Check the entered amount before confirming.
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="inv-form-actions" style={{ marginTop: 14 }}>
            <button
              type="submit"
              className="btn btn-primary"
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
                  <th className="num">Sold Rate</th>
                  <th className="num">Paid Back</th>
                  <th className="num">Retained Diff</th>
                  <th>Reason / Mode</th>
                  <th className="num">Action</th>
                </tr>
              </thead>
              <tbody>
                {tileReturns.map((r) => {
                  const retained = new Decimal(r.handlingRetainedTotal || '0')
                  return (
                    <tr key={r.id}>
                      <td className="mono">{r.date}</td>
                      <td>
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
                      <td className="num mono" style={{ fontWeight: 700, color: 'var(--emerald)' }}>
                        +{r.boxesReturned}
                      </td>
                      <td className="num mono">
                        {formatINRExactTwoDecimals(
                          parseNonNegativeDecimal(r.normalSellingRate),
                        )}
                      </td>
                      <td className="num mono" style={{ fontWeight: 700 }}>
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
                      <td>
                        <span className="cat-pill">{r.refundMode}</span>
                        <div
                          style={{
                            fontSize: '0.76rem',
                            color: 'var(--ink-muted)',
                            marginTop: 3,
                          }}
                        >
                          {r.reason}
                        </div>
                      </td>
                      <td className="num">
                        <button
                          type="button"
                          className="btn-icon"
                          title="Delete return & reverse added stock"
                          aria-label={`Delete return entry for ${r.tileDesignName}`}
                          onClick={() => onDeleteReturn(r.id)}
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
      </section>
    </div>
  )
}
