import type Database from 'better-sqlite3';

/**
 * Saldos de cuentas y totales del mes en el modelo único.
 *
 * Cuándo un movimiento cuenta en el saldo actual (la misma regla que en v0.2.2, para que la migración no cambie nada):
 * - Gasto: si su mes ya pasó o está realizado (cobrado).
 * - Ingreso: si su mes ya pasó, o es el mes en curso y no tiene fecha o la fecha ya llegó.
 * - Traspaso: si está realizado y su fecha ya llegó (o no tiene).
 * Lo demás solo entra en el saldo proyectado. Lo anterior a `fecha_saldo` de la cuenta no cuenta.
 */

export interface CuentaFila {
  id: number; ambito_id: number; nombre: string; color: string; tipo: string;
  saldo_inicial: number; fecha_saldo: string | null; principal: number; suma_en_total: number;
  objetivo: number | null; fecha_objetivo: string | null; icono: string | null; orden: number;
}

export type TipoMovSaldo = 'gasto' | 'ingreso' | 'traspaso';

export interface MovimientoSaldo {
  /** Único en la lista de la cuenta: id + lado del traspaso */
  clave: string;
  id: number;
  tipo: TipoMovSaldo;
  fecha: string;
  conFecha: boolean;
  anio: number; mes: number;
  concepto: string;
  categoria: string | null;
  /** La otra cuenta de un traspaso */
  contraparte: string | null;
  contraparte_id: number | null;
  /** Con signo: positivo entra */
  importe: number;
  realizado: boolean;
  comentario: string | null;
  miembro: string | null;
}

const pad = (n: number) => String(n).padStart(2, '0');
const r2 = (n: number) => Math.round(n * 100) / 100;
const claveMes = (anio: number, mes: number) => anio * 100 + mes;
export const hoyIso = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function cuentasDeAmbito(db: Database.Database, ambitoId: number): CuentaFila[] {
  return db.prepare('SELECT * FROM cuentas WHERE ambito_id = ? ORDER BY principal DESC, orden, nombre').all(ambitoId) as CuentaFila[];
}

/** Los movimientos de cada cuenta del ámbito, por fecha (el mismo día, primero lo que entra) */
export function movimientosPorCuenta(db: Database.Database, ambitoId: number, cuentas = cuentasDeAmbito(db, ambitoId)): Map<number, MovimientoSaldo[]> {
  const porId = new Map(cuentas.map(c => [c.id, c]));
  const out = new Map<number, MovimientoSaldo[]>(cuentas.map(c => [c.id, []]));
  const d = new Date();
  const mesActual = claveMes(d.getFullYear(), d.getMonth() + 1);
  const hoy = hoyIso(d);
  const add = (cuentaId: number | null, m: MovimientoSaldo) => {
    if (cuentaId == null) return;
    const c = porId.get(cuentaId);
    if (!c) return;
    if (c.fecha_saldo && m.fecha < c.fecha_saldo) return;
    out.get(cuentaId)!.push(m);
  };
  const filas = db.prepare(`
    SELECT mv.id, mv.tipo, mv.cuenta_id, mv.contracuenta_id, mv.fecha, mv.importe, mv.concepto, mv.realizado, mv.comentario,
      m.anio, m.mes, c.nombre AS categoria, mb.nombre_visible AS miembro
    FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
    LEFT JOIN categorias c ON c.id = mv.categoria_id
    LEFT JOIN miembros mb ON mb.id = mv.miembro_id
    WHERE mv.ambito_id = ? AND (mv.cuenta_id IS NOT NULL OR mv.contracuenta_id IS NOT NULL)`).all(ambitoId) as
    { id: number; tipo: TipoMovSaldo; cuenta_id: number | null; contracuenta_id: number | null; fecha: string | null; importe: number; concepto: string;
      realizado: number; comentario: string | null; anio: number; mes: number; categoria: string | null; miembro: string | null }[];

  for (const f of filas) {
    const fecha = f.fecha?.slice(0, 10) || `${f.anio}-${pad(f.mes)}-01`;
    const k = claveMes(f.anio, f.mes);
    const base = { id: f.id, tipo: f.tipo, fecha, conFecha: !!f.fecha, anio: f.anio, mes: f.mes, concepto: f.concepto, comentario: f.comentario, miembro: f.miembro };
    if (f.tipo === 'gasto') {
      add(f.cuenta_id, { ...base, clave: `m${f.id}`, categoria: f.categoria, contraparte: null, contraparte_id: null, importe: -f.importe, realizado: k < mesActual || !!f.realizado });
    } else if (f.tipo === 'ingreso') {
      const realizado = k < mesActual || (k === mesActual && (!f.fecha || f.fecha.slice(0, 10) <= hoy));
      add(f.cuenta_id, { ...base, clave: `m${f.id}`, categoria: f.categoria, contraparte: null, contraparte_id: null, importe: f.importe, realizado });
    } else {
      const realizado = !!f.realizado && (!f.fecha || f.fecha.slice(0, 10) <= hoy);
      const o = f.cuenta_id != null ? porId.get(f.cuenta_id) : undefined;
      const dst = f.contracuenta_id != null ? porId.get(f.contracuenta_id) : undefined;
      add(f.cuenta_id, { ...base, clave: `m${f.id}o`, categoria: null, contraparte: dst?.nombre ?? null, contraparte_id: dst?.id ?? null, importe: -f.importe, realizado });
      add(f.contracuenta_id, { ...base, clave: `m${f.id}d`, categoria: null, contraparte: o?.nombre ?? null, contraparte_id: o?.id ?? null, importe: f.importe, realizado });
    }
  }
  for (const lista of out.values()) {
    lista.sort((a, b) => a.fecha.localeCompare(b.fecha) || (b.importe > 0 ? 1 : 0) - (a.importe > 0 ? 1 : 0) || a.clave.localeCompare(b.clave));
  }
  return out;
}

export interface SaldoCuenta extends CuentaFila { saldo_actual: number; saldo_proyectado: number; movimientos: number }

export function saldosDeAmbito(db: Database.Database, ambitoId: number): SaldoCuenta[] {
  const cuentas = cuentasDeAmbito(db, ambitoId);
  const movs = movimientosPorCuenta(db, ambitoId, cuentas);
  return cuentas.map(c => {
    const lista = movs.get(c.id) ?? [];
    return {
      ...c,
      saldo_actual: r2(c.saldo_inicial + lista.filter(m => m.realizado).reduce((s, m) => s + m.importe, 0)),
      saldo_proyectado: r2(c.saldo_inicial + lista.reduce((s, m) => s + m.importe, 0)),
      movimientos: lista.length,
    };
  });
}

export interface TotalesMes { mes_id: number; anio: number; mes: number; ingresos: number; gastos: number; ahorro: number }

/**
 * Totales de cada mes del ámbito. El ahorro neto es lo que entra en cuentas de ahorro desde otras cuentas
 * (o desde fuera) menos lo que sale de ellas hacia otras; también lo pendiente, como en v0.2.2.
 */
export function totalesPorMes(db: Database.Database, ambitoId: number): TotalesMes[] {
  const filas = db.prepare(`
    SELECT m.id AS mes_id, m.anio, m.mes,
      COALESCE((SELECT SUM(importe) FROM movimientos WHERE mes_id = m.id AND tipo = 'ingreso'), 0) AS ingresos,
      COALESCE((SELECT SUM(importe) FROM movimientos WHERE mes_id = m.id AND tipo = 'gasto'), 0) AS gastos,
      COALESCE((SELECT SUM(CASE
          WHEN d.tipo = 'ahorro' AND (o.id IS NULL OR o.tipo != 'ahorro') THEN mv.importe
          WHEN o.tipo = 'ahorro' AND (d.id IS NULL OR d.tipo != 'ahorro') THEN -mv.importe
          ELSE 0 END)
        FROM movimientos mv LEFT JOIN cuentas o ON o.id = mv.cuenta_id LEFT JOIN cuentas d ON d.id = mv.contracuenta_id
        WHERE mv.mes_id = m.id AND mv.tipo = 'traspaso'), 0) AS ahorro
    FROM meses m WHERE m.ambito_id = ? ORDER BY m.anio, m.mes`).all(ambitoId) as TotalesMes[];
  return filas.map(f => ({ ...f, ingresos: r2(f.ingresos), gastos: r2(f.gastos), ahorro: r2(f.ahorro) }));
}
