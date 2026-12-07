import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/auth';
import { crearClave, getClaves, MAX_CLAVES, permisoDe } from '@/lib/integraciones';
import { getConexiones } from '@/lib/oauth';

/** Claves creadas a mano y aplicaciones conectadas con OAuth */
export async function GET() {
  const auth = await requireSession();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json({ claves: getClaves(auth.id), conexiones: getConexiones(auth.id) });
}

/** Crea una clave y la devuelve en claro (solo esta vez) */
export async function POST(req: Request) {
  const auth = await requireSession();
  if (auth instanceof NextResponse) return auth;
  const b = await req.json().catch(() => ({})) as { nombre?: unknown; permiso?: unknown; escritura?: unknown };
  const nombre = typeof b.nombre === 'string' ? b.nombre.trim().slice(0, 60) : '';
  if (!nombre) return NextResponse.json({ error: 'Ponle un nombre para reconocerla' }, { status: 400 });
  if (getClaves(auth.id).length >= MAX_CLAVES) {
    return NextResponse.json({ error: `Como mucho ${MAX_CLAVES} claves. Revoca alguna que no uses.` }, { status: 400 });
  }
  const { clave, info } = crearClave(auth.id, nombre, permisoDe(b.permiso ?? b.escritura));
  return NextResponse.json({ clave, info }, { status: 201 });
}
