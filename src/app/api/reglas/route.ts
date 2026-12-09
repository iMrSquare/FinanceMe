import { NextResponse } from 'next/server';
import { ambitoReglas, guardar, listado } from '@/lib/reglasRutas';

/** Reglas de importación del ámbito (?ambito=hogar|personal) */
export async function GET(req: Request) {
  const a = await ambitoReglas(req, false);
  return a instanceof NextResponse ? a : NextResponse.json(listado(a));
}

export async function POST(req: Request) {
  const a = await ambitoReglas(req, true);
  return a instanceof NextResponse ? a : guardar(req, a);
}
