import { useMemo, useState } from 'react'
import {
  Building2,
  CheckCircle2,
  Edit3,
  Plus,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import {
  computeBillAnalytics,
  computeEmployeeSalaryForMonthExtended,
  diffDaysBetweenIso,
  doesExpenseApplyToMonthExtended,
  type ExtendedEmployeeProfile,
  type ExtendedExpenseEntry,
  formatMonthLabel,
} from '../lib/billAnalytics'
import {
  applyEmployeeHike,
  type EmployeeProfile,
  type EmployeeSalaryHistoryEntry,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
  type ExpenseEntry,
  type ExpenseFrequency,
  getEmployeeDaysWorkedForMonth,
  type InventoryItem,
  type SavedBill,
  type TileReturnRecord,
} from '../lib/inventoryStore'
import {
  formatINRExactTwoDecimals,
  parseNonNegativeDecimal,
} from '../lib/tileCalculator'

interface ExpensesTabProps {
  employees: EmployeeProfile[]
  onChangeEmployees: (employees: EmployeeProfile[]) => void
  expenses: ExpenseEntry[]
  onChangeExpenses: (expenses: ExpenseEntry[]) => void
  bills: SavedBill[]
  inventory: InventoryItem[]
  tileReturns?: TileReturnRecord[]
  todayDate: string
}

function sanitizeDecimal(raw: string): string | null {
  if (raw === '') return ''
  if (/^\d*\.?\d*$/.test(raw)) return raw
  return null
}

function sanitizeWholeInt(raw: string): string | null {
  if (raw === '') return ''
  if (/^\d*$/.test(raw)) return raw
  return null
}

const EXPENSE_PRESETS: Array<{ title: string; category: ExpenseCategory; frequency: ExpenseFrequency }> = [
  { title: 'Shop Rent', category: 'Shop Rent', frequency: 'monthly' },
  { title: 'Godown Rent', category: 'Godown Rent', frequency: 'monthly' },
  { title: 'Electricity Bill', category: 'Electricity', frequency: 'one-time' },
  { title: 'Bank / Vehicle EMI', category: 'EMI', frequency: 'monthly' },
  { title: 'Misc / Tea / Loading', category: 'Miscellaneous', frequency: 'one-time' },
]

export default function ExpensesTab({
  employees,
  onChangeEmployees,
  expenses,
  onChangeExpenses,
  bills,
  inventory,
  tileReturns = [],
  todayDate,
}: ExpensesTabProps) {
  const [selectedMonth, setSelectedMonth] = useState(() =>
    todayDate.slice(0, 7),
  )
  const [banner, setBanner] = useState('')

  // Employee form state
  const [empEditId, setEmpEditId] = useState<string | null>(null)
  const [empName, setEmpName] = useState('')
  const [empRole, setEmpRole] = useState('')
  const [empSalary, setEmpSalary] = useState('')
  const [empJoiningDate, setEmpJoiningDate] = useState(todayDate)
  const [empDefaultDays, setEmpDefaultDays] = useState('30')
  const [empError, setEmpError] = useState('')

  // Hike / Salary Correction modal state
  const [hikeTargetId, setHikeTargetId] = useState<string | null>(null)
  const [hikeMode, setHikeMode] = useState<'hike' | 'correction'>('hike')
  const [hikeNewSalary, setHikeNewSalary] = useState('')
  const [hikeDate, setHikeDate] = useState(todayDate)
  const [hikeNote, setHikeNote] = useState('')
  const [hikeError, setHikeError] = useState('')

  // Expense form state
  const [expEditId, setExpEditId] = useState<string | null>(null)
  const [expTitle, setExpTitle] = useState('')
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Shop Rent')
  const [expAmount, setExpAmount] = useState('')
  const [expFrequency, setExpFrequency] = useState<ExpenseFrequency>('monthly')
  const [expDate, setExpDate] = useState(todayDate)
  const [expEffectiveFrom, setExpEffectiveFrom] = useState(todayDate)
  const [expEffectiveTo, setExpEffectiveTo] = useState('')
  const [expNote, setExpNote] = useState('')
  const [expError, setExpError] = useState('')

  // Soft-delete confirmation modal state
  const [deleteConfirm, setDeleteConfirm] = useState<{
    type: 'employee' | 'expense'
    id: string
    name: string
  } | null>(null)

  const activeEmployees = useMemo(
    () =>
      (employees as ExtendedEmployeeProfile[]).filter(
        (e) => !e.deletedAt && !e.deactivatedAt,
      ),
    [employees],
  )

  const activeExpenses = useMemo(
    () =>
      (expenses as ExtendedExpenseEntry[]).filter((ex) => !ex.deletedAt),
    [expenses],
  )

  const report = useMemo(
    () =>
      computeBillAnalytics(bills, inventory, {
        referenceDate: todayDate,
        selectedMonth,
        selectedYear: selectedMonth.slice(0, 4),
        employees,
        expenses,
        tileReturns,
      }),
    [bills, inventory, todayDate, selectedMonth, employees, expenses, tileReturns],
  )

  const hikeTarget = useMemo(
    () => activeEmployees.find((e) => e.id === hikeTargetId) ?? null,
    [activeEmployees, hikeTargetId],
  )

  function showNotice(msg: string) {
    setBanner(msg)
    window.setTimeout(() => {
      setBanner((cur) => (cur === msg ? '' : cur))
    }, 4000)
  }

  function resetEmpForm() {
    setEmpEditId(null)
    setEmpName('')
    setEmpRole('')
    setEmpSalary('')
    setEmpJoiningDate(todayDate)
    setEmpDefaultDays('30')
    setEmpError('')
  }

  function handleSaveEmployee(e: React.FormEvent) {
    e.preventDefault()
    const cleanName = empName.trim()
    if (!cleanName) {
      setEmpError('Enter employee name.')
      return
    }
    const sal = parseNonNegativeDecimal(empSalary)
    if (sal.lte(0)) {
      setEmpError('Enter a valid monthly salary.')
      return
    }
    const days = Math.max(
      0,
      Math.min(31, Math.floor(Number(empDefaultDays || '30'))),
    )

    if (empEditId) {
      onChangeEmployees(
        (employees as ExtendedEmployeeProfile[]).map((emp) =>
          emp.id === empEditId
            ? {
                ...emp,
                name: cleanName,
                role: empRole.trim() || 'Staff',
                joiningDate: empJoiningDate || todayDate,
                effectiveFrom: empJoiningDate || emp.effectiveFrom || todayDate,
                monthlySalary: sal.toFixed(2),
                defaultWorkingDays: days,
              }
            : emp,
        ),
      )
      showNotice(`Updated employee "${cleanName}".`)
      resetEmpForm()
      return
    }

    const joinDate = empJoiningDate || todayDate
    const initialHistory: EmployeeSalaryHistoryEntry = {
      monthlySalary: sal.toFixed(2),
      effectiveFrom: joinDate,
      note: 'Initial salary',
    }
    const newEmp: ExtendedEmployeeProfile = {
      id: `emp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      role: empRole.trim() || 'Showroom / Godown',
      joiningDate: joinDate,
      effectiveFrom: joinDate,
      monthlySalary: sal.toFixed(2),
      defaultWorkingDays: days,
      daysWorkedByMonth: {},
      hikeCount: 0,
      hikeHistory: [],
      salaryHistory: [initialHistory],
      isActive: true,
      createdAt: new Date().toISOString(),
    }
    onChangeEmployees([...employees, newEmp])
    showNotice(`Added employee "${cleanName}" (₹${sal.toFixed(0)}/month).`)
    resetEmpForm()
  }

  function handleChangeMonthDays(empId: string, rawVal: string) {
    const clean = sanitizeWholeInt(rawVal)
    if (clean === null) return
    const num = clean === '' ? 0 : Math.min(31, Number(clean))
    onChangeEmployees(
      employees.map((emp) =>
        emp.id === empId
          ? {
              ...emp,
              daysWorkedByMonth: {
                ...(emp.daysWorkedByMonth ?? {}),
                [selectedMonth]: num,
              },
            }
          : emp,
      ),
    )
  }

  function handleConfirmHike() {
    if (!hikeTarget) return
    const currentSal = parseNonNegativeDecimal(hikeTarget.monthlySalary)
    const newSal = parseNonNegativeDecimal(hikeNewSalary)
    if (newSal.lte(0)) {
      setHikeError('Enter a valid monthly salary.')
      return
    }
    if (hikeMode === 'hike' && newSal.lte(currentSal)) {
      setHikeError(
        'New salary must be greater than current salary for a hike. Switch to "Salary Correction" to lower or adjust pay.',
      )
      return
    }
    if (hikeMode === 'correction' && newSal.eq(currentSal)) {
      setHikeError('New salary must differ from current salary.')
      return
    }

    const effDate = hikeDate || todayDate
    const salEntry: EmployeeSalaryHistoryEntry = {
      monthlySalary: newSal.toFixed(2),
      effectiveFrom: effDate,
      note:
        hikeNote.trim() ||
        (hikeMode === 'hike' ? 'Salary hike' : 'Salary correction'),
    }

    onChangeEmployees(
      (employees as ExtendedEmployeeProfile[]).map((emp) => {
        if (emp.id !== hikeTarget.id) return emp
        if (hikeMode === 'hike') {
          const hiked = applyEmployeeHike(
            emp,
            hikeNewSalary,
            effDate,
            hikeNote,
          ) as ExtendedEmployeeProfile
          return {
            ...hiked,
            salaryHistory: [salEntry, ...(emp.salaryHistory ?? [])],
          }
        }
        // Salary Correction: adjust monthlySalary & record in salaryHistory without incrementing hikeCount
        return {
          ...emp,
          monthlySalary: newSal.toFixed(2),
          salaryHistory: [salEntry, ...(emp.salaryHistory ?? [])],
        }
      }),
    )
    showNotice(
      `${hikeMode === 'hike' ? 'Salary hike' : 'Salary correction'} saved for "${hikeTarget.name}" (${formatINRExactTwoDecimals(newSal)}/month).`,
    )
    setHikeTargetId(null)
    setHikeNewSalary('')
    setHikeNote('')
    setHikeError('')
  }

  function resetExpForm() {
    setExpEditId(null)
    setExpTitle('')
    setExpCategory('Shop Rent')
    setExpAmount('')
    setExpFrequency('monthly')
    setExpDate(todayDate)
    setExpEffectiveFrom(todayDate)
    setExpEffectiveTo('')
    setExpNote('')
    setExpError('')
  }

  function handleSaveExpense(e: React.FormEvent) {
    e.preventDefault()
    const cleanTitle = expTitle.trim()
    if (!cleanTitle) {
      setExpError('Enter expense title (e.g. Shop Rent, Electricity).')
      return
    }
    const amt = parseNonNegativeDecimal(expAmount)
    if (amt.lte(0)) {
      setExpError('Enter a valid expense amount.')
      return
    }
    const baseDate = expDate || todayDate
    const effFrom =
      expFrequency === 'monthly' ? expEffectiveFrom || baseDate : undefined
    const effTo =
      expFrequency === 'monthly' && expEffectiveTo.trim()
        ? expEffectiveTo.trim()
        : undefined
    if (effFrom && effTo && effTo < effFrom) {
      setExpError('Effective To date cannot be before Effective From date.')
      return
    }

    if (expEditId) {
      onChangeExpenses(
        (expenses as ExtendedExpenseEntry[]).map((ex) =>
          ex.id === expEditId
            ? {
                ...ex,
                title: cleanTitle,
                category: expCategory,
                amount: amt.toFixed(2),
                frequency: expFrequency,
                date: baseDate,
                effectiveFrom: effFrom,
                effectiveTo: effTo,
                note: expNote.trim() || undefined,
              }
            : ex,
        ),
      )
      showNotice(`Updated expense "${cleanTitle}".`)
      resetExpForm()
      return
    }

    const newExp: ExtendedExpenseEntry = {
      id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: cleanTitle,
      category: expCategory,
      amount: amt.toFixed(2),
      frequency: expFrequency,
      date: baseDate,
      effectiveFrom: effFrom,
      effectiveTo: effTo,
      note: expNote.trim() || undefined,
      createdAt: new Date().toISOString(),
    }
    onChangeExpenses([newExp, ...expenses])
    showNotice(
      `Added ${expCategory}: "${cleanTitle}" (${formatINRExactTwoDecimals(amt)}).`,
    )
    resetExpForm()
  }

  function handleConfirmSoftDelete() {
    if (!deleteConfirm) return
    const deletedAt = new Date().toISOString()
    if (deleteConfirm.type === 'employee') {
      onChangeEmployees(
        (employees as ExtendedEmployeeProfile[]).map((emp) =>
          emp.id === deleteConfirm.id
            ? { ...emp, isActive: false, deactivatedAt: deletedAt, deletedAt }
            : emp,
        ),
      )
      if (empEditId === deleteConfirm.id) resetEmpForm()
      showNotice(`Removed employee "${deleteConfirm.name}".`)
    } else {
      onChangeExpenses(
        (expenses as ExtendedExpenseEntry[]).map((ex) =>
          ex.id === deleteConfirm.id ? { ...ex, deletedAt } : ex,
        ),
      )
      if (expEditId === deleteConfirm.id) resetExpForm()
      showNotice(`Removed expense "${deleteConfirm.name}".`)
    }
    setDeleteConfirm(null)
  }

  const monthLabel = formatMonthLabel(selectedMonth)
  const monthOptions = useMemo(() => {
    const set = new Set<string>([todayDate.slice(0, 7), selectedMonth])
    for (const m of report.availableMonths) set.add(m)
    return Array.from(set).sort((a, b) => b.localeCompare(a))
  }, [todayDate, selectedMonth, report.availableMonths])

  return (
    <div className="no-print">
      {banner && (
        <div className="inv-banner ok" role="status">
          <CheckCircle2 size={16} />
          <span>{banner}</span>
        </div>
      )}

      {/* Header & Month Pure Net Profit Impact KPIs */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Wallet size={18} color="var(--accent)" />
              Staff Salaries &amp; Shop Expenses
            </h2>
          </div>
          <div style={{ minWidth: 165 }}>
            <label className="field-label" htmlFor="exp-month-select">
              Calculation Month
            </label>
            <select
              id="exp-month-select"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
            >
              {monthOptions.map((m) => (
                <option key={m} value={m}>
                  {formatMonthLabel(m)}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="card-body">
          <div className="sum-kpi-grid" style={{ marginBottom: 0 }}>
            <div className="sum-kpi-card home-kpi">
              <div className="sum-kpi-top">
                <span className="sum-kpi-label">
                  Tile Net Profit ({monthLabel})
                </span>
                <TrendingUp size={15} color="var(--accent)" />
              </div>
              <div className="sum-kpi-val mono">
                {formatINRExactTwoDecimals(
                  report.currentMonth.trackedNetProfit,
                )}
              </div>
              <div className="sum-kpi-sub mono">
                Before staff &amp; shop expenses
                {report.currentMonth.pendingCreditProfit.gt(0) &&
                  ` · +${formatINRExactTwoDecimals(report.currentMonth.pendingCreditProfit)} unlocks on credit`}
              </div>
            </div>

            <div className="sum-kpi-card home-kpi">
              <div className="sum-kpi-top">
                <span className="sum-kpi-label">
                  Staff Payroll ({report.monthOperations.activeEmployeeCount}{' '}
                  staff)
                </span>
                <Users size={15} color="var(--accent)" />
              </div>
              <div
                className="sum-kpi-val mono"
                style={{ color: 'var(--danger)' }}
              >
                −
                {formatINRExactTwoDecimals(
                  report.monthOperations.staffPayroll,
                )}
              </div>
              <div className="sum-kpi-sub mono">
                Active staff pro-rata salaries
              </div>
            </div>

            <div className="sum-kpi-card home-kpi">
              <div className="sum-kpi-top">
                <span className="sum-kpi-label">
                  Rent, EB, EMI &amp; Misc
                </span>
                <Building2 size={15} color="var(--accent)" />
              </div>
              <div
                className="sum-kpi-val mono"
                style={{ color: 'var(--danger)' }}
              >
                −
                {formatINRExactTwoDecimals(
                  report.monthOperations.operatingExpenses,
                )}
              </div>
              <div className="sum-kpi-sub mono">
                Rent{' '}
                {formatINRExactTwoDecimals(
                  report.monthOperations.categoryTotals['Shop Rent'].plus(
                    report.monthOperations.categoryTotals['Godown Rent'],
                  ),
                )}{' '}
                · EMI{' '}
                {formatINRExactTwoDecimals(
                  report.monthOperations.categoryTotals['EMI'],
                )}
              </div>
            </div>

            <div className="sum-kpi-card home-kpi">
              <div className="sum-kpi-top">
                <span className="sum-kpi-label">
                  Pure Net In Hand ({monthLabel})
                </span>
                <Wallet size={15} color="var(--emerald)" />
              </div>
              <div
                className="sum-kpi-val mono"
                style={{
                  color: report.monthPureNetInHand.gte(0)
                    ? 'var(--emerald)'
                    : 'var(--danger)',
                }}
              >
                {report.monthPureNetInHand.lt(0) ? '−' : ''}
                {formatINRExactTwoDecimals(report.monthPureNetInHand.abs())}
              </div>
              <div className="sum-kpi-sub mono">
                Total deducted:{' '}
                {formatINRExactTwoDecimals(
                  report.monthOperations.totalOverhead,
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Employees & Payroll Card */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Users size={18} color="var(--accent)" />
              Employees &amp; Salaries ({activeEmployees.length})
            </h2>
          </div>
          {empEditId && (
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={resetEmpForm}
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form className="card-body" onSubmit={handleSaveEmployee}>
          <div className="exp-emp-form-grid">
            <div>
              <label className="field-label" htmlFor="emp-name">
                Employee Name
              </label>
              <input
                id="emp-name"
                type="text"
                placeholder="e.g. Ravi"
                value={empName}
                onChange={(e) => setEmpName(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="emp-role">
                Role
              </label>
              <input
                id="emp-role"
                type="text"
                placeholder="e.g. Godown / Sales"
                value={empRole}
                onChange={(e) => setEmpRole(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="emp-salary">
                Monthly Salary (₹)
              </label>
              <div className="price-input-wrap" style={{ width: '100%' }}>
                <span className="price-prefix">₹</span>
                <input
                  id="emp-salary"
                  type="text"
                  inputMode="decimal"
                  className="mono"
                  placeholder="12000"
                  value={empSalary}
                  onChange={(e) => {
                    const clean = sanitizeDecimal(e.target.value)
                    if (clean !== null) setEmpSalary(clean)
                  }}
                />
              </div>
            </div>

            <div>
              <label className="field-label" htmlFor="emp-join">
                Joining Date
              </label>
              <input
                id="emp-join"
                type="date"
                value={empJoiningDate}
                onChange={(e) => setEmpJoiningDate(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="emp-days">
                Days / Month
              </label>
              <input
                id="emp-days"
                type="text"
                inputMode="numeric"
                className="mono"
                placeholder="30"
                value={empDefaultDays}
                onChange={(e) => {
                  const clean = sanitizeWholeInt(e.target.value)
                  if (clean !== null) setEmpDefaultDays(clean)
                }}
              />
            </div>

            <div style={{ alignSelf: 'end' }}>
              <button
                type="submit"
                className="btn btn-primary mobile-full-btn"
                style={{ width: '100%' }}
              >
                <Plus size={15} />
                {empEditId ? 'Save Staff' : 'Add Employee'}
              </button>
            </div>
          </div>

          {empError && (
            <div
              style={{
                color: 'var(--danger)',
                fontSize: '0.84rem',
                fontWeight: 600,
                marginTop: 8,
              }}
            >
              {empError}
            </div>
          )}

          {activeEmployees.length === 0 ? (
            <div className="empty-state" style={{ marginTop: 14 }}>
              No employees added yet. Add showroom &amp; godown staff above to
              track salaries, joining days, hikes, and monthly deductions.
            </div>
          ) : (
            <div className="rooms-table-wrap" style={{ marginTop: 18 }}>
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Joined &amp; Working Days</th>
                    <th className="num">Monthly Salary</th>
                    <th className="num" style={{ width: 130 }}>
                      {monthLabel} Days
                    </th>
                    <th className="num">Payable ({monthLabel})</th>
                    <th>Hikes</th>
                    <th className="num" style={{ width: 195 }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeEmployees.map((emp) => {
                    const tenureDays = diffDaysBetweenIso(
                      emp.joiningDate,
                      todayDate,
                    )
                    const daysWorked = getEmployeeDaysWorkedForMonth(
                      emp,
                      selectedMonth,
                    )
                    const payable = computeEmployeeSalaryForMonthExtended(
                      emp,
                      selectedMonth,
                    )
                    return (
                      <tr key={emp.id}>
                        <td data-label="Employee">
                          <div style={{ fontWeight: 700 }}>{emp.name}</div>
                          <div
                            style={{
                              fontSize: '0.75rem',
                              color: 'var(--ink-subtle)',
                            }}
                          >
                            {emp.role}
                          </div>
                        </td>
                        <td className="mono" data-label="Joined & Working Days">
                          <div>{emp.joiningDate}</div>
                          <div
                            style={{
                              fontSize: '0.74rem',
                              color: 'var(--ink-muted)',
                            }}
                          >
                            {tenureDays} days working
                          </div>
                        </td>
                        <td className="num mono" data-label="Monthly Salary" style={{ fontWeight: 700 }}>
                          {formatINRExactTwoDecimals(
                            parseNonNegativeDecimal(emp.monthlySalary),
                          )}
                        </td>
                        <td className="num" data-label={`${monthLabel} Days`}>
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <input
                              type="text"
                              inputMode="numeric"
                              className="mono"
                              aria-label={`Days worked in ${monthLabel} for ${emp.name}`}
                              style={{ width: 56, textAlign: 'right' }}
                              value={String(daysWorked)}
                              onChange={(e) =>
                                handleChangeMonthDays(emp.id, e.target.value)
                              }
                            />
                            <span
                              className="mono"
                              style={{
                                fontSize: '0.76rem',
                                color: 'var(--ink-subtle)',
                              }}
                            >
                              / 30
                            </span>
                          </div>
                        </td>
                        <td
                          className="num mono"
                          data-label={`Payable (${monthLabel})`}
                          style={{ fontWeight: 700, color: 'var(--danger)' }}
                        >
                          {formatINRExactTwoDecimals(payable)}
                        </td>
                        <td data-label="Hikes">
                          <span
                            className={`stock-badge ${
                              emp.hikeCount > 0 ? 'ok' : 'warn'
                            }`}
                          >
                            {emp.hikeCount}{' '}
                            {emp.hikeCount === 1 ? 'hike' : 'hikes'}
                          </span>
                        </td>
                        <td className="num" data-label="Actions">
                          <div className="inv-row-actions">
                            <button
                              type="button"
                              className="btn btn-light btn-xs"
                              onClick={() => {
                                setHikeTargetId(emp.id)
                                setHikeMode('hike')
                                setHikeNewSalary(emp.monthlySalary)
                                setHikeDate(todayDate)
                                setHikeNote('')
                                setHikeError('')
                              }}
                            >
                              Give Hike
                            </button>
                            <button
                              type="button"
                              className="btn btn-light btn-xs"
                              onClick={() => {
                                setEmpEditId(emp.id)
                                setEmpName(emp.name)
                                setEmpRole(emp.role)
                                setEmpSalary(emp.monthlySalary)
                                setEmpJoiningDate(emp.joiningDate)
                                setEmpDefaultDays(String(emp.defaultWorkingDays))
                                setEmpError('')
                              }}
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              aria-label={`Delete employee ${emp.name}`}
                              onClick={() =>
                                setDeleteConfirm({
                                  type: 'employee',
                                  id: emp.id,
                                  name: emp.name,
                                })
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </form>
      </section>

      {/* Rent, Electricity, EMI & Miscellaneous Expenses Card */}
      <section className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Building2 size={18} color="var(--accent)" />
              Shop Rent, Godown Rent, Electricity, EMI &amp; Misc ({activeExpenses.length})
            </h2>
          </div>
          {expEditId && (
            <button
              type="button"
              className="btn btn-light btn-xs"
              onClick={resetExpForm}
            >
              Cancel Edit
            </button>
          )}
        </div>

        <form className="card-body" onSubmit={handleSaveExpense}>
          <div className="quick-presets" style={{ marginBottom: 12 }}>
            <span>Quick fill:</span>
            {EXPENSE_PRESETS.map((p) => (
              <button
                key={p.title}
                type="button"
                className="chip-btn"
                onClick={() => {
                  setExpTitle(p.title)
                  setExpCategory(p.category)
                  setExpFrequency(p.frequency)
                }}
              >
                + {p.title}
              </button>
            ))}
          </div>

          <div className="exp-form-grid">
            <div>
              <label className="field-label" htmlFor="exp-title">
                Expense Title
              </label>
              <input
                id="exp-title"
                type="text"
                placeholder="e.g. Shop Rent / EB Bill"
                value={expTitle}
                onChange={(e) => setExpTitle(e.target.value)}
              />
            </div>

            <div>
              <label className="field-label" htmlFor="exp-cat">
                Category
              </label>
              <select
                id="exp-cat"
                value={expCategory}
                onChange={(e) =>
                  setExpCategory(e.target.value as ExpenseCategory)
                }
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="exp-amt">
                Amount (₹)
              </label>
              <div className="price-input-wrap" style={{ width: '100%' }}>
                <span className="price-prefix">₹</span>
                <input
                  id="exp-amt"
                  type="text"
                  inputMode="decimal"
                  className="mono"
                  placeholder="15000"
                  value={expAmount}
                  onChange={(e) => {
                    const clean = sanitizeDecimal(e.target.value)
                    if (clean !== null) setExpAmount(clean)
                  }}
                />
              </div>
            </div>

            <div>
              <label className="field-label" htmlFor="exp-freq">
                Frequency
              </label>
              <select
                id="exp-freq"
                value={expFrequency}
                onChange={(e) =>
                  setExpFrequency(e.target.value as ExpenseFrequency)
                }
              >
                <option value="monthly">Monthly Fixed</option>
                <option value="one-time">This Month / One-Time</option>
              </select>
            </div>

            <div>
              <label className="field-label" htmlFor="exp-date">
                {expFrequency === 'monthly' ? 'Bill / Entry Date' : 'Expense Date'}
              </label>
              <input
                id="exp-date"
                type="date"
                value={expDate}
                onChange={(e) => {
                  setExpDate(e.target.value)
                  if (!expEditId) setExpEffectiveFrom(e.target.value)
                }}
              />
            </div>

            {expFrequency === 'monthly' && (
              <>
                <div>
                  <label className="field-label" htmlFor="exp-eff-from">
                    Effective From
                  </label>
                  <input
                    id="exp-eff-from"
                    type="date"
                    value={expEffectiveFrom}
                    onChange={(e) => setExpEffectiveFrom(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" htmlFor="exp-eff-to">
                    Effective To (Optional)
                  </label>
                  <input
                    id="exp-eff-to"
                    type="date"
                    value={expEffectiveTo}
                    onChange={(e) => setExpEffectiveTo(e.target.value)}
                  />
                </div>
              </>
            )}

            <div style={{ alignSelf: 'end' }}>
              <button
                type="submit"
                className="btn btn-primary mobile-full-btn"
                style={{ width: '100%' }}
              >
                <Plus size={15} />
                {expEditId ? 'Save Expense' : 'Add Expense'}
              </button>
            </div>
          </div>

          {expError && (
            <div
              style={{
                color: 'var(--danger)',
                fontSize: '0.84rem',
                fontWeight: 600,
                marginTop: 8,
              }}
            >
              {expError}
            </div>
          )}

          {/* Category totals strip for selected month */}
          <div className="tile-legend" style={{ marginTop: 16, marginBottom: 14 }}>
            {EXPENSE_CATEGORIES.map((cat) => (
              <span key={cat} className="tile-chip">
                <strong>{cat}:</strong>{' '}
                <span className="mono">
                  {formatINRExactTwoDecimals(
                    report.monthOperations.categoryTotals[cat],
                  )}
                </span>
              </span>
            ))}
          </div>

          {activeExpenses.length === 0 ? (
            <div className="empty-state">
              No shop expenses added yet. Add Shop Rent, Godown Rent,
              Electricity, EMI, or Misc expenses above.
            </div>
          ) : (
            <div className="rooms-table-wrap">
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>Expense Title</th>
                    <th>Category</th>
                    <th>Frequency</th>
                    <th>Date / Effective Window</th>
                    <th className="num">Amount (₹)</th>
                    <th className="num">Status</th>
                    <th className="num" style={{ width: 110 }}>
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {activeExpenses.map((ex) => {
                    const applies = doesExpenseApplyToMonthExtended(
                      ex,
                      selectedMonth,
                    )
                    const effFrom = ex.effectiveFrom || ex.date
                    return (
                      <tr key={ex.id}>
                        <td data-label="Expense Title" style={{ fontWeight: 700 }}>{ex.title}</td>
                        <td data-label="Category">
                          <span className="cat-pill">{ex.category}</span>
                        </td>
                        <td data-label="Frequency">
                          <span
                            className={`stock-badge ${
                              ex.frequency === 'monthly' ? 'ok' : 'warn'
                            }`}
                          >
                            {ex.frequency === 'monthly'
                              ? 'Monthly Fixed'
                              : 'One-Time'}
                          </span>
                        </td>
                        <td className="mono" data-label="Date / Effective Window">
                          {ex.frequency === 'monthly' ? (
                            <>
                              <div>{effFrom}</div>
                              <div
                                style={{
                                  fontSize: '0.74rem',
                                  color: 'var(--ink-subtle)',
                                }}
                              >
                                to {ex.effectiveTo || 'Ongoing'}
                              </div>
                            </>
                          ) : (
                            ex.date
                          )}
                        </td>
                        <td className="num mono" data-label="Amount (₹)" style={{ fontWeight: 700 }}>
                          {formatINRExactTwoDecimals(
                            parseNonNegativeDecimal(ex.amount),
                          )}
                        </td>
                        <td className="num" data-label="Status">
                          <span
                            className={`stock-badge ${applies ? 'ok' : 'neutral'}`}
                          >
                            {applies ? `Active (${monthLabel})` : `Not in ${monthLabel}`}
                          </span>
                        </td>
                        <td className="num" data-label="Actions">
                          <div className="inv-row-actions">
                            <button
                              type="button"
                              className="btn btn-light btn-xs"
                              onClick={() => {
                                setExpEditId(ex.id)
                                setExpTitle(ex.title)
                                setExpCategory(ex.category)
                                setExpAmount(ex.amount)
                                setExpFrequency(ex.frequency)
                                setExpDate(ex.date)
                                setExpEffectiveFrom(ex.effectiveFrom ?? ex.date)
                                setExpEffectiveTo(ex.effectiveTo ?? '')
                                setExpNote(ex.note ?? '')
                                setExpError('')
                              }}
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              className="btn-icon"
                              aria-label={`Delete expense ${ex.title}`}
                              onClick={() =>
                                setDeleteConfirm({
                                  type: 'expense',
                                  id: ex.id,
                                  name: ex.title,
                                })
                              }
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </form>
      </section>

      {/* Give Hike / Salary Correction Modal */}
      {hikeTarget && (() => {
        const currentSal = parseNonNegativeDecimal(hikeTarget.monthlySalary)
        const newSal = parseNonNegativeDecimal(hikeNewSalary)
        const isValidSave =
          newSal.gt(0) &&
          (hikeMode === 'hike'
            ? newSal.gt(currentSal)
            : !newSal.eq(currentSal))
        return (
          <div
            className="bill-modal-backdrop no-print"
            role="dialog"
            aria-modal="true"
            aria-labelledby="hike-modal-title"
          >
            <div className="bill-modal-box" style={{ maxWidth: 540 }}>
              <div className="bill-modal-header">
                <div>
                  <div className="bill-modal-tag">
                    Salary Revision ({hikeTarget.hikeCount}{' '}
                    {hikeTarget.hikeCount === 1 ? 'hike' : 'hikes'} given)
                  </div>
                  <h3 id="hike-modal-title" style={{ margin: '4px 0 0' }}>
                    {hikeMode === 'hike' ? 'Give Hike' : 'Salary Correction'} —{' '}
                    {hikeTarget.name}
                  </h3>
                </div>
                <button
                  type="button"
                  className="btn-icon"
                  aria-label="Close hike modal"
                  onClick={() => setHikeTargetId(null)}
                >
                  <X size={18} />
                </button>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  marginTop: 12,
                }}
              >
                <button
                  type="button"
                  className={`chip-btn ${hikeMode === 'hike' ? 'active' : ''}`}
                  style={
                    hikeMode === 'hike'
                      ? {
                          background: 'var(--accent)',
                          color: '#fff',
                          borderColor: 'var(--accent)',
                        }
                      : undefined
                  }
                  onClick={() => {
                    setHikeMode('hike')
                    setHikeError('')
                  }}
                >
                  Salary Hike (Increase)
                </button>
                <button
                  type="button"
                  className={`chip-btn ${hikeMode === 'correction' ? 'active' : ''}`}
                  style={
                    hikeMode === 'correction'
                      ? {
                          background: 'var(--accent)',
                          color: '#fff',
                          borderColor: 'var(--accent)',
                        }
                      : undefined
                  }
                  onClick={() => {
                    setHikeMode('correction')
                    setHikeError('')
                  }}
                >
                  Salary Correction
                </button>
              </div>

              <div className="ledger-pay-box" style={{ marginTop: 12 }}>
                <div style={{ fontSize: '0.84rem', marginBottom: 10 }}>
                  Current Monthly Salary:{' '}
                  <strong className="mono">
                    {formatINRExactTwoDecimals(currentSal)}
                  </strong>
                </div>
                <div className="ledger-pay-grid">
                  <div>
                    <label className="field-label" htmlFor="hike-new-sal">
                      New Monthly Salary (₹)
                    </label>
                    <div className="price-input-wrap" style={{ width: '100%' }}>
                      <span className="price-prefix">₹</span>
                      <input
                        id="hike-new-sal"
                        type="text"
                        inputMode="decimal"
                        className="mono"
                        value={hikeNewSalary}
                        onChange={(e) => {
                          const clean = sanitizeDecimal(e.target.value)
                          if (clean !== null) {
                            setHikeNewSalary(clean)
                            setHikeError('')
                          }
                        }}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="field-label" htmlFor="hike-date">
                      Effective From
                    </label>
                    <input
                      id="hike-date"
                      type="date"
                      value={hikeDate}
                      onChange={(e) => setHikeDate(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label" htmlFor="hike-note">
                      Note (Optional)
                    </label>
                    <input
                      id="hike-note"
                      type="text"
                      placeholder={
                        hikeMode === 'hike'
                          ? 'e.g. Annual increment'
                          : 'e.g. Role / pay adjustment'
                      }
                      value={hikeNote}
                      onChange={(e) => setHikeNote(e.target.value)}
                    />
                  </div>
                </div>
                {hikeMode === 'hike' &&
                  newSal.gt(0) &&
                  newSal.lte(currentSal) && (
                    <div
                      style={{
                        color: 'var(--danger)',
                        fontSize: '0.8rem',
                        fontWeight: 600,
                        marginTop: 8,
                      }}
                    >
                      New salary must be greater than{' '}
                      {formatINRExactTwoDecimals(currentSal)} for a hike. Use
                      &ldquo;Salary Correction&rdquo; to lower pay.
                    </div>
                  )}
                {hikeError && (
                  <div
                    style={{
                      color: 'var(--danger)',
                      fontSize: '0.8rem',
                      fontWeight: 600,
                      marginTop: 8,
                    }}
                  >
                    {hikeError}
                  </div>
                )}
              </div>

              {hikeTarget.hikeHistory.length > 0 && (
                <div style={{ marginTop: 14 }}>
                  <div className="sum-sub-heading">
                    Past Hike History ({hikeTarget.hikeHistory.length})
                  </div>
                  <div className="ledger-history-list">
                    {hikeTarget.hikeHistory.map((h) => (
                      <div key={h.id} className="ledger-history-row">
                        <span className="mono">
                          <strong>{h.date}</strong> ·{' '}
                          {formatINRExactTwoDecimals(
                            parseNonNegativeDecimal(h.previousSalary),
                          )}{' '}
                          →{' '}
                          <strong>
                            {formatINRExactTwoDecimals(
                              parseNonNegativeDecimal(h.newSalary),
                            )}
                          </strong>
                          {h.note ? ` (${h.note})` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="bill-modal-actions">
                <button
                  type="button"
                  className="btn btn-light"
                  onClick={() => setHikeTargetId(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!isValidSave}
                  onClick={handleConfirmHike}
                >
                  {hikeMode === 'hike'
                    ? 'Save Salary Hike'
                    : 'Save Salary Correction'}
                </button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Soft-Delete Confirmation Modal */}
      {deleteConfirm && (
        <div
          className="bill-modal-backdrop no-print"
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-confirm-title"
        >
          <div className="bill-modal-box" style={{ maxWidth: 440 }}>
            <div className="bill-modal-header">
              <div>
                <div className="bill-modal-tag">Confirm Removal</div>
                <h3 id="delete-confirm-title" style={{ margin: '4px 0 0' }}>
                  Remove{' '}
                  {deleteConfirm.type === 'employee' ? 'Employee' : 'Expense'}?
                </h3>
              </div>
              <button
                type="button"
                className="btn-icon"
                aria-label="Close confirmation dialog"
                onClick={() => setDeleteConfirm(null)}
              >
                <X size={18} />
              </button>
            </div>
            <p style={{ marginTop: 12, fontSize: '0.9rem' }}>
              Are you sure you want to remove{' '}
              <strong>{deleteConfirm.name}</strong>? It will be archived and
              excluded from active calculations.
            </p>
            <div className="bill-modal-actions">
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setDeleteConfirm(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
                onClick={handleConfirmSoftDelete}
              >
                Confirm Remove
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
