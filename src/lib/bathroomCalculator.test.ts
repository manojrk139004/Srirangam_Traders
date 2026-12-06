import { describe, expect, it } from 'vitest'
import {
  buildPresetRowTypes,
  calculateBathroom,
  createDefaultBathroomState,
  formatRowRanges,
} from './bathroomCalculator'

describe('Bathroom concept tiles calculator', () => {
  it('computes default 7x5x7ft bathroom with 2.5x7 door and classic3 preset accurately', () => {
    const state = createDefaultBathroomState()
    const calc = calculateBathroom(state)

    // Perimeter = 2*(7+5) = 24 ft
    expect(calc.perimeter.toNumber()).toBe(24)
    expect(calc.grossWallArea.toNumber()).toBe(168)
    // Door 2.5 x 7 = 17.5 sq.ft deducted across 7 rows
    expect(calc.totalDoorDeductedArea.toNumber()).toBe(17.5)
    expect(calc.doorRowsCovered).toBe(7)
    // Net wall area = 168 - 17.5 = 150.5 sq.ft
    expect(calc.totalNetWallArea.toNumber()).toBe(150.5)

    // Each row net width = 24 - 2.5 = 21.5 ft -> 21.5 / 1.5 = 14.3333 tiles
    // Dark (2 rows): 43 sq.ft -> 28.6667 tiles -> ceil 29 pcs -> 5 boxes (6 pcs/box = 30 pcs, +1 spare)
    expect(calc.categoryStats.dark.netArea.toNumber()).toBe(43)
    expect(calc.categoryStats.dark.wholeTilesNeeded).toBe(29)
    expect(calc.categoryStats.dark.boxesNeeded).toBe(5)
    expect(calc.categoryStats.dark.sparePieces).toBe(1)

    // Design (1 row): 21.5 sq.ft -> 14.3333 tiles -> ceil 15 pcs -> 3 boxes (18 pcs, +3 spare)
    expect(calc.categoryStats.design.netArea.toNumber()).toBe(21.5)
    expect(calc.categoryStats.design.wholeTilesNeeded).toBe(15)
    expect(calc.categoryStats.design.boxesNeeded).toBe(3)

    // Light (4 rows): 86 sq.ft -> 57.3333 tiles -> ceil 58 pcs -> 10 boxes (60 pcs, +2 spare)
    expect(calc.categoryStats.light.netArea.toNumber()).toBe(86)
    expect(calc.categoryStats.light.wholeTilesNeeded).toBe(58)
    expect(calc.categoryStats.light.boxesNeeded).toBe(10)

    expect(calc.totalWallBoxes).toBe(18)
  })

  it('supports 4-walls mode, window deduction, wastage, and optional 1x1 ft floor tiles', () => {
    const state = createDefaultBathroomState()
    state.inputMode = 'walls'
    state.walls = ['8', '6', '8', '6']
    state.winWidth = '2'
    state.winHeight = '2'
    state.wastagePercent = 10
    state.activePreset = 'concept4'
    state.rowTypes = buildPresetRowTypes('concept4', 7)
    state.includeFloor = true
    state.floorLength = '8'
    state.floorBreadth = '6'
    state.floorPcsPerBox = 8
    state.boxRate = '450.50'

    const calc = calculateBathroom(state)
    expect(calc.perimeter.toNumber()).toBe(28)
    expect(calc.totalDeduction.toNumber()).toBe(17.5 + 4) // 21.5 sq.ft
    expect(calc.categoryStats.top.rows).toEqual([7])
    expect(calc.floorResult).not.toBeNull()
    // Floor: 48 * 1.10 = 52.8 -> ceil 53 tiles -> ceil(53/8) = 7 boxes
    expect(calc.floorResult?.wholeTilesNeeded).toBe(53)
    expect(calc.floorResult?.boxesNeeded).toBe(7)
    expect(calc.hasAnyRate).toBe(true)
    expect(calc.grandRupees.toFixed(2)).toBe(
      (calc.grandTotalBoxes * 450.5).toFixed(2),
    )
  })

  it('formats consecutive and non-consecutive row ranges cleanly', () => {
    expect(formatRowRanges([])).toBe('No rows assigned')
    expect(formatRowRanges([3])).toBe('Row 3')
    expect(formatRowRanges([1, 2])).toBe('Rows 1–2 (2 lines)')
    expect(formatRowRanges([1, 2, 5, 6, 7])).toBe('Rows 1–2, 5–7 (5 lines)')
  })
})
