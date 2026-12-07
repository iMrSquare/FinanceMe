import { NextResponse } from 'next/server';
import { requireEditor, requireHogar } from '@/lib/auth';
import { HOGAR } from '@/lib/db';
import { rutaEscribir, rutaLeer } from '@/lib/presupuestoRutas';

// Presupuesto por categoría y mes (Hogar): lo ve quien ve el Hogar y lo cambian editores y administradores
export async function GET(req: Request) {
  const s = await requireHogar();
  if (s instanceof NextResponse) return s;
  return rutaLeer(HOGAR, req);
}
export async function PUT(req: Request) {
  const s = await requireEditor();
  if (s instanceof NextResponse) return s;
  return rutaEscribir(HOGAR, req, 'PUT');
}
export async function POST(req: Request) {
  const s = await requireEditor();
  if (s instanceof NextResponse) return s;
  return rutaEscribir(HOGAR, req, 'POST');
}
