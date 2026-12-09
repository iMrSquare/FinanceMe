import { NextResponse } from 'next/server';
import { deleteIngreso, getMesIdDeIngreso, isMesBloqueado, updateIngreso } from '@/lib/db';
import { requireEditor } from '@/lib/auth';

function comprobar(id: number): NextResponse | null {
  const mesId = getMesIdDeIngreso(id);
  if (mesId == null) return NextResponse.json({ error: 'Ingreso no encontrado' }, { status: 404 });
  if (isMesBloqueado(mesId)) return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  return null;
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const id = Number((await params).id);
  const error = comprobar(id);
  if (error) return error;
  const { inquilino, aportacion, comentario, fecha, banco } = await req.json();
  updateIngreso(id, { inquilino, aportacion: aportacion ?? 0, comentario: comentario ?? null, fecha: fecha || null, banco: typeof banco === 'string' && banco ? banco : null });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const id = Number((await params).id);
  const error = comprobar(id);
  if (error) return error;
  deleteIngreso(id);
  return NextResponse.json({ ok: true });
}
