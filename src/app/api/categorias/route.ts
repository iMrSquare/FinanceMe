import { NextResponse } from 'next/server';
import { getDb, getCategorias, setOpcionesCategoria } from '@/lib/db';
import { sugerirIcono } from '@/lib/categoryIcons';
import { getSession, canEdit, puedeVerHogar, requireHogar } from '@/lib/auth';
import { leerOpcionesCategoria } from '@/lib/categoriasApi';

export async function GET(req: Request) {
  const auth = await requireHogar();
  if (auth instanceof NextResponse) return auth;
  const { searchParams } = new URL(req.url);
  const tipo = searchParams.get('tipo') as 'gasto' | 'prestamo' | 'luz' | 'agua' | null;
  if (!tipo) return NextResponse.json({ error: 'tipo requerido' }, { status: 400 });
  return NextResponse.json(getCategorias(tipo));
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || !canEdit(session.role) || !puedeVerHogar(session.role)) {
    return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  }
  const body = await req.json();
  const { tipo, color, icono } = body;
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  if (!tipo || !nombre) return NextResponse.json({ error: 'tipo y nombre requeridos' }, { status: 400 });
  const db = getDb();
  if (db.prepare('SELECT 1 FROM categorias WHERE tipo = ? AND lower(nombre) = lower(?)').get(tipo, nombre)) {
    return NextResponse.json({ error: 'Ya existe una con ese nombre' }, { status: 409 });
  }
  const id = Number(db.prepare(
    'INSERT INTO categorias (tipo, nombre, color, icono) VALUES (?, ?, ?, ?)'
  ).run(tipo, nombre, color ?? '#e5e7eb', typeof icono === 'string' && icono ? icono : tipo === 'gasto' ? sugerirIcono(nombre) : null).lastInsertRowid);
  if (tipo === 'gasto') setOpcionesCategoria(null, id, leerOpcionesCategoria(body));
  return NextResponse.json({ id }, { status: 201 });
}
