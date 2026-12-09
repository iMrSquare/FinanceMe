import { NextResponse } from 'next/server';
import { deleteCategoria, existeCategoria, getCategoria, getDb, setOpcionesCategoria, updateCategoria, HOGAR } from '@/lib/db';
import { getSession, canEdit, puedeVerHogar } from '@/lib/auth';
import { leerOpcionesCategoria } from '@/lib/categoriasApi';

// Las compañías de luz y agua (tipo 'luz' | 'agua') siguen en su tabla de siempre; lo demás son categorías de gasto del Hogar
const esCompania = (tipo: unknown) => tipo === 'luz' || tipo === 'agua';

async function permiso(): Promise<NextResponse | null> {
  const session = await getSession();
  return !session || !canEdit(session.role) || !puedeVerHogar(session.role) ? NextResponse.json({ error: 'Sin permisos' }, { status: 403 }) : null;
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const sin = await permiso();
  if (sin) return sin;
  const id = Number((await params).id);
  const body = await req.json();
  const { color, icono } = body;
  const nombreNuevo = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  if (esCompania(body.tipo)) {
    if (!nombreNuevo) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 });
    const db = getDb();
    if (db.prepare('SELECT 1 FROM hogar_categorias_v1 WHERE tipo = ? AND lower(nombre) = lower(?) AND id <> ?').get(body.tipo, nombreNuevo, id)) {
      return NextResponse.json({ error: 'Ya existe una con ese nombre' }, { status: 409 });
    }
    const ok = db.prepare('UPDATE hogar_categorias_v1 SET nombre = ?, color = ? WHERE id = ? AND tipo = ?').run(nombreNuevo, color, id, body.tipo).changes > 0;
    return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  }
  const prev = getCategoria(id, HOGAR);
  if (!prev) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  // Las categorías del sistema (Luz, Agua) no cambian de nombre: las usan los Registros
  const nombre = prev.sistema ? prev.nombre : nombreNuevo;
  if (!nombre) return NextResponse.json({ error: 'Nombre requerido' }, { status: 400 });
  if (existeCategoria(HOGAR, nombre, id)) return NextResponse.json({ error: 'Ya existe una con ese nombre' }, { status: 409 });
  updateCategoria(HOGAR, id, nombre, color, typeof icono === 'string' && icono ? icono : null);
  // En las del sistema no se puede ocultar ni ignorar
  const op = leerOpcionesCategoria(body);
  setOpcionesCategoria(HOGAR, id, prev.sistema ? { grupo_id: op.grupo_id } : op);
  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const sin = await permiso();
  if (sin) return sin;
  const id = Number((await params).id);
  const tipo = new URL(req.url).searchParams.get('tipo');
  if (esCompania(tipo)) {
    getDb().prepare('DELETE FROM hogar_categorias_v1 WHERE id = ? AND tipo = ?').run(id, tipo);
    return NextResponse.json({ ok: true });
  }
  const c = getCategoria(id, HOGAR);
  if (c?.sistema) return NextResponse.json({ error: 'Luz y Agua son categorías del sistema: no se pueden eliminar' }, { status: 400 });
  deleteCategoria(HOGAR, id);
  return NextResponse.json({ ok: true });
}
