import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, ShieldAlert } from 'lucide-react'
import {
  type ApprovalRules,
  DEFAULT_APPROVAL_RULES,
} from '../lib/approvalWorkflow'

interface ApprovalRulesCardProps {
  rules: ApprovalRules
  onSaveRules: (next: ApprovalRules) => Promise<void> | void
}

function sanitizeWholeOrDecimal(raw: string): string | null {
  if (raw === '') return ''
  if (/^\d*\.?\d*$/.test(raw)) return raw
  return null
}

export default function ApprovalRulesCard({
  rules,
  onSaveRules,
}: ApprovalRulesCardProps) {
  const [highValueInput, setHighValueInput] = useState(() =>
    String(rules.highValueLimit ?? DEFAULT_APPROVAL_RULES.highValueLimit),
  )
  const [minRetentionInput, setMinRetentionInput] = useState(() =>
    String(
      rules.minMarginRetentionPercent ??
        DEFAULT_APPROVAL_RULES.minMarginRetentionPercent,
    ),
  )
  const [requireCreditApproval, setRequireCreditApproval] = useState(
    rules.requireApprovalOnCredit ??
      DEFAULT_APPROVAL_RULES.requireApprovalOnCredit,
  )
  const [saving, setSaving] = useState(false)
  const [savedToast, setSavedToast] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')
  const savedTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setHighValueInput(
      String(rules.highValueLimit ?? DEFAULT_APPROVAL_RULES.highValueLimit),
    )
    setMinRetentionInput(
      String(
        rules.minMarginRetentionPercent ??
          DEFAULT_APPROVAL_RULES.minMarginRetentionPercent,
      ),
    )
    setRequireCreditApproval(
      rules.requireApprovalOnCredit ??
        DEFAULT_APPROVAL_RULES.requireApprovalOnCredit,
    )
  }, [
    rules.highValueLimit,
    rules.minMarginRetentionPercent,
    rules.requireApprovalOnCredit,
  ])

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current)
      }
    }
  }, [])

  const handleSave = async () => {
    setErrorMsg('')
    const parsedHighValue = Number(highValueInput.trim())
    const parsedRetention = Number(minRetentionInput.trim())

    if (
      highValueInput.trim() === '' ||
      !Number.isFinite(parsedHighValue) ||
      parsedHighValue < 0
    ) {
      setErrorMsg('Enter a valid High-Value Bill Threshold (₹0 or more).')
      return
    }
    if (
      minRetentionInput.trim() === '' ||
      !Number.isFinite(parsedRetention) ||
      parsedRetention < 0 ||
      parsedRetention > 100
    ) {
      setErrorMsg('Minimum Margin Retention must be between 0% and 100%.')
      return
    }

    setSaving(true)
    try {
      await onSaveRules({
        highValueLimit: Math.round(parsedHighValue),
        minMarginRetentionPercent: Math.round(parsedRetention * 100) / 100,
        requireApprovalOnCredit: requireCreditApproval,
        updatedAt: new Date().toISOString(),
      })
      setSavedToast(true)
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current)
      }
      savedTimerRef.current = window.setTimeout(() => {
        setSavedToast(false)
      }, 2500)
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to save approval rules.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="card approval-rules-card">
      <div className="card-header">
        <div>
          <h2 className="card-title">
            <ShieldAlert size={18} />
            Approval &amp; Threshold Rules
          </h2>
          <p className="card-subtitle">
            Control when employee counter drafts automatically require Owner
            sign-off before stock is deducted.
          </p>
        </div>
      </div>

      <div className="card-body">
        <div className="approval-rules-grid">
          <div className="approval-rule-field">
            <label
              className="field-label"
              htmlFor="approval-high-value-limit"
            >
              High-Value Bill Threshold (₹)
            </label>
            <input
              id="approval-high-value-limit"
              type="number"
              inputMode="decimal"
              min="0"
              step="500"
              value={highValueInput}
              onChange={(e) => {
                const next = sanitizeWholeOrDecimal(e.target.value)
                if (next !== null) setHighValueInput(next)
              }}
              placeholder={String(DEFAULT_APPROVAL_RULES.highValueLimit)}
              style={{ fontSize: '16px' }}
            />
            <p className="approval-rule-help">
              Bills at or above this total trigger Owner approval (default ₹
              {DEFAULT_APPROVAL_RULES.highValueLimit.toLocaleString('en-IN')}).
            </p>
          </div>

          <div className="approval-rule-field">
            <label
              className="field-label"
              htmlFor="approval-min-margin-retention"
            >
              Minimum Margin Retention (%)
            </label>
            <input
              id="approval-min-margin-retention"
              type="number"
              inputMode="decimal"
              min="0"
              max="100"
              step="5"
              value={minRetentionInput}
              onChange={(e) => {
                const next = sanitizeWholeOrDecimal(e.target.value)
                if (next !== null) setMinRetentionInput(next)
              }}
              placeholder={String(
                DEFAULT_APPROVAL_RULES.minMarginRetentionPercent,
              )}
              style={{ fontSize: '16px' }}
            />
            <p className="approval-rule-help">
              If standard margin is 20%, dropping below 10% triggers Owner
              approval.
            </p>
          </div>
        </div>

        <label className="approval-rules-toggle">
          <input
            type="checkbox"
            checked={requireCreditApproval}
            onChange={(e) => setRequireCreditApproval(e.target.checked)}
          />
          <span>
            <strong>Require Owner Approval on Credit / Udhaar Sales</strong>
            <small>
              Any draft with payment mode set to Credit / Balance must be
              approved by the Owner.
            </small>
          </span>
        </label>

        {errorMsg && (
          <div className="approval-rules-error" role="alert">
            {errorMsg}
          </div>
        )}

        <div className="approval-rules-actions">
          <button
            type="button"
            className="btn btn-primary mobile-full-btn"
            onClick={handleSave}
            disabled={saving}
            style={{ minHeight: '44px' }}
          >
            {savedToast ? (
              <>
                <CheckCircle2 size={16} />
                Saved
              </>
            ) : saving ? (
              'Saving...'
            ) : (
              'Save Approval Rules'
            )}
          </button>
        </div>
      </div>
    </section>
  )
}
