import { longDate, logoDataUrl, makeFlow, shortDate } from './pdfText';

/** Certificado de que la mercancía importada no contiene gases fluorados de efecto invernadero
 *  (Reglamento UE 2024/573). Sigue el modelo que pasa el transitario. */

export interface GasesDeclaration {
  signerName: string;
  signerDni: string;
  invoiceNumber: string;
  invoiceDate: string | null;
  place: string;
  date: string;
}

const COMPANY = 'TECNICAS DE CALENTAMIENTO, S.A';
const ADDRESS = 'Calle Sabino Arana, 62 Bis, 48640 Berango (Vizcaya)';
const NIF = 'ESA48113823';
const RULE = 'DO Serie L R/UE 2024/573 (20-02-2024)';

export async function downloadGasesPdf(v: GasesDeclaration) {
  const doc = await buildGasesPdf(v);
  doc.save(`Gases_fluorados_${v.invoiceNumber || 'TECASA'}.pdf`);
}

export async function buildGasesPdf(v: GasesDeclaration) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const L = 22;
  const R = W - 20;
  const width = R - L;
  const { font, flow } = makeFlow(doc, 6);
  let y = 22;

  // Membrete
  const logo = await logoDataUrl();
  if (logo) doc.addImage(logo, 'JPEG', L, y - 6, 42, 14);
  doc.setFontSize(9.5);
  font(true);
  doc.text(COMPANY, R, y - 2, { align: 'right' });
  font(false);
  doc.setFontSize(9);
  doc.text([ADDRESS, `NIF ${NIF}`], R, y + 2.5, { align: 'right' });
  doc.setLineWidth(0.4).line(L, y + 12, R, y + 12);
  y += 30;

  // Quién suscribe
  doc.setFontSize(11.5);
  y = flow([
    { t: 'El que suscribe, D/Dña. ' },
    { t: v.signerName.toUpperCase(), b: true },
    { t: ' con DNI nº ' },
    { t: v.signerDni, b: true },
    { t: ' en representación de la empresa ' },
    { t: COMPANY, b: true },
    { t: `, ${ADDRESS}, por la presente,` },
  ], L, y, width);

  y += 8;
  doc.setFontSize(13);
  font(true);
  doc.text('CERTIFICA:', L, y);
  doc.setLineWidth(0.3).line(L, y + 1.2, L + doc.getTextWidth('CERTIFICA:'), y + 1.2);
  y += 12;

  doc.setFontSize(11.5);
  y = flow([
    { t: 'Que los productos importados en la fra. nº ' },
    { t: v.invoiceNumber, b: true },
    ...(v.invoiceDate ? [{ t: ' de fecha ' }, { t: shortDate(v.invoiceDate), b: true }] : []),
    { t: ', una vez analizadas sus características y especificaciones ' },
    { t: 'no contienen los gases fluorados de efecto invernadero', b: true },
    { t: ` según ${RULE}` },
  ], L, y, width);

  y += 16;
  font(false);
  doc.text(`En ${v.place} a ${longDate(v.date)}`, L, y);

  y += 14;
  font(true);
  doc.text(COMPANY, L, y);
  y += 30;
  font(false);
  doc.setFontSize(11);
  doc.text(v.signerName, L, y);
  doc.text(`DNI ${v.signerDni}`, L, y + 6);

  return doc;
}
