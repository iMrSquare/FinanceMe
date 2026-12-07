import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { listarGrupos, crearGrupo } from '@/lib/categoriasApi';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return listarGrupos({ userId: session.id });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  return crearGrupo({ userId: session.id }, req);
}
