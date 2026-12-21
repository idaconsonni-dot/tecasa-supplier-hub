import type { TransportMode } from './types';

/** Cómo viaja la mercancía. Lo pone Jiulong al crear el envío, o TECASA. */
export const MODOS: { key: TransportMode; es: string; en: string; icon: string }[] = [
  { key: 'sea', es: 'Marítimo', en: 'Sea', icon: '🚢' },
  { key: 'air', es: 'Aéreo', en: 'Air', icon: '✈' },
  { key: 'courier', es: 'Courier', en: 'Courier', icon: '📦' },
  { key: 'road', es: 'Carretera', en: 'Road', icon: '🚚' },
];

export const modoTexto = (m: TransportMode | null | undefined, es: boolean) => {
  const x = MODOS.find((k) => k.key === m);
  return x ? (es ? x.es : x.en) : '—';
};
export const modoIcono = (m: TransportMode | null | undefined) => MODOS.find((k) => k.key === m)?.icon ?? '';
