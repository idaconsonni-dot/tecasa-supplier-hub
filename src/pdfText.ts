import type jsPDF from 'jspdf';

export type Part = { t: string; b?: boolean; u?: boolean; /** ancho fijo en mm, para dejar un hueco subrayado */ w?: number };

/** Párrafos con negrita y subrayado dentro de la misma línea, partidos por palabras y justificados.
 *  Devuelve la Y siguiente. Usado por las declaraciones para aduana. */
export function makeFlow(doc: jsPDF, lineHeight: number, family = 'times') {
  const font = (bold?: boolean) => doc.setFont(family, bold ? 'bold' : 'normal');
  const flow = (parts: Part[], x0: number, y0: number, maxW: number, justify = true) => {
    type Word = { t: string; b?: boolean; u?: boolean; w: number };
    // jsPDF mide los espacios sueltos como 0, así que el ancho se saca por diferencia.
    const spaceW = (bold?: boolean) => {
      font(bold);
      return doc.getTextWidth('a a') - doc.getTextWidth('aa');
    };
    const words: Word[] = [];
    parts.forEach((p) => {
      if (p.w) return void words.push({ t: '', b: p.b, u: p.u, w: p.w });
      p.t.split(/(\s+)/).filter((s) => s !== '').forEach((t) => {
        font(p.b);
        words.push({ t, b: p.b, u: p.u, w: /^\s+$/.test(t) ? spaceW(p.b) : doc.getTextWidth(t) });
      });
    });
    const lines: Word[][] = [[]];
    let used = 0;
    words.forEach((word) => {
      const blank = /^\s+$/.test(word.t);
      if (blank && used === 0) return;
      if (!blank && used + word.w > maxW && used > 0) {
        while (lines.at(-1)!.length && /^\s+$/.test(lines.at(-1)!.at(-1)!.t)) lines.at(-1)!.pop();
        lines.push([]);
        used = 0;
      }
      lines.at(-1)!.push(word);
      used += word.w;
    });
    let y = y0;
    lines.forEach((line, i) => {
      while (line.length && /^\s+$/.test(line.at(-1)!.t)) line.pop();
      const last = i === lines.length - 1;
      const text = line.reduce((sum, word) => sum + word.w, 0);
      const gaps = line.filter((word) => /^\s+$/.test(word.t)).length;
      const extra = justify && !last && gaps > 0 ? (maxW - text) / gaps : 0;
      let x = x0;
      line.forEach((word) => {
        font(word.b);
        if (word.t) doc.text(word.t, x, y);
        const w = word.w + (/^\s+$/.test(word.t) ? extra : 0);
        // el subrayado cubre también los espacios, para que la línea salga continua
        if (word.u) doc.setLineWidth(0.2).line(x, y + 1, x + w, y + 1);
        x += w;
      });
      y += lineHeight;
    });
    return y;
  };
  return { font, flow };
}

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** "19 de Noviembre 2026", como en los impresos en papel. */
export const longDate = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

export const shortDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

export async function logoDataUrl(): Promise<string | null> {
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

const STAMP_BLUE: [number, number, number] = [37, 53, 142];

export interface StampCompany { name: string; address: string; phone?: string | null }

/** El sello de la empresa dibujado en el PDF, igual que el de tampón. */
export function stamp(doc: jsPDF, x: number, y: number, company: StampCompany, w = 64) {
  const size = doc.getFontSize();
  const prev = doc.getFont();
  const h = w * 0.42;
  const [r, g, b] = STAMP_BLUE;
  doc.setDrawColor(r, g, b).setTextColor(r, g, b);
  doc.setLineWidth(0.6).rect(x, y, w, h);
  doc.setLineWidth(0.3).line(x + 1.5, y + h + 1.2, x + w - 1.5, y + h + 1.2);
  const cx = x + w / 2;
  doc.setFont('helvetica', 'bold').setFontSize(w * 0.108);
  doc.text(company.name.toUpperCase(), cx, y + h * 0.24, { align: 'center' });
  doc.setFont('helvetica', 'normal').setFontSize(w * 0.094);
  const parts = company.address.split(',').map((t) => t.trim());
  const street = parts.slice(0, 2).join(', ');
  const town = parts.slice(2).join(', ').toUpperCase();
  const lines = [street, `${town} ESPAÑA`.trim(), company.phone ?? ''].filter(Boolean);
  lines.forEach((line, i) => doc.text(line, cx, y + h * (0.44 + i * 0.18), { align: 'center' }));
  doc.setTextColor(0, 0, 0).setDrawColor(0, 0, 0);
  doc.setFont(prev.fontName, prev.fontStyle).setFontSize(size);
}
