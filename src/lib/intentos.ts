import { getDb } from './db';

/**
 * Intentos fallidos (contraseña, código de verificación) guardados en la BBDD, para que un
 * reinicio del servidor no los borre. Cada clave cuenta fallos dentro de una ventana; al llegar
 * al máximo queda bloqueada un tiempo.
 */

export interface ReglaIntentos { max: number; ventanaMs: number; bloqueoMs: number }

interface Fila { n: number; desde: number; hasta: number }

export function estaBloqueado(clave: string): boolean {
  const f = getDb().prepare('SELECT hasta FROM intentos_fallidos WHERE clave = ?').get(clave) as { hasta: number } | undefined;
  return !!f && f.hasta > Date.now();
}

export function registrarIntentoFallido(clave: string, regla: ReglaIntentos): void {
  const db = getDb();
  const ahora = Date.now();
  const f = db.prepare('SELECT n, desde, hasta FROM intentos_fallidos WHERE clave = ?').get(clave) as Fila | undefined;
  let n = !f || ahora - f.desde > regla.ventanaMs ? 1 : f.n + 1;
  let desde = !f || ahora - f.desde > regla.ventanaMs ? ahora : f.desde;
  let hasta = f?.hasta ?? 0;
  if (n >= regla.max) { hasta = ahora + regla.bloqueoMs; n = 0; desde = ahora; }
  db.prepare(`INSERT INTO intentos_fallidos (clave, n, desde, hasta) VALUES (?, ?, ?, ?)
    ON CONFLICT(clave) DO UPDATE SET n = excluded.n, desde = excluded.desde, hasta = excluded.hasta`).run(clave, n, desde, hasta);
  // Limpieza de vez en cuando: claves sin bloqueo y sin fallos recientes
  if (Math.random() < 0.05) db.prepare('DELETE FROM intentos_fallidos WHERE hasta < ? AND desde < ?').run(ahora, ahora - 24 * 60 * 60_000);
}

export function limpiarIntentos(clave: string): void {
  getDb().prepare('DELETE FROM intentos_fallidos WHERE clave = ?').run(clave);
}
