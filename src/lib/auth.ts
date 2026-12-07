export type { Role, SessionUser, ColorMode } from './auth-edge';
export { createToken, verifyToken, getJwtSecret } from './auth-edge';

import { createToken } from './auth-edge';
import type { SessionUser } from './auth-edge';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getUserById } from './db';

/** Huella corta del hash de la contraseña que viaja en el token de sesión */
export function huellaPassword(hash: string): string {
  return crypto.createHash('sha256').update(hash).digest('base64url').slice(0, 16);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash || hash.length !== 128) return false;
  const attempt = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(attempt, 'hex'));
}

/** Hash de relleno: el login tarda lo mismo exista o no el usuario, y así no se adivinan nombres */
const HASH_FICTICIO = `${'0'.repeat(32)}:${'0'.repeat(128)}`;
export function verifyPasswordSinUsuario(password: string): false {
  verifyPassword(password, HASH_FICTICIO);
  return false;
}

// ── Intentos de inicio de sesión ──
// En memoria, en ventanas de 15 minutos: 5 fallos con el mismo usuario desde la misma IP,
// 30 desde una IP con cualquier usuario o 20 con un usuario desde cualquier IP (por si se
// falsea X-Forwarded-For) bloquean hasta que pasa la ventana.

const VENTANA_LOGIN_MS = 15 * 60 * 1000;
const fallosLogin = new Map<string, { n: number; desde: number }>();

function claveIp(ip: string) { return `ip:${ip}`; }
function claveUsuario(ip: string, usuario: string) { return `u:${ip}:${usuario.toLowerCase()}`; }
function claveGlobal(usuario: string) { return `g:${usuario.toLowerCase()}`; }

function cuenta(clave: string): number {
  const r = fallosLogin.get(clave);
  if (!r) return 0;
  if (Date.now() - r.desde > VENTANA_LOGIN_MS) { fallosLogin.delete(clave); return 0; }
  return r.n;
}

export function loginBloqueado(ip: string, usuario: string): boolean {
  return cuenta(claveUsuario(ip, usuario)) >= 5 || cuenta(claveIp(ip)) >= 30 || cuenta(claveGlobal(usuario)) >= 20;
}

export function registrarFalloLogin(ip: string, usuario: string): void {
  for (const k of [claveUsuario(ip, usuario), claveIp(ip), claveGlobal(usuario)]) {
    const r = fallosLogin.get(k);
    if (!r || Date.now() - r.desde > VENTANA_LOGIN_MS) fallosLogin.set(k, { n: 1, desde: Date.now() });
    else r.n += 1;
  }
  if (fallosLogin.size > 10_000) fallosLogin.clear(); // evita que crezca sin límite
}

export function limpiarFallosLogin(ip: string, usuario: string): void {
  fallosLogin.delete(claveUsuario(ip, usuario));
  fallosLogin.delete(claveGlobal(usuario));
}

/** IP del cliente (la primera de X-Forwarded-For si hay un proxy delante) */
export function ipCliente(h: Headers): string {
  return h.get('x-forwarded-for')?.split(',')[0].trim() || h.get('x-real-ip') || 'local';
}

export async function getSession(): Promise<SessionUser | null> {
  const { verifyToken } = await import('./auth-edge');
  const store = await cookies();
  const token = store.get('auth-token')?.value;
  if (!token) return null;
  const session = await verifyToken(token);
  if (!session) return null;

  // La apariencia (tema/modo color/acentos) y el tutorial se leen siempre en fresco de la BBDD
  // en vez de confiar en el snapshot del JWT, para que un cambio hecho en un
  // dispositivo se refleje de inmediato en cualquier otro dispositivo/sesión.
  // El usuario tiene que seguir existiendo y con la misma contraseña: borrarlo o cambiarla
  // cierra todas sus sesiones. El rol se lee de la BBDD para que un cambio se aplique al momento.
  const dbUser = getUserById(session.id);
  if (!dbUser || session.pv !== huellaPassword(dbUser.password_hash)) return null;

  return {
    ...session,
    username: dbUser.username,
    nombre: dbUser.nombre,
    role: dbUser.role,
    avatarUrl: dbUser.avatar_url,
    mustChangePassword: !!dbUser.must_change_password,
    // Igual que la apariencia: si el tutorial se reinicia en la BBDD, las sesiones abiertas lo ven
    tutorialSeen: !!dbUser.tutorial_seen,
    theme: dbUser.theme,
    colorMode: dbUser.color_mode,
    accentPersonal: dbUser.accent_personal,
    accentHogar: dbUser.accent_hogar,
    modoInicio: dbUser.modo_inicio === 'hogar' ? 'hogar' : 'personal',
  };
}

export const AUTH_COOKIE_NAME = 'auth-token';

/**
 * Cookies solo por HTTPS cuando la app se sirve así: directamente (HTTPS=true) o detrás de un
 * proxy con una dirección pública https (APP_URL).
 */
export const COOKIE_SEGURA = process.env.HTTPS === 'true' || /^https:\/\//i.test(process.env.APP_URL ?? '');

export const AUTH_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: COOKIE_SEGURA,
  sameSite: 'lax' as const,
  path: '/',
  maxAge: 60 * 60 * 24 * 7,
};

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const token = await createToken(user);
  const store = await cookies();
  store.set(AUTH_COOKIE_NAME, token, AUTH_COOKIE_OPTIONS);
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(AUTH_COOKIE_NAME);
}

export function canEdit(role: string): boolean {
  return role === 'admin' || role === 'editor';
}

export function isAdmin(role: string): boolean {
  return role === 'admin';
}

export async function requireSession(): Promise<SessionUser | NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return session;
}

export async function requireEditor(): Promise<SessionUser | NextResponse> {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  if (!canEdit(session.role)) return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  return session;
}

// ── Segundo paso del inicio de sesión ──
// Tras la contraseña, si el usuario tiene la verificación en dos pasos, solo recibe esta cookie
// de 5 minutos; la sesión de verdad se crea al validar el código.

export const DOS_PASOS_COOKIE = 'fm-2fa';

export const DOS_PASOS_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: COOKIE_SEGURA,
  sameSite: 'strict' as const,
  path: '/api/auth/2fa',
  maxAge: 60 * 5,
};

export async function crearTokenDosPasos(userId: number): Promise<string> {
  const { SignJWT } = await import('jose');
  const { getJwtSecret } = await import('./auth-edge');
  return new SignJWT({ sub: String(userId), purpose: '2fa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(getJwtSecret());
}

export async function leerTokenDosPasos(token: string | undefined): Promise<number | null> {
  if (!token) return null;
  try {
    const { jwtVerify } = await import('jose');
    const { getJwtSecret } = await import('./auth-edge');
    const { payload } = await jwtVerify(token, getJwtSecret());
    return payload.purpose === '2fa' ? Number(payload.sub) : null;
  } catch {
    return null;
  }
}
