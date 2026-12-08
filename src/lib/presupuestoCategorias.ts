import { getDb, type Ambito } from './db';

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

const tablas = (a: Ambito) => a
  ? { p: 'personal_presupuesto_categorias', c: 'personal_categorias', g: 'personal_categoria_grupos', u: ` AND user_id = ${Number(a.userId)}`, uc: ` AND c.user_id = ${Number(a.userId)}` }
  : { p: 'presupuesto_categorias', c: 'categorias', g: 'categoria_grupos', u: '', uc: " AND c.tipo = 'gasto'" };

export const mesValido = (anio: unknown, mes: unknown) =>
  Number.isInteger(anio) && Number.isInteger(mes) && (anio as number) >= 2000 && (anio as number) <= 2100 && (mes as number) >= 1 && (mes as number) <= 12;

/** Gasto del mes por categoría (nombre en minúsculas → total) */
function gastadoPorCategoria(a: Ambito, anio: number, mes: number): Map<string, number> {
  const db = getDb();
  const filas = (a
    ? db.prepare('SELECT lower(categoria) AS cat, SUM(importe) AS total FROM personal_gastos_mes WHERE user_id = ? AND anio = ? AND mes = ? GROUP BY lower(categoria)').all(a.userId, anio, mes)
    : db.prepare('SELECT lower(g.categoria) AS cat, SUM(g.importe) AS total FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE m.anio = ? AND m.mes = ? GROUP BY lower(g.categoria)').all(anio, mes)
  ) as { cat: string | null; total: number }[];
  return new Map(filas.map(f => [f.cat ?? '', f.total ?? 0]));
}

/**
 * Gasto medio por categoría de los últimos 6 meses creados antes del mes; si no hay 6, de los últimos 3
 * (o de los que haya). Los meses sin gasto en una categoría cuentan como 0.
 */
function mediasAnteriores(a: Ambito, anio: number, mes: number, cats: { id: number; nombre: string }[]): MediasPresupuesto {
  const db = getDb();
  const previos = (a
    ? db.prepare('SELECT anio, mes FROM personal_meses WHERE user_id = ? AND (anio * 12 + mes) < ? ORDER BY anio DESC, mes DESC LIMIT 6').all(a.userId, anio * 12 + mes)
    : db.prepare('SELECT anio, mes FROM meses WHERE (anio * 12 + mes) < ? ORDER BY anio DESC, mes DESC LIMIT 6').all(anio * 12 + mes)
  ) as { anio: number; mes: number }[];
  const usados = previos.slice(0, previos.length >= 6 ? 6 : Math.min(3, previos.length));
  const n = usados.length;
  if (!n) return { meses: 0, desde: null, hasta: null, porCategoria: {} };
  const totales = new Map<string, number>();
  for (const m of usados) for (const [k, v] of gastadoPorCategoria(a, m.anio, m.mes)) totales.set(k, (totales.get(k) ?? 0) + v);
  const porCategoria: Record<number, number> = {};
  for (const c of cats) {
    const media = (totales.get(c.nombre.toLowerCase()) ?? 0) / n;
    if (media >= 0.005) porCategoria[c.id] = Math.round(media * 100) / 100;
  }
  return { meses: n, desde: usados[n - 1], hasta: usados[0], porCategoria };
}

function mesAnteriorConPresupuesto(a: Ambito, anio: number, mes: number) {
  const t = tablas(a);
  return (getDb().prepare(`SELECT anio, mes FROM ${t.p} WHERE (anio * 12 + mes) < ?${t.u} ORDER BY anio DESC, mes DESC LIMIT 1`)
    .get(anio * 12 + mes) as { anio: number; mes: number } | undefined) ?? null;
}

export function getPresupuestoMes(a: Ambito, anio: number, mes: number): PresupuestoMes {
  const db = getDb();
  const t = tablas(a);
  const grupos = db.prepare(`SELECT id, nombre, color, icono, orden FROM ${t.g} WHERE 1 = 1${t.u} ORDER BY orden, id`).all() as GrupoPresupuesto[];
  const cats = db.prepare(`
    SELECT c.id, c.nombre, c.color, c.icono, c.grupo_id, c.oculta, p.importe
    FROM ${t.c} c LEFT JOIN ${t.p} p ON p.categoria_id = c.id AND p.anio = ? AND p.mes = ?
    WHERE c.transferencia = 0 AND c.ignorar = 0${t.uc}
    ORDER BY c.nombre COLLATE NOCASE, c.id`).all(anio, mes) as Omit<CategoriaPresupuesto, 'gastado'>[];
  const gastado = gastadoPorCategoria(a, anio, mes);

  // Lo que no es de ninguna categoría con presupuesto posible (ni transferencia ni ignorada) va a «Sin categoría»
  const fuera = new Set((db.prepare(`SELECT lower(nombre) AS n FROM ${t.c} c WHERE (c.transferencia = 1 OR c.ignorar = 1)${t.uc}`).all() as { n: string }[]).map(f => f.n));
  const categorias = cats.map(c => {
    const k = c.nombre.toLowerCase();
    const g = gastado.get(k) ?? 0;
    gastado.delete(k);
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
  const db = getDb();
  const t = tablas(a);
  if (!db.prepare(`SELECT 1 FROM ${t.c} c WHERE c.id = ?${t.uc}`).get(categoriaId)) return false;
  if (importe == null) {
    db.prepare(`DELETE FROM ${t.p} WHERE anio = ? AND mes = ? AND categoria_id = ?${t.u}`).run(anio, mes, categoriaId);
  } else if (a) {
    db.prepare(`INSERT INTO ${t.p} (user_id, anio, mes, categoria_id, importe) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, anio, mes, categoria_id) DO UPDATE SET importe = excluded.importe`).run(a.userId, anio, mes, categoriaId, importe);
  } else {
    db.prepare(`INSERT INTO ${t.p} (anio, mes, categoria_id, importe) VALUES (?, ?, ?, ?)
      ON CONFLICT(anio, mes, categoria_id) DO UPDATE SET importe = excluded.importe`).run(anio, mes, categoriaId, importe);
  }
  return true;
}

/**
 * Copia en el mes el presupuesto del último mes anterior que lo tenga, sustituyendo el del mes.
 * Devuelve el mes copiado y cuántas categorías, o null si no hay ninguno anterior.
 */
export function copiarMesAnterior(a: Ambito, anio: number, mes: number): { anio: number; mes: number; categorias: number } | null {
  const db = getDb();
  const t = tablas(a);
  const origen = mesAnteriorConPresupuesto(a, anio, mes);
  if (!origen) return null;
  let n = 0;
  db.transaction(() => {
    db.prepare(`DELETE FROM ${t.p} WHERE anio = ? AND mes = ?${t.u}`).run(anio, mes);
    n = a
      ? db.prepare(`INSERT INTO ${t.p} (user_id, anio, mes, categoria_id, importe) SELECT user_id, ?, ?, categoria_id, importe FROM ${t.p} WHERE anio = ? AND mes = ?${t.u}`)
        .run(anio, mes, origen.anio, origen.mes).changes
      : db.prepare(`INSERT INTO ${t.p} (anio, mes, categoria_id, importe) SELECT ?, ?, categoria_id, importe FROM ${t.p} WHERE anio = ? AND mes = ?`)
        .run(anio, mes, origen.anio, origen.mes).changes;
  })();
  return { ...origen, categorias: n };
}

/**
 * Guarda de una vez el presupuesto de un mes: las categorías elegidas con su importe sustituyen a las que había.
 * Devuelve el error si alguna categoría no es del ámbito.
 */
export function guardarPresupuestoMes(a: Ambito, anio: number, mes: number, items: { categoria_id: number; importe: number }[]): string | null {
  const db = getDb();
  const t = tablas(a);
  for (const it of items) {
    if (!db.prepare(`SELECT 1 FROM ${t.c} c WHERE c.id = ?${t.uc}`).get(it.categoria_id)) return 'Categoría no encontrada';
  }
  db.transaction(() => {
    db.prepare(`DELETE FROM ${t.p} WHERE anio = ? AND mes = ?${t.u}`).run(anio, mes);
    for (const it of items) setPresupuestoCategoria(a, anio, mes, it.categoria_id, it.importe);
  })();
  return null;
}

/** Quita todo el presupuesto de un mes */
export function vaciarPresupuestoMes(a: Ambito, anio: number, mes: number): number {
  const t = tablas(a);
  return getDb().prepare(`DELETE FROM ${t.p} WHERE anio = ? AND mes = ?${t.u}`).run(anio, mes).changes;
}

// ── Copias de seguridad: por nombre de categoría, para que valgan en otra instalación ──

export function exportarPresupuesto(a: Ambito) {
  const t = tablas(a);
  return getDb().prepare(`SELECT p.anio, p.mes, c.nombre AS categoria, p.importe FROM ${t.p} p JOIN ${t.c} c ON c.id = p.categoria_id
    WHERE 1 = 1${a ? ` AND p.user_id = ${Number(a.userId)}` : ''} ORDER BY p.anio, p.mes, c.nombre`).all();
}

/** Importa filas {anio, mes, categoria, importe}; devuelve [importadas, duplicadas] */
export function importarPresupuesto(a: Ambito, filas: unknown[], overwrite: boolean): [number, number] {
  const db = getDb();
  const t = tablas(a);
  let importadas = 0, duplicadas = 0;
  for (const f of filas as Array<Record<string, unknown>>) {
    const anio = Number(f.anio), mes = Number(f.mes), importe = Number(f.importe);
    if (!mesValido(anio, mes) || !Number.isFinite(importe) || typeof f.categoria !== 'string') continue;
    const cat = db.prepare(`SELECT id FROM ${t.c} c WHERE lower(c.nombre) = lower(?)${t.uc}`).get(f.categoria) as { id: number } | undefined;
    if (!cat) continue;
    const ya = db.prepare(`SELECT 1 FROM ${t.p} WHERE anio = ? AND mes = ? AND categoria_id = ?${t.u}`).get(anio, mes, cat.id);
    if (ya) { duplicadas++; if (!overwrite) continue; }
    setPresupuestoCategoria(a, anio, mes, cat.id, importe);
    if (!ya || overwrite) importadas++;
  }
  return [importadas, duplicadas];
}
