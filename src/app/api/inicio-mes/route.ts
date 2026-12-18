import { NextResponse } from 'next/server';
import { requireEditor, requireSession } from '@/lib/auth';
import { setInicioMes, validarInicioMes, getInicioMes } from '@/lib/inicioMes';

/** Inicio de mes de Personal (de quien llama) o del Hogar (editores): { ambito: 'personal' | 'hogar', inicio } */
export async function PUT(req: Request) {
  const body = await req.json().catch(() => ({})) as { ambito?: unknown; inicio?: unknown };
  const hogar = body.ambito === 'hogar';
  const auth = hogar ? await requireEditor() : await requireSession();
  if (auth instanceof NextResponse) return auth;
  const v = validarInicioMes(body.inicio);
  if (!v) return NextResponse.json({ error: 'Revisa el día o el concepto de la nómina' }, { status: 400 });
  const a = hogar ? null : { userId: auth.id };
  setInicioMes(a, v);
  return NextResponse.json({ ok: true, inicio: getInicioMes(a) });
}
