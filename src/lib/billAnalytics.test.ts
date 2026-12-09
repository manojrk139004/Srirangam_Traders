import { describe, expect, it } from 'vitest'
import { computeBillAnalytics } from './billAnalytics'
import {
  addReturnedBoxesToInventory,
  applyCustomerCreditPayment,
  applyEmployeeHike,
  computeEmployeeSalaryForMonth,
  createInitialSampleInventory,
  type EmployeeProfile,
  type ExpenseEntry,
  normalizeCreditPersonKey,
  reverseReturnedBoxesFromInventory,
  type SavedBill,
  type TileReturnRecord,
} from './inventoryStore'

function makeBill(
  overrides: Partial<SavedBill> & Pick<SavedBill, 'id' | 'date' | 'items'>,
): SavedBill {
  const totalBoxes = overrides.items.reduce((s, i) => s + i.boxes, 0)
  const grandTotal = overrides.items
    .reduce((s, i) => s + Number(i.lineTotal), 0)
    .toFixed(2)
  return {
    invoiceNumber: overrides.invoiceNumber ?? overrides.id,
    customerName: overrides.customerName ?? 'Customer',
    customerPhone: overrides.customerPhone ?? '',
    villageSite: overrides.villageSite ?? 'Pavagada',
    paymentMode: overrides.paymentMode ?? 'Cash',
    totalBoxes,
    grandTotal,
    createdAt: `${overrides.date}T10:00:00.000Z`,
    ...overrides,
  }
}

describe('Bill summary & business KPI analytics', () => {
  it('computes today vs yesterday, month-over-month, whole year trend, best seller, and highest invoice', () => {
    const inv = createInitialSampleInventory().map((item) => ({
      ...item,
      addedAt: '2026-10-01T09:00:00.000Z',
    }))

    const bills: SavedBill[] = [
      // Previous month (Nov 2026)
      makeBill({
        id: 'b-nov',
        invoiceNumber: '15-11-2026-1',
        date: '2026-11-15',
        villageSite: 'YN Hosakote',
        paymentMode: 'Credit / Balance',
        items: [
          {
            label: 'Hall',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Alabaster White',
            boxes: 10,
            ratePerBox: '680.00',
            lineTotal: '6800.00',
            inventoryItemId: 'inv-alabaster-white',
          },
        ],
      }),
      // Yesterday (2026-12-02)
      makeBill({
        id: 'b-yest',
        invoiceNumber: '02-12-2026-2',
        date: '2026-12-02',
        villageSite: 'Pavagada',
        paymentMode: 'UPI',
        items: [
          {
            label: 'Living',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Armani Grey Glossy',
            boxes: 12,
            ratePerBox: '720.00',
            lineTotal: '8640.00',
            inventoryItemId: 'inv-armani-grey',
          },
        ],
      }),
      // Today (2026-12-03) — Highest invoice of Dec!
      makeBill({
        id: 'b-today',
        invoiceNumber: '03-12-2026-3',
        date: '2026-12-03',
        customerName: 'Kiran',
        villageSite: 'Pavagada',
        paymentMode: 'Cash',
        totalFactoryCost: '11640.00',
        netProfit: '3880.00',
        netProfitPct: '25.00',
        items: [
          {
            label: 'Living',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Armani Grey Glossy',
            boxes: 20,
            ratePerBox: '720.00',
            lineTotal: '14400.00',
            inventoryItemId: 'inv-armani-grey',
          },
          {
            label: 'Kitchen',
            tileSize: '2 × 2 ft',
            tileDesignName: 'Carrara Ivory Matt',
            boxes: 2,
            ratePerBox: '560.00',
            lineTotal: '1120.00',
            inventoryItemId: 'inv-carrara-ivory',
          },
        ],
      }),
    ]

    const report = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-03',
      selectedMonth: '2026-12',
      selectedYear: '2026',
      deadStockDays: 30,
    })

    // Today vs Yesterday
    expect(report.today.revenue.toFixed(2)).toBe('15520.00')
    expect(report.today.boxes).toBe(22)
    expect(report.yesterday.revenue.toFixed(2)).toBe('8640.00')
    expect(report.revenueDeltaVsYesterday.toFixed(2)).toBe('6880.00')

    // Current Month vs Previous Month
    expect(report.currentMonth.revenue.toFixed(2)).toBe('24160.00')
    expect(report.previousMonthMetrics.revenue.toFixed(2)).toBe('6800.00')
    expect(report.highestInvoiceInMonth?.invoiceNumber).toBe('03-12-2026-3')

    // Whole year 2026
    expect(report.yearTotalRevenue.toFixed(2)).toBe('30960.00')
    expect(report.monthlyTrendInYear).toHaveLength(12)
    expect(report.monthlyTrendInYear[10].revenue.toFixed(2)).toBe('6800.00') // Nov
    expect(report.monthlyTrendInYear[11].revenue.toFixed(2)).toBe('24160.00') // Dec

    // Best selling tile design
    expect(report.bestSellingDesign?.name).toBe('Armani Grey Glossy')
    expect(report.bestSellingDesign?.boxesSold).toBe(32)

    // Dead stock (added 2026-10-01 -> 63d > 60d = serious dead stock as of 2026-12-03)
    const statuarioDead = report.deadStockItems.find(
      (d) => d.item.name === 'Statuario Gold',
    )
    expect(statuarioDead?.deadSeverity).toBe('serious')
    expect(
      report.deadStockItems.some((d) => d.item.name === 'Armani Grey Glossy'),
    ).toBe(false)

    // Slow-moving tile (Carrara Ivory Matt sold only 2 vs 28 in stock -> 6.67% turnover, 63d > 60d = serious)
    const carraraSlow = report.slowMovingItems.find(
      (s) => s.item.name === 'Carrara Ivory Matt',
    )
    expect(carraraSlow?.turnoverSeverity).toBe('serious')

    // Credit tracking
    expect(report.pendingCreditBills).toHaveLength(1)
    expect(report.totalCreditAmount.toFixed(2)).toBe('6800.00')

    // Tracked net profit aggregation
    expect(report.today.profitTrackedBills).toBe(1)
    expect(report.today.trackedNetProfit.toFixed(2)).toBe('3880.00')
    expect(report.today.trackedNetProfitPct).toBeCloseTo(25.0, 2)
    expect(report.yearProfitTrackedBills).toBe(1)
    expect(report.yearTrackedNetProfit.toFixed(2)).toBe('3880.00')
  })

  it('applies >30d medium and >60d serious age rule to both dead stock and turnover', () => {
    const baseInv = createInitialSampleInventory()
    const freshZero = {
      ...baseInv[2], // Statuario Gold (0 sales)
      id: 'tile-fresh-0d',
      name: 'Fresh Tile 10d',
      boxes: 40,
      addedAt: '2026-11-24T09:00:00.000Z', // 10 days old on 2026-12-04
    }
    const boundary30 = {
      ...baseInv[2],
      id: 'tile-30d',
      name: 'Boundary 30d',
      boxes: 40,
      addedAt: '2026-11-04T09:00:00.000Z', // exactly 30 days -> NOT above 30 -> excluded
    }
    const medium45 = {
      ...baseInv[3],
      id: 'tile-medium-45d',
      name: 'Medium Dead 45d',
      boxes: 50,
      addedAt: '2026-10-20T09:00:00.000Z', // 45 days -> Medium
    }
    const serious65 = {
      ...baseInv[4],
      id: 'tile-serious-65d',
      name: 'Serious Dead 65d',
      boxes: 50,
      addedAt: '2026-09-30T09:00:00.000Z', // 65 days -> Serious
    }
    const slowFresh15d = {
      ...baseInv[0],
      id: 'slow-fresh-15d',
      name: 'Slow Fresh 15d',
      boxes: 50,
      addedAt: '2026-11-19T09:00:00.000Z', // 15d -> excluded from slow-moving
    }
    const slowMedium40d = {
      ...baseInv[0],
      id: 'slow-medium-40d',
      name: 'Slow Medium 40d',
      boxes: 50,
      addedAt: '2026-10-25T09:00:00.000Z', // 40d -> Medium slow-moving
    }
    const slowSerious70d = {
      ...baseInv[0],
      id: 'slow-serious-70d',
      name: 'Slow Serious 70d',
      boxes: 50,
      addedAt: '2026-09-25T09:00:00.000Z', // 70d -> Serious slow-moving
    }

    const bills: SavedBill[] = [
      makeBill({
        id: 'b-slow',
        date: '2026-12-01',
        items: [
          {
            label: 'R1',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Slow Fresh 15d',
            boxes: 2,
            ratePerBox: '720.00',
            lineTotal: '1440.00',
            inventoryItemId: 'slow-fresh-15d',
          },
          {
            label: 'R2',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Slow Medium 40d',
            boxes: 2,
            ratePerBox: '720.00',
            lineTotal: '1440.00',
            inventoryItemId: 'slow-medium-40d',
          },
          {
            label: 'R3',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Slow Serious 70d',
            boxes: 2,
            ratePerBox: '720.00',
            lineTotal: '1440.00',
            inventoryItemId: 'slow-serious-70d',
          },
        ],
      }),
    ]

    const report = computeBillAnalytics(
      bills,
      [
        freshZero,
        boundary30,
        medium45,
        serious65,
        slowFresh15d,
        slowMedium40d,
        slowSerious70d,
      ],
      { referenceDate: '2026-12-04', selectedMonth: '2026-12', selectedYear: '2026' },
    )

    // <= 30d excluded even with default options
    expect(report.deadStockItems.map((d) => d.item.id)).toEqual([
      'tile-serious-65d',
      'tile-medium-45d',
    ])
    expect(report.deadStockItems[0].deadSeverity).toBe('serious')
    expect(report.deadStockItems[1].deadSeverity).toBe('medium')

    // Turnover slow-moving follows exact same >30d (medium) & >60d (serious) rule
    expect(report.slowMovingItems.map((s) => s.item.id)).toEqual([
      'slow-serious-70d',
      'slow-medium-40d',
    ])
    expect(report.slowMovingItems[0].turnoverSeverity).toBe('serious')
    expect(report.slowMovingItems[1].turnoverSeverity).toBe('medium')
  })

  it('tracks Credits Given KPI, ledger payments, and every-7-day reminders per person', () => {
    const inv = createInitialSampleInventory()
    const bills: SavedBill[] = [
      makeBill({
        id: 'c-due',
        date: '2026-11-20', // 14 days before 2026-12-04 -> Week 2 reminder due
        customerName: 'Suresh',
        customerPhone: '98450 22222',
        paymentMode: 'Credit / Balance',
        grandTotal: '10000.00',
        amountPaidInitial: '2000.00', // Credits Given = 8000
        creditPayments: [
          {
            id: 'p1',
            date: '2026-11-26', // 8 days before 2026-12-04 -> >7d since last payment -> reminder due!
            amount: '3000.00',
            mode: 'UPI',
            createdAt: '2026-11-26T10:00:00.000Z',
          },
        ],
        items: [],
      }),
      makeBill({
        id: 'c-fresh',
        date: '2026-12-01', // 3 days ago -> next reminder in 4 days
        customerName: 'Mahesh',
        customerPhone: '98450 33333',
        paymentMode: 'Credit / Balance',
        grandTotal: '6000.00',
        amountPaidInitial: '1000.00', // Credits Given = 5000
        creditPayments: [],
        items: [],
      }),
    ]

    const report = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-04',
      selectedMonth: '2026-12',
      selectedYear: '2026',
    })

    expect(report.totalCreditsGiven.toFixed(2)).toBe('13000.00')
    expect(report.totalCreditRecovered.toFixed(2)).toBe('3000.00')
    expect(report.totalCreditAmount.toFixed(2)).toBe('10000.00')
    expect(report.creditBillCount).toBe(2)

    expect(report.creditRemindersDue).toHaveLength(1)
    expect(report.creditRemindersDue[0].customerName).toBe('Suresh')
    expect(report.creditRemindersDue[0].totalPending.toFixed(2)).toBe('5000.00')
    expect(report.creditRemindersDue[0].isReminderDue).toBe(true)
    expect(report.creditRemindersDue[0].reminderCycle).toBe(1)

    const mahesh = report.creditLedger.find((c) => c.customerName === 'Mahesh')
    expect(mahesh?.isReminderDue).toBe(false)
    expect(mahesh?.nextReminderInDays).toBe(4)

    // If Suresh was reminded today (2026-12-04), reminder snoozes for 7 days until 2026-12-11
    const afterRemind = bills.map((b) =>
      b.id === 'c-due' ? { ...b, lastReminderDate: '2026-12-04' } : b,
    )
    const reportDay4 = computeBillAnalytics(afterRemind, inv, {
      referenceDate: '2026-12-04',
    })
    expect(reportDay4.creditRemindersDue).toHaveLength(0)

    const reportDay11 = computeBillAnalytics(afterRemind, inv, {
      referenceDate: '2026-12-11',
    })
    expect(
      reportDay11.creditRemindersDue.some((c) => c.customerName === 'Suresh'),
    ).toBe(true)
  })

  it('deducts employee salaries (pro-rata working days & hikes), rent, godown, electricity, EMI & misc to compute Pure Net In Hand', () => {
    const inv = createInitialSampleInventory()
    const emp1: EmployeeProfile = {
      id: 'emp-1',
      name: 'Ravi',
      role: 'Sales',
      joiningDate: '2026-06-01',
      monthlySalary: '12000.00',
      defaultWorkingDays: 30,
      daysWorkedByMonth: { '2026-12': 25 }, // 25/30 * 12000 = 10000
      hikeCount: 0,
      hikeHistory: [],
      isActive: true,
      createdAt: '2026-06-01T09:00:00.000Z',
    }
    const hikedEmp1 = applyEmployeeHike(
      emp1,
      '15000',
      '2026-12-01',
      'Performance hike',
    )
    expect(hikedEmp1.hikeCount).toBe(1)
    expect(hikedEmp1.monthlySalary).toBe('15000.00')
    // 25/30 * 15000 = 12500.00 in Dec 2026
    expect(
      computeEmployeeSalaryForMonth(hikedEmp1, '2026-12').toFixed(2),
    ).toBe('12500.00')

    const emp2: EmployeeProfile = {
      id: 'emp-2',
      name: 'Kiran',
      role: 'Godown',
      joiningDate: '2026-12-01',
      monthlySalary: '10000.00',
      defaultWorkingDays: 30, // full month in Dec, 0 in Nov (hadn't joined)
      hikeCount: 0,
      hikeHistory: [],
      isActive: true,
      createdAt: '2026-12-01T09:00:00.000Z',
    }
    expect(computeEmployeeSalaryForMonth(emp2, '2026-11').toFixed(2)).toBe(
      '0.00',
    )
    expect(computeEmployeeSalaryForMonth(emp2, '2026-12').toFixed(2)).toBe(
      '10000.00',
    )

    const expenses: ExpenseEntry[] = [
      {
        id: 'ex-shop',
        title: 'Main Showroom Rent',
        category: 'Shop Rent',
        amount: '15000.00',
        frequency: 'monthly',
        date: '2026-12-01',
        createdAt: '2026-12-01T09:00:00.000Z',
      },
      {
        id: 'ex-godown',
        title: 'Godown Rent',
        category: 'Godown Rent',
        amount: '8000.00',
        frequency: 'monthly',
        date: '2026-12-01',
        createdAt: '2026-12-01T09:00:00.000Z',
      },
      {
        id: 'ex-eb',
        title: 'EB Bill',
        category: 'Electricity',
        amount: '2500.00',
        frequency: 'one-time',
        date: '2026-12-04',
        createdAt: '2026-12-04T09:00:00.000Z',
      },
      {
        id: 'ex-emi',
        title: 'Tempo EMI',
        category: 'EMI',
        amount: '12000.00',
        frequency: 'monthly',
        date: '2026-12-01',
        createdAt: '2026-12-01T09:00:00.000Z',
      },
      {
        id: 'ex-misc',
        title: 'Unloading & Tea',
        category: 'Miscellaneous',
        amount: '1500.00',
        frequency: 'one-time',
        date: '2026-12-05',
        createdAt: '2026-12-05T09:00:00.000Z',
      },
    ]

    // Total Dec Overhead = Staff (12500 + 10000 = 22500) + Expenses (15000+8000+2500+12000+1500 = 39000) = 61500
    // Month Tile Net Profit = 80000 -> Pure Net In Hand = 80000 - 61500 = 18500!
    const bills: SavedBill[] = [
      makeBill({
        id: 'dec-sale',
        date: '2026-12-05',
        grandTotal: '320000.00',
        totalFactoryCost: '240000.00',
        netProfit: '80000.00',
        netProfitPct: '25.00',
        items: [],
      }),
    ]

    const report = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-05',
      selectedMonth: '2026-12',
      selectedYear: '2026',
      employees: [hikedEmp1, emp2],
      expenses,
    })

    expect(report.monthOperations.activeEmployeeCount).toBe(2)
    expect(report.monthOperations.staffPayroll.toFixed(2)).toBe('22500.00')
    expect(report.monthOperations.operatingExpenses.toFixed(2)).toBe(
      '39000.00',
    )
    expect(report.monthOperations.totalOverhead.toFixed(2)).toBe('61500.00')
    expect(report.currentMonth.trackedNetProfit.toFixed(2)).toBe('80000.00')
    expect(report.monthPureNetInHand.toFixed(2)).toBe('18500.00')
  })

  it('realizes credit profit only on paid portion, updates immediately on ledger payment, and deducts tile returns from sales & net profit', () => {
    const inv = createInitialSampleInventory()
    const bills: SavedBill[] = [
      makeBill({
        id: 'cr-manoj',
        date: '2026-12-05',
        customerName: 'Manoj',
        customerPhone: '9110277681',
        paymentMode: 'Credit / Balance',
        grandTotal: '100000.00',
        amountPaidInitial: '12000.00', // 88,000 unpaid credit; 12k < 20k profit -> 12k realized Dec 5, 8k unlocks Dec 6
        creditPayments: [],
        totalFactoryCost: '80000.00',
        netProfit: '20000.00',
        netProfitPct: '20.00',
        items: [],
      }),
    ]

    // Before ledger payment: Sales billed = 100k, Collected = 12k, Realized Net = 12k (Profit-First up to paid cash), 8k pending credit profit
    const beforePay = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-05',
      selectedMonth: '2026-12',
      selectedYear: '2026',
    })
    expect(beforePay.today.revenue.toFixed(2)).toBe('100000.00')
    expect(beforePay.today.collectedAmount.toFixed(2)).toBe('12000.00')
    expect(beforePay.today.trackedNetProfit.toFixed(2)).toBe('12000.00')
    expect(beforePay.today.pendingCreditProfit.toFixed(2)).toBe('8000.00')

    // Manoj pays the remaining 88,000 in ledger on 2026-12-06 -> Today (Dec 6) gets 88k collected & unlocks remaining 8k profit, Month gets full 20k profit!
    const pk = normalizeCreditPersonKey('Manoj', '9110277681')
    const afterLedgerBills = applyCustomerCreditPayment(
      bills,
      pk,
      '88000',
      '2026-12-06',
      'Cash',
    )
    const afterPay = computeBillAnalytics(afterLedgerBills, inv, {
      referenceDate: '2026-12-06',
      selectedMonth: '2026-12',
      selectedYear: '2026',
    })
    expect(afterPay.today.collectedAmount.toFixed(2)).toBe('88000.00')
    expect(afterPay.today.trackedNetProfit.toFixed(2)).toBe('8000.00')
    expect(afterPay.currentMonth.collectedAmount.toFixed(2)).toBe('100000.00')
    expect(afterPay.currentMonth.trackedNetProfit.toFixed(2)).toBe('20000.00')
    expect(afterPay.currentMonth.pendingCreditProfit.toFixed(2)).toBe('0.00')

    // Log a return on 2026-12-06: 1 box sold @ 750, factory 560, paid back 720 -> deducts 720 from Sales/Collected & 160 from Net Profit!
    const tileReturns: TileReturnRecord[] = [
      {
        id: 'tr-1',
        date: '2026-12-06',
        inventoryItemId: 'inv-armani-grey',
        tileDesignName: 'Armani Grey Glossy',
        tileSize: '2 × 4 ft',
        boxesReturned: 1,
        amountReturnedTotal: '720.00',
        returnedPerBox: '720.00',
        normalSellingRate: '750.00',
        factoryRate: '560.00',
        handlingRetainedTotal: '30.00',
        handlingRetainedPerBox: '30.00',
        reason: 'Waiting charge',
        refundMode: 'Cash',
        createdAt: '2026-12-06T12:00:00.000Z',
      },
    ]
    const withReturn = computeBillAnalytics(afterLedgerBills, inv, {
      referenceDate: '2026-12-06',
      selectedMonth: '2026-12',
      selectedYear: '2026',
      tileReturns,
    })
    expect(withReturn.currentMonth.revenue.toFixed(2)).toBe('99280.00') // 100000 - 720
    expect(withReturn.currentMonth.collectedAmount.toFixed(2)).toBe('99280.00')
    expect(withReturn.currentMonth.trackedNetProfit.toFixed(2)).toBe(
      '19840.00', // 20000 + (560 - 720)
    )
  })

  it('reconciles 8k credit bill / 4k UPI initial via Profit-First (+4k Net & Pure In Hand immediately) and full ledger recovery', () => {
    const inv = createInitialSampleInventory()
    const targetTile = inv[0] // 2 x 4 ft
    const bills: SavedBill[] = [
      makeBill({
        id: 'bill-8k-credit',
        date: '2026-12-05',
        customerName: 'Ramesh',
        customerPhone: '9845000001',
        paymentMode: 'Credit / Balance',
        amountPaidInitial: '4000.00',
        initialPaidMode: 'UPI',
        totalFactoryCost: '4000.00',
        netProfit: '4000.00',
        creditPayments: [],
        items: [
          {
            label: `${targetTile.name} — Floor`,
            tileSize: targetTile.size,
            tileDesignName: targetTile.name,
            boxes: 10,
            ratePerBox: '800.00',
            lineTotal: '8000.00',
            inventoryItemId: targetTile.id,
          },
        ],
      }),
    ]

    const expenses: ExpenseEntry[] = [
      {
        id: 'exp-rent-8k',
        title: 'Shop Rent',
        category: 'Shop Rent',
        amount: '10000.00',
        date: '2026-12-01',
        frequency: 'monthly',
        note: '',
        createdAt: '2026-12-01T09:00:00.000Z',
      },
    ]

    const beforeSettle = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-05',
      selectedMonth: '2026-12',
      selectedYear: '2026',
      expenses,
    })

    // Profit-First: Billing earned 4k net; 4k UPI paid unlocks all 4k Net Profit & Pure In Hand immediately!
    expect(beforeSettle.today.revenue.toFixed(2)).toBe('8000.00')
    expect(beforeSettle.today.collectedAmount.toFixed(2)).toBe('4000.00')
    expect(beforeSettle.today.earnedNetProfit.toFixed(2)).toBe('4000.00')
    expect(beforeSettle.today.trackedNetProfit.toFixed(2)).toBe('4000.00')
    expect(beforeSettle.today.pendingCreditProfit.toFixed(2)).toBe('0.00')
    expect(beforeSettle.monthPureNetInHand.toFixed(2)).toBe('-6000.00') // 4000 - 10000 expense

    // Payment Mode Split reflects actual 4,000 UPI collected + 4,000 still pending Credit
    const upiRow1 = beforeSettle.paymentBreakdown.find((p) => p.mode === 'UPI')
    const creditRow1 = beforeSettle.paymentBreakdown.find(
      (p) => p.mode === 'Credit / Balance',
    )
    expect(upiRow1?.revenue.toFixed(2)).toBe('4000.00')
    expect(creditRow1?.revenue.toFixed(2)).toBe('4000.00')

    // Settle remaining 4k via Cash in Ledger on 2026-12-07 -> Cash collected & Cash split rise by 4k, Net Profit stays 4k (no double count)
    const pk = normalizeCreditPersonKey('Ramesh', '9845000001')
    const settledBills = applyCustomerCreditPayment(
      bills,
      pk,
      '4000',
      '2026-12-07',
      'Cash',
    )
    const afterSettle = computeBillAnalytics(settledBills, inv, {
      referenceDate: '2026-12-07',
      selectedMonth: '2026-12',
      selectedYear: '2026',
      expenses,
    })

    expect(afterSettle.currentMonth.collectedAmount.toFixed(2)).toBe('8000.00')
    expect(afterSettle.currentMonth.earnedNetProfit.toFixed(2)).toBe('4000.00')
    expect(afterSettle.currentMonth.trackedNetProfit.toFixed(2)).toBe('4000.00')
    expect(afterSettle.currentMonth.pendingCreditProfit.toFixed(2)).toBe('0.00')
    expect(afterSettle.monthPureNetInHand.toFixed(2)).toBe('-6000.00')
    expect(afterSettle.totalCreditAmount.toFixed(2)).toBe('0.00')

    const upiRow2 = afterSettle.paymentBreakdown.find((p) => p.mode === 'UPI')
    const cashRow2 = afterSettle.paymentBreakdown.find((p) => p.mode === 'Cash')
    const creditRow2 = afterSettle.paymentBreakdown.find(
      (p) => p.mode === 'Credit / Balance',
    )
    expect(upiRow2?.revenue.toFixed(2)).toBe('4000.00')
    expect(cashRow2?.revenue.toFixed(2)).toBe('4000.00')
    expect(creditRow2?.revenue.toFixed(2)).toBe('0.00')
    expect(creditRow2?.billCount).toBe(0)
  })

  it('syncs tile returns across payment split, best seller, size breakdown, stock velocity, and return-delete stock reversal', () => {
    const inv = createInitialSampleInventory()
    const tile2x4 = inv.find((t) => t.size === '2 × 4 ft')!
    const tile2x2 = inv.find((t) => t.size === '2 × 2 ft')!

    const bills: SavedBill[] = [
      makeBill({
        id: 'cash-bill',
        date: '2026-12-05',
        paymentMode: 'Cash',
        totalFactoryCost: '5000.00',
        netProfit: '2500.00',
        items: [
          {
            label: `${tile2x4.name} — Floor`,
            tileSize: tile2x4.size,
            tileDesignName: tile2x4.name,
            boxes: 10,
            ratePerBox: '750.00',
            lineTotal: '7500.00',
            inventoryItemId: tile2x4.id,
          },
        ],
      }),
      makeBill({
        id: 'upi-bill',
        date: '2026-12-05',
        paymentMode: 'UPI',
        totalFactoryCost: '3500.00',
        netProfit: '1500.00',
        items: [
          {
            label: `${tile2x2.name} — Floor`,
            tileSize: tile2x2.size,
            tileDesignName: tile2x2.name,
            boxes: 10,
            ratePerBox: '500.00',
            lineTotal: '5000.00',
            inventoryItemId: tile2x2.id,
          },
        ],
      }),
    ]

    const tileReturns: TileReturnRecord[] = [
      {
        id: 'ret-sync-1',
        date: '2026-12-06',
        inventoryItemId: tile2x4.id,
        tileDesignName: tile2x4.name,
        tileSize: tile2x4.size,
        boxesReturned: 3,
        amountReturnedTotal: '2160.00',
        returnedPerBox: '720.00',
        normalSellingRate: '750.00',
        factoryRate: '500.00',
        handlingRetainedTotal: '90.00',
        handlingRetainedPerBox: '30.00',
        reason: 'Customer returned 3 boxes',
        refundMode: 'Cash',
        createdAt: '2026-12-06T10:00:00.000Z',
      },
    ]

    const report = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-06',
      selectedMonth: '2026-12',
      selectedYear: '2026',
      tileReturns,
    })

    // Net All-Time Revenue: 7500 + 5000 - 2160 = 10340.00
    expect(report.allTimeRevenue.toFixed(2)).toBe('10340.00')
    expect(report.allTimeBoxes).toBe(17)

    // Payment Mode Split strictly equals Net All-Time Revenue (Cash 7500-2160=5340, UPI 5000)
    const cashSplit = report.paymentBreakdown.find((p) => p.mode === 'Cash')
    const upiSplit = report.paymentBreakdown.find((p) => p.mode === 'UPI')
    expect(cashSplit?.revenue.toFixed(2)).toBe('5340.00')
    expect(upiSplit?.revenue.toFixed(2)).toBe('5000.00')
    const splitSum = report.paymentBreakdown.reduce(
      (s, p) => s + p.revenue.toNumber(),
      0,
    )
    expect(splitSum).toBeCloseTo(10340, 2)

    // Best Seller flips cleanly to 2x2 ft (10 net boxes) over 2x4 ft (10 - 3 = 7 net boxes)
    expect(report.bestSellingDesign?.name).toBe(tile2x2.name)
    expect(report.bestSellingDesign?.boxesSold).toBe(10)
    const returnedTilePerf = report.topSellingTiles.find(
      (t) => t.name === tile2x4.name,
    )
    expect(returnedTilePerf?.boxesSold).toBe(7)
    expect(returnedTilePerf?.revenue.toFixed(2)).toBe('5340.00')

    // Size Breakdown sums strictly to Net All-Time Revenue
    const size2x4 = report.sizeBreakdown.find((s) => s.size === '2 × 4 ft')
    expect(size2x4?.boxesSold).toBe(7)
    expect(size2x4?.revenue.toFixed(2)).toBe('5340.00')
    const sizeSum = report.sizeBreakdown.reduce(
      (s, r) => s + r.revenue.toNumber(),
      0,
    )
    expect(sizeSum).toBeCloseTo(10340, 2)

    // Inventory Health velocity uses net 7 sold boxes instead of 10
    const allHealthRows = [
      ...report.deadStockItems,
      ...report.slowMovingItems,
      ...report.fastReorderAlerts,
    ]
    const health2x4 = allHealthRows.find((h) => h.item.id === tile2x4.id)
    if (health2x4) {
      expect(health2x4.boxesSoldLast30Days).toBe(7)
    }

    // Inventory stock addition + return delete reversal round-trips identically
    const afterAddStock = addReturnedBoxesToInventory(inv, tile2x4.id, 3)
    expect(afterAddStock.find((t) => t.id === tile2x4.id)?.boxes).toBe(
      tile2x4.boxes + 3,
    )
    const afterReverseStock = reverseReturnedBoxesFromInventory(
      afterAddStock,
      tile2x4.id,
      3,
    )
    expect(afterReverseStock.find((t) => t.id === tile2x4.id)?.boxes).toBe(
      tile2x4.boxes,
    )
  })

  it('includes split-payment credit bills in credit ledger, 7-day reminders, and locked margin', () => {
    const inv = createInitialSampleInventory()
    const bills: SavedBill[] = [
      makeBill({
        id: 'split-cr-1',
        date: '2026-11-20',
        customerName: 'Anand',
        customerPhone: '98450 44444',
        paymentMode: 'Cash',
        grandTotal: '10000.00',
        paymentSplit: {
          cashPaid: '2000.00',
          upiPaid: '1000.00',
          creditBalance: '7000.00',
        },
        totalFactoryCost: '6000.00',
        netProfit: '4000.00',
        netProfitPct: '40.00',
        creditPayments: [],
        items: [],
      }),
    ]

    const report = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-04',
      selectedMonth: '2026-12',
      selectedYear: '2026',
    })

    expect(report.creditBillCount).toBe(1)
    expect(report.totalCreditsGiven.toFixed(2)).toBe('7000.00')
    expect(report.totalCreditAmount.toFixed(2)).toBe('7000.00')
    expect(report.creditLedger).toHaveLength(1)
    expect(report.creditLedger[0].customerName).toBe('Anand')
    expect(report.creditLedger[0].totalInitialPaid.toFixed(2)).toBe('3000.00')
    expect(report.creditLedger[0].totalPending.toFixed(2)).toBe('7000.00')
    expect(report.creditRemindersDue).toHaveLength(1)
    expect(report.creditRemindersDue[0].customerName).toBe('Anand')
    expect(report.totalOutstandingLockedMargin.toFixed(2)).toBe('1000.00')
    expect(report.outstandingLockedMarginBillCount).toBe(1)
  })

  it('surfaces uncosted revenue separately while keeping trackedNetProfitPct accurate for mixed costed/uncosted bills', () => {
    const inv = createInitialSampleInventory()
    const bills: SavedBill[] = [
      makeBill({
        id: 'mixed-1',
        date: '2026-12-05',
        paymentMode: 'Cash',
        grandTotal: '8900.00', // 8000 costed + 900 uncosted
        totalFactoryCost: '5000.00',
        netProfit: '3000.00',
        netProfitPct: '37.50',
        items: [
          {
            label: 'Floor',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Armani Grey Glossy',
            boxes: 10,
            ratePerBox: '800.00',
            lineTotal: '8000.00',
            inventoryItemId: 'inv-armani-grey',
          },
          {
            label: 'Adhesive',
            tileSize: '-',
            tileDesignName: 'Tile Adhesive 20kg',
            boxes: 2,
            ratePerBox: '450.00',
            lineTotal: '900.00',
            inventoryItemId: '',
          },
        ],
      }),
      makeBill({
        id: 'uncosted-only-1',
        date: '2026-12-05',
        paymentMode: 'UPI',
        grandTotal: '1100.00',
        items: [
          {
            label: 'Grout',
            tileSize: '-',
            tileDesignName: 'Epoxy Grout',
            boxes: 2,
            ratePerBox: '550.00',
            lineTotal: '1100.00',
            inventoryItemId: '',
          },
        ],
      }),
    ]

    const report = computeBillAnalytics(bills, inv, {
      referenceDate: '2026-12-05',
      selectedMonth: '2026-12',
      selectedYear: '2026',
    })

    expect(report.today.revenue.toFixed(2)).toBe('10000.00')
    expect(report.today.costedRevenue.toFixed(2)).toBe('8000.00')
    expect(report.today.uncostedRevenue.toFixed(2)).toBe('2000.00')
    expect(report.today.trackedNetProfit.toFixed(2)).toBe('3000.00')
    expect(report.today.trackedNetProfitPct).toBeCloseTo(37.5, 2)
    expect(report.yearUncostedRevenue.toFixed(2)).toBe('2000.00')
  })
})
