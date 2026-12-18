import { NextResponse } from 'next/server';
import { createGasto, getGastos, getMes, isMesBloqueado, mesDelAmbito, HOGAR } from '@/lib/db';
import { requireEditor, requireHogar } from '@/lib/auth';
import { conBloqueo } from '@/lib/conBloqueo';

export async function GET(req: Request) {
  const auth = await requireHogar();
  if (auth instanceof NextResponse) return auth;
  const { searchParams } = new URL(req.url);
  const mes = searchParams.get('mes');
  const anio = searchParams.get('anio');
  if (!mes || !anio) return NextResponse.json({ error: 'mes y anio requeridos' }, { status: 400 });
  const mesObj = getMes(Number(mes), Number(anio));
  return NextResponse.json(mesObj ? getGastos(mesObj.id) : []);
}

async function manejarPOST(req: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const body = await req.json();
  const { mes_id, gasto, fecha, categoria, banco, importe, comentario } = body;
  if (!mes_id || !gasto) return NextResponse.json({ error: 'mes_id y gasto requeridos' }, { status: 400 });
  if (!mesDelAmbito(Number(mes_id), HOGAR)) return NextResponse.json({ error: 'El mes no existe' }, { status: 404 });
  if (isMesBloqueado(mes_id)) return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  const id = createGasto(Number(mes_id), { gasto, fecha: fecha ?? null, categoria: categoria ?? null, banco: banco ?? null, importe: importe ?? 0, comentario: comentario ?? null });
  return NextResponse.json({ id }, { status: 201 });
}

export const POST = conBloqueo(manejarPOST);
