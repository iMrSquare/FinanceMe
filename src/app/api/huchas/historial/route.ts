import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { getHuchasPorMes, getMeses } from '@/lib/db';

/** Aportado/retirado por hucha y mes, y los meses creados, para la gráfica de Huchas */
export async function GET() {
  const auth = await requireSession();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({
    movimientos: getHuchasPorMes(),
    meses: getMeses().map(m => ({ anio: m.anio, mes: m.mes })),
  });
}
