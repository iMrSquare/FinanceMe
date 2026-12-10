import { getDb, getCuentas, getCuenta, idAmbito, idMes, insertarMovimiento, actualizarMovimiento, borrarMovimiento, type PersonalBanco } from './db';
import { movimientosPorCuenta, saldosDeAmbito } from './modelo/saldos';
import { saldosBanco } from './saldosBanco';

/** Personal de un usuario o Hogar (null) */
export type AmbitoCuentas = { userId: number } | null;

/**
 * Cuentas de Personal y de Hogar: el saldo sale del saldo inicial y de todo lo que pasa por la cuenta desde
 * esa fecha (los movimientos con su cuenta_id). El cálculo está en modelo/saldos.ts; aquí se le da la forma
 * que usan las pantallas. Un traspaso que toca una cuenta de ahorro se muestra como aportación o retirada de hucha.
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
  /** Concepto de la línea en el Mes, si se muestra con otro (las aportaciones de Hogar) */
  original?: string;
}

export interface ResumenCuenta extends PersonalBanco {
  saldo_actual: number;
  saldo_proyectado: number;
  movimientos: number;
}

const redondea = (n: number) => Math.round(n * 100) / 100;

/** Todos los movimientos de las cuentas del ámbito, sin saldo (por cuenta) */
function listasPorCuenta(a: AmbitoCuentas): Map<number, Omit<MovimientoCuenta, 'saldo'>[]> {
  const db = getDb();
  const amb = idAmbito(a);
  const cuentas = new Map(getCuentas(a).map(c => [c.id, c]));
  const out = new Map<number, Omit<MovimientoCuenta, 'saldo'>[]>();
  for (const [cuentaId, lista] of movimientosPorCuenta(db, amb)) {
    const propia = cuentas.get(cuentaId);
    out.set(cuentaId, lista.map(m => {
      const otra = m.contraparte_id != null ? cuentas.get(m.contraparte_id) : undefined;
      const hucha = m.tipo === 'traspaso' && (propia?.tipo === 'ahorro' || otra?.tipo === 'ahorro');
      const tipo: TipoMovCuenta = m.tipo === 'traspaso' ? (hucha ? 'hucha' : 'transferencia') : m.tipo;
      let concepto = m.concepto;
      let original: string | undefined;
      if (m.tipo === 'ingreso' && !a) { original = m.concepto; concepto = `Aportación de ${m.concepto}`; }
      else if (tipo === 'transferencia' && !concepto) concepto = m.importe < 0 ? `Transferencia a ${m.contraparte ?? '—'}` : `Transferencia de ${m.contraparte ?? '—'}`;
      else if (tipo === 'hucha') {
        // La hucha es la cuenta de ahorro: la propia o la otra
        const nombreHucha = propia?.tipo === 'ahorro' && otra?.tipo !== 'ahorro' ? propia.nombre : otra?.nombre ?? propia?.nombre ?? '';
        const aporta = propia?.tipo === 'ahorro' && otra?.tipo !== 'ahorro' ? m.importe > 0 : m.importe < 0;
        const verbo = aporta ? 'Aportación a' : 'Retirada de';
        concepto = ['Aportación', 'Retirada', ''].includes(m.concepto) ? `${verbo} ${nombreHucha}` : m.concepto;
      }
      return {
        clave: m.clave, tipo, id: m.id, fecha: m.fecha, conFecha: m.conFecha, anio: m.anio, mes: m.mes, concepto, categoria: m.categoria,
        contraparte: m.contraparte, importe: m.importe, realizado: m.realizado, comentario: m.comentario, ...(original != null ? { original } : {}),
      };
    }));
  }
  return out;
}

export function getResumenCuentas(a: AmbitoCuentas): ResumenCuenta[] {
  const saldos = new Map(saldosDeAmbito(getDb(), idAmbito(a)).map(s => [s.id, s]));
  return getCuentas(a).map(c => {
    const s = saldos.get(c.id);
    return { ...c, saldo_actual: s?.saldo_actual ?? c.saldo_inicial, saldo_proyectado: s?.saldo_proyectado ?? c.saldo_inicial, movimientos: s?.movimientos ?? 0 };
  });
}

/** Movimientos de una cuenta, del más antiguo al más reciente, con el saldo tras cada uno */
export function getCuentaDetalle(a: AmbitoCuentas, cuentaId: number): { cuenta: ResumenCuenta; movimientos: MovimientoCuenta[] } | null {
  const cuenta = getResumenCuentas(a).find(c => c.id === cuentaId);
  if (!cuenta) return null;
  const lista = listasPorCuenta(a).get(cuentaId) ?? [];
  let saldo = cuenta.saldo_inicial;
  const movimientos = lista.map(m => { saldo += m.importe; return { ...m, saldo: redondea(saldo) }; });
  return { cuenta, movimientos };
}

/**
 * Saldo de la cuenta en la app al acabar el día `fecha`: el inicial más lo realizado hasta ese día (incluido).
 * Es lo que se compara con el saldo del banco.
 */
export function saldoEnFecha(a: AmbitoCuentas, cuentaId: number, fecha: string, listas = movimientosPorCuenta(getDb(), idAmbito(a))): number {
  const c = getCuenta(cuentaId, a);
  if (!c) return 0;
  const lista = listas.get(cuentaId) ?? [];
  return redondea(c.saldo_inicial + lista.filter(m => m.realizado && m.fecha <= fecha).reduce((t, m) => t + m.importe, 0));
}

export interface Cuadre {
  fecha: string;
  banco: number;
  app: number;
  /** banco − app: positivo, en el banco hay más */
  diferencia: number;
  /** Último día anterior con saldo del banco que cuadraba (null: ninguno) */
  cuadrabaEl: string | null;
}

/** «Cuadrar»: compara el saldo real con el de la app ese día y busca desde cuándo no cuadra */
export function cuadrarCuenta(a: AmbitoCuentas, cuentaId: number, fecha: string, banco: number): Cuadre | null {
  const c = getCuenta(cuentaId, a);
  if (!c) return null;
  const listas = movimientosPorCuenta(getDb(), idAmbito(a));
  const app = saldoEnFecha(a, cuentaId, fecha, listas);
  let cuadrabaEl: string | null = null;
  for (const s of saldosBanco(cuentaId, undefined, fecha).reverse()) {
    if (s.fecha === fecha) continue;
    if (Math.abs(saldoEnFecha(a, cuentaId, s.fecha, listas) - s.saldo) < 0.005) { cuadrabaEl = s.fecha; break; }
  }
  return { fecha, banco: redondea(banco), app, diferencia: redondea(banco - app), cuadrabaEl };
}

/** Gastos e ingresos que no están en ninguna cuenta */
export function getSinCuenta(a: AmbitoCuentas): { gastos: number; ingresos: number } {
  const r = getDb().prepare(`SELECT COALESCE(SUM(tipo = 'gasto'), 0) AS gastos, COALESCE(SUM(tipo = 'ingreso'), 0) AS ingresos
    FROM movimientos WHERE ambito_id = ? AND cuenta_id IS NULL AND tipo IN ('gasto', 'ingreso')`).get(idAmbito(a)) as { gastos: number; ingresos: number };
  return { gastos: r.gastos, ingresos: r.ingresos };
}

/** Pone en la cuenta los gastos o ingresos sin cuenta */
export function asignarSinCuenta(a: AmbitoCuentas, cuentaId: number, que: 'gastos' | 'ingresos'): number {
  const c = getCuenta(cuentaId, a);
  if (!c) return 0;
  return getDb().prepare('UPDATE movimientos SET cuenta_id = ? WHERE ambito_id = ? AND cuenta_id IS NULL AND tipo = ?')
    .run(c.id, idAmbito(a), que === 'gastos' ? 'gasto' : 'ingreso').changes;
}

// ── Transferencias entre cuentas propias (traspasos) ─────────────────────

export interface Transferencia {
  id: number; fecha: string; origen_id: number; destino_id: number; importe: number; concepto: string | null; comentario: string | null;
}
export interface DatosTransferencia { fecha: string; origen_id: number; destino_id: number; importe: number; concepto: string | null; comentario: string | null }

/** Comprueba los datos; devuelve el error o null */
export function validarTransferencia(a: AmbitoCuentas, d: DatosTransferencia): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) return 'Pon la fecha';
  if (!(d.importe > 0)) return 'El importe tiene que ser mayor que 0';
  if (d.origen_id === d.destino_id) return 'Elige dos cuentas distintas';
  if (!getCuenta(d.origen_id, a) || !getCuenta(d.destino_id, a)) return 'Cuenta no encontrada';
  return null;
}
export function getTransferencia(id: number, a: AmbitoCuentas): Transferencia | undefined {
  return getDb().prepare(`SELECT id, fecha, cuenta_id AS origen_id, contracuenta_id AS destino_id, importe, NULLIF(concepto, '') AS concepto, comentario
    FROM movimientos WHERE id = ? AND ambito_id = ? AND tipo = 'traspaso'`).get(id, idAmbito(a)) as Transferencia | undefined;
}
/** El traspaso va en el mes de su fecha (se crea si no existe) */
const mesDeFecha = (a: AmbitoCuentas, fecha: string) => idMes(a, Number(fecha.slice(5, 7)), Number(fecha.slice(0, 4)));
export function createTransferencia(a: AmbitoCuentas, d: DatosTransferencia, origen = 'manual'): number {
  return insertarMovimiento(idAmbito(a), { mes_id: mesDeFecha(a, d.fecha), tipo: 'traspaso', fecha: d.fecha, cuenta_id: d.origen_id, contracuenta_id: d.destino_id,
    importe: d.importe, concepto: d.concepto ?? '', comentario: d.comentario, realizado: true, origen });
}
export function updateTransferencia(id: number, a: AmbitoCuentas, d: DatosTransferencia): boolean {
  if (!getTransferencia(id, a)) return false;
  return actualizarMovimiento(idAmbito(a), id, { mes_id: mesDeFecha(a, d.fecha), fecha: d.fecha, cuenta_id: d.origen_id, contracuenta_id: d.destino_id,
    importe: d.importe, concepto: d.concepto ?? '', comentario: d.comentario });
}
export function deleteTransferencia(id: number, a: AmbitoCuentas): boolean {
  if (!getTransferencia(id, a)) return false;
  return borrarMovimiento(idAmbito(a), id);
}

/**
 * ¿Ya está apuntada esta transferencia? (la misma cantidad entre las mismas cuentas a ±3 días),
 * por ejemplo porque se importó antes el extracto de la otra cuenta.
 */
export function buscarTransferenciaParecida(a: AmbitoCuentas, d: Pick<DatosTransferencia, 'fecha' | 'origen_id' | 'destino_id' | 'importe'>): number | null {
  const r = getDb().prepare(`SELECT id FROM movimientos WHERE ambito_id = ? AND tipo = 'traspaso' AND cuenta_id = ? AND contracuenta_id = ?
    AND abs(importe - ?) < 0.005 AND fecha IS NOT NULL AND abs(julianday(fecha) - julianday(?)) <= 3 ORDER BY abs(julianday(fecha) - julianday(?)) LIMIT 1`)
    .get(idAmbito(a), d.origen_id, d.destino_id, d.importe, d.fecha, d.fecha) as { id: number } | undefined;
  return r?.id ?? null;
}
