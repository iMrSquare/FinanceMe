import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { editarGrupo, borrarGrupo } from '@/lib/categoriasApi';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return editarGrupo({ userId: session.id }, Number((await params).id), req);
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return borrarGrupo({ userId: session.id }, Number((await params).id));
}
