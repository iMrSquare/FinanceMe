import { NextResponse } from 'next/server';
import { requireEditor } from '@/lib/auth';
import { deleteAhorroPrevisto, getAhorroPrevistoLinea, getHucha, updateAhorroPrevisto } from '@/lib/db';
import { parsePrevistoBody } from '@/lib/huchas';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const id = Number((await params).id);
  const parsed = parsePrevistoBody(await request.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!getHucha(parsed.data.hucha_id)) return NextResponse.json({ error: 'Hucha no encontrada' }, { status: 404 });
  if (!updateAhorroPrevisto(id, parsed.data)) return NextResponse.json({ error: 'Línea no encontrada' }, { status: 404 });
  return NextResponse.json(getAhorroPrevistoLinea(id));
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  if (!deleteAhorroPrevisto(Number((await params).id))) return NextResponse.json({ error: 'Línea no encontrada' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
