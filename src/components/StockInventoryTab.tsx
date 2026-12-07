import { useMemo, useRef, useState } from 'react'
import {
  Download,
  Package,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  computeTileNetProfit,
  type CustomBoxOperator,
  filterInventoryItems,
  GENERAL_UNIT_OPTIONS,
  type InventoryItem,
  normalizeTileSize,
  type SavedBill,
  STANDARD_TILE_SIZES,
  type StockLevelFilter,
  TILE_CATEGORIES,
  type TileCategory,
  validateImportedInventory,
} from '../lib/inventoryStore'
import { formatINRExactTwoDecimals, parseNonNegativeDecimal } from '../lib/tileCalculator'

const MAX_BOXES = 999999

interface StockInventoryTabProps {
  inventory: InventoryItem[]
  onChangeInventory: (next: InventoryItem[]) => void
  savedBills?: SavedBill[]
  isEmployeeMode?: boolean
}

function sanitizeDecimal(value: string): string | null {
  if (value === '') return ''
  if (/^\d*\.?\d*$/.test(value)) return value
  return null
}

function sanitizeWholeInt(value: string): string | null {
  if (value === '') return ''
  if (/^\d*$/.test(value)) return value
  return null
}

function normalizeDecimalOnBlur(value: string): string {
  const trimmed = value.trim()
  if (trimmed === '') return ''
  return parseNonNegativeDecimal(trimmed).toFixed(2)
}

export default function StockInventoryTab({
  inventory,
  onChangeInventory,
  savedBills = [],
  isEmployeeMode = false,
}: StockInventoryTabProps) {
  // Add / Edit form state
  const [editingId, setEditingId] = useState<string | null>(null)
  const [formItemType, setFormItemType] = useState<'tile' | 'general'>('tile')
  const [formName, setFormName] = useState('')
  const [formSizeChoice, setFormSizeChoice] = useState<string>(
    STANDARD_TILE_SIZES[0],
  )
  const [formCustomSize, setFormCustomSize] = useState('')
  const [formUnitLabel, setFormUnitLabel] = useState<string>('Piece')
  const [formWeight, setFormWeight] = useState('')
  const [formCategory, setFormCategory] = useState<TileCategory>('Floor')
  const [formBoxes, setFormBoxes] = useState('')
  const [formFactoryRate, setFormFactoryRate] = useState('')
  const [formRate, setFormRate] = useState('')
  const [formError, setFormError] = useState('')

  // Filter state
  const [levelFilter, setLevelFilter] = useState<StockLevelFilter>('all')
  const [customOp, setCustomOp] = useState<CustomBoxOperator>('none')
  const [customThreshold, setCustomThreshold] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [sizeFilter, setSizeFilter] = useState('all')

  // Quick "+ Add Boxes" inline state
  const [addingRowId, setAddingRowId] = useState<string | null>(null)
  const [addBoxesDelta, setAddBoxesDelta] = useState('')

  // Status banner, delete modal & file input
  const [bannerMsg, setBannerMsg] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)
  const [deleteConfirmItem, setDeleteConfirmItem] =
    useState<InventoryItem | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  function showBanner(type: 'ok' | 'err', text: string) {
    setBannerMsg({ type, text })
    window.setTimeout(() => {
      setBannerMsg((cur) => (cur?.text === text ? null : cur))
    }, 3500)
  }

  const counts = useMemo(() => {
    let out = 0
    let low = 0
    let medium = 0
    let high = 0
    let bulk = 0
    let totalBoxes = 0
    for (const item of inventory) {
      totalBoxes += item.boxes
      if (item.boxes === 0) out++
      else if (item.boxes < 20) low++
      if (item.boxes >= 20 && item.boxes <= 35) medium++
      if (item.boxes > 35) high++
      if (item.boxes >= 100) bulk++
    }
    return {
      all: inventory.length,
      out,
      low,
      medium,
      high,
      bulk,
      totalBoxes,
    }
  }, [inventory])

  const allSizesInInventory = useMemo(() => {
    const set = new Set<string>([...STANDARD_TILE_SIZES])
    for (const item of inventory) {
      if (item.size.trim()) set.add(item.size.trim())
    }
    return Array.from(set)
  }, [inventory])

  const filteredItems = useMemo(
    () =>
      filterInventoryItems(inventory, {
        level: levelFilter,
        customOp,
        customThreshold,
        searchQuery,
        sizeFilter,
      }),
    [inventory, levelFilter, customOp, customThreshold, searchQuery, sizeFilter],
  )

  function resetForm() {
    setEditingId(null)
    setFormItemType('tile')
    setFormName('')
    setFormSizeChoice(STANDARD_TILE_SIZES[0])
    setFormCustomSize('')
    setFormUnitLabel('Piece')
    setFormWeight('')
    setFormCategory('Floor')
    setFormBoxes('')
    setFormFactoryRate('')
    setFormRate('')
    setFormError('')
  }

  const formProfitPreview = useMemo(
    () => computeTileNetProfit(formRate, formFactoryRate),
    [formRate, formFactoryRate],
  )

  function handleSaveForm(e: React.FormEvent) {
    e.preventDefault()
    if (isEmployeeMode) return
    const cleanName = formName.trim()
    if (!cleanName) {
      setFormError(
        formItemType === 'general'
          ? 'Please enter an Item Name.'
          : 'Please enter a Tile Design Name.',
      )
      return
    }
    const cleanWeight = formWeight.trim()
    const finalSize =
      formItemType === 'general'
        ? cleanWeight
          ? `${formUnitLabel} · ${cleanWeight}`
          : formUnitLabel
        : formSizeChoice === '__custom__'
          ? formCustomSize.trim()
          : formSizeChoice
    if (!finalSize) {
      setFormError('Please enter a custom Tile Size.')
      return
    }

    const normalizedName = cleanName.toLowerCase()
    const normalizedSize = normalizeTileSize(finalSize)
    const duplicate = inventory.find(
      (item) =>
        item.id !== editingId &&
        item.name.trim().toLowerCase() === normalizedName &&
        normalizeTileSize(item.size) === normalizedSize,
    )
    if (duplicate) {
      setFormError(
        `A tile named "${cleanName}" with size "${finalSize}" already exists in stock.`,
      )
      return
    }

    if (formBoxes !== '' && !/^\d+$/.test(formBoxes)) {
      setFormError('Available Boxes must be digits only (no decimals or scientific notation).')
      return
    }
    const boxesNum = formBoxes === '' ? 0 : Number(formBoxes)
    if (!Number.isInteger(boxesNum) || boxesNum < 0 || boxesNum > MAX_BOXES) {
      setFormError(
        `Available Boxes must be a whole number between 0 and ${MAX_BOXES.toLocaleString('en-IN')}.`,
      )
      return
    }

    const cleanFactoryRate =
      formFactoryRate.trim() === ''
        ? ''
        : parseNonNegativeDecimal(formFactoryRate).toFixed(2)
    const cleanDefaultRate =
      formRate.trim() === ''
        ? ''
        : parseNonNegativeDecimal(formRate).toFixed(2)

    const now = new Date().toISOString()

    if (editingId) {
      onChangeInventory(
        inventory.map((item) =>
          item.id === editingId
            ? {
                ...item,
                name: cleanName,
                size: finalSize,
                category: formCategory,
                boxes: boxesNum,
                factoryRate: cleanFactoryRate,
                defaultRate: cleanDefaultRate,
                itemType: formItemType,
                unitLabel: formItemType === 'general' ? formUnitLabel : undefined,
                weight: formItemType === 'general' && cleanWeight ? cleanWeight : undefined,
                addedAt: item.addedAt ?? item.updatedAt ?? now,
                updatedAt: now,
              }
            : item,
        ),
      )
      showBanner('ok', `Updated "${cleanName}" (${finalSize}).`)
      resetForm()
      return
    }

    const newItem: InventoryItem = {
      id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      size: finalSize,
      category: formCategory,
      boxes: boxesNum,
      factoryRate: cleanFactoryRate,
      defaultRate: cleanDefaultRate,
      itemType: formItemType,
      unitLabel: formItemType === 'general' ? formUnitLabel : undefined,
      weight: formItemType === 'general' && cleanWeight ? cleanWeight : undefined,
      updatedAt: now,
      addedAt: now,
    }
    onChangeInventory([newItem, ...inventory])
    const unitWord = formItemType === 'general' ? formUnitLabel : 'boxes'
    showBanner('ok', `Added "${cleanName}" (${boxesNum} ${unitWord}) to godown stock.`)
    resetForm()
  }

  function handleStartEdit(item: InventoryItem) {
    if (isEmployeeMode) return
    setEditingId(item.id)
    const isGeneral = item.itemType === 'general'
    setFormItemType(isGeneral ? 'general' : 'tile')
    setFormName(item.name)
    if (isGeneral) {
      setFormUnitLabel(item.unitLabel || 'Piece')
      setFormWeight(item.weight || '')
    } else if (
      (STANDARD_TILE_SIZES as readonly string[]).includes(item.size)
    ) {
      setFormSizeChoice(item.size)
      setFormCustomSize('')
    } else {
      setFormSizeChoice('__custom__')
      setFormCustomSize(item.size)
    }
    setFormCategory(item.category)
    setFormBoxes(String(item.boxes))
    setFormFactoryRate(item.factoryRate ?? '')
    setFormRate(item.defaultRate)
    setFormError('')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleConfirmAddBoxes(itemId: string) {
    if (isEmployeeMode) return
    if (!/^\d+$/.test(addBoxesDelta)) {
      setAddingRowId(null)
      setAddBoxesDelta('')
      return
    }
    const delta = Number(addBoxesDelta)
    if (!Number.isInteger(delta) || delta <= 0 || delta > MAX_BOXES) {
      showBanner(
        'err',
        `Added boxes must be between 1 and ${MAX_BOXES.toLocaleString('en-IN')}.`,
      )
      setAddingRowId(null)
      setAddBoxesDelta('')
      return
    }
    const target = inventory.find((i) => i.id === itemId)
    if (target && target.boxes + delta > MAX_BOXES) {
      showBanner(
        'err',
        `Total stock for "${target.name}" cannot exceed ${MAX_BOXES.toLocaleString('en-IN')} boxes.`,
      )
      setAddingRowId(null)
      setAddBoxesDelta('')
      return
    }
    const now = new Date().toISOString()
    onChangeInventory(
      inventory.map((item) =>
        item.id === itemId
          ? {
              ...item,
              boxes: item.boxes + delta,
              addedAt: item.addedAt ?? item.updatedAt ?? now,
              updatedAt: now,
            }
          : item,
      ),
    )
    setAddingRowId(null)
    setAddBoxesDelta('')
    if (target) {
      showBanner(
        'ok',
        `Added +${delta} boxes to "${target.name}" (now ${target.boxes + delta} boxes).`,
      )
    }
  }

  function isItemReferencedInBills(itemId: string): boolean {
    return savedBills.some((b) =>
      b.items.some((it) => it.inventoryItemId === itemId),
    )
  }

  function handleRequestDeleteItem(item: InventoryItem) {
    if (isEmployeeMode) return
    if (isItemReferencedInBills(item.id)) {
      showBanner(
        'err',
        `Cannot delete "${item.name}" (${item.size}) because it is referenced by historical bills.`,
      )
      return
    }
    setDeleteConfirmItem(item)
  }

  function handleConfirmDeleteItem() {
    if (!deleteConfirmItem || isEmployeeMode) return
    onChangeInventory(inventory.filter((i) => i.id !== deleteConfirmItem.id))
    if (editingId === deleteConfirmItem.id) resetForm()
    showBanner('ok', `Removed "${deleteConfirmItem.name}" from stock.`)
    setDeleteConfirmItem(null)
  }

  function handleExportJson() {
    const blob = new Blob([JSON.stringify(inventory, null, 2)], {
      type: 'application/json',
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const dateStr = new Date().toISOString().slice(0, 10)
    a.href = url
    a.download = `Sri_Rangam_Traders_Inventory_${dateStr}.json`
    a.click()
    URL.revokeObjectURL(url)
    showBanner('ok', 'Inventory JSON backup downloaded.')
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result))
        const validated = validateImportedInventory(parsed)
        if (!validated) {
          showBanner('err', 'Invalid inventory JSON format.')
          return
        }
        const replaceMessage =
          `Import ${validated.length} stock item${validated.length === 1 ? '' : 's'}? ` +
          `This will replace all ${inventory.length} current inventory item${inventory.length === 1 ? '' : 's'}. ` +
          'Historical bills/returns that reference tile IDs no longer present will no longer link to stock.'
        if (!window.confirm(replaceMessage)) return
        onChangeInventory(validated)
        showBanner('ok', `Imported ${validated.length} stock items cleanly.`)
      } catch {
        showBanner('err', 'Could not read JSON file.')
      }
    }
    reader.readAsText(file)
  }

  return (
    <div className="no-print">
      {bannerMsg && (
        <div
          className={`inv-banner ${bannerMsg.type === 'err' ? 'err' : 'ok'}`}
          role="status"
        >
          {bannerMsg.text}
        </div>
      )}

      {/* Top Add / Update Stock Card (Owner Only) */}
      {!isEmployeeMode && (
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Package size={18} color="var(--accent)" />
              {editingId ? 'Edit Tile Stock' : 'Add Tile Stock'}
            </h2>
            <p className="card-subtitle">
              <strong className="mono">{counts.totalBoxes}</strong> boxes ·{' '}
              <strong className="mono">{counts.all}</strong> designs
            </p>
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />
            <button
              type="button"
              className="btn btn-light"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload size={15} />
              Import JSON
            </button>
            <button
              type="button"
              className="btn btn-light"
              onClick={handleExportJson}
            >
              <Download size={15} />
              Export JSON Backup
            </button>
          </div>
        </div>

        <form className="card-body" onSubmit={handleSaveForm}>
          <div className="drafts-filter-bar" style={{ marginBottom: 14 }}>
            <button
              type="button"
              className={`drafts-filter-pill ${formItemType === 'tile' ? 'is-active' : ''}`}
              onClick={() => {
                setFormItemType('tile')
                if (
                  formCategory === 'General / Hardware' ||
                  formCategory === 'Sanitary / Fittings'
                ) {
                  setFormCategory('Floor')
                }
              }}
            >
              Tile Stock
            </button>
            <button
              type="button"
              className={`drafts-filter-pill ${formItemType === 'general' ? 'is-active' : ''}`}
              onClick={() => {
                setFormItemType('general')
                if (
                  formCategory !== 'General / Hardware' &&
                  formCategory !== 'Sanitary / Fittings'
                ) {
                  setFormCategory('General / Hardware')
                }
              }}
            >
              General / Hardware / Sanitary
            </button>
          </div>

          <div className="inv-form-grid">
            <div>
              <label className="field-label" htmlFor="inv-name">
                {formItemType === 'general'
                  ? 'Item Name'
                  : 'Tile Design Name'}
              </label>
              <input
                id="inv-name"
                type="text"
                placeholder={
                  formItemType === 'general'
                    ? 'e.g. Ultratech Cement, Epoxy, Fevikwik, Commode'
                    : 'e.g. Armani Grey Glossy'
                }
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
              />
            </div>

            {formItemType === 'general' ? (
              <>
                <div>
                  <label className="field-label" htmlFor="inv-unit-label">
                    Unit
                  </label>
                  <select
                    id="inv-unit-label"
                    value={formUnitLabel}
                    onChange={(e) => setFormUnitLabel(e.target.value)}
                  >
                    {GENERAL_UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="field-label" htmlFor="inv-weight">
                    Weight / Spec (Optional)
                  </label>
                  <input
                    id="inv-weight"
                    type="text"
                    placeholder="e.g. 50 kg, 100 ml, 20 g"
                    value={formWeight}
                    onChange={(e) => setFormWeight(e.target.value)}
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="field-label" htmlFor="inv-size">
                    Tile Size
                  </label>
                  <select
                    id="inv-size"
                    value={formSizeChoice}
                    onChange={(e) => setFormSizeChoice(e.target.value)}
                  >
                    {STANDARD_TILE_SIZES.map((sz) => (
                      <option key={sz} value={sz}>
                        {sz}
                      </option>
                    ))}
                    <option value="__custom__">Custom Size...</option>
                  </select>
                </div>

                {formSizeChoice === '__custom__' && (
                  <div>
                    <label className="field-label" htmlFor="inv-custom-size">
                      Custom Size
                    </label>
                    <input
                      id="inv-custom-size"
                      type="text"
                      placeholder="e.g. 12 × 24 in"
                      value={formCustomSize}
                      onChange={(e) => setFormCustomSize(e.target.value)}
                    />
                  </div>
                )}
              </>
            )}

            <div>
              <label className="field-label" htmlFor="inv-cat">
                Finish / Category
              </label>
              <select
                id="inv-cat"
                value={formCategory}
                onChange={(e) =>
                  setFormCategory(e.target.value as TileCategory)
                }
              >
                {TILE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="inv-boxes">
                {formItemType === 'general'
                  ? `Available Qty (${formUnitLabel}s)`
                  : 'Available Boxes'}
              </label>
              <input
                id="inv-boxes"
                type="text"
                inputMode="numeric"
                className="mono"
                placeholder="0"
                value={formBoxes}
                onChange={(e) => {
                  const clean = sanitizeWholeInt(e.target.value)
                  if (clean !== null) setFormBoxes(clean)
                }}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="inv-factory-rate">
                {formItemType === 'general'
                  ? `Factory Price / ${formUnitLabel} (₹)`
                  : 'Factory Price / Box (₹)'}
              </label>
              <input
                id="inv-factory-rate"
                type="text"
                inputMode="decimal"
                className="mono"
                placeholder="Purchase ₹"
                value={formFactoryRate}
                onChange={(e) => {
                  const clean = sanitizeDecimal(e.target.value)
                  if (clean !== null) setFormFactoryRate(clean)
                }}
                onBlur={() =>
                  setFormFactoryRate((v) => normalizeDecimalOnBlur(v))
                }
              />
            </div>

            <div>
              <label className="field-label" htmlFor="inv-rate">
                {formItemType === 'general'
                  ? `Selling Price / ${formUnitLabel} (₹)`
                  : 'Selling Price / Box (₹)'}
              </label>
              <input
                id="inv-rate"
                type="text"
                inputMode="decimal"
                className="mono"
                placeholder="Selling ₹"
                value={formRate}
                onChange={(e) => {
                  const clean = sanitizeDecimal(e.target.value)
                  if (clean !== null) setFormRate(clean)
                }}
                onBlur={() => setFormRate((v) => normalizeDecimalOnBlur(v))}
              />
            </div>

            <div className="inv-form-actions">
              <button type="submit" className="btn btn-primary mobile-full-btn">
                <Plus size={16} />
                {editingId ? 'Save Changes' : 'Add Tile Stock'}
              </button>
              {editingId && (
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={resetForm}
                >
                  Cancel
                </button>
              )}
            </div>
          </div>

          {formProfitPreview && (
            <div
              className={`inv-profit-preview ${
                formProfitPreview.isLoss ? 'loss' : 'ok'
              }`}
            >
              <span>
                {formProfitPreview.isLoss ? 'Loss Alert:' : 'Net Profit:'}{' '}
                <strong className="mono">
                  {formatINRExactTwoDecimals(formProfitPreview.profitPerBox)}
                  /box
                </strong>
              </span>
              <span className="mono">
                <strong>{formProfitPreview.netProfitPct.toFixed(1)}%</strong>{' '}
                net margin
              </span>
            </div>
          )}

          {formError && (
            <div
              style={{
                color: 'var(--danger)',
                fontSize: '0.84rem',
                fontWeight: 600,
                marginTop: 10,
              }}
            >
              {formError}
            </div>
          )}
        </form>
      </section>
      )}

      {/* Filter & Stock Table Card */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Godown Stock List & Smart Filters</h2>
            <p className="card-subtitle">
              Showing <strong className="mono">{filteredItems.length}</strong>{' '}
              of <strong className="mono">{inventory.length}</strong> tile
              designs
            </p>
          </div>
        </div>

        <div className="card-body">
          {/* Quick Stock Level Pills */}
          <div className="stock-pills-row" role="group" aria-label="Stock level filters">
            {(
              [
                ['all', `All Stock (${counts.all})`],
                ['out', `Out of Stock (0) [${counts.out}]`],
                ['low', `Low Stock (< 20 Boxes) [${counts.low}]`],
                ['medium', `Medium (20–35 Boxes) [${counts.medium}]`],
                ['high', `High Stock (> 35 Boxes) [${counts.high}]`],
                ['bulk', `100+ Boxes [${counts.bulk}]`],
              ] as Array<[StockLevelFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`stock-pill ${key} ${levelFilter === key ? 'active' : ''}`}
                onClick={() => setLevelFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Search, Size & Custom Box Filter Bar */}
          <div className="inv-filter-bar">
            <div className="inv-search-wrap">
              <Search size={16} className="inv-search-icon" />
              <input
                type="text"
                aria-label="Search by tile name"
                placeholder="Search by tile name (e.g. Armani, Statuario)..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>

            <div style={{ minWidth: 150 }}>
              <select
                aria-label="Filter by tile size"
                value={sizeFilter}
                onChange={(e) => setSizeFilter(e.target.value)}
              >
                <option value="all">All Sizes</option>
                {allSizesInInventory.map((sz) => (
                  <option key={sz} value={sz}>
                    {sz}
                  </option>
                ))}
              </select>
            </div>

            <div className="custom-box-filter">
              <select
                aria-label="Custom box threshold operator"
                value={customOp}
                onChange={(e) =>
                  setCustomOp(e.target.value as CustomBoxOperator)
                }
              >
                <option value="none">Custom Box Filter</option>
                <option value="lt">Less than X boxes</option>
                <option value="gt">More than X boxes</option>
              </select>
              {customOp !== 'none' && (
                <input
                  type="text"
                  inputMode="numeric"
                  className="mono"
                  aria-label="Custom box threshold"
                  placeholder="X"
                  style={{ width: 76, textAlign: 'right' }}
                  value={customThreshold}
                  onChange={(e) => {
                    const clean = sanitizeWholeInt(e.target.value)
                    if (clean !== null) setCustomThreshold(clean)
                  }}
                />
              )}
            </div>
          </div>

          {/* Inventory Table */}
          {filteredItems.length === 0 ? (
            <div className="empty-state">
              No tile designs match the selected stock filters.
            </div>
          ) : (
            <div className="rooms-table-wrap">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>Tile Design</th>
                    <th>Size</th>
                    <th>Category</th>
                    <th className="num">Available Boxes</th>
                    {!isEmployeeMode && (
                      <>
                        <th className="num">Factory / Box</th>
                        <th className="num">Selling / Box</th>
                        <th className="num">Net Profit %</th>
                        <th className="num" style={{ width: 250 }}>
                          Actions
                        </th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {filteredItems.map((item) => {
                    const isOut = item.boxes === 0
                    const isLow = item.boxes > 0 && item.boxes < 20
                    const rowClass = isOut
                      ? 'row-out-stock'
                      : isLow
                        ? 'row-low-stock'
                        : ''
                    const factoryDec = parseNonNegativeDecimal(
                      item.factoryRate ?? '',
                    )
                    const rateDec = parseNonNegativeDecimal(item.defaultRate)
                    const profitInfo = computeTileNetProfit(
                      item.defaultRate,
                      item.factoryRate,
                    )
                    return (
                      <tr key={item.id} className={rowClass}>
                        <td data-label="Tile Design">
                          <div style={{ fontWeight: 700 }}>{item.name}</div>
                        </td>
                        <td data-label="Size" className="mono" style={{ fontSize: '0.86rem' }}>
                          {item.size}
                        </td>
                        <td data-label="Category">
                          <span className="cat-pill">{item.category}</span>
                        </td>
                        <td data-label="Available Boxes" className="num">
                          <span
                            className={`stock-count-badge mono ${
                              isOut ? 'out' : isLow ? 'low' : 'ok'
                            }`}
                          >
                            {item.boxes}{' '}
                            {item.itemType === 'general'
                              ? item.unitLabel || 'units'
                              : item.boxes === 1
                                ? 'box'
                                : 'boxes'}
                          </span>
                        </td>
                        {!isEmployeeMode && (
                          <>
                            <td data-label="Factory / Box" className="num mono">
                              {factoryDec.gt(0)
                                ? formatINRExactTwoDecimals(factoryDec)
                                : '—'}
                            </td>
                            <td data-label="Selling / Box" className="num mono">
                              {rateDec.gt(0)
                                ? formatINRExactTwoDecimals(rateDec)
                                : '—'}
                            </td>
                            <td data-label="Net Profit %" className="num">
                              {profitInfo ? (
                                <span
                                  className={`stock-count-badge mono ${
                                    profitInfo.isLoss
                                      ? 'out'
                                      : profitInfo.netProfitPct.lt(15)
                                        ? 'low'
                                        : 'ok'
                                  }`}
                                  title={`${formatINRExactTwoDecimals(profitInfo.profitPerBox)}/box profit`}
                                >
                                  {profitInfo.netProfitPct.toFixed(1)}%
                                </span>
                              ) : (
                                <span style={{ color: 'var(--ink-subtle)' }}>—</span>
                              )}
                            </td>
                            <td data-label="Actions" className="num">
                              <div className="inv-row-actions">
                                {addingRowId === item.id ? (
                                  <div className="inline-add-boxes">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      className="mono"
                                      placeholder="+Boxes"
                                      aria-label={`Add boxes to ${item.name}`}
                                      value={addBoxesDelta}
                                      autoFocus
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault()
                                          handleConfirmAddBoxes(item.id)
                                        } else if (e.key === 'Escape') {
                                          setAddingRowId(null)
                                          setAddBoxesDelta('')
                                        }
                                      }}
                                      onChange={(e) => {
                                        const clean = sanitizeWholeInt(
                                          e.target.value,
                                        )
                                        if (clean !== null) setAddBoxesDelta(clean)
                                      }}
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-primary btn-xs"
                                      onClick={() => handleConfirmAddBoxes(item.id)}
                                    >
                                      Add
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-light btn-xs"
                                      onClick={() => {
                                        setAddingRowId(null)
                                        setAddBoxesDelta('')
                                      }}
                                    >
                                      ×
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-light btn-xs"
                                    onClick={() => {
                                      setAddingRowId(item.id)
                                      setAddBoxesDelta('')
                                    }}
                                  >
                                    <Plus size={13} />
                                    Add Boxes
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="btn btn-light btn-xs"
                                  onClick={() => handleStartEdit(item)}
                                >
                                  <Pencil size={13} />
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="btn-icon"
                                  aria-label={`Delete ${item.name}`}
                                  title="Delete tile design"
                                  onClick={() => handleRequestDeleteItem(item)}
                                >
                                  <Trash2 size={15} />
                                </button>
                              </div>
                            </td>
                          </>
                        )}
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {deleteConfirmItem && !isEmployeeMode && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-stock-title"
        >
          <div className="bill-modal-box" style={{ maxWidth: 440 }}>
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">Confirm Stock Deletion</div>
                <h3 id="delete-stock-title" style={{ margin: '4px 0 0' }}>
                  Delete {deleteConfirmItem.name}?
                </h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close delete confirmation"
                onClick={() => setDeleteConfirmItem(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
              Size: <strong className="mono">{deleteConfirmItem.size}</strong> ·
              Current Stock:{' '}
              <strong className="mono">{deleteConfirmItem.boxes} boxes</strong>.
              This action cannot be undone.
            </p>
            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setDeleteConfirmItem(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleConfirmDeleteItem}
              >
                <Trash2 size={14} />
                Delete Stock Item
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
