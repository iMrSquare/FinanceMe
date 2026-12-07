import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPersonalBancos, createPersonalBanco } from '@/lib/db';
import { leerCuenta } from '@/lib/cuentasApi';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return NextResponse.json(getPersonalBancos(session.id));
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const d = leerCuenta(await request.json().catch(() => ({})));
  if (typeof d === 'string') return NextResponse.json({ error: d }, { status: 400 });
  if (getPersonalBancos(session.id).some(b => b.nombre.toLowerCase() === d.nombre.toLowerCase())) {
    return NextResponse.json({ error: 'Ya existe una cuenta con ese nombre' }, { status: 409 });
  }
  return NextResponse.json({ ok: true, id: createPersonalBanco(session.id, d) });
}
