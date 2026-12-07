/** Categoría tal como llega del API: con su grupo y si está oculta */
export interface OpcionCategoria { nombre: string; grupo?: string | null; oculta?: number | boolean }

/**
 * Las <option> de un selector de categoría, agrupadas por su grupo (en el orden en que llegan).
 * Las ocultas no salen, salvo la que ya está elegida; con `todas` salen también (filtros).
 */
export default function OpcionesCategoria({ categorias, valor, todas }: { categorias: OpcionCategoria[]; valor?: string | null; todas?: boolean }) {
  const visibles = categorias.filter(c => todas || !c.oculta || c.nombre === valor);
  const bloques: { grupo: string | null; items: OpcionCategoria[] }[] = [];
  for (const c of visibles) {
    const g = c.grupo ?? null;
    const b = bloques.find(x => x.grupo === g);
    if (b) b.items.push(c); else bloques.push({ grupo: g, items: [c] });
  }
  // Una categoría ya apuntada que ya no existe sigue saliendo para no perderla al editar
  const huerfana = valor && !categorias.some(c => c.nombre === valor) ? valor : null;
  const opts = (items: OpcionCategoria[]) => items.map(c => <option key={c.nombre} value={c.nombre}>{c.nombre}</option>);
  const conGrupos = bloques.some(b => b.grupo);
  return (
    <>
      {huerfana && <option value={huerfana}>{huerfana}</option>}
      {conGrupos
        ? bloques.map(b => b.grupo ? <optgroup key={b.grupo} label={b.grupo}>{opts(b.items)}</optgroup> : <optgroup key="sin" label="Sin grupo">{opts(b.items)}</optgroup>)
        : opts(visibles)}
    </>
  );
}
