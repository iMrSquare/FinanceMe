import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/auth';
import { getTarjetasResumen } from '@/lib/resumenTarjetas';

/** ?mes=AAAA-MM: las cuentas y el presupuesto de ese mes para las tarjetas del Resumen */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const m = /^(\d{4})-(\d{1,2})$/.exec(req.nextUrl.searchParams.get('mes') ?? '');
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) return NextResponse.json({ error: 'Mes no válido' }, { status: 400 });
  return NextResponse.json(getTarjetasResumen({ userId: session.id }, Number(m[1]), Number(m[2])));
}
