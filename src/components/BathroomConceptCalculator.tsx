import { useEffect, useMemo, useState } from 'react'
import Decimal from 'decimal.js'
import { ArrowRight, Copy, RotateCcw, X } from 'lucide-react'
import {
  type BathroomCalculation,
  type BathroomState,
  buildPresetRowTypes,
  buildWhatsAppQuoteText,
  calculateBathroom,
  type ConceptPresetKey,
  createDefaultBathroomState,
  formatBathDecimal,
  formatRowRanges,
  LAYER_ORDER,
  resizeRowTypes,
  TILE_LAYERS,
  type TileLayerKey,
  WALL_TILE_SQFT,
} from '../lib/bathroomCalculator'
import { STANDARD_TILE_SIZES } from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

export interface LinkedBathroomSpec {
  roomId: string
  roomName: string
  lengthFt: string
  breadthFt: string
  boxRate: string
}

export interface BathroomSelectionSignal {
  bathroomId: string
  nonce: number
}

export interface BathroomLayerSpec {
  tileSize: string
  boxRate: string
}

export interface CalculatedBathroomPayload {
  roomId?: string
  label: string
  state: BathroomState
  calc: BathroomCalculation
  layerSpecs?: Partial<Record<TileLayerKey | 'floor', BathroomLayerSpec>>
}

interface BathroomConceptCalculatorProps {
  linkedBathrooms: LinkedBathroomSpec[]
  otherRoomsCount: number
  selectionSignal: BathroomSelectionSignal | null
  onProceedToBilling: (
    bathrooms: CalculatedBathroomPayload[],
    includeOtherRooms: boolean,
  ) => void
}

function buildLinkedInitialState(spec: LinkedBathroomSpec): BathroomState {
  return {
    ...createDefaultBathroomState(),
    inputMode: 'rect',
    length: spec.lengthFt,
    breadth: spec.breadthFt,
    floorLength: spec.lengthFt,
    floorBreadth: spec.breadthFt,
    floorManuallyEdited: false,
    boxRate: spec.boxRate,
  }
}

function sanitizeDecimal(value: string): string | null {
  if (value === '') return ''
  if (/^\d*\.?\d*$/.test(value)) return value
  return null
}

export default function BathroomConceptCalculator({
  linkedBathrooms,
  otherRoomsCount,
  selectionSignal,
  onProceedToBilling,
}: BathroomConceptCalculatorProps) {
  const [standaloneState, setStandaloneState] = useState<BathroomState>(() =>
    createDefaultBathroomState(),
  )
  const [statesByRoomId, setStatesByRoomId] = useState<
    Record<string, BathroomState>
  >({})
  const [activeRoomId, setActiveRoomId] = useState<string>('')
  const [resetModalOpen, setResetModalOpen] = useState(false)
  const [toastMsg, setToastMsg] = useState('')
  const [includeAllFromEstimate, setIncludeAllFromEstimate] = useState(false)
  const [bannerDismissed, setBannerDismissed] = useState(false)
  const [layerSpecsByRoom, setLayerSpecsByRoom] = useState<
    Record<string, Partial<Record<TileLayerKey | 'floor', BathroomLayerSpec>>>
  >({})

  // Keep per-bathroom states initialized & synced with Room Estimate dimensions
  useEffect(() => {
    if (linkedBathrooms.length === 0) return
    setStatesByRoomId((prev) => {
      const next: Record<string, BathroomState> = { ...prev }
      for (const spec of linkedBathrooms) {
        const existing = next[spec.roomId]
        if (!existing) {
          next[spec.roomId] = buildLinkedInitialState(spec)
        } else if (
          existing.length !== spec.lengthFt ||
          existing.breadth !== spec.breadthFt
        ) {
          next[spec.roomId] = {
            ...existing,
            inputMode: 'rect',
            length: spec.lengthFt,
            breadth: spec.breadthFt,
            floorLength: existing.floorManuallyEdited
              ? existing.floorLength
              : spec.lengthFt,
            floorBreadth: existing.floorManuallyEdited
              ? existing.floorBreadth
              : spec.breadthFt,
            boxRate: spec.boxRate || existing.boxRate,
          }
        }
      }
      return next
    })

    setActiveRoomId((cur) =>
      linkedBathrooms.some((b) => b.roomId === cur)
        ? cur
        : linkedBathrooms[0].roomId,
    )
    setBannerDismissed(false)
  }, [linkedBathrooms])

  // Focus specific bathroom when user clicks "Calculate Bathroom Concept"
  useEffect(() => {
    if (!selectionSignal) return
    setActiveRoomId(selectionSignal.bathroomId)
    setIncludeAllFromEstimate(false)
    setBannerDismissed(false)
  }, [selectionSignal?.nonce])

  const activeLinkedRoom = useMemo(() => {
    if (linkedBathrooms.length === 0) return null
    return (
      linkedBathrooms.find((b) => b.roomId === activeRoomId) ??
      linkedBathrooms[0]
    )
  }, [linkedBathrooms, activeRoomId])

  const state: BathroomState = useMemo(() => {
    if (!activeLinkedRoom) return standaloneState
    return (
      statesByRoomId[activeLinkedRoom.roomId] ??
      buildLinkedInitialState(activeLinkedRoom)
    )
  }, [activeLinkedRoom, statesByRoomId, standaloneState])

  function setState(
    updater: BathroomState | ((prev: BathroomState) => BathroomState),
  ) {
    if (activeLinkedRoom) {
      const targetId = activeLinkedRoom.roomId
      setStatesByRoomId((prevMap) => {
        const current =
          prevMap[targetId] ?? buildLinkedInitialState(activeLinkedRoom)
        const next = typeof updater === 'function' ? updater(current) : updater
        return { ...prevMap, [targetId]: next }
      })
    } else {
      setStandaloneState(updater)
    }
  }

  const calc = useMemo(() => calculateBathroom(state), [state])

  // Calculate box summaries for every linked bathroom so switcher pills show live box counts
  const linkedBathroomSummaries = useMemo(() => {
    return linkedBathrooms.map((spec) => {
      const s = statesByRoomId[spec.roomId] ?? buildLinkedInitialState(spec)
      const c = calculateBathroom(s)
      return { spec, state: s, calc: c }
    })
  }, [linkedBathrooms, statesByRoomId])

  const totalAllBathBoxes = useMemo(
    () =>
      linkedBathroomSummaries.reduce(
        (sum, b) => sum + b.calc.grandTotalBoxes,
        0,
      ),
    [linkedBathroomSummaries],
  )

  function getRoomKey(roomId?: string): string {
    return roomId || '__standalone__'
  }

  function getLayerSpec(
    roomKey: string,
    layerKey: TileLayerKey | 'floor',
    fallbackRate: string,
  ): BathroomLayerSpec {
    const saved = layerSpecsByRoom[roomKey]?.[layerKey]
    const defaultSize = layerKey === 'floor' ? '1 × 1 ft' : '1 × 1.5 ft'
    return {
      tileSize: saved?.tileSize ?? defaultSize,
      boxRate: saved?.boxRate ?? fallbackRate,
    }
  }

  function updateActiveLayerSpec(
    layerKey: TileLayerKey | 'floor',
    patch: Partial<BathroomLayerSpec>,
  ) {
    const rKey = getRoomKey(activeLinkedRoom?.roomId)
    const current = getLayerSpec(rKey, layerKey, state.boxRate)
    setLayerSpecsByRoom((prev) => ({
      ...prev,
      [rKey]: {
        ...(prev[rKey] ?? {}),
        [layerKey]: {
          ...current,
          ...patch,
        },
      },
    }))
  }

  function buildFullLayerSpecs(
    roomKey: string,
    fallbackRate: string,
  ): Partial<Record<TileLayerKey | 'floor', BathroomLayerSpec>> {
    const specs: Partial<Record<TileLayerKey | 'floor', BathroomLayerSpec>> = {}
    for (const key of LAYER_ORDER) {
      specs[key] = getLayerSpec(roomKey, key, fallbackRate)
    }
    specs.floor = getLayerSpec(roomKey, 'floor', fallbackRate)
    return specs
  }

  function handleProceedClick() {
    if (linkedBathrooms.length > 0 && includeAllFromEstimate) {
      const payloads: CalculatedBathroomPayload[] = linkedBathroomSummaries.map(
        (b) => ({
          roomId: b.spec.roomId,
          label: b.spec.roomName,
          state: b.state,
          calc: b.calc,
          layerSpecs: buildFullLayerSpecs(
            getRoomKey(b.spec.roomId),
            b.state.boxRate,
          ),
        }),
      )
      onProceedToBilling(payloads, otherRoomsCount > 0)
      return
    }

    onProceedToBilling(
      [
        {
          roomId: activeLinkedRoom?.roomId,
          label: activeLinkedRoom?.roomName || 'Bathroom',
          state,
          calc,
          layerSpecs: buildFullLayerSpecs(
            getRoomKey(activeLinkedRoom?.roomId),
            state.boxRate,
          ),
        },
      ],
      false,
    )
  }

  function showToast(msg: string) {
    setToastMsg(msg)
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? '' : cur))
    }, 2400)
  }

  function handleRowsChange(newCount: number) {
    setState((prev) => ({
      ...prev,
      totalRows: newCount,
      rowTypes: resizeRowTypes(prev.rowTypes, prev.activePreset, newCount),
    }))
  }

  function handleSelectPreset(preset: Exclude<ConceptPresetKey, 'custom'>) {
    setState((prev) => ({
      ...prev,
      activePreset: preset,
      rowTypes: buildPresetRowTypes(preset, prev.totalRows),
    }))
  }

  function handleRowLayerClick(rowNumber: number, layerKey: TileLayerKey) {
    setState((prev) => {
      const nextRows = [...prev.rowTypes]
      nextRows[rowNumber - 1] = layerKey
      return {
        ...prev,
        activePreset: 'custom',
        rowTypes: nextRows,
      }
    })
  }

  function handleBoxRateChange(raw: string) {
    const clean = sanitizeDecimal(raw)
    if (clean === null) return
    setState((prev) => ({
      ...prev,
      boxRate: clean,
    }))
  }

  async function handleCopyWhatsApp() {
    const text = buildWhatsAppQuoteText(state, calc)
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text)
      } else {
        const ta = document.createElement('textarea')
        ta.value = text
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      }
      showToast('WhatsApp quote copied!')
    } catch {
      showToast('Unable to copy automatically')
    }
  }

  function handleConfirmReset() {
    setState(
      activeLinkedRoom
        ? buildLinkedInitialState(activeLinkedRoom)
        : createDefaultBathroomState(),
    )
    setResetModalOpen(false)
    showToast('Bathroom calculator reset')
  }

  const doorWNum = Number(state.doorWidth) || 0
  const doorHNum = Number(state.doorHeight) || 0
  const perimeterNum = calc.perimeter.toNumber()
  const floorLenNum = Number(state.floorLength) || 0
  const floorBrNum = Number(state.floorBreadth) || 0

  const mobileParts: string[] = []
  for (const key of LAYER_ORDER) {
    const cat = calc.categoryStats[key]
    if (cat.rows.length > 0) {
      mobileParts.push(`${TILE_LAYERS[key].shortLabel}: ${cat.boxesNeeded}`)
    }
  }
  if (calc.floorResult) {
    mobileParts.push(`Floor: ${calc.floorResult.boxesNeeded}`)
  }

  // Row numbers top-to-bottom for builder & preview
  const rowsTopToBottom = Array.from(
    { length: state.totalRows },
    (_, i) => state.totalRows - i,
  )

  return (
    <>
      <div className={`bath-toast ${toastMsg ? 'show' : ''}`}>{toastMsg}</div>

      {resetModalOpen && (
        <div className="bath-modal-backdrop">
          <div className="bath-modal-box">
            <h3 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0 }}>
              Reset Bathroom Calculator?
            </h3>
            <p
              style={{
                fontSize: '0.84rem',
                color: 'var(--ink-muted)',
                marginTop: 6,
              }}
            >
              This will restore default bathroom dimensions (7×5 ft, 7 rows,
              2.5×7 ft door) and clear all box rates.
            </p>
            <div className="bath-modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setResetModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="bath-btn-reset"
                onClick={handleConfirmReset}
              >
                Reset Now
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="no-print">
        {linkedBathrooms.length > 0 && !bannerDismissed && (
          <div className="bath-carry-banner" role="status">
            <div style={{ flex: 1 }}>
              <strong>
                {linkedBathrooms.length > 1
                  ? `${linkedBathrooms.length} Bathrooms Loaded from Room & Size Estimate`
                  : `Loaded "${linkedBathrooms[0].roomName}" (${linkedBathrooms[0].lengthFt} × ${linkedBathrooms[0].breadthFt} ft) from Room & Size Estimate`}
              </strong>

              {linkedBathrooms.length > 1 && (
                <div
                  className="bath-switcher-pills"
                  role="tablist"
                  aria-label="Select bathroom to calculate"
                >
                  {linkedBathroomSummaries.map((item) => {
                    const isActive =
                      activeLinkedRoom?.roomId === item.spec.roomId
                    return (
                      <button
                        key={item.spec.roomId}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        className={`bath-switcher-pill ${isActive ? 'active' : ''}`}
                        onClick={() => setActiveRoomId(item.spec.roomId)}
                      >
                        <strong>{item.spec.roomName}</strong>
                        <span className="mono">
                          ({item.spec.lengthFt}×{item.spec.breadthFt} ft ·{' '}
                          {item.calc.grandTotalBoxes} boxes)
                        </span>
                      </button>
                    )
                  })}
                </div>
              )}

              {(otherRoomsCount > 0 || linkedBathrooms.length > 1) && (
                <label className="bath-carry-check">
                  <input
                    type="checkbox"
                    checked={includeAllFromEstimate}
                    onChange={(e) =>
                      setIncludeAllFromEstimate(e.target.checked)
                    }
                  />
                  <span>
                    {linkedBathrooms.length > 1 && otherRoomsCount > 0
                      ? `Include all ${linkedBathrooms.length} bathrooms & ${otherRoomsCount} other ${otherRoomsCount === 1 ? 'room' : 'rooms'} when proceeding to Billing`
                      : linkedBathrooms.length > 1
                        ? `Include all ${linkedBathrooms.length} bathrooms (${totalAllBathBoxes} boxes total) when proceeding to Billing`
                        : `Include ${otherRoomsCount} other ${otherRoomsCount === 1 ? 'room' : 'rooms'} from Room Estimate when proceeding to Billing`}
                  </span>
                </label>
              )}
            </div>
            <button
              type="button"
              className="btn-icon"
              aria-label="Hide room estimate banner"
              onClick={() => setBannerDismissed(true)}
            >
              <X size={16} />
            </button>
          </div>
        )}

        {/* Sub-toolbar for Bathroom actions */}
        <div className="bath-subbar">
          <div>
            <strong style={{ fontSize: '0.96rem' }}>
              {activeLinkedRoom
                ? `Bathroom Concept — ${activeLinkedRoom.roomName} (${activeLinkedRoom.lengthFt}×${activeLinkedRoom.breadthFt} ft)`
                : 'Bathroom Concept Tiles Calculator'}
            </strong>
            <span
              style={{
                display: 'block',
                fontSize: '0.78rem',
                color: 'var(--ink-muted)',
              }}
            >
              1×1.5 ft (12×18″ / 300×450mm) • Dark, Design, Light & Top Layers
            </span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="bath-btn-reset"
              onClick={() => setResetModalOpen(true)}
            >
              <RotateCcw size={14} />
              Reset
            </button>
            <button
              type="button"
              className="btn btn-proceed mobile-full-btn"
              disabled={
                linkedBathrooms.length > 0 && includeAllFromEstimate
                  ? totalAllBathBoxes === 0
                  : calc.grandTotalBoxes === 0
              }
              onClick={handleProceedClick}
            >
              {linkedBathrooms.length > 0 &&
              includeAllFromEstimate &&
              (otherRoomsCount > 0 || linkedBathrooms.length > 1)
                ? otherRoomsCount > 0
                  ? `Proceed to Billing (All Rooms + ${linkedBathrooms.length} ${linkedBathrooms.length === 1 ? 'Bath' : 'Baths'})`
                  : `Proceed to Billing (All ${linkedBathrooms.length} Bathrooms)`
                : 'Proceed to Billing'}
              <ArrowRight size={15} />
            </button>
          </div>
        </div>

        <div className="bath-container">
          {/* LEFT COLUMN */}
          <div className="bath-stack">
            {/* STEP 1 */}
            <section className="bath-card">
              <div className="bath-card-header">
                <div className="bath-card-title">
                  <span className="bath-step-badge">Step 1</span>
                  <span>Bathroom Size, Height & Door Deduction</span>
                </div>
                <div className="bath-segmented" role="tablist">
                  <button
                    type="button"
                    className={state.inputMode === 'rect' ? 'active' : ''}
                    onClick={() =>
                      setState((s) => ({ ...s, inputMode: 'rect' }))
                    }
                  >
                    L × B Box
                  </button>
                  <button
                    type="button"
                    className={state.inputMode === 'walls' ? 'active' : ''}
                    onClick={() =>
                      setState((s) => ({ ...s, inputMode: 'walls' }))
                    }
                  >
                    4 Walls
                  </button>
                </div>
              </div>

              {state.inputMode === 'rect' ? (
                <div className="bath-grid-3">
                  <div className="bath-field">
                    <label htmlFor="bathLength">Length (ft)</label>
                    <div className="bath-input-wrap">
                      <input
                        id="bathLength"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        value={state.length}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean === null) return
                          setState((s) => ({
                            ...s,
                            length: clean,
                            floorLength: s.floorManuallyEdited
                              ? s.floorLength
                              : clean,
                          }))
                        }}
                      />
                      <span className="bath-input-unit">ft</span>
                    </div>
                  </div>
                  <div className="bath-field">
                    <label htmlFor="bathBreadth">Breadth / Width (ft)</label>
                    <div className="bath-input-wrap">
                      <input
                        id="bathBreadth"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        value={state.breadth}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean === null) return
                          setState((s) => ({
                            ...s,
                            breadth: clean,
                            floorBreadth: s.floorManuallyEdited
                              ? s.floorBreadth
                              : clean,
                          }))
                        }}
                      />
                      <span className="bath-input-unit">ft</span>
                    </div>
                  </div>
                  <div className="bath-field">
                    <label htmlFor="totalRowsSelect">Wall Height (Rows)</label>
                    <div className="bath-input-wrap">
                      <select
                        id="totalRowsSelect"
                        value={state.totalRows}
                        onChange={(e) =>
                          handleRowsChange(Number(e.target.value) || 7)
                        }
                      >
                        {[5, 6, 7, 8, 9, 10].map((n) => (
                          <option key={n} value={n}>
                            {n} ft ({n} Lines)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              ) : (
                <div>
                  <div className="bath-grid-4" style={{ marginBottom: 10 }}>
                    {([0, 1, 2, 3] as const).map((idx) => (
                      <div key={idx} className="bath-field">
                        <label htmlFor={`wall-${idx + 1}`}>
                          Wall {idx + 1} (ft)
                        </label>
                        <div className="bath-input-wrap">
                          <input
                            id={`wall-${idx + 1}`}
                            type="text"
                            inputMode="decimal"
                            className="mono"
                            value={state.walls[idx]}
                            onChange={(e) => {
                              const clean = sanitizeDecimal(e.target.value)
                              if (clean === null) return
                              setState((s) => {
                                const next: [string, string, string, string] = [
                                  ...s.walls,
                                ]
                                next[idx] = clean
                                return { ...s, walls: next }
                              })
                            }}
                          />
                          <span className="bath-input-unit">ft</span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="bath-field" style={{ maxWidth: 200 }}>
                    <label htmlFor="totalRowsSelectWalls">
                      Wall Height (Rows)
                    </label>
                    <div className="bath-input-wrap">
                      <select
                        id="totalRowsSelectWalls"
                        value={state.totalRows}
                        onChange={(e) =>
                          handleRowsChange(Number(e.target.value) || 7)
                        }
                      >
                        {[5, 6, 7, 8, 9, 10].map((n) => (
                          <option key={n} value={n}>
                            {n} ft ({n} Lines)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              <div className="bath-info-pill-bar">
                <span>
                  Running Perimeter:{' '}
                  <strong className="mono">
                    {formatBathDecimal(calc.perimeter)} ft
                  </strong>{' '}
                  ({formatBathDecimal(calc.fullTilesPerRow)} tiles/row full)
                </span>
                <span>
                  Gross Wall Area:{' '}
                  <strong className="mono">
                    {formatBathDecimal(calc.grossWallArea)} sq.ft
                  </strong>
                </span>
              </div>

              <div className="bath-divider" />

              <div className="bath-sub-heading">
                <span>Door & Window Deduction</span>
                <span style={{ color: 'var(--accent)', fontWeight: 700 }}>
                  {doorWNum > 0 && doorHNum > 0
                    ? `Cuts ${formatBathDecimal(calc.totalDoorDeductedArea.div(Math.max(1, calc.doorRowsCovered)))} ft from ${calc.doorRowsCovered} ${calc.doorRowsCovered === 1 ? 'row' : 'rows'}`
                    : 'No door deduction'}
                </span>
              </div>

              <div className="bath-grid-4">
                <div className="bath-field">
                  <label htmlFor="doorWidth">Door Width</label>
                  <div className="bath-input-wrap">
                    <input
                      id="doorWidth"
                      type="text"
                      inputMode="decimal"
                      className="mono"
                      value={state.doorWidth}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null)
                          setState((s) => ({ ...s, doorWidth: clean }))
                      }}
                    />
                    <span className="bath-input-unit">ft</span>
                  </div>
                </div>
                <div className="bath-field">
                  <label htmlFor="doorHeight">Door Height</label>
                  <div className="bath-input-wrap">
                    <input
                      id="doorHeight"
                      type="text"
                      inputMode="decimal"
                      className="mono"
                      value={state.doorHeight}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null)
                          setState((s) => ({ ...s, doorHeight: clean }))
                      }}
                    />
                    <span className="bath-input-unit">ft</span>
                  </div>
                </div>
                <div className="bath-field">
                  <label htmlFor="winWidth">Window Width</label>
                  <div className="bath-input-wrap">
                    <input
                      id="winWidth"
                      type="text"
                      inputMode="decimal"
                      className="mono"
                      value={state.winWidth}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null)
                          setState((s) => ({ ...s, winWidth: clean }))
                      }}
                    />
                    <span className="bath-input-unit">ft</span>
                  </div>
                </div>
                <div className="bath-field">
                  <label htmlFor="winHeight">Window Height</label>
                  <div className="bath-input-wrap">
                    <input
                      id="winHeight"
                      type="text"
                      inputMode="decimal"
                      className="mono"
                      value={state.winHeight}
                      onChange={(e) => {
                        const clean = sanitizeDecimal(e.target.value)
                        if (clean !== null)
                          setState((s) => ({ ...s, winHeight: clean }))
                      }}
                    />
                    <span className="bath-input-unit">ft</span>
                  </div>
                </div>
              </div>

              <div className="bath-math-note">
                {doorWNum > 0 && doorHNum > 0 ? (
                  <>
                    <strong>Row-by-Row Door Math:</strong> Running wall width is{' '}
                    <strong>{formatBathDecimal(calc.perimeter)} ft</strong> (
                    {formatBathDecimal(calc.fullTilesPerRow)} tiles/row). A{' '}
                    <strong>
                      {state.doorWidth} × {state.doorHeight} ft
                    </strong>{' '}
                    door cuts through{' '}
                    <strong>
                      {calc.doorRowsCovered}{' '}
                      {calc.doorRowsCovered === 1 ? 'row' : 'rows'}
                    </strong>{' '}
                    (Rows 1–{calc.doorRowsCovered}), deducting{' '}
                    <strong>
                      {formatBathDecimal(calc.totalDoorDeductedArea)} sq.ft
                    </strong>{' '}
                    (
                    {formatBathDecimal(
                      calc.totalDoorDeductedArea.div(WALL_TILE_SQFT),
                    )}{' '}
                    tiles) accurately across those layers.
                  </>
                ) : (
                  <>
                    <strong>Full Wall Math:</strong> Running wall width is{' '}
                    <strong>{formatBathDecimal(calc.perimeter)} ft</strong> ={' '}
                    <strong>
                      {formatBathDecimal(calc.fullTilesPerRow)} tiles
                    </strong>{' '}
                    per horizontal row (1 ft height each).
                  </>
                )}
              </div>
            </section>

            {/* STEP 2 */}
            <section className="bath-card">
              <div className="bath-card-header">
                <div className="bath-card-title">
                  <span className="bath-step-badge">Step 2</span>
                  <span>Concept Layers (Dark, Design, Light & Top)</span>
                </div>
                <div className="bath-segmented">
                  <button
                    type="button"
                    className={state.wallPcsPerBox === 6 ? 'active' : ''}
                    onClick={() =>
                      setState((s) => ({ ...s, wallPcsPerBox: 6 }))
                    }
                  >
                    6 Pcs / Box (9 sq.ft)
                  </button>
                  <button
                    type="button"
                    className={state.wallPcsPerBox === 5 ? 'active' : ''}
                    onClick={() =>
                      setState((s) => ({ ...s, wallPcsPerBox: 5 }))
                    }
                  >
                    5 Pcs / Box (7.5 sq.ft)
                  </button>
                </div>
              </div>

              <div className="bath-preset-grid">
                <button
                  type="button"
                  className={`bath-preset-card ${state.activePreset === 'classic3' ? 'active' : ''}`}
                  onClick={() => handleSelectPreset('classic3')}
                >
                  <span className="p-title">Classic 3-Design</span>
                  <span className="p-desc">
                    2 Dark + 1 Design (HL) + 4 Light
                  </span>
                </button>
                <button
                  type="button"
                  className={`bath-preset-card ${state.activePreset === 'concept4' ? 'active' : ''}`}
                  onClick={() => handleSelectPreset('concept4')}
                >
                  <span className="p-title">4-Design w/ Top</span>
                  <span className="p-desc">
                    2 Dark + 1 Design + 3 Light + 1 Top
                  </span>
                </button>
                <button
                  type="button"
                  className={`bath-preset-card ${state.activePreset === 'simple2' ? 'active' : ''}`}
                  onClick={() => handleSelectPreset('simple2')}
                >
                  <span className="p-title">2-Design Simple</span>
                  <span className="p-desc">
                    2 Dark (Bottom) + 5 Light (Upper)
                  </span>
                </button>
              </div>

              <div className="bath-wall-builder-layout">
                <div>
                  <div className="bath-sub-heading">
                    <span>Assign Each Row (Top to Bottom)</span>
                    <span>Tap to switch</span>
                  </div>
                  <div className="bath-row-stack">
                    {rowsTopToBottom.map((r) => {
                      const currentType = state.rowTypes[r - 1] ?? 'light'
                      const posHint =
                        r === 1
                          ? 'Bottom'
                          : r === state.totalRows
                            ? 'Top'
                            : `${r - 1}–${r} ft`
                      return (
                        <div key={r} className="bath-layer-row">
                          <div className="bath-row-label">
                            Row {r}
                            <span>{posHint}</span>
                          </div>
                          <div className="bath-type-pills">
                            {LAYER_ORDER.map((tKey) => {
                              const info = TILE_LAYERS[tKey]
                              return (
                                <button
                                  key={tKey}
                                  type="button"
                                  className={`bath-type-pill ${
                                    currentType === tKey
                                      ? info.pillActiveClass
                                      : ''
                                  }`}
                                  onClick={() => handleRowLayerClick(r, tKey)}
                                >
                                  {info.shortLabel}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>

                <div className="bath-preview-box">
                  <div className="bath-preview-title">Live Wall Elevation</div>
                  <div className="bath-wall-canvas">
                    {rowsTopToBottom.map((r) => {
                      const typeKey = state.rowTypes[r - 1] ?? 'light'
                      const info = TILE_LAYERS[typeKey]
                      return (
                        <div
                          key={r}
                          className={`bath-wall-visual-row ${info.visualClass}`}
                        >
                          R{r} • {info.shortLabel}
                        </div>
                      )
                    })}
                    {doorWNum > 0 && doorHNum > 0 && perimeterNum > 0 && (
                      <div
                        className="bath-door-cutout"
                        style={{
                          width: `${Math.min(
                            55,
                            Math.max(18, (doorWNum / perimeterNum) * 100 * 1.45),
                          )}%`,
                          height: `${Math.min(
                            100,
                            (doorHNum / state.totalRows) * 100,
                          )}%`,
                        }}
                      >
                        <div className="bath-door-knob" />
                        <span>
                          DOOR
                          <br />
                          {state.doorWidth}×{state.doorHeight}ft
                        </span>
                      </div>
                    )}
                  </div>
                  <div
                    style={{
                      marginTop: 8,
                      fontSize: '0.7rem',
                      color: 'var(--ink-subtle)',
                      textAlign: 'center',
                    }}
                  >
                    Bottom = Row 1 (Floor level) • Top = Row {state.totalRows}
                  </div>
                </div>
              </div>

              <div className="bath-divider" />

              <div className="bath-wastage-bar">
                <div>
                  <div style={{ fontSize: '0.8rem', fontWeight: 800 }}>
                    Cutting & Breakage Wastage
                  </div>
                  <div
                    style={{ fontSize: '0.72rem', color: 'var(--ink-subtle)' }}
                  >
                    Recommended 5%–10% for corner & pipe cuts
                  </div>
                </div>
                <div className="bath-wastage-pills">
                  {[0, 5, 10].map((pct) => (
                    <button
                      key={pct}
                      type="button"
                      className={`bath-w-pill ${state.wastagePercent === pct ? 'active' : ''}`}
                      onClick={() =>
                        setState((s) => ({ ...s, wastagePercent: pct }))
                      }
                    >
                      {pct === 0 ? '0% Exact' : `+${pct}%`}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* STEP 3 */}
            <section className="bath-card">
              <label className="bath-switch-row">
                <div>
                  <div
                    className="bath-card-title"
                    style={{ marginBottom: 2 }}
                  >
                    <span className="bath-step-badge">Step 3</span>
                    <span>Include Anti-Skid Floor Tiles (1×1 ft)</span>
                  </div>
                  <div
                    style={{ fontSize: '0.76rem', color: 'var(--ink-muted)' }}
                  >
                    Uses bathroom Length × Breadth ({state.floorLength || 0} ×{' '}
                    {state.floorBreadth || 0} ={' '}
                    {(floorLenNum * floorBrNum).toLocaleString('en-IN')} sq.ft)
                  </div>
                </div>
                <span className="bath-toggle-switch">
                  <input
                    type="checkbox"
                    checked={state.includeFloor}
                    onChange={(e) =>
                      setState((s) => ({
                        ...s,
                        includeFloor: e.target.checked,
                      }))
                    }
                  />
                  <span className="bath-slider" />
                </span>
              </label>

              {state.includeFloor && (
                <div
                  style={{
                    marginTop: 14,
                    paddingTop: 14,
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  <div className="bath-grid-3">
                    <div className="bath-field">
                      <label htmlFor="floorLength">Floor Length</label>
                      <div className="bath-input-wrap">
                        <input
                          id="floorLength"
                          type="text"
                          inputMode="decimal"
                          className="mono"
                          value={state.floorLength}
                          onChange={(e) => {
                            const clean = sanitizeDecimal(e.target.value)
                            if (clean !== null) {
                              setState((s) => ({
                                ...s,
                                floorManuallyEdited: true,
                                floorLength: clean,
                              }))
                            }
                          }}
                        />
                        <span className="bath-input-unit">ft</span>
                      </div>
                    </div>
                    <div className="bath-field">
                      <label htmlFor="floorBreadth">Floor Breadth</label>
                      <div className="bath-input-wrap">
                        <input
                          id="floorBreadth"
                          type="text"
                          inputMode="decimal"
                          className="mono"
                          value={state.floorBreadth}
                          onChange={(e) => {
                            const clean = sanitizeDecimal(e.target.value)
                            if (clean !== null) {
                              setState((s) => ({
                                ...s,
                                floorManuallyEdited: true,
                                floorBreadth: clean,
                              }))
                            }
                          }}
                        />
                        <span className="bath-input-unit">ft</span>
                      </div>
                    </div>
                    <div className="bath-field">
                      <label htmlFor="floorPcsPerBox">
                        Pcs / Box (1×1 ft)
                      </label>
                      <div className="bath-input-wrap">
                        <select
                          id="floorPcsPerBox"
                          value={state.floorPcsPerBox}
                          onChange={(e) =>
                            setState((s) => ({
                              ...s,
                              floorPcsPerBox: (Number(e.target.value) || 8) as
                                | 8
                                | 9
                                | 10,
                            }))
                          }
                        >
                          <option value={8}>8 Pcs (8 sq.ft)</option>
                          <option value={9}>9 Pcs (9 sq.ft)</option>
                          <option value={10}>10 Pcs (10 sq.ft)</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN */}
          <aside className="bath-sticky-results">
            <div className="bath-hero-summary">
              <div className="bath-hero-top">
                <div>
                  <div className="bath-hero-label">Total Boxes Required</div>
                  <div className="bath-hero-boxes">
                    <span className="mono">{calc.grandTotalBoxes}</span>{' '}
                    <span className="unit">Boxes</span>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <span className="bath-wall-floor-pill">
                    {calc.floorResult
                      ? `${calc.totalWallBoxes} Wall + ${calc.floorResult.boxesNeeded} Floor`
                      : `${calc.totalWallBoxes} Wall Boxes`}
                  </span>
                  <div
                    style={{
                      fontSize: '0.74rem',
                      color: '#d6d3d1',
                      marginTop: 6,
                    }}
                  >
                    Net Area:{' '}
                    <strong className="mono" style={{ color: '#fff' }}>
                      {formatBathDecimal(calc.grandTotalArea)} sq.ft
                    </strong>
                  </div>
                </div>
              </div>

              <div className="bath-hero-stats">
                <div className="bath-stat-chip">
                  <span className="s-lbl">Net Wall Area</span>
                  <span className="s-val mono">
                    {formatBathDecimal(calc.totalNetWallArea)} sq.ft
                  </span>
                </div>
                <div className="bath-stat-chip">
                  <span className="s-lbl">Deductions</span>
                  <span className="s-val mono">
                    -{formatBathDecimal(calc.totalDeduction)} sq.ft
                  </span>
                </div>
                <div className="bath-stat-chip">
                  <span className="s-lbl">Total Pieces</span>
                  <span className="s-val mono">{calc.grandTotalPieces} pcs</span>
                </div>
              </div>
            </div>

            <div className="bath-category-list">
              {LAYER_ORDER.map((key) => {
                const cat = calc.categoryStats[key]
                const info = TILE_LAYERS[key]
                if (cat.rows.length === 0) return null
                const spec = getLayerSpec(
                  getRoomKey(activeLinkedRoom?.roomId),
                  key,
                  state.boxRate,
                )
                return (
                  <div key={key} className="bath-cat-card">
                    <div className="bath-cat-top">
                      <div className="bath-cat-identity">
                        <div
                          className="bath-swatch-dot"
                          style={{ background: info.swatchBg }}
                        />
                        <div>
                          <div className="bath-cat-name">{info.label}</div>
                          <div className="bath-cat-rows-tag">
                            {formatRowRanges(cat.rows)}
                          </div>
                        </div>
                      </div>
                      <div className="bath-cat-box-badge">
                        <div className="bath-cat-box-num mono">
                          {cat.boxesNeeded}
                        </div>
                        <div className="bath-cat-box-lbl">
                          {cat.boxesNeeded === 1 ? 'Box' : 'Boxes'}
                        </div>
                      </div>
                    </div>

                    <div className="bath-cat-metrics">
                      <div>
                        <span>Net Area</span>
                        <strong className="mono">
                          {formatBathDecimal(cat.netArea)} sq.ft
                        </strong>
                      </div>
                      <div>
                        <span>Tiles Needed</span>
                        <strong className="mono">
                          {cat.wholeTilesNeeded} pcs
                        </strong>
                      </div>
                      <div>
                        <span>Supplied / Spare</span>
                        <strong className="mono">
                          {cat.piecesSupplied} pcs (+{cat.sparePieces})
                        </strong>
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 8,
                        marginTop: 10,
                        paddingTop: 10,
                        borderTop: '1px solid var(--border)',
                      }}
                    >
                      <div>
                        <label
                          className="field-label"
                          htmlFor={`bath-layer-size-${key}`}
                        >
                          Tile Size
                        </label>
                        <select
                          id={`bath-layer-size-${key}`}
                          value={spec.tileSize}
                          onChange={(e) =>
                            updateActiveLayerSpec(key, {
                              tileSize: e.target.value,
                            })
                          }
                        >
                          {STANDARD_TILE_SIZES.map((sz) => (
                            <option key={sz} value={sz}>
                              {sz}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          className="field-label"
                          htmlFor={`bath-layer-rate-${key}`}
                        >
                          Rate / Box (₹)
                        </label>
                        <input
                          id={`bath-layer-rate-${key}`}
                          type="text"
                          inputMode="decimal"
                          className="mono"
                          placeholder={state.boxRate || '0'}
                          value={spec.boxRate}
                          onChange={(e) => {
                            const clean = sanitizeDecimal(e.target.value)
                            if (clean !== null) {
                              updateActiveLayerSpec(key, { boxRate: clean })
                            }
                          }}
                        />
                      </div>
                    </div>
                  </div>
                )
              })}

              {calc.floorResult && (() => {
                const floorSpec = getLayerSpec(
                  getRoomKey(activeLinkedRoom?.roomId),
                  'floor',
                  state.boxRate,
                )
                return (
                <div
                  className="bath-cat-card"
                  style={{ borderColor: 'var(--accent)' }}
                >
                  <div className="bath-cat-top">
                    <div className="bath-cat-identity">
                      <div
                        className="bath-swatch-dot"
                        style={{
                          background:
                            'linear-gradient(135deg, #64748b, #334155)',
                        }}
                      />
                      <div>
                        <div className="bath-cat-name">
                          Anti-Skid Floor ({floorSpec.tileSize})
                        </div>
                        <div className="bath-cat-rows-tag">
                          {state.floorLength || 0}×{state.floorBreadth || 0} ft
                          • {calc.floorResult.pcsPerBox} pcs/box
                        </div>
                      </div>
                    </div>
                    <div className="bath-cat-box-badge">
                      <div className="bath-cat-box-num mono">
                        {calc.floorResult.boxesNeeded}
                      </div>
                      <div className="bath-cat-box-lbl">
                        {calc.floorResult.boxesNeeded === 1 ? 'Box' : 'Boxes'}
                      </div>
                    </div>
                  </div>

                  <div className="bath-cat-metrics">
                    <div>
                      <span>Floor Area</span>
                      <strong className="mono">
                        {formatBathDecimal(calc.floorResult.netArea)} sq.ft
                      </strong>
                    </div>
                    <div>
                      <span>Tiles Needed</span>
                      <strong className="mono">
                        {calc.floorResult.wholeTilesNeeded} pcs
                      </strong>
                    </div>
                    <div>
                      <span>Supplied / Spare</span>
                      <strong className="mono">
                        {calc.floorResult.piecesSupplied} pcs (+
                        {calc.floorResult.sparePieces})
                      </strong>
                    </div>
                  </div>

                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gap: 8,
                      marginTop: 10,
                      paddingTop: 10,
                      borderTop: '1px solid var(--border)',
                    }}
                  >
                    <div>
                      <label
                        className="field-label"
                        htmlFor="bath-layer-size-floor"
                      >
                        Floor Tile Size
                      </label>
                      <select
                        id="bath-layer-size-floor"
                        value={floorSpec.tileSize}
                        onChange={(e) =>
                          updateActiveLayerSpec('floor', {
                            tileSize: e.target.value,
                          })
                        }
                      >
                        {STANDARD_TILE_SIZES.map((sz) => (
                          <option key={sz} value={sz}>
                            {sz}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        className="field-label"
                        htmlFor="bath-layer-rate-floor"
                      >
                        Floor Rate / Box (₹)
                      </label>
                      <input
                        id="bath-layer-rate-floor"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        placeholder={state.boxRate || '0'}
                        value={floorSpec.boxRate}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) {
                            updateActiveLayerSpec('floor', { boxRate: clean })
                          }
                        }}
                      />
                    </div>
                  </div>
                </div>
                )
              })()}
            </div>

            <div className="bath-quote-footer">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  marginBottom: calc.hasAnyRate ? 12 : 14,
                  paddingBottom: calc.hasAnyRate ? 12 : 0,
                  borderBottom: calc.hasAnyRate
                    ? '1px solid var(--border)'
                    : 'none',
                }}
              >
                <div>
                  <label
                    htmlFor="bath-single-rate"
                    style={{
                      display: 'block',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      color: 'var(--ink)',
                    }}
                  >
                    Price per Box (₹)
                  </label>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      color: 'var(--ink-subtle)',
                    }}
                  >
                    Same rate for all {calc.grandTotalBoxes}{' '}
                    {calc.grandTotalBoxes === 1 ? 'box' : 'boxes'}
                  </span>
                </div>
                <div className="price-input-wrap" style={{ marginLeft: 0 }}>
                  <span className="price-prefix">₹</span>
                  <input
                    id="bath-single-rate"
                    type="text"
                    inputMode="decimal"
                    placeholder="0"
                    aria-label="Price per box in rupees"
                    value={state.boxRate}
                    onChange={(e) => handleBoxRateChange(e.target.value)}
                  />
                </div>
              </div>

              {(() => {
                const rKey = getRoomKey(activeLinkedRoom?.roomId)
                let perLayerTotal = new Decimal(0)
                let hasAnyLayerRate = false
                for (const key of LAYER_ORDER) {
                  const cat = calc.categoryStats[key]
                  if (cat.rows.length === 0 || cat.boxesNeeded <= 0) continue
                  const rStr = getLayerSpec(rKey, key, state.boxRate).boxRate
                  const rDec = parseNonNegativeDecimal(rStr || state.boxRate)
                  if (rDec.gt(0)) hasAnyLayerRate = true
                  perLayerTotal = perLayerTotal.plus(rDec.times(cat.boxesNeeded))
                }
                if (calc.floorResult && calc.floorResult.boxesNeeded > 0) {
                  const fStr = getLayerSpec(rKey, 'floor', state.boxRate).boxRate
                  const fDec = parseNonNegativeDecimal(fStr || state.boxRate)
                  if (fDec.gt(0)) hasAnyLayerRate = true
                  perLayerTotal = perLayerTotal.plus(
                    fDec.times(calc.floorResult.boxesNeeded),
                  )
                }
                if (!hasAnyLayerRate) return null
                return (
                <div className="bath-grand-price-bar">
                  <div>
                    <div
                      style={{
                        fontSize: '0.76rem',
                        fontWeight: 800,
                        textTransform: 'uppercase',
                        color: 'var(--ink-muted)',
                      }}
                    >
                      Estimated Total Quote
                    </div>
                    <div
                      style={{
                        fontSize: '0.72rem',
                        color: 'var(--ink-subtle)',
                      }}
                    >
                      {calc.grandTotalBoxes} boxes (per-layer rates applied)
                    </div>
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: '1.4rem',
                      fontWeight: 800,
                      color: 'var(--accent-hover)',
                    }}
                  >
                    {formatINRExactTwoDecimals(perLayerTotal)}
                  </div>
                </div>
                )
              })()}

              <button
                type="button"
                className="bath-btn-whatsapp"
                onClick={handleCopyWhatsApp}
              >
                <Copy size={17} />
                Copy WhatsApp Quote Summary
              </button>
              <button
                type="button"
                className="btn btn-proceed mobile-full-btn"
                style={{ width: '100%', marginTop: 10 }}
                disabled={
                  linkedBathrooms.length > 0 && includeAllFromEstimate
                    ? totalAllBathBoxes === 0
                    : calc.grandTotalBoxes === 0
                }
                onClick={handleProceedClick}
              >
                {linkedBathrooms.length > 0 &&
                includeAllFromEstimate &&
                (otherRoomsCount > 0 || linkedBathrooms.length > 1)
                  ? otherRoomsCount > 0
                    ? `Proceed to Billing (All Rooms + ${totalAllBathBoxes} Bath Boxes)`
                    : `Proceed to Billing (All ${linkedBathrooms.length} Baths · ${totalAllBathBoxes} Boxes)`
                  : `Proceed to Billing (${calc.grandTotalBoxes} Boxes)`}
                <ArrowRight size={16} />
              </button>
            </div>
          </aside>
        </div>

        {/* Sticky Mobile Bottom Bar */}
        <div className="bath-mobile-sticky-bar">
          <div>
            <div style={{ fontSize: '1.1rem', fontWeight: 800 }}>
              <span className="mono">{calc.grandTotalBoxes}</span>{' '}
              <span
                style={{
                  fontSize: '0.75rem',
                  fontWeight: 700,
                  color: '#fbbf24',
                }}
              >
                TOTAL BOXES
              </span>
            </div>
            <div style={{ fontSize: '0.72rem', color: '#d6d3d1' }}>
              {mobileParts.join(' • ')}
            </div>
          </div>
          <button
            type="button"
            className="bath-btn-mobile-copy"
            onClick={handleCopyWhatsApp}
          >
            Copy Quote
          </button>
        </div>
      </div>
    </>
  )
}
