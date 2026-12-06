import jsPDF from 'jspdf'
import autoTable from 'jspdf-autotable'
import {
  type BathroomCalculation,
  type BathroomState,
  formatBathDecimal,
  formatRowRanges,
  LAYER_ORDER,
  TILE_LAYERS,
} from './bathroomCalculator'
import {
  type EstimateSummary,
  formatFraction,
  formatINRExactTwoDecimals,
} from './tileCalculator'

export interface EstimateMeta {
  date: string
  notes: string
}

export function buildEstimatePdf(
  summary: EstimateSummary,
  meta: EstimateMeta,
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  })

  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 14

  // Header band
  doc.setFillColor(28, 25, 23)
  doc.rect(0, 0, pageWidth, 28, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text('SRI RANGAM TRADERS', margin, 13)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(214, 211, 209)
  doc.text('Quality Tiles & Flooring Solutions  |  Pavagada', margin, 20)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.setTextColor(251, 191, 36)
  doc.text('TILE ESTIMATE', pageWidth - margin, 13, { align: 'right' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(255, 255, 255)
  doc.text(`Date: ${meta.date}`, pageWidth - margin, 20, { align: 'right' })

  let cursorY = 38

  // Section 1: Room-wise Measurements
  doc.setTextColor(28, 25, 23)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('1. Room-Wise Measurements', margin, cursorY)

  const validRooms = summary.roomCalculations.filter((r) => r.isValid)
  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    head: [
      ['#', 'Room', 'Tile Size', 'Dimensions (ft)', 'Area (sq.ft.)', 'Exact Boxes'],
    ],
    body: validRooms.map((rc, idx) => [
      String(idx + 1),
      rc.room.name.trim() || `Room ${idx + 1}`,
      `${rc.tile.name} (${rc.tile.piecesPerBox} pcs/box)`,
      `${rc.room.lengthFt} x ${rc.room.breadthFt}`,
      formatFraction(rc.areaSqFt, 2),
      formatFraction(rc.exactBoxes, 2),
    ]),
    styles: {
      fontSize: 9,
      cellPadding: 2.8,
      textColor: [28, 25, 23],
      lineColor: [229, 225, 218],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [245, 242, 237],
      textColor: [68, 64, 60],
      fontStyle: 'bold',
    },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
    },
  })

  const afterRoomsY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? cursorY + 20
  cursorY = afterRoomsY + 10

  // Section 2: Size-wise Box Calculation & Pricing
  doc.setTextColor(28, 25, 23)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('2. Box Summary by Room & Pricing', margin, cursorY)

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    head: [
      [
        'Room & Tile Size',
        'Area',
        'Exact Boxes',
        'Rounding',
        'Final Boxes',
        'Rate / Box',
        'Amount (INR)',
      ],
    ],
    body: summary.sizeRows.map((row) => [
      `${row.roomName}\n${row.tile.name} (${row.tile.piecesPerBox} pcs/box)${
        row.includeSkirting
          ? `\n+4" skirting: +${formatFraction(row.skirtingExactBoxes, 2)} boxes (${formatFraction(row.skirtingTotalRft, 2)} rft)`
          : ''
      }`,
      `${formatFraction(row.totalAreaSqFt, 2)} sq.ft.`,
      formatFraction(row.totalExactBoxes, 2),
      row.isExactInteger
        ? 'Exact'
        : row.rounding === 'ceil'
          ? 'Round Up'
          : 'Round Down',
      String(row.finalBoxes),
      row.pricePerBox.gt(0)
        ? formatINRExactTwoDecimals(row.pricePerBox, 'Rs. ')
        : '-',
      row.pricePerBox.gt(0)
        ? formatINRExactTwoDecimals(row.lineTotal, 'Rs. ')
        : '-',
    ]),
    styles: {
      fontSize: 9,
      cellPadding: 3,
      textColor: [28, 25, 23],
      lineColor: [229, 225, 218],
      lineWidth: 0.2,
      valign: 'middle',
    },
    headStyles: {
      fillColor: [180, 83, 9],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'center' },
      4: { halign: 'right', fontStyle: 'bold' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' },
    },
  })

  const afterSizeY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? cursorY + 25
  cursorY = afterSizeY + 8

  // Grand total box
  const boxWidth = 90
  const boxX = pageWidth - margin - boxWidth
  doc.setFillColor(248, 247, 244)
  doc.setDrawColor(180, 83, 9)
  doc.setLineWidth(0.5)
  doc.roundedRect(boxX, cursorY, boxWidth, 25, 2, 2, 'FD')

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(87, 83, 78)
  doc.text('Total Area:', boxX + 4, cursorY + 7)
  doc.text(
    `${formatFraction(summary.grandTotalAreaSqFt, 2)} sq.ft.`,
    boxX + boxWidth - 4,
    cursorY + 7,
    { align: 'right' },
  )

  doc.text('Total Final Boxes:', boxX + 4, cursorY + 13)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(28, 25, 23)
  doc.text(String(summary.grandTotalBoxes), boxX + boxWidth - 4, cursorY + 13, {
    align: 'right',
  })

  doc.setFontSize(11.5)
  doc.setTextColor(180, 83, 9)
  doc.text('Grand Total:', boxX + 4, cursorY + 20.5)
  doc.text(
    formatINRExactTwoDecimals(summary.grandTotalAmount, 'Rs. '),
    boxX + boxWidth - 4,
    cursorY + 20.5,
    { align: 'right' },
  )

  if (meta.notes.trim()) {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(9)
    doc.setTextColor(87, 83, 78)
    doc.text('Notes:', margin, cursorY + 6)
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(28, 25, 23)
    const splitNotes = doc.splitTextToSize(meta.notes.trim(), boxX - margin - 6)
    doc.text(splitNotes, margin, cursorY + 11.5)
  }

  // Footer
  const pageHeight = doc.internal.pageSize.getHeight()
  doc.setDrawColor(229, 225, 218)
  doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(120, 113, 108)
  doc.text(
    'Sri Rangam Traders, Pavagada  |  Estimate generated for customer reference. Boxes calculated per tile size.',
    margin,
    pageHeight - 10,
  )

  return doc
}

export function downloadEstimatePdf(
  summary: EstimateSummary,
  meta: EstimateMeta,
): void {
  const doc = buildEstimatePdf(summary, meta)
  doc.save(`Sri_Rangam_Traders_Estimate_${meta.date}.pdf`)
}

export function buildBathroomEstimatePdf(
  state: BathroomState,
  calc: BathroomCalculation,
  meta: EstimateMeta,
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  })

  const pageWidth = doc.internal.pageSize.getWidth()
  const margin = 14

  // Header band
  doc.setFillColor(28, 25, 23)
  doc.rect(0, 0, pageWidth, 28, 'F')

  doc.setTextColor(255, 255, 255)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(18)
  doc.text('SRI RANGAM TRADERS', margin, 13)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(10)
  doc.setTextColor(214, 211, 209)
  doc.text('Quality Tiles & Flooring Solutions  |  Pavagada', margin, 20)

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(10.5)
  doc.setTextColor(251, 191, 36)
  doc.text('BATHROOM ESTIMATE', pageWidth - margin, 13, { align: 'right' })

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(255, 255, 255)
  doc.text(`Date: ${meta.date}`, pageWidth - margin, 20, { align: 'right' })

  let cursorY = 38
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text(
    `1. Bathroom Dimensions (1 x 1.5 ft Wall Tile • ${state.wallPcsPerBox} Pcs/Box)`,
    margin,
    cursorY,
  )

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    body: [
      [
        'Wall Perimeter x Height',
        `${formatBathDecimal(calc.perimeter)} ft x ${state.totalRows} ft (${formatBathDecimal(calc.grossWallArea)} sq.ft.)`,
        'Door / Window Deducted',
        `-${formatBathDecimal(calc.totalDeduction)} sq.ft.`,
      ],
      [
        'Net Wall Area',
        `${formatBathDecimal(calc.totalNetWallArea)} sq.ft.`,
        'Wastage Allowance',
        `+${state.wastagePercent}%`,
      ],
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2.8,
      textColor: [28, 25, 23],
      lineColor: [229, 225, 218],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [245, 242, 237] },
      2: { fontStyle: 'bold', fillColor: [245, 242, 237] },
    },
  })

  const afterDimsY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? cursorY + 18
  cursorY = afterDimsY + 9

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(11)
  doc.text('2. Concept Layer Breakdown', margin, cursorY)

  const rows: string[][] = []
  for (const key of LAYER_ORDER) {
    const cat = calc.categoryStats[key]
    if (cat.rows.length === 0) continue
    const info = TILE_LAYERS[key]
    rows.push([
      info.label,
      formatRowRanges(cat.rows),
      `${formatBathDecimal(cat.netArea)} sq.ft.`,
      `${cat.wholeTilesNeeded} pcs`,
      String(cat.boxesNeeded),
    ])
  }

  if (calc.floorResult) {
    const fl = calc.floorResult
    rows.push([
      'Anti-Skid Floor (1x1 ft)',
      `${state.floorLength || 0}x${state.floorBreadth || 0} ft (${fl.pcsPerBox} pcs/box)`,
      `${formatBathDecimal(fl.netArea)} sq.ft.`,
      `${fl.wholeTilesNeeded} pcs`,
      String(fl.boxesNeeded),
    ])
  }

  autoTable(doc, {
    startY: cursorY + 3,
    margin: { left: margin, right: margin },
    head: [
      ['Layer / Tile Type', 'Assigned Rows', 'Net Area', 'Tiles', 'Boxes'],
    ],
    body: rows,
    styles: {
      fontSize: 9,
      cellPadding: 3,
      textColor: [28, 25, 23],
      lineColor: [229, 225, 218],
      lineWidth: 0.2,
    },
    headStyles: {
      fillColor: [180, 83, 9],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    columnStyles: {
      2: { halign: 'right' },
      3: { halign: 'right' },
      4: { halign: 'right', fontStyle: 'bold' },
    },
  })

  const afterTableY =
    (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable
      ?.finalY ?? cursorY + 25
  cursorY = afterTableY + 8

  const boxWidth = 92
  const boxX = pageWidth - margin - boxWidth
  const boxHeight = calc.hasAnyRate ? 31 : 18
  doc.setFillColor(248, 247, 244)
  doc.setDrawColor(180, 83, 9)
  doc.setLineWidth(0.5)
  doc.roundedRect(boxX, cursorY, boxWidth, boxHeight, 2, 2, 'FD')

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(9.5)
  doc.setTextColor(87, 83, 78)
  doc.text('Total Net Area:', boxX + 4, cursorY + 7)
  doc.text(
    `${formatBathDecimal(calc.grandTotalArea)} sq.ft.`,
    boxX + boxWidth - 4,
    cursorY + 7,
    { align: 'right' },
  )

  doc.text('Total Boxes:', boxX + 4, cursorY + 13)
  doc.setFont('helvetica', 'bold')
  doc.setTextColor(28, 25, 23)
  doc.text(`${calc.grandTotalBoxes} Boxes`, boxX + boxWidth - 4, cursorY + 13, {
    align: 'right',
  })

  if (calc.hasAnyRate) {
    doc.setFont('helvetica', 'normal')
    doc.setTextColor(87, 83, 78)
    doc.text('Price / Box:', boxX + 4, cursorY + 19)
    doc.text(
      formatINRExactTwoDecimals(calc.boxRate, 'Rs. '),
      boxX + boxWidth - 4,
      cursorY + 19,
      { align: 'right' },
    )

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(11.5)
    doc.setTextColor(180, 83, 9)
    doc.text('Grand Total:', boxX + 4, cursorY + 26.5)
    doc.text(
      formatINRExactTwoDecimals(calc.grandRupees, 'Rs. '),
      boxX + boxWidth - 4,
      cursorY + 26.5,
      { align: 'right' },
    )
  }

  const pageHeight = doc.internal.pageSize.getHeight()
  doc.setDrawColor(229, 225, 218)
  doc.line(margin, pageHeight - 16, pageWidth - margin, pageHeight - 16)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.5)
  doc.setTextColor(120, 113, 108)
  doc.text(
    'Sri Rangam Traders, Pavagada  |  Bathroom Concept Tiles Estimate.',
    margin,
    pageHeight - 10,
  )

  return doc
}

export function downloadBathroomEstimatePdf(
  state: BathroomState,
  calc: BathroomCalculation,
  meta: EstimateMeta,
): void {
  const doc = buildBathroomEstimatePdf(state, calc, meta)
  doc.save(`Sri_Rangam_Traders_Bathroom_${meta.date}.pdf`)
}
