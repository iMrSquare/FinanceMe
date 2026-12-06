import { NextResponse } from 'next/server';
import { getDb, sincronizarRegistro, desvincularRegistro } from '@/lib/db';
import { requireEditor } from '@/lib/auth';

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  const { nombre, importe, kwh, fecha_lectura_inicio, fecha_lectura_fin, fecha_cobro, precio_kwh, compania } = await req.json();
  const db = getDb();
  db.prepare(
    'UPDATE registro_luz SET nombre=?, importe=?, kwh=?, fecha_lectura_inicio=?, fecha_lectura_fin=?, fecha_cobro=?, precio_kwh=?, compania=? WHERE id=?'
  ).run(nombre, importe ?? 0, kwh ?? null, fecha_lectura_inicio ?? null, fecha_lectura_fin ?? null, fecha_cobro ?? null, precio_kwh ?? null, compania ?? null, id);
  return NextResponse.json({ ok: true, vinculo: sincronizarRegistro('luz', Number(id)) });
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { id } = await params;
  // Su línea del Mes vuelve a la previsión del Presupuesto (o se borra si la creó el registro)
  const aviso = desvincularRegistro('luz', Number(id));
  const db = getDb();
  db.prepare('DELETE FROM registro_luz WHERE id=?').run(id);
  if (aviso) return NextResponse.json({ ok: true, mesBloqueado: aviso });
  return NextResponse.json({ ok: true });
}
