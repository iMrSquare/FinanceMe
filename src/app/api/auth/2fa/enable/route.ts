import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { enableTotp, getUserById } from '@/lib/db';
import { bloqueado, generarCodigosRecuperacion, hashRecuperacion, limpiarFallos, registrarFallo, verificarCodigo } from '@/lib/totp';

/** Confirma la clave pendiente con un código de la app; devuelve los 10 códigos de recuperación */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const user = getUserById(session.id);
  if (!user) return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
  if (user.totp_enabled) return NextResponse.json({ error: 'La verificación en dos pasos ya está activada' }, { status: 400 });
  if (!user.totp_pending) return NextResponse.json({ error: 'Vuelve a empezar la configuración' }, { status: 400 });
  if (bloqueado(user.id)) return NextResponse.json({ error: 'Demasiados intentos. Espera unos minutos y vuelve a probar.' }, { status: 429 });

  const { code } = await request.json().catch(() => ({ code: '' }));
  const paso = verificarCodigo(user.totp_pending, String(code ?? ''));
  if (paso === null) {
    registrarFallo(user.id);
    return NextResponse.json({ error: 'El código no es correcto. Comprueba que la hora del móvil esté bien.' }, { status: 400 });
  }
  limpiarFallos(user.id);

  const codigos = generarCodigosRecuperacion();
  enableTotp(user.id, user.totp_pending, codigos.map(hashRecuperacion), paso);
  return NextResponse.json({ ok: true, codigos });
}
