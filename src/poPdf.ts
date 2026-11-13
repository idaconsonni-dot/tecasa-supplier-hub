import type { PoLine } from './types';

const BUYER = 'TECASA';
const SUPPLIER = 'GD Jiulong';

const d = (v: string | null) =>
  v ? new Date(v + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const n = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(v);

async function logoDataUrl(): Promise<string | null> {
  try {
    const blob = await (await fetch('/assets/tecasa-logo.jpg')).blob();
    return await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result as string);
      r.onerror = () => res(null);
      r.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

/** Purchase order PDF in English, built from the open SAP lines of one order. */
export async function downloadPoPdf(poNumber: number, lines: PoLine[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const logo = await logoDataUrl();
  if (logo) doc.addImage(logo, 'JPEG', 14, 12, 42, 14);

  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(22, 35, 47);
  doc.text('PURCHASE ORDER', W - 14, 19, { align: 'right' });
  doc.setFontSize(12).setTextColor(47, 121, 168);
  doc.text(`No. ${poNumber}`, W - 14, 26, { align: 'right' });

  doc.setDrawColor(226, 232, 237).line(14, 32, W - 14, 32);

  const sorted = [...lines].sort((a, b) => a.line_num - b.line_num);
  const total = sorted.reduce((s, l) => s + l.open_quantity, 0);
  const dates = sorted.map((l) => l.due_date).filter(Boolean).sort() as string[];

  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(107, 120, 133);
  doc.text('BUYER', 14, 40);
  doc.text('SUPPLIER', 80, 40);
  doc.text('ORDER DETAILS', 140, 40);
  doc.setFont('helvetica', 'normal').setFontSize(10).setTextColor(22, 35, 47);
  doc.text(BUYER, 14, 46);
  doc.text(SUPPLIER, 80, 46);
  doc.text(
    [
      `Printed: ${d(new Date().toISOString().slice(0, 10))}`,
      `Lines: ${sorted.length}`,
      `Total quantity: ${n(total)} pcs`,
      `Delivery: ${d(dates[0] ?? null)}${dates.length && dates.at(-1) !== dates[0] ? ` – ${d(dates.at(-1)!)}` : ''}`,
    ],
    140,
    46,
  );

  autoTable(doc, {
    startY: 66,
    head: [['#', 'Reference', 'Description', 'Quantity', 'Required date']],
    body: sorted.map((l, i) => [String(i + 1), l.item_code, l.description ?? '', n(l.open_quantity), d(l.due_date)]),
    foot: [['', '', 'Total', n(total), '']],
    theme: 'grid',
    styles: { fontSize: 8.5, cellPadding: 2.2, lineColor: [226, 232, 237], textColor: [22, 35, 47] },
    headStyles: { fillColor: [23, 56, 77], textColor: 255, fontStyle: 'bold' },
    footStyles: { fillColor: [244, 247, 249], textColor: [22, 35, 47], fontStyle: 'bold' },
    columnStyles: { 0: { cellWidth: 8, halign: 'center' }, 1: { cellWidth: 32, fontStyle: 'bold' }, 3: { cellWidth: 24, halign: 'right' }, 4: { cellWidth: 28 } },
  });

  const y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  doc.setFont('helvetica', 'normal').setFontSize(9).setTextColor(70, 80, 90);
  doc.text(
    doc.splitTextToSize(
      'Quantities are the open quantities of this order in our system. Please send your order confirmation (Proforma Invoice) through the TECASA Supplier Portal, and enter the production ready dates for each line.',
      W - 28,
    ),
    14,
    y,
  );

  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFontSize(8).setTextColor(150);
    doc.text(`${BUYER} · Purchase order ${poNumber} · Page ${p} of ${pages}`, W / 2, doc.internal.pageSize.getHeight() - 8, { align: 'center' });
  }
  doc.save(`TECASA_PO_${poNumber}.pdf`);
}
