import { NextResponse } from 'next/server';
import { requireEditor, requireSession } from '@/lib/auth';
import { createHucha, getHucha, getHuchas } from '@/lib/db';
import { parseHuchaBody } from '@/lib/huchas';

export async function GET() {
  const auth = await requireSession();
  if (auth instanceof NextResponse) return auth;
  return NextResponse.json(getHuchas());
}

export async function POST(request: Request) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const parsed = parseHuchaBody(await request.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const id = createHucha(parsed.data);
  return NextResponse.json(getHucha(id), { status: 201 });
}
