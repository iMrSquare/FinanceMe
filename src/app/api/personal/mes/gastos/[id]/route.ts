import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { updatePersonalGastoMes, deletePersonalGastoMes, getPersonalGastoMesRef, isPersonalMesBloqueado, setPersonalGastoMesCobrado, bloqueoEnlace, enlazarConHogar, desenlazarDeHogar, getPersonalGastoMes } from '@/lib/db';
import { leerEnlace } from '@/lib/enlaces';
import { conBloqueo } from '@/lib/conBloqueo';

/** El gasto no se puede tocar si su mes, o el de lo enlazado en el Hogar, está bloqueado */
function bloqueo(id: number, userId: number): NextResponse | null {
  const ref = getPersonalGastoMesRef(id, userId);
  if (ref && isPersonalMesBloqueado(userId, ref.anio, ref.mes)) return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  const enlace = bloqueoEnlace(id);
  return enlace ? NextResponse.json({ error: enlace }, { status: 403 }) : null;
}

async function manejarPUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { id } = await params;
  const bloqueado = bloqueo(Number(id), session.id);
  if (bloqueado) return bloqueado;
  const body = await request.json();
  const { concepto, importe, categoria, banco, fecha, comentario } = body;
  // enlace: sin la clave no cambia; null lo quita; 'aportacion' | 'pagado_por_mi' lo pone (o lo cambia)
  const enlace = 'enlace' in body ? leerEnlace(body.enlace) : undefined;
  if (enlace === false) return NextResponse.json({ error: 'Enlace no válido' }, { status: 400 });

  updatePersonalGastoMes(Number(id), session.id, {
    concepto: concepto.trim(),
    importe: Number(importe),
    categoria: categoria || null,
    banco: banco || null,
    fecha: fecha || null,
    comentario: comentario || null,
  });
  if (enlace === null) desenlazarDeHogar(session.id, Number(id));
  else if (enlace && getPersonalGastoMes(Number(id), session.id)?.enlace_tipo !== enlace) {
    const error = enlazarConHogar(session.id, Number(id), enlace, typeof body.categoria_hogar === 'string' ? body.categoria_hogar : null);
    if (error) return NextResponse.json({ error }, { status: 403 });
  }

  return NextResponse.json({ ok: true });
}

// Check «ya ha venido» del gasto
async function manejarPATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { id } = await params;
  const bloqueado = bloqueo(Number(id), session.id);
  if (bloqueado) return bloqueado;
  const { cobrado } = await request.json();
  setPersonalGastoMesCobrado(Number(id), session.id, Boolean(cobrado));

  return NextResponse.json({ ok: true });
}

export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { id } = await params;
  const bloqueado = bloqueo(Number(id), session.id);
  if (bloqueado) return bloqueado;
  deletePersonalGastoMes(Number(id), session.id);

  return NextResponse.json({ ok: true });
}

export const PUT = conBloqueo(manejarPUT);

export const PATCH = conBloqueo(manejarPATCH);
