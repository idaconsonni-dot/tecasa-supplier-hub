import type { PoLine, Price } from './types';

const BUYER = 'TECASA';
const BUYER_BLOCK = ['TECNICAS DE CALENTAMIENTO, S.A.', 'Calle Sabino Arana, 62 Bis', '48640 Berango (Bizkaia)', 'Spain', 'VAT: ESA48113823'];
const SUPPLIER = 'GD Jiulong';

const d = (v: string | null) =>
  v ? new Date(v + 'T12:00:00').toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';
const n = (v: number) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(v);
const unit = (v: number | null, currency: string | null) => v === null ? '—' : `${v.toFixed(4)} ${currency || 'EUR'}`;
const amount = (v: number | null, currency: string | null) => v === null ? '—' : `${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency || 'EUR'}`;

async function logoDataUrl(): Promise<string | null> {
  try {
    const res = await fetch('/assets/tecasa-logo.jpg');
    const blob = await res.blob();
    // Si el servidor responde con la propia página (fichero movido), no es una imagen
    if (!res.ok || !blob.type.startsWith('image/')) return null;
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

function approvedFallback(code: string, prices: Price[]) {
  const price = prices.find((p) => p.item_code === code);
  if (!price) return null;
  // Never use a price TECASA has not accepted yet: while pending, fall back to the last approved one (if any).
  const value = price.current_price;
  return value === null ? null : { value, currency: price.currency };
}

function linePrice(line: PoLine, prices: Price[]) {
  if (line.unit_price !== null && line.unit_price !== undefined && line.unit_price > 0) return { value: line.unit_price, currency: line.currency || 'EUR', source: 'SAP' as const };
  const fallback = approvedFallback(line.item_code, prices);
  return fallback ? { ...fallback, source: 'approved price list' as const } : null;
}

/** Purchase order PDF in English. SAP order price has priority; the approved price list is the fallback. */
export async function downloadPoPdf(poNumber: number, lines: PoLine[], prices: Price[]) {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import('jspdf'), import('jspdf-autotable')]);
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const logo = await logoDataUrl();
  // El logo es adorno: si no se puede pintar, el pedido tiene que salir igual
  if (logo) try { doc.addImage(logo, 'JPEG', 14, 12, 42, 14); } catch { /* sin logo */ }

  doc.setFont('helvetica', 'bold').setFontSize(18).setTextColor(22, 35, 47);
  doc.text('PURCHASE ORDER', W - 14, 19, { align: 'right' });
  doc.setFontSize(12).setTextColor(47, 121, 168);
  doc.text(`No. ${poNumber}`, W - 14, 26, { align: 'right' });
  doc.setDrawColor(226, 232, 237).line(14, 32, W - 14, 32);

  const sorted = [...lines].sort((a, b) => a.line_num - b.line_num);
  const total = sorted.reduce((sum, line) => sum + line.open_quantity, 0);
  const dates = sorted.map((line) => line.due_date).filter(Boolean).sort() as string[];
  const orderDate = sorted.map((line) => line.order_date).find(Boolean) ?? null;
  const priced = sorted.map((line) => ({ line, price: linePrice(line, prices) }));
  const currencies = [...new Set(priced.map((row) => row.price?.currency).filter(Boolean))] as string[];
  const totalAmount = priced.reduce((sum, row) => sum + (row.price ? row.line.open_quantity * row.price.value : 0), 0);
  const hasAnyPrice = priced.some((row) => row.price);

  doc.setFont('helvetica', 'bold').setFontSize(8).setTextColor(107, 120, 133);
  doc.text('BUYER', 14, 40);
  doc.text('SUPPLIER', 80, 40);
  doc.text('ORDER DETAILS', 140, 40);
  doc.setFont('helvetica', 'bold').setFontSize(9.5).setTextColor(22, 35, 47);
  doc.text(BUYER_BLOCK[0], 14, 46);
  doc.text(sorted[0]?.supplier_name || SUPPLIER, 80, 46, { maxWidth: 56 });
  doc.setFont('helvetica', 'normal').setFontSize(9);
  doc.text(BUYER_BLOCK.slice(1), 14, 51);
  doc.text(`Supplier code: ${sorted[0]?.supplier_code ?? 'P00010'}`, 80, 55);
  doc.setFontSize(9);
  const details = [
    ...(orderDate ? [`Order date: ${d(orderDate)}`] : []),
    `Printed: ${d(new Date().toISOString().slice(0, 10))}`,
    `Lines: ${sorted.length}`,
    `Total quantity: ${n(total)} pcs`,
    `Delivery: ${d(dates[0] ?? null)}${dates.length && dates.at(-1) !== dates[0] ? ` – ${d(dates.at(-1)!)}` : ''}`,
  ];
  doc.text(details, 140, 46);

  autoTable(doc, {
    startY: 74,
    head: [['#', 'Reference', 'Drawing edition', 'Description', 'Qty', 'Unit price', 'Amount', 'Required date']],
    body: priced.map(({ line, price }, index) => [
      String(index + 1),
      line.item_code,
      line.drawing_edition || '—',
      line.description ?? '',
      n(line.open_quantity),
      unit(price?.value ?? null, price?.currency ?? null),
      amount(price ? line.open_quantity * price.value : null, price?.currency ?? null),
      d(line.due_date),
    ]),
    foot: [['', '', '', 'Total', n(total), '', hasAnyPrice && currencies.length === 1 ? amount(totalAmount, currencies[0]) : '—', '']],
    theme: 'grid',
    styles: { fontSize: 7.4, cellPadding: 2, lineColor: [226, 232, 237], textColor: [22, 35, 47], overflow: 'linebreak' },
    headStyles: { fillColor: [23, 56, 77], textColor: 255, fontStyle: 'bold' },
    footStyles: { fillColor: [244, 247, 249], textColor: [22, 35, 47], fontStyle: 'bold' },
    columnStyles: {
      0: { cellWidth: 7, halign: 'center' },
      1: { cellWidth: 26, fontStyle: 'bold' },
      2: { cellWidth: 25, fontStyle: 'bold', textColor: [90, 61, 138], fillColor: [246, 242, 252] },
      3: { cellWidth: 40 },
      4: { cellWidth: 15, halign: 'right' },
      5: { cellWidth: 21, halign: 'right' },
      6: { cellWidth: 24, halign: 'right' },
      7: { cellWidth: 23 },
    },
  });

  const y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFont('helvetica', 'normal').setFontSize(8.5).setTextColor(70, 80, 90);
  doc.text(
    doc.splitTextToSize(
      'Unit prices come from the SAP purchase order when available; otherwise the latest TECASA-approved supplier price is used. Please upload your order confirmation (Proforma Invoice) and enter the production ready dates in the TECASA Supplier Portal.',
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
