export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const fmt = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(Number(n ?? 0));

export const fmtDate = (v: string | null | undefined, locale = 'en-GB') =>
  v ? new Date(v.length === 10 ? v + 'T12:00:00' : v).toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

/** Fecha corta para las tablas: "30 nov", y el año solo cuando no es el de hoy. */
export const fmtShort = (v: string | null | undefined, locale = 'en-GB') => {
  if (!v) return '—';
  const d = new Date(v.length === 10 ? v + 'T12:00:00' : v);
  const mismoAno = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(locale, mismoAno ? { day: '2-digit', month: 'short' } : { day: '2-digit', month: 'short', year: 'numeric' });
};

export const fmtDateTime = (v: string | null | undefined, locale = 'en-GB') =>
  v ? new Date(v).toLocaleString(locale, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

/** SAP trae a veces monedas que no son códigos ISO ("RMB", con espacios…) e Intl revienta con ellas:
 *  si no la entiende, se escribe el número y el código al lado en vez de tirar la pantalla. */
export const money = (v: number | null | undefined, currency = 'EUR', locale = 'en-GB') => {
  if (v === null || v === undefined) return '—';
  const code = String(currency ?? '').trim().toUpperCase();
  const opciones = { minimumFractionDigits: 2, maximumFractionDigits: 4 } as const;
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: code || 'EUR', ...opciones }).format(Number(v));
  } catch {
    return `${new Intl.NumberFormat(locale, opciones).format(Number(v))} ${code}`.trim();
  }
};

export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 86400000);

export const lineKey = (docEntry: number, lineNum: number) => `${docEntry}:${lineNum}`;

export const plural = (n: number, one: string, many = one + 's') => `${fmt(n)} ${n === 1 ? one : many}`;

export const matches = (q: string, ...fields: (string | number | null | undefined)[]) => {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  return fields.some((f) => String(f ?? '').toLowerCase().includes(s));
};

export const ALLOWED_FILES = ['pdf', 'jpg', 'jpeg', 'png'];
export const MAX_FILE = 10 * 1024 * 1024;

export function checkFile(file: File): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_FILES.includes(ext)) return 'Use a PDF, JPG or PNG file.';
  if (file.size > MAX_FILE) return 'The file must be smaller than 10 MB.';
  return null;
}

/** Ready dates up to this many days after TECASA's requested date are accepted without review. */
export const AUTO_ACCEPT_DAYS = 7;
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
/** True when a ready date needs TECASA's approval: more than AUTO_ACCEPT_DAYS after the
 *  requested date. A date in the past needs none — it states what happened, it promises nothing. */
export const needsApproval = (due: string | null | undefined, date: string) =>
  Boolean(due && date > today() && date > addDays(due, AUTO_ACCEPT_DAYS));
