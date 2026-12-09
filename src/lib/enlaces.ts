import type { TipoEnlace } from './db';

/** El enlace pedido a la API: null (sin enlace), el tipo, o false si no es válido */
export function leerEnlace(v: unknown): TipoEnlace | null | false {
  if (v == null || v === '') return null;
  return v === 'aportacion' || v === 'pagado_por_mi' ? v : false;
}

export const TEXTO_ENLACE: Record<TipoEnlace, string> = {
  aportacion: 'Aportación al Hogar',
  pagado_por_mi: 'Pagado por mí para el Hogar',
};
