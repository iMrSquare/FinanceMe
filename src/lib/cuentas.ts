import { getDb, getPersonalBancos, getPersonalBanco, type PersonalBanco } from './db';

/**
 * Cuentas de Personal: el saldo sale del saldo inicial y de todo lo que pasa por la cuenta desde
 * esa fecha: los gastos e ingresos del Mes con su nombre, las transferencias entre cuentas propias
 * y las aportaciones o retiradas de huchas que están en otra cuenta.
 */

export type TipoMovCuenta = 'gasto' | 'ingreso' | 'transferencia' | 'hucha';

export interface MovimientoCuenta {
  /** Único en la lista: tipo + id (+ lado en las huchas) */
  clave: string;
  tipo: TipoMovCuenta;
  id: number;
  /** Fecha para ordenar: la suya o, si no tiene, el día 1 de su mes */
  fecha: string;
  /** false si la fecha es la del mes porque no tiene una propia */
  conFecha: boolean;
  anio: number;
  mes: number;
  concepto: string;
  categoria: string | null;
  /** Otra cuenta (transferencia) o hucha (aportación/retirada) */
  contraparte: string | null;
  /** Con signo: positivo entra, negativo sale */
  importe: number;
  /** Ya ha pasado por el banco; si no, solo cuenta en el saldo proyectado */
  realizado: boolean;
  /** Saldo tras este movimiento (contando también los pendientes anteriores) */
  saldo: number;
  comentario: string | null;
}

export interface ResumenCuenta extends PersonalBanco {
  saldo_actual: number;
  saldo_proyectado: number;
  movimientos: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
const claveMes = (anio: number, mes: number) => anio * 100 + mes;

/** Todos los movimientos de las cuentas del usuario, sin saldo (por cuenta) */
function movimientosPorCuenta(userId: number, cuentas: PersonalBanco[]): Map<number, Omit<MovimientoCuenta, 'saldo'>[]> {
  const db = getDb();
  const porNombre = new Map(cuentas.map(c => [c.nombre, c]));
  const porId = new Map(cuentas.map(c => [c.id, c]));
  const out = new Map<number, Omit<MovimientoCuenta, 'saldo'>[]>(cuentas.map(c => [c.id, []]));
  const d = new Date();
  const mesActual = claveMes(d.getFullYear(), d.getMonth() + 1);
  const hoyIso = hoy();
  const add = (cuentaId: number, m: Omit<MovimientoCuenta, 'saldo'>) => {
    const c = porId.get(cuentaId);
    if (!c) return;
    if (c.fecha_saldo && m.fecha < c.fecha_saldo) return;
    out.get(cuentaId)!.push(m);
  };
  const fechaDe = (fecha: string | null, anio: number, mes: number) => fecha?.slice(0, 10) || `${anio}-${pad(mes)}-01`;

  const gastos = db.prepare('SELECT id, anio, mes, concepto, importe, categoria, banco, fecha, comentario, cobrado FROM personal_gastos_mes WHERE user_id = ? AND banco IS NOT NULL')
    .all(userId) as { id: number; anio: number; mes: number; concepto: string; importe: number; categoria: string | null; banco: string; fecha: string | null; comentario: string | null; cobrado: number }[];
  for (const g of gastos) {
    const c = porNombre.get(g.banco);
    if (!c) continue;
    const k = claveMes(g.anio, g.mes);
    add(c.id, {
      clave: `g${g.id}`, tipo: 'gasto', id: g.id, fecha: fechaDe(g.fecha, g.anio, g.mes), conFecha: !!g.fecha, anio: g.anio, mes: g.mes,
      concepto: g.concepto, categoria: g.categoria, contraparte: null, importe: -g.importe,
      realizado: k < mesActual || !!g.cobrado, comentario: g.comentario,
    });
  }

  const ingresos = db.prepare('SELECT id, anio, mes, concepto, importe, banco, fecha, comentario FROM personal_ingresos_mes WHERE user_id = ? AND banco IS NOT NULL')
    .all(userId) as { id: number; anio: number; mes: number; concepto: string; importe: number; banco: string; fecha: string | null; comentario: string | null }[];
  for (const i of ingresos) {
    const c = porNombre.get(i.banco);
    if (!c) continue;
    const k = claveMes(i.anio, i.mes);
    add(c.id, {
      clave: `i${i.id}`, tipo: 'ingreso', id: i.id, fecha: fechaDe(i.fecha, i.anio, i.mes), conFecha: !!i.fecha, anio: i.anio, mes: i.mes,
      concepto: i.concepto, categoria: null, contraparte: null, importe: i.importe,
      // Sin fecha, un ingreso del mes en curso se da por cobrado
      realizado: k < mesActual || (k === mesActual && (!i.fecha || i.fecha.slice(0, 10) <= hoyIso)), comentario: i.comentario,
    });
  }

  const transf = db.prepare('SELECT * FROM personal_transferencias WHERE user_id = ?')
    .all(userId) as { id: number; fecha: string; origen_id: number; destino_id: number; importe: number; concepto: string | null; comentario: string | null }[];
  for (const t of transf) {
    const [anio, mes] = t.fecha.split('-').map(Number);
    const base = { tipo: 'transferencia' as const, id: t.id, fecha: t.fecha.slice(0, 10), conFecha: true, anio, mes, categoria: null, realizado: t.fecha.slice(0, 10) <= hoyIso, comentario: t.comentario };
    const o = porId.get(t.origen_id), dst = porId.get(t.destino_id);
    add(t.origen_id, { ...base, clave: `t${t.id}o`, concepto: t.concepto || `Transferencia a ${dst?.nombre ?? '—'}`, contraparte: dst?.nombre ?? null, importe: -t.importe });
    add(t.destino_id, { ...base, clave: `t${t.id}d`, concepto: t.concepto || `Transferencia de ${o?.nombre ?? '—'}`, contraparte: o?.nombre ?? null, importe: t.importe });
  }

  // Huchas que están en una cuenta: aportar desde otra (la principal por defecto) mueve el dinero entre las dos
  const principal = cuentas.find(c => c.principal)?.id ?? null;
  const movs = db.prepare(`
    SELECT mv.id, mv.fecha, mv.importe, mv.comentario, mv.hecho, mv.cuenta_id, h.cuenta_id AS hucha_cuenta, h.nombre AS hucha, m.anio, m.mes
    FROM personal_hucha_movimientos mv JOIN personal_huchas h ON h.id = mv.hucha_id JOIN personal_meses m ON m.id = mv.mes_id
    WHERE h.user_id = ? AND h.cuenta_id IS NOT NULL`).all(userId) as
    { id: number; fecha: string | null; importe: number; comentario: string | null; hecho: number; cuenta_id: number | null; hucha_cuenta: number; hucha: string; anio: number; mes: number }[];
  for (const mv of movs) {
    const origen = mv.cuenta_id ?? principal;
    if (origen == null || origen === mv.hucha_cuenta) continue;
    const base = {
      tipo: 'hucha' as const, id: mv.id, fecha: fechaDe(mv.fecha, mv.anio, mv.mes), conFecha: !!mv.fecha, anio: mv.anio, mes: mv.mes,
      categoria: null, contraparte: mv.hucha, realizado: !!mv.hecho, comentario: mv.comentario,
    };
    const verbo = mv.importe >= 0 ? 'Aportación a' : 'Retirada de';
    add(origen, { ...base, clave: `h${mv.id}o`, concepto: `${verbo} ${mv.hucha}`, importe: -mv.importe });
    add(mv.hucha_cuenta, { ...base, clave: `h${mv.id}d`, concepto: `${verbo} ${mv.hucha}`, importe: mv.importe });
  }

  for (const lista of out.values()) {
    // Por fecha; el mismo día, primero lo que entra
    lista.sort((a, b) => a.fecha.localeCompare(b.fecha) || (b.importe > 0 ? 1 : 0) - (a.importe > 0 ? 1 : 0) || a.clave.localeCompare(b.clave));
  }
  return out;
}

const redondea = (n: number) => Math.round(n * 100) / 100;

export function getResumenCuentas(userId: number): ResumenCuenta[] {
  const cuentas = getPersonalBancos(userId);
  const movs = movimientosPorCuenta(userId, cuentas);
  return cuentas.map(c => {
    const lista = movs.get(c.id) ?? [];
    return {
      ...c,
      saldo_actual: redondea(c.saldo_inicial + lista.filter(m => m.realizado).reduce((s, m) => s + m.importe, 0)),
      saldo_proyectado: redondea(c.saldo_inicial + lista.reduce((s, m) => s + m.importe, 0)),
      movimientos: lista.length,
    };
  });
}

/** Movimientos de una cuenta, del más antiguo al más reciente, con el saldo tras cada uno */
export function getCuentaDetalle(userId: number, cuentaId: number): { cuenta: ResumenCuenta; movimientos: MovimientoCuenta[] } | null {
  const cuenta = getResumenCuentas(userId).find(c => c.id === cuentaId);
  if (!cuenta) return null;
  const lista = movimientosPorCuenta(userId, getPersonalBancos(userId)).get(cuentaId) ?? [];
  let saldo = cuenta.saldo_inicial;
  const movimientos = lista.map(m => { saldo += m.importe; return { ...m, saldo: redondea(saldo) }; });
  return { cuenta, movimientos };
}

/** Gastos e ingresos que no están en ninguna cuenta (sin banco o con uno que ya no existe) */
export function getSinCuenta(userId: number): { gastos: number; ingresos: number } {
  const db = getDb();
  const q = (t: string) => (db.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE user_id = ? AND (banco IS NULL OR banco NOT IN (SELECT nombre FROM personal_bancos WHERE user_id = ?))`)
    .get(userId, userId) as { n: number }).n;
  return { gastos: q('personal_gastos_mes'), ingresos: q('personal_ingresos_mes') };
}

/** Pone en la cuenta los gastos o ingresos sin cuenta */
export function asignarSinCuenta(userId: number, cuentaId: number, que: 'gastos' | 'ingresos'): number {
  const c = getPersonalBanco(cuentaId, userId);
  if (!c) return 0;
  const t = que === 'gastos' ? 'personal_gastos_mes' : 'personal_ingresos_mes';
  return getDb().prepare(`UPDATE ${t} SET banco = ? WHERE user_id = ? AND (banco IS NULL OR banco NOT IN (SELECT nombre FROM personal_bancos WHERE user_id = ?))`)
    .run(c.nombre, userId, userId).changes;
}

// ── Transferencias entre cuentas propias ─────────────────────────────────

export interface Transferencia {
  id: number; fecha: string; origen_id: number; destino_id: number; importe: number; concepto: string | null; comentario: string | null;
}
export interface DatosTransferencia { fecha: string; origen_id: number; destino_id: number; importe: number; concepto: string | null; comentario: string | null }

/** Comprueba los datos; devuelve el error o null */
export function validarTransferencia(userId: number, d: DatosTransferencia): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) return 'Pon la fecha';
  if (!(d.importe > 0)) return 'El importe tiene que ser mayor que 0';
  if (d.origen_id === d.destino_id) return 'Elige dos cuentas distintas';
  if (!getPersonalBanco(d.origen_id, userId) || !getPersonalBanco(d.destino_id, userId)) return 'Cuenta no encontrada';
  return null;
}
export function getTransferencia(id: number, userId: number): Transferencia | undefined {
  return getDb().prepare('SELECT id, fecha, origen_id, destino_id, importe, concepto, comentario FROM personal_transferencias WHERE id = ? AND user_id = ?').get(id, userId) as Transferencia | undefined;
}
export function createTransferencia(userId: number, d: DatosTransferencia): number {
  return Number(getDb().prepare('INSERT INTO personal_transferencias (user_id, fecha, origen_id, destino_id, importe, concepto, comentario) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(userId, d.fecha, d.origen_id, d.destino_id, d.importe, d.concepto, d.comentario).lastInsertRowid);
}
export function updateTransferencia(id: number, userId: number, d: DatosTransferencia): boolean {
  return getDb().prepare('UPDATE personal_transferencias SET fecha = ?, origen_id = ?, destino_id = ?, importe = ?, concepto = ?, comentario = ? WHERE id = ? AND user_id = ?')
    .run(d.fecha, d.origen_id, d.destino_id, d.importe, d.concepto, d.comentario, id, userId).changes > 0;
}
export function deleteTransferencia(id: number, userId: number): boolean {
  return getDb().prepare('DELETE FROM personal_transferencias WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

/**
 * ¿Ya está apuntada esta transferencia? (la misma cantidad entre las mismas cuentas a ±3 días),
 * por ejemplo porque se importó antes el extracto de la otra cuenta.
 */
export function buscarTransferenciaParecida(userId: number, d: Pick<DatosTransferencia, 'fecha' | 'origen_id' | 'destino_id' | 'importe'>): number | null {
  const r = getDb().prepare(`SELECT id FROM personal_transferencias WHERE user_id = ? AND origen_id = ? AND destino_id = ?
    AND abs(importe - ?) < 0.005 AND abs(julianday(fecha) - julianday(?)) <= 3 ORDER BY abs(julianday(fecha) - julianday(?)) LIMIT 1`)
    .get(userId, d.origen_id, d.destino_id, d.importe, d.fecha, d.fecha) as { id: number } | undefined;
  return r?.id ?? null;
}
