import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { activarPersonal } from '@/lib/db';

// «Empezar a usar Personal»: hasta entonces, el usuario solo ve el Hogar
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  activarPersonal(session.id);
  return NextResponse.json({ ok: true });
}
