import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { createTransferencia, validarTransferencia } from '@/lib/cuentas';
import { leerTransferencia } from '@/lib/cuentasApi';

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const d = leerTransferencia(await request.json().catch(() => ({})));
  const error = validarTransferencia(session.id, d);
  if (error) return NextResponse.json({ error }, { status: 400 });
  return NextResponse.json({ ok: true, id: createTransferencia(session.id, d) }, { status: 201 });
}
