import { makeFlow, stamp } from './pdfText';

/** Declaración de mercancías exentas de controles oficiales en frontera (MAPA · SGASCF).
 *  Documento para la aduana, dos páginas, según el modelo oficial. */

export interface MapaDeclaration {
  company: { name: string; nif: string; address: string; phone?: string | null };
  importer: string;
  customs: string;
  nc: string;
  quantity: string;
  exporter: string;
  container: string;
  dua: string;
  origin: string;
  signerName: string;
  signerRole: string;
  date: string;
}

const MONTHS = ['ENERO', 'FEBRERO', 'MARZO', 'ABRIL', 'MAYO', 'JUNIO', 'JULIO', 'AGOSTO', 'SEPTIEMBRE', 'OCTUBRE', 'NOVIEMBRE', 'DICIEMBRE'];
const upperDate = (iso: string) => {
  const d = new Date(iso + 'T12:00:00');
  return `${d.getDate()} DE ${MONTHS[d.getMonth()]} DE ${d.getFullYear()}`;
};

const REASONS = [
  'No contiene productos destinados al consumo humano o a la industria alimentaria ni materiales destinados a entrar en contacto con los alimentos.',
  'No contiene productos destinados a la alimentación animal.',
  'No se destinan a la fabricación industrial de aceites esenciales o de resinoides.',
  'No contiene biocidas para usos distintos al uso clínico, personal o fitosanitario.',
  'No contienen nicotina o productos derivados de ésta.',
  'No son medicamentos de uso veterinario, productos intermedios y graneles, principios activos o sustancias activas de uso en medicamentos veterinarios cuya importación tiene que ser autorizada por la Agencia Española de Medicamentos y Productos Sanitarios.',
];

const CONTROLS = 'Al mismo tiempo, declara que conoce que la importación de mercancías está sujeta a controles oficiales Reglamento (UE) 2017/625 del Parlamento Europeo y del Consejo, de 15 de marzo de 2017, relativo a los controles y otras actividades realizados para garantizar la aplicación de la legislación sobre alimentos y piensos, y de las normas sobre salud y bienestar de los animales, sanidad vegetal y productos sanitarios y la Orden PJC/756/2024 por la que se delimitan las actuaciones a realizar en los servicios de control oficial en frontera dependientes funcionalmente del Ministerio de Agricultura, Pesca y Alimentación y del Ministerio de Sanidad.';

const NOTE = 'El presente documento se emite única y exclusivamente para efectos de la Administración de Aduanas española reseñada anteriormente, careciendo de cualquier otro valor.';

const FOOTNOTE = 'Sin perjuicio de lo declarado en el presente documento, las partidas vinculadas al mismo podrán ser seleccionadas para la realización de controles oficiales en base a una frecuencia aleatoria, o como resultado de la detección de un riesgo de carácter sanitario.';

export async function downloadMapaPdf(v: MapaDeclaration) {
  const doc = await buildMapaPdf(v);
  doc.save(`Mercancias_exentas_${v.container || v.exporter || 'TECASA'}.pdf`);
}

export async function buildMapaPdf(v: MapaDeclaration) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const L = 18;
  const R = W - 18;
  const width = R - L;
  const { font, flow } = makeFlow(doc, 5.6, 'helvetica');

  /** Cabecera oficial, en las dos páginas. */
  const header = () => {
    const top = 14;
    const h = 24;
    const split = L + 58;
    doc.setLineWidth(0.5);
    doc.rect(L, top, width, h);
    doc.line(split, top, split, top + h);
    doc.line(split, top + h / 2, R, top + h / 2);
    font(true);
    doc.setFontSize(8.5);
    doc.text(['MINISTERIO', 'DE AGRICULTURA,', 'PESCA', 'Y ALIMENTACIÓN'], split - 42, top + 6.5);
    doc.setFontSize(8);
    doc.text(doc.splitTextToSize('DIRECCIÓN GENERAL DE SANIDAD DE LA PRODUCCIÓN AGROALIMENTARIA Y BIENESTAR ANIMAL (DGSPABA)', R - split - 6), split + 3, top + 5);
    doc.text(doc.splitTextToSize('SUBDIRECCION GENERAL DE ACUERDOS SANITARIOS Y CONTROL EN FRONTERA (SGASCF)', R - split - 6), split + 3, top + h / 2 + 5);
  };

  const footer = (page: number) => {
    font(false);
    doc.setFontSize(9);
    doc.text('Bzn-importacion@mapa.es', L, H - 14);
    doc.setFontSize(10);
    doc.text(`Página ${page} de 2`, R, H - 16, { align: 'right' });
  };

  const centered = (text: string, y: number, size: number, bold: boolean, underline = false) => {
    font(bold);
    doc.setFontSize(size);
    doc.text(text, W / 2, y, { align: 'center' });
    if (underline) {
      const w = doc.getTextWidth(text);
      doc.setLineWidth(0.3).line(W / 2 - w / 2, y + 1.2, W / 2 + w / 2, y + 1.2);
    }
  };

  // ---------- Página 1 ----------
  header();
  let y = 48;
  centered('DECLARACION DE MERCANCÍAS EXENTAS DE CONTROLES', y, 13, true, true);
  centered('OFICIALES EN FRONTERA', y + 7, 13, true, true);
  font(true);
  doc.setFontSize(13);
  const titleW = doc.getTextWidth('OFICIALES EN FRONTERA');
  doc.setFontSize(8);
  doc.text('i', W / 2 + titleW / 2 + 1, y + 5.5);
  y += 16;
  centered('DOCUMENTO PARA LA ADUANA', y, 10.5, true, true);
  y += 14;

  doc.setFontSize(10.5);
  y = flow([{ t: 'De:', b: true, u: true }, { t: ` El interesado_${v.importer}` }], L, y, width, false);
  y += 3;
  y = flow([{ t: 'Para:', b: true, u: true }, { t: ` La administración de la ADUANA de ${v.customs}` }], L, y, width, false);
  y += 3;
  y = flow([{ t: 'Asunto:', b: true, u: true }, { t: ' INFORMA que la partida de productos que a continuación se detalla:' }], L, y, width, false);
  y += 4;

  // Cuadro con los datos de la partida
  const rows = [
    ['Naturaleza (Código NC/ Descripción):', v.nc],
    ['Cantidad:', v.quantity],
    ['Importador:', v.importer],
    ['Exportador:', v.exporter],
    ['Nº Contenedor/ Matrícula:', v.container],
    ['DUA / DSDT:', v.dua],
    ['País de origen:', v.origin],
  ];
  const boxTop = y;
  let by = y + 8;
  font(true);
  doc.setFontSize(10.5);
  rows.forEach(([label, value]) => {
    const text = `${label} ${value}`.trim();
    doc.splitTextToSize(text, width - 12).forEach((line: string, i: number) => {
      doc.text(line, L + 6, by + i * 5.2);
    });
    by += 5.2 * doc.splitTextToSize(text, width - 12).length + 5.2;
  });
  doc.setLineWidth(0.5).rect(L, boxTop, width, by - boxTop - 2);
  y = by + 8;

  doc.setFontSize(10.5);
  y = flow([
    { t: `El abajo firmante, en representación de ${v.importer} declara que los productos introducidos/importados y vinculados al presente documento no se encuentran sujetos a control en frontera por los Servicios de Control Oficial en Frontera dependientes del Ministerio de Agricultura, Pesca y Alimentación (MAPA), por todos los siguientes motivos (` },
    { t: 'remisión 02 362', b: true },
    { t: '):' },
  ], L, y, width);
  y += 6;

  REASONS.slice(0, 5).forEach((text) => {
    y = flow([{ t: text, u: true }], L, y, width);
    y += 4;
  });
  footer(1);

  // ---------- Página 2 ----------
  doc.addPage();
  header();
  y = 48;
  doc.setFontSize(10.5);
  y = flow([{ t: REASONS[5], u: true }], L, y, width);
  y += 8;
  y = flow([{ t: CONTROLS, b: true }], L, y, width);
  y += 14;

  centered(`En ${v.customs} a ${upperDate(v.date)}`, y, 10.5, false);
  y += 10;
  centered(`${v.signerName.toUpperCase()}${v.signerRole ? `, ${v.signerRole.toUpperCase()}` : ''}`, y, 12, false);
  y += 6;
  stamp(doc, W / 2 - 32, y, v.company);
  y += 38;

  y = flow([{ t: 'NOTA:', b: true }, { t: ` ${NOTE}` }], L, y, width);
  y += 6;
  doc.setLineWidth(0.3).line(L, y - 2, L + 40, y - 2);
  doc.setFontSize(9);
  font(false);
  doc.text('i', L, y + 3);
  flow([{ t: FOOTNOTE }], L + 2.5, y + 3, width - 2.5);
  footer(2);

  return doc;
}
