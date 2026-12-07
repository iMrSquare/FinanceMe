import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getCuentaDetalle } from '@/lib/cuentas';
import { getPersonalMeses } from '@/lib/db';

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const detalle = getCuentaDetalle(session.id, Number((await params).id));
  if (!detalle) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  // Los meses creados: para apuntar desde la cuenta hace falta que exista el mes y no esté bloqueado
  const meses = getPersonalMeses(session.id).map(m => ({ anio: m.anio, mes: m.mes, bloqueado: m.bloqueado }));
  return NextResponse.json({ ...detalle, meses });
}
