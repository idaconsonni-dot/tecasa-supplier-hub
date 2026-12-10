import { useState } from 'react';
import { useStore } from './store';
import { ActionButton, useAsk, useToast } from './ui';
import { fmtDateTime } from './utils';

/** Notas de un pedido: las escriben TECASA y Jiulong, y las ven los dos. */
export function OrderNotes({ poNumber, es }: { poNumber: number; es?: boolean }) {
  const store = useStore();
  const toast = useToast();
  const ask = useAsk();
  const [body, setBody] = useState('');
  const [open, setOpen] = useState(false);
  const notes = store.notes.filter((n) => n.sap_po_number === poNumber);
  // TECASA puede borrar cualquier nota; Jiulong solo las suyas.
  const canDelete = (side: 'tecasa' | 'supplier') => !store.readOnly && (store.profile.role === 'internal' || side === 'supplier');

  const remove = async (id: string) => {
    if (!(await ask({ title: es ? '¿Borrar esta nota?' : 'Delete this note?', confirmText: es ? 'Borrar' : 'Delete', cancelText: es ? 'Cancelar' : 'Cancel', danger: true }))) return;
    const r = await store.deleteOrderNote(id);
    if (!r.ok) toast(r.error, 'error');
  };

  const add = async () => {
    if (!body.trim()) return;
    const r = await store.addOrderNote(poNumber, body);
    if (!r.ok) return toast(r.error, 'error');
    setBody('');
    toast(es ? 'Nota guardada. Jiulong también la ve.' : 'Note saved. TECASA can see it too.', 'ok');
  };

  return (
    <section className="notes">
      <h4>
        {es ? 'Notas del pedido' : 'Notes on this order'}
        <small>{es ? 'Las veis los dos, TECASA y Jiulong' : 'Both sides see these: TECASA and Jiulong'}</small>
      </h4>

      {notes.length > 0 && (
        <ul className="note-list">
          {notes.map((n) => (
            <li key={n.id} className={n.author_side === 'tecasa' ? 'from-tecasa' : 'from-supplier'}>
              <div className="note-who">
                <b>{n.author_name || (n.author_side === 'tecasa' ? 'TECASA' : 'Jiulong')}</b>
                <span className="note-side">{n.author_side === 'tecasa' ? 'TECASA' : 'Jiulong'}</span>
                <time>{fmtDateTime(n.created_at, es ? 'es-ES' : 'en-GB')}</time>
                {canDelete(n.author_side) && (
                  <button className="mini-link quiet note-del" onClick={() => remove(n.id)}>{es ? 'Borrar' : 'Delete'}</button>
                )}
              </div>
              <p>{n.body}</p>
            </li>
          ))}
        </ul>
      )}

      {!store.readOnly && (open || notes.length === 0 ? (
        <div className="note-new">
          <textarea
            value={body}
            rows={2}
            autoFocus={open}
            placeholder={es ? 'Escribe aquí lo que haya que recordar de este pedido…' : 'Write anything that should be remembered about this order…'}
            onChange={(e) => setBody(e.target.value)}
          />
          <ActionButton className="btn sm primary" busyText="…" disabled={!body.trim()} onClick={add}>
            {es ? 'Guardar nota' : 'Save note'}
          </ActionButton>
        </div>
      ) : (
        <button className="mini-link" onClick={() => setOpen(true)}>{es ? '+ Añadir una nota' : '+ Add a note'}</button>
      ))}
    </section>
  );
}
