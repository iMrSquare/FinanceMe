import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getPersonalGastosMes, createPersonalGastoMes, getPersonalCategorias, isPersonalMesBloqueado, getDb, enlazarConHogar, miembroQueEnlaza } from '@/lib/db';
import { leerEnlace } from '@/lib/enlaces';
import { conBloqueo } from '@/lib/conBloqueo';

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const { searchParams } = request.nextUrl;
  const anio = Number(searchParams.get('anio'));
  const mes = Number(searchParams.get('mes'));
  if (!anio || !mes) return NextResponse.json({ error: 'Parámetros requeridos' }, { status: 400 });

  return NextResponse.json({
    gastos: getPersonalGastosMes(session.id, anio, mes),
    categorias: getPersonalCategorias(session.id),
  });
}

async function manejarPOST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  const body = await request.json();
  const { anio, mes, concepto, importe, categoria, banco, fecha, comentario } = body;
  if (!anio || !mes || !concepto?.trim() || importe == null) {
    return NextResponse.json({ error: 'Campos requeridos' }, { status: 400 });
  }
  if (isPersonalMesBloqueado(session.id, Number(anio), Number(mes))) {
    return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  }
  const enlace = leerEnlace(body.enlace);
  if (enlace === false) return NextResponse.json({ error: 'Enlace no válido' }, { status: 400 });
  if (enlace) {
    const m = miembroQueEnlaza(session.id);
    if (typeof m === 'string') return NextResponse.json({ error: m }, { status: 403 });
  }

  // El gasto y su gemelo del Hogar, todo o nada
  const db = getDb();
  let error: string | null = null;
  const crear = db.transaction(() => {
    const id = createPersonalGastoMes(session.id, Number(anio), Number(mes), {
      concepto: concepto.trim(),
      importe: Number(importe),
      categoria: categoria || null,
      banco: banco || null,
      fecha: fecha || null,
      comentario: comentario || null,
    });
    if (enlace) error = enlazarConHogar(session.id, id, enlace, typeof body.categoria_hogar === 'string' ? body.categoria_hogar : null);
    if (error) throw new Error(error);
    return id;
  });
  try {
    const id = crear();
    return NextResponse.json({ ok: true, id });
  } catch (e) {
    if (error) return NextResponse.json({ error }, { status: 409 });
    throw e;
  }
}

export const POST = conBloqueo(manejarPOST);
