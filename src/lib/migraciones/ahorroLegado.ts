import type Database from 'better-sqlite3';

/**
 * Migraciones de datos de versiones anteriores a la v0.2.2, sobre las tablas antiguas.
 * Solo se usan al traer una base de datos vieja hasta el esquema de la v0.2.2, antes de copiarla al modelo único.
 */

function esMesVencido(mes: number, anio: number): boolean {
  const d = new Date();
  return anio < d.getFullYear() || (anio === d.getFullYear() && mes < d.getMonth() + 1);
}

/**
 * Convierte en aportaciones a huchas los gastos de Hogar que en realidad eran ahorro: los de la
 * categoría «Ahorro» (o la configurada para las filas de ahorro del Previsto) y las filas
 * automáticas «Ahorro mensual», «Objetivos» y «Huchas». Cada banco da nombre a su hucha («Ahorro»
 * si no tiene). Después quita esas categorías de gasto si ya nadie las usa. Devuelve cuántos convirtió.
 */
export function convertirGastosAhorro(db: Database.Database): number {
  const autoCats = (db.prepare("SELECT categoria FROM presupuesto_auto WHERE tipo IN ('ahorro', 'objetivos') AND categoria IS NOT NULL").all() as { categoria: string }[])
    .map(r => r.categoria.toLowerCase());
  const cats = new Set(['ahorro', ...autoCats]);
  const conceptos = new Set(['ahorro mensual', 'objetivos', 'huchas']);
  const gastos = (db.prepare('SELECT id, mes_id, gasto, fecha, importe, categoria, banco, comentario, registro_tipo FROM gastos').all() as
    Array<{ id: number; mes_id: number; gasto: string; fecha: string | null; importe: number; categoria: string | null; banco: string | null; comentario: string | null; registro_tipo: string | null }>)
    .filter(g => !g.registro_tipo && ((g.categoria && cats.has(g.categoria.toLowerCase())) || conceptos.has(g.gasto.trim().toLowerCase())));
  if (!gastos.length) return 0;

  const huchaId = new Map<string, number>();
  const idHucha = (nombre: string) => {
    if (huchaId.has(nombre)) return huchaId.get(nombre)!;
    const ex = db.prepare('SELECT id FROM huchas WHERE nombre = ?').get(nombre) as { id: number } | undefined;
    let id = ex?.id;
    if (id == null) {
      const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM huchas').get() as { m: number };
      id = Number(db.prepare('INSERT INTO huchas (nombre, saldo_inicial, orden) VALUES (?, 0, ?)').run(nombre, m + 1).lastInsertRowid);
    }
    huchaId.set(nombre, id);
    return id;
  };
  const insert = db.prepare('INSERT INTO hucha_movimientos (hucha_id, mes_id, fecha, importe, comentario) VALUES (?, ?, ?, ?, ?)');
  const borrar = db.prepare('DELETE FROM gastos WHERE id = ?');
  for (const g of gastos) {
    const concepto = g.gasto.trim();
    // Las filas automáticas solo traían el texto que generaba la app: no se conserva
    const automatica = conceptos.has(concepto.toLowerCase());
    const comentario = automatica ? null
      : [concepto.toLowerCase() === 'ahorro' ? null : concepto, g.comentario?.trim()].filter(Boolean).join(' · ') || null;
    insert.run(idHucha(g.banco?.trim() || 'Ahorro'), g.mes_id, g.fecha, g.importe, comentario);
    borrar.run(g.id);
  }
  // Las categorías de ahorro dejan de tener sentido como gasto
  for (const c of db.prepare("SELECT id, nombre FROM categorias WHERE tipo = 'gasto'").all() as { id: number; nombre: string }[]) {
    if (!cats.has(c.nombre.toLowerCase())) continue;
    const enUso = db.prepare(`SELECT 1 FROM gastos WHERE categoria = ? UNION ALL SELECT 1 FROM fijos WHERE categoria = ?
      UNION ALL SELECT 1 FROM hogar_recurrentes WHERE categoria = ? LIMIT 1`).get(c.nombre, c.nombre, c.nombre);
    if (!enUso) db.prepare('DELETE FROM categorias WHERE id = ?').run(c.id);
  }
  db.prepare("UPDATE presupuesto_auto SET categoria = NULL WHERE tipo IN ('ahorro', 'objetivos')").run();
  return gastos.length;
}

/** Clave para juntar conceptos casi iguales: sin tildes ni mayúsculas, sin palabras de relleno
 *  y sin la vocal final («Ahorro conjunta» = «Ahorro conjunto», «Fondo INDEX» = «Fondo Index») */
function claveConcepto(s: string): string {
  const relleno = new Set(['ahorro', 'ahorros', 'ahorrar', 'fondo', 'de', 'del', 'para', 'el', 'la', 'los', 'las']);
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/)
    .filter(w => w && !relleno.has(w)).map(w => (w.length > 3 ? w.replace(/[aeo]$/, '') : w)).join(' ');
}

/**
 * Personal: convierte en aportaciones a huchas los gastos de ahorro de un usuario (categoría
 * «Ahorro» o la de sus filas automáticas de ahorro, y las filas «Ahorro mensual» y «Objetivos»).
 * Una hucha por concepto, juntando los casi iguales; los fijos de ahorro pasan al ahorro previsto.
 */
export function convertirGastosAhorroPersonal(userId: number, db: Database.Database): number {
  const autoCats = (db.prepare("SELECT categoria FROM personal_presupuesto_auto WHERE user_id = ? AND tipo IN ('ahorro', 'objetivos') AND categoria IS NOT NULL").all(userId) as { categoria: string }[])
    .map(r => r.categoria.toLowerCase());
  const cats = new Set(['ahorro', ...autoCats]);
  const automaticos = new Set(['ahorro mensual', 'objetivos']);
  const esAhorro = (categoria: string | null, concepto: string) =>
    (categoria != null && cats.has(categoria.toLowerCase())) || automaticos.has(concepto.trim().toLowerCase());
  type GastoAhorro = { id: number; anio: number; mes: number; concepto: string; fecha: string | null; importe: number; categoria: string | null; comentario: string | null; cobrado: number };
  const gastos = (db.prepare('SELECT id, anio, mes, concepto, fecha, importe, categoria, comentario, cobrado FROM personal_gastos_mes WHERE user_id = ? ORDER BY anio, mes, id').all(userId) as GastoAhorro[])
    .filter(g => esAhorro(g.categoria, g.concepto));
  const fijos = (db.prepare('SELECT id, gasto, importe, categoria, comentario FROM personal_gastos_fijos WHERE user_id = ? ORDER BY id').all(userId) as
    Array<{ id: number; gasto: string; importe: number; categoria: string | null; comentario: string | null }>).filter(f => esAhorro(f.categoria, f.gasto));

  // Nombre de cada hucha: el concepto más usado del grupo (a igualdad, el más reciente)
  const grupos = new Map<string, Map<string, number>>();
  for (const c of [...gastos.map(g => g.concepto.trim()), ...fijos.map(f => f.gasto.trim())]) {
    const k = claveConcepto(c);
    const g = grupos.get(k) ?? new Map<string, number>();
    g.set(c, (g.get(c) ?? 0) + 1);
    grupos.set(k, g);
  }
  const ids = new Map<string, number>();
  const idHucha = (concepto: string) => {
    const k = claveConcepto(concepto);
    if (ids.has(k)) return ids.get(k)!;
    const nombre = [...grupos.get(k)!.entries()].reduce((a, b) => (b[1] >= a[1] ? b : a))[0];
    const ex = db.prepare('SELECT id FROM personal_huchas WHERE user_id = ? AND nombre = ?').get(userId, nombre) as { id: number } | undefined;
    let id = ex?.id;
    if (id == null) {
      const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM personal_huchas WHERE user_id = ?').get(userId) as { m: number };
      id = Number(db.prepare('INSERT INTO personal_huchas (user_id, nombre, saldo_inicial, orden) VALUES (?, ?, 0, ?)').run(userId, nombre, m + 1).lastInsertRowid);
    }
    ids.set(k, id);
    return id;
  };

  const mesId = (anio: number, mes: number) => {
    db.prepare('INSERT OR IGNORE INTO personal_meses (user_id, mes, anio) VALUES (?, ?, ?)').run(userId, mes, anio);
    return (db.prepare('SELECT id FROM personal_meses WHERE user_id = ? AND mes = ? AND anio = ?').get(userId, mes, anio) as { id: number }).id;
  };
  const insert = db.prepare('INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, comentario, hecho) VALUES (?, ?, ?, ?, ?, ?)');
  const borrar = db.prepare('DELETE FROM personal_gastos_mes WHERE id = ?');
  for (const g of gastos) {
    const concepto = g.concepto.trim();
    const hucha = idHucha(concepto);
    const nombre = (db.prepare('SELECT nombre FROM personal_huchas WHERE id = ?').get(hucha) as { nombre: string }).nombre;
    // Las filas automáticas solo traían el texto que generaba la app: no se conserva
    const comentario = automaticos.has(concepto.toLowerCase()) ? null
      : [concepto.toLowerCase() === nombre.toLowerCase() ? null : concepto, g.comentario?.trim()].filter(Boolean).join(' · ') || null;
    // En los meses pasados ya está hecha; en el actual o futuros, solo si el cargo ya vino
    const hecho = esMesVencido(g.mes, g.anio) || g.cobrado ? 1 : 0;
    insert.run(hucha, mesId(g.anio, g.mes), g.fecha, g.importe, comentario, hecho);
    borrar.run(g.id);
  }
  const insPrevisto = db.prepare('INSERT INTO personal_ahorro_previsto (hucha_id, concepto, importe, orden) VALUES (?, ?, ?, ?)');
  fijos.forEach((f, i) => {
    insPrevisto.run(idHucha(f.gasto.trim()), f.comentario?.trim() || null, f.importe, i + 1);
    db.prepare('DELETE FROM personal_gastos_fijos WHERE id = ?').run(f.id);
  });

  // Las categorías de ahorro dejan de tener sentido como gasto
  for (const c of db.prepare('SELECT id, nombre FROM personal_categorias WHERE user_id = ?').all(userId) as { id: number; nombre: string }[]) {
    if (!cats.has(c.nombre.toLowerCase())) continue;
    const enUso = db.prepare(`SELECT 1 FROM personal_gastos_mes WHERE user_id = ? AND categoria = ? UNION ALL
      SELECT 1 FROM personal_gastos_fijos WHERE user_id = ? AND categoria = ? UNION ALL
      SELECT 1 FROM personal_suscripciones WHERE user_id = ? AND categoria = ? LIMIT 1`).get(userId, c.nombre, userId, c.nombre, userId, c.nombre);
    if (!enUso) db.prepare('DELETE FROM personal_categorias WHERE id = ?').run(c.id);
  }
  db.prepare("UPDATE personal_presupuesto_auto SET categoria = NULL WHERE user_id = ? AND tipo IN ('ahorro', 'objetivos')").run(userId);
  return gastos.length;
}

/**
 * Los gastos fijos con vencimiento (préstamos, hipoteca…) pasan a ser Recurrentes con fecha de fin,
 * cada uno en su propia línea del Mes. Se usa en la migración y al importar copias anteriores.
 */
export function pasarFijosConVencimientoARecurrentesLegado(db: Database.Database): void {
  // Los fijos guardan el día de cobro («25»); los recurrentes, la fecha de un cobro: se toma enero de este año
  const fechaCobro = (c: string | null) => (c && /^\d{1,2}$/.test(c.trim()) && Number(c) >= 1 && Number(c) <= 31
    ? `${new Date().getFullYear()}-01-${c.trim().padStart(2, '0')}` : c);
  db.transaction(() => {
    const hogar = db.prepare("SELECT * FROM fijos WHERE tipo = 'gasto' AND vencimiento IS NOT NULL AND vencimiento <> ''").all() as
      { id: number; gasto: string; importe: number; categoria: string | null; banco: string | null; cobro: string | null; vencimiento: string; comentario: string | null; registro_tipo: string | null }[];
    const insH = db.prepare("INSERT INTO hogar_recurrentes (nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, registro_tipo, fin, aparte) VALUES (?, ?, ?, 'mensual', NULL, ?, ?, ?, ?, ?, 1)");
    for (const f of hogar) {
      insH.run(f.gasto, f.importe, fechaCobro(f.cobro), f.comentario, f.categoria, f.banco, f.registro_tipo, f.vencimiento.slice(0, 10));
      db.prepare('DELETE FROM fijos WHERE id = ?').run(f.id);
    }
    const personal = db.prepare("SELECT * FROM personal_gastos_fijos WHERE vencimiento IS NOT NULL AND vencimiento <> ''").all() as
      { id: number; user_id: number; gasto: string; importe: number; categoria: string | null; banco: string | null; cobro: string | null; vencimiento: string; comentario: string | null }[];
    const insP = db.prepare("INSERT INTO personal_suscripciones (user_id, nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, fin, aparte) VALUES (?, ?, ?, ?, 'mensual', NULL, ?, ?, ?, ?, 1)");
    for (const f of personal) {
      insP.run(f.user_id, f.gasto, f.importe, fechaCobro(f.cobro), f.comentario, f.categoria, f.banco, f.vencimiento.slice(0, 10));
      db.prepare('DELETE FROM personal_gastos_fijos WHERE id = ?').run(f.id);
    }
  })();
}
