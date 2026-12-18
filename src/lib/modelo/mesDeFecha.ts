import type Database from 'better-sqlite3';

/**
 * A qué mes va un movimiento según su fecha y el inicio de mes de su ámbito (ambitos.ajustes.inicio_mes).
 * Lo usan todas las altas y la edición de fecha: importación, alta a mano, IA. El mes nunca se elige a mano.
 *
 * - «El día N»: desde el día N, el movimiento va al mes siguiente (N = 1 es el mes natural).
 * - «Al cobrar la nómina»: desde el día en que entra un ingreso cuyo texto contiene el concepto dado
 *   (a partir del día 15), todo va al mes siguiente. Si ese mes aún no ha entrado, desde el día de respaldo.
 *   El cobro se busca en los ingresos apuntados y en los cortes vistos al importar extractos (ajustes.cortes).
 */

export type InicioMes =
  | { modo: 'dia'; dia: number }
  | { modo: 'nomina'; concepto: string; respaldo: number };

export const INICIO_POR_DEFECTO: InicioMes = { modo: 'dia', dia: 1 };
/** El cobro de la nómina se busca desde este día del mes */
export const DIA_DESDE_NOMINA = 15;

export const normTexto = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Valida un inicio de mes (también el formato antiguo: modo 'natural' / 'ingreso'); null si no vale */
export function validarInicioMes(v: unknown): InicioMes | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const entero = (x: unknown, min: number, max: number) => {
    const n = Number(x);
    return Number.isInteger(n) && n >= min && n <= max ? n : null;
  };
  if (o.modo === 'dia') {
    const dia = entero(o.dia, 1, 28);
    return dia == null ? null : { modo: 'dia', dia };
  }
  if (o.modo === 'natural') return INICIO_POR_DEFECTO;
  if (o.modo === 'nomina' || o.modo === 'ingreso') {
    const concepto = String((o.modo === 'nomina' ? o.concepto : o.ingreso) ?? '').trim().slice(0, 120);
    const respaldo = entero(o.respaldo ?? 28, DIA_DESDE_NOMINA, 31);
    return concepto && normTexto(concepto) && respaldo != null ? { modo: 'nomina', concepto, respaldo } : null;
  }
  return null;
}

function ajustes(db: Database.Database, ambitoId: number): Record<string, unknown> {
  const r = db.prepare('SELECT ajustes FROM ambitos WHERE id = ?').get(ambitoId) as { ajustes: string | null } | undefined;
  try { return JSON.parse(r?.ajustes || '{}') as Record<string, unknown>; } catch { return {}; }
}

export function leerInicioMes(db: Database.Database, ambitoId: number): InicioMes {
  return validarInicioMes(ajustes(db, ambitoId).inicio_mes) ?? INICIO_POR_DEFECTO;
}

/** Los cobros de nómina vistos al importar o marcados a mano: mes natural (YYYY-MM) → fecha del cobro */
export function leerCortes(db: Database.Database, ambitoId: number): Record<string, string> {
  const c = ajustes(db, ambitoId).cortes;
  return c && typeof c === 'object' ? c as Record<string, string> : {};
}

export const siguienteMes = (clave: string) => {
  const [y, m] = clave.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};
const ultimoDia = (clave: string) => {
  const [y, m] = clave.split('-').map(Number);
  return new Date(y, m, 0).getDate();
};
const conDia = (clave: string, dia: number) => `${clave}-${String(Math.min(dia, ultimoDia(clave))).padStart(2, '0')}`;

/** Si el texto (de un ingreso o de una línea del banco) es el cobro de la nómina */
export function esNomina(cfg: InicioMes, texto: string, fecha: string, importe: number): boolean {
  return cfg.modo === 'nomina' && importe > 0 && Number(fecha.slice(8, 10)) >= DIA_DESDE_NOMINA
    && ` ${normTexto(texto)} `.includes(` ${normTexto(cfg.concepto)} `);
}

/**
 * La fecha desde la que un mes natural (YYYY-MM) ya cuenta como el mes siguiente.
 * `extra` son cobros vistos en el extracto que se está importando (aún sin apuntar).
 */
export function corteDelMes(db: Database.Database, ambitoId: number, natural: string, cfg = leerInicioMes(db, ambitoId), extra: Record<string, string> = {}): string | null {
  if (cfg.modo === 'dia') return cfg.dia > 1 ? conDia(natural, cfg.dia) : null;
  const candidatos = [extra[natural], leerCortes(db, ambitoId)[natural]].filter(Boolean) as string[];
  const ingresos = db.prepare(`SELECT substr(fecha, 1, 10) AS fecha, concepto, importe FROM movimientos
    WHERE ambito_id = ? AND tipo = 'ingreso' AND substr(fecha, 1, 7) = ? ORDER BY fecha`).all(ambitoId, natural) as { fecha: string; concepto: string; importe: number }[];
  const cobro = ingresos.find(i => esNomina(cfg, i.concepto, i.fecha, i.importe));
  if (cobro) candidatos.push(cobro.fecha);
  return candidatos.length ? candidatos.sort()[0] : conDia(natural, cfg.respaldo);
}

/** El mes (YYYY-MM) al que va un movimiento con esa fecha */
export function claveMesDeFecha(db: Database.Database, ambitoId: number, fecha: string, cfg = leerInicioMes(db, ambitoId), extra: Record<string, string> = {}): string {
  const dia = fecha.slice(0, 10);
  const natural = dia.slice(0, 7);
  const corte = corteDelMes(db, ambitoId, natural, cfg, extra);
  return corte && dia >= corte ? siguienteMes(natural) : natural;
}
