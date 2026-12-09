import { beforeEach, describe, expect, it, vi } from 'vitest'

// In-memory mock Firestore store
const mockStore = new Map<string, Record<string, unknown>>()
const mockDocsForGetDocs: Array<{ id: string; data: () => Record<string, unknown> }> = []
let recordedQueryConstraints: Array<{ type: string; args: unknown[] }> = []

vi.mock('./firebase', () => ({
  isFirebaseConfigured: true,
  db: { __isMockDb: true },
  auth: { currentUser: { uid: 'user-owner-1' } },
}))

vi.mock('firebase/firestore', () => {
  const doc = (_db: unknown, ...segments: string[]) => ({
    path: segments.join('/'),
    id: segments[segments.length - 1],
  })
  const collection = (_db: unknown, name: string) => ({
    path: name,
  })
  const where = (...args: unknown[]) => ({ type: 'where', args })
  const orderBy = (...args: unknown[]) => ({ type: 'orderBy', args })
  const limit = (...args: unknown[]) => ({ type: 'limit', args })
  const startAfter = (...args: unknown[]) => ({ type: 'startAfter', args })
  const query = (colRef: { path: string }, ...constraints: Array<{ type: string; args: unknown[] }>) => {
    recordedQueryConstraints = constraints
    return { colRef, constraints }
  }
  const serverTimestamp = () => 'SERVER_TIMESTAMP'

  const getDoc = async (ref: { path: string; id: string }) => {
    const data = mockStore.get(ref.path)
    return {
      id: ref.id,
      exists: () => data !== undefined,
      data: () => data,
    }
  }

  const getDocs = async () => ({
    docs: mockDocsForGetDocs,
  })

  const setDoc = async (
    ref: { path: string },
    data: Record<string, unknown>,
    options?: { merge?: boolean },
  ) => {
    const existing = mockStore.get(ref.path)
    if (options?.merge && existing) {
      mockStore.set(ref.path, { ...existing, ...data })
    } else {
      mockStore.set(ref.path, { ...data })
    }
  }

  const deleteDoc = async (ref: { path: string }) => {
    mockStore.delete(ref.path)
  }

  const runTransaction = async (
    _db: unknown,
    callback: (tx: {
      get: (ref: { path: string; id: string }) => Promise<{
        id: string
        exists: () => boolean
        data: () => Record<string, unknown> | undefined
      }>
      set: (ref: { path: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => void
      update: (ref: { path: string }, data: Record<string, unknown>) => void
      delete: (ref: { path: string }) => void
    }) => Promise<unknown>,
  ) => {
    const stagedWrites: Array<() => void> = []
    const tx = {
      get: async (ref: { path: string; id: string }) => {
        const data = mockStore.get(ref.path)
        return {
          id: ref.id,
          exists: () => data !== undefined,
          data: () => data,
        }
      },
      set: (ref: { path: string }, data: Record<string, unknown>, options?: { merge?: boolean }) => {
        stagedWrites.push(() => {
          const existing = mockStore.get(ref.path)
          if (options?.merge && existing) {
            mockStore.set(ref.path, { ...existing, ...data })
          } else {
            mockStore.set(ref.path, { ...data })
          }
        })
      },
      update: (ref: { path: string }, data: Record<string, unknown>) => {
        stagedWrites.push(() => {
          const existing = mockStore.get(ref.path) ?? {}
          mockStore.set(ref.path, { ...existing, ...data })
        })
      },
      delete: (ref: { path: string }) => {
        stagedWrites.push(() => {
          mockStore.delete(ref.path)
        })
      },
    }
    const result = await callback(tx)
    for (const fn of stagedWrites) {
      fn()
    }
    return result
  }

  const onSnapshot = vi.fn(() => () => {})
  const writeBatch = vi.fn(() => ({
    set: vi.fn(),
    delete: vi.fn(),
    commit: vi.fn(async () => {}),
  }))

  return {
    collection,
    deleteDoc,
    doc,
    getDoc,
    getDocs,
    limit,
    onSnapshot,
    orderBy,
    query,
    runTransaction,
    serverTimestamp,
    setDoc,
    startAfter,
    where,
    writeBatch,
  }
})

import {
  computeAdvanceBookingStockDeltas,
  computeExchangeTotals,
  confirmBillTransaction,
  confirmExchangeBillTransaction,
  convertAdvanceToBillTransaction,
  createAdvanceBookingTransaction,
  deleteBillTransaction,
  fetchOlderBills,
  formatBillSmsPreview,
  logDamagedStockTransaction,
  normalizeCustomerDocId,
  releaseAdvanceBookingTransaction,
  updateAdvanceBookingTransaction,
  updateNextInvoiceSerial,
} from './firestoreSync'
import type { AdvanceBookingItem, SavedBill } from './inventoryStore'

describe('normalizeCustomerDocId', () => {
  it('normalizes 10-digit phone to cust_<10digits>', () => {
    expect(normalizeCustomerDocId('Ramesh', '9876543210')).toBe('cust_9876543210')
    expect(normalizeCustomerDocId('Ramesh', '+91 98765-43210')).toBe('cust_9876543210')
    expect(normalizeCustomerDocId('Ramesh', '09876543210')).toBe('cust_9876543210')
  })

  it('falls back to normalized customerName slug when phone is blank', () => {
    expect(normalizeCustomerDocId('Ramesh Kumar', '')).toBe('cust_name_ramesh_kumar')
    expect(normalizeCustomerDocId('  Sri & Sons!  ', undefined)).toBe('cust_name_sri_sons')
    expect(normalizeCustomerDocId('', '')).toBe('cust_name_walk_in')
  })
})

describe('formatBillSmsPreview', () => {
  it('formats standard bill with payment split breakdown', () => {
    const preview = formatBillSmsPreview({
      invoiceNumber: 'INV-2026-0001',
      customerName: 'Karthik',
      grandTotal: '1500.50',
      paymentSplit: {
        cashPaid: '500.00',
        upiPaid: '700.50',
        creditBalance: '300.00',
      },
      billType: 'standard',
    })
    expect(preview).toContain('Sri Rangam Traders')
    expect(preview).toContain('Karthik')
    expect(preview).toContain('INV-2026-0001')
    expect(preview).toContain('Rs.1500.50')
    expect(preview).toContain('Cash Rs.500.00')
    expect(preview).toContain('UPI Rs.700.50')
    expect(preview).toContain('Balance Due Rs.300.00')
  })

  it('omits zero split amounts and includes exchange/advance labels', () => {
    const exchangePreview = formatBillSmsPreview({
      invoiceNumber: 'INV-2026-0002',
      customerName: 'Suresh',
      grandTotal: '250.00',
      paymentSplit: {
        cashPaid: '250.00',
        upiPaid: '0.00',
        creditBalance: '0.00',
      },
      billType: 'exchange',
    })
    expect(exchangePreview).toContain('(Exchange)')
    expect(exchangePreview).toContain('Cash Rs.250.00')
    expect(exchangePreview).not.toContain('UPI')
    expect(exchangePreview).not.toContain('Balance Due')
  })
})

describe('computeAdvanceBookingStockDeltas', () => {
  const makeItem = (
    id: string,
    inventoryItemId: string | null,
    boxes: number,
  ): AdvanceBookingItem => ({
    id,
    inventoryItemId,
    tileDesignName: 'Marble',
    tileSize: '2 × 4 ft',
    boxes,
    ratePerBox: '400.00',
    lineTotal: String(boxes * 400),
  })

  it('computes newBoxes - oldBoxes delta per inventoryItemId', () => {
    const oldItems = [
      makeItem('1', 'tile-a', 10),
      makeItem('2', 'tile-b', 5),
      makeItem('3', null, 3),
    ]
    const newItems = [
      makeItem('1', 'tile-a', 14), // +4
      makeItem('4', 'tile-c', 6),  // +6
      // tile-b removed -> -5
    ]
    const deltas = computeAdvanceBookingStockDeltas(oldItems, newItems)
    expect(deltas.get('tile-a')).toBe(4)
    expect(deltas.get('tile-b')).toBe(-5)
    expect(deltas.get('tile-c')).toBe(6)
    expect(deltas.size).toBe(3)
  })
})

describe('computeExchangeTotals', () => {
  it('calculates return credit, new items total, discount, and net payable with Decimal precision', () => {
    const res = computeExchangeTotals(
      [
        {
          inventoryItemId: 'tile-old',
          tileDesignName: 'Old Tile',
          tileSize: '2 × 2 ft',
          boxesReturned: 3,
          ratePerBox: '123.45',
          lineTotal: '370.35',
        },
      ],
      [
        {
          boxes: 4,
          ratePerBox: '250.10',
          lineTotal: '1000.40',
        },
      ],
      '30.05',
    )
    expect(res.returnCreditTotal).toBe('370.35')
    expect(res.newItemsTotal).toBe('1000.40')
    expect(res.discountAmount).toBe('30.05')
    expect(res.netPayable).toBe('600.00')
  })

  it('floors netPayable at 0.00 when return credit exceeds new items total', () => {
    const res = computeExchangeTotals(
      [
        {
          inventoryItemId: 'tile-old',
          tileDesignName: 'Old Tile',
          tileSize: '2 × 2 ft',
          boxesReturned: 10,
          ratePerBox: '500.00',
          lineTotal: '5000.00',
        },
      ],
      [
        {
          boxes: 2,
          ratePerBox: '400.00',
          lineTotal: '800.00',
        },
      ],
    )
    expect(res.netPayable).toBe('0.00')
  })
})

describe('Firestore V2 transactions & pagination', () => {
  beforeEach(() => {
    mockStore.clear()
    mockDocsForGetDocs.length = 0
    recordedQueryConstraints = []

    mockStore.set('meta/counters', { nextInvoiceSerial: 10 })
    mockStore.set('tiles_public/tile-1', {
      id: 'tile-1',
      name: 'Ivory Gloss',
      size: '2 × 4 ft',
      boxesInStock: 50,
      boxes: 50,
      defaultRate: '500.00',
    })
    mockStore.set('tiles_pricing/tile-1', {
      id: 'tile-1',
      factoryRate: '320.50',
      defaultRate: '500.00',
    })
    mockStore.set('tiles_public/tile-2', {
      id: 'tile-2',
      name: 'Slate Matte',
      size: '2 × 2 ft',
      boxesInStock: 20,
      boxes: 20,
      defaultRate: '400.00',
    })
  })

  it('fetchOlderBills uses startAfter cursor and reports hasMore accurately', async () => {
    for (let i = 1; i <= 3; i++) {
      mockDocsForGetDocs.push({
        id: `bill_${i}`,
        data: () => ({ id: `bill_${i}`, date: `2026-12-0${i}`, grandTotal: '100.00' }),
      })
    }
    const fakeCursor = { id: 'bill_cursor' } as never
    const res = await fetchOlderBills({
      role: 'owner',
      pageSize: 2,
      cursor: fakeCursor,
      beforeDate: '2026-12-09',
    })

    expect(res.bills).toHaveLength(2)
    expect(res.hasMore).toBe(true)
    expect(res.lastCursor?.id).toBe('bill_2')
    expect(recordedQueryConstraints.some((c) => c.type === 'startAfter')).toBe(true)
    expect(recordedQueryConstraints.some((c) => c.type === 'limit' && c.args[0] === 3)).toBe(true)
  })

  it('confirmBillTransaction deducts stock, sets SMS pending when phone is present, and updates customer', async () => {
    const result = await confirmBillTransaction({
      bill: {
        date: '2026-12-09',
        customerName: 'Arun',
        customerPhone: '9876543210',
        villageSite: 'Srirangam',
        paymentMode: 'Credit / Balance',
        paymentSplit: {
          cashPaid: '1000.00',
          upiPaid: '500.00',
          creditBalance: '1000.00',
        },
        items: [
          {
            id: 'line-1',
            label: 'Ivory Gloss',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Ivory Gloss',
            boxes: 5,
            ratePerBox: '500.00',
            lineTotal: '2500.00',
            inventoryItemId: 'tile-1',
          },
        ],
        totalBoxes: 5,
        grandTotal: '2500.00',
      },
    })

    expect(result.serial).toBe(10)
    expect(result.bill.smsSent).toBe(false)
    expect(result.bill.smsStatus).toBe('pending')
    expect(result.bill.smsTextPreview).toContain('Arun')
    expect(result.bill.customerId).toBe('cust_9876543210')
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(45)
    expect(mockStore.get('meta/counters')?.nextInvoiceSerial).toBe(11)
    expect(mockStore.get('customers/cust_9876543210')?.name).toBe('Arun')
  })

  it('confirmBillTransaction marks smsStatus=skipped_no_phone and smsSkippedReason=no_phone when phone is blank', async () => {
    const result = await confirmBillTransaction({
      bill: {
        date: '2026-12-09',
        customerName: 'Walk In',
        customerPhone: '',
        villageSite: '',
        paymentMode: 'Cash',
        items: [
          {
            id: 'line-1',
            label: 'Ivory Gloss',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Ivory Gloss',
            boxes: 2,
            ratePerBox: '500.00',
            lineTotal: '1000.00',
            inventoryItemId: 'tile-1',
          },
        ],
        totalBoxes: 2,
        grandTotal: '1000.00',
      },
    })

    expect(result.bill.smsSent).toBe(false)
    expect(result.bill.smsStatus).toBe('skipped_no_phone')
    expect(result.bill.smsSentAt).toBeNull()
    expect(result.bill.smsSkippedReason).toBe('no_phone')
    expect(result.bill.customerId).toBe('cust_name_walk_in')
    expect(result.bill.paymentSplit).toEqual({
      cashPaid: '1000.00',
      upiPaid: '0.00',
      creditBalance: '0.00',
    })
  })

  it('advance booking lifecycle: create -> update delta -> convert without double deduction', async () => {
    const booking = await createAdvanceBookingTransaction({
      id: 'adv-1',
      customerName: 'Bala',
      customerPhone: '9123456789',
      villageSite: 'Trichy',
      items: [
        {
          id: 'ai-1',
          inventoryItemId: 'tile-1',
          tileDesignName: 'Ivory Gloss',
          tileSize: '2 × 4 ft',
          boxes: 10,
          ratePerBox: '500.00',
          lineTotal: '5000.00',
        },
      ],
      subtotal: '5000.00',
      advanceAmount: '2000.00',
      paymentSplit: { cashPaid: '2000.00', upiPaid: '0.00', creditBalance: '0.00' },
      holdDays: 7,
      bookedDate: '2026-12-09',
      expiresAt: '2026-12-16',
    })
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(40)

    // Update boxes from 10 to 15 (+5 delta)
    await updateAdvanceBookingTransaction(booking.id, {
      items: [
        {
          id: 'ai-1',
          inventoryItemId: 'tile-1',
          tileDesignName: 'Ivory Gloss',
          tileSize: '2 × 4 ft',
          boxes: 15,
          ratePerBox: '500.00',
          lineTotal: '7500.00',
        },
      ],
      subtotal: '7500.00',
    })
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(35)

    // Insufficient stock check on update
    await expect(
      updateAdvanceBookingTransaction(booking.id, {
        items: [
          {
            id: 'ai-1',
            inventoryItemId: 'tile-1',
            tileDesignName: 'Ivory Gloss',
            tileSize: '2 × 4 ft',
            boxes: 100,
            ratePerBox: '500.00',
            lineTotal: '50000.00',
          },
        ],
      }),
    ).rejects.toThrow(/Insufficient stock/)

    // Convert to bill: stock stays 35 (no double deduction)
    const { bill, booking: converted } = await convertAdvanceToBillTransaction(booking.id, {
      cashPaid: '1000.00',
      upiPaid: '4500.00',
      creditBalance: '0.00',
    })
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(35)
    expect(bill.billType).toBe('advance_converted')
    expect(bill.linkedAdvanceId).toBe('adv-1')
    expect(bill.paymentSplit).toEqual({
      cashPaid: '3000.00',
      upiPaid: '4500.00',
      creditBalance: '0.00',
    })
    expect(converted.status).toBe('converted')
    expect(converted.finalBillId).toBe(bill.id)

    // Deleting the converted bill reverts booking to active and writes auditLog
    const audit = await deleteBillTransaction(bill.id, 'user-owner-1')
    expect(audit.action).toBe('delete_bill')
    expect(mockStore.get('advanceBookings/adv-1')?.status).toBe('active')
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(35)
  })

  it('releaseAdvanceBookingTransaction restores locked boxes to tiles_public', async () => {
    await createAdvanceBookingTransaction({
      id: 'adv-rel',
      customerName: 'Mani',
      villageSite: 'Lalgudi',
      items: [
        {
          id: 'ai-1',
          inventoryItemId: 'tile-2',
          tileDesignName: 'Slate Matte',
          tileSize: '2 × 2 ft',
          boxes: 8,
          ratePerBox: '400.00',
          lineTotal: '3200.00',
        },
      ],
      subtotal: '3200.00',
      advanceAmount: '1000.00',
      paymentSplit: { cashPaid: '1000.00', upiPaid: '0.00', creditBalance: '0.00' },
      holdDays: 5,
      bookedDate: '2026-12-09',
      expiresAt: '2026-12-14',
    })
    expect(mockStore.get('tiles_public/tile-2')?.boxesInStock).toBe(12)

    const released = await releaseAdvanceBookingTransaction('adv-rel', 'expired_released')
    expect(released.status).toBe('expired_released')
    expect(mockStore.get('tiles_public/tile-2')?.boxesInStock).toBe(20)
  })

  it('confirmExchangeBillTransaction adjusts both returned and replacement stock', async () => {
    const { bill } = await confirmExchangeBillTransaction({
      date: '2026-12-09',
      customerName: 'Vijay',
      customerPhone: '9000011111',
      returnedItems: [
        {
          inventoryItemId: 'tile-2',
          tileDesignName: 'Slate Matte',
          tileSize: '2 × 2 ft',
          boxesReturned: 4,
          ratePerBox: '400.00',
          lineTotal: '1600.00',
        },
      ],
      newItems: [
        {
          id: 'ex-1',
          label: 'Ivory Gloss',
          tileSize: '2 × 4 ft',
          tileDesignName: 'Ivory Gloss',
          boxes: 6,
          ratePerBox: '500.00',
          lineTotal: '3000.00',
          inventoryItemId: 'tile-1',
        },
      ],
      paymentSplit: {
        cashPaid: '1400.00',
        upiPaid: '0.00',
        creditBalance: '0.00',
      },
    })

    expect(bill.billType).toBe('exchange')
    expect(bill.returnCreditTotal).toBe('1600.00')
    expect(bill.newItemsTotal).toBe('3000.00')
    expect(bill.netPayable).toBe('1400.00')
    expect(mockStore.get('tiles_public/tile-2')?.boxesInStock).toBe(24)
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(44)
  })

  it('logDamagedStockTransaction deducts boxes and computes factoryCostLoss from tiles_pricing', async () => {
    const adj = await logDamagedStockTransaction({
      id: 'adj-1',
      date: '2026-12-09',
      inventoryItemId: 'tile-1',
      damagedBoxes: 3,
      reason: 'Unloading',
    })

    expect(adj.factoryCostLoss).toBe('961.50') // 3 * 320.50
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(47)
    expect((mockStore.get('stockAdjustments/adj-1') as { reason: string }).reason).toBe('Unloading')
  })

  it('updateNextInvoiceSerial updates meta/counters and rejects invalid serials', async () => {
    await updateNextInvoiceSerial(42)
    expect(mockStore.get('meta/counters')?.nextInvoiceSerial).toBe(42)
    await expect(updateNextInvoiceSerial(0)).rejects.toThrow()
  })

  it('deleteBillTransaction restores standard bill stock and logs audit entry', async () => {
    const { bill } = await confirmBillTransaction({
      bill: {
        date: '2026-12-09',
        customerName: 'Kumar',
        customerPhone: '9888877777',
        villageSite: 'Trichy',
        paymentMode: 'Cash',
        items: [
          {
            id: 'l-1',
            label: 'Ivory Gloss',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Ivory Gloss',
            boxes: 5,
            ratePerBox: '500.00',
            lineTotal: '2500.00',
            inventoryItemId: 'tile-1',
          },
        ],
        totalBoxes: 5,
        grandTotal: '2500.00',
      },
    })
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(45)

    const audit = await deleteBillTransaction(bill.id, 'owner-uid')
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(50)
    expect(mockStore.has(`bills/${bill.id}`)).toBe(false)
    expect((mockStore.get(`auditLog/${audit.id}`) as SavedBill | undefined)).toBeDefined()
  })

  it('confirmExchangeBillTransaction rejects mismatched payment split beyond ±0.01 and accepts within ±0.01', async () => {
    await expect(
      confirmExchangeBillTransaction({
        date: '2026-12-09',
        customerName: 'Selvam',
        customerPhone: '9876501234',
        returnedItems: [
          {
            inventoryItemId: 'tile-2',
            tileDesignName: 'Walnut Matte',
            tileSize: '2 × 2 ft',
            boxesReturned: 2,
            ratePerBox: '400.00',
            lineTotal: '800.00',
          },
        ],
        newItems: [
          {
            id: 'ex-line-1',
            label: 'Ivory Gloss',
            tileSize: '2 × 4 ft',
            tileDesignName: 'Ivory Gloss',
            boxes: 3,
            ratePerBox: '500.00',
            lineTotal: '1500.00',
            inventoryItemId: 'tile-1',
          },
        ],
        paymentSplit: {
          cashPaid: '500.00',
          upiPaid: '100.00',
          creditBalance: '0.00', // 600 vs netPayable 700 -> mismatch
        },
      }),
    ).rejects.toThrow(/Payment split mismatch on exchange/)

    // Stock and serial must remain untouched after aborted transaction
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(50)
    expect(mockStore.get('tiles_public/tile-2')?.boxesInStock).toBe(20)
    expect(mockStore.get('meta/counters')?.nextInvoiceSerial).toBe(10)

    // Within ±0.01 tolerance (699.99 vs 700.00) succeeds
    const okRes = await confirmExchangeBillTransaction({
      date: '2026-12-09',
      customerName: 'Selvam',
      customerPhone: '9876501234',
      returnedItems: [
        {
          inventoryItemId: 'tile-2',
          tileDesignName: 'Walnut Matte',
          tileSize: '2 × 2 ft',
          boxesReturned: 2,
          ratePerBox: '400.00',
          lineTotal: '800.00',
        },
      ],
      newItems: [
        {
          id: 'ex-line-2',
          label: 'Ivory Gloss',
          tileSize: '2 × 4 ft',
          tileDesignName: 'Ivory Gloss',
          boxes: 3,
          ratePerBox: '500.00',
          lineTotal: '1500.00',
          inventoryItemId: 'tile-1',
        },
      ],
      paymentSplit: {
        cashPaid: '500.00',
        upiPaid: '199.99',
        creditBalance: '0.00',
      },
    })

    expect(okRes.bill.netPayable).toBe('700.00')
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(47)
    expect(mockStore.get('tiles_public/tile-2')?.boxesInStock).toBe(22)
  })

  it('releaseAdvanceBookingTransaction with expired_released restores locked stock and logs audit entry', async () => {
    const booking = await createAdvanceBookingTransaction({
      id: 'adv-exp-1',
      customerName: 'Ramesh',
      customerPhone: '9123456789',
      villageSite: 'Madurai',
      items: [
        {
          id: 'ai-exp-1',
          inventoryItemId: 'tile-1',
          tileDesignName: 'Ivory Gloss',
          tileSize: '2 × 4 ft',
          boxes: 8,
          ratePerBox: '500.00',
          lineTotal: '4000.00',
        },
      ],
      subtotal: '4000.00',
      advanceAmount: '1000.00',
      paymentSplit: { cashPaid: '1000.00', upiPaid: '0.00', creditBalance: '0.00' },
      holdDays: 7,
      bookedDate: '2026-12-01',
      expiresAt: '2026-12-08',
    })
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(42)

    const released = await releaseAdvanceBookingTransaction(booking.id, 'expired_released')
    expect(released.status).toBe('expired_released')
    expect(mockStore.get('tiles_public/tile-1')?.boxesInStock).toBe(50)

    const auditEntries = Array.from(mockStore.entries())
      .filter(([k]) => k.startsWith('auditLog/'))
      .map(([, v]) => v as { action: string; entityId: string })
    expect(auditEntries.some((e) => e.action === 'advance_released' && e.entityId === booking.id)).toBe(true)
  })
})
