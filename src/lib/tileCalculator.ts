import Decimal from 'decimal.js'

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP })

export type DimensionUnit = 'ft' | 'in'
export type RoundingMode = 'ceil' | 'floor'

export interface TileSpec {
  id: string
  name: string
  width: string
  height: string
  unit: DimensionUnit
  piecesPerBox: number
  isCustom?: boolean
}

export interface RoomEntry {
  id: string
  name: string
  lengthFt: string
  breadthFt: string
  tileId: string
}

export interface SizeBillingConfig {
  rounding: RoundingMode
  pricePerBox: string
  includeSkirting?: boolean
}

/**
 * Exact rational number backed by BigInt so non-terminating box coverages
 * like 16x16 inch (80/9 sq.ft. per box) never suffer floating-point drift.
 */
function normalizeNumericString(value: string | number): string | null {
  let raw = String(value).replace(/,/g, '').trim()
  if (!raw) return null
  if (raw.startsWith('.')) raw = `0${raw}`
  if (raw.endsWith('.')) raw = raw.slice(0, -1)
  if (!raw || !/^\d+(\.\d+)?$/.test(raw)) return null
  return raw
}

export class Fraction {
  readonly num: bigint
  readonly den: bigint

  constructor(num: bigint, den: bigint = 1n) {
    if (den === 0n) {
      throw new Error('Division by zero in Fraction')
    }
    const sign = den < 0n ? -1n : 1n
    const absNum = num < 0n ? -num : num
    const absDen = den < 0n ? -den : den
    const divisor = gcd(absNum, absDen)
    this.num = (sign * num) / divisor
    this.den = absDen / divisor
  }

  static zero(): Fraction {
    return new Fraction(0n, 1n)
  }

  static fromDecimalInput(value: string | number): Fraction | null {
    const raw = normalizeNumericString(value)
    if (!raw) return null
    const [intPart, decPart = ''] = raw.split('.')
    const combined = `${intPart}${decPart}`
    const num = BigInt(combined)
    const den = 10n ** BigInt(decPart.length)
    return new Fraction(num, den)
  }

  add(other: Fraction): Fraction {
    return new Fraction(
      this.num * other.den + other.num * this.den,
      this.den * other.den,
    )
  }

  sub(other: Fraction): Fraction {
    return new Fraction(
      this.num * other.den - other.num * this.den,
      this.den * other.den,
    )
  }

  gt(other: Fraction): boolean {
    return this.num * other.den > other.num * this.den
  }

  mul(other: Fraction): Fraction {
    return new Fraction(this.num * other.num, this.den * other.den)
  }

  div(other: Fraction): Fraction {
    if (other.num === 0n) {
      throw new Error('Division by zero in Fraction.div')
    }
    return new Fraction(this.num * other.den, this.den * other.num)
  }

  isZero(): boolean {
    return this.num === 0n
  }

  isInteger(): boolean {
    return this.num % this.den === 0n
  }

  floor(): number {
    return Number(this.num / this.den)
  }

  ceil(): number {
    const q = this.num / this.den
    const r = this.num % this.den
    return Number(r === 0n ? q : q + 1n)
  }

  toDecimal(): Decimal {
    return new Decimal(this.num.toString()).div(new Decimal(this.den.toString()))
  }
}

function gcd(a: bigint, b: bigint): bigint {
  let x = a < 0n ? -a : a
  let y = b < 0n ? -b : b
  while (y !== 0n) {
    const t = y
    y = x % y
    x = t
  }
  return x === 0n ? 1n : x
}

export const PRESET_TILES: TileSpec[] = [
  {
    id: '2x4-ft',
    name: '2 × 4 ft',
    width: '2',
    height: '4',
    unit: 'ft',
    piecesPerBox: 2,
  },
  {
    id: '2x2-ft',
    name: '2 × 2 ft',
    width: '2',
    height: '2',
    unit: 'ft',
    piecesPerBox: 4,
  },
  {
    id: '16x16-in',
    name: '16 × 16 in',
    width: '16',
    height: '16',
    unit: 'in',
    piecesPerBox: 5,
  },
  {
    id: '1x1.5-ft',
    name: '1 × 1.5 ft',
    width: '1',
    height: '1.5',
    unit: 'ft',
    piecesPerBox: 6,
  },
]

export function getTileSingleAreaSqFt(tile: TileSpec): Fraction {
  const w = Fraction.fromDecimalInput(tile.width)
  const h = Fraction.fromDecimalInput(tile.height)
  if (!w || !h || w.isZero() || h.isZero()) {
    throw new Error(`Invalid tile dimensions for ${tile.name}`)
  }
  if (tile.unit === 'in') {
    const twelve = new Fraction(12n, 1n)
    return w.div(twelve).mul(h.div(twelve))
  }
  return w.mul(h)
}

export function getBoxCoverageSqFt(tile: TileSpec): Fraction {
  if (!Number.isInteger(tile.piecesPerBox) || tile.piecesPerBox <= 0) {
    throw new Error(`Invalid piecesPerBox for ${tile.name}`)
  }
  return getTileSingleAreaSqFt(tile).mul(
    new Fraction(BigInt(tile.piecesPerBox), 1n),
  )
}

/**
 * Running feet of 4-inch skirting yielded per box:
 * stripsPerTile = floor((tileWidthFt * 12) / 4)
 * rftPerBox = stripsPerTile * tileLengthFt * pcsPerBox
 */
export function getSkirtingRftPerBox(tile: TileSpec): Fraction | null {
  const w = Fraction.fromDecimalInput(tile.width)
  const h = Fraction.fromDecimalInput(tile.height)
  if (!w || !h || w.isZero() || h.isZero()) {
    throw new Error(`Invalid tile dimensions for ${tile.name}`)
  }
  const twelve = new Fraction(12n, 1n)
  const four = new Fraction(4n, 1n)
  const tileWidthIn = tile.unit === 'in' ? w : w.mul(twelve)
  const tileLengthFt = tile.unit === 'in' ? h.div(twelve) : h
  const stripsPerTile = tileWidthIn.div(four).floor()
  if (stripsPerTile <= 0) return null
  return new Fraction(BigInt(stripsPerTile), 1n)
    .mul(tileLengthFt)
    .mul(new Fraction(BigInt(tile.piecesPerBox), 1n))
}

export interface RoomCalculation {
  room: RoomEntry
  tile: TileSpec
  isValid: boolean
  lengthFrac: Fraction | null
  breadthFrac: Fraction | null
  areaSqFt: Fraction
  exactBoxes: Fraction
}

export interface SizeSummaryRow {
  id: string
  roomName: string
  room: RoomEntry
  tile: TileSpec
  boxCoverageSqFt: Fraction
  rooms: RoomCalculation[]
  totalAreaSqFt: Fraction
  floorExactBoxes: Fraction
  includeSkirting: boolean
  skirtingTotalRft: Fraction
  skirtingExactBoxes: Fraction
  totalExactBoxes: Fraction
  isExactInteger: boolean
  ceilBoxes: number
  floorBoxes: number
  rounding: RoundingMode
  finalBoxes: number
  pricePerBox: Decimal
  lineTotal: Decimal
}

export interface EstimateSummary {
  roomCalculations: RoomCalculation[]
  validRoomCount: number
  sizeRows: SizeSummaryRow[]
  grandTotalAreaSqFt: Fraction
  grandTotalExactBoxes: Fraction
  grandTotalBoxes: number
  grandTotalAmount: Decimal
}

export function tryParseNonNegativeDecimal(
  input: string | number | undefined | null,
): Decimal | null {
  if (input === undefined || input === null) return null
  const normalized = normalizeNumericString(input)
  if (!normalized) return null
  try {
    const dec = new Decimal(normalized)
    return dec.isFinite() && dec.gte(0) ? dec : null
  } catch {
    return null
  }
}

export function parseNonNegativeDecimal(input: string): Decimal {
  return tryParseNonNegativeDecimal(input) ?? new Decimal(0)
}

export function calculateEstimate(
  rooms: RoomEntry[],
  tiles: TileSpec[],
  billingByTile: Record<string, SizeBillingConfig>,
): EstimateSummary {
  const tileMap = new Map(tiles.map((t) => [t.id, t]))
  const fallbackTile = tiles[0]

  const roomCalculations: RoomCalculation[] = rooms.map((room) => {
    const tile = tileMap.get(room.tileId) ?? fallbackTile
    const lengthFrac = Fraction.fromDecimalInput(room.lengthFt)
    const breadthFrac = Fraction.fromDecimalInput(room.breadthFt)

    if (
      !lengthFrac ||
      !breadthFrac ||
      lengthFrac.isZero() ||
      breadthFrac.isZero()
    ) {
      return {
        room,
        tile,
        isValid: false,
        lengthFrac,
        breadthFrac,
        areaSqFt: Fraction.zero(),
        exactBoxes: Fraction.zero(),
      }
    }

    const areaSqFt = lengthFrac.mul(breadthFrac)
    const boxCoverage = getBoxCoverageSqFt(tile)
    const exactBoxes = areaSqFt.div(boxCoverage)

    return {
      room,
      tile,
      isValid: true,
      lengthFrac,
      breadthFrac,
      areaSqFt,
      exactBoxes,
    }
  })

  const validRoomCalcs = roomCalculations.filter((rc) => rc.isValid)

  let grandTotalAreaSqFt = Fraction.zero()
  let grandTotalExactBoxes = Fraction.zero()
  let grandTotalBoxes = 0
  let grandTotalAmount = new Decimal(0)

  const two = new Fraction(2n, 1n)
  const three = new Fraction(3n, 1n)
  const wastageFactor = new Fraction(108n, 100n)

  const sizeRows: SizeSummaryRow[] = validRoomCalcs.map((rc, idx) => {
    const tile = rc.tile
    const boxCoverageSqFt = getBoxCoverageSqFt(tile)
    const totalAreaSqFt = rc.areaSqFt

    const roomPerimeter = rc.lengthFrac!.add(rc.breadthFrac!).mul(two)
    const netPerimeter = roomPerimeter.gt(three)
      ? roomPerimeter.sub(three)
      : Fraction.zero()

    const config = billingByTile[rc.room.id] ??
      billingByTile[tile.id] ?? {
        rounding: 'ceil' as RoundingMode,
        pricePerBox: '',
        includeSkirting: false,
      }
    const includeSkirting = Boolean(config.includeSkirting)

    const floorExactBoxes = rc.exactBoxes

    // 4" Auto Skirting: net perimeter (3ft door deducted) + 8% cutting wastage
    let skirtingTotalRft = Fraction.zero()
    let skirtingExactBoxes = Fraction.zero()
    if (includeSkirting && netPerimeter.gt(Fraction.zero())) {
      skirtingTotalRft = netPerimeter.mul(wastageFactor)
      const rftPerBox = getSkirtingRftPerBox(tile)
      if (rftPerBox && rftPerBox.gt(Fraction.zero())) {
        skirtingExactBoxes = skirtingTotalRft.div(rftPerBox)
      }
    }

    // Combine Floor Boxes + 4" Skirting Boxes BEFORE rounding
    const totalExactBoxes = includeSkirting
      ? floorExactBoxes.add(skirtingExactBoxes)
      : floorExactBoxes

    const isExactInteger = totalExactBoxes.isInteger()
    const ceilBoxes = totalExactBoxes.ceil()
    const floorBoxes = totalExactBoxes.floor()

    const rounding: RoundingMode = config.rounding
    const finalBoxes = rounding === 'floor' ? floorBoxes : ceilBoxes

    const pricePerBox = parseNonNegativeDecimal(config.pricePerBox)
    const lineTotal = pricePerBox.times(finalBoxes)

    grandTotalAreaSqFt = grandTotalAreaSqFt.add(totalAreaSqFt)
    grandTotalExactBoxes = grandTotalExactBoxes.add(totalExactBoxes)
    grandTotalBoxes += finalBoxes
    grandTotalAmount = grandTotalAmount.plus(lineTotal)

    return {
      id: rc.room.id,
      roomName: rc.room.name.trim() || `Room ${idx + 1}`,
      room: rc.room,
      tile,
      boxCoverageSqFt,
      rooms: [rc],
      totalAreaSqFt,
      floorExactBoxes,
      includeSkirting,
      skirtingTotalRft,
      skirtingExactBoxes,
      totalExactBoxes,
      isExactInteger,
      ceilBoxes,
      floorBoxes,
      rounding,
      finalBoxes,
      pricePerBox,
      lineTotal,
    }
  })

  return {
    roomCalculations,
    validRoomCount: validRoomCalcs.length,
    sizeRows,
    grandTotalAreaSqFt,
    grandTotalExactBoxes,
    grandTotalBoxes,
    grandTotalAmount,
  }
}

export function isBathroomEstimateRow(row: SizeSummaryRow): boolean {
  return row.tile.id === '1x1.5-ft'
}

export function findBathroomEstimateRows(
  sizeRows: SizeSummaryRow[],
): SizeSummaryRow[] {
  return sizeRows.filter(isBathroomEstimateRow)
}

export function formatFraction(frac: Fraction, maxDecimals = 2): string {
  if (frac.isInteger()) {
    return frac.floor().toString()
  }
  const dec = frac.toDecimal()
  const rounded2 = dec.toDecimalPlaces(maxDecimals, Decimal.ROUND_HALF_UP)
  // If rounding to maxDecimals collapsed a fractional value to an integer
  // (e.g. 4.001 -> 4), expand to 3 decimals so user sees why ceil != floor.
  if (rounded2.isInteger()) {
    return dec
      .toDecimalPlaces(Math.max(maxDecimals + 1, 3), Decimal.ROUND_HALF_UP)
      .toString()
  }
  // Remove trailing zeros after decimal point if any, keeping clean readability
  return rounded2.toString()
}

export function formatINR(amount: Decimal, withSymbol = true): string {
  const fixed = amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
  const [intPart, decPart] = fixed.split('.')
  const formattedInt = formatIndianInteger(intPart)
  const numStr = decPart === '00' ? formattedInt : `${formattedInt}.${decPart}`
  return withSymbol ? `₹${numStr}` : numStr
}

export function formatINRExactTwoDecimals(
  amount: Decimal,
  prefix = '₹',
): string {
  const fixed = amount.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2)
  const [intPart, decPart] = fixed.split('.')
  const formattedInt = formatIndianInteger(intPart)
  return `${prefix}${formattedInt}.${decPart}`
}

function formatIndianInteger(digits: string): string {
  if (digits.length <= 3) return digits
  const lastThree = digits.slice(-3)
  const rest = digits.slice(0, -3)
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',')
  return `${groupedRest},${lastThree}`
}
