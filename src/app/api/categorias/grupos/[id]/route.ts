import { NextResponse } from 'next/server';
import { getSession, canEdit, puedeVerHogar } from '@/lib/auth';
import { editarGrupo, borrarGrupo } from '@/lib/categoriasApi';

async function permiso() {
  const session = await getSession();
  return !!session && canEdit(session.role) && puedeVerHogar(session.role);
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await permiso())) return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  return editarGrupo(null, Number((await params).id), req);
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await permiso())) return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  return borrarGrupo(null, Number((await params).id));
}
