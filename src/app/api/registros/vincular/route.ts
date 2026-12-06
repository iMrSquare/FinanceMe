import { NextResponse } from 'next/server';
import { getGastosCandidatosRegistro, vincularRegistroConGasto, sincronizarRegistro } from '@/lib/db';
import { requireEditor } from '@/lib/auth';
import { parseRegistroTipo } from '@/lib/recurrentes';

// Gastos del mes de cobro de un registro, para vincularlo a mano con uno ya apuntado
export async function GET(req: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const { searchParams } = new URL(req.url);
  const tipo = parseRegistroTipo(searchParams.get('tipo'));
  const id = Number(searchParams.get('id'));
  if (!tipo || !Number.isInteger(id)) return NextResponse.json({ error: 'tipo e id requeridos' }, { status: 400 });
  const candidatos = getGastosCandidatosRegistro(tipo, id);
  if (!candidatos) return NextResponse.json({ error: 'El registro no tiene fecha de cobro' }, { status: 400 });
  return NextResponse.json(candidatos);
}

// { tipo, id, gasto_id }: vincula con ese gasto; sin gasto_id, vuelve a la vinculación automática
export async function POST(req: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const body = await req.json();
  const tipo = parseRegistroTipo(body.tipo);
  const id = Number(body.id);
  if (!tipo || !Number.isInteger(id)) return NextResponse.json({ error: 'tipo e id requeridos' }, { status: 400 });
  if (body.gasto_id == null) return NextResponse.json(sincronizarRegistro(tipo, id));
  const r = vincularRegistroConGasto(tipo, id, Number(body.gasto_id));
  if (r.estado === 'error') return NextResponse.json({ error: r.error }, { status: 400 });
  return NextResponse.json(r);
}
