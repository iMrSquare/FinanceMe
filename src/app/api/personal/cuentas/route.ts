import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getResumenCuentas, getSinCuenta, asignarSinCuenta } from '@/lib/cuentas';

/** Cuentas con su saldo actual y proyectado, y lo que aún no está en ninguna cuenta */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return NextResponse.json({ cuentas: getResumenCuentas(session.id), sinCuenta: getSinCuenta(session.id) });
}

/** { asignar: 'gastos' | 'ingresos', cuenta_id }: pone en esa cuenta lo que no tiene */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (b.asignar !== 'gastos' && b.asignar !== 'ingresos') return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
  return NextResponse.json({ ok: true, cambiados: asignarSinCuenta(session.id, Number(b.cuenta_id), b.asignar) });
}
