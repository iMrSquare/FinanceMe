import { NextResponse } from 'next/server';
import { requireEditor, requireSession } from '@/lib/auth';
import { createAhorroPrevisto, getAhorroPrevisto, getAhorroPrevistoLinea, getHucha } from '@/lib/db';
import { parsePrevistoBody } from '@/lib/huchas';

export async function GET() {
  const auth = await requireSession();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(getAhorroPrevisto());
}

export async function POST(request: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const parsed = parsePrevistoBody(await request.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  if (!getHucha(parsed.data.hucha_id)) return NextResponse.json({ error: 'Hucha no encontrada' }, { status: 404 });
  return NextResponse.json(getAhorroPrevistoLinea(createAhorroPrevisto(parsed.data)), { status: 201 });
}
