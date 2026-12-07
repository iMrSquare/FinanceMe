import crypto from 'crypto';
import { getDb, getUserById, type DbUser } from './db';
import { aPermiso, type Permiso } from './permisos';

export { permisoDe, type Permiso } from './permisos';

/**
 * Claves de integración: con ellas una aplicación de IA se conecta al servidor MCP de FinanceMe
 * en nombre de un usuario. Cada clave tiene un permiso: consultar, añadir o editar (y eliminar).
 */

export interface ClaveIntegracion {
  id: number;
  nombre: string;
  /** Primeros caracteres de la clave, para reconocerla en la lista */
  prefijo: string;
  permiso: Permiso;
  created_at: string;
  last_used_at: string | null;
}

const PREFIJO = 'fm_';
export const MAX_CLAVES = 10;

const hashClave = (clave: string) => crypto.createHash('sha256').update(clave).digest('hex');

export function getClaves(userId: number): ClaveIntegracion[] {
  const filas = getDb().prepare(
    'SELECT id, nombre, prefijo, escritura, created_at, last_used_at FROM integracion_claves WHERE user_id = ? ORDER BY id DESC'
  ).all(userId) as (Omit<ClaveIntegracion, 'permiso'> & { escritura: number })[];
  return filas.map(({ escritura, ...f }) => ({ ...f, permiso: aPermiso(escritura) }));
}

/** Crea la clave y la devuelve en claro: es la única vez que se puede ver */
export function crearClave(userId: number, nombre: string, permiso: Permiso): { clave: string; info: ClaveIntegracion } {
  const clave = PREFIJO + crypto.randomBytes(24).toString('base64url');
  const prefijo = clave.slice(0, PREFIJO.length + 6);
  const id = Number(getDb().prepare(
    'INSERT INTO integracion_claves (user_id, nombre, prefijo, hash, escritura) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, nombre, prefijo, hashClave(clave), permiso).lastInsertRowid);
  return { clave, info: getClaves(userId).find(c => c.id === id)! };
}

export function revocarClave(id: number, userId: number): boolean {
  return getDb().prepare('DELETE FROM integracion_claves WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

export interface AccesoIntegracion { user: DbUser; permiso: Permiso; claveId: number }

/** Usuario y permiso de una clave recibida en la cabecera Authorization; null si no vale */
export function verificarClave(clave: string | null | undefined): AccesoIntegracion | null {
  if (!clave || !clave.startsWith(PREFIJO)) return null;
  const db = getDb();
  const fila = db.prepare('SELECT id, user_id, escritura FROM integracion_claves WHERE hash = ?')
    .get(hashClave(clave)) as { id: number; user_id: number; escritura: number } | undefined;
  if (!fila) return null;
  const user = getUserById(fila.user_id);
  if (!user) return null;
  db.prepare('UPDATE integracion_claves SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?').run(fila.id);
  return { user, permiso: aPermiso(fila.escritura), claveId: fila.id };
}
