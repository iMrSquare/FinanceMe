import { NextResponse } from 'next/server';
import { getDb, getMesIdDeGasto, isMesBloqueado } from '@/lib/db';
import { requireEditor } from '@/lib/auth';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const mesId = getMesIdDeGasto(Number(id));
  if (mesId != null && isMesBloqueado(mesId)) {
    return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  }
  const body = await req.json();
  const { gasto, fecha, categoria, banco, importe, comentario } = body;
  const db = getDb();
  // Una línea vinculada a un Registro toma el importe de él: aquí no se cambia
  db.prepare(
    'UPDATE gastos SET gasto=?, fecha=?, categoria=?, banco=?, importe=CASE WHEN registro_id IS NULL THEN ? ELSE importe END, comentario=? WHERE id=?'
  ).run(gasto, fecha ?? null, categoria ?? null, banco ?? null, importe ?? 0, comentario ?? null, id);
  return NextResponse.json({ ok: true });
}

// Check «ya ha venido» del gasto
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const mesId = getMesIdDeGasto(Number(id));
  if (mesId != null && isMesBloqueado(mesId)) {
    return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  }
  const { cobrado } = await req.json();
  getDb().prepare('UPDATE gastos SET cobrado = ? WHERE id = ?').run(cobrado ? 1 : 0, id);
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const mesId = getMesIdDeGasto(Number(id));
  if (mesId != null && isMesBloqueado(mesId)) {
    return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  }
  const db = getDb();
  db.prepare('DELETE FROM gastos WHERE id=?').run(id);
  return NextResponse.json({ ok: true });
}
