import Decimal from 'decimal.js'
import { formatINR, parseNonNegativeDecimal } from './tileCalculator'

export type BathroomInputMode = 'rect' | 'walls'
export type TileLayerKey = 'dark' | 'design' | 'light' | 'top'
export type ConceptPresetKey = 'classic3' | 'concept4' | 'simple2' | 'custom'

export const WALL_TILE_HEIGHT_FT = new Decimal(1)
export const WALL_TILE_WIDTH_FT = new Decimal('1.5')
export const WALL_TILE_SQFT = WALL_TILE_HEIGHT_FT.times(WALL_TILE_WIDTH_FT) // 1.5 sq.ft

export interface TileLayerMeta {
  key: TileLayerKey
  label: string
  shortLabel: string
  swatchBg: string
  visualClass: string
  pillActiveClass: string
}

export const TILE_LAYERS: Record<TileLayerKey, TileLayerMeta> = {
  dark: {
    key: 'dark',
    label: 'Dark (Bottom)',
    shortLabel: 'Dark',
    swatchBg: '#1e293b',
    visualClass: 'v-dark',
    pillActiveClass: 'active-dark',
  },
  design: {
    key: 'design',
    label: 'Design / Light 2 (HL)',
    shortLabel: 'Design',
    swatchBg: '#f59e0b',
    visualClass: 'v-design',
    pillActiveClass: 'active-design',
  },
  light: {
    key: 'light',
    label: 'Light 1 (Main)',
    shortLabel: 'Light',
    swatchBg: '#e0f2fe',
    visualClass: 'v-light',
    pillActiveClass: 'active-light',
  },
  top: {
    key: 'top',
    label: 'Top (Upper)',
    shortLabel: 'Top',
    swatchBg: '#ede9fe',
    visualClass: 'v-top',
    pillActiveClass: 'active-top',
  },
}

export const LAYER_ORDER: TileLayerKey[] = ['dark', 'design', 'light', 'top']

export interface BathroomState {
  inputMode: BathroomInputMode
  length: string
  breadth: string
  walls: [string, string, string, string]
  totalRows: number
  doorWidth: string
  doorHeight: string
  winWidth: string
  winHeight: string
  wallPcsPerBox: 6 | 5
  wastagePercent: number
  activePreset: ConceptPresetKey
  rowTypes: TileLayerKey[]
  includeFloor: boolean
  floorLength: string
  floorBreadth: string
  floorPcsPerBox: 8 | 9 | 10
  floorManuallyEdited: boolean
  /** Single ₹/box price applied to bathroom tiles */
  boxRate: string
}

export function createDefaultBathroomState(): BathroomState {
  return {
    inputMode: 'rect',
    length: '7',
    breadth: '5',
    walls: ['7', '5', '7', '5'],
    totalRows: 7,
    doorWidth: '2.5',
    doorHeight: '7',
    winWidth: '0',
    winHeight: '0',
    wallPcsPerBox: 6,
    wastagePercent: 0,
    activePreset: 'classic3',
    rowTypes: ['dark', 'dark', 'design', 'light', 'light', 'light', 'light'],
    includeFloor: false,
    floorLength: '7',
    floorBreadth: '5',
    floorPcsPerBox: 8,
    floorManuallyEdited: false,
    boxRate: '',
  }
}

export function createZeroBathroomState(): BathroomState {
  return {
    inputMode: 'rect',
    length: '0',
    breadth: '0',
    walls: ['0', '0', '0', '0'],
    totalRows: 7,
    doorWidth: '0',
    doorHeight: '0',
    winWidth: '0',
    winHeight: '0',
    wallPcsPerBox: 6,
    wastagePercent: 0,
    activePreset: 'classic3',
    rowTypes: ['dark', 'dark', 'design', 'light', 'light', 'light', 'light'],
    includeFloor: false,
    floorLength: '0',
    floorBreadth: '0',
    floorPcsPerBox: 8,
    floorManuallyEdited: false,
    boxRate: '',
  }
}

export function buildPresetRowTypes(
  presetKey: Exclude<ConceptPresetKey, 'custom'>,
  totalRows: number,
): TileLayerKey[] {
  const arr: TileLayerKey[] = []
  for (let r = 1; r <= totalRows; r++) {
    if (presetKey === 'classic3') {
      if (r <= 2 && totalRows >= 3) arr.push('dark')
      else if (r === 3 && totalRows >= 4) arr.push('design')
      else if (r === 1 && totalRows < 3) arr.push('dark')
      else arr.push('light')
    } else if (presetKey === 'concept4') {
      if (r <= 2 && totalRows >= 4) arr.push('dark')
      else if (r === 3 && totalRows >= 4) arr.push('design')
      else if (r === totalRows && totalRows >= 4) arr.push('top')
      else if (r === 1 && totalRows < 4) arr.push('dark')
      else arr.push('light')
    } else {
      if (r <= 2 && totalRows >= 3) arr.push('dark')
      else if (r === 1 && totalRows < 3) arr.push('dark')
      else arr.push('light')
    }
  }
  return arr
}

export function resizeRowTypes(
  currentRows: TileLayerKey[],
  activePreset: ConceptPresetKey,
  newCount: number,
): TileLayerKey[] {
  if (activePreset !== 'custom') {
    return buildPresetRowTypes(activePreset, newCount)
  }
  const next: TileLayerKey[] = []
  for (let i = 0; i < newCount; i++) {
    next.push(currentRows[i] ?? 'light')
  }
  return next
}

export interface CategoryCalculation {
  key: TileLayerKey
  rows: number[]
  netArea: Decimal
  exactTiles: Decimal
  tilesWithWastage: Decimal
  wholeTilesNeeded: number
  boxesNeeded: number
  piecesSupplied: number
  sparePieces: number
  billedArea: Decimal
}

export interface FloorCalculation {
  netArea: Decimal
  wholeTilesNeeded: number
  boxesNeeded: number
  piecesSupplied: number
  sparePieces: number
  pcsPerBox: number
}

export interface BathroomCalculation {
  perimeter: Decimal
  fullTilesPerRow: Decimal
  grossWallArea: Decimal
  totalDoorDeductedArea: Decimal
  totalWinDeductedArea: Decimal
  totalDeduction: Decimal
  doorRowsCovered: number
  totalNetWallArea: Decimal
  categoryStats: Record<TileLayerKey, CategoryCalculation>
  totalWallBoxes: number
  totalWallPiecesSupplied: number
  floorResult: FloorCalculation | null
  grandTotalBoxes: number
  grandTotalPieces: number
  grandTotalArea: Decimal
  boxRate: Decimal
  grandRupees: Decimal
  hasAnyRate: boolean
}

export function calculateBathroom(state: BathroomState): BathroomCalculation {
  const perimeter =
    state.inputMode === 'rect'
      ? parseNonNegativeDecimal(state.length)
          .plus(parseNonNegativeDecimal(state.breadth))
          .times(2)
      : state.walls.reduce(
          (sum, w) => sum.plus(parseNonNegativeDecimal(w)),
          new Decimal(0),
        )

  const totalRows = state.totalRows
  const doorW = parseNonNegativeDecimal(state.doorWidth)
  const doorH = parseNonNegativeDecimal(state.doorHeight)
  const winW = parseNonNegativeDecimal(state.winWidth)
  const winH = parseNonNegativeDecimal(state.winHeight)

  const winTopRow = new Decimal(Math.min(totalRows, Math.max(1, totalRows - 1)))
  const winBottomHeight = Decimal.max(0, winTopRow.minus(winH))

  const accumulators: Record<
    TileLayerKey,
    { rows: number[]; netArea: Decimal; exactTiles: Decimal }
  > = {
    dark: { rows: [], netArea: new Decimal(0), exactTiles: new Decimal(0) },
    design: { rows: [], netArea: new Decimal(0), exactTiles: new Decimal(0) },
    light: { rows: [], netArea: new Decimal(0), exactTiles: new Decimal(0) },
    top: { rows: [], netArea: new Decimal(0), exactTiles: new Decimal(0) },
  }

  const grossWallArea = perimeter.times(totalRows)
  let totalDoorDeductedArea = new Decimal(0)
  let totalWinDeductedArea = new Decimal(0)
  let doorRowsCovered = 0

  for (let r = 1; r <= totalRows; r++) {
    const typeKey: TileLayerKey = state.rowTypes[r - 1] ?? 'light'
    accumulators[typeKey].rows.push(r)

    // Door overlap in Row r (floor = 0 ft)
    const doorOverlapH = Decimal.max(0, Decimal.min(1, doorH.minus(r - 1)))
    if (doorOverlapH.gt(0) && doorW.gt(0)) {
      doorRowsCovered++
    }
    const rowDoorDeductWidth = doorW.times(doorOverlapH)

    // Window overlap in Row r
    let rowWinDeductWidth = new Decimal(0)
    if (winW.gt(0) && winH.gt(0)) {
      const rowStart = new Decimal(r - 1)
      const rowEnd = new Decimal(r)
      const overlapStart = Decimal.max(rowStart, winBottomHeight)
      const overlapEnd = Decimal.min(rowEnd, winTopRow)
      const winOverlapH = Decimal.max(0, overlapEnd.minus(overlapStart))
      rowWinDeductWidth = winW.times(winOverlapH)
    }

    const actualDoorWidth = Decimal.min(perimeter, rowDoorDeductWidth)
    const actualWinWidth = Decimal.min(
      Decimal.max(0, perimeter.minus(actualDoorWidth)),
      rowWinDeductWidth,
    )
    const effectiveRunningWidth = Decimal.max(
      0,
      perimeter.minus(actualDoorWidth).minus(actualWinWidth),
    )
    const rowNetArea = effectiveRunningWidth.times(WALL_TILE_HEIGHT_FT)
    const rowExactTiles = rowNetArea.div(WALL_TILE_SQFT)

    totalDoorDeductedArea = totalDoorDeductedArea.plus(
      actualDoorWidth.times(WALL_TILE_HEIGHT_FT),
    )
    totalWinDeductedArea = totalWinDeductedArea.plus(
      actualWinWidth.times(WALL_TILE_HEIGHT_FT),
    )

    accumulators[typeKey].netArea =
      accumulators[typeKey].netArea.plus(rowNetArea)
    accumulators[typeKey].exactTiles =
      accumulators[typeKey].exactTiles.plus(rowExactTiles)
  }

  const wastageMult = new Decimal(1).plus(
    new Decimal(state.wastagePercent).div(100),
  )
  const wallPcsPerBox = state.wallPcsPerBox
  const wallBoxSqft = WALL_TILE_SQFT.times(wallPcsPerBox)

  let totalWallBoxes = 0
  let totalWallPiecesSupplied = 0
  let totalNetWallArea = new Decimal(0)

  const categoryStats = {} as Record<TileLayerKey, CategoryCalculation>

  for (const key of LAYER_ORDER) {
    const acc = accumulators[key]
    totalNetWallArea = totalNetWallArea.plus(acc.netArea)

    const tilesWithWastage = acc.exactTiles.times(wastageMult)
    const wholeTilesNeeded = tilesWithWastage.gt(0)
      ? tilesWithWastage.ceil().toNumber()
      : 0
    const boxesNeeded =
      wholeTilesNeeded > 0 ? Math.ceil(wholeTilesNeeded / wallPcsPerBox) : 0
    const piecesSupplied = boxesNeeded * wallPcsPerBox
    const sparePieces = piecesSupplied - wholeTilesNeeded
    const billedArea = wallBoxSqft.times(boxesNeeded)

    categoryStats[key] = {
      key,
      rows: acc.rows,
      netArea: acc.netArea,
      exactTiles: acc.exactTiles,
      tilesWithWastage,
      wholeTilesNeeded,
      boxesNeeded,
      piecesSupplied,
      sparePieces,
      billedArea,
    }

    totalWallBoxes += boxesNeeded
    totalWallPiecesSupplied += piecesSupplied
  }

  let floorResult: FloorCalculation | null = null
  if (state.includeFloor) {
    const fl = parseNonNegativeDecimal(state.floorLength)
    const fb = parseNonNegativeDecimal(state.floorBreadth)
    const netFloorArea = fl.times(fb)
    const floorAreaWastage = netFloorArea.times(wastageMult)
    const floorTilesNeeded = floorAreaWastage.gt(0)
      ? floorAreaWastage.ceil().toNumber()
      : 0
    const floorBoxes =
      floorTilesNeeded > 0
        ? Math.ceil(floorTilesNeeded / state.floorPcsPerBox)
        : 0
    const floorPiecesSupplied = floorBoxes * state.floorPcsPerBox
    const floorSpare = floorPiecesSupplied - floorTilesNeeded

    floorResult = {
      netArea: netFloorArea,
      wholeTilesNeeded: floorTilesNeeded,
      boxesNeeded: floorBoxes,
      piecesSupplied: floorPiecesSupplied,
      sparePieces: floorSpare,
      pcsPerBox: state.floorPcsPerBox,
    }
  }

  const grandTotalBoxes =
    totalWallBoxes + (floorResult ? floorResult.boxesNeeded : 0)
  const boxRate = parseNonNegativeDecimal(state.boxRate)
  const hasAnyRate = boxRate.gt(0) && grandTotalBoxes > 0
  const grandRupees = hasAnyRate
    ? boxRate.times(grandTotalBoxes)
    : new Decimal(0)

  return {
    perimeter,
    fullTilesPerRow: perimeter.div(WALL_TILE_WIDTH_FT),
    grossWallArea,
    totalDoorDeductedArea,
    totalWinDeductedArea,
    totalDeduction: totalDoorDeductedArea.plus(totalWinDeductedArea),
    doorRowsCovered,
    totalNetWallArea,
    categoryStats,
    totalWallBoxes,
    totalWallPiecesSupplied,
    floorResult,
    grandTotalBoxes,
    grandTotalPieces:
      totalWallPiecesSupplied + (floorResult ? floorResult.piecesSupplied : 0),
    grandTotalArea: totalNetWallArea.plus(
      floorResult ? floorResult.netArea : 0,
    ),
    boxRate,
    grandRupees,
    hasAnyRate,
  }
}

export function formatRowRanges(rows: number[]): string {
  if (!rows || rows.length === 0) return 'No rows assigned'
  if (rows.length === 1) return `Row ${rows[0]}`
  const ranges: string[] = []
  let start = rows[0]
  let prev = rows[0]
  for (let i = 1; i < rows.length; i++) {
    if (rows[i] === prev + 1) {
      prev = rows[i]
    } else {
      ranges.push(start === prev ? `${start}` : `${start}–${prev}`)
      start = rows[i]
      prev = rows[i]
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}–${prev}`)
  return `Rows ${ranges.join(', ')} (${rows.length} ${rows.length === 1 ? 'line' : 'lines'})`
}

export function formatBathDecimal(val: Decimal, decimals = 2): string {
  const rounded = val.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP)
  if (decimals === 2) {
    return formatINR(rounded, false)
  }
  const fixed = rounded.toFixed(decimals).replace(/\.?0+$/, '')
  const [intPart, decPart] = fixed.split('.')
  const sign = intPart.startsWith('-') ? '-' : ''
  const digits = sign ? intPart.slice(1) : intPart
  const grouped =
    digits.length <= 3
      ? digits
      : `${digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${digits.slice(-3)}`
  return decPart ? `${sign}${grouped}.${decPart}` : `${sign}${grouped}`
}

export function buildWhatsAppQuoteText(
  state: BathroomState,
  calc: BathroomCalculation,
  customerName?: string,
): string {
  const lines = [
    `*SRI RANGAM TRADERS — BATHROOM TILES ESTIMATE*`,
    ...(customerName?.trim() ? [`Customer: ${customerName.trim()}`] : []),
    `Wall Tile: 1×1.5 ft (12×18″) • ${state.wallPcsPerBox} Pcs/Box`,
    `Wall Perimeter: ${formatBathDecimal(calc.perimeter)} ft × ${state.totalRows} ft height`,
    `Door/Window Deducted: -${formatBathDecimal(calc.totalDeduction)} sq.ft`,
    `Net Wall Area: ${formatBathDecimal(calc.totalNetWallArea)} sq.ft${state.wastagePercent > 0 ? ` (+${state.wastagePercent}% wastage)` : ''}`,
    ``,
    `*WALL BOXES BREAKDOWN:*`,
  ]

  for (const key of LAYER_ORDER) {
    const cat = calc.categoryStats[key]
    if (cat.rows.length === 0) continue
    const info = TILE_LAYERS[key]
    lines.push(
      `• *${info.label}* (${formatRowRanges(cat.rows)}): *${cat.boxesNeeded} Boxes* (${cat.wholeTilesNeeded} pcs)`,
    )
  }

  if (calc.floorResult) {
    const fl = calc.floorResult
    lines.push(
      ``,
      `*FLOOR TILES (1×1 ft • ${fl.pcsPerBox} Pcs/Box):*`,
      `• Anti-Skid Floor (${state.floorLength}×${state.floorBreadth} ft): *${fl.boxesNeeded} Boxes* (${fl.wholeTilesNeeded} pcs)`,
    )
  }

  lines.push(``, `*TOTAL BOXES TO ORDER: ${calc.grandTotalBoxes} Boxes*`)
  if (calc.hasAnyRate) {
    lines.push(`Rate per Box: ₹${formatBathDecimal(calc.boxRate)}`)
    lines.push(`*ESTIMATED TOTAL: ₹${formatBathDecimal(calc.grandRupees)}*`)
  }

  return lines.join('\n')
}
