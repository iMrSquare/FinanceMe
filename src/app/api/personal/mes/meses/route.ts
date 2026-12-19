import { NextRequest, NextResponse } from 'next/server';
import { getSession, verifyPassword } from '@/lib/auth';
import { llenarMesConPrevisto } from '@/lib/previstoMes';
import { createPersonalMes, personalMesExists, deletePersonalMes, getUserById, isPersonalMesBloqueado } from '@/lib/db';

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { mes, anio, previsto = false } = await request.json();
  if (!mes || !anio) return NextResponse.json({ error: 'Parámetros requeridos' }, { status: 400 });

  const mesNum = Number(mes);
  const anioNum = Number(anio);

  if (!Number.isInteger(mesNum) || mesNum < 1 || mesNum > 12 || !Number.isInteger(anioNum) || anioNum < 1900 || anioNum > 2999) {
    return NextResponse.json({ error: 'Mes no válido' }, { status: 400 });
  }

  if (personalMesExists(session.id, mesNum, anioNum)) {
    return NextResponse.json({ error: 'Este mes ya está creado' }, { status: 409 });
  }

  // El mes nace vacío; con «Rellenar con el Previsto», lo del Plan entra como pendiente
  createPersonalMes(session.id, mesNum, anioNum);
  const previstas = previsto === true ? llenarMesConPrevisto({ userId: session.id }, anioNum, mesNum) : 0;

  return NextResponse.json({ ok: true, anio: anioNum, mes: mesNum, previstas });
}

// Elimina el mes y todos sus movimientos. Exige la contraseña del usuario y que el mes esté desbloqueado
export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { mes, anio, password } = await request.json().catch(() => ({}));
  const mesNum = Number(mes);
  const anioNum = Number(anio);
  if (!personalMesExists(session.id, mesNum, anioNum)) return NextResponse.json({ error: 'El mes no existe' }, { status: 404 });
  if (isPersonalMesBloqueado(session.id, anioNum, mesNum)) {
    return NextResponse.json({ error: 'El mes está bloqueado: desbloquéalo antes de eliminarlo' }, { status: 409 });
  }
  const user = getUserById(session.id);
  if (!user || typeof password !== 'string' || !verifyPassword(password, user.password_hash)) {
    return NextResponse.json({ error: 'La contraseña no es correcta' }, { status: 403 });
  }
  deletePersonalMes(session.id, mesNum, anioNum);
  return NextResponse.json({ ok: true });
}
