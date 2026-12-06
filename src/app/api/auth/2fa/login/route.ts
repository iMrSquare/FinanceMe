import { NextRequest, NextResponse } from 'next/server';
import { getUserById, rutaInicio, setTotpLastStep, setTotpRecovery, toSessionUser } from '@/lib/db';
import { AUTH_COOKIE_NAME, AUTH_COOKIE_OPTIONS, DOS_PASOS_COOKIE, leerTokenDosPasos } from '@/lib/auth';
import { createToken } from '@/lib/auth-edge';
import { bloqueado, esCodigoRecuperacion, limpiarFallos, registrarFallo, usarRecuperacion, verificarCodigo } from '@/lib/totp';

/** Segundo paso del inicio de sesión: código de la app o código de recuperación */
export async function POST(request: NextRequest) {
  const userId = await leerTokenDosPasos(request.cookies.get(DOS_PASOS_COOKIE)?.value);
  if (!userId) {
    return NextResponse.json({ error: 'La verificación ha caducado. Vuelve a introducir tu contraseña.', caducado: true }, { status: 401 });
  }
  const user = getUserById(userId);
  if (!user || !user.totp_enabled || !user.totp_secret) {
    return NextResponse.json({ error: 'La verificación ha caducado. Vuelve a introducir tu contraseña.', caducado: true }, { status: 401 });
  }
  if (bloqueado(user.id)) {
    return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' }, { status: 429 });
  }

  const { code } = await request.json().catch(() => ({ code: '' }));
  const codigo = String(code ?? '').trim();

  let valido = false;
  let quedan: number | undefined;
  if (esCodigoRecuperacion(codigo)) {
    const resto = usarRecuperacion(user, codigo);
    if (resto) { setTotpRecovery(user.id, resto); valido = true; quedan = resto.length; }
  } else {
    const paso = verificarCodigo(user.totp_secret, codigo, user.totp_last_step);
    if (paso !== null) { setTotpLastStep(user.id, paso); valido = true; }
  }

  if (!valido) {
    registrarFallo(user.id);
    return NextResponse.json({ error: 'El código no es correcto' }, { status: 401 });
  }
  limpiarFallos(user.id);

  const response = NextResponse.json({
    ok: true,
    mustChangePassword: user.must_change_password === 1,
    inicio: rutaInicio(user),
    recuperacionRestante: quedan,
  });
  response.cookies.set(AUTH_COOKIE_NAME, await createToken(toSessionUser(user)), AUTH_COOKIE_OPTIONS);
  response.cookies.set(DOS_PASOS_COOKIE, '', { path: '/api/auth/2fa', maxAge: 0 });
  return response;
}
