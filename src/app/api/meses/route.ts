import { NextResponse } from 'next/server';
import { getMeses, getOrCreateMes, getMes } from '@/lib/db';
import { requireEditor, requireHogar } from '@/lib/auth';
import { llenarMesConPrevisto } from '@/lib/previstoMes';

export async function GET() {
  const auth = await requireHogar();
  if (auth instanceof NextResponse) return auth;
  const meses = getMeses();
  return NextResponse.json(meses);
}

export async function POST(req: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { mes, anio, previsto = false } = await req.json();
  if (!mes || !anio) return NextResponse.json({ error: 'mes y anio requeridos' }, { status: 400 });

  const mesNum = Number(mes);
  const anioNum = Number(anio);
  if (!Number.isInteger(mesNum) || mesNum < 1 || mesNum > 12 || !Number.isInteger(anioNum) || anioNum < 1900 || anioNum > 2999) {
    return NextResponse.json({ error: 'Mes no válido' }, { status: 400 });
  }

  // El mes nace vacío; con «Rellenar con el Previsto», lo del Plan entra como pendiente
  if (getMes(mesNum, anioNum)) return NextResponse.json({ error: 'Este mes ya está creado' }, { status: 409 });
  const creado = getOrCreateMes(mesNum, anioNum);
  const previstas = previsto === true ? llenarMesConPrevisto(null, anioNum, mesNum) : 0;
  return NextResponse.json({ ...creado, previstas }, { status: 201 });
}
