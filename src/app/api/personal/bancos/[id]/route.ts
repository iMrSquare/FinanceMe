import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPersonalBancos, updatePersonalBanco, deletePersonalBanco } from '@/lib/db';
import { leerCuenta } from '@/lib/cuentasApi';

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const id = Number((await params).id);
  const d = leerCuenta(await request.json().catch(() => ({})));
  if (typeof d === 'string') return NextResponse.json({ error: d }, { status: 400 });
  const cuentas = getPersonalBancos(session.id);
  if (!cuentas.some(b => b.id === id)) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  if (cuentas.some(b => b.id !== id && b.nombre.toLowerCase() === d.nombre.toLowerCase())) {
    return NextResponse.json({ error: 'Ya existe una cuenta con ese nombre' }, { status: 409 });
  }
  updatePersonalBanco(id, session.id, d);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const { id } = await params;
  deletePersonalBanco(Number(id), session.id);
  return NextResponse.json({ ok: true });
}
