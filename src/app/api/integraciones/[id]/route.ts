import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { revocarClave } from '@/lib/integraciones';

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSession();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  if (!revocarClave(Number(id), auth.id)) return NextResponse.json({ error: 'No existe' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
