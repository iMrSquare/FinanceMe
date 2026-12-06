import { NextRequest, NextResponse } from 'next/server';
import { getSession, verifyPassword } from '@/lib/auth';
import { getUserById, setTotpRecovery } from '@/lib/db';
import { generarCodigosRecuperacion, hashRecuperacion } from '@/lib/totp';

/** Genera 10 códigos de recuperación nuevos; los anteriores dejan de valer (pide la contraseña) */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const user = getUserById(session.id);
  if (!user) return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
  if (!user.totp_enabled) return NextResponse.json({ error: 'La verificación en dos pasos no está activada' }, { status: 400 });
  const { password } = await request.json().catch(() => ({ password: '' }));
  if (!password || !verifyPassword(String(password), user.password_hash)) {
    return NextResponse.json({ error: 'La contraseña no es correcta' }, { status: 400 });
  }
  const codigos = generarCodigosRecuperacion();
  setTotpRecovery(user.id, codigos.map(hashRecuperacion));
  return NextResponse.json({ ok: true, codigos });
}
