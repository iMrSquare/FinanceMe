import { NextResponse } from 'next/server';
import { requireEditor } from '@/lib/auth';
import { deleteHucha, getHucha, updateHucha } from '@/lib/db';
import { parseHuchaBody } from '@/lib/huchas';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const id = Number((await params).id);
  const parsed = parseHuchaBody(await request.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!updateHucha(id, parsed.data)) return NextResponse.json({ error: 'Hucha no encontrada' }, { status: 404 });
  return NextResponse.json(getHucha(id));
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  if (!deleteHucha(Number((await params).id))) return NextResponse.json({ error: 'Hucha no encontrada' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
