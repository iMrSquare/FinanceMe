import { getDb, idAmbito, type Ambito } from './db';
import { claveMovimiento, type MovimientoExtracto } from './extractos';

/**
 * Reglas para clasificar las líneas de los extractos. Una regla exige que aparezca su texto (el del banco,
 * normalizado como `claveMovimiento`) y, si se quiere, un importe exacto o un rango, un día del mes o un rango
 * de días (28–3 da la vuelta al mes) y un sentido (cargo o abono).
 * Si varias encajan, gana la más concreta (la que tiene más condiciones); si empatan, la más reciente.
 */

export type AccionRegla = 'gasto' | 'ingreso' | 'traspaso' | 'ignorar';
export type Sentido = 'cargo' | 'abono';

export interface DatosRegla {
  texto: string;
  accion: AccionRegla;
  concepto: string | null;
  categoria_id: number | null;
  /** Traspaso: la otra cuenta (una hucha es una cuenta de ahorro) */
  cuenta_id: number | null;
  importe_min: number | null;
  importe_max: number | null;
  dia_min: number | null;
  dia_max: number | null;
  sentido: Sentido | null;
}

export interface Regla extends DatosRegla {
  id: number;
  categoria: string | null;
  cuenta: string | null;
  cuenta_tipo: string | null;
  updated_at: string | null;
}

const SELECT = `SELECT r.id, r.clave AS texto, r.accion, r.concepto, r.categoria_id, c.nombre AS categoria, r.cuenta_id, cu.nombre AS cuenta, cu.tipo AS cuenta_tipo,
    r.importe_min, r.importe_max, r.dia_min, r.dia_max, r.sentido, r.updated_at
  FROM reglas r LEFT JOIN categorias c ON c.id = r.categoria_id LEFT JOIN cuentas cu ON cu.id = r.cuenta_id WHERE r.ambito_id = ?`;

export function listarReglas(a: Ambito): Regla[] {
  return getDb().prepare(`${SELECT} ORDER BY r.clave, r.id`).all(idAmbito(a)) as Regla[];
}
export function getRegla(a: Ambito, id: number): Regla | undefined {
  return getDb().prepare(`${SELECT} AND r.id = ?`).get(idAmbito(a), id) as Regla | undefined;
}

/** Cuántas condiciones tiene, además del texto */
export function condiciones(r: Pick<DatosRegla, 'importe_min' | 'importe_max' | 'dia_min' | 'dia_max' | 'sentido'>): number {
  return (r.importe_min != null || r.importe_max != null ? 1 : 0) + (r.dia_min != null || r.dia_max != null ? 1 : 0) + (r.sentido ? 1 : 0);
}

const dentroDias = (dia: number, min: number | null, max: number | null) => {
  const a = min ?? 1, b = max ?? 31;
  return a <= b ? dia >= a && dia <= b : dia >= a || dia <= b;
};

/** Si la regla encaja con la línea: por texto y por cada condición que tenga */
export function encaja(r: DatosRegla, m: Pick<MovimientoExtracto, 'fecha' | 'importe' | 'concepto' | 'detalle'>, clave = claveMovimiento(m)): boolean {
  if (!r.texto || !` ${clave} `.includes(` ${r.texto} `)) return false;
  return encajaCondiciones(r, m);
}

/** Solo las condiciones (importe, día, sentido), sin el texto */
export function encajaCondiciones(r: Pick<DatosRegla, 'importe_min' | 'importe_max' | 'dia_min' | 'dia_max' | 'sentido'>, m: Pick<MovimientoExtracto, 'fecha' | 'importe'>): boolean {
  const imp = Math.round(Math.abs(m.importe) * 100);
  if (r.importe_min != null && imp < Math.round(r.importe_min * 100)) return false;
  if (r.importe_max != null && imp > Math.round(r.importe_max * 100)) return false;
  if ((r.dia_min != null || r.dia_max != null) && !dentroDias(Number(m.fecha.slice(8, 10)), r.dia_min, r.dia_max)) return false;
  if (r.sentido === 'cargo' && m.importe >= 0) return false;
  if (r.sentido === 'abono' && m.importe < 0) return false;
  return true;
}

/** La regla que gana para una línea: la que encaja con más condiciones; si empatan, la más reciente */
export function reglaPara<R extends DatosRegla & { id: number; updated_at: string | null }>(reglas: R[], m: Pick<MovimientoExtracto, 'fecha' | 'importe' | 'concepto' | 'detalle'>): R | null {
  const clave = claveMovimiento(m);
  const candidatas = reglas.filter(r => encaja(r, m, clave));
  candidatas.sort((x, y) => condiciones(y) - condiciones(x) || (y.updated_at ?? '').localeCompare(x.updated_at ?? '') || y.id - x.id);
  return candidatas[0] ?? null;
}

/** Reglas cuyo texto encaja pero alguna condición no: la línea queda como dudosa */
export function encajaSoloPorTexto(reglas: DatosRegla[], m: Pick<MovimientoExtracto, 'fecha' | 'importe' | 'concepto' | 'detalle'>): boolean {
  const clave = claveMovimiento(m);
  return reglas.some(r => r.texto && ` ${clave} `.includes(` ${r.texto} `) && !encajaCondiciones(r, m));
}

/** Texto de las condiciones, para la interfaz y la IA: «50 € · día 28–3 · cargo» */
export function describirCondiciones(r: Pick<DatosRegla, 'importe_min' | 'importe_max' | 'dia_min' | 'dia_max' | 'sentido'>): string {
  const eur = (n: number) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;
  const partes: string[] = [];
  if (r.importe_min != null && r.importe_max != null) partes.push(r.importe_min === r.importe_max ? eur(r.importe_min) : `${eur(r.importe_min)}–${eur(r.importe_max)}`);
  else if (r.importe_min != null) partes.push(`desde ${eur(r.importe_min)}`);
  else if (r.importe_max != null) partes.push(`hasta ${eur(r.importe_max)}`);
  if (r.dia_min != null || r.dia_max != null) {
    const a = r.dia_min ?? 1, b = r.dia_max ?? 31;
    partes.push(a === b ? `día ${a}` : `días ${a}–${b}`);
  }
  if (r.sentido) partes.push(r.sentido);
  return partes.join(' · ');
}

/** Valida lo que llega de la interfaz, la API o la IA. Devuelve los datos limpios o el motivo */
export function validarRegla(a: Ambito, v: Record<string, unknown>): DatosRegla | string {
  const db = getDb();
  const amb = idAmbito(a);
  const texto = claveMovimiento({ concepto: String(v.texto ?? ''), detalle: '' });
  if (!texto) return 'Escribe el texto que tiene que aparecer en el banco';
  const accion = String(v.accion ?? '') as AccionRegla;
  if (!['gasto', 'ingreso', 'traspaso', 'ignorar'].includes(accion)) return 'La acción tiene que ser gasto, ingreso, traspaso o ignorar';
  const num = (x: unknown) => (x == null || x === '' ? null : Number(x));
  const importe_min = num(v.importe_min), importe_max = num(v.importe_max);
  for (const n of [importe_min, importe_max]) if (n != null && (!Number.isFinite(n) || n < 0)) return 'El importe tiene que ser un número positivo';
  if (importe_min != null && importe_max != null && importe_min > importe_max) return 'El importe mínimo es mayor que el máximo';
  const dia_min = num(v.dia_min), dia_max = num(v.dia_max);
  for (const d of [dia_min, dia_max]) if (d != null && (!Number.isInteger(d) || d < 1 || d > 31)) return 'El día tiene que estar entre 1 y 31';
  const sentido = v.sentido === 'cargo' || v.sentido === 'abono' ? v.sentido : null;
  if (v.sentido != null && v.sentido !== '' && !sentido) return 'El sentido tiene que ser cargo o abono';

  let categoria_id: number | null = null;
  if (accion === 'gasto') {
    categoria_id = num(v.categoria_id);
    if (categoria_id == null) return 'Una regla de gasto necesita una categoría';
    if (!db.prepare("SELECT 1 FROM categorias WHERE id = ? AND ambito_id = ?").get(categoria_id, amb)) return 'Esa categoría no existe';
  }
  let cuenta_id: number | null = null;
  if (accion === 'traspaso') {
    cuenta_id = num(v.cuenta_id);
    if (cuenta_id == null) return 'Un traspaso necesita la otra cuenta';
    if (!db.prepare('SELECT 1 FROM cuentas WHERE id = ? AND ambito_id = ?').get(cuenta_id, amb)) return 'Esa cuenta no existe';
  }
  const concepto = accion === 'ignorar' ? null : (String(v.concepto ?? '').trim().slice(0, 120) || null);
  return { texto: texto.slice(0, 120), accion, concepto, categoria_id, cuenta_id, importe_min, importe_max, dia_min, dia_max, sentido };
}

const COLS = ['accion', 'concepto', 'categoria_id', 'cuenta_id', 'importe_min', 'importe_max', 'dia_min', 'dia_max', 'sentido'] as const;
const valores = (d: DatosRegla) => [d.texto, ...COLS.map(c => d[c])];

/**
 * Guarda una regla: con `id`, la cambia; sin él, si ya hay una con el mismo texto y las mismas condiciones
 * la actualiza y si no, crea otra. Devuelve su id.
 */
export function guardarRegla(a: Ambito, d: DatosRegla, id?: number): number {
  const db = getDb();
  const amb = idAmbito(a);
  if (id == null) {
    const ya = db.prepare(`SELECT id FROM reglas WHERE ambito_id = ? AND clave = ? AND importe_min IS ? AND importe_max IS ? AND dia_min IS ? AND dia_max IS ? AND sentido IS ?`)
      .get(amb, d.texto, d.importe_min, d.importe_max, d.dia_min, d.dia_max, d.sentido) as { id: number } | undefined;
    id = ya?.id;
  }
  if (id != null) {
    db.prepare(`UPDATE reglas SET clave = ?, ${COLS.map(c => `${c} = ?`).join(', ')}, updated_at = strftime('%Y-%m-%d %H:%M:%f', 'now') WHERE id = ? AND ambito_id = ?`)
      .run(...valores(d), id, amb);
    return id;
  }
  return Number(db.prepare(`INSERT INTO reglas (ambito_id, clave, ${COLS.join(', ')}, created_at, updated_at)
    VALUES (?, ?, ${COLS.map(() => '?').join(', ')}, strftime('%Y-%m-%d %H:%M:%f', 'now'), strftime('%Y-%m-%d %H:%M:%f', 'now'))`).run(amb, ...valores(d)).lastInsertRowid);
}

export function borrarRegla(a: Ambito, id: number): boolean {
  return getDb().prepare('DELETE FROM reglas WHERE id = ? AND ambito_id = ?').run(id, idAmbito(a)).changes > 0;
}
