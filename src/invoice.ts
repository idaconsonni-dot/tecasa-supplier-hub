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

export interface InvoiceLine { po: number; itemCode: string; quantity: number; unitPrice: number | null; batch: string | null }
export interface InvoiceData {
  invoiceNumber: string | null;
  invoiceDate: string | null;
  incoterm: string | null;
  portOfLoading: string | null;
  currency: 'EUR' | 'USD' | null;
  /** Jiulong lo escribe donde el incoterm: "FOB FOSHAN,CHINA", "BY AIR", "BY DHL". */
  transportMode: 'sea' | 'air' | 'courier' | 'road' | null;
  lines: InvoiceLine[];
  totalQuantity: number | null;
  /** "Plastic Total Weight: 6.32KGS", que hace falta para la declaración de envases. */
  plasticKg: number | null;
}

const MESES: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const iso = (d: number, m: number, y: number) =>
  m >= 1 && m <= 12 && d >= 1 && d <= 31 ? `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` : null;

/** Jiulong fecha de dos maneras: "16th,Dec,2026" (Comercial) y "15.12.2026" (Técnicas). */
const fecha = (texto: string) => {
  const conMes = texto.match(/Date\s*[:：]?\s*(\d{1,2})\s*(?:st|nd|rd|th)?\s*[,.\s]\s*([A-Za-z]{3,9})\.?\s*[,.\s]\s*(\d{4})/i);
  if (conMes) {
    const mes = MESES[conMes[2].slice(0, 3).toLowerCase()];
    if (mes) return iso(Number(conMes[1]), mes, Number(conMes[3]));
  }
  const numerica = texto.match(/Date\s*[:;：]?\s*(\d{1,2})[./-](\d{1,2})[./-](\d{4})/i);
  if (numerica) return iso(Number(numerica[1]), Number(numerica[2]), Number(numerica[3]));
  return null;
};

const numero = (s: string) => {
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

const limpia = (t: string) => t.replace(/[|_~\]\[]+/g, '').trim();
/** El número de lote: una letra opcional y cifras, nada más (F26492, y el OCR a veces 726492). */
const esLote = (t: string) => /^[A-Za-z]?\d{3,6}$/.test(limpia(t));
/** Una referencia lleva letras; una cantidad, no. */
const tieneLetras = (t: string) => /[A-Za-z]/.test(limpia(t));

function lineasDeEscaneo(plano: string): InvoiceLine[] {
  const out: InvoiceLine[] = [];
  for (const linea of plano.split('\n')) {
    const tokens = linea.trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 3) continue;
    if (!/^\d{7}$/.test(tokens[0])) continue;            // el pedido, que el OCR lee bien
    let i = 1;
    if (esLote(tokens[i])) i++;                           // el lote, que aquí no hace falta
    while (i < tokens.length && !tieneLetras(tokens[i])) i++;  // basura suelta del escaneo
    const trozos: string[] = [];
    while (i < tokens.length && tieneLetras(tokens[i])) {
      if (!esLote(tokens[i])) trozos.push(limpia(tokens[i]));
      i++;
    }
    if (i >= tokens.length || !trozos.length) continue;
    const quantity = Number(tokens[i].replace(/[.,]$/, ''));
    const itemCode = trozos.join(' ').trim();
    if (!quantity || !Number.isInteger(quantity) || itemCode.length < 3) continue;
    out.push({ po: Number(tokens[0]), itemCode, quantity, unitPrice: null, batch: null });
  }
  return out;
}

export function readInvoice(text: string): InvoiceData {
  const plano = text.replace(/\r/g, '');
  const incoterm = plano.match(/\b(FOB|CIF|CFR|CNF|EXW|FCA|DAP|DDP|FAS|CPT|CIP)\b[ \t]+([A-Z][A-Z ,.'-]{2,40})/);
  const total = plano.match(/TOTAL\s*[:：]?\s*([\d,]+)\b/i);

  // Las dos plantillas de Jiulong ponen las mismas cosas en distinto orden:
  //   Comercial: TECASA  2510186  SP-101XDO  13000  1.086  14,118.00
  //   Técnicas:  2620039  F26492  NT252BE/3   2160  1.259   2719.44
  // De cada línea se cogen el pedido (al principio) y los cuatro últimos datos.
  const lines: InvoiceLine[] = [];
  for (const linea of plano.split('\n')) {
    const cola = linea.match(/(\S+)\s+([\d.,]+)\s+([\d.,]+)\s+([\d.,]+)\s*$/);
    if (!cola) continue;
    const po = linea.match(/^\s*(?:[A-Za-z][A-Za-z.&\s]{0,20}?\s+)?(\d{6,8})\b/);
    if (!po) continue;
    const quantity = numero(cola[2]);
    const itemCode = cola[1].trim();
    // La cantidad es entera y la referencia no puede ser un número suelto
    if (!quantity || !Number.isInteger(quantity) || /^[\d.,]+$/.test(itemCode)) continue;
    const entre = linea.slice(linea.indexOf(po[1]) + po[1].length, linea.lastIndexOf(itemCode)).trim();
    lines.push({
      po: Number(po[1]), itemCode, quantity, unitPrice: numero(cola[3]),
      batch: /^[A-Z]\d{3,8}$/i.test(entre) ? entre : null,
    });
  }
  // En un escaneo el reconocedor estropea los importes del final ("Ti9as" por
  // "2719.44") y así solo se salvan unas pocas líneas. La segunda lectura se queda
  // con las tres cosas que sí lee bien —pedido, referencia y cantidad— y se usa
  // cuando saca más que la primera.
  const deEscaneo = lineasDeEscaneo(plano);
  const finales = deEscaneo.length > lines.length ? deEscaneo : lines;

  const modo: InvoiceData['transportMode'] =
    /\bBY\s*(DHL|UPS|FEDEX|TNT|COURIER|EXPRESS)\b/i.test(plano) ? 'courier'
    : /\bBY\s*AIR\b|\bAIR\s*FREIGHT\b|\bAWB\b/i.test(plano) ? 'air'
    : /\bBY\s*(SEA|VESSEL)\b|\bLCL\b|\bFCL\b/i.test(plano) ? 'sea'
    : /\bBY\s*(TRUCK|ROAD)\b/i.test(plano) ? 'road'
    : incoterm && /^(FOB|CIF|CFR|CNF|FAS)$/i.test(incoterm[1]) ? 'sea'
    : null;

  return {
    invoiceNumber: plano.match(/Invoice\s*No\.?\s*[:;：]?\s*([A-Z0-9-]{4,20})/i)?.[1] ?? null,
    invoiceDate: fecha(plano),
    incoterm: incoterm?.[1] ?? null,
    portOfLoading: incoterm?.[2]?.trim().replace(/[ ,]+$/, '') ?? null,
    currency: /Unit\s*price\s*\(USD\)|\bUSD\b/i.test(plano) && !/Unit\s*price\s*\(EUR\)/i.test(plano) ? 'USD'
      : /\(EUR\)|\bEUR\b/.test(plano) ? 'EUR' : null,
    transportMode: modo,
    lines: finales,
    totalQuantity: total ? numero(total[1]) : null,
    plasticKg: numero(plano.match(/Plastic\s*Total\s*Weight\s*[:：]?\s*([\d.,]+)/i)?.[1] ?? ''),
  };
}

/**
 * Saca el texto de un PDF. Dice también cuántas páginas tiene y qué ha fallado,
 * para poder distinguir un PDF escaneado (páginas sí, texto no) de un lector roto.
 */
export async function leerPdf(bytes: Uint8Array): Promise<{ text: string; pages: number; error: string | null }> {
  try {
    const { extractText, getDocumentProxy } = await import('unpdf');
    const pdf = await getDocumentProxy(bytes);
    const { text } = await extractText(pdf, { mergePages: true });
    return { text: typeof text === 'string' ? text : (text as string[]).join('\n'), pages: pdf.numPages ?? 0, error: null };
  } catch (e) {
    return { text: '', pages: 0, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Solo el texto, para quien no necesita el detalle. */
export const pdfText = async (bytes: Uint8Array) => (await leerPdf(bytes)).text;
