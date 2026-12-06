import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPersonalEvolucion } from '@/lib/db';

/** ?hasta=AAAA-MM&n=2: los n meses que acaban en ese mes (por defecto, los 6 hasta hoy) */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const m = /^(\d{4})-(\d{1,2})$/.exec(req.nextUrl.searchParams.get('hasta') ?? '');
  const hasta = m && Number(m[2]) >= 1 && Number(m[2]) <= 12 ? { anio: Number(m[1]), mes: Number(m[2]) } : undefined;
  const n = Math.min(Math.max(Number(req.nextUrl.searchParams.get('n')) || 6, 1), 24);
  return NextResponse.json(getPersonalEvolucion(session.id, n, hasta));
}
