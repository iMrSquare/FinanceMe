import { NextResponse } from 'next/server';
import { getDb, renombrarCategoriaEnUso, setOpcionesCategoria } from '@/lib/db';
import { getSession, canEdit, puedeVerHogar } from '@/lib/auth';
import { leerOpcionesCategoria } from '@/lib/categoriasApi';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !canEdit(session.role) || !puedeVerHogar(session.role)) {
    return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  }
  const { id } = await params;
  const body = await req.json();
  const { color, icono } = body;
  const db = getDb();
  const prev = db.prepare('SELECT nombre, tipo, sistema FROM categorias WHERE id = ?').get(id) as
    { nombre: string; tipo: string; sistema: string | null } | undefined;
  if (!prev) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  // Las categorías del sistema (Luz, Agua) no cambian de nombre: las usan los Registros
  const nombre = prev.sistema ? prev.nombre : (typeof body.nombre === 'string' ? body.nombre.trim() : '');
  if (!nombre) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 });
  if (nombre !== prev.nombre && db.prepare('SELECT 1 FROM categorias WHERE tipo = ? AND lower(nombre) = lower(?) AND id <> ?').get(prev.tipo, nombre, id)) {
    return NextResponse.json({ error: 'Ya existe una con ese nombre' }, { status: 409 });
  }
  db.prepare('UPDATE categorias SET nombre=?, color=?, icono=COALESCE(?, icono) WHERE id=?').run(nombre, color, typeof icono === 'string' && icono ? icono : null, id);
  if (prev.tipo === 'gasto') {
    // En las del sistema no se puede ocultar ni ignorar
    const op = leerOpcionesCategoria(body);
    setOpcionesCategoria(null, Number(id), prev.sistema ? { grupo_id: op.grupo_id } : op);
  }
  if (nombre !== prev.nombre) {
    if (prev.tipo === 'gasto') renombrarCategoriaEnUso(null, prev.nombre, nombre);
    else {
      db.prepare('UPDATE prestamos SET categoria=? WHERE categoria=?').run(nombre, prev.nombre);
      db.prepare('UPDATE gastos SET banco=? WHERE banco=?').run(nombre, prev.nombre);
      db.prepare('UPDATE fijos SET banco=? WHERE banco=?').run(nombre, prev.nombre);
      db.prepare('UPDATE presupuesto_auto SET banco=? WHERE banco=?').run(nombre, prev.nombre);
    }
  }
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session || !canEdit(session.role) || !puedeVerHogar(session.role)) {
    return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  }
  const { id } = await params;
  const db = getDb();
  const c = db.prepare('SELECT sistema FROM categorias WHERE id = ?').get(id) as { sistema: string | null } | undefined;
  if (c?.sistema) return NextResponse.json({ error: 'Luz y Agua son categorías del sistema: no se pueden eliminar' }, { status: 400 });
  db.prepare('DELETE FROM categorias WHERE id=?').run(id);
  return NextResponse.json({ ok: true });
}
