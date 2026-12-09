import type Database from 'better-sqlite3';

/**
 * Copia congelada del cálculo de v0.2.2 sobre las tablas antiguas: saldos de cuentas y huchas y totales de cada mes.
 * Es la referencia «antes» de la migración al modelo único. No se usa en ningún otro sitio y no debe cambiar:
 * si cambia, la verificación deja de comparar con lo que la app enseñaba de verdad.
 *
 * Se ejecuta antes de renombrar `meses` y `categorias`, así que usa los nombres antiguos.
 */

export interface SaldoRef { actual: number; proyectado: number }
export interface TotalesMesRef { ingresos: number; gastos: number; ahorro: number }
export interface FotoLegado {
  /** 'personal:<userId>' | 'hogar' → nombre de cuenta → saldos */
  cuentas: Map<string, Map<string, SaldoRef>>;
  /** ámbito → nombre de hucha → saldo (solo lo hecho) */
  huchas: Map<string, Map<string, number>>;
  /** ámbito → 'AAAA-MM' → totales */
  meses: Map<string, Map<string, TotalesMesRef>>;
}

const pad = (n: number) => String(n).padStart(2, '0');
const r2 = (n: number) => Math.round(n * 100) / 100;
const claveMes = (anio: number, mes: number) => anio * 100 + mes;

interface Cuenta { id: number; nombre: string; saldo_inicial: number; fecha_saldo: string | null; principal: number }
interface Mov { fecha: string; importe: number; realizado: boolean }

/** El mismo cálculo que movimientosPorCuenta() de cuentas.ts en v0.2.2 */
function saldosAmbito(db: Database.Database, userId: number | null, hoy: Date): Map<string, SaldoRef> {
  const a = userId != null;
  const cuentas = (a
    ? db.prepare('SELECT id, nombre, saldo_inicial, fecha_saldo, principal FROM personal_bancos WHERE user_id = ?').all(userId)
    : db.prepare("SELECT id, nombre, saldo_inicial, fecha_saldo, principal FROM categorias WHERE tipo = 'prestamo'").all()) as Cuenta[];
  const porNombre = new Map(cuentas.map(c => [c.nombre, c]));
  const porId = new Map(cuentas.map(c => [c.id, c]));
  const principal = cuentas.find(c => c.principal)?.id ?? null;
  const out = new Map<number, Mov[]>(cuentas.map(c => [c.id, []]));
  const mesActual = claveMes(hoy.getFullYear(), hoy.getMonth() + 1);
  const hoyIso = `${hoy.getFullYear()}-${pad(hoy.getMonth() + 1)}-${pad(hoy.getDate())}`;
  const add = (cuentaId: number, m: Mov) => {
    const c = porId.get(cuentaId);
    if (!c) return;
    if (c.fecha_saldo && m.fecha < c.fecha_saldo) return;
    out.get(cuentaId)!.push(m);
  };
  const fechaDe = (fecha: string | null, anio: number, mes: number) => fecha?.slice(0, 10) || `${anio}-${pad(mes)}-01`;

  type FG = { anio: number; mes: number; importe: number; banco: string; fecha: string | null; cobrado: number };
  const gastos = (a
    ? db.prepare('SELECT anio, mes, importe, banco, fecha, cobrado FROM personal_gastos_mes WHERE user_id = ? AND banco IS NOT NULL').all(userId)
    : [
      ...db.prepare('SELECT m.anio, m.mes, g.importe, g.banco, g.fecha, g.cobrado FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE g.banco IS NOT NULL').all(),
      ...db.prepare('SELECT m.anio, m.mes, p.importe, p.banco, p.fecha, 0 AS cobrado FROM prestamos p JOIN meses m ON m.id = p.mes_id WHERE p.banco IS NOT NULL').all(),
    ]) as FG[];
  for (const g of gastos) {
    const c = porNombre.get(g.banco);
    if (!c) continue;
    add(c.id, { fecha: fechaDe(g.fecha, g.anio, g.mes), importe: -g.importe, realizado: claveMes(g.anio, g.mes) < mesActual || !!g.cobrado });
  }

  type FI = { anio: number; mes: number; importe: number; banco: string | null; fecha: string | null };
  const ingresos = (a
    ? db.prepare('SELECT anio, mes, importe, banco, fecha FROM personal_ingresos_mes WHERE user_id = ? AND banco IS NOT NULL').all(userId)
    : db.prepare('SELECT m.anio, m.mes, i.aportacion AS importe, i.banco, i.fecha FROM ingresos i JOIN meses m ON m.id = i.mes_id').all()) as FI[];
  for (const i of ingresos) {
    const cuentaId = (i.banco ? porNombre.get(i.banco)?.id : undefined) ?? (a ? undefined : principal);
    if (cuentaId == null) continue;
    const k = claveMes(i.anio, i.mes);
    add(cuentaId, {
      fecha: fechaDe(i.fecha, i.anio, i.mes), importe: i.importe,
      realizado: k < mesActual || (k === mesActual && (!i.fecha || i.fecha.slice(0, 10) <= hoyIso)),
    });
  }

  const transf = (a
    ? db.prepare('SELECT fecha, origen_id, destino_id, importe FROM personal_transferencias WHERE user_id = ?').all(userId)
    : db.prepare('SELECT fecha, origen_id, destino_id, importe FROM transferencias').all()) as { fecha: string; origen_id: number; destino_id: number; importe: number }[];
  for (const t of transf) {
    const realizado = t.fecha.slice(0, 10) <= hoyIso;
    add(t.origen_id, { fecha: t.fecha.slice(0, 10), importe: -t.importe, realizado });
    add(t.destino_id, { fecha: t.fecha.slice(0, 10), importe: t.importe, realizado });
  }

  const tH = a ? { mv: 'personal_hucha_movimientos', h: 'personal_huchas', m: 'personal_meses' } : { mv: 'hucha_movimientos', h: 'huchas', m: 'meses' };
  const movs = db.prepare(`
    SELECT mv.fecha, mv.importe, mv.hecho, mv.cuenta_id, h.cuenta_id AS hucha_cuenta, m.anio, m.mes
    FROM ${tH.mv} mv JOIN ${tH.h} h ON h.id = mv.hucha_id JOIN ${tH.m} m ON m.id = mv.mes_id
    WHERE h.cuenta_id IS NOT NULL${a ? ' AND h.user_id = ?' : ''}`).all(...(a ? [userId] : [])) as
    { fecha: string | null; importe: number; hecho: number; cuenta_id: number | null; hucha_cuenta: number; anio: number; mes: number }[];
  for (const mv of movs) {
    const origen = mv.cuenta_id ?? principal;
    if (origen == null || origen === mv.hucha_cuenta) continue;
    const fecha = fechaDe(mv.fecha, mv.anio, mv.mes);
    add(origen, { fecha, importe: -mv.importe, realizado: !!mv.hecho });
    add(mv.hucha_cuenta, { fecha, importe: mv.importe, realizado: !!mv.hecho });
  }

  return new Map(cuentas.map(c => {
    const lista = out.get(c.id) ?? [];
    return [c.nombre, {
      actual: r2(c.saldo_inicial + lista.filter(m => m.realizado).reduce((s, m) => s + m.importe, 0)),
      proyectado: r2(c.saldo_inicial + lista.reduce((s, m) => s + m.importe, 0)),
    }];
  }));
}

function huchasAmbito(db: Database.Database, userId: number | null): Map<string, number> {
  const filas = (userId != null
    ? db.prepare(`SELECT h.nombre, h.saldo_inicial + COALESCE((SELECT SUM(importe) FROM personal_hucha_movimientos WHERE hucha_id = h.id AND hecho = 1), 0) AS saldo
        FROM personal_huchas h WHERE h.user_id = ?`).all(userId)
    : db.prepare(`SELECT h.nombre, h.saldo_inicial + COALESCE((SELECT SUM(importe) FROM hucha_movimientos WHERE hucha_id = h.id AND hecho = 1), 0) AS saldo
        FROM huchas h`).all()) as { nombre: string; saldo: number }[];
  return new Map(filas.map(f => [f.nombre, r2(f.saldo)]));
}

/** Totales de cada mes creado: los de getPersonalEvolucion() y getBalanceHistory() en v0.2.2 */
function mesesAmbito(db: Database.Database, userId: number | null): Map<string, TotalesMesRef> {
  const filas = (userId != null
    ? db.prepare(`SELECT m.anio, m.mes,
        COALESCE((SELECT SUM(importe) FROM personal_ingresos_mes WHERE user_id = m.user_id AND anio = m.anio AND mes = m.mes), 0) AS ingresos,
        COALESCE((SELECT SUM(importe) FROM personal_gastos_mes WHERE user_id = m.user_id AND anio = m.anio AND mes = m.mes), 0) AS gastos,
        COALESCE((SELECT SUM(importe) FROM personal_hucha_movimientos WHERE mes_id = m.id), 0) AS ahorro
      FROM personal_meses m WHERE m.user_id = ?`).all(userId)
    : db.prepare(`SELECT m.anio, m.mes,
        COALESCE((SELECT SUM(aportacion) FROM ingresos WHERE mes_id = m.id), 0) AS ingresos,
        COALESCE((SELECT SUM(importe) FROM gastos WHERE mes_id = m.id), 0) + COALESCE((SELECT SUM(importe) FROM prestamos WHERE mes_id = m.id), 0) AS gastos,
        COALESCE((SELECT SUM(importe) FROM hucha_movimientos WHERE mes_id = m.id), 0) AS ahorro
      FROM meses m`).all()) as { anio: number; mes: number; ingresos: number; gastos: number; ahorro: number }[];
  const out = new Map<string, TotalesMesRef>();
  for (const f of filas) out.set(`${f.anio}-${pad(f.mes)}`, { ingresos: r2(f.ingresos), gastos: r2(f.gastos), ahorro: r2(f.ahorro) });
  // Las líneas de Personal de un mes que no está creado también salen en el Resumen
  if (userId != null) {
    const sueltos = db.prepare(`SELECT anio, mes, SUM(i) AS ingresos, SUM(g) AS gastos FROM (
        SELECT anio, mes, importe AS i, 0 AS g FROM personal_ingresos_mes WHERE user_id = ?
        UNION ALL SELECT anio, mes, 0, importe FROM personal_gastos_mes WHERE user_id = ?
      ) GROUP BY anio, mes`).all(userId, userId) as { anio: number; mes: number; ingresos: number; gastos: number }[];
    for (const s of sueltos) {
      const k = `${s.anio}-${pad(s.mes)}`;
      if (!out.has(k)) out.set(k, { ingresos: r2(s.ingresos), gastos: r2(s.gastos), ahorro: 0 });
    }
  }
  return out;
}

/** Usuarios con algo en las tablas personal_* */
export function usuariosConPersonal(db: Database.Database): number[] {
  const tablas = ['personal_bancos', 'personal_categorias', 'personal_meses', 'personal_gastos_mes', 'personal_ingresos_mes', 'personal_huchas',
    'personal_gastos_fijos', 'personal_ingresos_fijos', 'personal_suscripciones', 'personal_transferencias', 'personal_categoria_grupos'];
  const ids = new Set<number>();
  for (const t of tablas) {
    for (const r of db.prepare(`SELECT DISTINCT user_id FROM ${t} WHERE user_id IN (SELECT id FROM users)`).all() as { user_id: number }[]) ids.add(r.user_id);
  }
  return [...ids].sort((x, y) => x - y);
}

export function fotoLegado(db: Database.Database, hoy: Date = new Date()): FotoLegado {
  const foto: FotoLegado = { cuentas: new Map(), huchas: new Map(), meses: new Map() };
  const ambitos: [string, number | null][] = [['hogar', null], ...usuariosConPersonal(db).map(u => [`personal:${u}`, u] as [string, number])];
  for (const [k, u] of ambitos) {
    foto.cuentas.set(k, saldosAmbito(db, u, hoy));
    foto.huchas.set(k, huchasAmbito(db, u));
    foto.meses.set(k, mesesAmbito(db, u));
  }
  return foto;
}
