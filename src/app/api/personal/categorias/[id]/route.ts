import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { updatePersonalCategoria, deletePersonalCategoria } from '@/lib/db';
import { leerOpcionesCategoria } from '@/lib/categoriasApi';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const { id } = await params;
  const body = await request.json();
  const { nombre, color, icono } = body;
  if (!nombre?.trim()) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 });
  try {
    updatePersonalCategoria(Number(id), session.id, nombre.trim(), color || '#6366f1', typeof icono === 'string' ? icono : null, leerOpcionesCategoria(body));
  } catch {
    return NextResponse.json({ error: 'Ya existe una categoría con ese nombre' }, { status: 409 });
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const { id } = await params;
  deletePersonalCategoria(Number(id), session.id);
  return NextResponse.json({ ok: true });
}
