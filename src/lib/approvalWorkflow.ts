import type { BillLineItem, InventoryItem, PaymentMode } from './inventoryStore'
import { parseNonNegativeDecimal } from './tileCalculator'

export interface ApprovalRules {
  highValueLimit: number
  minMarginRetentionPercent: number
  requireApprovalOnCredit: boolean
  updatedAt?: string
}

export const DEFAULT_APPROVAL_RULES: ApprovalRules = {
  highValueLimit: 10000,
  minMarginRetentionPercent: 50,
  requireApprovalOnCredit: true,
}

export type DraftBillStatus =
  | 'draft'
  | 'pending_approval'
  | 'reviewed_can_proceed'
  | 'approved'
  | 'rejected'

export type ApprovalTriggerCode =
  | 'high_value'
  | 'credit_sale'
  | 'discount_threshold'

export interface EstimatorRoomSnapshot {
  roomName: string
  tileName: string
  lengthFt: string
  breadthFt: string
  areaSqFt: number
  includeSkirting: boolean
  skirtingRft: number
  skirtingBoxes: number
  exactBoxes: number
  finalBoxes: number
  wastagePercent?: number
}

export interface EstimatorSnapshotData {
  source: 'rooms' | 'bathroom' | 'combined'
  rooms: EstimatorRoomSnapshot[]
  bathroomSummary?: Array<{
    label: string
    areaSqFt: number
    totalBoxes: number
    layersSummary: string
  }>
  capturedAt: string
}

export interface DraftBillRecord {
  id: string
  status: DraftBillStatus
  createdByUid: string
  createdByName: string
  createdAt: string
  updatedAt: string
  date: string
  customerName: string
  customerPhone: string
  villageSite: string
  paymentMode: PaymentMode
  amountPaidInitial: string
  bargainTotal: string
  freeSampleWarranty?: boolean
  items: BillLineItem[]
  subtotal: string
  finalTotal: string
  totalBoxes: number
  requiresOwnerApproval: boolean
  triggers: ApprovalTriggerCode[]
  triggerLabels: string[]
  estimatorData: EstimatorSnapshotData | null
  ownerNote?: string
  finalizedBillId?: string
  finalizedInvoiceNumber?: string
  reviewedAt?: string
  approvedAt?: string
  rejectedAt?: string
}

export interface ApprovalEvaluationInput {
  items: BillLineItem[]
  inventory: InventoryItem[]
  paymentMode: PaymentMode
  finalTotal: number
  subtotal: number
  rules?: ApprovalRules
}

export interface ApprovalEvaluationResult {
  requiresOwnerApproval: boolean
  triggers: ApprovalTriggerCode[]
  triggerLabels: string[]
}

/**
 * Evaluates whether a draft bill requires owner approval based on bill value,
 * credit payment mode, and dynamic margin retention rules.
 * Neutral trigger labels never expose factory cost or margin percentages.
 */
export function evaluateDraftApprovalRequirements(
  input: ApprovalEvaluationInput,
): ApprovalEvaluationResult {
  const rules = input.rules ?? DEFAULT_APPROVAL_RULES
  const triggers: ApprovalTriggerCode[] = []
  const triggerLabels: string[] = []

  if (input.finalTotal >= rules.highValueLimit) {
    triggers.push('high_value')
    triggerLabels.push(`≥ ₹${rules.highValueLimit.toLocaleString('en-IN')}`)
  }

  if (
    rules.requireApprovalOnCredit &&
    input.paymentMode === 'Credit / Balance'
  ) {
    triggers.push('credit_sale')
    triggerLabels.push('Credit Sale')
  }

  const ratio =
    input.subtotal > 0 && input.finalTotal < input.subtotal
      ? input.finalTotal / input.subtotal
      : 1

  const inventoryById = new Map<string, InventoryItem>()
  for (const inv of input.inventory) {
    inventoryById.set(inv.id, inv)
  }

  let discountTriggered = false
  for (const line of input.items) {
    if (!line.inventoryItemId) continue
    const inv = inventoryById.get(line.inventoryItemId)
    if (!inv) continue

    const stdSell = parseNonNegativeDecimal(inv.defaultRate).toNumber()
    const cost = parseNonNegativeDecimal(inv.factoryRate ?? '0').toNumber()
    const effectiveUnitRate =
      parseNonNegativeDecimal(line.ratePerBox).toNumber() * ratio

    if (stdSell > 0 && cost > 0 && stdSell > cost) {
      const stdMarginPct = ((stdSell - cost) / stdSell) * 100
      const minAllowedMarginPct =
        stdMarginPct * (rules.minMarginRetentionPercent / 100)
      const actualMarginPct =
        effectiveUnitRate > 0
          ? ((effectiveUnitRate - cost) / effectiveUnitRate) * 100
          : -100

      if (actualMarginPct + 0.0001 < minAllowedMarginPct) {
        discountTriggered = true
        break
      }
    } else if (stdSell > 0) {
      const minAllowedRate = stdSell * (rules.minMarginRetentionPercent / 100)
      if (effectiveUnitRate + 0.0001 < minAllowedRate) {
        discountTriggered = true
        break
      }
    }
  }

  if (discountTriggered) {
    triggers.push('discount_threshold')
    triggerLabels.push('Discount Threshold')
  }

  return {
    requiresOwnerApproval: triggers.length > 0,
    triggers,
    triggerLabels,
  }
}

/**
 * Formats an ISO timestamp into a compact relative time label for draft cards.
 */
export function formatTimeAgo(isoString: string, nowMs?: number): string {
  const createdMs = Date.parse(isoString)
  if (Number.isNaN(createdMs)) return ''
  const diffMs = Math.max(0, (nowMs ?? Date.now()) - createdMs)
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 1) return 'Just now'
  if (mins < 60) return `${mins}m ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}
