import { NextResponse } from 'next/server';
import { getSession, canEdit, puedeVerHogar, requireHogar } from '@/lib/auth';
import { listarGrupos, crearGrupo } from '@/lib/categoriasApi';

export async function GET() {
  const auth = await requireHogar();
  if (auth instanceof NextResponse) return auth;
  return listarGrupos(null);
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session || !canEdit(session.role) || !puedeVerHogar(session.role)) {
    return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });
  }
  return crearGrupo(null, req);
}
