import { NextResponse } from 'next/server';
import { createCategoria, existeCategoria, getCategorias, getDb, HOGAR } from '@/lib/db';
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

/** Categoría de gasto del Hogar, o compañía de luz o agua (tipo 'luz' | 'agua') */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session || !canEdit(session.role) || !puedeVerHogar(session.role)) {
    return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  }
  const body = await req.json();
  const { tipo, color, icono } = body;
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  if (!tipo || !nombre) return NextResponse.json({ error: 'tipo y nombre requeridos' }, { status: 400 });
  if (tipo === 'luz' || tipo === 'agua') {
    const db = getDb();
    if (db.prepare('SELECT 1 FROM hogar_categorias_v1 WHERE tipo = ? AND lower(nombre) = lower(?)').get(tipo, nombre)) {
      return NextResponse.json({ error: 'Ya existe una con ese nombre' }, { status: 409 });
    }
    const id = Number(db.prepare('INSERT INTO hogar_categorias_v1 (tipo, nombre, color) VALUES (?, ?, ?)').run(tipo, nombre, color ?? '#e5e7eb').lastInsertRowid);
    return NextResponse.json({ id }, { status: 201 });
  }
  if (tipo !== 'gasto') return NextResponse.json({ error: 'Las cuentas se crean en Cuentas' }, { status: 400 });
  if (existeCategoria(HOGAR, nombre)) return NextResponse.json({ error: 'Ya existe una con ese nombre' }, { status: 409 });
  const id = createCategoria(HOGAR, nombre, color ?? '#e5e7eb', typeof icono === 'string' && icono ? icono : null, leerOpcionesCategoria(body));
  return NextResponse.json({ id }, { status: 201 });
}
