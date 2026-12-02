import { longDate, makeFlow, shortDate, stamp } from './pdfText';

/** Declaración del impuesto especial sobre envases de plástico no reutilizables (Ley 7/2022).
 *  Reproduce el modelo en papel que TECASA entrega al transitario, relleno con los datos del envío. */

export interface PlasticsDeclaration {
  company: { name: string; nif: string; address: string; phone?: string | null };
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


export const CASES = [
  'Envases no reutilizables (y Productos plásticos semielaborados que se destinen obtener estos envases), que contengan plástico cuando se destinen a prestar (o prestando en el momento de entrada en territorio español) su función en medicamentos, productos sanitarios, alimentos para usos médicos especiales, preparados para lactantes de uso hospitalario o residuos peligrosos de origen sanitario.',
  'Productos que contengan plástico cuando se destinan a permitir el cierre, la comercialización o presentación de envases de un solo uso para medicamentos, productos sanitarios, alimentos para usos médicos especiales, preparados para lactantes de uso hospitalario o residuos peligrosos de origen sanitario.',
  'Rollos de plástico empleados en pacas o balas para ensilado de forrajes o cereales de uso agrícola o ganadero.',
  'Envases no reutilizables cuando el peso total de plástico no reciclado contenido en ellos no excede de 5 kilogramos en un mes.',
  'Los productos plásticos semielaborados, a los que hace referencia el artículo 68.1.b) de la Ley 7/2022, tales como las preformas o las láminas de termoplástico, cuando no se vayan a destinar a obtener los envases que forman parte del ámbito objetivo del impuesto.',
  'Los productos que contengan plástico destinados a permitir el cierre, la comercialización o la presentación de envases no reutilizables cuando no se vayan a utilizar en dichos usos.',
];

export { longDate, shortDate } from './pdfText';


export async function downloadPlasticsPdf(v: PlasticsDeclaration) {
  const doc = await buildPlasticsPdf(v);
  doc.save(`Declaracion_plasticos_${v.reference || v.invoiceNumber || 'TECASA'}.pdf`);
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

  const { font, flow: write } = makeFlow(doc, LH);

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
  y = write([
    { t: 'D/Dª ' },
    { t: v.signerName.toUpperCase(), b: true },
    { t: ' con DNI ' },
    { t: v.signerDni, b: true },
    { t: ' en nombre y representación de la empresa ' },
    { t: v.company.name, b: true },
    { t: ' con NIF ' },
    { t: v.company.nif, b: true },
  ], L, y, width);

  y += 5;
  doc.setFontSize(13);
  font(true);
  doc.text('CERTIFICA', L, y);
  doc.setLineWidth(0.3).line(L, y + 1.2, L + doc.getTextWidth('CERTIFICA'), y + 1.2);
  y += 10;

  doc.setFontSize(11.5);
  y = write([
    { t: 'que la mercancía amparada en la factura comercial número ' },
    { t: v.invoiceNumber, b: true },
    ...(v.invoiceDate ? [{ t: ' de fecha ' }, { t: shortDate(v.invoiceDate), b: true }] : []),
    { t: ' del proveedor ' },
    { t: v.supplierName.toUpperCase(), b: true },
  ], L, y, width);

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
  y = write([{ t: 'contiene plásticos incluidos en la Ley 7/2022, de 8 de abril, de residuos y suelos contaminados para una economía circular, siendo el caso afirmativo la cantidad:' }], textX, y, R - textX);

  y += 3;
  const bullet = L + 8;
  const kg = (value: string) => (value && Number(value) > 0 ? `${value} KGS` : '');
  doc.setFontSize(11);
  font(false);
  doc.text('•', bullet - 4, y);
  y = write([
    { t: 'Plástico reciclado; KG netos: ' },
    ...(kg(v.recycledKg) ? [{ t: kg(v.recycledKg), b: true, u: true }] : [{ t: '', w: 32, u: true }]),
    { t: ' (se adjunta certificado de entidad acreditada o la declaración responsable del fabricante)', b: true },
  ], bullet, y, R - bullet);
  y += 2;
  font(false);
  doc.text('•', bullet - 4, y);
  y = write([
    { t: 'Plástico NO reciclado, KG netos: ' },
    ...(kg(v.nonRecycledKg) ? [{ t: kg(v.nonRecycledKg), b: true, u: true }] : [{ t: '', w: 32, u: true }]),
  ], bullet, y, R - bullet);

  y += 7;
  doc.setFontSize(11.5);
  y = write([{ t: 'Por otro lado, declaro que los plásticos importados coinciden con las características del producto, la cantidad o su destino de uno de los siguientes supuestos (si no coincide con ninguno de los siguientes no marcar):' }], L, y, width);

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
    y = write([{ t: text }], box + 8, y, R - box - 8);
    y += 3;
  });

  y += 8;
  doc.setFontSize(11.5);
  font(false);
  doc.text(`En ${v.place} a ${longDate(v.date)}`, L, y);
  stamp(doc, R - 64, y - 7, v.company);

  return doc;
}
