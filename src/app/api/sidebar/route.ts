import { NextResponse, type NextRequest } from 'next/server';
import { requireSession, canEdit } from '@/lib/auth';
import { getDb, idAmbito, isHogarActivated, HOGAR } from '@/lib/db';
import { getProximosPagos, toISODate } from '@/lib/avisos';
import { DIAS_AVISO } from '@/lib/constants';

/** Avisos y mes anterior sin conciliar para el menú lateral de escritorio */
export async function GET(req: NextRequest) {
  const session = await requireSession();
  if (session instanceof NextResponse) return session;
  const ambito = req.nextUrl.searchParams.get('ambito') === 'hogar' ? 'hogar' : 'personal';
  if (ambito === 'hogar' && !isHogarActivated() && session.role !== 'admin') {
    return NextResponse.json({ error: 'Hogar no está activado' }, { status: 403 });
  }

  const a = ambito === 'hogar' ? HOGAR : { userId: session.id };

  const hoy = new Date();
  const hasta = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate() + DIAS_AVISO);
  const desdeISO = toISODate(hoy);
  const avisos = getProximosPagos(ambito, session.id, new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()), hasta)
    .filter(p => p.fecha >= desdeISO).length;

  // El mes anterior, si tiene datos y aún no se ha conciliado (en Hogar, solo para quien puede cerrarlo)
  const prev = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  const sinConciliar = ambito === 'hogar' && !canEdit(session.role) ? null : getDb().prepare(`SELECT m.anio, m.mes FROM meses m
    WHERE m.ambito_id = ? AND m.anio = ? AND m.mes = ? AND m.conciliacion IS NULL AND EXISTS (SELECT 1 FROM movimientos mv WHERE mv.mes_id = m.id)`)
    .get(idAmbito(a), prev.getFullYear(), prev.getMonth() + 1) as { anio: number; mes: number } | undefined;

  return NextResponse.json({
    avisos,
    diasAviso: DIAS_AVISO,
    conciliar: sinConciliar ?? null,
  });
}
