import { NextResponse } from 'next/server';
import { requireEditor, requireSession } from '@/lib/auth';
import { createMovimiento, getHucha, getMovimiento, getMovimientosMes, isMesBloqueado } from '@/lib/db';
import { parseMovimientoBody } from '@/lib/huchas';
import { formatEUR } from '@/lib/format';

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth instanceof NextResponse) return auth;
  const mesId = Number(new URL(request.url).searchParams.get('mes_id'));
  if (!mesId) return NextResponse.json({ error: 'mes_id requerido' }, { status: 400 });
  return NextResponse.json(getMovimientosMes(mesId));
}

export async function POST(request: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const body = await request.json().catch(() => ({}));
  const mesId = Number(body.mes_id);
  if (!mesId) return NextResponse.json({ error: 'mes_id requerido' }, { status: 400 });
  if (isMesBloqueado(mesId)) return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  const parsed = parseMovimientoBody(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const hucha = getHucha(parsed.data.hucha_id);
  if (!hucha) return NextResponse.json({ error: 'Hucha no encontrada' }, { status: 404 });
  if (hucha.saldo + parsed.data.importe < -0.005) {
    return NextResponse.json({ error: `En «${hucha.nombre}» solo hay ${formatEUR(hucha.saldo)}` }, { status: 400 });
  }
  try {
    const id = createMovimiento(mesId, parsed.data);
    return NextResponse.json(getMovimiento(id), { status: 201 });
  } catch {
    return NextResponse.json({ error: 'Mes no encontrado' }, { status: 404 });
  }
}
