import { NextResponse } from 'next/server';
import { requireEditor, requireHogar, requireSession, type SessionUser } from './auth';
import type { Ambito } from './db';
import { getReparto, guardarReparto } from './reparto';

/**
 * /api/{personal,hogar}/plan/reparto: GET devuelve el reparto del Plan;
 * PATCH { id, apartado, estimado, estimado_meses } cambia «Se aparta en» y el importe estimado de una línea.
 */
type Scope = 'personal' | 'hogar';

async function sesion(scope: Scope, escribir: boolean): Promise<{ a: Ambito } | NextResponse> {
  const s: SessionUser | NextResponse = scope === 'personal' ? await requireSession() : escribir ? await requireEditor() : await requireHogar();
  if (s instanceof NextResponse) return s;
  return { a: scope === 'personal' ? { userId: s.id } : null };
}

export function rutasReparto(scope: Scope) {
  return {
    async GET() {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      return NextResponse.json(getReparto(s.a));
    },
    async PATCH(req: Request) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const b = await req.json().catch(() => ({})) as Record<string, unknown>;
      const id = Number(b.id);
      if (!Number.isInteger(id)) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
      const ok = guardarReparto(s.a, id, {
        apartado: typeof b.apartado === 'string' ? b.apartado : null,
        estimado: b.estimado === true,
        estimado_meses: b.estimado_meses == null ? null : Number(b.estimado_meses) || null,
      });
      if (!ok) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
      return NextResponse.json(getReparto(s.a));
    },
  };
}
