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
  { ok: true; data: { nombre: string; emoji: string | null; saldo_inicial: number; objetivo: number | null; fecha_objetivo: string | null } }
  | { ok: false; error: string } {
  const nombre = typeof b.nombre === 'string' ? b.nombre.trim() : '';
  if (!nombre) return { ok: false, error: 'El nombre es obligatorio' };
  const saldo = b.saldo_inicial == null || b.saldo_inicial === '' ? 0 : Number(b.saldo_inicial);
  if (!Number.isFinite(saldo)) return { ok: false, error: 'Saldo no válido' };
  const objetivo = b.objetivo == null || b.objetivo === '' ? null : Number(b.objetivo);
  if (objetivo != null && (!Number.isFinite(objetivo) || objetivo < 0)) return { ok: false, error: 'Objetivo no válido' };
  const fecha = typeof b.fecha_objetivo === 'string' && /^\d{4}-\d{2}/.test(b.fecha_objetivo) ? b.fecha_objetivo.slice(0, 7) : null;
  const emoji = typeof b.emoji === 'string' && b.emoji.trim() ? b.emoji.trim() : null;
  return {
    ok: true,
    data: { nombre, emoji, saldo_inicial: saldo, objetivo: objetivo && objetivo > 0 ? objetivo : null, fecha_objetivo: objetivo && objetivo > 0 ? fecha : null },
  };
}
