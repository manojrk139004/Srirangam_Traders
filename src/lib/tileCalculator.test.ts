import { describe, expect, it } from 'vitest'
import Decimal from 'decimal.js'
import {
  calculateEstimate,
  formatFraction,
  formatINR,
  formatINRExactTwoDecimals,
  Fraction,
  getBoxCoverageSqFt,
  getSkirtingRftPerBox,
  PRESET_TILES,
  type RoomEntry,
} from './tileCalculator'

describe('Tile box coverage presets', () => {
  it('computes exact sq.ft. per box for all 4 standard presets', () => {
    const byId = Object.fromEntries(PRESET_TILES.map((t) => [t.id, t]))

    // 2x4 ft, 2 tiles/box = 16 sq.ft.
    expect(getBoxCoverageSqFt(byId['2x4-ft']).toDecimal().toNumber()).toBe(16)
    // 2x2 ft, 4 tiles/box = 16 sq.ft.
    expect(getBoxCoverageSqFt(byId['2x2-ft']).toDecimal().toNumber()).toBe(16)
    // 16x16 inch, 5 tiles/box = (16/12)*(16/12)*5 = 80/9 sq.ft.
    const cov16 = getBoxCoverageSqFt(byId['16x16-in'])
    expect(cov16.num).toBe(80n)
    expect(cov16.den).toBe(9n)
    // 1x1.5 ft, 6 pcs/box = 9 sq.ft.
    expect(getBoxCoverageSqFt(byId['1x1.5-ft']).toDecimal().toNumber()).toBe(9)
  })

  it('avoids floating-point drift on 16x16 inch tiles (80 sq.ft. = exact 9 boxes)', () => {
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Hall', lengthFt: '10', breadthFt: '8', tileId: '16x16-in' },
    ]
    const result = calculateEstimate(rooms, PRESET_TILES, {
      '16x16-in': { rounding: 'ceil', pricePerBox: '550' },
    })
    expect(result.sizeRows).toHaveLength(1)
    const row = result.sizeRows[0]
    expect(row.isExactInteger).toBe(true)
    expect(row.ceilBoxes).toBe(9)
    expect(row.floorBoxes).toBe(9)
    expect(row.finalBoxes).toBe(9)
    expect(row.lineTotal.toFixed(2)).toBe('4950.00')
  })
})

describe('Per-room separation and rounding choice', () => {
  it('keeps Living Room and Bedroom of the same tile size separate in Section 2', () => {
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Living Room', lengthFt: '10', breadthFt: '7.6', tileId: '2x4-ft' },
      { id: 'r2', name: 'Bedroom', lengthFt: '10', breadthFt: '6.8', tileId: '2x4-ft' },
    ]
    const result = calculateEstimate(rooms, PRESET_TILES, {
      r1: { rounding: 'ceil', pricePerBox: '700' },
      r2: { rounding: 'floor', pricePerBox: '650' },
    })

    expect(result.sizeRows).toHaveLength(2)
    expect(result.sizeRows[0].roomName).toBe('Living Room')
    expect(result.sizeRows[0].finalBoxes).toBe(5) // ceil(4.75)
    expect(result.sizeRows[0].lineTotal.toFixed(2)).toBe('3500.00')

    expect(result.sizeRows[1].roomName).toBe('Bedroom')
    expect(result.sizeRows[1].finalBoxes).toBe(4) // floor(4.25)
    expect(result.sizeRows[1].lineTotal.toFixed(2)).toBe('2600.00')

    expect(result.grandTotalBoxes).toBe(9)
    expect(result.grandTotalAmount.toFixed(2)).toBe('6100.00')
  })

  it('supports shopkeeper choice to round up (5) or round down (4) for 4.75 and 4.9 boxes', () => {
    // 10 x 7.6 ft on 2x2 ft (16 sq.ft/box) = 76/16 = 4.75 boxes
    // 10 x 4.41 ft on 1x1.5 ft (9 sq.ft/box) = 44.1/9 = 4.9 boxes
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Room A', lengthFt: '10', breadthFt: '7.6', tileId: '2x2-ft' },
      { id: 'r2', name: 'Room B', lengthFt: '10', breadthFt: '4.41', tileId: '1x1.5-ft' },
    ]

    const roundedUp = calculateEstimate(rooms, PRESET_TILES, {
      '2x2-ft': { rounding: 'ceil', pricePerBox: '500' },
      '1x1.5-ft': { rounding: 'ceil', pricePerBox: '400' },
    })
    expect(formatFraction(roundedUp.sizeRows[0].totalExactBoxes)).toBe('4.75')
    expect(roundedUp.sizeRows[0].finalBoxes).toBe(5)
    expect(formatFraction(roundedUp.sizeRows[1].totalExactBoxes)).toBe('4.9')
    expect(roundedUp.sizeRows[1].finalBoxes).toBe(5)
    expect(roundedUp.grandTotalBoxes).toBe(10)
    expect(roundedUp.grandTotalAmount.toFixed(2)).toBe('4500.00')

    const roundedDown = calculateEstimate(rooms, PRESET_TILES, {
      '2x2-ft': { rounding: 'floor', pricePerBox: '500' },
      '1x1.5-ft': { rounding: 'floor', pricePerBox: '400' },
    })
    expect(roundedDown.sizeRows[0].finalBoxes).toBe(4)
    expect(roundedDown.sizeRows[1].finalBoxes).toBe(4)
    expect(roundedDown.grandTotalBoxes).toBe(8)
    expect(roundedDown.grandTotalAmount.toFixed(2)).toBe('3600.00')
  })

  it('handles paise prices accurately without JS float errors', () => {
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Living Room', lengthFt: '12', breadthFt: '12', tileId: '2x4-ft' },
    ]
    // 144 / 16 = 9 boxes; 9 * 649.95 = 5849.55 (in JS float: 9 * 649.95 = 5849.549999999999)
    const result = calculateEstimate(rooms, PRESET_TILES, {
      '2x4-ft': { rounding: 'ceil', pricePerBox: '649.95' },
    })
    expect(result.grandTotalAmount.toFixed(2)).toBe('5849.55')
    expect(formatINRExactTwoDecimals(result.grandTotalAmount)).toBe('₹5,849.55')
    expect(formatINR(new Decimal('125000.5'))).toBe('₹1,25,000.50')
  })

  it('ignores incomplete/invalid rooms safely', () => {
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Blank', lengthFt: '', breadthFt: '10', tileId: '2x2-ft' },
      { id: 'r2', name: 'Zero', lengthFt: '0', breadthFt: '10', tileId: '2x2-ft' },
      { id: 'r3', name: 'Bad', lengthFt: '-5', breadthFt: '10', tileId: '2x2-ft' },
    ]
    const result = calculateEstimate(rooms, PRESET_TILES, {})
    expect(result.validRoomCount).toBe(0)
    expect(result.sizeRows).toHaveLength(0)
    expect(result.grandTotalBoxes).toBe(0)
    expect(result.grandTotalAmount.toFixed(2)).toBe('0.00')
  })
})

describe('Fraction helpers', () => {
  it('formats near-integer fractions with enough precision so rounding is transparent', () => {
    const f = new Fraction(4001n, 1000n)
    expect(f.isInteger()).toBe(false)
    expect(f.ceil()).toBe(5)
    expect(f.floor()).toBe(4)
    expect(formatFraction(f)).toBe('4.001')
  })
})

describe('4-inch Auto Skirting calculation', () => {
  it('computes exact rftPerBox across standard tile sizes', () => {
    const byId = Object.fromEntries(PRESET_TILES.map((t) => [t.id, t]))
    // 2x4 ft, 2 pcs/box: floor(24/4)=6 strips * 4ft * 2 = 48 rft/box
    expect(getSkirtingRftPerBox(byId['2x4-ft'])?.toDecimal().toNumber()).toBe(48)
    // 2x2 ft, 4 pcs/box: floor(24/4)=6 strips * 2ft * 4 = 48 rft/box
    expect(getSkirtingRftPerBox(byId['2x2-ft'])?.toDecimal().toNumber()).toBe(48)
    // 16x16 in, 5 pcs/box: floor(16/4)=4 strips * (16/12)ft * 5 = 80/3 rft/box
    const rft16 = getSkirtingRftPerBox(byId['16x16-in'])!
    expect(rft16.num).toBe(80n)
    expect(rft16.den).toBe(3n)
    // 1x1.5 ft, 6 pcs/box: floor(12/4)=3 strips * 1.5ft * 6 = 27 rft/box
    expect(getSkirtingRftPerBox(byId['1x1.5-ft'])?.toDecimal().toNumber()).toBe(27)
  })

  it('deducts 3ft door per room, adds 8% wastage, and combines floor + skirting boxes before rounding', () => {
    // Room 1: 10 x 12 ft -> perimeter 44 - 3 = 41 ft
    // Room 2: 10 x 10 ft -> perimeter 40 - 3 = 37 ft
    // Total net perimeter = 78 ft; +8% wastage = 84.24 rft
    // Floor area = 120 + 100 = 220 sq.ft -> 220/16 = 13.75 floor boxes
    // Skirting boxes = 84.24 / 48 = 1.755 boxes
    // Combined = 13.75 + 1.755 = 15.505 boxes -> ceil = 16, floor = 15
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Living', lengthFt: '10', breadthFt: '12', tileId: '2x2-ft' },
      { id: 'r2', name: 'Bedroom', lengthFt: '10', breadthFt: '10', tileId: '2x2-ft' },
    ]

    const off = calculateEstimate(rooms, PRESET_TILES, {
      r1: { rounding: 'ceil', pricePerBox: '500', includeSkirting: false },
      r2: { rounding: 'ceil', pricePerBox: '500', includeSkirting: false },
    })
    expect(off.sizeRows).toHaveLength(2)
    expect(off.sizeRows[0].includeSkirting).toBe(false)
    expect(off.sizeRows[0].totalExactBoxes.toDecimal().toNumber()).toBe(7.5)
    expect(off.sizeRows[0].finalBoxes).toBe(8)
    expect(off.sizeRows[1].finalBoxes).toBe(7)

    // Living (10x12 = 7.5 floor + 41*1.08/48 = 0.9225 skirting -> 8.4225 -> ceil 9)
    const on = calculateEstimate(rooms, PRESET_TILES, {
      r1: { rounding: 'ceil', pricePerBox: '500', includeSkirting: true },
      r2: { rounding: 'ceil', pricePerBox: '500', includeSkirting: false },
    })
    const livingRow = on.sizeRows[0]
    expect(livingRow.includeSkirting).toBe(true)
    expect(formatFraction(livingRow.skirtingTotalRft, 2)).toBe('44.28')
    expect(formatFraction(livingRow.skirtingExactBoxes, 2)).toBe('0.92')
    expect(formatFraction(livingRow.totalExactBoxes, 2)).toBe('8.42')
    expect(livingRow.ceilBoxes).toBe(9)
    expect(livingRow.floorBoxes).toBe(8)
    expect(livingRow.finalBoxes).toBe(9)
    expect(livingRow.lineTotal.toFixed(2)).toBe('4500.00')
    expect(on.sizeRows[1].includeSkirting).toBe(false)
  })
})
