import crypto from 'crypto';
import type { DbUser } from './db';

/**
 * Verificación en dos pasos con TOTP (RFC 6238): códigos de 6 dígitos que cambian cada 30 s,
 * compatibles con Google Authenticator, 1Password, Authy, etc.
 */

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASO = 30;
const DIGITOS = 6;
export const EMISOR = 'FinanceMe';

function base32Encode(buf: Buffer): string {
  let bits = 0, valor = 0, out = '';
  for (const byte of buf) {
    valor = (valor << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALFABETO[(valor >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALFABETO[(valor << (5 - bits)) & 31];
  return out;
}

function base32Decode(texto: string): Buffer {
  const limpio = texto.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0, valor = 0;
  const out: number[] = [];
  for (const c of limpio) {
    const i = ALFABETO.indexOf(c);
    if (i < 0) continue;
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) {
      out.push((valor >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** Clave nueva de 160 bits en base32 */
export function generarClave(): string {
  return base32Encode(crypto.randomBytes(20));
}

/** La clave en grupos de 4 para copiarla a mano */
export function claveLegible(clave: string): string {
  return clave.match(/.{1,4}/g)?.join(' ') ?? clave;
}

function codigoEnPaso(clave: string, paso: number): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(paso));
  const hmac = crypto.createHmac('sha1', base32Decode(clave)).update(contador).digest();
  const desplazamiento = hmac[hmac.length - 1] & 0xf;
  const numero = (hmac.readUInt32BE(desplazamiento) & 0x7fffffff) % 10 ** DIGITOS;
  return String(numero).padStart(DIGITOS, '0');
}

export function pasoActual(ahora = Date.now()): number {
  return Math.floor(ahora / 1000 / PASO);
}

/**
 * Comprueba un código con una ventana de ±1 paso (por si el reloj del móvil va algo desfasado).
 * Devuelve el paso que coincide, o null. `ultimoPaso` evita reutilizar un código ya aceptado.
 */
export function verificarCodigo(clave: string, codigo: string, ultimoPaso = 0): number | null {
  const limpio = codigo.replace(/\s/g, '');
  if (!/^\d{6}$/.test(limpio)) return null;
  const actual = pasoActual();
  for (const delta of [0, -1, 1]) {
    const paso = actual + delta;
    if (paso <= ultimoPaso) continue;
    const esperado = codigoEnPaso(clave, paso);
    if (crypto.timingSafeEqual(Buffer.from(esperado), Buffer.from(limpio))) return paso;
  }
  return null;
}

/** URL otpauth:// que se codifica en el QR */
export function urlOtpauth(clave: string, usuario: string): string {
  const etiqueta = encodeURIComponent(`${EMISOR}:${usuario}`);
  return `otpauth://totp/${etiqueta}?secret=${clave}&issuer=${encodeURIComponent(EMISOR)}&algorithm=SHA1&digits=${DIGITOS}&period=${PASO}`;
}

// ── Códigos de recuperación ──

function normalizarRecuperacion(codigo: string): string {
  return codigo.replace(/[\s-]/g, '').toLowerCase();
}

export function hashRecuperacion(codigo: string): string {
  return crypto.createHash('sha256').update(normalizarRecuperacion(codigo)).digest('hex');
}

/** 10 códigos de un solo uso con el formato xxxxx-xxxxx */
export function generarCodigosRecuperacion(n = 10): string[] {
  const letras = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: n }, () => {
    const bytes = crypto.randomBytes(10);
    const s = Array.from(bytes, b => letras[b % letras.length]).join('');
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}

export function recuperacionRestante(u: Pick<DbUser, 'totp_recovery'>): string[] {
  try { return u.totp_recovery ? (JSON.parse(u.totp_recovery) as string[]) : []; } catch { return []; }
}

/** Si el código de recuperación es válido, devuelve la lista sin él (ya no vale); si no, null */
export function usarRecuperacion(u: Pick<DbUser, 'totp_recovery'>, codigo: string): string[] | null {
  const hashes = recuperacionRestante(u);
  const h = hashRecuperacion(codigo);
  const i = hashes.indexOf(h);
  if (i < 0) return null;
  return hashes.filter((_, j) => j !== i);
}

/** Parece un código de recuperación (letras) y no un código de la app (6 cifras) */
export function esCodigoRecuperacion(codigo: string): boolean {
  return normalizarRecuperacion(codigo).length === 10;
}

// ── Intentos fallidos ──
// En memoria, por usuario: tras 5 fallos seguidos hay que esperar 5 minutos.

const MAX_INTENTOS = 5;
const BLOQUEO_MS = 5 * 60 * 1000;
const intentos = new Map<number, { fallos: number; hasta: number }>();

export function bloqueado(userId: number): boolean {
  const r = intentos.get(userId);
  if (!r) return false;
  if (r.hasta && r.hasta > Date.now()) return true;
  if (r.hasta && r.hasta <= Date.now()) intentos.delete(userId);
  return false;
}

export function registrarFallo(userId: number): void {
  const r = intentos.get(userId) ?? { fallos: 0, hasta: 0 };
  r.fallos += 1;
  if (r.fallos >= MAX_INTENTOS) { r.hasta = Date.now() + BLOQUEO_MS; r.fallos = 0; }
  intentos.set(userId, r);
}

export function limpiarFallos(userId: number): void {
  intentos.delete(userId);
}
