import { estadoObjetivo, mensualNecesario, type EstadoObjetivo, type ObjetivoAhorroLike } from './ahorroObjetivos';

/** Una hucha guarda dinero apartado. El objetivo (importe y fecha) es opcional. */
export interface HuchaLike {
  saldo: number;
  objetivo: number | null;
  fecha_objetivo: string | null;
}

/** La hucha vista como objetivo de ahorro; `null` si no tiene importe objetivo. */
export function objetivoDeHucha(h: HuchaLike): ObjetivoAhorroLike | null {
  if (!h.objetivo || h.objetivo <= 0) return null;
  // Sin fecha no hay plazo: se trata como «en curso» hasta completarse (fecha lejana)
  return { objetivo: h.objetivo, aportado: h.saldo, fecha_objetivo: h.fecha_objetivo ?? '9999-12' };
}

/** Estado del objetivo de la hucha; `null` si no tiene objetivo. */
export function estadoHucha(h: HuchaLike): EstadoObjetivo | null {
  const o = objetivoDeHucha(h);
  return o ? estadoObjetivo(o) : null;
}

/** Aportación mensual necesaria para llegar al objetivo a tiempo; `null` sin objetivo con fecha o si no está en curso. */
export function mensualHucha(h: HuchaLike): number | null {
  if (!h.fecha_objetivo) return null;
  const o = objetivoDeHucha(h);
  return o ? mensualNecesario(o) : null;
}

/** Suma de lo que hay que aportar al mes para cumplir a tiempo todas las huchas con objetivo y fecha. */
export function mensualHuchas(huchas: HuchaLike[]): number {
  return huchas.reduce((s, h) => s + (mensualHucha(h) ?? 0), 0);
}

/** Valida el cuerpo de una petición de alta/edición de hucha. */
export function parseHuchaBody(b: Record<string, unknown>):
  { ok: true; data: { nombre: string; icono: string | null; saldo_inicial: number; objetivo: number | null; fecha_objetivo: string | null; cuenta_id?: number | null } }
  | { ok: false; error: string } {
  const nombre = typeof b.nombre === 'string' ? b.nombre.trim() : '';
  if (!nombre) return { ok: false, error: 'El nombre es obligatorio' };
  const saldo = b.saldo_inicial == null || b.saldo_inicial === '' ? 0 : Number(b.saldo_inicial);
  if (!Number.isFinite(saldo)) return { ok: false, error: 'Saldo no válido' };
  const objetivo = b.objetivo == null || b.objetivo === '' ? null : Number(b.objetivo);
  if (objetivo != null && (!Number.isFinite(objetivo) || objetivo < 0)) return { ok: false, error: 'Objetivo no válido' };
  const fecha = typeof b.fecha_objetivo === 'string' && /^\d{4}-\d{2}/.test(b.fecha_objetivo) ? b.fecha_objetivo.slice(0, 7) : null;
  const icono = typeof b.icono === 'string' && /^[A-Za-z0-9]{1,40}$/.test(b.icono) ? b.icono : null;
  return {
    ok: true,
    data: {
      nombre, icono, saldo_inicial: saldo, objetivo: objetivo && objetivo > 0 ? objetivo : null, fecha_objetivo: objetivo && objetivo > 0 ? fecha : null,
      // Personal: la cuenta donde está el dinero de la hucha (sin el campo, no se cambia)
      ...('cuenta_id' in b ? { cuenta_id: Number(b.cuenta_id) > 0 ? Number(b.cuenta_id) : null } : {}),
    },
  };
}

export type TipoMovimiento = 'aportar' | 'retirar';

/** Valida el cuerpo de una aportación/retirada. El importe llega en positivo; el signo lo da el tipo. */
export function parseMovimientoBody(b: Record<string, unknown>):
  { ok: true; data: { hucha_id: number; fecha: string | null; importe: number; comentario: string | null; cuenta_id?: number | null } }
  | { ok: false; error: string } {
  const hucha_id = Number(b.hucha_id);
  if (!Number.isInteger(hucha_id) || hucha_id <= 0) return { ok: false, error: 'Elige una hucha' };
  const tipo = b.tipo === 'retirar' ? 'retirar' : b.tipo === 'aportar' ? 'aportar' : null;
  if (!tipo) return { ok: false, error: 'Tipo de movimiento no válido' };
  const importe = Math.abs(Number(b.importe));
  if (!Number.isFinite(importe) || importe <= 0) return { ok: false, error: 'El importe debe ser mayor que 0' };
  const fecha = typeof b.fecha === 'string' && /^\d{4}-\d{2}-\d{2}/.test(b.fecha) ? b.fecha.slice(0, 10) : null;
  const comentario = typeof b.comentario === 'string' && b.comentario.trim() ? b.comentario.trim() : null;
  // Personal: de qué cuenta sale (o a cuál vuelve) el dinero; sin el campo, la principal
  const cuenta = 'cuenta_id' in b ? { cuenta_id: Number(b.cuenta_id) > 0 ? Number(b.cuenta_id) : null } : {};
  return { ok: true, data: { hucha_id, fecha, importe: tipo === 'retirar' ? -importe : importe, comentario, ...cuenta } };
}

/** Valida una línea de ahorro previsto del Previsto */
export function parsePrevistoBody(b: Record<string, unknown>):
  { ok: true; data: { hucha_id: number; concepto: string | null; importe: number } } | { ok: false; error: string } {
  const hucha_id = Number(b.hucha_id);
  if (!Number.isInteger(hucha_id) || hucha_id <= 0) return { ok: false, error: 'Elige una hucha' };
  const importe = Number(b.importe);
  if (!Number.isFinite(importe) || importe <= 0) return { ok: false, error: 'El importe debe ser mayor que 0' };
  const concepto = typeof b.concepto === 'string' && b.concepto.trim() ? b.concepto.trim() : null;
  return { ok: true, data: { hucha_id, concepto, importe: Math.round(importe * 100) / 100 } };
}
