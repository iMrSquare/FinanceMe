import { getDb, setAjusteAmbito, idAmbito, type Ambito } from './db';
import type { MovimientoExtracto } from './extractos';
import {
  claveMesDeFecha, corteDelMes, esNomina, leerCortes, leerInicioMes, validarInicioMes, INICIO_POR_DEFECTO, type InicioMes,
} from './modelo/mesDeFecha';

/**
 * Inicio de mes de cada ámbito (Configuración): «el día N» o «al cobrar la nómina, con día de respaldo».
 * El cálculo está en `modelo/mesDeFecha.ts` y vale para todo: importación, alta a mano, IA y edición de fecha.
 */

export type { InicioMes };
export { INICIO_POR_DEFECTO, validarInicioMes };

export function getInicioMes(a: Ambito): InicioMes {
  return leerInicioMes(getDb(), idAmbito(a));
}
export function setInicioMes(a: Ambito, v: InicioMes): void {
  setAjusteAmbito(a, 'inicio_mes', v);
}

/** Los cobros de nómina ya vistos (mes natural YYYY-MM → fecha): así el extracto de otra cuenta corta el mes el mismo día */
export function getCortes(a: Ambito): Record<string, string> {
  return leerCortes(getDb(), idAmbito(a));
}
export function guardarCortes(a: Ambito, nuevos: Record<string, string>): void {
  if (Object.keys(nuevos).length) setAjusteAmbito(a, 'cortes', { ...getCortes(a), ...nuevos });
}
/** Olvida el cobro de un mes natural (YYYY-MM) */
export function quitarCorte(a: Ambito, mes: string): void {
  const c = { ...getCortes(a) };
  delete c[mes];
  setAjusteAmbito(a, 'cortes', c);
}

/** El mes (YYYY-MM) al que va un movimiento de ese ámbito con esa fecha */
export function claveMes(a: Ambito, fecha: string): string {
  return claveMesDeFecha(getDb(), idAmbito(a), fecha);
}

/** Texto para la interfaz: «Empieza el día 1» / «Empieza al cobrar «Nomina» (o el día 28)» */
export function describirInicioMes(v: InicioMes): string {
  if (v.modo === 'dia') return v.dia === 1 ? 'El mes natural, del día 1 al último' : `Empieza el día ${v.dia}`;
  return `Empieza al cobrar «${v.concepto}» (si no llega, el día ${v.respaldo})`;
}

/**
 * El mes (YYYY-MM) al que va cada movimiento de un extracto, y la fecha en que empieza cada mes que no empieza el día 1.
 * Los cobros de nómina que aparecen en el extracto cortan el mes aunque aún no estén apuntados, y se guardan
 * para los extractos de otras cuentas.
 */
export function asignarMeses(a: Ambito, movs: MovimientoExtracto[], cfg: InicioMes = getInicioMes(a)): { claves: string[]; inicios: Record<string, string> } {
  const db = getDb();
  const amb = idAmbito(a);
  const vistos: Record<string, string> = {};
  for (const m of [...movs].sort((x, y) => x.fecha.localeCompare(y.fecha))) {
    const natural = m.fecha.slice(0, 7);
    if (!vistos[natural] && esNomina(cfg, `${m.concepto} ${m.detalle}`, m.fecha, m.importe)) vistos[natural] = m.fecha.slice(0, 10);
  }
  guardarCortes(a, vistos);
  const inicios: Record<string, string> = {};
  for (const natural of new Set(movs.map(m => m.fecha.slice(0, 7)))) {
    const corte = corteDelMes(db, amb, natural, cfg, vistos);
    if (corte) {
      const [y, mm] = natural.split('-').map(Number);
      inicios[mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`] = corte;
    }
  }
  return { claves: movs.map(m => claveMesDeFecha(db, amb, m.fecha, cfg, vistos)), inicios };
}
