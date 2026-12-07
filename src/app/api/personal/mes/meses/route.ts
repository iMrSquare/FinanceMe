import { NextRequest, NextResponse } from 'next/server';
import { getSession, verifyPassword } from '@/lib/auth';
import { llenarMesPersonal } from '@/lib/mesesPersonal';
import {
  createPersonalMes, clearPersonalMesPrevistas,
  personalMesExists, clearPersonalMesGastos, clearPersonalMesIngresos, deletePersonalMes, getUserById, isPersonalMesBloqueado,
} from '@/lib/db';

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { mes, anio, importarFijos, sobrescribir = false } = await request.json();
  if (!mes || !anio) return NextResponse.json({ error: 'Parámetros requeridos' }, { status: 400 });

  const mesNum = Number(mes);
  const anioNum = Number(anio);

  if (!Number.isInteger(mesNum) || mesNum < 1 || mesNum > 12 || !Number.isInteger(anioNum) || anioNum < 1900 || anioNum > 2999) {
    return NextResponse.json({ error: 'Mes no válido' }, { status: 400 });
  }

  const alreadyExists = personalMesExists(session.id, mesNum, anioNum);

  if (sobrescribir && alreadyExists) {
    clearPersonalMesGastos(session.id, mesNum, anioNum);
    clearPersonalMesIngresos(session.id, mesNum, anioNum);
    clearPersonalMesPrevistas(session.id, mesNum, anioNum);
    llenarMesPersonal(session.id, mesNum, anioNum);
    return NextResponse.json({ ok: true, anio: anioNum, mes: mesNum });
  }

  if (alreadyExists) {
    return NextResponse.json({ error: 'Este mes ya está creado' }, { status: 409 });
  }

  createPersonalMes(session.id, mesNum, anioNum);

  if (importarFijos) llenarMesPersonal(session.id, mesNum, anioNum);

  return NextResponse.json({ ok: true, anio: anioNum, mes: mesNum });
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
