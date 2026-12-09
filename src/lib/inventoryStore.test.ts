import { describe, expect, it } from 'vitest'
import {
  addReturnedBoxesToInventory,
  analyzeStandaloneTileReturn,
  applyBillBoxReturn,
  applyCustomerCreditPayment,
  buildBillItemsFromBathroom,
  buildBillItemsFromRoomSummary,
  buildCombinedRoomAndBathroomBillItems,
  buildMultiBathroomAndRoomsBillItems,
  calculateBillTotals,
  computeTileNetProfit,
  createDefaultProfitTiers,
  createFullShopBackup,
  createInitialSampleInventory,
  deductInventoryStock,
  evaluateBillProfit,
  filterInventoryItems,
  formatAutoInvoiceNumber,
  getApplicableProfitTier,
  getBillCreditStatus,
  markCustomerCreditReminded,
  matchTilesByPrefix,
  normalizeCreditPersonKey,
  restoreInventoryFromBill,
  type SavedBill,
  validateBillStock,
  validateFullShopBackup,
  validateFullShopBackupDetailed,
  validateImportedInventory,
} from './inventoryStore'
import {
  calculateEstimate,
  findBathroomEstimateRows,
  PRESET_TILES,
  type RoomEntry,
} from './tileCalculator'
import {
  calculateBathroom,
  createDefaultBathroomState,
} from './bathroomCalculator'

describe('Inventory filtering and prefix autocomplete', () => {
  const sample = createInitialSampleInventory()

  it('filters stock levels accurately across all presets and custom thresholds', () => {
    expect(
      filterInventoryItems(sample, {
        level: 'out',
        customOp: 'none',
        customThreshold: '',
        searchQuery: '',
        sizeFilter: 'all',
      }).map((i) => i.name),
    ).toEqual(['Teak Wood Plank'])

    const low = filterInventoryItems(sample, {
      level: 'low',
      customOp: 'none',
      customThreshold: '',
      searchQuery: '',
      sizeFilter: 'all',
    })
    expect(low.every((i) => i.boxes < 20)).toBe(true)

    const bulk = filterInventoryItems(sample, {
      level: 'bulk',
      customOp: 'none',
      customThreshold: '',
      searchQuery: '',
      sizeFilter: 'all',
    })
    expect(bulk.map((i) => i.name)).toEqual(['Alabaster White'])

    const lt25 = filterInventoryItems(sample, {
      level: 'all',
      customOp: 'lt',
      customThreshold: '25',
      searchQuery: '',
      sizeFilter: 'all',
    })
    expect(lt25.every((i) => i.boxes < 25)).toBe(true)
  })

  it('prioritizes prefix matches for tile size in billing autocomplete', () => {
    const matchesA = matchTilesByPrefix(sample, 'A', '2 × 4 ft')
    expect(matchesA.map((m) => m.name)).toEqual([
      'Alabaster White',
      'Armani Grey Glossy',
      'Statuario Gold',
    ])

    // Substring fallback only after prefix matches
    const matchesGrey = matchTilesByPrefix(sample, 'Grey', '2 × 4 ft')
    expect(matchesGrey.map((m) => m.name)).toEqual(['Armani Grey Glossy'])
  })
})

describe('Proceed to Billing & Stock Deduction', () => {
  it('carries over separate rooms and active 4" skirting boxes to billing', () => {
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Living Room', lengthFt: '10', breadthFt: '12', tileId: '2x4-ft' },
      { id: 'r2', name: 'Master Bedroom', lengthFt: '10', breadthFt: '10', tileId: '2x4-ft' },
    ]
    const summary = calculateEstimate(rooms, PRESET_TILES, {
      r1: { rounding: 'ceil', pricePerBox: '700', includeSkirting: true },
      r2: { rounding: 'ceil', pricePerBox: '680', includeSkirting: false },
    })

    const billItems = buildBillItemsFromRoomSummary(summary)
    expect(billItems).toHaveLength(2)
    expect(billItems[0].label).toContain('Living Room')
    expect(billItems[0].label).toContain('4" Skirting')
    expect(billItems[1].label).toBe('Master Bedroom')
    const totalCarriedBoxes = billItems.reduce((s, i) => s + i.boxes, 0)
    expect(totalCarriedBoxes).toBe(summary.grandTotalBoxes)
  })

  it('carries over active bathroom layers and optional floor to billing', () => {
    const bathState = createDefaultBathroomState()
    bathState.includeFloor = true
    bathState.boxRate = '450'
    const calc = calculateBathroom(bathState)

    const items = buildBillItemsFromBathroom(bathState, calc)
    expect(items.map((i) => i.boxes).reduce((a, b) => a + b, 0)).toBe(
      calc.grandTotalBoxes,
    )
    expect(items.some((i) => i.tileSize === '1 × 1 ft')).toBe(true)
  })

  it('detects bathroom rows in Room Estimate and combines other rooms + Bathroom Concept cleanly into Billing', () => {
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Living Room', lengthFt: '10', breadthFt: '12', tileId: '2x4-ft' },
      { id: 'r1b', name: 'Bathroom', lengthFt: '8', breadthFt: '7', tileId: '2x4-ft' },
      { id: 'r2', name: 'Master Bath', lengthFt: '7', breadthFt: '5', tileId: '1x1.5-ft' },
    ]
    const summary = calculateEstimate(rooms, PRESET_TILES, {
      r1: { rounding: 'ceil', pricePerBox: '720' },
      r1b: { rounding: 'ceil', pricePerBox: '720' },
      r2: { rounding: 'ceil', pricePerBox: '450' },
    })

    // Only 1x1.5 ft rooms trigger Bathroom Concept (not 2x4 ft even if named Bathroom)
    const bathRows = findBathroomEstimateRows(summary.sizeRows)
    expect(bathRows).toHaveLength(1)
    expect(bathRows[0].roomName).toBe('Master Bath')

    const bathState = createDefaultBathroomState()
    bathState.length = bathRows[0].room.lengthFt
    bathState.breadth = bathRows[0].room.breadthFt
    bathState.boxRate = '450'
    const bathCalc = calculateBathroom(bathState)

    const combined = buildCombinedRoomAndBathroomBillItems(
      summary,
      bathRows[0].id,
      bathState,
      bathCalc,
      bathRows[0].roomName,
    )
    // Living Room (8) + Bathroom 2x4 ft (4) + Master Bath Dark/Design/Light (18) = 30 boxes (raw r2 replaced!)
    expect(combined).toHaveLength(5)
    expect(combined[0].label).toBe('Living Room')
    expect(combined[0].boxes).toBe(8)
    expect(combined[1].label).toBe('Bathroom')
    expect(combined[1].boxes).toBe(4)
    expect(combined[2].label).toContain('Master Bath — Dark')
    expect(combined.reduce((s, i) => s + i.boxes, 0)).toBe(
      8 + 4 + bathCalc.grandTotalBoxes,
    )
  })

  it('combines other rooms + multiple bathrooms with unique IDs into Billing', () => {
    const rooms: RoomEntry[] = [
      { id: 'r1', name: 'Living Room', lengthFt: '10', breadthFt: '12', tileId: '2x4-ft' },
      { id: 'b1', name: 'Master Bath', lengthFt: '8', breadthFt: '6', tileId: '1x1.5-ft' },
      { id: 'b2', name: 'Common Bath', lengthFt: '7', breadthFt: '5', tileId: '1x1.5-ft' },
    ]
    const summary = calculateEstimate(rooms, PRESET_TILES, {
      r1: { rounding: 'ceil', pricePerBox: '720' },
    })

    const bath1State = { ...createDefaultBathroomState(), length: '8', breadth: '6' }
    const bath2State = { ...createDefaultBathroomState(), length: '7', breadth: '5' }
    const bath1Calc = calculateBathroom(bath1State)
    const bath2Calc = calculateBathroom(bath2State)

    const items = buildMultiBathroomAndRoomsBillItems(
      summary,
      new Set(['b1', 'b2']),
      [
        { label: 'Master Bath', state: bath1State, calc: bath1Calc },
        { label: 'Common Bath', state: bath2State, calc: bath2Calc },
      ],
    )

    // 1 Living Room + 3 layers Master Bath + 3 layers Common Bath = 7 items
    expect(items).toHaveLength(7)
    expect(new Set(items.map((i) => i.id)).size).toBe(7)
    expect(items.some((i) => i.label.startsWith('Master Bath —'))).toBe(true)
    expect(items.some((i) => i.label.startsWith('Common Bath —'))).toBe(true)
    expect(items.reduce((s, i) => s + i.boxes, 0)).toBe(
      8 + bath1Calc.grandTotalBoxes + bath2Calc.grandTotalBoxes,
    )
  })

  it('validates cumulative stock across multiple rooms and deducts accurately', () => {
    const inv = createInitialSampleInventory()
    // Statuario Gold has 14 boxes. Pick it for 2 rooms needing 10 + 8 = 18 boxes.
    const lines = [
      {
        id: 'l1',
        label: 'Living Room',
        tileSize: '2 × 4 ft',
        boxes: 10,
        inventoryItemId: 'inv-statuario-gold',
        tileDesignQuery: 'Statuario Gold',
        ratePerBox: '780',
      },
      {
        id: 'l2',
        label: 'Bedroom',
        tileSize: '2 × 4 ft',
        boxes: 8,
        inventoryItemId: 'inv-statuario-gold',
        tileDesignQuery: 'Statuario Gold',
        ratePerBox: '780',
      },
      {
        id: 'l3',
        label: 'Verandah',
        tileSize: '2 × 2 ft',
        boxes: 3,
        inventoryItemId: 'inv-teak-wood', // 0 in stock
        tileDesignQuery: 'Teak Wood Plank',
        ratePerBox: '590',
      },
    ]

    const validation = validateBillStock(lines, inv)
    expect(validation['l1'].status).toBe('insufficient')
    expect(validation['l1'].totalRequired).toBe(18)
    expect(validation['l1'].shortBy).toBe(4)
    expect(validation['l3'].status).toBe('out_of_stock')

    // Adjust l2 to 4 boxes -> 10 + 4 = 14 (exact stock ok!) and remove l3
    const validLines = [lines[0], { ...lines[1], boxes: 4 }]
    const okValidation = validateBillStock(validLines, inv)
    expect(okValidation['l1'].status).toBe('ok')
    expect(okValidation['l2'].status).toBe('ok')

    const totals = calculateBillTotals(validLines)
    expect(totals.totalBoxes).toBe(14)
    expect(totals.grandTotal.toFixed(2)).toBe('10920.00')

    const afterDeduct = deductInventoryStock(inv, validLines)
    const statuarioAfter = afterDeduct.find(
      (i) => i.id === 'inv-statuario-gold',
    )
    expect(statuarioAfter?.boxes).toBe(0)
  })

  it('validates JSON backup import payload safely', () => {
    const sample = createInitialSampleInventory()
    expect(validateImportedInventory(sample)).toHaveLength(sample.length)
    expect(validateImportedInventory([{ bad: true }])).toBeNull()
  })

  it('formats automatic DD-MM-YYYY-serial invoice numbers across days, months, and years', () => {
    expect(formatAutoInvoiceNumber('2026-12-03', 1)).toBe('03-12-2026-1')
    expect(formatAutoInvoiceNumber('2026-12-04', 2)).toBe('04-12-2026-2')
    expect(formatAutoInvoiceNumber('2027-01-01', 3)).toBe('01-01-2027-3')
  })
})

describe('Factory cost, Net Profit %, bargain distribution & threshold warnings', () => {
  it('computes net profit % for tiles cleanly', () => {
    const profit = computeTileNetProfit('720', '540')
    expect(profit).not.toBeNull()
    expect(profit!.profitPerBox.toFixed(2)).toBe('180.00')
    expect(profit!.netProfitPct.toFixed(2)).toBe('25.00')
    expect(profit!.isLoss).toBe(false)

    const loss = computeTileNetProfit('500', '540')
    expect(loss!.isLoss).toBe(true)
    expect(loss!.netProfitPct.toFixed(2)).toBe('-8.00')
  })

  it('matches customizable bill threshold tiers (10k->15%, 25k->13%, 35k+->10%)', () => {
    const tiers = createDefaultProfitTiers()
    const Decimal = (
      val: string,
    ) => evaluateBillProfit([], [], tiers, val).finalTotal
    expect(getApplicableProfitTier(Decimal('10000'), tiers)?.minProfitPct).toBe(
      15,
    )
    expect(getApplicableProfitTier(Decimal('24999'), tiers)?.minProfitPct).toBe(
      15,
    )
    expect(getApplicableProfitTier(Decimal('25000'), tiers)?.minProfitPct).toBe(
      13,
    )
    expect(getApplicableProfitTier(Decimal('35000'), tiers)?.minProfitPct).toBe(
      10,
    )
  })

  it('distributes total bargain discount (12700 -> 12000) across items and warns if net profit < threshold', () => {
    const inv = createInitialSampleInventory()
    // Item 1: Armani Grey Glossy (factory 560, rate 720) * 10 = 7200 (cost 5600)
    // Item 2: Carrara Ivory Matt (factory 440, rate 550) * 10 = 5500 (cost 4400)
    // Calculated subtotal = 12700, total factory cost = 10000
    // At 12700: profit = 2700 -> 2700/12700 = 21.26% (>= 15% ok!)
    // Customer bargains to 11500 (-1200): profit = 1500 -> 1500/11500 = 13.04% (< 15% threshold -> WARNING!)
    // Customer bargains 12700 -> 12000 (-700): profit = 2000 -> 2000/12000 = 16.67% (>= 15% ok!)
    const lines = [
      {
        id: 'l1',
        label: 'Living',
        tileSize: '2 × 4 ft',
        boxes: 10,
        inventoryItemId: 'inv-armani-grey',
        tileDesignQuery: 'Armani Grey Glossy',
        ratePerBox: '720',
      },
      {
        id: 'l2',
        label: 'Bedroom',
        tileSize: '2 × 2 ft',
        boxes: 10,
        inventoryItemId: 'inv-carrara-ivory',
        tileDesignQuery: 'Carrara Ivory Matt',
        ratePerBox: '550',
      },
    ]
    const tiers = createDefaultProfitTiers()

    const at12000 = evaluateBillProfit(lines, inv, tiers, '12000')
    expect(at12000.calculatedSubtotal.toFixed(2)).toBe('12700.00')
    expect(at12000.bargainDiscount.toFixed(2)).toBe('700.00')
    expect(at12000.totalFactoryCost.toFixed(2)).toBe('10000.00')
    expect(at12000.totalNetProfit.toFixed(2)).toBe('2000.00')
    expect(at12000.billNetProfitPct?.toFixed(2)).toBe('16.67')
    expect(at12000.thresholdPct).toBe(15)
    expect(at12000.isBillBelowThreshold).toBe(false)

    // Bargained further to 11500 -> 13.04% < 15% -> triggers bill & row warnings!
    const at11500 = evaluateBillProfit(lines, inv, tiers, '11500')
    expect(at11500.totalNetProfit.toFixed(2)).toBe('1500.00')
    expect(at11500.billNetProfitPct?.toFixed(2)).toBe('13.04')
    expect(at11500.isBillBelowThreshold).toBe(true)
    expect(at11500.lineEvaluations['l2'].isBelowThreshold).toBe(true)
    // Min safe total for 15% on cost 10000 = 10000 / 0.85 = 11764.71
    expect(at11500.minSafeFinalTotal?.toFixed(2)).toBe('11764.71')
  })

  it('warns when an individual tile rate per box is reduced below threshold or below factory cost', () => {
    const inv = createInitialSampleInventory()
    const tiers = createDefaultProfitTiers()
    const lines = [
      {
        id: 'l1',
        label: 'Living',
        tileSize: '2 × 4 ft',
        boxes: 10,
        inventoryItemId: 'inv-armani-grey', // factory 560
        tileDesignQuery: 'Armani Grey Glossy',
        ratePerBox: '600', // 40/600 = 6.67% < 15%
      },
    ]
    const res = evaluateBillProfit(lines, inv, tiers, '')
    expect(res.lineEvaluations['l1'].isBelowThreshold).toBe(true)
    expect(res.lineEvaluations['l1'].isLoss).toBe(false)
    expect(res.isBillBelowThreshold).toBe(true)

    const lossLines = [{ ...lines[0], ratePerBox: '500' }]
    const lossRes = evaluateBillProfit(lossLines, inv, tiers, '')
    expect(lossRes.lineEvaluations['l1'].isLoss).toBe(true)
    expect(lossRes.isBillLoss).toBe(true)
  })

  it('tracks partial counter payment, FIFO ledger payments, still pending balance, and 7-day reminder stamp', () => {
    const bill1: SavedBill = {
      id: 'b1',
      invoiceNumber: '20-11-2026-1',
      date: '2026-11-20',
      customerName: 'Ramesh',
      customerPhone: '98450 11111',
      villageSite: 'Pavagada',
      paymentMode: 'Credit / Balance',
      items: [],
      totalBoxes: 10,
      grandTotal: '12000.00',
      amountPaidInitial: '4000.00',
      creditPayments: [],
      createdAt: '2026-11-20T10:00:00.000Z',
    }
    const bill2: SavedBill = {
      id: 'b2',
      invoiceNumber: '25-11-2026-2',
      date: '2026-11-25',
      customerName: 'Ramesh',
      customerPhone: '9845011111',
      villageSite: 'Pavagada',
      paymentMode: 'Credit / Balance',
      items: [],
      totalBoxes: 5,
      grandTotal: '5000.00',
      amountPaidInitial: '0.00',
      creditPayments: [],
      createdAt: '2026-11-25T10:00:00.000Z',
    }

    const st1 = getBillCreditStatus(bill1)
    expect(st1.initialPaid.toFixed(2)).toBe('4000.00')
    expect(st1.creditGiven.toFixed(2)).toBe('8000.00')
    expect(st1.pending.toFixed(2)).toBe('8000.00')

    // Ramesh comes on 2026-12-04 and pays 10000 -> FIFO closes bill1 (8000) & applies 2000 to bill2 (leaving 3000 pending)
    const pk = normalizeCreditPersonKey('Ramesh', '9845011111')
    const updated = applyCustomerCreditPayment(
      [bill1, bill2],
      pk,
      '10000',
      '2026-12-04',
      'Cash',
      'Part cash',
    )
    const u1 = getBillCreditStatus(updated[0])
    const u2 = getBillCreditStatus(updated[1])
    expect(u1.isSettled).toBe(true)
    expect(u1.pending.toFixed(2)).toBe('0.00')
    expect(u2.laterPaid.toFixed(2)).toBe('2000.00')
    expect(u2.pending.toFixed(2)).toBe('3000.00')

    // Mark reminded stamps open bill2 only
    const reminded = markCustomerCreditReminded(updated, pk, '2026-12-04')
    expect(reminded[0].lastReminderDate).toBeUndefined()
    expect(reminded[1].lastReminderDate).toBe('2026-12-04')
  })

  it('creates & validates Full Shop Backup (inventory, bills, serial, profitTiers)', () => {
    const inv = createInitialSampleInventory()
    const tiers = createDefaultProfitTiers()
    const bill: SavedBill = {
      id: 'bk-1',
      invoiceNumber: '04-12-2026-5',
      date: '2026-12-04',
      customerName: 'Ramesh',
      customerPhone: '9845011111',
      villageSite: 'Pavagada',
      paymentMode: 'Credit / Balance',
      items: [
        {
          label: 'Living',
          tileSize: '2 × 4 ft',
          tileDesignName: 'Armani Grey Glossy',
          boxes: 10,
          ratePerBox: '720.00',
          lineTotal: '7200.00',
          inventoryItemId: 'inv-armani-grey',
        },
      ],
      totalBoxes: 10,
      grandTotal: '7200.00',
      amountPaidInitial: '2200.00',
      creditPayments: [],
      createdAt: '2026-12-04T10:00:00.000Z',
    }
    const backup = createFullShopBackup(inv, [bill], 6, tiers)
    const parsed = JSON.parse(JSON.stringify(backup))
    const restored = validateFullShopBackup(parsed)

    expect(restored).not.toBeNull()
    expect(restored!.inventory.length).toBe(inv.length)
    expect(restored!.bills.length).toBe(1)
    expect(restored!.bills[0].amountPaidInitial).toBe('2200.00')
    expect(restored!.nextInvoiceSerial).toBe(6)
    expect(restored!.profitTiers.length).toBe(3)
    expect(validateFullShopBackup({ bad: true })).toBeNull()
  })

  it('restores stock on bill cancel and adjusts bill total, profit, stock & credit on partial box return', () => {
    const inv = createInitialSampleInventory() // Armani starts at 42
    const armaniAfterSale = inv.map((i) =>
      i.id === 'inv-armani-grey' ? { ...i, boxes: 32 } : i,
    )
    const bill: SavedBill = {
      id: 'ret-1',
      invoiceNumber: '04-12-2026-9',
      date: '2026-12-04',
      customerName: 'Suresh',
      customerPhone: '9845022222',
      villageSite: 'Pavagada',
      paymentMode: 'Credit / Balance',
      items: [
        {
          label: 'Hall',
          tileSize: '2 × 4 ft',
          tileDesignName: 'Armani Grey Glossy',
          boxes: 10,
          ratePerBox: '720.00',
          lineTotal: '7200.00',
          inventoryItemId: 'inv-armani-grey',
        },
      ],
      totalBoxes: 10,
      subtotalBeforeDiscount: '7200.00',
      discountAmount: '0.00',
      grandTotal: '7200.00',
      amountPaidInitial: '3000.00', // 4200 pending
      creditPayments: [],
      totalFactoryCost: '5600.00',
      netProfit: '1600.00',
      netProfitPct: '22.22',
      createdAt: '2026-12-04T10:00:00.000Z',
    }

    // Customer returns 3 unopened boxes -> +3 stock (32->35), bill total 7200->5040, pending 4200->2040!
    const res = applyBillBoxReturn(
      armaniAfterSale,
      bill,
      { 0: 3 },
      '2026-12-04',
    )
    expect(
      res.updatedInventory.find((i) => i.id === 'inv-armani-grey')?.boxes,
    ).toBe(35)
    expect(res.updatedBill.totalBoxes).toBe(7)
    expect(res.updatedBill.grandTotal).toBe('5040.00')
    expect(res.updatedBill.totalFactoryCost).toBe('3920.00')
    expect(res.updatedBill.netProfit).toBe('1120.00')
    expect(getBillCreditStatus(res.updatedBill).pending.toFixed(2)).toBe(
      '2040.00',
    )

    // Cancelling the remaining bill restores the other 7 boxes back to 42!
    const restoredFull = restoreInventoryFromBill(
      res.updatedInventory,
      res.updatedBill,
    )
    expect(restoredFull.find((i) => i.id === 'inv-armani-grey')?.boxes).toBe(
      42,
    )
  })

  it('analyzes standalone tile returns (750 sold vs 720 paid back -> 30 handling retained) and adds boxes back to stock', () => {
    const inv = createInitialSampleInventory()
    const armani = inv.find((i) => i.id === 'inv-armani-grey')! // factory 560, selling 720

    // User scenario: sold 10 @ 750, returns 1 box after 5 days for 720 -> 30 retained!
    const a1 = analyzeStandaloneTileReturn(armani, 1, '720', '750')
    expect(a1.status).toBe('deducted')
    expect(a1.expectedSellingTotal.toFixed(2)).toBe('750.00')
    expect(a1.amountReturnedTotal.toFixed(2)).toBe('720.00')
    expect(a1.handlingRetainedTotal.toFixed(2)).toBe('30.00')
    expect(a1.handlingRetainedPct).toBeCloseTo(4.0, 2)
    expect(a1.diffVsFactoryTotal.toFixed(2)).toBe('160.00')

    // Overpaid check (> sold rate)
    const a2 = analyzeStandaloneTileReturn(armani, 1, '780', '750')
    expect(a2.status).toBe('overpaid')
    expect(a2.handlingRetainedTotal.toFixed(2)).toBe('-30.00')

    // Add +1 box back to stock without altering addedAt
    const updatedInv = addReturnedBoxesToInventory(inv, armani.id, 1)
    expect(
      updatedInv.find((i) => i.id === 'inv-armani-grey')?.boxes,
    ).toBe(armani.boxes + 1)
  })
})

describe('Production Hardening Pass invariants', () => {
  it('preserves soldBoxes and accumulates returnedBoxes across multiple returns before delete', () => {
    const inv = createInitialSampleInventory() // Armani starts at 42
    const afterSale = inv.map((i) =>
      i.id === 'inv-armani-grey' ? { ...i, boxes: 32 } : i,
    )
    const bill: SavedBill = {
      id: 'ret-inv-1',
      invoiceNumber: '09-12-2026-1',
      date: '2026-12-09',
      customerName: 'Kiran',
      customerPhone: '9876543210',
      villageSite: 'Tumkur',
      paymentMode: 'Cash',
      items: [
        {
          label: 'Hall',
          tileSize: '2 × 4 ft',
          tileDesignName: 'Armani Grey Glossy',
          boxes: 10,
          ratePerBox: '720.00',
          lineTotal: '7200.00',
          inventoryItemId: 'inv-armani-grey',
        },
      ],
      totalBoxes: 10,
      grandTotal: '7200.00',
      createdAt: '2026-12-09T10:00:00.000Z',
    }

    const r1 = applyBillBoxReturn(afterSale, bill, { 0: 3 }, '2026-12-09')
    expect(r1.updatedBill.items[0].soldBoxes).toBe(10)
    expect(r1.updatedBill.items[0].returnedBoxes).toBe(3)
    expect(r1.updatedBill.items[0].boxes).toBe(7)
    expect(
      r1.updatedInventory.find((i) => i.id === 'inv-armani-grey')?.boxes,
    ).toBe(35)

    const r2 = applyBillBoxReturn(
      r1.updatedInventory,
      r1.updatedBill,
      { 0: 2 },
      '2026-12-09',
    )
    expect(r2.updatedBill.items[0].soldBoxes).toBe(10)
    expect(r2.updatedBill.items[0].returnedBoxes).toBe(5)
    expect(r2.updatedBill.items[0].boxes).toBe(5)
    expect(
      r2.updatedInventory.find((i) => i.id === 'inv-armani-grey')?.boxes,
    ).toBe(37)

    const restored = restoreInventoryFromBill(
      r2.updatedInventory,
      r2.updatedBill,
    )
    expect(restored.find((i) => i.id === 'inv-armani-grey')?.boxes).toBe(42)
  })

  it('preserves all V2 bill fields through normalizeSavedBill and backup restore', () => {
    const inv = createInitialSampleInventory()
    const tiers = createDefaultProfitTiers()
    const v2Bill: SavedBill = {
      id: 'v2-1',
      invoiceNumber: '09-12-2026-2',
      date: '2026-12-09',
      customerName: 'Anil',
      customerPhone: '9876543210',
      villageSite: 'Sira',
      paymentMode: 'Cash',
      billType: 'exchange',
      paymentSplit: {
        cashPaid: '1000.00',
        upiPaid: '500.00',
        creditBalance: '1500.00',
      },
      customerId: 'cust-1',
      returnedItems: [
        {
          id: 'ex-1',
          inventoryItemId: 'inv-armani-grey',
          tileDesignName: 'Armani Grey Glossy',
          tileSize: '2 × 4 ft',
          boxesReturned: 2,
          ratePerBox: '700.00',
          lineTotal: '1400.00',
        },
      ],
      returnCreditTotal: '1400.00',
      newItemsTotal: '4400.00',
      netPayable: '3000.00',
      linkedAdvanceId: 'adv-123',
      excessAdvanceAmount: '200.00',
      smsSent: true,
      smsStatus: 'sent',
      smsSentAt: '2026-12-09T10:05:00.000Z',
      smsSkippedReason: '',
      smsTextPreview: 'Thanks for shopping',
      createdByUid: 'user-owner-1',
      items: [
        {
          id: 'li-1',
          label: 'Hall',
          tileSize: '2 × 4 ft',
          tileDesignName: 'Armani Grey Glossy',
          boxes: 6,
          soldBoxes: 6,
          returnedBoxes: 0,
          ratePerBox: '733.33',
          lineTotal: '4400.00',
          inventoryItemId: 'inv-armani-grey',
        },
      ],
      totalBoxes: 6,
      grandTotal: '3000.00',
      createdAt: '2026-12-09T10:00:00.000Z',
    }

    const backup = createFullShopBackup(inv, [v2Bill], 3, tiers)
    const restored = validateFullShopBackup(JSON.parse(JSON.stringify(backup)))
    expect(restored).not.toBeNull()
    const b = restored!.bills[0]
    expect(b.billType).toBe('exchange')
    expect(b.paymentSplit).toEqual(v2Bill.paymentSplit)
    expect(b.customerId).toBe('cust-1')
    expect(b.returnedItems).toHaveLength(1)
    expect(b.returnCreditTotal).toBe('1400.00')
    expect(b.newItemsTotal).toBe('4400.00')
    expect(b.netPayable).toBe('3000.00')
    expect(b.linkedAdvanceId).toBe('adv-123')
    expect(b.excessAdvanceAmount).toBe('200.00')
    expect(b.smsSent).toBe(true)
    expect(b.smsStatus).toBe('sent')
    expect(b.smsSentAt).toBe('2026-12-09T10:05:00.000Z')
    expect(b.smsSkippedReason).toBe('')
    expect(b.smsTextPreview).toBe('Thanks for shopping')
    expect(b.createdByUid).toBe('user-owner-1')
  })

  it('includes split-credit bills in FIFO payments, reminders, and box return adjustments', () => {
    const inv = createInitialSampleInventory()
    const splitBill: SavedBill = {
      id: 'split-1',
      invoiceNumber: '09-12-2026-3',
      date: '2026-12-09',
      customerName: 'Mahesh',
      customerPhone: '+91 98765-43210',
      villageSite: 'Pavagada',
      paymentMode: 'Cash',
      paymentSplit: {
        cashPaid: '2000.00',
        upiPaid: '1000.00',
        creditBalance: '4200.00',
      },
      items: [
        {
          label: 'Living',
          tileSize: '2 × 4 ft',
          tileDesignName: 'Armani Grey Glossy',
          boxes: 10,
          ratePerBox: '720.00',
          lineTotal: '7200.00',
          inventoryItemId: 'inv-armani-grey',
        },
      ],
      totalBoxes: 10,
      grandTotal: '7200.00',
      creditPayments: [],
      createdAt: '2026-12-09T10:00:00.000Z',
    }

    const key = normalizeCreditPersonKey('Mahesh', '09876543210')
    expect(key).toBe('mahesh|9876543210')
    expect(normalizeCreditPersonKey('Mahesh', '+91 98765-43210')).toBe(key)
    expect(normalizeCreditPersonKey('Mahesh', '919876543210')).toBe(key)
    expect(normalizeCreditPersonKey('Mahesh', '9876543210')).toBe(key)

    const paid = applyCustomerCreditPayment(
      [splitBill],
      key,
      '1200',
      '2026-12-10',
      'UPI',
    )
    expect(getBillCreditStatus(paid[0]).pending.toFixed(2)).toBe('3000.00')

    const reminded = markCustomerCreditReminded(paid, key, '2026-12-11')
    expect(reminded[0].lastReminderDate).toBe('2026-12-11')

    // Return 7 boxes (value 5040) -> grandTotal drops from 7200 to 2160 (< totalPaid 4200)
    const ret = applyBillBoxReturn(inv, reminded[0], { 0: 7 }, '2026-12-12')
    expect(ret.preview.refundDueToCustomer.toFixed(2)).toBe('2040.00')
    expect(getBillCreditStatus(ret.updatedBill).pending.toFixed(2)).toBe('0.00')
    expect(ret.updatedBill.paymentSplit?.creditBalance).toBe('0.00')
  })

  it('strips commas and clamps upward bargain overrides in evaluateBillProfit', () => {
    const inv = createInitialSampleInventory()
    const tiers = createDefaultProfitTiers()
    const lines = [
      {
        id: 'l1',
        label: 'Living',
        tileSize: '2 × 4 ft',
        boxes: 10,
        inventoryItemId: 'inv-armani-grey',
        tileDesignQuery: 'Armani Grey Glossy',
        ratePerBox: '720',
      },
    ]

    const commaRes = evaluateBillProfit(lines, inv, tiers, '6,800')
    expect(commaRes.finalTotal.toFixed(2)).toBe('6800.00')
    expect(commaRes.bargainDiscount.toFixed(2)).toBe('400.00')
    expect(commaRes.overallMarginPct?.toFixed(2)).toBe(
      commaRes.billNetProfitPct?.toFixed(2),
    )

    const upwardRes = evaluateBillProfit(lines, inv, tiers, '9,000')
    expect(upwardRes.finalTotal.toFixed(2)).toBe('7200.00')
    expect(upwardRes.bargainDiscount.toFixed(2)).toBe('0.00')
  })

  it('quarantines malformed profitTiers, employees, expenses, and customers in backup validation', () => {
    const inv = createInitialSampleInventory()
    const tiers = createDefaultProfitTiers()
    const rawBackup = {
      ...createFullShopBackup(inv, [], 1, tiers),
      checksum: undefined,
      profitTiers: [...tiers, { bad: true }],
      employees: [{ id: '', name: '' }],
      expenses: [{ id: 'exp-bad', amount: -10 }],
      customers: [{ id: 'cust-bad' }],
    }

    const detailed = validateFullShopBackupDetailed(rawBackup)
    expect(detailed.backup).not.toBeNull()
    expect(detailed.quarantine.map((q) => q.collection).sort()).toEqual([
      'customers',
      'employees',
      'expenses',
      'profitTiers',
    ])
  })
})
