import { SignJWT, jwtVerify } from 'jose';

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

/** Valores de ejemplo que nunca deben firmar sesiones de verdad */
const SECRETOS_DEBILES = new Set(['change-me-to-a-strong-random-secret', 'financeme-hogar-secret-change-in-production']);
let secreto: Uint8Array | null = null;

/**
 * Secreto con el que se firman las sesiones: JWT_SECRET si es fuerte (32+ caracteres y no es el
 * de ejemplo); si no, uno aleatorio que se genera una vez y se guarda en data/.jwt-secret.
 */
export function getJwtSecret(): Uint8Array {
  if (secreto) return secreto;
  let valor = process.env.JWT_SECRET?.trim() ?? '';
  if (valor.length < 32 || SECRETOS_DEBILES.has(valor)) {
    const fichero = path.join(process.cwd(), 'data', '.jwt-secret');
    try {
      valor = fs.readFileSync(fichero, 'utf8').trim();
    } catch {
      valor = crypto.randomBytes(48).toString('base64');
      fs.mkdirSync(path.dirname(fichero), { recursive: true });
      fs.writeFileSync(fichero, valor, { mode: 0o600 });
    }
    console.warn('[auth] JWT_SECRET falta o es débil: se usa el secreto aleatorio de data/.jwt-secret');
  }
  secreto = new TextEncoder().encode(valor);
  return secreto;
}

export type Role = 'admin' | 'editor' | 'visor';

export type ColorMode = 'light' | 'dark' | 'system';

export interface SessionUser {
  id: number;
  username: string;
  nombre: string;
  role: Role;
  avatarUrl: string | null;
  mustChangePassword?: boolean;
  tutorialSeen?: boolean;
  theme: string;
  colorMode: ColorMode;
  accentPersonal: string | null;
  accentHogar: string | null;
  /** Modo con el que se abre la app al iniciar sesión (se lee en fresco de la BBDD) */
  modoInicio?: 'personal' | 'hogar';
  /** Huella de la contraseña: si cambia, las sesiones anteriores dejan de valer */
  pv?: string;
}

export async function createToken(user: SessionUser): Promise<string> {
  return new SignJWT({
    sub: String(user.id),
    username: user.username,
    nombre: user.nombre,
    role: user.role,
    avatarUrl: user.avatarUrl,
    mustChangePassword: user.mustChangePassword ?? false,
    tutorialSeen: user.tutorialSeen ?? false,
    theme: user.theme,
    colorMode: user.colorMode,
    accentPersonal: user.accentPersonal,
    accentHogar: user.accentHogar,
    pv: user.pv,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(getJwtSecret());
}

export async function verifyToken(token: string): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    // Los tokens con propósito (p. ej. el del segundo paso del 2FA) no son sesiones
    if (payload.purpose) return null;
    return {
      id: Number(payload.sub),
      username: payload.username as string,
      nombre: payload.nombre as string,
      role: payload.role as Role,
      avatarUrl: (payload.avatarUrl as string | null) ?? null,
      mustChangePassword: (payload.mustChangePassword as boolean) ?? false,
      tutorialSeen: (payload.tutorialSeen as boolean) ?? false,
      theme: (payload.theme as string) ?? 'institucional',
      colorMode: (payload.colorMode as ColorMode) ?? 'system',
      accentPersonal: (payload.accentPersonal as string | null) ?? null,
      accentHogar: (payload.accentHogar as string | null) ?? null,
      pv: typeof payload.pv === 'string' ? payload.pv : undefined,
    };
  } catch {
    return null;
  }
}
