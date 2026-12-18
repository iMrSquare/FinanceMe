import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { updatePersonalIngresoMes, deletePersonalIngresoMes, getPersonalIngresoMesRef, isPersonalMesBloqueado } from '@/lib/db';
import { conBloqueo } from '@/lib/conBloqueo';

async function manejarPUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { id } = await params;
  const ref = getPersonalIngresoMesRef(Number(id), session.id);
  if (ref && isPersonalMesBloqueado(session.id, ref.anio, ref.mes)) {
    return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  }
  const { concepto, importe, fecha, comentario, banco } = await request.json();

  updatePersonalIngresoMes(Number(id), session.id, {
    concepto: concepto.trim(),
    importe: Number(importe),
    fecha: fecha || null,
    comentario: comentario || null,
    banco: typeof banco === 'string' && banco ? banco : null,
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { id } = await params;
  const ref = getPersonalIngresoMesRef(Number(id), session.id);
  if (ref && isPersonalMesBloqueado(session.id, ref.anio, ref.mes)) {
    return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  }
  deletePersonalIngresoMes(Number(id), session.id);

  return NextResponse.json({ ok: true });
}

export const PUT = conBloqueo(manejarPUT);
