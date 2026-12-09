import { NextRequest, NextResponse } from 'next/server';
import { requireEditor, requireHogar } from '@/lib/auth';
import { getHogarRecurrentes, createHogarRecurrente } from '@/lib/db';
import { parseRecurrenteBody } from '@/lib/recurrentes';
import { conBloqueo } from '@/lib/conBloqueo';

export async function GET() {
  const auth = await requireHogar();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(getHogarRecurrentes());
}

async function manejarPOST(request: NextRequest) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const data = parseRecurrenteBody(await request.json());
  if (!data) return NextResponse.json({ error: 'Campos requeridos' }, { status: 400 });
  createHogarRecurrente(data);
  return NextResponse.json({ ok: true }, { status: 201 });
}

export const POST = conBloqueo(manejarPOST);
