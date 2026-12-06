import { NextRequest, NextResponse } from 'next/server';
import { getSession, verifyPassword } from '@/lib/auth';
import { disableTotp, getUserById } from '@/lib/db';

/** Desactiva la verificación en dos pasos de tu cuenta (pide la contraseña) */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const user = getUserById(session.id);
  if (!user) return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
  if (user.totp_required) {
    return NextResponse.json({ error: 'Un administrador ha hecho obligatoria la verificación en dos pasos en tu cuenta' }, { status: 403 });
  }
  const { password } = await request.json().catch(() => ({ password: '' }));
  if (!password || !verifyPassword(String(password), user.password_hash)) {
    return NextResponse.json({ error: 'La contraseña no es correcta' }, { status: 400 });
  }
  disableTotp(user.id);
  return NextResponse.json({ ok: true });
}
