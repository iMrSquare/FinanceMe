import { NextResponse } from 'next/server';
import { bloqueoEnlace, deleteGasto, getMesIdDeGasto, isMesBloqueado, setGastoCobrado, updateGasto } from '@/lib/db';
import { requireEditor } from '@/lib/auth';
import { conBloqueo } from '@/lib/conBloqueo';

/** El mes del gasto de Hogar, o la respuesta de error si no existe o está bloqueado */
function comprobar(id: number): NextResponse | null {
  const mesId = getMesIdDeGasto(id);
  if (mesId == null) return NextResponse.json({ error: 'Gasto no encontrado' }, { status: 404 });
  if (isMesBloqueado(mesId)) return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  // Lo enlazado con un gasto de Personal cambia también allí
  const enlace = bloqueoEnlace(id);
  return enlace ? NextResponse.json({ error: enlace }, { status: 403 }) : null;
}

async function manejarPUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const id = Number((await params).id);
  const error = comprobar(id);
  if (error) return error;
  const { gasto, fecha, categoria, banco, importe, comentario } = await req.json();
  updateGasto(id, { gasto, fecha: fecha ?? null, categoria: categoria ?? null, banco: banco ?? null, importe: importe ?? 0, comentario: comentario ?? null });
  return NextResponse.json({ ok: true });
}

// Check «ya ha venido» del gasto
async function manejarPATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const id = Number((await params).id);
  const error = comprobar(id);
  if (error) return error;
  const { cobrado } = await req.json();
  setGastoCobrado(id, !!cobrado);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const id = Number((await params).id);
  const error = comprobar(id);
  if (error) return error;
  deleteGasto(id);
  return NextResponse.json({ ok: true });
}

export const PUT = conBloqueo(manejarPUT);

export const PATCH = conBloqueo(manejarPATCH);
