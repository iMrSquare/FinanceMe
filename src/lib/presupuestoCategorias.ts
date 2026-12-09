import { getDb, idAmbito, type Ambito } from './db';

/**
 * Presupuesto por categoría y mes (v0.2.0): lo que se quiere gastar como máximo en cada categoría.
 * Lo gastado sale de los gastos del Mes con esa categoría. Las categorías tratadas como
 * transferencia o ignoradas no entran.
 */

export interface CategoriaPresupuesto {
  id: number; nombre: string; color: string; icono: string | null;
  grupo_id: number | null; oculta: number;
  /** Presupuesto del mes; null si no tiene */
  importe: number | null;
  gastado: number;
}
export interface GrupoPresupuesto { id: number; nombre: string; color: string; icono: string | null; orden: number }
export interface PresupuestoMes {
  anio: number; mes: number;
  grupos: GrupoPresupuesto[];
  categorias: CategoriaPresupuesto[];
  /** Gastos del mes sin categoría (o con una que ya no existe) */
  sinCategoria: number;
  /** El último mes anterior con presupuesto, para «Copiar mes anterior» */
  anterior: { anio: number; mes: number } | null;
  /** Gasto medio por categoría en los meses anteriores, para crear el presupuesto con esos valores */
  medias: MediasPresupuesto;
}
export interface MediasPresupuesto {
  /** Cuántos meses se han usado: 6, o 3 si no hay 6 (o los que haya si son menos); 0 si no hay ninguno */
  meses: number;
  desde: { anio: number; mes: number } | null;
  hasta: { anio: number; mes: number } | null;
  /** id de categoría → gasto medio al mes (solo las que tienen gasto) */
  porCategoria: Record<number, number>;
}

export const mesValido = (anio: unknown, mes: unknown) =>
  Number.isInteger(anio) && Number.isInteger(mes) && (anio as number) >= 2000 && (anio as number) <= 2100 && (mes as number) >= 1 && (mes as number) <= 12;

/** Gasto del mes por categoría (id de categoría → total; 0 = sin categoría) */
function gastadoPorCategoria(a: Ambito, anio: number, mes: number): Map<number, number> {
  const filas = getDb().prepare(`SELECT COALESCE(mv.categoria_id, 0) AS cat, SUM(mv.importe) AS total
    FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
    WHERE mv.ambito_id = ? AND mv.tipo = 'gasto' AND m.anio = ? AND m.mes = ? GROUP BY mv.categoria_id`).all(idAmbito(a), anio, mes) as { cat: number; total: number }[];
  return new Map(filas.map(f => [f.cat, f.total ?? 0]));
}

/**
 * Gasto medio por categoría de los últimos 6 meses creados antes del mes; si no hay 6, de los últimos 3
 * (o de los que haya). Los meses sin gasto en una categoría cuentan como 0.
 */
function mediasAnteriores(a: Ambito, anio: number, mes: number, cats: { id: number; nombre: string }[]): MediasPresupuesto {
  const previos = getDb().prepare('SELECT anio, mes FROM meses WHERE ambito_id = ? AND (anio * 12 + mes) < ? ORDER BY anio DESC, mes DESC LIMIT 6')
    .all(idAmbito(a), anio * 12 + mes) as { anio: number; mes: number }[];
  const usados = previos.slice(0, previos.length >= 6 ? 6 : Math.min(3, previos.length));
  const n = usados.length;
  if (!n) return { meses: 0, desde: null, hasta: null, porCategoria: {} };
  const totales = new Map<number, number>();
  for (const m of usados) for (const [k, v] of gastadoPorCategoria(a, m.anio, m.mes)) totales.set(k, (totales.get(k) ?? 0) + v);
  const porCategoria: Record<number, number> = {};
  for (const c of cats) {
    const media = (totales.get(c.id) ?? 0) / n;
    if (media >= 0.005) porCategoria[c.id] = Math.round(media * 100) / 100;
  }
  return { meses: n, desde: usados[n - 1], hasta: usados[0], porCategoria };
}

function mesAnteriorConPresupuesto(a: Ambito, anio: number, mes: number) {
  return (getDb().prepare('SELECT anio, mes FROM presupuestos WHERE ambito_id = ? AND (anio * 12 + mes) < ? ORDER BY anio DESC, mes DESC LIMIT 1')
    .get(idAmbito(a), anio * 12 + mes) as { anio: number; mes: number } | undefined) ?? null;
}

const categoriaDelAmbito = (a: Ambito, id: number) => !!getDb().prepare('SELECT 1 FROM categorias WHERE id = ? AND ambito_id = ?').get(id, idAmbito(a));

export function getPresupuestoMes(a: Ambito, anio: number, mes: number): PresupuestoMes {
  const db = getDb();
  const amb = idAmbito(a);
  const grupos = db.prepare('SELECT id, nombre, color, icono, orden FROM grupos WHERE ambito_id = ? ORDER BY orden, id').all(amb) as GrupoPresupuesto[];
  const cats = db.prepare(`
    SELECT c.id, c.nombre, c.color, c.icono, c.grupo_id, c.oculta, p.importe
    FROM categorias c LEFT JOIN presupuestos p ON p.categoria_id = c.id AND p.anio = ? AND p.mes = ?
    WHERE c.ambito_id = ? AND c.transferencia = 0 AND c.ignorar = 0
    ORDER BY c.nombre COLLATE NOCASE, c.id`).all(anio, mes, amb) as Omit<CategoriaPresupuesto, 'gastado'>[];
  const gastado = gastadoPorCategoria(a, anio, mes);

  // Lo que no es de ninguna categoría con presupuesto posible (ni transferencia ni ignorada) va a «Sin categoría»
  const fuera = new Set((db.prepare('SELECT id FROM categorias WHERE ambito_id = ? AND (transferencia = 1 OR ignorar = 1)').all(amb) as { id: number }[]).map(f => f.id));
  const categorias = cats.map(c => {
    const g = gastado.get(c.id) ?? 0;
    gastado.delete(c.id);
    return { ...c, gastado: g };
  })
    // Las ocultas solo salen si tienen presupuesto o gasto ese mes
    .filter(c => !c.oculta || c.importe != null || Math.abs(c.gastado) >= 0.005);
  let sinCategoria = 0;
  for (const [k, v] of gastado) if (!fuera.has(k)) sinCategoria += v;

  return { anio, mes, grupos, categorias, sinCategoria, anterior: mesAnteriorConPresupuesto(a, anio, mes), medias: mediasAnteriores(a, anio, mes, cats) };
}

/** Pone (o quita, con null) el presupuesto de una categoría en un mes. Devuelve false si la categoría no es del ámbito. */
export function setPresupuestoCategoria(a: Ambito, anio: number, mes: number, categoriaId: number, importe: number | null): boolean {
  if (!categoriaDelAmbito(a, categoriaId)) return false;
  const db = getDb();
  const amb = idAmbito(a);
  if (importe == null) db.prepare('DELETE FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ? AND categoria_id = ?').run(amb, anio, mes, categoriaId);
  else db.prepare(`INSERT INTO presupuestos (ambito_id, anio, mes, categoria_id, importe) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(ambito_id, anio, mes, categoria_id) DO UPDATE SET importe = excluded.importe`).run(amb, anio, mes, categoriaId, importe);
  return true;
}

/**
 * Copia en el mes el presupuesto del último mes anterior que lo tenga, sustituyendo el del mes.
 * Devuelve el mes copiado y cuántas categorías, o null si no hay ninguno anterior.
 */
export function copiarMesAnterior(a: Ambito, anio: number, mes: number): { anio: number; mes: number; categorias: number } | null {
  const db = getDb();
  const amb = idAmbito(a);
  const origen = mesAnteriorConPresupuesto(a, anio, mes);
  if (!origen) return null;
  let n = 0;
  db.transaction(() => {
    db.prepare('DELETE FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ?').run(amb, anio, mes);
    n = db.prepare('INSERT INTO presupuestos (ambito_id, anio, mes, categoria_id, importe) SELECT ambito_id, ?, ?, categoria_id, importe FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ?')
      .run(anio, mes, amb, origen.anio, origen.mes).changes;
  })();
  return { ...origen, categorias: n };
}

/**
 * Guarda de una vez el presupuesto de un mes: las categorías elegidas con su importe sustituyen a las que había.
 * Devuelve el error si alguna categoría no es del ámbito.
 */
export function guardarPresupuestoMes(a: Ambito, anio: number, mes: number, items: { categoria_id: number; importe: number }[]): string | null {
  for (const it of items) if (!categoriaDelAmbito(a, it.categoria_id)) return 'Categoría no encontrada';
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ?').run(idAmbito(a), anio, mes);
    for (const it of items) setPresupuestoCategoria(a, anio, mes, it.categoria_id, it.importe);
  })();
  return null;
}

/** Quita todo el presupuesto de un mes */
export function vaciarPresupuestoMes(a: Ambito, anio: number, mes: number): number {
  return getDb().prepare('DELETE FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ?').run(idAmbito(a), anio, mes).changes;
}

// ── Copias de seguridad: por nombre de categoría, para que valgan en otra instalación ──

export function exportarPresupuesto(a: Ambito) {
  return getDb().prepare(`SELECT p.anio, p.mes, c.nombre AS categoria, p.importe FROM presupuestos p JOIN categorias c ON c.id = p.categoria_id
    WHERE p.ambito_id = ? ORDER BY p.anio, p.mes, c.nombre`).all(idAmbito(a));
}

/** Importa filas {anio, mes, categoria, importe}; devuelve [importadas, duplicadas] */
export function importarPresupuesto(a: Ambito, filas: unknown[], overwrite: boolean): [number, number] {
  const db = getDb();
  const amb = idAmbito(a);
  let importadas = 0, duplicadas = 0;
  for (const f of filas as Array<Record<string, unknown>>) {
    const anio = Number(f.anio), mes = Number(f.mes), importe = Number(f.importe);
    if (!mesValido(anio, mes) || !Number.isFinite(importe) || typeof f.categoria !== 'string') continue;
    const cat = db.prepare('SELECT id FROM categorias WHERE ambito_id = ? AND lower(nombre) = lower(?)').get(amb, f.categoria) as { id: number } | undefined;
    if (!cat) continue;
    const ya = db.prepare('SELECT 1 FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ? AND categoria_id = ?').get(amb, anio, mes, cat.id);
    if (ya) { duplicadas++; if (!overwrite) continue; }
    setPresupuestoCategoria(a, anio, mes, cat.id, importe);
    if (!ya || overwrite) importadas++;
  }
  return [importadas, duplicadas];
}
