import { NextRequest, NextResponse } from 'next/server';
import { getUserByUsername, rutaInicio, toSessionUser } from '@/lib/db';
import { verifyPassword, verifyPasswordSinUsuario, loginBloqueado, registrarFalloLogin, limpiarFallosLogin, ipCliente, AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, DOS_PASOS_COOKIE, DOS_PASOS_COOKIE_OPTIONS, crearTokenDosPasos } from '@/lib/auth';
import { createToken } from '@/lib/auth-edge';

export async function POST(request: NextRequest) {
  const { username, password } = await request.json();
  if (!username || !password) {
    return NextResponse.json({ error: 'Credenciales requeridas' }, { status: 400 });
  }

  const ip = ipCliente(request.headers);
  const nombre = String(username);
  if (loginBloqueado(ip, nombre)) {
    return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' }, { status: 429 });
  }

  const user = getUserByUsername(nombre);
  const ok = user ? verifyPassword(String(password), user.password_hash) : verifyPasswordSinUsuario(String(password));
  if (!user || !ok) {
    registrarFalloLogin(ip, nombre);
    return NextResponse.json({ error: 'Usuario o contraseña incorrectos' }, { status: 401 });
  }
  limpiarFallosLogin(ip, nombre);

  // Con la verificación en dos pasos activada, todavía no hay sesión: falta el código
  if (user.totp_enabled === 1 && user.totp_secret) {
    const response = NextResponse.json({ ok: true, twoFactor: true });
    response.cookies.set(DOS_PASOS_COOKIE, await crearTokenDosPasos(user.id), DOS_PASOS_COOKIE_OPTIONS);
    response.cookies.delete(AUTH_COOKIE_NAME); // por si quedaba la sesión de otro usuario
    return response;
  }

  const mustChangePassword = user.must_change_password === 1;
  const token = await createToken(toSessionUser(user));

  const response = NextResponse.json({ ok: true, role: user.role, mustChangePassword, inicio: rutaInicio(user) });
  response.cookies.set(AUTH_COOKIE_NAME, token, AUTH_COOKIE_OPTIONS);
  return response;
}
