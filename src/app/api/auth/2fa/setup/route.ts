import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import { getSession } from '@/lib/auth';
import { getUserById, setTotpPending } from '@/lib/db';
import { claveLegible, generarClave, urlOtpauth } from '@/lib/totp';

/** Prepara una clave nueva (pendiente hasta que se confirme con un código) y devuelve su QR */
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const user = getUserById(session.id);
  if (!user) return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
  if (user.totp_enabled) return NextResponse.json({ error: 'La verificación en dos pasos ya está activada' }, { status: 400 });

  const clave = generarClave();
  setTotpPending(user.id, clave);
  const url = urlOtpauth(clave, user.username);
  const qr = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } });
  return NextResponse.json({ qr, clave: claveLegible(clave), url });
}
