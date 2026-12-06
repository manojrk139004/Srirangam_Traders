import Decimal from 'decimal.js'
import { describe, expect, it } from 'vitest'
import { computeBillAnalytics } from './billAnalytics'
import {
  calculateBathroom,
  createDefaultBathroomState,
  LAYER_ORDER,
} from './bathroomCalculator'
import {
  applyCustomerCreditPayment,
  createDefaultProfitTiers,
  createInitialSampleInventory,
  deductInventoryStock,
  evaluateBillProfit,
  formatAutoInvoiceNumber,
  getBillCreditStatus,
  type InventoryItem,
  markCustomerCreditReminded,
  normalizeCreditPersonKey,
  type PaymentMode,
  type SavedBill,
  validateImportedInventory,
} from './inventoryStore'
import {
  calculateEstimate,
  Fraction,
  parseNonNegativeDecimal,
  PRESET_TILES,
  type RoomEntry,
  type SizeBillingConfig,
  type TileSpec,
} from './tileCalculator'

describe('100-Customer & 100-Scenario Stress Suite (Zero Math Drift)', () => {
  it('validates 100 diverse Room & Skirting scenarios including leading-dot decimals', () => {
    const customTile: TileSpec = {
      id: 'custom-800',
      name: '800 × 800 mm',
      width: '2.625',
      height: '2.625',
      unit: 'ft',
      piecesPerBox: 2,
      isCustom: true,
    }
    const tiles = [...PRESET_TILES, customTile]

    // Verify leading-dot parity ('.5' == '0.5')
    expect(parseNonNegativeDecimal('.5').toString()).toBe('0.5')
    expect(Fraction.fromDecimalInput('.75')?.toDecimal().toString()).toBe('0.75')

    for (let s = 1; s <= 100; s++) {
      const tile = tiles[s % tiles.length]
      const lStr = s % 10 === 0 ? `.5` : `${8 + (s % 15)}.${(s * 3) % 10}`
      const bStr = `${6 + (s % 12)}.${(s * 7) % 10}`
      const includeSkirting = s % 2 === 0
      const rounding = s % 3 === 0 ? 'floor' : 'ceil'
      const price = s % 5 === 0 ? '.5' : String(450 + s * 5)

      const rooms: RoomEntry[] = [
        {
          id: `r-${s}`,
          name: `Room ${s}`,
          lengthFt: lStr,
          breadthFt: bStr,
          tileId: tile.id,
        },
      ]
      const billing: Record<string, SizeBillingConfig> = {
        [`r-${s}`]: { rounding, pricePerBox: price, includeSkirting },
      }

      const est = calculateEstimate(rooms, tiles, billing)
      expect(est.validRoomCount).toBe(1)
      const row = est.sizeRows[0]
      expect(row.floorBoxes).toBeLessThanOrEqual(row.ceilBoxes)

      const exactDec = row.totalExactBoxes.toDecimal()
      expect(Number.isFinite(exactDec.toNumber())).toBe(true)
      expect(exactDec.gte(row.floorBoxes)).toBe(true)
      expect(exactDec.lte(row.ceilBoxes)).toBe(true)

      const expectedFinal =
        rounding === 'floor' ? row.floorBoxes : row.ceilBoxes
      expect(row.finalBoxes).toBe(expectedFinal)
      expect(est.grandTotalBoxes).toBe(expectedFinal)

      const expectedAmt = parseNonNegativeDecimal(price).times(expectedFinal)
      expect(est.grandTotalAmount.eq(expectedAmt)).toBe(true)
    }
  })

  it('validates 100 Bathroom Concept scenarios including extreme door+window overlaps', () => {
    for (let i = 1; i <= 100; i++) {
      const base = createDefaultBathroomState()
      const totalRows = (i % 9) + 3 // 3 to 11 ft height
      const state = {
        ...base,
        inputMode: (i % 2 === 0 ? 'walls' : 'rect') as 'rect' | 'walls',
        length: String(5 + (i % 8)),
        breadth: String(4 + (i % 6)),
        walls: [
          String(4 + (i % 6)),
          String(5 + (i % 5)),
          String(4 + (i % 6)),
          String(5 + (i % 5)),
        ] as [string, string, string, string],
        totalRows,
        doorWidth: i % 15 === 0 ? '25' : String(2 + (i % 3) * 0.5), // triggers perimeter overflow cap
        doorHeight: String(Math.min(totalRows, 6 + (i % 3))),
        winWidth: i % 4 === 0 ? '0' : String(1.5 + (i % 3)),
        winHeight: i % 4 === 0 ? '0' : String(1 + (i % 2)),
        wallPcsPerBox: (i % 2 === 0 ? 5 : 6) as 5 | 6,
        wastagePercent: [0, 5, 10][i % 3],
        includeFloor: i % 3 === 0,
        floorLength: String(5 + (i % 8)),
        floorBreadth: String(4 + (i % 6)),
        floorPcsPerBox: ([8, 9, 10] as const)[i % 3],
        boxRate: String(380 + i * 2),
      }

      const calc = calculateBathroom(state)

      // Exact wall area conservation: Gross - TotalDeduction === TotalNetWallArea
      const diff = calc.grossWallArea
        .minus(calc.totalDeduction)
        .minus(calc.totalNetWallArea)
        .abs()
      expect(diff.lte(new Decimal('0.000001'))).toBe(true)
      expect(calc.totalNetWallArea.gte(0)).toBe(true)
      expect(calc.totalDeduction.lte(calc.grossWallArea)).toBe(true)

      const layerAreaSum = LAYER_ORDER.reduce(
        (acc, k) => acc.plus(calc.categoryStats[k].netArea),
        new Decimal(0),
      )
      expect(
        layerAreaSum.minus(calc.totalNetWallArea).abs().lte(new Decimal('0.000001')),
      ).toBe(true)

      for (const k of LAYER_ORDER) {
        const st = calc.categoryStats[k]
        expect(st.piecesSupplied).toBe(st.boxesNeeded * state.wallPcsPerBox)
        expect(st.sparePieces).toBe(st.piecesSupplied - st.wholeTilesNeeded)
        expect(st.sparePieces).toBeGreaterThanOrEqual(0)
      }

      expect(calc.grandRupees.toFixed(2)).toBe(
        new Decimal(state.boxRate).times(calc.grandTotalBoxes).toFixed(2),
      )
    }
  })

  it('simulates 100 unique customers across Cash/UPI/Credit, bargain discounts, FIFO ledger payments, 7-day reminders & KPIs', () => {
    // Prepare high-stock inventory preserved with 45d and 70d ages
    let inv: InventoryItem[] = createInitialSampleInventory().map((item, idx) => ({
      ...item,
      boxes: 2500 + idx * 100,
      addedAt: idx % 2 === 0 ? '2026-09-20T09:00:00.000Z' : '2026-10-18T09:00:00.000Z',
      updatedAt: '2026-12-01T09:00:00.000Z',
    }))

    // Verify validateImportedInventory preserves addedAt
    const reimported = validateImportedInventory(JSON.parse(JSON.stringify(inv)))
    expect(reimported).not.toBeNull()
    expect(reimported![0].addedAt).toBe('2026-09-20T09:00:00.000Z')

    const tiers = createDefaultProfitTiers()
    let bills: SavedBill[] = []
    let expectedTotalRevenue = new Decimal(0)
    let expectedTotalCreditsGiven = new Decimal(0)
    let expectedTotalRecovered = new Decimal(0)
    const villages = ['Pavagada', 'YN Hosakote', 'Nagalmadike', 'Thirumani', 'Kiranagi']

    for (let c = 1; c <= 100; c++) {
      const tileA = inv[c % 6] // keep some tiles unsold for dead stock checks if > 6
      const tileB = inv[(c + 1) % 6]
      const boxesA = 4 + (c % 8)
      const boxesB = 3 + (c % 5)
      const rateA = Number(tileA.defaultRate || '600')
      const rateB = Number(tileB.defaultRate || '500')

      const billLines = [
        {
          id: `c${c}-l1`,
          label: 'Living',
          tileSize: tileA.size,
          boxes: boxesA,
          inventoryItemId: tileA.id,
          tileDesignQuery: tileA.name,
          ratePerBox: String(rateA),
        },
        {
          id: `c${c}-l2`,
          label: 'Bedroom',
          tileSize: tileB.size,
          boxes: boxesB,
          inventoryItemId: tileB.id,
          tileDesignQuery: tileB.name,
          ratePerBox: String(rateB),
        },
      ]

      // Every 4th customer bargains 5% off; every 10th customer mixes an uncosted item!
      if (c % 10 === 0) {
        billLines.push({
          id: `c${c}-l3`,
          label: 'Adhesive Bag',
          tileSize: '-',
          boxes: 2,
          inventoryItemId: '',
          tileDesignQuery: 'Tile Adhesive 20kg',
          ratePerBox: '450',
        } as typeof billLines[number] & { inventoryItemId: string })
      }

      const rawSubtotal = billLines.reduce(
        (s, l) => s + Number(l.ratePerBox) * l.boxes,
        0,
      )
      const bargainTotal =
        c % 4 === 0 ? String(Math.round(rawSubtotal * 0.95)) : ''
      const evalRes = evaluateBillProfit(billLines, inv, tiers, bargainTotal)

      // Exactness check: at minSafeFinalTotal, profit % equals thresholdPct
      if (evalRes.minSafeFinalTotal && evalRes.thresholdPct > 0) {
        const atMinSafe = evaluateBillProfit(
          billLines,
          inv,
          tiers,
          evalRes.minSafeFinalTotal.toFixed(6),
        )
        expect(
          atMinSafe.billNetProfitPct?.toNumber(),
        ).toBeCloseTo(evalRes.thresholdPct, 3)
      }

      // Deduct inventory stock & ensure addedAt NEVER resets!
      const prevAddedAt = inv[0].addedAt
      inv = deductInventoryStock(inv, billLines)
      expect(inv[0].addedAt).toBe(prevAddedAt)

      // Spread dates across Nov & early Dec 2026 so some credit bills are 14d+, 7d+, <7d
      const dayOffset = c % 28 // Nov 6 .. Dec 3 / Dec 4
      const billDate =
        c <= 50
          ? `2026-11-${String(Math.min(30, 1 + dayOffset)).padStart(2, '0')}`
          : `2026-12-${String(1 + (c % 4)).padStart(2, '0')}`

      const modes: PaymentMode[] = ['Cash', 'UPI', 'Credit / Balance']
      const paymentMode = modes[c % 3]
      const initialPaid =
        paymentMode === 'Credit / Balance'
          ? evalRes.finalTotal.times(0.3).toDecimalPlaces(2)
          : evalRes.finalTotal

      const creditGiven =
        paymentMode === 'Credit / Balance'
          ? evalRes.finalTotal.minus(initialPaid)
          : new Decimal(0)

      expectedTotalRevenue = expectedTotalRevenue.plus(evalRes.finalTotal)
      expectedTotalCreditsGiven = expectedTotalCreditsGiven.plus(creditGiven)

      const saved: SavedBill = {
        id: `stress-bill-${c}`,
        invoiceNumber: formatAutoInvoiceNumber(billDate, c),
        date: billDate,
        customerName: `Customer ${c}`,
        customerPhone: `98450${String(10000 + c)}`,
        villageSite: villages[c % villages.length],
        paymentMode,
        items: billLines.map((l) => ({
          label: l.label,
          tileSize: l.tileSize,
          tileDesignName: l.tileDesignQuery,
          boxes: l.boxes,
          ratePerBox: Number(l.ratePerBox).toFixed(2),
          lineTotal: (Number(l.ratePerBox) * l.boxes).toFixed(2),
          inventoryItemId: l.inventoryItemId || null,
        })),
        totalBoxes: billLines.reduce((s, l) => s + l.boxes, 0),
        subtotalBeforeDiscount: evalRes.calculatedSubtotal.toFixed(2),
        discountAmount: evalRes.bargainDiscount.toFixed(2),
        grandTotal: evalRes.finalTotal.toFixed(2),
        amountPaidInitial: initialPaid.toFixed(2),
        creditPayments: paymentMode === 'Credit / Balance' ? [] : undefined,
        totalFactoryCost: evalRes.totalFactoryCost.toFixed(2),
        netProfit: evalRes.totalNetProfit.toFixed(2),
        netProfitPct: evalRes.billNetProfitPct?.toFixed(2),
        createdAt: `${billDate}T12:00:00.000Z`,
      }
      bills.push(saved)

      // Half of credit customers return and make a partial/full ledger payment!
      if (paymentMode === 'Credit / Balance' && c % 6 === 0) {
        const pk = normalizeCreditPersonKey(saved.customerName, saved.customerPhone)
        const payAmt = creditGiven.times(0.5).toDecimalPlaces(2)
        bills = applyCustomerCreditPayment(
          bills,
          pk,
          payAmt,
          '2026-12-03',
          c % 12 === 0 ? 'UPI' : 'Cash',
          'Ledger test',
        )
        expectedTotalRecovered = expectedTotalRecovered.plus(payAmt)
      }

      // Some credit customers get marked reminded
      if (paymentMode === 'Credit / Balance' && c % 9 === 0) {
        const pk = normalizeCreditPersonKey(saved.customerName, saved.customerPhone)
        bills = markCustomerCreditReminded(bills, pk, '2026-12-04')
      }
    }

    const report = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-04',
      selectedMonth: '2026-12',
      selectedYear: '2026',
    })

    // Strict financial conservation checks across all 100 customers
    expect(report.allTimeBills).toBe(100)
    expect(report.allTimeRevenue.toFixed(2)).toBe(expectedTotalRevenue.toFixed(2))
    expect(report.totalCreditsGiven.toFixed(2)).toBe(
      expectedTotalCreditsGiven.toFixed(2),
    )
    expect(report.totalCreditRecovered.toFixed(2)).toBe(
      expectedTotalRecovered.toFixed(2),
    )
    expect(report.totalCreditAmount.toFixed(2)).toBe(
      expectedTotalCreditsGiven.minus(expectedTotalRecovered).toFixed(2),
    )

    // Size breakdown revenue reconciles to total shop revenue even after 25 bargained bills!
    const sizeRevSum = report.sizeBreakdown.reduce(
      (s, row) => s.plus(row.revenue),
      new Decimal(0),
    )
    expect(sizeRevSum.minus(report.allTimeRevenue).abs().lte(new Decimal('0.05'))).toBe(
      true,
    )

    // Every credit person satisfies Initial + Later + Pending == BilledAmount & Given == Later + Pending
    for (const person of report.creditLedger) {
      expect(
        person.totalInitialPaid
          .plus(person.totalLaterPaid)
          .plus(person.totalPending)
          .toFixed(2),
      ).toBe(person.totalBilledAmount.toFixed(2))
      expect(
        person.totalLaterPaid.plus(person.totalPending).toFixed(2),
      ).toBe(person.totalCreditsGiven.toFixed(2))
      expect(person.totalPending.gte(0)).toBe(true)

      if (person.isReminderDue) {
        expect(person.daysSincePendingAnchor).toBeGreaterThanOrEqual(7)
        expect(person.totalPending.gt(0)).toBe(true)
      }
    }

    // No bill has negative pending or NaN
    for (const b of bills) {
      const st = getBillCreditStatus(b)
      expect(st.pending.gte(0)).toBe(true)
      expect(Number.isFinite(st.pending.toNumber())).toBe(true)
    }

    // Stock remained >= 0 everywhere
    for (const item of inv) {
      expect(item.boxes).toBeGreaterThanOrEqual(0)
    }
  })
})
