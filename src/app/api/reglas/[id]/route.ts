import { NextResponse } from 'next/server';
import { ambitoReglas, borrar, guardar } from '@/lib/reglasRutas';

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, { params }: Ctx) {
  const a = await ambitoReglas(req, true);
  return a instanceof NextResponse ? a : guardar(req, a, Number((await params).id));
}

export async function DELETE(req: Request, { params }: Ctx) {
  const a = await ambitoReglas(req, true);
  return a instanceof NextResponse ? a : borrar(a, Number((await params).id));
}
