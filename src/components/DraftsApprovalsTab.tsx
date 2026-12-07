import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  FileText,
  Layers,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react'
import {
  type ApprovalTriggerCode,
  type DraftBillRecord,
  type DraftBillStatus,
  formatTimeAgo,
} from '../lib/approvalWorkflow'
import {
  evaluateBillProfit,
  type InventoryItem,
  type ProfitThresholdTier,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

export interface DraftsApprovalsTabProps {
  drafts: DraftBillRecord[]
  inventory: InventoryItem[]
  profitTiers: ProfitThresholdTier[]
  isOwner: boolean
  isEmployeeMode?: boolean
  onApproveAndFinalize: (
    draft: DraftBillRecord,
    ownerNote?: string,
  ) => Promise<void> | void
  onMarkReviewed: (
    draft: DraftBillRecord,
    ownerNote?: string,
  ) => Promise<void> | void
  onRejectDraft: (
    draft: DraftBillRecord,
    ownerNote: string,
  ) => Promise<void> | void
  onEditDraftInBilling: (draft: DraftBillRecord) => void
  onFinalizeReviewedDraft: (draft: DraftBillRecord) => Promise<void> | void
  onDeleteDraft?: (draftId: string) => Promise<void> | void
}

type DraftFilterKey = 'pending' | 'all' | 'approved' | 'rejected'

const STATUS_META: Record<
  DraftBillStatus,
  { label: string; pillClass: string }
> = {
  draft: { label: 'Standard Draft', pillClass: 'draft-pill-neutral' },
  pending_approval: {
    label: 'Pending Approval',
    pillClass: 'draft-pill-warning',
  },
  reviewed_can_proceed: {
    label: 'Reviewed — Can Proceed',
    pillClass: 'draft-pill-info',
  },
  approved: { label: 'Approved', pillClass: 'draft-pill-success' },
  rejected: { label: 'Rejected', pillClass: 'draft-pill-danger' },
}

function getTriggerPillMeta(
  code: ApprovalTriggerCode,
  index: number,
  triggerLabels: string[],
): { label: string; pillClass: string } {
  const customLabel = triggerLabels[index]
  switch (code) {
    case 'credit_sale':
      return {
        label: customLabel || 'Credit Sale',
        pillClass: 'draft-pill-credit',
      }
    case 'high_value':
      return {
        label: customLabel || '> ₹10k',
        pillClass: 'draft-pill-highvalue',
      }
    case 'discount_threshold':
      return {
        label: customLabel || 'Discount Threshold',
        pillClass: 'draft-pill-discount',
      }
  }
}

function isPendingStatus(status: DraftBillStatus): boolean {
  return (
    status === 'draft' ||
    status === 'pending_approval' ||
    status === 'reviewed_can_proceed'
  )
}

interface DraftSummaryHeaderProps {
  draft: DraftBillRecord
  isEmployeeMode: boolean
  isExpanded?: boolean
  showChevron?: boolean
}

function DraftSummaryHeader({
  draft,
  isEmployeeMode,
  isExpanded = false,
  showChevron = false,
}: DraftSummaryHeaderProps) {
  const statusMeta = STATUS_META[draft.status]
  const customerLabel = draft.customerName.trim() || 'Walk-in Customer'
  const timeAgo = formatTimeAgo(draft.updatedAt || draft.createdAt)
  const itemCount = draft.items.length

  return (
    <div className="draft-card-header-inner">
      <div className="draft-card-top-row">
        <div className="draft-card-title-group">
          <strong className="draft-card-customer">{customerLabel}</strong>
          <span className="draft-card-meta-line">
            {draft.totalBoxes} {draft.totalBoxes === 1 ? 'box' : 'boxes'}
            {' · '}
            {itemCount} {itemCount === 1 ? 'item' : 'items'}
            {timeAgo ? ` · ${timeAgo}` : ''}
          </span>
        </div>

        <div className="draft-card-right-group">
          {!isEmployeeMode && (
            <span className="draft-card-total mono">
              ₹
              {formatINRExactTwoDecimals(
                parseNonNegativeDecimal(draft.finalTotal),
              )}
            </span>
          )}
          {showChevron &&
            (isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />)}
        </div>
      </div>

      <div className="draft-pills-row">
        <span className={`draft-pill ${statusMeta.pillClass}`}>
          {statusMeta.label}
        </span>

        {isEmployeeMode && draft.requiresOwnerApproval && (
          <span className="draft-pill draft-pill-warning">
            Requires Owner Approval
          </span>
        )}

        {draft.triggers.map((code, idx) => {
          const meta = getTriggerPillMeta(code, idx, draft.triggerLabels)
          return (
            <span key={`${code}-${idx}`} className={`draft-pill ${meta.pillClass}`}>
              {meta.label}
            </span>
          )
        })}
      </div>
    </div>
  )
}

interface DraftDetailBodyProps {
  draft: DraftBillRecord
  inventory: InventoryItem[]
  profitTiers: ProfitThresholdTier[]
  canActAsOwner: boolean
  isEmployeeMode: boolean
  ownerNoteValue: string
  onChangeOwnerNote: (next: string) => void
  busyAction: string | null
  actionError: string
  confirmDeleteId: string | null
  onRequestDeleteConfirm: (draftId: string | null) => void
  onRunAction: (
    actionKey: string,
    fn: () => Promise<void> | void,
  ) => Promise<void>
  onApproveAndFinalize: (
    draft: DraftBillRecord,
    ownerNote?: string,
  ) => Promise<void> | void
  onMarkReviewed: (
    draft: DraftBillRecord,
    ownerNote?: string,
  ) => Promise<void> | void
  onRejectDraft: (
    draft: DraftBillRecord,
    ownerNote: string,
  ) => Promise<void> | void
  onEditDraftInBilling: (draft: DraftBillRecord) => void
  onFinalizeReviewedDraft: (draft: DraftBillRecord) => Promise<void> | void
  onDeleteDraft?: (draftId: string) => Promise<void> | void
}

function DraftDetailBody({
  draft,
  inventory,
  profitTiers,
  canActAsOwner,
  isEmployeeMode,
  ownerNoteValue,
  onChangeOwnerNote,
  busyAction,
  actionError,
  confirmDeleteId,
  onRequestDeleteConfirm,
  onRunAction,
  onApproveAndFinalize,
  onMarkReviewed,
  onRejectDraft,
  onEditDraftInBilling,
  onFinalizeReviewedDraft,
  onDeleteDraft,
}: DraftDetailBodyProps) {
  const [estimatorOpen, setEstimatorOpen] = useState(false)

  const profitEval = useMemo(() => {
    if (!canActAsOwner) return null
    return evaluateBillProfit(
      draft.items,
      inventory,
      profitTiers,
      draft.bargainTotal || draft.finalTotal,
    )
  }, [
    canActAsOwner,
    draft.items,
    draft.bargainTotal,
    draft.finalTotal,
    inventory,
    profitTiers,
  ])

  const ownerActionable =
    canActAsOwner &&
    (draft.status === 'draft' ||
      draft.status === 'pending_approval' ||
      draft.status === 'reviewed_can_proceed')

  const showMarkReviewed =
    ownerActionable &&
    !draft.requiresOwnerApproval &&
    draft.status !== 'reviewed_can_proceed'

  const employeeCanFinalize =
    !canActAsOwner &&
    draft.status === 'reviewed_can_proceed' &&
    !draft.requiresOwnerApproval

  const employeeCanEdit =
    !canActAsOwner &&
    (draft.status === 'draft' || draft.status === 'rejected')

  const notePlaceholder =
    'Optional note for employee (or reason if rejecting)...'

  return (
    <div className="draft-detail-body">
      {/* Meta Grid */}
      <div className="draft-meta-grid">
        <div>
          <span className="draft-meta-label">Date</span>
          <span className="draft-meta-val">{draft.date}</span>
        </div>
        <div>
          <span className="draft-meta-label">Payment Mode</span>
          <span className="draft-meta-val">{draft.paymentMode}</span>
        </div>
        <div>
          <span className="draft-meta-label">Created By</span>
          <span className="draft-meta-val">
            {draft.createdByName || 'Counter Staff'}
          </span>
        </div>
        {draft.customerPhone && (
          <div>
            <span className="draft-meta-label">Phone</span>
            <span className="draft-meta-val mono">{draft.customerPhone}</span>
          </div>
        )}
        {draft.villageSite && (
          <div>
            <span className="draft-meta-label">Village / Site</span>
            <span className="draft-meta-val">{draft.villageSite}</span>
          </div>
        )}
        {!isEmployeeMode && (
          <div>
            <span className="draft-meta-label">Final Total</span>
            <span className="draft-meta-val mono">
              ₹
              {formatINRExactTwoDecimals(
                parseNonNegativeDecimal(draft.finalTotal),
              )}
            </span>
          </div>
        )}
        {draft.paymentMode === 'Credit / Balance' &&
          parseNonNegativeDecimal(draft.amountPaidInitial).gt(0) && (
            <div>
              <span className="draft-meta-label">Initial Paid</span>
              <span className="draft-meta-val mono">
                ₹
                {formatINRExactTwoDecimals(
                  parseNonNegativeDecimal(draft.amountPaidInitial),
                )}
              </span>
            </div>
          )}
        {draft.finalizedInvoiceNumber && (
          <div>
            <span className="draft-meta-label">Finalized Invoice</span>
            <span className="draft-meta-val mono">
              {draft.finalizedInvoiceNumber}
            </span>
          </div>
        )}
      </div>

      {/* Itemized List */}
      <div className="draft-section">
        <h4 className="draft-section-title">
          <FileText size={15} />
          Itemized Tiles ({draft.items.length})
        </h4>
        <div className="draft-items-list">
          {draft.items.map((item, idx) => {
            const qty = Math.max(0, Math.floor(item.boxes) || 0)
            const rate = parseNonNegativeDecimal(item.ratePerBox)
            const lineTotal = rate.times(qty)
            const displayTitle =
              item.tileDesignQuery?.trim() || item.label || 'Tile Item'
            return (
              <div
                key={item.id || `${draft.id}-item-${idx}`}
                className="draft-item-row"
              >
                <div className="draft-item-main">
                  <span className="draft-item-name">{displayTitle}</span>
                  <span className="draft-item-sub">
                    {item.tileSize} · {qty} {qty === 1 ? 'box' : 'boxes'} × ₹
                    {formatINRExactTwoDecimals(rate)}
                  </span>
                </div>
                <div className="draft-item-total mono">
                  ₹{formatINRExactTwoDecimals(lineTotal)}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {/* Optional Collapsible Estimator Breakdown (ONLY when estimatorData !== null) */}
      {draft.estimatorData !== null && (
        <div className="draft-section draft-estimator-drawer">
          <button
            type="button"
            className="draft-estimator-toggle"
            onClick={() => setEstimatorOpen((prev) => !prev)}
            aria-expanded={estimatorOpen}
          >
            <span className="draft-estimator-toggle-label">
              <Layers size={15} />
              Estimator Breakdown
            </span>
            {estimatorOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>

          {estimatorOpen && (
            <div className="draft-estimator-content">
              {draft.estimatorData.rooms.length > 0 && (
                <div className="draft-estimator-rooms">
                  {draft.estimatorData.rooms.map((room, rIdx) => (
                    <div
                      key={`${room.roomName}-${rIdx}`}
                      className="draft-estimator-room-row"
                    >
                      <div>
                        <strong>{room.roomName || `Room ${rIdx + 1}`}</strong>
                        <span className="draft-estimator-room-sub">
                          {room.tileName} · {room.lengthFt} × {room.breadthFt}{' '}
                          ft ({room.areaSqFt.toFixed(1)} sq.ft)
                          {room.includeSkirting
                            ? ` + Skirting (${room.skirtingRft.toFixed(1)} rft)`
                            : ''}
                        </span>
                      </div>
                      <div className="draft-estimator-room-boxes mono">
                        {room.finalBoxes} boxes
                        <small>exact {room.exactBoxes.toFixed(2)}</small>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {draft.estimatorData.bathroomSummary &&
                draft.estimatorData.bathroomSummary.length > 0 && (
                  <div className="draft-estimator-rooms">
                    {draft.estimatorData.bathroomSummary.map((bath, bIdx) => (
                      <div
                        key={`${bath.label}-${bIdx}`}
                        className="draft-estimator-room-row"
                      >
                        <div>
                          <strong>{bath.label}</strong>
                          <span className="draft-estimator-room-sub">
                            {bath.areaSqFt.toFixed(1)} sq.ft ·{' '}
                            {bath.layersSummary}
                          </span>
                        </div>
                        <div className="draft-estimator-room-boxes mono">
                          {bath.totalBoxes} boxes
                        </div>
                      </div>
                    ))}
                  </div>
                )}
            </div>
          )}
        </div>
      )}

      {/* Owner-only Profit & Margin Summary (NEVER rendered in Employee Mode) */}
      {canActAsOwner && !isEmployeeMode && profitEval && (
        <div
          className={`draft-section draft-owner-profit ${
            profitEval.isBillLoss
              ? 'is-loss'
              : profitEval.isBillBelowThreshold
                ? 'is-warning'
                : 'is-healthy'
          }`}
        >
          <div className="draft-owner-profit-header">
            <span className="draft-section-title">
              <ShieldCheck size={15} />
              Owner Profit &amp; Margin Summary
            </span>
            {profitEval.isBillLoss ? (
              <span className="draft-pill draft-pill-danger">
                Loss on Bill
              </span>
            ) : profitEval.isBillBelowThreshold ? (
              <span className="draft-pill draft-pill-warning">
                Below {profitEval.thresholdPct}% Margin Tier
              </span>
            ) : (
              <span className="draft-pill draft-pill-success">
                Healthy Margin
              </span>
            )}
          </div>

          <div className="draft-owner-profit-grid">
            <div>
              <span className="draft-meta-label">Listed Subtotal</span>
              <span className="draft-meta-val mono">
                ₹{formatINRExactTwoDecimals(profitEval.calculatedSubtotal)}
              </span>
            </div>
            <div>
              <span className="draft-meta-label">Factory Cost</span>
              <span className="draft-meta-val mono">
                ₹{formatINRExactTwoDecimals(profitEval.totalFactoryCost)}
              </span>
            </div>
            <div>
              <span className="draft-meta-label">Net Profit</span>
              <span className="draft-meta-val mono">
                ₹{formatINRExactTwoDecimals(profitEval.totalNetProfit)}
              </span>
            </div>
            <div>
              <span className="draft-meta-label">Margin %</span>
              <span className="draft-meta-val mono">
                {profitEval.billNetProfitPct !== null
                  ? `${profitEval.billNetProfitPct.toFixed(1)}%`
                  : 'N/A'}
              </span>
            </div>
          </div>

          {profitEval.uncostedItemCount > 0 && (
            <p className="draft-owner-profit-note">
              <AlertTriangle size={13} />
              {profitEval.uncostedItemCount}{' '}
              {profitEval.uncostedItemCount === 1 ? 'item has' : 'items have'}{' '}
              no factory cost recorded in inventory.
            </p>
          )}
        </div>
      )}

      {/* Existing Owner Note */}
      {draft.ownerNote && (
        <div className="draft-owner-note-display">
          <strong>Owner Note:</strong> {draft.ownerNote}
        </div>
      )}

      {/* Owner Note Input when actionable */}
      {ownerActionable && (
        <div className="draft-section">
          <label
            className="field-label"
            htmlFor={`draft-owner-note-${draft.id}`}
          >
            Owner Note
          </label>
          <input
            id={`draft-owner-note-${draft.id}`}
            type="text"
            value={ownerNoteValue}
            onChange={(e) => onChangeOwnerNote(e.target.value)}
            placeholder={notePlaceholder}
            style={{ fontSize: '16px' }}
          />
        </div>
      )}

      {actionError && (
        <div className="draft-action-error" role="alert">
          {actionError}
        </div>
      )}

      {/* Action Buttons */}
      <div className="draft-actions-bar">
        {ownerActionable && (
          <>
            <button
              type="button"
              className="btn btn-primary mobile-full-btn"
              disabled={busyAction !== null}
              onClick={() =>
                onRunAction('approve', () =>
                  onApproveAndFinalize(
                    draft,
                    ownerNoteValue.trim() || undefined,
                  ),
                )
              }
              style={{ minHeight: '44px' }}
            >
              <CheckCircle2 size={16} />
              {busyAction === 'approve'
                ? 'Finalizing...'
                : 'Approve & Finalize Bill'}
            </button>

            {showMarkReviewed && (
              <button
                type="button"
                className="btn btn-light mobile-full-btn"
                disabled={busyAction !== null}
                onClick={() =>
                  onRunAction('review', () =>
                    onMarkReviewed(draft, ownerNoteValue.trim() || undefined),
                  )
                }
                style={{ minHeight: '44px' }}
              >
                <Clock size={16} />
                {busyAction === 'review'
                  ? 'Updating...'
                  : 'Mark Reviewed — Employee Can Proceed'}
              </button>
            )}

            <button
              type="button"
              className="btn btn-light draft-btn-reject mobile-full-btn"
              disabled={busyAction !== null}
              onClick={() =>
                onRunAction('reject', () =>
                  onRejectDraft(
                    draft,
                    ownerNoteValue.trim() ||
                      'Please review and update this draft.',
                  ),
                )
              }
              style={{ minHeight: '44px' }}
            >
              <XCircle size={16} />
              {busyAction === 'reject'
                ? 'Rejecting...'
                : 'Reject / Request Edit'}
            </button>
          </>
        )}

        {employeeCanFinalize && (
          <button
            type="button"
            className="btn btn-primary mobile-full-btn"
            disabled={busyAction !== null}
            onClick={() =>
              onRunAction('finalize', () => onFinalizeReviewedDraft(draft))
            }
            style={{ minHeight: '44px' }}
          >
            <CheckCircle2 size={16} />
            {busyAction === 'finalize' ? 'Finalizing...' : 'Finalize Bill Now'}
          </button>
        )}

        {employeeCanEdit && (
          <button
            type="button"
            className="btn btn-light mobile-full-btn"
            disabled={busyAction !== null}
            onClick={() => onEditDraftInBilling(draft)}
            style={{ minHeight: '44px' }}
          >
            <Edit3 size={16} />
            Edit in Billing
          </button>
        )}

        {onDeleteDraft && draft.status !== 'approved' && (
          <>
            {confirmDeleteId === draft.id ? (
              <div className="draft-delete-confirm-group">
                <button
                  type="button"
                  className="btn btn-light draft-btn-reject mobile-full-btn"
                  disabled={busyAction !== null}
                  onClick={() =>
                    onRunAction('delete', async () => {
                      await onDeleteDraft(draft.id)
                      onRequestDeleteConfirm(null)
                    })
                  }
                  style={{ minHeight: '44px' }}
                >
                  <Trash2 size={16} />
                  {busyAction === 'delete' ? 'Deleting...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  className="btn btn-light mobile-full-btn"
                  disabled={busyAction !== null}
                  onClick={() => onRequestDeleteConfirm(null)}
                  style={{ minHeight: '44px' }}
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn btn-light mobile-full-btn"
                disabled={busyAction !== null}
                onClick={() => onRequestDeleteConfirm(draft.id)}
                style={{ minHeight: '44px' }}
              >
                <Trash2 size={16} />
                Delete Draft
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}

export default function DraftsApprovalsTab({
  drafts,
  inventory,
  profitTiers,
  isOwner,
  isEmployeeMode = false,
  onApproveAndFinalize,
  onMarkReviewed,
  onRejectDraft,
  onEditDraftInBilling,
  onFinalizeReviewedDraft,
  onDeleteDraft,
}: DraftsApprovalsTabProps) {
  const canActAsOwner = isOwner && !isEmployeeMode
  const [filter, setFilter] = useState<DraftFilterKey>('pending')
  const [expandedMobileId, setExpandedMobileId] = useState<string | null>(null)
  const [selectedDesktopId, setSelectedDesktopId] = useState<string | null>(
    null,
  )
  const [ownerNotesById, setOwnerNotesById] = useState<Record<string, string>>(
    {},
  )
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [actionError, setActionError] = useState('')
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  const sortedDrafts = useMemo(() => {
    return [...drafts].sort((a, b) =>
      (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt),
    )
  }, [drafts])

  const counts = useMemo(() => {
    let pending = 0
    let approved = 0
    let rejected = 0
    for (const d of sortedDrafts) {
      if (isPendingStatus(d.status)) pending++
      else if (d.status === 'approved') approved++
      else if (d.status === 'rejected') rejected++
    }
    return {
      pending,
      all: sortedDrafts.length,
      approved,
      rejected,
    }
  }, [sortedDrafts])

  const filteredDrafts = useMemo(() => {
    return sortedDrafts.filter((d) => {
      if (filter === 'pending') return isPendingStatus(d.status)
      if (filter === 'approved') return d.status === 'approved'
      if (filter === 'rejected') return d.status === 'rejected'
      return true
    })
  }, [sortedDrafts, filter])

  useEffect(() => {
    if (filteredDrafts.length === 0) {
      setSelectedDesktopId(null)
      return
    }
    if (
      !selectedDesktopId ||
      !filteredDrafts.some((d) => d.id === selectedDesktopId)
    ) {
      setSelectedDesktopId(filteredDrafts[0].id)
    }
  }, [filteredDrafts, selectedDesktopId])

  const selectedDesktopDraft = useMemo(
    () => filteredDrafts.find((d) => d.id === selectedDesktopId) ?? null,
    [filteredDrafts, selectedDesktopId],
  )

  const handleRunAction = async (
    actionKey: string,
    fn: () => Promise<void> | void,
  ) => {
    setActionError('')
    setBusyAction(actionKey)
    try {
      await fn()
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Action failed. Please try again.',
      )
    } finally {
      setBusyAction(null)
    }
  }

  const filterButtons: Array<{
    key: DraftFilterKey
    label: string
    count: number
  }> = [
    { key: 'pending', label: 'Pending', count: counts.pending },
    { key: 'all', label: 'All', count: counts.all },
    { key: 'approved', label: 'Approved', count: counts.approved },
    { key: 'rejected', label: 'Rejected', count: counts.rejected },
  ]

  return (
    <div className="drafts-approvals-tab">
      {/* Filter Pills */}
      <div className="drafts-filter-bar" role="tablist" aria-label="Draft status filter">
        {filterButtons.map((btn) => (
          <button
            key={btn.key}
            type="button"
            role="tab"
            aria-selected={filter === btn.key}
            className={`drafts-filter-pill ${
              filter === btn.key ? 'is-active' : ''
            }`}
            onClick={() => {
              setFilter(btn.key)
              setActionError('')
            }}
          >
            <span>{btn.label}</span>
            <span className="drafts-filter-count">{btn.count}</span>
          </button>
        ))}
      </div>

      {filteredDrafts.length === 0 ? (
        <div className="card drafts-empty-state">
          <div className="card-body">
            <p className="drafts-empty-title">
              No {filter === 'all' ? '' : filter} drafts found.
            </p>
            <p className="drafts-empty-sub">
              Draft bills saved from the Billing counter will appear here for
              review and finalization.
            </p>
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Accordion List (< 768px) */}
          <div className="drafts-mobile-list">
            {filteredDrafts.map((draft) => {
              const isExpanded = expandedMobileId === draft.id
              return (
                <article
                  key={draft.id}
                  className={`card draft-card ${isExpanded ? 'is-expanded' : ''}`}
                >
                  <button
                    type="button"
                    className="draft-card-accordion-trigger"
                    aria-expanded={isExpanded}
                    onClick={() => {
                      setExpandedMobileId(isExpanded ? null : draft.id)
                      setActionError('')
                      setConfirmDeleteId(null)
                    }}
                  >
                    <DraftSummaryHeader
                      draft={draft}
                      isEmployeeMode={isEmployeeMode}
                      isExpanded={isExpanded}
                      showChevron
                    />
                  </button>

                  {isExpanded && (
                    <div className="draft-card-accordion-body">
                      <DraftDetailBody
                        draft={draft}
                        inventory={inventory}
                        profitTiers={profitTiers}
                        canActAsOwner={canActAsOwner}
                        isEmployeeMode={isEmployeeMode}
                        ownerNoteValue={
                          ownerNotesById[draft.id] ?? draft.ownerNote ?? ''
                        }
                        onChangeOwnerNote={(next) =>
                          setOwnerNotesById((prev) => ({
                            ...prev,
                            [draft.id]: next,
                          }))
                        }
                        busyAction={busyAction}
                        actionError={actionError}
                        confirmDeleteId={confirmDeleteId}
                        onRequestDeleteConfirm={setConfirmDeleteId}
                        onRunAction={handleRunAction}
                        onApproveAndFinalize={onApproveAndFinalize}
                        onMarkReviewed={onMarkReviewed}
                        onRejectDraft={onRejectDraft}
                        onEditDraftInBilling={onEditDraftInBilling}
                        onFinalizeReviewedDraft={onFinalizeReviewedDraft}
                        onDeleteDraft={onDeleteDraft}
                      />
                    </div>
                  )}
                </article>
              )
            })}
          </div>

          {/* Desktop Split Master-Detail (>= 768px) */}
          <div className="drafts-desktop-split">
            <div className="drafts-desktop-list">
              {filteredDrafts.map((draft) => {
                const isSelected = selectedDesktopDraft?.id === draft.id
                return (
                  <button
                    key={draft.id}
                    type="button"
                    className={`card draft-card draft-card-selectable ${
                      isSelected ? 'is-selected' : ''
                    }`}
                    onClick={() => {
                      setSelectedDesktopId(draft.id)
                      setActionError('')
                      setConfirmDeleteId(null)
                    }}
                  >
                    <DraftSummaryHeader
                      draft={draft}
                      isEmployeeMode={isEmployeeMode}
                    />
                  </button>
                )
              })}
            </div>

            <div className="drafts-desktop-detail">
              {selectedDesktopDraft ? (
                <div className="card draft-detail-card">
                  <div className="card-header">
                    <DraftSummaryHeader
                      draft={selectedDesktopDraft}
                      isEmployeeMode={isEmployeeMode}
                    />
                  </div>
                  <div className="card-body">
                    <DraftDetailBody
                      draft={selectedDesktopDraft}
                      inventory={inventory}
                      profitTiers={profitTiers}
                      canActAsOwner={canActAsOwner}
                      isEmployeeMode={isEmployeeMode}
                      ownerNoteValue={
                        ownerNotesById[selectedDesktopDraft.id] ??
                        selectedDesktopDraft.ownerNote ??
                        ''
                      }
                      onChangeOwnerNote={(next) =>
                        setOwnerNotesById((prev) => ({
                          ...prev,
                          [selectedDesktopDraft.id]: next,
                        }))
                      }
                      busyAction={busyAction}
                      actionError={actionError}
                      confirmDeleteId={confirmDeleteId}
                      onRequestDeleteConfirm={setConfirmDeleteId}
                      onRunAction={handleRunAction}
                      onApproveAndFinalize={onApproveAndFinalize}
                      onMarkReviewed={onMarkReviewed}
                      onRejectDraft={onRejectDraft}
                      onEditDraftInBilling={onEditDraftInBilling}
                      onFinalizeReviewedDraft={onFinalizeReviewedDraft}
                      onDeleteDraft={onDeleteDraft}
                    />
                  </div>
                </div>
              ) : null}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
