/**
 * El reconocedor de texto confunde letras con números y al revés: lee "NIDs2BE3"
 * donde pone "NT252BE/3". Como el número de pedido sí lo lee bien, basta con buscar
 * la referencia entre las de ese pedido y quedarse con la que más se parezca.
 */

/** Todo lo que el OCR confunde, llevado a una misma forma. */
const canon = (v: string) =>
  v.toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/[OQD]/g, '0')
    .replace(/[ILT]/g, '1')
    .replace(/[S5]/g, '5')
    .replace(/[B8]/g, '8')
    .replace(/[G6]/g, '6')
    .replace(/[Z2]/g, '2');

const distancia = (a: string, b: string) => {
  const fila = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let anterior = fila[0];
    fila[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const temp = fila[j];
      fila[j] = Math.min(fila[j] + 1, fila[j - 1] + 1, anterior + (a[i - 1] === b[j - 1] ? 0 : 1));
      anterior = temp;
    }
  }
  return fila[b.length];
};

export interface Candidata<T> { item: T; distancia: number }

/**
 * La referencia que mejor cuadra entre las candidatas, y si está lo bastante clara.
 * `segura` solo cuando se parece mucho y además le saca ventaja a la siguiente:
 * ante la duda es mejor que lo mire una persona.
 */
export function mejorReferencia<T>(leida: string, candidatas: T[], codigo: (x: T) => string) {
  if (!candidatas.length) return { mejor: null as T | null, segura: false, alternativas: [] as T[] };
  const c = canon(leida);
  const puntuadas = candidatas
    .map((item) => ({ item, d: distancia(c, canon(codigo(item))) }))
    .sort((a, b) => a.d - b.d);
  const [primera, segunda] = puntuadas;
  const largo = Math.max(c.length, canon(codigo(primera.item)).length, 1);
  const segura = primera.d === 0 || (primera.d <= Math.max(1, Math.floor(largo * 0.25)) && (!segunda || segunda.d > primera.d));
  return { mejor: primera.item, segura, alternativas: puntuadas.slice(0, 5).map((x) => x.item) };
}
