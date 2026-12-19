import { getDb, idAmbito, type Ambito } from './db';
import { monthlyEquivalent } from './billing';

/**
 * Las líneas del Plan (Previsto, Recurrentes y ahorro previsto) vistas como una sola lista, para el conector de IA.
 * La aplicación las edita por separado; aquí se cambian los campos comunes de cualquiera de ellas.
 */

export const PERIODICIDADES = ['mensual', 'bimensual', 'trimestral', 'anual'] as const;
export type PeriodicidadPlan = typeof PERIODICIDADES[number];

export interface LineaPlan {
  id: number; clase: string; tipo: 'gasto' | 'ingreso' | 'traspaso'; concepto: string; importe: number;
  periodicidad: string; dia_cobro: string | null; fin: string | null;
  cuenta_id: number | null; cuenta: string | null; destino_id: number | null; destino: string | null;
  categoria_id: number | null; categoria: string | null; meses: string | null; comentario: string | null;
}

const SELECT = `SELECT p.id, p.clase, p.tipo, p.concepto, p.importe, p.periodicidad, p.dia_cobro, p.fin, p.meses, p.comentario,
    p.cuenta_id, c.nombre AS cuenta, p.contracuenta_id AS destino_id, d.nombre AS destino, p.categoria_id, k.nombre AS categoria
  FROM plan p
  LEFT JOIN cuentas c ON c.id = p.cuenta_id
  LEFT JOIN cuentas d ON d.id = p.contracuenta_id
  LEFT JOIN categorias k ON k.id = p.categoria_id
  WHERE p.ambito_id = ?`;

export function listarPlan(a: Ambito): (LineaPlan & { mensual: number })[] {
  const filas = getDb().prepare(`${SELECT} ORDER BY p.tipo = 'ingreso' DESC, p.clase, p.orden, p.id`).all(idAmbito(a)) as LineaPlan[];
  return filas.map(f => ({
    ...f,
    mensual: Math.round(monthlyEquivalent({ cobro: f.dia_cobro, periodicidad: f.periodicidad, meses: f.meses, importe: f.importe }) * 100) / 100,
  }));
}

export function getLineaPlan(a: Ambito, id: number): LineaPlan | null {
  return (getDb().prepare(`${SELECT} AND p.id = ?`).get(idAmbito(a), id) as LineaPlan | undefined) ?? null;
}

export interface CambiosPlan {
  concepto?: string; importe?: number; periodicidad?: PeriodicidadPlan; dia_cobro?: string | null; fin?: string | null;
  cuenta_id?: number | null; contracuenta_id?: number; categoria_id?: number | null; comentario?: string | null;
}

/** Comprueba que la línea queda bien; devuelve el error o null */
export function validarCambiosPlan(l: LineaPlan, c: CambiosPlan): string | null {
  if (c.concepto !== undefined && !c.concepto.trim()) return 'El concepto no puede quedar vacío';
  if (c.importe !== undefined && (!Number.isFinite(c.importe) || c.importe < 0)) return 'El importe debe ser 0 o más';
  if (c.periodicidad !== undefined && !PERIODICIDADES.includes(c.periodicidad)) return `Periodicidad no válida: ${PERIODICIDADES.join(', ')}`;
  if (c.contracuenta_id !== undefined && l.tipo !== 'traspaso') return 'Solo los traspasos tienen cuenta de destino';
  if (c.categoria_id !== undefined && l.tipo !== 'gasto') return 'Solo los gastos llevan categoría';
  const periodicidad = c.periodicidad ?? l.periodicidad;
  const dia = c.dia_cobro !== undefined ? c.dia_cobro : l.dia_cobro;
  if (dia != null && !/^(\d{1,2}|\d{4}-\d{2}-\d{2})$/.test(dia)) return 'dia_cobro: un día del mes (1-31) o una fecha YYYY-MM-DD';
  if (dia != null && /^\d{1,2}$/.test(dia) && (Number(dia) < 1 || Number(dia) > 31)) return 'dia_cobro: el día debe ir del 1 al 31';
  // Lo que no es mensual necesita una fecha de cobro completa: de ella salen los meses en que cae
  if (periodicidad !== 'mensual' && !(dia && /^\d{4}-\d{2}-\d{2}$/.test(dia))) return `Una línea ${periodicidad} necesita dia_cobro con fecha completa (YYYY-MM-DD) de uno de sus cobros`;
  const fin = c.fin !== undefined ? c.fin : l.fin;
  if (fin != null && !/^\d{4}-\d{2}(-\d{2})?$/.test(fin)) return 'fin: YYYY-MM o YYYY-MM-DD';
  const origen = c.cuenta_id !== undefined ? c.cuenta_id : l.cuenta_id;
  const destino = c.contracuenta_id !== undefined ? c.contracuenta_id : l.destino_id;
  if (l.tipo === 'traspaso' && origen != null && origen === destino) return 'La cuenta de origen y la de destino no pueden ser la misma';
  return null;
}

export function editarLineaPlan(a: Ambito, id: number, c: CambiosPlan): void {
  const cols: [string, unknown][] = [];
  if (c.concepto !== undefined) cols.push(['concepto', c.concepto.trim()]);
  if (c.importe !== undefined) cols.push(['importe', Math.round(c.importe * 100) / 100]);
  if (c.periodicidad !== undefined) cols.push(['periodicidad', c.periodicidad]);
  if (c.dia_cobro !== undefined) cols.push(['dia_cobro', c.dia_cobro]);
  if (c.fin !== undefined) cols.push(['fin', c.fin]);
  if (c.cuenta_id !== undefined) cols.push(['cuenta_id', c.cuenta_id]);
  if (c.contracuenta_id !== undefined) cols.push(['contracuenta_id', c.contracuenta_id]);
  if (c.categoria_id !== undefined) cols.push(['categoria_id', c.categoria_id]);
  if (c.comentario !== undefined) cols.push(['comentario', c.comentario]);
  // Al pasar a mensual, los meses marcados dejan de tener sentido
  if (c.periodicidad === 'mensual') cols.push(['meses', null]);
  if (!cols.length) return;
  getDb().prepare(`UPDATE plan SET ${cols.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ? AND ambito_id = ?`)
    .run(...cols.map(([, v]) => v), id, idAmbito(a));
}
