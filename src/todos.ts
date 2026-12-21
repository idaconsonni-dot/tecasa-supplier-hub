import type { TodoDismissal } from './types';

/**
 * Avisos de inicio que se pueden quitar a mano.
 * `firma` resume lo que dice el aviso: si cambia, el aviso vuelve a salir
 * aunque alguien lo hubiera quitado antes.
 */
export interface Quitable {
  key: string;
  firma?: string;
}

export function separarQuitados<T extends Quitable>(items: T[], quitados: TodoDismissal[]) {
  const porClave = new Map(quitados.map((d) => [d.todo_key, d.fingerprint]));
  const visibles = items.filter((x) => porClave.get(x.key) !== (x.firma ?? x.key));
  return { visibles, ocultos: items.length - visibles.length };
}

/** La firma que se guarda al quitar un aviso. */
export const firmaDe = (x: Quitable) => x.firma ?? x.key;
