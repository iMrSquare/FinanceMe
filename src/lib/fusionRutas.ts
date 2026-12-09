import { NextResponse } from 'next/server';
import { requireEditor, requireSession } from './auth';
import { fusionarCategoria, type Ambito } from './db';

/** POST { destino_id }: fusiona la categoría con otra del mismo ámbito */
export function rutaFusionar(scope: 'personal' | 'hogar') {
  return async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
    const s = scope === 'hogar' ? await requireEditor() : await requireSession();
    if (s instanceof NextResponse) return s;
    const a: Ambito = scope === 'hogar' ? null : { userId: s.id };
    const body = await req.json().catch(() => ({})) as { destino_id?: unknown };
    const r = fusionarCategoria(a, Number((await params).id), Number(body.destino_id));
    return typeof r === 'string' ? NextResponse.json({ error: r }, { status: 400 }) : NextResponse.json({ ok: true, ...r });
  };
}
