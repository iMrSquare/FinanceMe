import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { rutaEscribir, rutaLeer } from '@/lib/presupuestoRutas';

// Presupuesto por categoría y mes (Personal)
export async function GET(req: Request) {
  const s = await requireSession();
  if (s instanceof NextResponse) return s;
  return rutaLeer({ userId: s.id }, req);
}
export async function PUT(req: Request) {
  const s = await requireSession();
  if (s instanceof NextResponse) return s;
  return rutaEscribir({ userId: s.id }, req, 'PUT');
}
export async function POST(req: Request) {
  const s = await requireSession();
  if (s instanceof NextResponse) return s;
  return rutaEscribir({ userId: s.id }, req, 'POST');
}
