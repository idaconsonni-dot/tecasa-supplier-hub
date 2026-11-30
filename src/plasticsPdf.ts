/** Declaración del impuesto especial sobre envases de plástico no reutilizables (Ley 7/2022).
 *  Reproduce el modelo en papel que TECASA entrega al transitario, relleno con los datos del envío. */

export interface PlasticsDeclaration {
  reference: string;
  signerName: string;
  signerDni: string;
  invoiceNumber: string;
  invoiceDate: string | null;
  supplierName: string;
  recycledKg: string;
  nonRecycledKg: string;
  cases: boolean[];
  place: string;
  date: string;
}

const COMPANY = 'TECNICAS DE CALENTAMIENTO, S.A';
const NIF = 'ESA48113823';

export const CASES = [
  'Envases no reutilizables (y Productos plásticos semielaborados que se destinen obtener estos envases), que contengan plástico cuando se destinen a prestar (o prestando en el momento de entrada en territorio español) su función en medicamentos, productos sanitarios, alimentos para usos médicos especiales, preparados para lactantes de uso hospitalario o residuos peligrosos de origen sanitario.',
  'Productos que contengan plástico cuando se destinan a permitir el cierre, la comercialización o presentación de envases de un solo uso para medicamentos, productos sanitarios, alimentos para usos médicos especiales, preparados para lactantes de uso hospitalario o residuos peligrosos de origen sanitario.',
  'Rollos de plástico empleados en pacas o balas para ensilado de forrajes o cereales de uso agrícola o ganadero.',
  'Envases no reutilizables cuando el peso total de plástico no reciclado contenido en ellos no excede de 5 kilogramos en un mes.',
  'Los productos plásticos semielaborados, a los que hace referencia el artículo 68.1.b) de la Ley 7/2022, tales como las preformas o las láminas de termoplástico, cuando no se vayan a destinar a obtener los envases que forman parte del ámbito objetivo del impuesto.',
  'Los productos que contengan plástico destinados a permitir el cierre, la comercialización o la presentación de envases no reutilizables cuando no se vayan a utilizar en dichos usos.',
];

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

/** "19 de Noviembre 2026", como en el modelo en papel. */
export const longDate = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return `${d.getDate()} de ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};

export const shortDate = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso + 'T12:00:00');
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

type Part = { t: string; b?: boolean; u?: boolean; /** ancho fijo en mm, para dejar un hueco subrayado */ w?: number };

export async function downloadPlasticsPdf(v: PlasticsDeclaration) {
  const doc = await buildPlasticsPdf(v);
  return doc;
}

export async function buildPlasticsPdf(v: PlasticsDeclaration) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const L = 22;
  const R = W - 20;
  const width = R - L;
  const LH = 6;
  let y = 28;

  const font = (bold?: boolean) => doc.setFont('times', bold ? 'bold' : 'normal');

  /** Escribe partes con negrita/subrayado dentro del mismo párrafo, partiendo por palabras. */
  const flow = (parts: Part[], x0: number, maxW: number, justify = true) => {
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
        if (word.u) doc.setLineWidth(0.2).line(x, y + 1, x + word.w, y + 1);
        x += w;
      });
      y += LH;
    });
  };

  // Referencia
  doc.setFontSize(13);
  font(true);
  const ref = `REFERENCIA: ${v.reference}`;
  const refW = doc.getTextWidth(ref);
  doc.text(ref, R, y, { align: 'right' });
  doc.setLineWidth(0.4).line(R - refW, y + 1.4, R, y + 1.4);
  y += 12;

  // Quién declara
  doc.setFontSize(11.5);
  flow([
    { t: 'D/Dª ' },
    { t: v.signerName.toUpperCase(), b: true },
    { t: ' con DNI ' },
    { t: v.signerDni, b: true },
    { t: ' en nombre y representación de la empresa ' },
    { t: COMPANY, b: true },
    { t: ' con NIF ' },
    { t: NIF, b: true },
  ], L, width);

  y += 5;
  doc.setFontSize(13);
  font(true);
  doc.text('CERTIFICA', L, y);
  doc.setLineWidth(0.3).line(L, y + 1.2, L + doc.getTextWidth('CERTIFICA'), y + 1.2);
  y += 10;

  doc.setFontSize(11.5);
  flow([
    { t: 'que la mercancía amparada en la factura comercial número ' },
    { t: v.invoiceNumber, b: true },
    ...(v.invoiceDate ? [{ t: ' de fecha ' }, { t: shortDate(v.invoiceDate), b: true }] : []),
    { t: ' del proveedor ' },
    { t: v.supplierName.toUpperCase(), b: true },
  ], L, width);

  y += 6;

  // SÍ / NO contiene plásticos
  const contains = Number(v.nonRecycledKg || 0) > 0 || Number(v.recycledKg || 0) > 0;
  const siX = L + 4;
  font(true);
  doc.setFontSize(11.5);
  doc.text('SÍ', siX, y);
  const noX = siX + 14;
  doc.text('NO', noX, y);
  const mark = contains ? siX : noX;
  doc.setLineWidth(0.4).ellipse(mark + doc.getTextWidth(contains ? 'SÍ' : 'NO') / 2 - 0.5, y - 1.4, 6, 4.2);
  const textX = noX + 12;
  flow([{ t: 'contiene plásticos incluidos en la Ley 7/2022, de 8 de abril, de residuos y suelos contaminados para una economía circular, siendo el caso afirmativo la cantidad:' }], textX, R - textX);

  y += 3;
  const bullet = L + 8;
  const kg = (value: string) => (value && Number(value) > 0 ? `${value} KGS` : '');
  doc.setFontSize(11);
  font(false);
  doc.text('•', bullet - 4, y);
  flow([
    { t: 'Plástico reciclado; KG netos: ' },
    ...(kg(v.recycledKg) ? [{ t: kg(v.recycledKg), b: true, u: true }] : [{ t: '', w: 32, u: true }]),
    { t: ' (se adjunta certificado de entidad acreditada o la declaración responsable del fabricante)', b: true },
  ], bullet, R - bullet);
  y += 2;
  font(false);
  doc.text('•', bullet - 4, y);
  flow([
    { t: 'Plástico NO reciclado, KG netos: ' },
    ...(kg(v.nonRecycledKg) ? [{ t: kg(v.nonRecycledKg), b: true, u: true }] : [{ t: '', w: 32, u: true }]),
  ], bullet, R - bullet);

  y += 7;
  doc.setFontSize(11.5);
  flow([{ t: 'Por otro lado, declaro que los plásticos importados coinciden con las características del producto, la cantidad o su destino de uno de los siguientes supuestos (si no coincide con ninguno de los siguientes no marcar):' }], L, width);

  y += 4;
  doc.setFontSize(10.5);
  CASES.forEach((text, i) => {
    const box = L + 2;
    doc.setLineWidth(0.3).rect(box, y - 3.4, 4, 4);
    if (v.cases[i]) {
      doc.setLineWidth(0.5);
      doc.line(box + 0.7, y - 2.7, box + 3.3, y - 0.1);
      doc.line(box + 3.3, y - 2.7, box + 0.7, y - 0.1);
    }
    flow([{ t: text }], box + 8, R - box - 8);
    y += 3;
  });

  y += 8;
  doc.setFontSize(11.5);
  font(false);
  doc.text(`En ${v.place} a ${longDate(v.date)}`, L, y);

  return doc;
}
