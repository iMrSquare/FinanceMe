import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPersonalIngresosMes, createPersonalIngresoMes, isPersonalMesBloqueado } from '@/lib/db';
import { conBloqueo } from '@/lib/conBloqueo';

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { searchParams } = request.nextUrl;
  const anio = Number(searchParams.get('anio'));
  const mes = Number(searchParams.get('mes'));
  if (!anio || !mes) return NextResponse.json({ error: 'Parámetros requeridos' }, { status: 400 });

  return NextResponse.json(getPersonalIngresosMes(session.id, anio, mes));
}

async function manejarPOST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { anio, mes, concepto, importe, fecha, comentario, banco } = await request.json();
  if (!anio || !mes || !concepto?.trim() || importe == null) {
    return NextResponse.json({ error: 'Campos requeridos' }, { status: 400 });
  }
  if (isPersonalMesBloqueado(session.id, Number(anio), Number(mes))) {
    return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  }

  createPersonalIngresoMes(session.id, Number(anio), Number(mes), {
    concepto: concepto.trim(),
    importe: Number(importe),
    fecha: fecha || null,
    comentario: comentario || null,
    banco: typeof banco === 'string' && banco ? banco : null,
  });

  return NextResponse.json({ ok: true });
}

export const POST = conBloqueo(manejarPOST);
