/** Permisos de las integraciones de IA (claves y conexiones OAuth). Sin dependencias: se usa también en el navegador. */

/** 0: solo consultar · 1: consultar y añadir · 2: además editar y eliminar (columna `escritura`) */
export type Permiso = 0 | 1 | 2;
export const PERMISO_LABEL: Record<Permiso, string> = { 0: 'Solo consultar', 1: 'Consultar y añadir', 2: 'Añadir, editar y eliminar' };
export const aPermiso = (n: unknown): Permiso => (Number(n) >= 2 ? 2 : Number(n) >= 1 ? 1 : 0);
/** Permiso pedido en un formulario o en el cuerpo de la API ('leer' | 'anadir' | 'editar'; 'escribir' = añadir) */
export function permisoDe(v: unknown): Permiso {
  if (v === 'editar' || v === 2) return 2;
  if (v === 'anadir' || v === 'escribir' || v === 1 || v === true) return 1;
  return 0;
}
