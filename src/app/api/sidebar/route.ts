import { NextResponse, type NextRequest } from 'next/server';
import { requireSession, canEdit } from '@/lib/auth';
import { getMesActual, getCierrePendiente, isHogarActivated, HOGAR } from '@/lib/db';
import { getProximosPagos, toISODate } from '@/lib/avisos';

/** Pagos que se cobran en esta ventana de días cuentan como aviso en el menú */
const DIAS_AVISO = 7;

/** Avisos y cierre pendiente para el menú lateral de escritorio */
export async function GET(req: NextRequest) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;
  const ambito = req.nextUrl.searchParams.get('ambito') === 'hogar' ? 'hogar' : 'personal';
  if (ambito === 'hogar' && !isHogarActivated() && session.role !== 'admin') {
    return NextResponse.json({ error: 'Hogar no está activado' }, { status: 403 });
  }

  const a = ambito === 'hogar' ? HOGAR : { userId: session.id };
  const { mes, anio } = getMesActual();

  const hoy = new Date();
  const hasta = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + DIAS_AVISO);
  const desdeISO = toISODate(hoy);
  const avisos = getProximosPagos(ambito, session.id, new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()), hasta)
    .filter(p => p.fecha >= desdeISO).length;

  // En Hogar solo deciden el cierre quienes pueden editar
  const cierre = ambito === 'hogar' && !canEdit(session.role) ? null : getCierrePendiente(mes, anio, a);

  return NextResponse.json({
    avisos,
    diasAviso: DIAS_AVISO,
    cierre: cierre ? { mes: cierre.mes, anio: cierre.anio, queda: cierre.queda } : null,
  });
}
