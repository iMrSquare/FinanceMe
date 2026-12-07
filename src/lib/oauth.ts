import crypto from 'crypto';
import { getDb, getUserById } from './db';
import type { AccesoIntegracion } from './integraciones';
import { aPermiso, type Permiso } from './permisos';

/**
 * Servidor de autorización OAuth 2.1 mínimo para el servidor MCP (/api/mcp), como lo piden
 * claude.ai, ChatGPT y otros clientes web: registro dinámico de clientes (RFC 7591),
 * código de autorización con PKCE S256 y refresh tokens que rotan.
 */

export const SCOPES = ['leer', 'escribir', 'editar'] as const;
const DURACION_CODIGO = 5 * 60_000;
const DURACION_ACCESS = 60 * 60_000;
const DURACION_REFRESH = 60 * 24 * 60 * 60_000;
export const PREFIJO_ACCESS = 'fmo_';
const PREFIJO_REFRESH = 'fmr_';

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
const aleatorio = (prefijo = '') => prefijo + crypto.randomBytes(32).toString('base64url');

// ── Dirección pública ─────────────────────────────────────────────────────

/** Origen con el que se ve la app desde fuera: APP_URL, o las cabeceras del proxy, o Host */
export function origenPublico(h: Headers): string {
  const fijo = process.env.APP_URL?.trim().replace(/\/+$/, '');
  if (fijo) return fijo;
  const host = h.get('x-forwarded-host')?.split(',')[0].trim() ?? h.get('host') ?? 'localhost:3000';
  const proto = h.get('x-forwarded-proto')?.split(',')[0].trim() ?? (process.env.HTTPS === 'true' ? 'https' : 'http');
  return `${proto}://${host}`;
}

export function metadatosRecurso(origen: string) {
  return {
    resource: `${origen}/api/mcp`,
    authorization_servers: [origen],
    scopes_supported: SCOPES,
    bearer_methods_supported: ['header'],
    resource_name: 'FinanceMe',
  };
}

export function metadatosServidor(origen: string) {
  return {
    issuer: origen,
    authorization_endpoint: `${origen}/oauth/autorizar`,
    token_endpoint: `${origen}/api/oauth/token`,
    registration_endpoint: `${origen}/api/oauth/registro`,
    revocation_endpoint: `${origen}/api/oauth/revocar`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: SCOPES,
  };
}

// ── Clientes ──────────────────────────────────────────────────────────────

export interface ClienteOAuth { client_id: string; nombre: string; redirect_uris: string[] }

/** https, o http solo hacia este mismo equipo (clientes de escritorio) */
export function redirectValida(uri: string): boolean {
  try {
    const u = new URL(uri);
    if (u.hash) return false;
    if (u.protocol === 'https:') return true;
    return u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  } catch { return false; }
}

/** Registros sin conexión que se admiten a la vez: frena a quien intente llenar la BBDD */
const MAX_PENDIENTES = 100;

/** null si ya hay demasiados registros pendientes de conectarse */
export function registrarCliente(nombre: string, redirectUris: string[]): ClienteOAuth | null {
  const db = getDb();
  // Limpieza: registros de más de un día que nunca llegaron a conectarse
  db.prepare(`DELETE FROM oauth_clientes WHERE created_at < ?
    AND client_id NOT IN (SELECT client_id FROM oauth_conexiones)`).run(Date.now() - 24 * 60 * 60_000);
  const { n } = db.prepare('SELECT COUNT(*) AS n FROM oauth_clientes WHERE client_id NOT IN (SELECT client_id FROM oauth_conexiones)').get() as { n: number };
  if (n >= MAX_PENDIENTES) return null;
  const client_id = crypto.randomUUID();
  db.prepare('INSERT INTO oauth_clientes (client_id, nombre, redirect_uris, created_at) VALUES (?, ?, ?, ?)')
    .run(client_id, nombre, JSON.stringify(redirectUris), Date.now());
  return { client_id, nombre, redirect_uris: redirectUris };
}

export function getCliente(clientId: string): ClienteOAuth | null {
  const f = getDb().prepare('SELECT client_id, nombre, redirect_uris FROM oauth_clientes WHERE client_id = ?')
    .get(clientId) as { client_id: string; nombre: string; redirect_uris: string } | undefined;
  return f ? { ...f, redirect_uris: JSON.parse(f.redirect_uris) as string[] } : null;
}

// ── Autorización ──────────────────────────────────────────────────────────

export interface PeticionAutorizacion {
  cliente: ClienteOAuth; redirect_uri: string; state: string | null;
  code_challenge: string; pideEscritura: boolean; pideEdicion: boolean;
}

/**
 * Valida los parámetros de /oauth/autorizar. Si el cliente o la redirección no valen no se
 * puede redirigir (`fatal`); los demás errores se devuelven al cliente por su redirect_uri.
 */
export function validarAutorizacion(p: Record<string, string | undefined>):
  { ok: true; peticion: PeticionAutorizacion }
  | { ok: false; fatal: string }
  | { ok: false; redirigir: string } {
  const cliente = p.client_id ? getCliente(p.client_id) : null;
  if (!cliente) return { ok: false, fatal: 'La aplicación que intenta conectarse no está registrada. Vuelve a añadir el conector desde ella.' };
  const redirect_uri = p.redirect_uri ?? (cliente.redirect_uris.length === 1 ? cliente.redirect_uris[0] : '');
  if (!redirect_uri || !cliente.redirect_uris.includes(redirect_uri)) return { ok: false, fatal: 'La dirección de vuelta no coincide con la registrada por la aplicación.' };

  const state = p.state ?? null;
  const error = (code: string, desc: string) => ({ ok: false as const, redirigir: urlVuelta(redirect_uri, { error: code, error_description: desc, state }) });
  if (p.response_type !== 'code') return error('unsupported_response_type', 'Solo se admite response_type=code');
  if (!p.code_challenge || p.code_challenge_method !== 'S256') return error('invalid_request', 'Falta PKCE con code_challenge_method=S256');
  const scopes = (p.scope ?? '').split(' ').filter(Boolean);
  if (scopes.some(s => !(SCOPES as readonly string[]).includes(s))) return error('invalid_scope', `Scopes admitidos: ${SCOPES.join(', ')}`);
  return { ok: true, peticion: { cliente, redirect_uri, state, code_challenge: p.code_challenge, pideEscritura: scopes.includes('escribir'), pideEdicion: scopes.includes('editar') } };
}

export function urlVuelta(redirectUri: string, params: Record<string, string | null>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
  return u.toString();
}

export function crearCodigo(userId: number, p: PeticionAutorizacion, permiso: Permiso): string {
  const codigo = aleatorio();
  const db = getDb();
  db.prepare('DELETE FROM oauth_codigos WHERE expira < ?').run(Date.now());
  db.prepare('INSERT INTO oauth_codigos (hash, client_id, user_id, redirect_uri, challenge, escritura, expira) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(sha256(codigo), p.cliente.client_id, userId, p.redirect_uri, p.code_challenge, permiso, Date.now() + DURACION_CODIGO);
  return codigo;
}

// ── Tokens ────────────────────────────────────────────────────────────────

export interface RespuestaToken { access_token: string; token_type: 'Bearer'; expires_in: number; refresh_token: string; scope: string }
export type ErrorToken = { error: string; error_description: string };

const errorToken = (error: string, error_description: string): ErrorToken => ({ error, error_description });

const SCOPE_DE: Record<Permiso, string> = { 0: 'leer', 1: 'leer escribir', 2: 'leer escribir editar' };

function emitir(permiso: Permiso) {
  const access = aleatorio(PREFIJO_ACCESS), refresh = aleatorio(PREFIJO_REFRESH);
  const respuesta: RespuestaToken = {
    access_token: access, token_type: 'Bearer', expires_in: DURACION_ACCESS / 1000,
    refresh_token: refresh, scope: SCOPE_DE[permiso],
  };
  return { respuesta, access_hash: sha256(access), refresh_hash: sha256(refresh), access_expira: Date.now() + DURACION_ACCESS, refresh_expira: Date.now() + DURACION_REFRESH };
}

/** grant_type=authorization_code: el código vale una sola vez y exige el code_verifier */
export function canjearCodigo(p: Record<string, string | undefined>): RespuestaToken | ErrorToken {
  if (!p.code || !p.code_verifier || !p.client_id) return errorToken('invalid_request', 'Faltan code, code_verifier o client_id');
  const db = getDb();
  const fila = db.prepare('SELECT * FROM oauth_codigos WHERE hash = ?').get(sha256(p.code)) as
    { client_id: string; user_id: number; redirect_uri: string; challenge: string; escritura: number; expira: number } | undefined;
  if (fila) db.prepare('DELETE FROM oauth_codigos WHERE hash = ?').run(sha256(p.code));
  if (!fila || fila.expira < Date.now()) return errorToken('invalid_grant', 'El código no es válido o ha caducado');
  if (fila.client_id !== p.client_id) return errorToken('invalid_grant', 'El código es de otra aplicación');
  if (p.redirect_uri && p.redirect_uri !== fila.redirect_uri) return errorToken('invalid_grant', 'redirect_uri no coincide');
  const calculado = crypto.createHash('sha256').update(p.code_verifier).digest('base64url');
  if (calculado !== fila.challenge) return errorToken('invalid_grant', 'code_verifier no válido');

  const t = emitir(aPermiso(fila.escritura));
  db.prepare(`INSERT INTO oauth_conexiones (user_id, client_id, escritura, access_hash, access_expira, refresh_hash, refresh_expira)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(fila.user_id, fila.client_id, fila.escritura, t.access_hash, t.access_expira, t.refresh_hash, t.refresh_expira);
  return t.respuesta;
}

/** grant_type=refresh_token: rota los dos tokens; el refresh anterior deja de valer */
export function refrescar(p: Record<string, string | undefined>): RespuestaToken | ErrorToken {
  if (!p.refresh_token) return errorToken('invalid_request', 'Falta refresh_token');
  const db = getDb();
  const fila = db.prepare('SELECT id, client_id, escritura, refresh_expira FROM oauth_conexiones WHERE refresh_hash = ?')
    .get(sha256(p.refresh_token)) as { id: number; client_id: string; escritura: number; refresh_expira: number } | undefined;
  if (!fila || fila.refresh_expira < Date.now()) return errorToken('invalid_grant', 'La autorización ha caducado o se ha revocado');
  if (p.client_id && p.client_id !== fila.client_id) return errorToken('invalid_grant', 'El token es de otra aplicación');
  const t = emitir(aPermiso(fila.escritura));
  db.prepare('UPDATE oauth_conexiones SET access_hash = ?, access_expira = ?, refresh_hash = ?, refresh_expira = ? WHERE id = ?')
    .run(t.access_hash, t.access_expira, t.refresh_hash, t.refresh_expira, fila.id);
  return t.respuesta;
}

/** RFC 7009: revoca la conexión a la que pertenece el token (access o refresh) */
export function revocarToken(token: string): void {
  const h = sha256(token);
  getDb().prepare('DELETE FROM oauth_conexiones WHERE access_hash = ? OR refresh_hash = ?').run(h, h);
}

/** Acceso de un access token OAuth recibido en /api/mcp; null si no vale o ha caducado */
export function verificarAccessToken(token: string): AccesoIntegracion | null {
  const db = getDb();
  const fila = db.prepare('SELECT id, user_id, escritura, access_expira FROM oauth_conexiones WHERE access_hash = ?')
    .get(sha256(token)) as { id: number; user_id: number; escritura: number; access_expira: number } | undefined;
  if (!fila || fila.access_expira < Date.now()) return null;
  const user = getUserById(fila.user_id);
  if (!user) return null;
  db.prepare('UPDATE oauth_conexiones SET last_used_at = CURRENT_TIMESTAMP WHERE id = ?').run(fila.id);
  return { user, permiso: aPermiso(fila.escritura), claveId: -fila.id };
}

// ── Conexiones del usuario (Configuración › Integraciones) ────────────────

export interface ConexionOAuth { id: number; nombre: string; permiso: Permiso; created_at: string; last_used_at: string | null }

export function getConexiones(userId: number): ConexionOAuth[] {
  const filas = getDb().prepare(`SELECT c.id, cl.nombre, c.escritura, c.created_at, c.last_used_at
    FROM oauth_conexiones c JOIN oauth_clientes cl ON cl.client_id = c.client_id
    WHERE c.user_id = ? ORDER BY c.id DESC`).all(userId) as (Omit<ConexionOAuth, 'permiso'> & { escritura: number })[];
  return filas.map(({ escritura, ...f }) => ({ ...f, permiso: aPermiso(escritura) }));
}

export function revocarConexion(id: number, userId: number): boolean {
  return getDb().prepare('DELETE FROM oauth_conexiones WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

// ── HTTP ──────────────────────────────────────────────────────────────────

/** Los clientes web (p. ej. el inspector de MCP) llaman a estos endpoints desde el navegador */
export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
  'Access-Control-Expose-Headers': 'WWW-Authenticate',
};

/** Cuerpo de un POST OAuth: formulario (lo normal) o JSON */
export async function leerCuerpo(req: Request): Promise<Record<string, string | undefined>> {
  const tipo = req.headers.get('content-type') ?? '';
  if (tipo.includes('application/json')) {
    const j = await req.json().catch(() => ({})) as Record<string, unknown>;
    return Object.fromEntries(Object.entries(j).map(([k, v]) => [k, v == null ? undefined : String(v)]));
  }
  const f = new URLSearchParams(await req.text());
  return Object.fromEntries(f.entries());
}
