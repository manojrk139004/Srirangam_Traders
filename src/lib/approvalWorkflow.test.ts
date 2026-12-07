import { describe, expect, it } from 'vitest'
import {
  DEFAULT_APPROVAL_RULES,
  evaluateDraftApprovalRequirements,
  formatTimeAgo,
} from './approvalWorkflow'
import type { BillLineItem, InventoryItem } from './inventoryStore'

function makeInventoryItem(
  overrides: Partial<InventoryItem> = {},
): InventoryItem {
  return {
    id: 'inv-1',
    name: 'Ivory Gloss',
    size: '2 × 4 ft',
    category: 'Floor',
    boxes: 100,
    defaultRate: '500',
    factoryRate: '400',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeBillLineItem(
  overrides: Partial<BillLineItem> = {},
): BillLineItem {
  return {
    id: 'line-1',
    label: 'Living Room',
    tileSize: '2 × 4 ft',
    boxes: 10,
    inventoryItemId: 'inv-1',
    tileDesignQuery: 'Ivory Gloss',
    ratePerBox: '500',
    ...overrides,
  }
}

describe('evaluateDraftApprovalRequirements', () => {
  it('returns requiresOwnerApproval: false for a normal bill under limit, Cash/UPI, within margin threshold', () => {
    const inventory = [makeInventoryItem({ defaultRate: '500', factoryRate: '400' })]
    const items = [makeBillLineItem({ boxes: 10, ratePerBox: '500' })]

    const result = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'Cash',
      subtotal: 5000,
      finalTotal: 5000,
    })

    expect(result).toEqual({
      requiresOwnerApproval: false,
      triggers: [],
      triggerLabels: [],
    })
  })

  it('enforces high_value threshold at ₹10,000 default and custom highValueLimit', () => {
    const inventory = [makeInventoryItem()]
    const items = [makeBillLineItem({ boxes: 10, ratePerBox: '500' })]

    const below = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'UPI',
      subtotal: 9999.99,
      finalTotal: 9999.99,
    })
    expect(below.requiresOwnerApproval).toBe(false)
    expect(below.triggers).toEqual([])

    const atLimit = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'UPI',
      subtotal: 10000,
      finalTotal: 10000,
    })
    expect(atLimit.requiresOwnerApproval).toBe(true)
    expect(atLimit.triggers).toEqual(['high_value'])
    expect(atLimit.triggerLabels).toEqual(['≥ ₹10,000'])

    const customUnder = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'Cash',
      subtotal: 24999,
      finalTotal: 24999,
      rules: { ...DEFAULT_APPROVAL_RULES, highValueLimit: 25000 },
    })
    expect(customUnder.requiresOwnerApproval).toBe(false)

    const customAt = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'Cash',
      subtotal: 25000,
      finalTotal: 25000,
      rules: { ...DEFAULT_APPROVAL_RULES, highValueLimit: 25000 },
    })
    expect(customAt.requiresOwnerApproval).toBe(true)
    expect(customAt.triggers).toEqual(['high_value'])
    expect(customAt.triggerLabels).toEqual(['≥ ₹25,000'])
  })

  it('enforces credit_sale lock according to requireApprovalOnCredit', () => {
    const inventory = [makeInventoryItem()]
    const items = [makeBillLineItem({ boxes: 1, ratePerBox: '500' })]

    const locked = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'Credit / Balance',
      subtotal: 500,
      finalTotal: 500,
      rules: { ...DEFAULT_APPROVAL_RULES, requireApprovalOnCredit: true },
    })
    expect(locked.requiresOwnerApproval).toBe(true)
    expect(locked.triggers).toEqual(['credit_sale'])
    expect(locked.triggerLabels).toEqual(['Credit Sale'])

    const unlocked = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'Credit / Balance',
      subtotal: 500,
      finalTotal: 500,
      rules: { ...DEFAULT_APPROVAL_RULES, requireApprovalOnCredit: false },
    })
    expect(unlocked.requiresOwnerApproval).toBe(false)
    expect(unlocked.triggers).toEqual([])
  })

  it('evaluates dynamic discount/margin threshold on unit rate and lump-sum bargain discounts', () => {
    // defaultRate 500, factoryRate 400 => stdMarginPct = 20%, minAllowedMarginPct (50% retention) = 10%
    const inventory = [makeInventoryItem({ defaultRate: '500', factoryRate: '400' })]

    // 450 => (450 - 400) / 450 = 11.11% >= 10% -> allowed
    const allowed = evaluateDraftApprovalRequirements({
      items: [makeBillLineItem({ boxes: 10, ratePerBox: '450' })],
      inventory,
      paymentMode: 'Cash',
      subtotal: 4500,
      finalTotal: 4500,
    })
    expect(allowed.requiresOwnerApproval).toBe(false)
    expect(allowed.triggers).toEqual([])

    // 440 => (440 - 400) / 440 = 9.09% < 10% -> triggers discount_threshold
    const breachedRate = evaluateDraftApprovalRequirements({
      items: [makeBillLineItem({ boxes: 10, ratePerBox: '440' })],
      inventory,
      paymentMode: 'Cash',
      subtotal: 4400,
      finalTotal: 4400,
    })
    expect(breachedRate.requiresOwnerApproval).toBe(true)
    expect(breachedRate.triggers).toEqual(['discount_threshold'])
    expect(breachedRate.triggerLabels).toEqual(['Discount Threshold'])

    // Rate is 500, subtotal is 5000, bargain lump-sum finalTotal is 4400 => effectiveUnitRate = 440 -> triggers
    const breachedBargain = evaluateDraftApprovalRequirements({
      items: [makeBillLineItem({ boxes: 10, ratePerBox: '500' })],
      inventory,
      paymentMode: 'UPI',
      subtotal: 5000,
      finalTotal: 4400,
    })
    expect(breachedBargain.requiresOwnerApproval).toBe(true)
    expect(breachedBargain.triggers).toEqual(['discount_threshold'])
    expect(breachedBargain.triggerLabels).toEqual(['Discount Threshold'])
  })

  it('falls back to defaultRate percentage when factoryRate is not recorded', () => {
    const inventory = [
      makeInventoryItem({ defaultRate: '500', factoryRate: undefined }),
    ]
    const items = [makeBillLineItem({ boxes: 10, ratePerBox: '240' })]

    const result = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'Cash',
      subtotal: 2400,
      finalTotal: 2400,
    })
    expect(result.requiresOwnerApproval).toBe(true)
    expect(result.triggers).toEqual(['discount_threshold'])
  })

  it('keeps triggerLabels neutral and never exposes factory cost or margin % numbers', () => {
    const inventory = [makeInventoryItem({ defaultRate: '500', factoryRate: '387' })]
    const items = [makeBillLineItem({ boxes: 30, ratePerBox: '400' })]

    const result = evaluateDraftApprovalRequirements({
      items,
      inventory,
      paymentMode: 'Credit / Balance',
      subtotal: 12000,
      finalTotal: 11500,
    })

    expect(result.requiresOwnerApproval).toBe(true)
    expect(result.triggers).toEqual([
      'high_value',
      'credit_sale',
      'discount_threshold',
    ])
    const joined = result.triggerLabels.join(' | ')
    expect(joined).not.toContain('387')
    expect(joined).not.toContain('%')
    expect(joined.toLowerCase()).not.toContain('margin')
    expect(joined.toLowerCase()).not.toContain('factory')
    expect(result.triggerLabels).toEqual([
      '≥ ₹10,000',
      'Credit Sale',
      'Discount Threshold',
    ])
  })
})

describe('formatTimeAgo', () => {
  it('formats elapsed time cleanly', () => {
    const now = Date.parse('2026-12-07T12:00:00.000Z')
    expect(formatTimeAgo('2026-12-07T11:59:40.000Z', now)).toBe('Just now')
    expect(formatTimeAgo('2026-12-07T11:55:00.000Z', now)).toBe('5m ago')
    expect(formatTimeAgo('2026-12-07T10:00:00.000Z', now)).toBe('2h ago')
    expect(formatTimeAgo('2026-12-06T12:00:00.000Z', now)).toBe('1d ago')
    expect(formatTimeAgo('invalid-date', now)).toBe('')
  })
})
