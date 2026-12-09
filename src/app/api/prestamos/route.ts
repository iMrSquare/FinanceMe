import { NextResponse } from 'next/server';
import { requireHogar } from '@/lib/auth';

// Los préstamos de los meses antiguos se migraron como gastos del Mes: aquí ya no hay nada que listar ni apuntar
export async function GET() {
  const auth = await requireHogar();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json([]);
}

export async function POST() {
  return NextResponse.json({ error: 'Los préstamos se apuntan como gastos del Mes' }, { status: 410 });
}
