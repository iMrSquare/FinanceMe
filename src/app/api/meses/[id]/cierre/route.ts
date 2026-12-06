import { NextResponse } from 'next/server';
import { getSession, canEdit } from '@/lib/auth';
import { cerrarMes } from '@/lib/db';

/**
 * Cierra el mes (y lo bloquea). Body: { hucha_id?, importe? }: con hucha, manda esa parte
 * del sobrante a la hucha (o la retira de ella si el mes cierra en negativo); lo que quede
 * en cuenta pasa al mes siguiente como «Saldo del mes anterior».
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !canEdit(session.role)) {
    return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  }
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const hucha = body?.hucha_id != null ? { hucha_id: Number(body.hucha_id), importe: Number(body.importe) } : null;
  const r = cerrarMes(Number(id), hucha);
  if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
