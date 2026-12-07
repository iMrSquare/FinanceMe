import { getAppSetting, setAppSetting, getFijos, getPersonalIngresosFijos, type Ambito } from './db';
import type { MovimientoExtracto } from './extractos';

/**
 * Cuándo empieza el mes al importar extractos. Por defecto, el día 1. Quien cobra a final de mes
 * puede hacer que empiece al cobrar un ingreso (la nómina): desde ese movimiento, todo va al mes siguiente.
 * Si ese mes no aparece el cobro, se usa el que se vio en el extracto de otra cuenta o el día de respaldo.
 * Solo afecta a la importación.
 */

export interface InicioMes {
  modo: 'natural' | 'ingreso';
  /** Concepto del ingreso fijo del Previsto que marca el inicio del mes */
  ingreso: string | null;
  /** Día desde el que empieza el mes siguiente si no aparece el cobro */
  respaldo: number;
}

export const INICIO_NATURAL: InicioMes = { modo: 'natural', ingreso: null, respaldo: 28 };
/** El cobro se busca desde este día del mes */
const DIA_DESDE = 20;

const clave = (a: Ambito) => (a ? `inicio_mes:user:${a.userId}` : 'inicio_mes:hogar');
const claveCortes = (a: Ambito) => `${clave(a)}:cortes`;

/**
 * Los cobros ya vistos en un extracto (mes natural YYYY-MM → fecha del cobro): así el extracto de otra cuenta,
 * donde no entra la nómina, corta el mes el mismo día.
 */
export function getCortes(a: Ambito): Record<string, string> {
  try { return JSON.parse(getAppSetting(claveCortes(a)) ?? '{}') as Record<string, string>; } catch { return {}; }
}
export function guardarCortes(a: Ambito, nuevos: Record<string, string>): void {
  if (Object.keys(nuevos).length) setAppSetting(claveCortes(a), JSON.stringify({ ...getCortes(a), ...nuevos }));
}
/** Olvida el cobro de un mes natural (YYYY-MM) */
export function quitarCorte(a: Ambito, mes: string): void {
  const c = getCortes(a);
  delete c[mes];
  setAppSetting(claveCortes(a), JSON.stringify(c));
}

export function getInicioMes(a: Ambito): InicioMes {
  try {
    const v = JSON.parse(getAppSetting(clave(a)) ?? 'null') as Partial<InicioMes> | null;
    if (!v) return INICIO_NATURAL;
    return leerInicioMes(v) ?? INICIO_NATURAL;
  } catch {
    return INICIO_NATURAL;
  }
}

/** Valida lo que llega de la petición; null si no vale */
export function leerInicioMes(v: Partial<InicioMes> | null | undefined): InicioMes | null {
  if (!v) return null;
  const respaldo = Number(v.respaldo ?? 28);
  if (!Number.isInteger(respaldo) || respaldo < DIA_DESDE || respaldo > 31) return null;
  if (v.modo === 'natural') return { modo: 'natural', ingreso: null, respaldo };
  if (v.modo === 'ingreso' && typeof v.ingreso === 'string' && v.ingreso.trim()) return { modo: 'ingreso', ingreso: v.ingreso.trim().slice(0, 120), respaldo };
  return null;
}

export function setInicioMes(a: Ambito, v: InicioMes): void {
  setAppSetting(clave(a), JSON.stringify(v));
}

/** Los ingresos fijos del Previsto, para elegir cuál marca el inicio del mes */
export function ingresosFijos(a: Ambito): { concepto: string; importe: number }[] {
  return a
    ? getPersonalIngresosFijos(a.userId).map(i => ({ concepto: i.concepto, importe: i.importe }))
    : getFijos('ingreso').map(f => ({ concepto: f.gasto, importe: f.importe }));
}

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palabras = (s: string) => new Set(norm(s).replace(/[^a-z]+/g, ' ').split(' ').filter(w => w.length >= 4));
const VACIAS = new Set(['transferencia', 'recibida', 'abono', 'ingreso', 'pago']);

const siguiente = (clave: string) => {
  const [y, m] = clave.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
const ultimoDia = (clave: string) => {
  const [y, m] = clave.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};

/**
 * El mes (YYYY-MM) al que va cada movimiento, y la fecha en que empieza cada mes que no empieza el día 1.
 * El cobro es la entrada a partir del día 20 que más se parece al ingreso: por el concepto o por un importe
 * que no se aleja más de un 35 % del previsto.
 */
export function asignarMeses(a: Ambito, movs: MovimientoExtracto[], cfg: InicioMes = getInicioMes(a)): { claves: string[]; inicios: Record<string, string> } {
  const natural = movs.map(m => m.fecha.slice(0, 7));
  const fijo = cfg.modo === 'ingreso' ? ingresosFijos(a).find(i => norm(i.concepto) === norm(cfg.ingreso ?? '')) : null;
  if (cfg.modo !== 'ingreso' || !fijo) return { claves: natural, inicios: {} };

  const clavesFijo = [...palabras(fijo.concepto)].filter(w => !VACIAS.has(w));
  const puntuacion = (m: MovimientoExtracto) => {
    if (m.importe <= 0 || Number(m.fecha.slice(8, 10)) < DIA_DESDE) return 0;
    const p = palabras(`${m.concepto} ${m.detalle}`);
    const porConcepto = clavesFijo.some(w => p.has(w));
    const porImporte = fijo.importe > 0 && Math.abs(m.importe - fijo.importe) <= fijo.importe * 0.35;
    return (porConcepto ? 2 : 0) + (porImporte ? 1 : 0);
  };

  // El día en que empieza el mes siguiente a cada mes natural del extracto: el cobro, el que ya se vio
  // en el extracto de otra cuenta o, si no, el día de respaldo
  const corte = new Map<string, string>();
  const vistos = getCortes(a);
  const encontrados: Record<string, string> = {};
  for (const c of new Set(natural)) {
    const candidatos = movs.filter(m => m.fecha.startsWith(c)).map(m => ({ m, s: puntuacion(m) })).filter(x => x.s > 0)
      .sort((x, y) => y.s - x.s || x.m.fecha.localeCompare(y.m.fecha));
    const dia = Math.min(cfg.respaldo, ultimoDia(c));
    if (candidatos[0]) encontrados[c] = candidatos[0].m.fecha;
    corte.set(c, candidatos[0]?.m.fecha ?? vistos[c] ?? `${c}-${String(dia).padStart(2, '0')}`);
  }
  guardarCortes(a, encontrados);
  const inicios: Record<string, string> = {};
  for (const [c, f] of corte) inicios[siguiente(c)] = f;
  return { claves: movs.map((m, i) => (m.fecha >= corte.get(natural[i])! ? siguiente(natural[i]) : natural[i])), inicios };
}
