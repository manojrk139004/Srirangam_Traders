import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  Bath,
  BookmarkCheck,
  Building2,
  Calculator,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  Grid2x2,
  Home,
  Layers,
  LogOut,
  Menu,
  MoreHorizontal,
  Package,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react'
import { useAuth } from './contexts/AuthContext'
import LoginScreen from './components/LoginScreen'
import {
  calculateEstimate,
  findBathroomEstimateRows,
  formatFraction,
  formatINRExactTwoDecimals,
  getBoxCoverageSqFt,
  PRESET_TILES,
  type DimensionUnit,
  type RoomEntry,
  type RoundingMode,
  type SizeBillingConfig,
  type TileSpec,
} from './lib/tileCalculator'
import {
  addReturnedBoxesToInventory,
  applyCustomerCreditPayment,
  type BillLineItem,
  buildBillItemsFromRoomSummary,
  buildMultiBathroomAndRoomsBillItems,
  createFullShopBackup,
  createSampleInventorySeed,
  deductInventoryStock,
  type EmployeeProfile,
  type ExpenseEntry,
  type InventoryItem,
  markCustomerCreditReminded,
  type ProfitThresholdTier,
  restoreInventoryFromBill,
  reverseReturnedBoxesFromInventory,
  type SavedBill,
  type TileReturnRecord,
  validateFullShopBackup,
} from './lib/inventoryStore'
import type {
  BathroomSelectionSignal,
  CalculatedBathroomPayload,
  LinkedBathroomSpec,
} from './components/BathroomConceptCalculator'
import BillingTab, { type BillingHeader } from './components/BillingTab'
import GstTallyTab from './components/GstTallyTab'
import HomeTab, { type AppTabId } from './components/HomeTab'
import HouseContractsTab from './components/HouseContractsTab'
import StockInventoryTab from './components/StockInventoryTab'
import ApprovalRulesCard from './components/ApprovalRulesCard'
import DraftsApprovalsTab from './components/DraftsApprovalsTab'

const AdvancesTab = lazy(() => import('./components/AdvancesTab'))
const BathroomConceptCalculator = lazy(
  () => import('./components/BathroomConceptCalculator'),
)
const BillSummaryTab = lazy(() => import('./components/BillSummaryTab'))
const ExpensesTab = lazy(() => import('./components/ExpensesTab'))
const ReturnsTab = lazy(() => import('./components/ReturnsTab'))
import {
  evaluateDraftApprovalRequirements,
  type ApprovalRules,
  type DraftBillRecord,
  type EstimatorSnapshotData,
} from './lib/approvalWorkflow'
import { isFirebaseConfigured } from './lib/firebase'
import {
  approveAndFinalizeDraftTransaction,
  confirmBillTransaction,
  deleteBillFromFirestore,
  deleteBillTransaction,
  deleteDraftBillFromFirestore,
  deleteReturnFromFirestore,
  loadSampleDataToFirestore,
  logReturnTransaction,
  saveApprovalRulesToFirestore,
  saveDraftBillToFirestore,
  syncBillUpdateToFirestore,
  syncEmployeesToFirestore,
  syncExpensesToFirestore,
  syncInventoryToFirestore,
  syncProfitTiersToFirestore,
  updateDraftBillStatusInFirestore,
} from './lib/firestoreSync'
import { type OwnerToastPayload, useShopData } from './hooks/useShopData'

function todayISO(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function makeRoomId(): string {
  return `room-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

function sanitizeDecimalInput(value: string): string | null {
  if (value === '') return ''
  if (/^\d*\.?\d*$/.test(value)) return value
  return null
}

const ROOM_NAME_PRESETS = [
  'Living Room',
  'Master Bedroom',
  'Bedroom',
  'Kitchen',
  'Bathroom',
  'Porch / Sit-out',
]

const EMPLOYEE_ALLOWED_TABS: readonly AppTabId[] = [
  'rooms',
  'bathroom',
  'billing',
  'advances',
  'drafts',
  'returns',
  'inventory',
]

type ValidatedBackup = NonNullable<ReturnType<typeof validateFullShopBackup>>

interface PendingDeleteBill {
  billId: string
  invoiceNumber: string
  restoreStock: boolean
  historyParts: string
}

export default function App() {
  const {
    user,
    role,
    displayName,
    isOwner,
    isEmployee,
    loading: authLoading,
    signOutUser,
  } = useAuth()

  const [activeTab, setActiveTab] = useState<AppTabId>('home')
  const [tiles, setTiles] = useState<TileSpec[]>(PRESET_TILES)
  const [rooms, setRooms] = useState<RoomEntry[]>([
    {
      id: makeRoomId(),
      name: 'Living Room',
      lengthFt: '',
      breadthFt: '',
      tileId: PRESET_TILES[0].id,
    },
  ])
  const [billingByTile, setBillingByTile] = useState<
    Record<string, SizeBillingConfig>
  >({})

  const [billItems, setBillItems] = useState<BillLineItem[]>([])
  const [billHeader, setBillHeader] = useState<BillingHeader>(() => ({
    date: todayISO(),
    customerName: '',
    customerPhone: '',
    villageSite: '',
    paymentMode: 'Cash',
  }))
  const [carryOverNote, setCarryOverNote] = useState('')
  const [selectedBathRoomId, setSelectedBathRoomId] = useState('')
  const [bathSelectionSignal, setBathSelectionSignal] =
    useState<BathroomSelectionSignal | null>(null)
  const [backupBanner, setBackupBanner] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)
  const [pendingRestore, setPendingRestore] = useState<ValidatedBackup | null>(
    null,
  )
  const [pendingDeleteBill, setPendingDeleteBill] =
    useState<PendingDeleteBill | null>(null)
  const [ownerToasts, setOwnerToasts] = useState<OwnerToastPayload[]>([])
  const [estimatorData, setEstimatorData] =
    useState<EstimatorSnapshotData | null>(null)
  const [editingDraft, setEditingDraft] = useState<DraftBillRecord | null>(null)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const fullBackupInputRef = useRef<HTMLInputElement | null>(null)

  const {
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
    handleCreateAdvanceBooking,
    handleUpdateAdvanceBooking,
    handleReleaseAdvanceBooking,
    handleConvertAdvanceToBill,
    handleConfirmExchangeBill,
    handleLogDamagedStock,
    handleUpdateNextInvoiceSerial,
  } = useShopData({
    user,
    role,
    isOwner,
    onSyncError: (scope, err) => {
      showBackupMsg('err', `Cloud sync error (${scope}): ${err.message}`)
    },
    onNewDraftToast: (toast) => {
      setOwnerToasts((prev) => [toast, ...prev].slice(0, 4))
      window.setTimeout(() => {
        setOwnerToasts((prev) => prev.filter((t) => t.id !== toast.id))
      }, 7000)
    },
  })

  // Enforce RBAC tab restriction for Employee mode
  useEffect(() => {
    if (isEmployee && !EMPLOYEE_ALLOWED_TABS.includes(activeTab)) {
      setActiveTab('billing')
    }
  }, [isEmployee, activeTab])

  // Optional custom tile form state
  const [showCustomForm, setShowCustomForm] = useState(false)
  const [customWidth, setCustomWidth] = useState('')
  const [customHeight, setCustomHeight] = useState('')
  const [customUnit, setCustomUnit] = useState<DimensionUnit>('ft')
  const [customPieces, setCustomPieces] = useState('')
  const [customError, setCustomError] = useState('')

  const summary = useMemo(
    () => calculateEstimate(rooms, tiles, billingByTile),
    [rooms, tiles, billingByTile],
  )

  const bathroomRows = useMemo(
    () => findBathroomEstimateRows(summary.sizeRows),
    [summary.sizeRows],
  )

  const linkedBathrooms: LinkedBathroomSpec[] = useMemo(
    () =>
      bathroomRows.map((r) => ({
        roomId: r.id,
        roomName: r.roomName,
        lengthFt: r.room.lengthFt,
        breadthFt: r.room.breadthFt,
        boxRate: r.pricePerBox.gt(0) ? r.pricePerBox.toString() : '',
      })),
    [bathroomRows],
  )

  const otherRoomsCount = summary.sizeRows.length - bathroomRows.length

  const targetBathRow = useMemo(() => {
    if (bathroomRows.length === 0) return null
    return (
      bathroomRows.find((r) => r.id === selectedBathRoomId) ?? bathroomRows[0]
    )
  }, [bathroomRows, selectedBathRoomId])

  function handleAddRoom(presetName = '') {
    const lastTileId =
      rooms.length > 0 ? rooms[rooms.length - 1].tileId : tiles[0].id
    const nextIndex = rooms.length + 1
    setRooms((prev) => [
      ...prev,
      {
        id: makeRoomId(),
        name: presetName || `Room ${nextIndex}`,
        lengthFt: '',
        breadthFt: '',
        tileId: lastTileId,
      },
    ])
  }

  function handleUpdateRoom(
    id: string,
    patch: Partial<RoomEntry>,
    decimalField?: 'lengthFt' | 'breadthFt',
  ) {
    if (decimalField && patch[decimalField] !== undefined) {
      const clean = sanitizeDecimalInput(patch[decimalField]!)
      if (clean === null) return
      patch = { ...patch, [decimalField]: clean }
    }
    setRooms((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)))
  }

  function handleRemoveRoom(id: string) {
    setRooms((prev) => {
      if (prev.length <= 1) {
        return [
          {
            id: makeRoomId(),
            name: 'Room 1',
            lengthFt: '',
            breadthFt: '',
            tileId: tiles[0].id,
          },
        ]
      }
      return prev.filter((r) => r.id !== id)
    })
  }

  function handleSetRounding(tileId: string, rounding: RoundingMode) {
    setBillingByTile((prev) => ({
      ...prev,
      [tileId]: {
        rounding,
        pricePerBox: prev[tileId]?.pricePerBox ?? '',
        includeSkirting: prev[tileId]?.includeSkirting ?? false,
      },
    }))
  }

  function handleSetPrice(tileId: string, rawValue: string) {
    const clean = sanitizeDecimalInput(rawValue)
    if (clean === null) return
    setBillingByTile((prev) => ({
      ...prev,
      [tileId]: {
        rounding: prev[tileId]?.rounding ?? 'ceil',
        pricePerBox: clean,
        includeSkirting: prev[tileId]?.includeSkirting ?? false,
      },
    }))
  }

  function handleToggleSkirting(tileId: string, includeSkirting: boolean) {
    setBillingByTile((prev) => ({
      ...prev,
      [tileId]: {
        rounding: prev[tileId]?.rounding ?? 'ceil',
        pricePerBox: prev[tileId]?.pricePerBox ?? '',
        includeSkirting,
      },
    }))
  }

  function handleAddCustomTile() {
    const w = Number(customWidth)
    const h = Number(customHeight)
    const pcs = Number(customPieces)
    if (
      !customWidth ||
      !customHeight ||
      Number.isNaN(w) ||
      Number.isNaN(h) ||
      w <= 0 ||
      h <= 0
    ) {
      setCustomError('Enter valid positive tile width and height.')
      return
    }
    if (!Number.isInteger(pcs) || pcs <= 0) {
      setCustomError('Pieces per box must be a whole number (1 or more).')
      return
    }
    const newTile: TileSpec = {
      id: `custom-${Date.now()}`,
      name: `${customWidth} × ${customHeight} ${customUnit}`,
      width: customWidth.trim(),
      height: customHeight.trim(),
      unit: customUnit,
      piecesPerBox: pcs,
      isCustom: true,
    }
    setTiles((prev) => [...prev, newTile])
    setCustomWidth('')
    setCustomHeight('')
    setCustomPieces('')
    setCustomError('')
    setShowCustomForm(false)
  }

  function handleResetAll() {
    setRooms([
      {
        id: makeRoomId(),
        name: 'Living Room',
        lengthFt: '',
        breadthFt: '',
        tileId: tiles[0].id,
      },
    ])
    setBillingByTile({})
    setBathSelectionSignal(null)
  }

  function handleSendToBathroomConcept() {
    if (!targetBathRow) return
    setBathSelectionSignal({
      bathroomId: targetBathRow.id,
      nonce: Date.now(),
    })
    setActiveTab('bathroom')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleProceedFromRooms() {
    if (summary.validRoomCount === 0) return
    const items = buildBillItemsFromRoomSummary(summary)
    setBillItems(items)
    setEstimatorData({
      source: 'rooms',
      rooms: summary.sizeRows.map((row) => ({
        roomName: row.roomName,
        tileName: row.tile.name,
        lengthFt: row.room.lengthFt,
        breadthFt: row.room.breadthFt,
        areaSqFt: Number(formatFraction(row.totalAreaSqFt, 2)),
        includeSkirting: row.includeSkirting,
        skirtingRft: Number(formatFraction(row.skirtingTotalRft, 2)),
        skirtingBoxes: Number(formatFraction(row.skirtingExactBoxes, 2)),
        exactBoxes: Number(formatFraction(row.totalExactBoxes, 2)),
        finalBoxes: row.finalBoxes,
      })),
      capturedAt: new Date().toISOString(),
    })
    setCarryOverNote(
      `Carried over ${items.length} ${items.length === 1 ? 'item' : 'items'} (${summary.grandTotalBoxes} boxes) from Room & Size Estimate.`,
    )
    setBillHeader((h) => ({
      ...h,
      date: todayISO(),
    }))
    setActiveTab('billing')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleProceedFromBathroom(
    bathrooms: CalculatedBathroomPayload[],
    includeOtherRooms: boolean,
  ) {
    const replacedIds = new Set(
      bathrooms
        .map((b) => b.roomId)
        .filter((id): id is string => Boolean(id)),
    )
    const items = buildMultiBathroomAndRoomsBillItems(
      includeOtherRooms ? summary : null,
      replacedIds,
      bathrooms,
    )

    if (items.length === 0) return
    const totalCarried = items.reduce((sum, item) => sum + item.boxes, 0)
    const bathNames = bathrooms.map((b) => b.label).join(', ')
    setBillItems(items)
    setEstimatorData({
      source: includeOtherRooms && otherRoomsCount > 0 ? 'combined' : 'bathroom',
      rooms:
        includeOtherRooms && otherRoomsCount > 0
          ? summary.sizeRows
              .filter((r) => !replacedIds.has(r.room.id))
              .map((row) => ({
                roomName: row.roomName,
                tileName: row.tile.name,
                lengthFt: row.room.lengthFt,
                breadthFt: row.room.breadthFt,
                areaSqFt: Number(formatFraction(row.totalAreaSqFt, 2)),
                includeSkirting: row.includeSkirting,
                skirtingRft: Number(formatFraction(row.skirtingTotalRft, 2)),
                skirtingBoxes: Number(formatFraction(row.skirtingExactBoxes, 2)),
                exactBoxes: Number(formatFraction(row.totalExactBoxes, 2)),
                finalBoxes: row.finalBoxes,
              }))
          : [],
      bathroomSummary: bathrooms.map((b) => ({
        label: b.label,
        areaSqFt: Number(b.calc.grandTotalArea.toFixed(2)),
        totalBoxes: b.calc.grandTotalBoxes,
        layersSummary: `${Object.values(b.calc.categoryStats).filter((c) => c.boxesNeeded > 0).length} wall layers${b.calc.floorResult ? ' + floor' : ''}`,
      })),
      capturedAt: new Date().toISOString(),
    })
    setCarryOverNote(
      includeOtherRooms && otherRoomsCount > 0
        ? `Carried over ${items.length} items (${totalCarried} boxes): Room Estimate + Bathroom Concept (${bathNames}).`
        : `Carried over ${items.length} ${items.length === 1 ? 'item' : 'items'} (${totalCarried} boxes) from Bathroom Concept (${bathNames}).`,
    )
    setBillHeader((h) => ({
      ...h,
      date: todayISO(),
    }))
    setActiveTab('billing')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function ensureOnlineForCloudTx(): boolean {
    if (
      isFirebaseConfigured &&
      typeof navigator !== 'undefined' &&
      !navigator.onLine
    ) {
      showBackupMsg(
        'err',
        'Offline mode: reconnect to internet to confirm transactions and lock stock',
      )
      return false
    }
    return true
  }

  function handleConfirmBill(bill: SavedBill) {
    if (!ensureOnlineForCloudTx()) return
    const prevInventory = inventory
    const prevSerial = nextInvoiceSerial
    setInventory((prev) => deductInventoryStock(prev, billItems))
    setSavedBills((prev) => [bill, ...prev])
    setNextInvoiceSerial((s) => s + 1)
    setCarryOverNote('')
    setEstimatorData(null)
    setEditingDraft(null)
    if (isFirebaseConfigured) {
      void confirmBillTransaction({
        bill,
        excessAdvanceAmount: bill.excessAdvanceAmount,
      }).catch((err) => {
        setInventory(prevInventory)
        setSavedBills((prev) => prev.filter((b) => b.id !== bill.id))
        setNextInvoiceSerial(prevSerial)
        showBackupMsg(
          'err',
          `Cloud sync failed for Invoice ${bill.invoiceNumber} (reverted local state): ${err instanceof Error ? err.message : String(err)}`,
        )
      })
    }
  }

  function executeDeleteSavedBill(billId: string, restoreStock: boolean) {
    if (!ensureOnlineForCloudTx()) return
    const target = savedBills.find((b) => b.id === billId)
    const prevInventory = inventory
    const prevBills = savedBills
    const prevOlderBills = olderBills
    if (restoreStock && target) {
      setInventory((prev) => restoreInventoryFromBill(prev, target))
    }
    setSavedBills((prev) => prev.filter((b) => b.id !== billId))
    setOlderBills((prev) => prev.filter((b) => b.id !== billId))
    if (isFirebaseConfigured) {
      const deletePromise = restoreStock
        ? deleteBillTransaction(billId, user?.uid ?? 'owner')
        : deleteBillFromFirestore(billId, restoreStock, target)
      void deletePromise.catch((err) => {
        setInventory(prevInventory)
        setSavedBills(prevBills)
        setOlderBills(prevOlderBills)
        showBackupMsg(
          'err',
          `Failed to delete bill in cloud (reverted local state): ${err instanceof Error ? err.message : String(err)}`,
        )
      })
    }
  }

  function handleDeleteSavedBill(billId: string, restoreStock: boolean) {
    if (!isOwner) return
    const target = savedBills.find((b) => b.id === billId)
    if (target) {
      const paymentCount = target.creditPayments?.length ?? 0
      const returnCount = target.returns?.length ?? 0
      if (paymentCount > 0 || returnCount > 0) {
        const historyParts = [
          paymentCount > 0
            ? `${paymentCount} installment payment${paymentCount === 1 ? '' : 's'}`
            : '',
          returnCount > 0
            ? `${returnCount} return${returnCount === 1 ? '' : 's'}`
            : '',
        ]
          .filter(Boolean)
          .join(' and ')
        setPendingDeleteBill({
          billId,
          invoiceNumber: target.invoiceNumber,
          restoreStock,
          historyParts,
        })
        return
      }
    }
    executeDeleteSavedBill(billId, restoreStock)
  }

  function handleConfirmDeleteBill() {
    if (!pendingDeleteBill || !isOwner) return
    executeDeleteSavedBill(
      pendingDeleteBill.billId,
      pendingDeleteBill.restoreStock,
    )
    setPendingDeleteBill(null)
  }

  function handleRecordStandaloneReturn(record: TileReturnRecord) {
    if (!ensureOnlineForCloudTx()) return
    const prevInventory = inventory
    const prevReturns = tileReturns
    setInventory((prev) =>
      addReturnedBoxesToInventory(
        prev,
        record.inventoryItemId,
        record.boxesReturned,
      ),
    )
    setTileReturns((prev) => [record, ...prev])
    if (isFirebaseConfigured) {
      void logReturnTransaction({ returnRecord: record }).catch((err) => {
        setInventory(prevInventory)
        setTileReturns(prevReturns)
        showBackupMsg(
          'err',
          `Cloud sync failed for return (reverted local state): ${err instanceof Error ? err.message : String(err)}`,
        )
      })
    }
  }

  function handleDeleteStandaloneReturn(returnId: string) {
    if (!isOwner) return
    if (!ensureOnlineForCloudTx()) return
    const target = tileReturns.find((r) => r.id === returnId)
    const prevInventory = inventory
    const prevReturns = tileReturns
    if (target && target.boxesReturned > 0) {
      setInventory((prev) =>
        reverseReturnedBoxesFromInventory(
          prev,
          target.inventoryItemId,
          target.boxesReturned,
        ),
      )
    }
    setTileReturns((prev) => prev.filter((r) => r.id !== returnId))
    if (isFirebaseConfigured) {
      void deleteReturnFromFirestore(returnId, target).catch((err) => {
        setInventory(prevInventory)
        setTileReturns(prevReturns)
        showBackupMsg(
          'err',
          `Failed to delete return in cloud (reverted local state): ${err instanceof Error ? err.message : String(err)}`,
        )
      })
    }
  }

  function showBackupMsg(type: 'ok' | 'err', text: string) {
    setBackupBanner({ type, text })
    window.setTimeout(() => {
      setBackupBanner((cur) => (cur?.text === text ? null : cur))
    }, 5000)
  }

  function handleExportFullBackup() {
    if (!isOwner) return
    const backup = createFullShopBackup(
      inventory,
      savedBills,
      nextInvoiceSerial,
      profitTiers,
      tileReturns,
      employees,
      expenses,
    )
    const blob = new Blob([JSON.stringify(backup, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `sri-rangam-full-backup-${todayISO()}.json`
    a.click()
    URL.revokeObjectURL(url)
    showBackupMsg(
      'ok',
      `Exported full shop backup (${inventory.length} tiles, ${savedBills.length} bills, ${tileReturns.length} returns).`,
    )
  }

  function handleRestoreBackupFile(e: React.ChangeEvent<HTMLInputElement>) {
    if (!isOwner) return
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || ''))
        const valid = validateFullShopBackup(parsed)
        if (!valid) {
          showBackupMsg(
            'err',
            'Invalid backup file. Please choose a Full Shop Backup (.json) exported from Sri Rangam Traders.',
          )
          return
        }
        setPendingRestore(valid)
      } catch {
        showBackupMsg('err', 'Could not read JSON backup file.')
      }
    }
    reader.readAsText(file)
  }

  function handleConfirmRestoreBackup() {
    if (!pendingRestore || !isOwner) return
    const valid = pendingRestore
    setPendingRestore(null)
    handleResetBillDraft()
    setInventory(valid.inventory)
    setSavedBills(valid.bills)
    setNextInvoiceSerial(valid.nextInvoiceSerial)
    setProfitTiers(valid.profitTiers)
    setTileReturns(valid.tileReturns ?? [])
    setEmployees(valid.employees ?? [])
    setExpenses(valid.expenses ?? [])
    showBackupMsg(
      'ok',
      `Restored full shop backup: ${valid.inventory.length} tiles & ${valid.bills.length} bills loaded.`,
    )
  }

  function handleLoadSampleData() {
    if (!isOwner || inventory.length > 0) return
    const sample = createSampleInventorySeed()
    setInventory(sample)
    if (isFirebaseConfigured) {
      void loadSampleDataToFirestore()
    }
    showBackupMsg(
      'ok',
      `Loaded ${sample.length} sample tiles into stock inventory.`,
    )
  }

  function handleRecordCreditPayment(
    personKey: string,
    amount: string,
    date: string,
    mode: 'Cash' | 'UPI',
    note?: string,
  ) {
    if (!isOwner) return
    const nextBills = applyCustomerCreditPayment(
      savedBills,
      personKey,
      amount,
      date,
      mode,
      note,
    )
    setSavedBills(nextBills)
    if (isFirebaseConfigured) {
      nextBills.forEach((b, idx) => {
        if (b !== savedBills[idx]) {
          void syncBillUpdateToFirestore(b)
        }
      })
    }
  }

  function handleMarkCreditReminded(personKey: string, reminderDate: string) {
    if (!isOwner) return
    const nextBills = markCustomerCreditReminded(
      savedBills,
      personKey,
      reminderDate,
    )
    setSavedBills(nextBills)
    if (isFirebaseConfigured) {
      nextBills.forEach((b, idx) => {
        if (b !== savedBills[idx]) {
          void syncBillUpdateToFirestore(b)
        }
      })
    }
  }

  function handleChangeInventory(
    updater: InventoryItem[] | ((prev: InventoryItem[]) => InventoryItem[]),
  ) {
    const prevInventory = inventory
    const next = typeof updater === 'function' ? updater(prevInventory) : updater
    setInventory(next)
    if (isFirebaseConfigured && isOwner) {
      void syncInventoryToFirestore(prevInventory, next).catch((err) => {
        setInventory(prevInventory)
        showBackupMsg(
          'err',
          `Stock cloud sync failed (reverted local state): ${err instanceof Error ? err.message : String(err)}`,
        )
      })
    }
  }

  function handleChangeExpenses(
    updater: ExpenseEntry[] | ((prev: ExpenseEntry[]) => ExpenseEntry[]),
  ) {
    setExpenses((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      if (isFirebaseConfigured && isOwner) {
        void syncExpensesToFirestore(prev, next)
      }
      return next
    })
  }

  function handleChangeEmployees(
    updater: EmployeeProfile[] | ((prev: EmployeeProfile[]) => EmployeeProfile[]),
  ) {
    setEmployees((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      if (isFirebaseConfigured && isOwner) {
        void syncEmployeesToFirestore(prev, next)
      }
      return next
    })
  }

  function handleChangeProfitTiers(
    updater:
      | ProfitThresholdTier[]
      | ((prev: ProfitThresholdTier[]) => ProfitThresholdTier[]),
  ) {
    setProfitTiers((prev) => {
      const next = typeof updater === 'function' ? updater(prev) : updater
      if (isFirebaseConfigured && isOwner) {
        void syncProfitTiersToFirestore(next)
      }
      return next
    })
  }

  function handleResetBillDraft() {
    setBillItems([])
    setCarryOverNote('')
    setEstimatorData(null)
    setEditingDraft(null)
    setBillHeader({
      date: todayISO(),
      customerName: '',
      customerPhone: '',
      villageSite: '',
      paymentMode: 'Cash',
    })
  }

  async function handleSaveApprovalRules(nextRules: ApprovalRules) {
    if (!isOwner) return
    setApprovalRules(nextRules)
    if (isFirebaseConfigured) {
      await saveApprovalRulesToFirestore(nextRules)
    }
    showBackupMsg('ok', 'Updated Owner approval & threshold rules.')
  }

  async function handleSaveDraftBill(draftInput: {
    items: BillLineItem[]
    header: BillingHeader
    amountPaidInitial: string
    bargainTotal: string
    freeSampleWarranty: boolean
    subtotal: string
    finalTotal: string
    totalBoxes: number
    estimatorData: EstimatorSnapshotData | null
    existingDraftId?: string
  }) {
    if (!user) return
    const now = new Date().toISOString()
    const evalRes = evaluateDraftApprovalRequirements({
      items: draftInput.items,
      inventory,
      paymentMode: draftInput.header.paymentMode,
      finalTotal: Number(draftInput.finalTotal) || 0,
      subtotal: Number(draftInput.subtotal) || 0,
      rules: approvalRules,
    })
    const draftId =
      draftInput.existingDraftId ||
      (typeof crypto !== 'undefined' && crypto.randomUUID
        ? `draft_${crypto.randomUUID()}`
        : `draft_${Date.now()}`)

    const record: DraftBillRecord = {
      id: draftId,
      status: evalRes.requiresOwnerApproval ? 'pending_approval' : 'draft',
      createdByUid: user.uid,
      createdByName: displayName || user.email || (isOwner ? 'Owner' : 'Staff'),
      createdAt: editingDraft?.createdAt ?? now,
      updatedAt: now,
      date: draftInput.header.date,
      customerName: draftInput.header.customerName.trim() || 'Walk-in Customer',
      customerPhone: draftInput.header.customerPhone.trim(),
      villageSite: draftInput.header.villageSite.trim(),
      paymentMode: draftInput.header.paymentMode,
      amountPaidInitial: draftInput.amountPaidInitial,
      bargainTotal: draftInput.bargainTotal,
      freeSampleWarranty: draftInput.freeSampleWarranty,
      items: draftInput.items,
      subtotal: draftInput.subtotal,
      finalTotal: draftInput.finalTotal,
      totalBoxes: draftInput.totalBoxes,
      requiresOwnerApproval: evalRes.requiresOwnerApproval,
      triggers: evalRes.triggers,
      triggerLabels: evalRes.triggerLabels,
      estimatorData: draftInput.estimatorData ?? null,
    }

    setDraftBills((prev) => {
      const filtered = prev.filter((d) => d.id !== record.id)
      return [record, ...filtered]
    })

    if (isFirebaseConfigured) {
      try {
        await saveDraftBillToFirestore(record)
      } catch (err) {
        showBackupMsg(
          'err',
          `Draft cloud sync failed: ${err instanceof Error ? err.message : String(err)}`,
        )
        return
      }
    }

    handleResetBillDraft()
    showBackupMsg(
      'ok',
      record.requiresOwnerApproval && isEmployee
        ? `Sent "${record.customerName}" for Owner approval.`
        : isEmployee
          ? `Saved draft for "${record.customerName}" & notified Owner.`
          : `Saved draft for "${record.customerName}".`,
    )
    setActiveTab('drafts')
  }

  async function handleApproveAndFinalizeDraft(
    draft: DraftBillRecord,
    ownerNote?: string,
  ) {
    if (!isOwner) return
    if (isFirebaseConfigured) {
      try {
        const res = await approveAndFinalizeDraftTransaction(draft, ownerNote)
        showBackupMsg(
          'ok',
          `Approved & finalized Invoice ${res.bill.invoiceNumber} (${draft.customerName}).`,
        )
      } catch (err) {
        showBackupMsg(
          'err',
          `Approval failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    } else {
      const now = new Date().toISOString()
      setDraftBills((prev) =>
        prev.map((d) =>
          d.id === draft.id
            ? { ...d, status: 'approved', ownerNote, approvedAt: now, updatedAt: now }
            : d,
        ),
      )
      showBackupMsg('ok', `Approved draft for ${draft.customerName}.`)
    }
  }

  async function handleMarkDraftReviewed(
    draft: DraftBillRecord,
    ownerNote?: string,
  ) {
    if (!isOwner || draft.requiresOwnerApproval) return
    const now = new Date().toISOString()
    setDraftBills((prev) =>
      prev.map((d) =>
        d.id === draft.id
          ? {
              ...d,
              status: 'reviewed_can_proceed',
              ownerNote,
              reviewedAt: now,
              updatedAt: now,
            }
          : d,
      ),
    )
    if (isFirebaseConfigured) {
      await updateDraftBillStatusInFirestore(
        draft.id,
        'reviewed_can_proceed',
        ownerNote,
      )
    }
    showBackupMsg(
      'ok',
      `Marked "${draft.customerName}" reviewed — staff can proceed.`,
    )
  }

  async function handleRejectDraft(draft: DraftBillRecord, ownerNote: string) {
    if (!isOwner) return
    const now = new Date().toISOString()
    setDraftBills((prev) =>
      prev.map((d) =>
        d.id === draft.id
          ? {
              ...d,
              status: 'rejected',
              ownerNote,
              rejectedAt: now,
              updatedAt: now,
            }
          : d,
      ),
    )
    if (isFirebaseConfigured) {
      await updateDraftBillStatusInFirestore(draft.id, 'rejected', ownerNote)
    }
    showBackupMsg('ok', `Returned "${draft.customerName}" to staff for edits.`)
  }

  function handleEditDraftInBilling(draft: DraftBillRecord) {
    setBillItems(draft.items)
    setBillHeader({
      date: draft.date,
      customerName: draft.customerName,
      customerPhone: draft.customerPhone,
      villageSite: draft.villageSite,
      paymentMode: draft.paymentMode,
    })
    setEstimatorData(draft.estimatorData ?? null)
    setEditingDraft(draft)
    setCarryOverNote(`Loaded draft for ${draft.customerName}`)
    setActiveTab('billing')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  async function handleFinalizeReviewedDraft(draft: DraftBillRecord) {
    if (draft.requiresOwnerApproval || draft.status !== 'reviewed_can_proceed') {
      return
    }
    if (isFirebaseConfigured) {
      try {
        const res = await approveAndFinalizeDraftTransaction(
          draft,
          draft.ownerNote,
        )
        showBackupMsg(
          'ok',
          `Finalized Invoice ${res.bill.invoiceNumber} (${draft.customerName}).`,
        )
      } catch (err) {
        showBackupMsg(
          'err',
          `Finalize failed: ${err instanceof Error ? err.message : String(err)}`,
        )
      }
    }
  }

  async function handleDeleteDraft(draftId: string) {
    setDraftBills((prev) => prev.filter((d) => d.id !== draftId))
    if (isFirebaseConfigured) {
      await deleteDraftBillFromFirestore(draftId)
    }
  }

  const pendingDraftsCount = useMemo(
    () =>
      draftBills.filter(
        (d) => d.status === 'draft' || d.status === 'pending_approval',
      ).length,
    [draftBills],
  )

  const lowStockCount = useMemo(
    () => inventory.filter((i) => i.boxes < 20).length,
    [inventory],
  )

  // Enrich Employee-created / Draft-approved bills with Owner's live factoryRate cost & profit
  const ownerEnrichedBills = useMemo(() => {
    if (!isOwner || inventory.length === 0) return savedBills
    const invById = new Map<string, InventoryItem>()
    for (const item of inventory) {
      invById.set(item.id, item)
    }
    return savedBills.map((bill) => {
      if (
        bill.totalFactoryCost !== undefined &&
        bill.netProfit !== undefined &&
        Number(bill.totalFactoryCost) > 0
      ) {
        return bill
      }
      let totalCost = 0
      let hasCosted = false
      for (const line of bill.items) {
        const netBoxes = Math.max(
          0,
          (line.soldBoxes ?? line.boxes ?? 0) - (line.returnedBoxes ?? 0),
        )
        if (netBoxes <= 0) continue
        let inv = line.inventoryItemId
          ? invById.get(line.inventoryItemId)
          : undefined
        if (!inv && line.tileDesignName) {
          const targetName = line.tileDesignName.trim().toLowerCase()
          const targetSize = (line.tileSize || '').trim().toLowerCase()
          for (const c of invById.values()) {
            if (
              c.name.trim().toLowerCase() === targetName &&
              (!targetSize || c.size.trim().toLowerCase() === targetSize)
            ) {
              inv = c
              break
            }
          }
        }
        const fRate = Number(inv?.factoryRate ?? 0)
        if (Number.isFinite(fRate) && fRate > 0) {
          hasCosted = true
          totalCost += fRate * netBoxes
        }
      }
      if (!hasCosted || totalCost <= 0) return bill
      const rev = Number(bill.grandTotal) || 0
      const net = rev - totalCost
      return {
        ...bill,
        totalFactoryCost: totalCost.toFixed(2),
        netProfit: net.toFixed(2),
        netProfitPct: rev > 0 ? ((net / rev) * 100).toFixed(2) : '0.00',
      }
    })
  }, [isOwner, savedBills, inventory])

  if (authLoading) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'var(--bg, #f4f1ec)',
          color: 'var(--ink, #1c1917)',
          fontWeight: 600,
          fontSize: '0.95rem',
        }}
      >
        Loading Sri Rangam Traders...
      </div>
    )
  }

  if (!user || !role) {
    return <LoginScreen />
  }

  const tabTitleMap: Record<AppTabId, string> = {
    home: 'Showroom Overview',
    billing: 'Counter Billing',
    advances: 'Advance Bookings & Stock Lock',
    returns: 'Returns & Tile Exchange',
    inventory: 'Godown Inventory',
    rooms: 'Room Box Calculator',
    bathroom: 'Bathroom 3D Concept',
    drafts: 'Drafts & Approvals',
    summary: 'Owner Analytics & Credit',
    expenses: 'Expenses & Payroll',
    gstTally: 'GST Tally',
    houseContracts: 'House Contracts',
  }

  const activeAdvancesCount = advanceBookings.filter((b) => b.status === 'active').length
  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine

  function selectTab(tab: AppTabId) {
    setActiveTab(tab)
    setSidebarOpen(false)
  }

  return (
    <>
      <div className="arch-layout">
        {/* Mobile Sidebar Backdrop */}
        <div
          className={`arch-sidebar-backdrop no-print ${sidebarOpen ? 'open' : ''}`}
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />

        {/* Architectural Left Sidebar (Stitch Screens B & C) */}
        <aside className={`arch-sidebar no-print ${sidebarOpen ? 'open' : ''}`} aria-label="Showroom navigation">
          <div>
            <button
              type="button"
              className="arch-sidebar-brand"
              onClick={() => selectTab(isOwner ? 'home' : 'billing')}
            >
              <div className="arch-brand-crest">
                <Grid2x2 size={19} />
              </div>
              <div>
                <div className="arch-brand-title">Sri Rangam Traders</div>
                <div className="arch-brand-sub">Pavagada Showroom</div>
              </div>
            </button>

            <nav className="arch-nav">
              <div className="arch-nav-group">
                <span className="arch-nav-label">Core Counter</span>
                {isOwner && (
                  <button
                    type="button"
                    className={`arch-nav-item ${activeTab === 'home' ? 'active' : ''}`}
                    onClick={() => selectTab('home')}
                  >
                    <span className="arch-nav-item-left"><Home size={17} /> Home</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`arch-nav-item ${activeTab === 'billing' ? 'active' : ''}`}
                  onClick={() => selectTab('billing')}
                >
                  <span className="arch-nav-item-left"><Receipt size={17} /> Billing</span>
                  {billItems.length > 0 && <span className="arch-nav-badge">{billItems.length}</span>}
                </button>
                <button
                  type="button"
                  className={`arch-nav-item ${activeTab === 'advances' ? 'active' : ''}`}
                  onClick={() => selectTab('advances')}
                >
                  <span className="arch-nav-item-left"><BookmarkCheck size={17} /> Advances</span>
                  {activeAdvancesCount > 0 && <span className="arch-nav-badge">{activeAdvancesCount}</span>}
                </button>
                <button
                  type="button"
                  className={`arch-nav-item ${activeTab === 'returns' ? 'active' : ''}`}
                  onClick={() => selectTab('returns')}
                >
                  <span className="arch-nav-item-left"><RotateCcw size={17} /> Returns &amp; Exchange</span>
                </button>
                <button
                  type="button"
                  className={`arch-nav-item ${activeTab === 'inventory' ? 'active' : ''}`}
                  onClick={() => selectTab('inventory')}
                >
                  <span className="arch-nav-item-left"><Package size={17} /> Inventory</span>
                  {lowStockCount > 0 && <span className="arch-nav-badge warn">{lowStockCount}</span>}
                </button>
                <button
                  type="button"
                  className={`arch-nav-item ${activeTab === 'rooms' ? 'active' : ''}`}
                  onClick={() => selectTab('rooms')}
                >
                  <span className="arch-nav-item-left"><Layers size={17} /> Room Estimate</span>
                </button>
                <button
                  type="button"
                  className={`arch-nav-item ${activeTab === 'bathroom' ? 'active' : ''}`}
                  onClick={() => selectTab('bathroom')}
                >
                  <span className="arch-nav-item-left"><Bath size={17} /> Bathroom 3D</span>
                </button>
                {!isOwner && (
                  <button
                    type="button"
                    className={`arch-nav-item ${activeTab === 'drafts' ? 'active' : ''}`}
                    onClick={() => selectTab('drafts')}
                  >
                    <span className="arch-nav-item-left"><ClipboardCheck size={17} /> Drafts</span>
                    {pendingDraftsCount > 0 && <span className="arch-nav-badge warn">{pendingDraftsCount}</span>}
                  </button>
                )}
              </div>

              {isOwner && (
                <div className="arch-nav-group">
                  <span className="arch-nav-label">Owner Management</span>
                  <button
                    type="button"
                    className={`arch-nav-item ${activeTab === 'drafts' ? 'active' : ''}`}
                    onClick={() => selectTab('drafts')}
                  >
                    <span className="arch-nav-item-left"><ClipboardCheck size={17} /> Drafts &amp; Approvals</span>
                    {pendingDraftsCount > 0 && <span className="arch-nav-badge warn">{pendingDraftsCount}</span>}
                  </button>
                  <button
                    type="button"
                    className={`arch-nav-item ${activeTab === 'summary' ? 'active' : ''}`}
                    onClick={() => selectTab('summary')}
                  >
                    <span className="arch-nav-item-left"><BarChart3 size={17} /> Analytics &amp; Credit</span>
                  </button>
                  <button
                    type="button"
                    className={`arch-nav-item ${activeTab === 'expenses' ? 'active' : ''}`}
                    onClick={() => selectTab('expenses')}
                  >
                    <span className="arch-nav-item-left"><Users size={17} /> Expenses &amp; Payroll</span>
                  </button>
                  <button
                    type="button"
                    className={`arch-nav-item ${activeTab === 'gstTally' ? 'active' : ''}`}
                    onClick={() => selectTab('gstTally')}
                  >
                    <span className="arch-nav-item-left"><FileSpreadsheet size={17} /> GST Tally</span>
                  </button>
                  <button
                    type="button"
                    className={`arch-nav-item ${activeTab === 'houseContracts' ? 'active' : ''}`}
                    onClick={() => selectTab('houseContracts')}
                  >
                    <span className="arch-nav-item-left"><Building2 size={17} /> House Contracts</span>
                  </button>
                </div>
              )}
            </nav>
          </div>

          <div className="arch-sidebar-footer">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <span className={`arch-pwa-dot ${isOnline ? '' : 'offline'}`} aria-hidden="true" />
              {isOnline ? 'Offline PWA • Synced' : 'Offline Mode'}
            </span>
          </div>
        </aside>

        {/* Main Workspace Column */}
        <div className="arch-main">
          <header className="arch-header no-print">
            <div className="arch-header-left">
              <button
                type="button"
                className="arch-mobile-menu-btn"
                aria-label="Open navigation menu"
                onClick={() => setSidebarOpen(true)}
              >
                <Menu size={18} />
              </button>
              <h1 className="arch-header-title">{tabTitleMap[activeTab]}</h1>
            </div>

            <div className="arch-header-right">
              {isOwner && (activeTab === 'home' || activeTab === 'summary') && (
                <>
                  <input
                    ref={fullBackupInputRef}
                    type="file"
                    accept=".json,application/json"
                    style={{ display: 'none' }}
                    onChange={handleRestoreBackupFile}
                  />
                  <button
                    type="button"
                    className="btn btn-light btn-xs desktop-only"
                    onClick={() => fullBackupInputRef.current?.click()}
                    title="Restore Full Shop Backup (Tiles, Bills & Credit Khata)"
                  >
                    <Upload size={14} />
                    Restore
                  </button>
                  <button
                    type="button"
                    className="btn btn-light btn-xs desktop-only"
                    onClick={handleExportFullBackup}
                    title="Download Full Shop Backup (.json)"
                  >
                    <Download size={14} />
                    Backup
                  </button>
                </>
              )}
              {activeTab === 'rooms' && (
                <>
                  <button
                    type="button"
                    className="btn btn-light btn-xs desktop-only"
                    onClick={handleResetAll}
                    title="Start a fresh estimate"
                  >
                    <RotateCcw size={14} />
                    Reset
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-xs desktop-only"
                    onClick={handleProceedFromRooms}
                    disabled={summary.validRoomCount === 0}
                  >
                    Proceed to Billing
                    <ArrowRight size={14} />
                  </button>
                </>
              )}

              <span className="arch-pill mono desktop-only" title="Active paper bill serial">
                <Receipt size={14} color="var(--accent-hover)" />
                Paper Bill Sync: #{nextInvoiceSerial}
              </span>

              <span
                className={`arch-pill ${isOwner ? 'role-owner' : 'role-staff'}`}
                title={user.email || displayName || ''}
              >
                <ShieldCheck size={14} />
                {isOwner ? 'Owner' : 'Floor Staff'}
              </span>

              <button
                type="button"
                className="btn btn-light btn-xs"
                onClick={() => void signOutUser()}
                title="Sign Out"
                aria-label="Sign Out"
              >
                <LogOut size={14} />
                <span className="desktop-only">Sign Out</span>
              </button>
            </div>
          </header>

          <main className="arch-content">

        {isOwner && expiredAdvancesPrompt.length > 0 && (
          <div
            className="inv-banner no-print"
            role="alert"
            style={{
              marginBottom: 18,
              background: '#fffbeb',
              borderColor: '#f59e0b',
              color: '#78350f',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>
                {expiredAdvancesPrompt.length} advance hold
                {expiredAdvancesPrompt.length === 1 ? '' : 's'} expired
              </strong>{' '}
              — release locked boxes back to stock now? (
              {expiredAdvancesPrompt
                .slice(0, 3)
                .map((b) => `${b.customerName} (${b.expiresAt})`)
                .join(', ')}
              {expiredAdvancesPrompt.length > 3
                ? ` +${expiredAdvancesPrompt.length - 3} more`
                : ''}
              )
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary btn-xs"
                disabled={releasingExpiredAdvances}
                onClick={() => {
                  void releaseAllExpiredAdvances()
                    .then((count) => {
                      if (count > 0) {
                        showBackupMsg(
                          'ok',
                          `Released ${count} expired advance hold${count === 1 ? '' : 's'} and restored locked boxes to stock.`,
                        )
                      }
                    })
                    .catch((err) => {
                      showBackupMsg(
                        'err',
                        `Failed to release expired advance holds: ${err instanceof Error ? err.message : String(err)}`,
                      )
                    })
                }}
              >
                {releasingExpiredAdvances
                  ? 'Releasing...'
                  : 'Release All Expired Locks'}
              </button>
              <button
                type="button"
                className="btn btn-light btn-xs"
                onClick={() => {
                  dismissExpiredAdvancesPrompt()
                  setActiveTab('advances')
                }}
              >
                Review / Extend
              </button>
              <button
                type="button"
                className="btn btn-light btn-xs"
                onClick={dismissExpiredAdvancesPrompt}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {backupBanner && (
          <div
            className={`inv-banner ${backupBanner.type} no-print`}
            role="status"
            style={{ marginBottom: 18 }}
          >
            <span>{backupBanner.text}</span>
          </div>
        )}

        {isOwner && inventory.length === 0 && (
          <div
            className="card no-print"
            style={{
              marginBottom: 18,
              padding: '14px 18px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              borderLeft: '4px solid var(--accent, #b45309)',
            }}
          >
            <div>
              <strong style={{ fontSize: '0.94rem' }}>
                Stock inventory is empty
              </strong>
              <p
                style={{
                  margin: '2px 0 0',
                  fontSize: '0.82rem',
                  color: 'var(--ink-muted, #57534e)',
                }}
              >
                Add tiles in Inventory, restore a backup, or load starter sample
                tiles to test billing.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-light"
              onClick={handleLoadSampleData}
            >
              <Sparkles size={15} />
              Load Sample Data
            </button>
          </div>
        )}

        {isOwner && activeTab === 'home' && (
          <>
            <HomeTab
              inventory={inventory}
              bills={ownerEnrichedBills}
              employees={employees}
              expenses={expenses}
              tileReturns={tileReturns}
              advanceBookings={advanceBookings}
              stockAdjustments={stockAdjustments}
              todayDate={todayISO()}
              pendingDraftsCount={pendingDraftsCount}
              onNavigate={(tab) => {
                setActiveTab(tab)
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            />
            <div style={{ marginTop: 18 }}>
              <ApprovalRulesCard
                rules={approvalRules}
                onSaveRules={handleSaveApprovalRules}
              />
            </div>
          </>
        )}

        {activeTab === 'rooms' && (
          <div className="no-print">
        {/* Step 1: Rooms & Measurements */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <span className="step-pill">1</span>
                Rooms &amp; Tile Sizes
              </h2>
            </div>
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={() => setShowCustomForm((s) => !s)}
            >
              <Plus size={14} />
              {showCustomForm ? 'Close' : 'Custom Size'}
            </button>
          </div>

          <div className="card-body">
            {/* Tile Size Quick Legend */}
            <div className="tile-legend">
              {tiles.map((t) => {
                const cov = getBoxCoverageSqFt(t)
                return (
                  <span key={t.id} className="tile-chip">
                    <strong>{t.name}</strong> · {t.piecesPerBox} pcs/box (
                    <span className="mono">{formatFraction(cov, 2)}</span>{' '}
                    sq.ft/box)
                  </span>
                )
              })}
            </div>

            {showCustomForm && (
              <div className="custom-tile-box">
                <div>
                  <label className="field-label" htmlFor="ct-width">
                    Width
                  </label>
                  <input
                    id="ct-width"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 12"
                    value={customWidth}
                    onChange={(e) => {
                      const clean = sanitizeDecimalInput(e.target.value)
                      if (clean !== null) setCustomWidth(clean)
                    }}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ct-height">
                    Height
                  </label>
                  <input
                    id="ct-height"
                    type="text"
                    inputMode="decimal"
                    placeholder="e.g. 18"
                    value={customHeight}
                    onChange={(e) => {
                      const clean = sanitizeDecimalInput(e.target.value)
                      if (clean !== null) setCustomHeight(clean)
                    }}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="ct-unit">
                    Unit
                  </label>
                  <select
                    id="ct-unit"
                    value={customUnit}
                    onChange={(e) =>
                      setCustomUnit(e.target.value as DimensionUnit)
                    }
                  >
                    <option value="ft">Feet (ft)</option>
                    <option value="in">Inches (in)</option>
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="ct-pcs">
                    Pieces / Box
                  </label>
                  <input
                    id="ct-pcs"
                    type="text"
                    inputMode="numeric"
                    placeholder="e.g. 6"
                    value={customPieces}
                    onChange={(e) => {
                      if (/^\d*$/.test(e.target.value)) {
                        setCustomPieces(e.target.value)
                      }
                    }}
                  />
                </div>
                <div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={handleAddCustomTile}
                  >
                    Add Size
                  </button>
                </div>
                {customError && (
                  <div
                    style={{
                      gridColumn: '1 / -1',
                      color: 'var(--danger)',
                      fontSize: '0.82rem',
                      fontWeight: 600,
                    }}
                  >
                    {customError}
                  </div>
                )}
              </div>
            )}

            <div className="rooms-table-wrap">
              <table className="rooms-table">
                <thead>
                  <tr>
                    <th style={{ width: 34 }}>#</th>
                    <th>Room Name</th>
                    <th style={{ width: 210 }}>Tile Size</th>
                    <th className="num" style={{ width: 115 }}>
                      Length (ft)
                    </th>
                    <th className="num" style={{ width: 115 }}>
                      Breadth (ft)
                    </th>
                    <th className="num" style={{ width: 115 }}>
                      Area (sq.ft)
                    </th>
                    <th className="num" style={{ width: 120 }}>
                      Exact Boxes
                    </th>
                    <th style={{ width: 42 }}></th>
                  </tr>
                </thead>
                <tbody>
                  {summary.roomCalculations.map((rc, index) => (
                    <tr key={rc.room.id}>
                      <td className="room-num mono" data-label="Room #">{index + 1}</td>
                      <td className="mobile-stack-cell" data-label="Room Name">
                        <input
                          type="text"
                          aria-label={`Room ${index + 1} name`}
                          placeholder={`Room ${index + 1}`}
                          value={rc.room.name}
                          onChange={(e) =>
                            handleUpdateRoom(rc.room.id, {
                              name: e.target.value,
                            })
                          }
                        />
                      </td>
                      <td className="mobile-stack-cell" data-label="Tile Size">
                        <select
                          aria-label={`Room ${index + 1} tile size`}
                          value={rc.room.tileId}
                          onChange={(e) =>
                            handleUpdateRoom(rc.room.id, {
                              tileId: e.target.value,
                            })
                          }
                        >
                          {tiles.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.piecesPerBox} pcs/box)
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="num mobile-stack-cell" data-label="Length (ft)">
                        <input
                          type="text"
                          inputMode="decimal"
                          className="mono"
                          style={{ textAlign: 'right' }}
                          aria-label={`Room ${index + 1} length in feet`}
                          placeholder="0"
                          value={rc.room.lengthFt}
                          onChange={(e) =>
                            handleUpdateRoom(
                              rc.room.id,
                              { lengthFt: e.target.value },
                              'lengthFt',
                            )
                          }
                        />
                      </td>
                      <td className="num mobile-stack-cell" data-label="Breadth (ft)">
                        <input
                          type="text"
                          inputMode="decimal"
                          className="mono"
                          style={{ textAlign: 'right' }}
                          aria-label={`Room ${index + 1} breadth in feet`}
                          placeholder="0"
                          value={rc.room.breadthFt}
                          onChange={(e) =>
                            handleUpdateRoom(
                              rc.room.id,
                              { breadthFt: e.target.value },
                              'breadthFt',
                            )
                          }
                        />
                      </td>
                      <td className="num mono" data-label="Area (sq.ft)">
                        {rc.isValid ? formatFraction(rc.areaSqFt, 2) : '—'}
                      </td>
                      <td className="num mono" style={{ fontWeight: 600 }} data-label="Exact Boxes">
                        {rc.isValid ? formatFraction(rc.exactBoxes, 2) : '—'}
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-icon"
                          aria-label={`Remove ${rc.room.name || `Room ${index + 1}`}`}
                          title="Remove room"
                          onClick={() => handleRemoveRoom(rc.room.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="quick-add-row">
              <div className="quick-presets">
                <span>Quick add:</span>
                {ROOM_NAME_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="chip-btn"
                    onClick={() => handleAddRoom(preset)}
                  >
                    + {preset}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => handleAddRoom('')}
              >
                <Plus size={16} />
                Add Room
              </button>
            </div>
          </div>
        </section>

        {/* Step 2: Calculated Boxes per Room, Rounding & Pricing */}
        <section className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <span className="step-pill">2</span>
                Boxes &amp; Pricing
              </h2>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Calculator size={16} color="var(--accent)" />
              <span
                style={{
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  color: 'var(--ink-muted)',
                }}
              >
                {summary.validRoomCount}{' '}
                {summary.validRoomCount === 1 ? 'room' : 'rooms'}
              </span>
            </div>
          </div>

          {summary.sizeRows.length === 0 ? (
            <div className="empty-state">
              Enter Length and Breadth (in feet) for at least one room above to
              see calculated boxes per room.
            </div>
          ) : (
            <>
              <div className="summary-table-wrap">
                <table className="summary-table">
                  <thead>
                    <tr>
                      <th>Room & Tile Size</th>
                      <th className="num">Area</th>
                      <th className="num">Exact Boxes</th>
                      <th>Your Rounding Choice</th>
                      <th className="num">Final Boxes</th>
                      <th className="num">Price / Box (₹)</th>
                      <th className="num">Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.sizeRows.map((row) => {
                      return (
                        <tr key={row.id}>
                          <td className="mobile-stack-cell" data-label="Room & Tile">
                            <div className="size-name">{row.roomName}</div>
                            <div className="size-sub">
                              {row.tile.name} · {row.tile.piecesPerBox} pcs/box ·{' '}
                              <span className="mono">
                                {formatFraction(row.boxCoverageSqFt, 2)}
                              </span>{' '}
                              sq.ft./box
                            </div>
                            {row.tile.id === '1x1.5-ft' && (
                              <div className="bath-area-hint">
                                Single {row.room.lengthFt}×{row.room.breadthFt}{' '}
                                ft surface ({formatFraction(row.totalAreaSqFt, 2)}{' '}
                                sq.ft. = {row.finalBoxes}{' '}
                                {row.finalBoxes === 1 ? 'box' : 'boxes'}). For
                                full 4-wall bathroom lines, click{' '}
                                <strong>Calculate Bathroom Concept</strong>{' '}
                                below.
                              </div>
                            )}
                            <label className="skirting-toggle-row">
                              <span className="skirting-switch">
                                <input
                                  type="checkbox"
                                  checked={row.includeSkirting}
                                  onChange={(e) =>
                                    handleToggleSkirting(
                                      row.id,
                                      e.target.checked,
                                    )
                                  }
                                />
                                <span className="skirting-slider" />
                              </span>
                              <span>+ Include 4&quot; Skirting</span>
                            </label>
                            {row.includeSkirting && (
                              <div className="skirting-sub">
                                Includes +
                                <span className="mono">
                                  {formatFraction(row.skirtingExactBoxes, 2)}
                                </span>{' '}
                                boxes (
                                <span className="mono">
                                  {formatFraction(row.skirtingTotalRft, 2)}
                                </span>{' '}
                                rft) for 4&quot; skirting
                              </div>
                            )}
                          </td>
                          <td className="num mono" data-label="Area">
                            {formatFraction(row.totalAreaSqFt, 2)} sq.ft.
                          </td>
                          <td className="num mono" style={{ fontWeight: 600 }} data-label="Exact Boxes">
                            {formatFraction(row.totalExactBoxes, 2)}
                          </td>
                          <td className="mobile-stack-cell" data-label="Rounding">
                            {row.isExactInteger ? (
                              <span className="exact-badge">
                                Exact ({row.finalBoxes})
                              </span>
                            ) : (
                              <div
                                className="rounding-toggle"
                                role="group"
                                aria-label={`Rounding choice for ${row.roomName}`}
                              >
                                <button
                                  type="button"
                                  className={`rounding-btn ${
                                    row.rounding === 'ceil' ? 'active-up' : ''
                                  }`}
                                  onClick={() =>
                                    handleSetRounding(row.id, 'ceil')
                                  }
                                >
                                  Round Up ({row.ceilBoxes})
                                </button>
                                <button
                                  type="button"
                                  className={`rounding-btn ${
                                    row.rounding === 'floor'
                                      ? 'active-down'
                                      : ''
                                  }`}
                                  onClick={() =>
                                    handleSetRounding(row.id, 'floor')
                                  }
                                >
                                  Round Down ({row.floorBoxes})
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="num" data-label="Final Boxes">
                            <span className="final-boxes-pill mono">
                              {row.finalBoxes}
                            </span>
                          </td>
                          <td className="num mobile-stack-cell" data-label="Price / Box (₹)">
                            <div className="price-input-wrap">
                              <span className="price-prefix">₹</span>
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Price per box for ${row.roomName}`}
                                placeholder="0"
                                value={
                                  billingByTile[row.id]?.pricePerBox ?? ''
                                }
                                onChange={(e) =>
                                  handleSetPrice(row.id, e.target.value)
                                }
                              />
                            </div>
                          </td>
                          <td
                            className="num mono"
                            style={{ fontWeight: 700, fontSize: '0.98rem' }}
                            data-label="Amount (₹)"
                          >
                            {row.pricePerBox.gt(0)
                              ? formatINRExactTwoDecimals(row.lineTotal)
                              : '—'}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>

              {/* Grand Total Bar */}
              <div className="grand-total-bar">
                <div className="total-stats">
                  <div className="stat-item">
                    <span>Total Area</span>
                    <strong className="mono">
                      {formatFraction(summary.grandTotalAreaSqFt, 2)} sq.ft.
                    </strong>
                  </div>
                  <div className="stat-item">
                    <span>Total Exact Boxes</span>
                    <strong className="mono">
                      {formatFraction(summary.grandTotalExactBoxes, 2)}
                    </strong>
                  </div>
                  <div className="stat-item">
                    <span>Final Boxes</span>
                    <strong className="mono">{summary.grandTotalBoxes}</strong>
                  </div>
                </div>

                <div className="grand-amount">
                  <span>Grand Total Estimate</span>
                  <strong className="mono">
                    {formatINRExactTwoDecimals(summary.grandTotalAmount)}
                  </strong>
                </div>
              </div>
            </>
          )}
        </section>

        {/* Bottom Action Bar */}
        {summary.sizeRows.length > 0 && (
          <div className="rooms-bottom-actions">
            {targetBathRow && (
              <div className="bath-flow-group">
                {bathroomRows.length > 1 && (
                  <select
                    aria-label="Choose bathroom room for concept calculator"
                    value={targetBathRow.id}
                    onChange={(e) => setSelectedBathRoomId(e.target.value)}
                    style={{ width: 'auto' }}
                  >
                    {bathroomRows.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.roomName} ({b.room.lengthFt}×{b.room.breadthFt} ft)
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="button"
                  className="btn btn-dark"
                  onClick={handleSendToBathroomConcept}
                >
                  <Bath size={16} />
                  Calculate Bathroom Concept ({targetBathRow.roomName} ·{' '}
                  {targetBathRow.room.lengthFt}×{targetBathRow.room.breadthFt}{' '}
                  ft)
                  <ArrowRight size={16} />
                </button>
              </div>
            )}
            <button
              type="button"
              className="btn btn-proceed"
              onClick={handleProceedFromRooms}
            >
              Proceed to Billing
              <ArrowRight size={16} />
            </button>
          </div>
        )}
          </div>
        )}

        <div style={{ display: activeTab === 'bathroom' ? 'block' : 'none' }}>
          <Suspense fallback={<div className="card" style={{ padding: 24, textAlign: 'center' }}>Loading Bathroom Calculator...</div>}>
            <BathroomConceptCalculator
              linkedBathrooms={linkedBathrooms}
              otherRoomsCount={otherRoomsCount}
              selectionSignal={bathSelectionSignal}
              onProceedToBilling={handleProceedFromBathroom}
            />
          </Suspense>
        </div>

        {activeTab === 'billing' && (
          <BillingTab
            inventory={inventory}
            lineItems={billItems}
            onChangeLineItems={setBillItems}
            header={billHeader}
            onChangeHeader={setBillHeader}
            nextInvoiceSerial={nextInvoiceSerial}
            profitTiers={profitTiers}
            onChangeProfitTiers={handleChangeProfitTiers}
            savedBills={savedBills}
            onConfirmBill={handleConfirmBill}
            onDeleteSavedBill={handleDeleteSavedBill}
            onRecordCreditPayment={handleRecordCreditPayment}
            onMarkCreditReminded={handleMarkCreditReminded}
            onResetBillDraft={handleResetBillDraft}
            carryOverNote={carryOverNote}
            todayDate={todayISO()}
            isEmployeeMode={isEmployee}
            userRole={role ?? (isOwner ? 'owner' : 'employee')}
            onUpdateNextInvoiceSerial={handleUpdateNextInvoiceSerial}
            hasMoreBills={hasMoreBills}
            loadingOlderBills={loadingOlderBills}
            onLoadOlderBills={loadOlderBills}
            approvalRules={approvalRules}
            estimatorData={estimatorData}
            editingDraft={editingDraft}
            onSaveDraftBill={handleSaveDraftBill}
            onClearEditingDraft={() => setEditingDraft(null)}
          />
        )}

        {activeTab === 'advances' && (
          <Suspense fallback={<div className="card" style={{ padding: 24, textAlign: 'center' }}>Loading Advances...</div>}>
            <AdvancesTab
              inventory={inventory}
              advanceBookings={advanceBookings}
              currentUid={user?.uid ?? 'local-user'}
              userRole={role ?? (isOwner ? 'owner' : 'employee')}
              onCreateBooking={async (input) => {
                if (!ensureOnlineForCloudTx()) {
                  throw new Error('Offline mode: reconnect to internet to confirm transactions and lock stock')
                }
                return handleCreateAdvanceBooking(input)
              }}
              onUpdateBooking={async (id, updates) => {
                if (!ensureOnlineForCloudTx()) {
                  throw new Error('Offline mode: reconnect to internet to confirm transactions and lock stock')
                }
                return handleUpdateAdvanceBooking(id, updates)
              }}
              onReleaseBooking={async (id) => {
                if (!ensureOnlineForCloudTx()) {
                  throw new Error('Offline mode: reconnect to internet to confirm transactions and lock stock')
                }
                return handleReleaseAdvanceBooking(id)
              }}
              onConvertBooking={async (id, split) => {
                if (!ensureOnlineForCloudTx()) {
                  throw new Error('Offline mode: reconnect to internet to confirm transactions and lock stock')
                }
                return handleConvertAdvanceToBill(id, split)
              }}
            />
          </Suspense>
        )}

        {activeTab === 'drafts' && (
          <DraftsApprovalsTab
            drafts={draftBills}
            inventory={inventory}
            profitTiers={profitTiers}
            isOwner={isOwner}
            isEmployeeMode={isEmployee}
            onApproveAndFinalize={handleApproveAndFinalizeDraft}
            onMarkReviewed={handleMarkDraftReviewed}
            onRejectDraft={handleRejectDraft}
            onEditDraftInBilling={handleEditDraftInBilling}
            onFinalizeReviewedDraft={handleFinalizeReviewedDraft}
            onDeleteDraft={handleDeleteDraft}
          />
        )}

        {activeTab === 'returns' && (
          <Suspense fallback={<div className="card" style={{ padding: 24, textAlign: 'center' }}>Loading Returns &amp; Exchange...</div>}>
            <ReturnsTab
              inventory={inventory}
              tileReturns={tileReturns}
              savedBills={savedBills}
              todayDate={todayISO()}
              onRecordReturn={handleRecordStandaloneReturn}
              onDeleteReturn={handleDeleteStandaloneReturn}
              onConfirmExchange={async (input) => {
                if (!ensureOnlineForCloudTx()) {
                  throw new Error('Offline mode: reconnect to internet to confirm transactions and lock stock')
                }
                return handleConfirmExchangeBill(input)
              }}
              isEmployeeMode={isEmployee}
            />
          </Suspense>
        )}

        {activeTab === 'inventory' && (
          <StockInventoryTab
            inventory={inventory}
            onChangeInventory={handleChangeInventory}
            savedBills={savedBills}
            isEmployeeMode={isEmployee}
            onLogDamagedStock={async (input) => {
              if (!ensureOnlineForCloudTx()) {
                throw new Error('Offline mode: reconnect to internet to confirm transactions and lock stock')
              }
              return handleLogDamagedStock(input)
            }}
            stockAdjustments={stockAdjustments}
            advanceBookings={advanceBookings}
          />
        )}

        {isOwner && activeTab === 'expenses' && (
          <Suspense fallback={<div className="card" style={{ padding: 24, textAlign: 'center' }}>Loading Expenses...</div>}>
            <ExpensesTab
              employees={employees}
              onChangeEmployees={handleChangeEmployees}
              expenses={expenses}
              onChangeExpenses={handleChangeExpenses}
              bills={ownerEnrichedBills}
              inventory={inventory}
              tileReturns={tileReturns}
              todayDate={todayISO()}
            />
          </Suspense>
        )}

        {isOwner && activeTab === 'summary' && (
          <Suspense fallback={<div className="card" style={{ padding: 24, textAlign: 'center' }}>Loading Summary...</div>}>
            <BillSummaryTab
              bills={ownerEnrichedBills}
              inventory={inventory}
              employees={employees}
              expenses={expenses}
              tileReturns={tileReturns}
              advanceBookings={advanceBookings}
              stockAdjustments={stockAdjustments}
              todayDate={todayISO()}
              onRecordCreditPayment={handleRecordCreditPayment}
              onMarkCreditReminded={handleMarkCreditReminded}
            />
          </Suspense>
        )}

        {isOwner && activeTab === 'gstTally' && <GstTallyTab />}

        {isOwner && activeTab === 'houseContracts' && <HouseContractsTab />}
          </main>
        </div>
      </div>

      {/* Owner In-App Push Notification Toasts */}
      {isOwner && ownerToasts.length > 0 && (
        <div className="owner-toast-stack no-print" aria-live="polite">
          {ownerToasts.map((t) => (
            <div key={t.id} className="toast-banner">
              <div>
                <strong>{t.title}</strong>
                <div>{t.body}</div>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Dismiss notification"
                onClick={() =>
                  setOwnerToasts((prev) => prev.filter((item) => item.id !== t.id))
                }
              >
                ×
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav no-print" aria-label="Mobile quick navigation">
        <button
          type="button"
          className={`mobile-bottom-btn ${activeTab === 'billing' ? 'active' : ''}`}
          onClick={() => {
            setMobileMoreOpen(false)
            setActiveTab('billing')
          }}
        >
          <Receipt size={19} />
          <span>Billing</span>
        </button>
        {isOwner ? (
          <button
            type="button"
            className={`mobile-bottom-btn ${activeTab === 'drafts' ? 'active' : ''}`}
            onClick={() => {
              setMobileMoreOpen(false)
              setActiveTab('drafts')
            }}
          >
            <ClipboardCheck size={19} />
            <span>
              Drafts{pendingDraftsCount > 0 ? ` (${pendingDraftsCount})` : ''}
            </span>
          </button>
        ) : (
          <button
            type="button"
            className={`mobile-bottom-btn ${activeTab === 'drafts' ? 'active' : ''}`}
            onClick={() => {
              setMobileMoreOpen(false)
              setActiveTab('drafts')
            }}
          >
            <ClipboardCheck size={19} />
            <span>
              Drafts{pendingDraftsCount > 0 ? ` (${pendingDraftsCount})` : ''}
            </span>
          </button>
        )}
        {isOwner ? (
          <button
            type="button"
            className={`mobile-bottom-btn ${activeTab === 'inventory' ? 'active' : ''}`}
            onClick={() => {
              setMobileMoreOpen(false)
              setActiveTab('inventory')
            }}
          >
            <Package size={19} />
            <span>Stock</span>
          </button>
        ) : (
          <button
            type="button"
            className={`mobile-bottom-btn ${activeTab === 'rooms' ? 'active' : ''}`}
            onClick={() => {
              setMobileMoreOpen(false)
              setActiveTab('rooms')
            }}
          >
            <Layers size={19} />
            <span>Estimate</span>
          </button>
        )}
        {!isOwner && (
          <button
            type="button"
            className={`mobile-bottom-btn ${activeTab === 'inventory' ? 'active' : ''}`}
            onClick={() => {
              setMobileMoreOpen(false)
              setActiveTab('inventory')
            }}
          >
            <Package size={19} />
            <span>Stock</span>
          </button>
        )}
        {!isOwner && (
          <button
            type="button"
            className={`mobile-bottom-btn ${activeTab === 'returns' ? 'active' : ''}`}
            onClick={() => {
              setMobileMoreOpen(false)
              setActiveTab('returns')
            }}
          >
            <RotateCcw size={19} />
            <span>Returns</span>
          </button>
        )}
        {isOwner && (
          <button
            type="button"
            className={`mobile-bottom-btn ${activeTab === 'summary' ? 'active' : ''}`}
            onClick={() => {
              setMobileMoreOpen(false)
              setActiveTab('summary')
            }}
          >
            <BarChart3 size={19} />
            <span>Summary</span>
          </button>
        )}
        {isOwner && (
          <button
            type="button"
            className={`mobile-bottom-btn ${
              mobileMoreOpen ||
              activeTab === 'home' ||
              activeTab === 'rooms' ||
              activeTab === 'bathroom' ||
              activeTab === 'returns' ||
              activeTab === 'expenses'
                ? 'active'
                : ''
            }`}
            onClick={() => setMobileMoreOpen((v) => !v)}
          >
            <MoreHorizontal size={19} />
            <span>More</span>
          </button>
        )}
      </nav>

      {/* Owner Mobile "More" Bottom Sheet */}
      {isOwner && mobileMoreOpen && (
        <div
          className="mobile-more-backdrop no-print"
          onClick={() => setMobileMoreOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="More navigation and shop tools"
        >
          <div
            className="mobile-more-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mobile-more-header">
              <div>
                <strong>More Tools &amp; Tabs</strong>
                <span>{displayName || user.email}</span>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close menu"
                onClick={() => setMobileMoreOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="mobile-more-grid">
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'home' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('home')
                  setMobileMoreOpen(false)
                }}
              >
                <Home size={18} />
                <span>Home</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'rooms' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('rooms')
                  setMobileMoreOpen(false)
                }}
              >
                <Layers size={18} />
                <span>Estimate</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'bathroom' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('bathroom')
                  setMobileMoreOpen(false)
                }}
              >
                <Bath size={18} />
                <span>Bathroom</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'returns' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('returns')
                  setMobileMoreOpen(false)
                }}
              >
                <RotateCcw size={18} />
                <span>Returns</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'expenses' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('expenses')
                  setMobileMoreOpen(false)
                }}
              >
                <Users size={18} />
                <span>Expenses</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'advances' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('advances')
                  setMobileMoreOpen(false)
                }}
              >
                <BookmarkCheck size={18} />
                <span>Advances</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'gstTally' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('gstTally')
                  setMobileMoreOpen(false)
                }}
              >
                <FileSpreadsheet size={18} />
                <span>GST Tally</span>
              </button>
              <button
                type="button"
                className={`mobile-more-item ${activeTab === 'houseContracts' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('houseContracts')
                  setMobileMoreOpen(false)
                }}
              >
                <Building2 size={18} />
                <span>House Contracts</span>
              </button>
              <button
                type="button"
                className="mobile-more-item"
                onClick={() => {
                  setMobileMoreOpen(false)
                  handleExportFullBackup()
                }}
              >
                <Download size={18} />
                <span>Backup Shop</span>
              </button>
              <button
                type="button"
                className="mobile-more-item"
                onClick={() => {
                  setMobileMoreOpen(false)
                  fullBackupInputRef.current?.click()
                }}
              >
                <Upload size={18} />
                <span>Restore Backup</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Backup Restore Confirmation Modal with Diff Preview */}
      {isOwner && pendingRestore && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-modal-title"
        >
          <div className="bill-modal-box" style={{ maxWidth: 480 }}>
            <div className="bill-modal-header">
              <div>
                <span className="bill-modal-tag">Backup Restore Preview</span>
                <h3 id="restore-modal-title" style={{ margin: '6px 0 0' }}>
                  Replace Current Shop Data?
                </h3>
              </div>
            </div>
            <p
              style={{
                fontSize: '0.88rem',
                color: 'var(--ink-muted, #57534e)',
                margin: '10px 0 14px',
              }}
            >
              Review the differences below before restoring. This will overwrite
              all current local shop data and cannot be undone.
            </p>
            <div className="summary-table-wrap" style={{ marginBottom: 16 }}>
              <table className="summary-table">
                <thead>
                  <tr>
                    <th>Dataset</th>
                    <th className="num">Current</th>
                    <th className="num">Backup</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>Tiles in Stock</td>
                    <td className="num mono">{inventory.length}</td>
                    <td className="num mono">{pendingRestore.inventory.length}</td>
                  </tr>
                  <tr>
                    <td>Saved Bills</td>
                    <td className="num mono">{savedBills.length}</td>
                    <td className="num mono">{pendingRestore.bills.length}</td>
                  </tr>
                  <tr>
                    <td>Tile Returns</td>
                    <td className="num mono">{tileReturns.length}</td>
                    <td className="num mono">
                      {(pendingRestore.tileReturns ?? []).length}
                    </td>
                  </tr>
                  <tr>
                    <td>Employees</td>
                    <td className="num mono">{employees.length}</td>
                    <td className="num mono">
                      {(pendingRestore.employees ?? []).length}
                    </td>
                  </tr>
                  <tr>
                    <td>Expenses</td>
                    <td className="num mono">{expenses.length}</td>
                    <td className="num mono">
                      {(pendingRestore.expenses ?? []).length}
                    </td>
                  </tr>
                  <tr>
                    <td>Next Invoice #</td>
                    <td className="num mono">{nextInvoiceSerial}</td>
                    <td className="num mono">
                      {pendingRestore.nextInvoiceSerial}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setPendingRestore(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmRestoreBackup}
              >
                Confirm Restore
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Destructive Bill Delete Confirmation Modal */}
      {isOwner && pendingDeleteBill && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-bill-modal-title"
        >
          <div className="bill-modal-box" style={{ maxWidth: 440 }}>
            <div className="bill-modal-header">
              <div>
                <span className="bill-modal-tag">Confirm Permanent Delete</span>
                <h3 id="delete-bill-modal-title" style={{ margin: '6px 0 0' }}>
                  Delete Invoice {pendingDeleteBill.invoiceNumber}?
                </h3>
              </div>
            </div>
            <p
              style={{
                fontSize: '0.88rem',
                color: 'var(--ink-muted, #57534e)',
                margin: '10px 0 18px',
              }}
            >
              Deleting this bill will permanently erase its{' '}
              <strong>{pendingDeleteBill.historyParts}</strong> history and
              alter the customer credit ledger.
            </p>
            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setPendingDeleteBill(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-dark"
                onClick={handleConfirmDeleteBill}
              >
                <Trash2 size={15} />
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
