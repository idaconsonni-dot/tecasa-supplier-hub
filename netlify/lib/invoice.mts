// Lee una factura comercial de Jiulong en PDF. Son siempre iguales:
//
//   ... Invoice No.: 20261216
//   VAT NUMBER: B48 168 108 Date:16th,Dec,2026
//   Shipping Mark PO NUMBER Name of Goods Quantities (PCS) Unit price (EUR) Amount (EUR)
//   FOB FOSHAN,CHINA
//   TECASA 2510186 SP-101XDO 13000 1.086 14,118.00
//   TOTAL: 13460 14,965.32
//
// Lo que no se reconoce se deja en blanco: nada de inventar datos en una factura.

export interface InvoiceLine { po: number; itemCode: string; quantity: number; unitPrice: number | null }
export interface InvoiceData {
  invoiceNumber: string | null;
  invoiceDate: string | null;
  incoterm: string | null;
  portOfLoading: string | null;
  currency: 'EUR' | 'USD' | null;
  lines: InvoiceLine[];
  totalQuantity: number | null;
}

const MESES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** "16th,Dec,2026" → 2026-12-16 */
const fecha = (texto: string) => {
  const m = texto.match(/Date\s*[:：]\s*(\d{1,2})\s*(?:st|nd|rd|th)?\s*[,.\s]\s*([A-Za-z]{3,9})\.?\s*[,.\s]\s*(\d{4})/i);
  if (!m) return null;
  const mes = MESES[m[2].slice(0, 3).toLowerCase()];
  if (!mes) return null;
  return `${m[3]}-${String(mes).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
};

const numero = (s: string) => {
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

export function readInvoice(text: string): InvoiceData {
  const plano = text.replace(/\r/g, '');
  const incoterm = plano.match(/\b(FOB|CIF|CFR|CNF|EXW|FCA|DAP|DDP|FAS|CPT|CIP)\b[ \t]+([A-Z][A-Z ,.'-]{2,40})/);
  const total = plano.match(/TOTAL\s*[:：]?\s*([\d,]+)\b/i);

  const lines: InvoiceLine[] = [];
  for (const linea of plano.split('\n')) {
    // marca · nº de pedido · referencia · cantidad · precio · importe
    const m = linea.match(/^\s*\S+\s+(\d{6,8})\s+(\S[\S ]*?)\s+([\d,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/);
    if (!m) continue;
    const quantity = numero(m[3]);
    if (!quantity) continue;
    lines.push({ po: Number(m[1]), itemCode: m[2].trim(), quantity, unitPrice: numero(m[4]) });
  }

  return {
    invoiceNumber: plano.match(/Invoice\s*No\.?\s*[:：]\s*([A-Z0-9-]{4,20})/i)?.[1] ?? null,
    invoiceDate: fecha(plano),
    incoterm: incoterm?.[1] ?? null,
    portOfLoading: incoterm?.[2]?.trim().replace(/[ ,]+$/, '') ?? null,
    currency: /Unit\s*price\s*\(USD\)|\bUSD\b/i.test(plano) && !/Unit\s*price\s*\(EUR\)/i.test(plano) ? 'USD'
      : /\(EUR\)|\bEUR\b/.test(plano) ? 'EUR' : null,
    lines,
    totalQuantity: total ? numero(total[1]) : null,
  };
}

/** Saca el texto de un PDF. Devuelve '' si no se puede leer (escaneado, protegido…). */
export async function pdfText(bytes: Uint8Array): Promise<string> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return typeof text === 'string' ? text : (text as string[]).join('\n');
  } catch {
    return '';
  }
}
