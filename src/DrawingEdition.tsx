/** Latest drawing edition from SAP (POR1.U_STEC_EDP). */
export function DrawingEdition({ value, es }: { value?: string | null; es?: boolean }) {
  if (!value) return null;
  return <span className="dwg-ed" title={es ? 'Última edición del plano (SAP)' : 'Latest drawing edition'}>{es ? 'Ed. plano' : 'Drawing ed.'} <b>{value}</b></span>;
}
