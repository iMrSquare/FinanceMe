import { NextResponse } from 'next/server';
import { getDb, sincronizarRegistro, desvincularRegistro } from '@/lib/db';
import { requireEditor } from '@/lib/auth';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const { nombre, importe, m3, fecha_lectura_inicio, fecha_lectura_fin, fecha_cobro, compania } = await req.json();
  const db = getDb();
  db.prepare(
    'UPDATE registro_agua SET nombre=?, importe=?, m3=?, fecha_lectura_inicio=?, fecha_lectura_fin=?, fecha_cobro=?, compania=? WHERE id=?'
  ).run(nombre, importe ?? 0, m3 ?? null, fecha_lectura_inicio ?? null, fecha_lectura_fin ?? null, fecha_cobro ?? null, compania ?? null, id);
  return NextResponse.json({ ok: true, vinculo: sincronizarRegistro('agua', Number(id)) });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  // Su línea del Mes vuelve a la previsión del Presupuesto (o se borra si la creó el registro)
  const aviso = desvincularRegistro('agua', Number(id));
  const db = getDb();
  db.prepare('DELETE FROM registro_agua WHERE id=?').run(id);
  if (aviso) return NextResponse.json({ ok: true, mesBloqueado: aviso });
  return NextResponse.json({ ok: true });
}
