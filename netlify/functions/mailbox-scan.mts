import type { Config } from '@netlify/functions';
import { run } from '../lib/mailbox.mts';

// Pasada automática del buzón. La misma revisión se puede lanzar a mano desde
// Envíos, que llama a mailbox-run.

export default async () => {
  try {
    const r = await run();
    console.log(`mailbox-scan: ${r.nuestros} correos nuestros de ${r.leidos}, ${r.documentos} documentos colgados, ${r.pendientes} sin asignar, ${r.propuestas} propuestas.`);
  } catch (e) {
    // Si falla no se marca nada: la siguiente pasada vuelve a mirar los mismos correos.
    console.error('mailbox-scan:', e);
  }
};

// Cada hora, de lunes a viernes, en horario de oficina de Berango (UTC+1).
export const config: Config = { schedule: '5 7-16 * * 1-5' };
