export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const fmt = (n: number | string | null | undefined) =>
  new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 }).format(Number(n ?? 0));

export const fmtDate = (v: string | null | undefined, locale = 'en-GB') =>
  v ? new Date(v.length === 10 ? v + 'T12:00:00' : v).toLocaleDateString(locale, { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

export const fmtDateTime = (v: string | null | undefined, locale = 'en-GB') =>
  v ? new Date(v).toLocaleString(locale, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export const money = (v: number | null | undefined, currency = 'EUR', locale = 'en-GB') =>
  v === null || v === undefined
    ? '—'
    : new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 4 }).format(Number(v));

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
