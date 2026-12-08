import { lineasRecurrentesMes } from './recurrentes';
import {
  createPersonalMes, getPersonalGastos, createPersonalGastoMes, getPersonalIngresosFijos, createPersonalIngresoMes,
  getPersonalSuscripciones, getPresupuestoAutoConfigs, getPersonalMes, insertarAhorroPrevistoMes, personalMesExists,
  type PersonalGastoFijo,
} from './db';

/** Meses de Personal: lo que entra en un Mes nuevo desde el Previsto y los Recurrentes */

function cobroFecha(cobro: string | null, mes: number, anio: number): string | null {
  if (!cobro) return null;
  const day = Math.min(parseInt(cobro), new Date(anio, mes, 0).getDate());
  return `${anio}-${String(mes).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function isVencido(f: PersonalGastoFijo, mes: number, anio: number): boolean {
  if (!f.vencimiento) return false;
  const [vAnio, vMes] = f.vencimiento.split('T')[0].split('-').map(Number);
  return vAnio < anio || (vAnio === anio && vMes < mes);
}

function applyVirtualRows(userId: number, anioNum: number, mesNum: number) {
  const autoConfigs = getPresupuestoAutoConfigs(userId);

  const recurrentesCfg = autoConfigs.find(c => c.tipo === 'suscripciones') ?? { banco: null, categoria: null };
  for (const linea of lineasRecurrentesMes(getPersonalSuscripciones(userId), recurrentesCfg, anioNum, mesNum)) {
    createPersonalGastoMes(userId, anioNum, mesNum, linea);
  }

  // El ahorro ya no es un gasto: lo previsto para cada hucha entra como aportación pendiente
  const mesObj = getPersonalMes(userId, mesNum, anioNum);
  if (mesObj) insertarAhorroPrevistoMes(mesObj.id, { userId });
}

/** Pone en el mes lo del Previsto: gastos fijos, recurrentes, ahorro previsto e ingresos fijos */
export function llenarMesPersonal(userId: number, mes: number, anio: number): void {
  for (const f of getPersonalGastos(userId)) {
    if (isVencido(f, mes, anio)) continue;
    createPersonalGastoMes(userId, anio, mes, {
      concepto: f.gasto, importe: f.importe,
      categoria: f.categoria, banco: f.banco,
      fecha: cobroFecha(f.cobro, mes, anio),
      comentario: f.comentario,
    });
  }
  applyVirtualRows(userId, anio, mes);
  for (const i of getPersonalIngresosFijos(userId)) {
    createPersonalIngresoMes(userId, anio, mes, {
      concepto: i.concepto, importe: i.importe, fecha: cobroFecha(i.cobro ?? null, mes, anio), comentario: i.comentario, banco: i.banco,
    });
  }
}

/** Crea el mes con lo del Previsto, como «Crear mes»; devuelve su id */
export function crearMesPersonalConPrevisto(userId: number, mes: number, anio: number): number {
  if (!personalMesExists(userId, mes, anio)) {
    createPersonalMes(userId, mes, anio);
    llenarMesPersonal(userId, mes, anio);
  }
  return getPersonalMes(userId, mes, anio)!.id;
}
