import { NextResponse } from 'next/server';
import { requireEditor, requireHogar } from '@/lib/auth';
import { getPresupuestoAutoConfigsHogar, upsertPresupuestoAutoHogar } from '@/lib/db';
import { conBloqueo } from '@/lib/conBloqueo';

export async function GET() {
  const auth = await requireHogar();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(getPresupuestoAutoConfigsHogar());
}

async function manejarPUT(request: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { tipo, banco, categoria, redondeo, desglose } = await request.json();
  if (!['objetivos', 'ahorro', 'recurrentes'].includes(tipo)) {
    return NextResponse.json({ error: 'Tipo inválido' }, { status: 400 });
  }
  // Solo el modo (desde Recurrentes): se conservan la categoría y el banco ya configurados
  const actual = banco === undefined && categoria === undefined ? getPresupuestoAutoConfigsHogar().find(c => c.tipo === tipo) : undefined;
  upsertPresupuestoAutoHogar(tipo, actual ? actual.banco : banco || null, actual ? actual.categoria : categoria || null, {
    redondeo: typeof redondeo === 'boolean' ? redondeo : undefined,
    desglose: typeof desglose === 'boolean' ? desglose : undefined,
  });
  return NextResponse.json({ ok: true });
}

export const PUT = conBloqueo(manejarPUT);
