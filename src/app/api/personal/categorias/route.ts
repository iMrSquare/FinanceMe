import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPersonalCategorias, createPersonalCategoria } from '@/lib/db';
import { leerOpcionesCategoria } from '@/lib/categoriasApi';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return NextResponse.json(getPersonalCategorias(session.id));
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const body = await request.json();
  const { nombre, color, icono } = body;
  if (!nombre?.trim()) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 });
  try {
    const id = createPersonalCategoria(session.id, nombre.trim(), color || '#6366f1', typeof icono === 'string' ? icono : null, leerOpcionesCategoria(body));
    return NextResponse.json({ ok: true, id });
  } catch {
    return NextResponse.json({ error: 'Ya existe una categoría con ese nombre' }, { status: 409 });
  }
}
