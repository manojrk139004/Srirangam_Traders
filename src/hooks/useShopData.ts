import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Decimal from 'decimal.js'
import type { User } from 'firebase/auth'
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore'
import {
  DEFAULT_APPROVAL_RULES,
  type ApprovalRules,
  type DraftBillRecord,
} from '../lib/approvalWorkflow'
import { isFirebaseConfigured } from '../lib/firebase'
import {
  confirmExchangeBillTransaction,
  convertAdvanceToBillTransaction,
  createAdvanceBookingTransaction,
  fetchOlderBills,
  logDamagedStockTransaction,
  migrateLocalStorageToFirestoreOnce,
  releaseAdvanceBookingTransaction,
  subscribeShopData,
  updateAdvanceBookingTransaction,
  updateNextInvoiceSerial,
  type CreateAdvanceBookingInput,
  type LogDamagedStockInput,
  type UpdateAdvanceBookingInput,
  type UserRole,
} from '../lib/firestoreSync'
import type { ExchangeConfirmInput } from '../components/ReturnsTab'
import {
  BILLS_STORAGE_KEY,
  EMPLOYEES_STORAGE_KEY,
  EXPENSES_STORAGE_KEY,
  INVOICE_SEQ_STORAGE_KEY,
  INVENTORY_STORAGE_KEY,
  PROFIT_TIERS_STORAGE_KEY,
  TILE_RETURNS_STORAGE_KEY,
  formatAutoInvoiceNumber,
  generateId,
  loadEmployees,
  loadExpenses,
  loadInventory,
  loadNextInvoiceSerial,
  loadProfitTiers,
  loadSavedBills,
  loadTileReturns,
  saveBills,
  saveEmployees,
  saveExpenses,
  saveInventory,
  saveNextInvoiceSerial,
  saveProfitTiers,
  saveTileReturns,
  type AdvanceBooking,
  type AuditLogEntry,
  type EmployeeProfile,
  type ExpenseEntry,
  type InventoryItem,
  type PaymentSplit,
  type ProfitThresholdTier,
  type SavedBill,
  type StockAdjustment,
  type TileReturnRecord,
} from '../lib/inventoryStore'

Decimal.set({ precision: 30, rounding: Decimal.ROUND_HALF_UP })

export interface OwnerToastPayload {
  id: string
  title: string
  body: string
}

export interface UseShopDataOptions {
  user: User | null
  role: UserRole | null
  isOwner: boolean
  onSyncError?: (scope: string, error: Error) => void
  onNewDraftToast?: (toast: OwnerToastPayload) => void
}

export function useShopData({
  user,
  role,
  isOwner,
  onSyncError,
  onNewDraftToast,
}: UseShopDataOptions) {
  const [inventory, setInventory] = useState<InventoryItem[]>(() =>
    loadInventory(),
  )
  const [recentBills, setRecentBills] = useState<SavedBill[]>(() =>
    loadSavedBills(),
  )
  const [olderBills, setOlderBills] = useState<SavedBill[]>([])
  const [billsCursor, setBillsCursor] =
    useState<QueryDocumentSnapshot<DocumentData> | null>(null)
  const [hasMoreBills, setHasMoreBills] = useState(false)
  const [loadingOlderBills, setLoadingOlderBills] = useState(false)

  const [nextInvoiceSerial, setNextInvoiceSerial] = useState<number>(() =>
    loadNextInvoiceSerial(),
  )
  const [profitTiers, setProfitTiers] = useState<ProfitThresholdTier[]>(() =>
    loadProfitTiers(),
  )
  const [tileReturns, setTileReturns] = useState<TileReturnRecord[]>(() =>
    loadTileReturns(),
  )
  const [employees, setEmployees] = useState<EmployeeProfile[]>(() =>
    loadEmployees(),
  )
  const [expenses, setExpenses] = useState<ExpenseEntry[]>(() => loadExpenses())
  const [approvalRules, setApprovalRules] = useState<ApprovalRules>(
    DEFAULT_APPROVAL_RULES,
  )
  const [draftBills, setDraftBills] = useState<DraftBillRecord[]>([])
  const [advanceBookings, setAdvanceBookings] = useState<AdvanceBooking[]>([])
  const [expiredAdvancesPrompt, setExpiredAdvancesPrompt] = useState<AdvanceBooking[]>([])
  const [releasingExpiredAdvances, setReleasingExpiredAdvances] = useState(false)
  const [stockAdjustments, setStockAdjustments] = useState<StockAdjustment[]>([])
  const [auditLog, setAuditLog] = useState<AuditLogEntry[]>([])

  const seenDraftIdsRef = useRef<Set<string> | null>(null)
  const promptedExpiredIdsRef = useRef<Set<string>>(new Set())
  const isHydratedRef = useRef(false)
  useEffect(() => {
    isHydratedRef.current = true
  }, [])

  const onSyncErrorRef = useRef(onSyncError)
  onSyncErrorRef.current = onSyncError
  const onNewDraftToastRef = useRef(onNewDraftToast)
  onNewDraftToastRef.current = onNewDraftToast

  const savedBills = useMemo(() => {
    if (olderBills.length === 0) return recentBills
    const merged = new Map<string, SavedBill>()
    for (const b of recentBills) merged.set(b.id, b)
    for (const b of olderBills) {
      if (!merged.has(b.id)) merged.set(b.id, b)
    }
    return Array.from(merged.values()).sort((a, b) => {
      const dateCmp = b.date.localeCompare(a.date)
      return dateCmp !== 0 ? dateCmp : b.createdAt.localeCompare(a.createdAt)
    })
  }, [recentBills, olderBills])

  const setSavedBills = useCallback(
    (updater: SavedBill[] | ((prev: SavedBill[]) => SavedBill[])) => {
      setRecentBills((prev) =>
        typeof updater === 'function' ? updater(prev) : updater,
      )
    },
    [],
  )

  useEffect(() => {
    if (!isFirebaseConfigured || !user || !role) return
    void migrateLocalStorageToFirestoreOnce()

    let pricingMap: Record<
      string,
      { factoryRate?: string; defaultRate?: string }
    > = {}
    const mergePricing = (items: InventoryItem[]): InventoryItem[] =>
      items.map((item) => {
        const pricing = pricingMap[item.id]
        if (!pricing) return item
        return {
          ...item,
          factoryRate: pricing.factoryRate ?? item.factoryRate,
          defaultRate: pricing.defaultRate ?? item.defaultRate,
        }
      })

    const unsub = subscribeShopData(role, {
      onInventoryPublic: (items) => {
        setInventory(mergePricing(items))
      },
      onTilesPricing: (pricing) => {
        pricingMap = pricing
        setInventory((prev) => mergePricing(prev))
      },
      onBills: (bills) => {
        setRecentBills(bills)
      },
      onBillsCursor: (cursor, hasMore) => {
        setBillsCursor(cursor)
        setHasMoreBills(hasMore)
      },
      onReturns: (returns) => setTileReturns(returns),
      onCounters: (counters) => {
        if (
          typeof counters.nextInvoiceSerial === 'number' &&
          counters.nextInvoiceSerial >= 1
        ) {
          setNextInvoiceSerial(counters.nextInvoiceSerial)
        }
      },
      onExpenses: (exps) => setExpenses(exps),
      onEmployees: (emps) => setEmployees(emps),
      onSettings: (settings) => {
        if (Array.isArray(settings.profitTiers)) {
          setProfitTiers(settings.profitTiers)
        }
      },
      onApprovalRules: (rules) => setApprovalRules(rules),
      onAdvanceBookings: (bookings) => {
        setAdvanceBookings(bookings)
        if (isOwner && bookings.length > 0) {
          const now = new Date()
          const todayYYYYMMDD = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
          const expired = bookings.filter(
            (b) =>
              b.status === 'active' &&
              b.expiresAt < todayYYYYMMDD &&
              !promptedExpiredIdsRef.current.has(b.id),
          )
          if (expired.length > 0) {
            for (const b of expired) {
              promptedExpiredIdsRef.current.add(b.id)
            }
            setExpiredAdvancesPrompt((prev) => {
              const existingIds = new Set(prev.map((b) => b.id))
              const newlyExpired = expired.filter((b) => !existingIds.has(b.id))
              return newlyExpired.length > 0 ? [...prev, ...newlyExpired] : prev
            })
          }
        }
      },
      onStockAdjustments: (adjustments) => setStockAdjustments(adjustments),
      onAuditLog: (entries) => setAuditLog(entries),
      onDraftBills: (drafts) => {
        setDraftBills(drafts)
        if (isOwner) {
          if (seenDraftIdsRef.current === null) {
            seenDraftIdsRef.current = new Set(drafts.map((d) => d.id))
          } else {
            for (const d of drafts) {
              if (
                !seenDraftIdsRef.current.has(d.id) &&
                (d.status === 'pending_approval' || d.status === 'draft')
              ) {
                seenDraftIdsRef.current.add(d.id)
                onNewDraftToastRef.current?.({
                  id: `draft-${d.id}-${Date.now()}`,
                  title: d.requiresOwnerApproval
                    ? 'Approval Needed'
                    : 'New Bill Draft',
                  body: `${d.createdByName || 'Staff'} saved ${d.totalBoxes} boxes for ${d.customerName || 'Customer'}`,
                })
              }
            }
          }
        }
      },
      onError: (scope, err) => {
        onSyncErrorRef.current?.(scope, err)
      },
    })

    return () => unsub()
  }, [user, role, isOwner])

  const loadOlderBills = useCallback(async () => {
    if (!isFirebaseConfigured || !role || loadingOlderBills || !hasMoreBills) {
      return
    }
    setLoadingOlderBills(true)
    try {
      const oldestCurrent =
        olderBills.length > 0
          ? olderBills[olderBills.length - 1]?.date
          : recentBills[recentBills.length - 1]?.date
      const result = await fetchOlderBills({
        role,
        uid: user?.uid,
        cursor: billsCursor,
        beforeDate: billsCursor ? undefined : oldestCurrent,
        pageSize: 50,
      })
      setOlderBills((prev) => {
        const seen = new Set(prev.map((b) => b.id))
        const next = [...prev]
        for (const b of result.bills) {
          if (!seen.has(b.id)) next.push(b)
        }
        return next
      })
      setBillsCursor(result.lastCursor)
      setHasMoreBills(result.hasMore)
    } catch (err) {
      onSyncErrorRef.current?.(
        'bills-pagination',
        err instanceof Error ? err : new Error(String(err)),
      )
    } finally {
      setLoadingOlderBills(false)
    }
  }, [
    role,
    user?.uid,
    loadingOlderBills,
    hasMoreBills,
    billsCursor,
    olderBills,
    recentBills,
  ])

  useEffect(() => {
    if (!isHydratedRef.current) return
    saveInventory(inventory)
  }, [inventory])

  useEffect(() => {
    if (!isHydratedRef.current) return
    saveBills(savedBills)
  }, [savedBills])

  useEffect(() => {
    if (!isHydratedRef.current) return
    saveNextInvoiceSerial(nextInvoiceSerial)
  }, [nextInvoiceSerial])

  useEffect(() => {
    if (!isHydratedRef.current) return
    saveProfitTiers(profitTiers)
  }, [profitTiers])

  useEffect(() => {
    if (!isHydratedRef.current) return
    saveTileReturns(tileReturns)
  }, [tileReturns])

  useEffect(() => {
    if (!isHydratedRef.current) return
    saveEmployees(employees)
  }, [employees])

  useEffect(() => {
    if (!isHydratedRef.current) return
    saveExpenses(expenses)
  }, [expenses])

  useEffect(() => {
    function handleStorageSync(event: StorageEvent) {
      if (event.storageArea && event.storageArea !== window.localStorage) return
      switch (event.key) {
        case INVENTORY_STORAGE_KEY:
          setInventory(loadInventory())
          break
        case BILLS_STORAGE_KEY:
          setRecentBills(loadSavedBills())
          break
        case INVOICE_SEQ_STORAGE_KEY:
          setNextInvoiceSerial(loadNextInvoiceSerial())
          break
        case PROFIT_TIERS_STORAGE_KEY:
          setProfitTiers(loadProfitTiers())
          break
        case TILE_RETURNS_STORAGE_KEY:
          setTileReturns(loadTileReturns())
          break
        case EMPLOYEES_STORAGE_KEY:
          setEmployees(loadEmployees())
          break
        case EXPENSES_STORAGE_KEY:
          setExpenses(loadExpenses())
          break
        default:
          break
      }
    }

    window.addEventListener('storage', handleStorageSync)
    return () => window.removeEventListener('storage', handleStorageSync)
  }, [])

  // V2 Handlers
  const handleCreateAdvanceBooking = useCallback(
    async (input: CreateAdvanceBookingInput) => {
      if (isFirebaseConfigured) {
        await createAdvanceBookingTransaction(input)
        return
      }
      const booking: AdvanceBooking = {
        id: generateId('adv'),
        customerName: input.customerName.trim(),
        customerPhone: input.customerPhone?.trim() || undefined,
        villageSite: (input.villageSite ?? '').trim(),
        items: input.items,
        subtotal: input.subtotal,
        advanceAmount: input.advanceAmount,
        paymentSplit: input.paymentSplit,
        holdDays: input.holdDays,
        bookedDate: input.bookedDate,
        expiresAt: input.expiresAt,
        status: 'active',
        createdAt: new Date().toISOString(),
        createdByUid: input.createdByUid ?? user?.uid ?? 'local-user',
      }
      setInventory((prev) =>
        prev.map((item) => {
          const used = input.items
            .filter((i) => i.inventoryItemId === item.id)
            .reduce((s, i) => s + i.boxes, 0)
          return used > 0
            ? { ...item, boxes: Math.max(0, item.boxes - used) }
            : item
        }),
      )
      setAdvanceBookings((prev) => [booking, ...prev])
    },
    [],
  )

  const handleUpdateAdvanceBooking = useCallback(
    async (bookingId: string, updates: UpdateAdvanceBookingInput) => {
      if (isFirebaseConfigured) {
        await updateAdvanceBookingTransaction(bookingId, updates)
        return
      }
      setAdvanceBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, ...updates } : b,
        ),
      )
    },
    [],
  )

  const handleReleaseAdvanceBooking = useCallback(
    async (bookingId: string) => {
      if (isFirebaseConfigured) {
        await releaseAdvanceBookingTransaction(bookingId, 'expired_released')
        return
      }
      const target = advanceBookings.find((b) => b.id === bookingId)
      if (target && target.status === 'active') {
        setInventory((prev) =>
          prev.map((item) => {
            const restore = target.items
              .filter((i) => i.inventoryItemId === item.id)
              .reduce((s, i) => s + i.boxes, 0)
            return restore > 0 ? { ...item, boxes: item.boxes + restore } : item
          }),
        )
      }
      setAdvanceBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId ? { ...b, status: 'expired_released' } : b,
        ),
      )
    },
    [advanceBookings],
  )

  const handleConvertAdvanceToBill = useCallback(
    async (bookingId: string, finalPaymentSplit: PaymentSplit) => {
      if (isFirebaseConfigured) {
        const res = await convertAdvanceToBillTransaction(
          bookingId,
          finalPaymentSplit,
        )
        const parsedSerial = Number(res.bill.invoiceNumber.split('-').pop()) || 0
        return { invoiceNumber: res.bill.invoiceNumber, serial: parsedSerial }
      }
      const target = advanceBookings.find((b) => b.id === bookingId)
      if (!target) throw new Error('Advance booking not found.')
      const serial = nextInvoiceSerial
      const today = new Date().toISOString().slice(0, 10)
      const invoiceNumber = formatAutoInvoiceNumber(today, serial)
      const billId = generateId('bill')
      const totalBoxes = target.items.reduce((s, i) => s + i.boxes, 0)
      const newBill: SavedBill = {
        id: billId,
        invoiceNumber,
        date: today,
        customerName: target.customerName,
        customerPhone: target.customerPhone ?? '',
        villageSite: target.villageSite,
        paymentMode: new Decimal(finalPaymentSplit.creditBalance || 0).gt(0)
          ? 'Credit / Balance'
          : new Decimal(finalPaymentSplit.upiPaid || 0).gt(
                new Decimal(finalPaymentSplit.cashPaid || 0),
              )
            ? 'UPI'
            : 'Cash',
        billType: 'advance_converted',
        paymentSplit: finalPaymentSplit,
        linkedAdvanceId: bookingId,
        items: target.items.map((it) => ({
          id: it.id,
          label: `${it.tileDesignName} (${it.tileSize})`,
          tileSize: it.tileSize,
          tileDesignName: it.tileDesignName,
          boxes: it.boxes,
          ratePerBox: it.ratePerBox,
          lineTotal: it.lineTotal,
          inventoryItemId: it.inventoryItemId,
        })),
        totalBoxes,
        grandTotal: target.subtotal,
        createdAt: new Date().toISOString(),
      }
      setRecentBills((prev) => [newBill, ...prev])
      setNextInvoiceSerial((s) => s + 1)
      setAdvanceBookings((prev) =>
        prev.map((b) =>
          b.id === bookingId
            ? { ...b, status: 'converted', finalBillId: billId }
            : b,
        ),
      )
      return { invoiceNumber, serial }
    },
    [advanceBookings, nextInvoiceSerial],
  )

  const handleConfirmExchangeBill = useCallback(
    async (input: ExchangeConfirmInput) => {
      if (isFirebaseConfigured) {
        const res = await confirmExchangeBillTransaction({
          date: input.date,
          customerName: input.customerName,
          customerPhone: input.customerPhone,
          villageSite: input.villageSite,
          returnedItems: input.returnedItems,
          newItems: input.newItems.map((it) => ({
            label: `${it.tileDesignName} (${it.tileSize})`,
            tileSize: it.tileSize,
            tileDesignName: it.tileDesignName,
            boxes: it.boxes,
            ratePerBox: it.ratePerBox,
            lineTotal: it.lineTotal,
            inventoryItemId: it.inventoryItemId,
          })),
          paymentSplit: input.paymentSplit,
          createdByUid: user?.uid,
        })
        return { invoiceNumber: res.invoiceNumber, serial: res.serial }
      }
      const serial = nextInvoiceSerial
      const invoiceNumber = formatAutoInvoiceNumber(input.date, serial)
      const newBill: SavedBill = {
        id: generateId('bill'),
        invoiceNumber,
        date: input.date,
        customerName: input.customerName,
        customerPhone: input.customerPhone ?? '',
        villageSite: input.villageSite ?? '',
        paymentMode: new Decimal(input.paymentSplit.creditBalance || 0).gt(0)
          ? 'Credit / Balance'
          : 'Cash',
        billType: 'exchange',
        paymentSplit: input.paymentSplit,
        returnedItems: input.returnedItems,
        returnCreditTotal: input.returnCreditTotal,
        newItemsTotal: input.newItemsTotal,
        netPayable: input.netPayable,
        items: input.newItems.map((it) => ({
          label: `${it.tileDesignName} (${it.tileSize})`,
          tileSize: it.tileSize,
          tileDesignName: it.tileDesignName,
          boxes: it.boxes,
          ratePerBox: it.ratePerBox,
          lineTotal: it.lineTotal,
          inventoryItemId: it.inventoryItemId,
        })),
        totalBoxes: input.newItems.reduce((s, i) => s + i.boxes, 0),
        grandTotal: input.netPayable,
        createdAt: new Date().toISOString(),
      }
      setRecentBills((prev) => [newBill, ...prev])
      setNextInvoiceSerial((s) => s + 1)
      return { invoiceNumber, serial }
    },
    [nextInvoiceSerial, user?.uid],
  )

  const handleLogDamagedStock = useCallback(
    async (input: Omit<LogDamagedStockInput, 'createdByUid'>) => {
      const uid = user?.uid ?? 'local-user'
      if (isFirebaseConfigured) {
        await logDamagedStockTransaction({ ...input, createdByUid: uid })
        return
      }
      const invItem = inventory.find((i) => i.id === input.inventoryItemId)
      const factoryRate = new Decimal(invItem?.factoryRate ?? '0')
      const factoryCostLoss = factoryRate
        .times(input.damagedBoxes)
        .toDecimalPlaces(2, Decimal.ROUND_HALF_UP)
        .toFixed(2)
      const adj: StockAdjustment = {
        id: generateId('dmg'),
        date: input.date,
        inventoryItemId: input.inventoryItemId,
        tileDesignName: input.tileDesignName ?? invItem?.name ?? 'Tile',
        tileSize: input.tileSize ?? invItem?.size ?? '',
        damagedBoxes: input.damagedBoxes,
        reason: input.reason,
        factoryCostLoss,
        createdAt: new Date().toISOString(),
        createdByUid: uid,
      }
      setInventory((prev) =>
        prev.map((i) =>
          i.id === input.inventoryItemId
            ? { ...i, boxes: Math.max(0, i.boxes - input.damagedBoxes) }
            : i,
        ),
      )
      setStockAdjustments((prev) => [adj, ...prev])
    },
    [user?.uid, inventory],
  )

  const dismissExpiredAdvancesPrompt = useCallback(() => {
    setExpiredAdvancesPrompt((prev) => {
      for (const b of prev) {
        promptedExpiredIdsRef.current.add(b.id)
      }
      return []
    })
  }, [])

  const releaseAllExpiredAdvances = useCallback(async () => {
    if (expiredAdvancesPrompt.length === 0 || releasingExpiredAdvances) return 0
    setReleasingExpiredAdvances(true)
    let releasedCount = 0
    try {
      for (const booking of expiredAdvancesPrompt) {
        await handleReleaseAdvanceBooking(booking.id)
        releasedCount += 1
      }
      setExpiredAdvancesPrompt([])
      return releasedCount
    } finally {
      setReleasingExpiredAdvances(false)
    }
  }, [
    expiredAdvancesPrompt,
    releasingExpiredAdvances,
    handleReleaseAdvanceBooking,
  ])

  const handleUpdateNextInvoiceSerial = useCallback(
    async (nextSerial: number) => {
      const sanitized = Math.max(1, Math.floor(nextSerial))
      const prevSerial = nextInvoiceSerial
      setNextInvoiceSerial(sanitized)
      if (isFirebaseConfigured) {
        try {
          await updateNextInvoiceSerial(sanitized)
        } catch (err) {
          setNextInvoiceSerial(prevSerial)
          onSyncErrorRef.current?.(
            'invoice-serial',
            err instanceof Error ? err : new Error(String(err)),
          )
          throw err
        }
      }
    },
    [nextInvoiceSerial],
  )

  return {
    inventory,
    setInventory,
    savedBills,
    setSavedBills,
    olderBills,
    setOlderBills,
    hasMoreBills,
    loadingOlderBills,
    loadOlderBills,
    nextInvoiceSerial,
    setNextInvoiceSerial,
    profitTiers,
    setProfitTiers,
    tileReturns,
    setTileReturns,
    employees,
    setEmployees,
    expenses,
    setExpenses,
    approvalRules,
    setApprovalRules,
    draftBills,
    setDraftBills,
    advanceBookings,
    expiredAdvancesPrompt,
    releasingExpiredAdvances,
    dismissExpiredAdvancesPrompt,
    releaseAllExpiredAdvances,
    stockAdjustments,
    auditLog,
    handleCreateAdvanceBooking,
    handleUpdateAdvanceBooking,
    handleReleaseAdvanceBooking,
    handleConvertAdvanceToBill,
    handleConfirmExchangeBill,
    handleLogDamagedStock,
    handleUpdateNextInvoiceSerial,
  }
}
