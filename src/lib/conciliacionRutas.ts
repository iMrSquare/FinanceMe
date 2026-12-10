import { NextResponse } from 'next/server';
import { requireEditor, requireHogar, requireSession, type SessionUser } from './auth';
import type { Ambito } from './db';
import { cerrarMesConciliado, conciliarMes, descartarPlan, mesParaConciliar } from './conciliacion';

/**
 * /api/{personal,hogar}/conciliar: GET ?anio&mes devuelve la conciliación (sin mes, la del último mes sin cerrar);
 * POST { accion: 'descartar' | 'recuperar', plan_id, anio, mes } marca «Ya no llegará» (o lo quita);
 * POST { accion: 'cerrar', anio, mes, aceptar } cierra el mes.
 */
type Scope = 'personal' | 'hogar';

async function sesion(scope: Scope, escribir: boolean): Promise<{ a: Ambito } | NextResponse> {
  const s: SessionUser | NextResponse = scope === 'personal' ? await requireSession() : escribir ? await requireEditor() : await requireHogar();
  if (s instanceof NextResponse) return s;
  return { a: scope === 'personal' ? { userId: s.id } : null };
}

const anioMes = (anio: unknown, mes: unknown) => {
  const a = Number(anio); const m = Number(mes);
  return Number.isInteger(a) && a > 1999 && a < 2200 && Number.isInteger(m) && m >= 1 && m <= 12 ? { anio: a, mes: m } : null;
};

export function rutasConciliar(scope: Scope) {
  return {
    async GET(req: Request) {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      const u = new URL(req.url);
      const am = anioMes(u.searchParams.get('anio'), u.searchParams.get('mes')) ?? mesParaConciliar(s.a);
      return NextResponse.json(conciliarMes(s.a, am.anio, am.mes));
    },
    async POST(req: Request) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const b = await req.json().catch(() => ({})) as Record<string, unknown>;
      const am = anioMes(b.anio, b.mes);
      if (!am) return NextResponse.json({ error: 'Mes no válido' }, { status: 400 });
      if (b.accion === 'descartar' || b.accion === 'recuperar') {
        if (!descartarPlan(s.a, Number(b.plan_id), am.anio, am.mes, b.accion === 'descartar')) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
        return NextResponse.json(conciliarMes(s.a, am.anio, am.mes));
      }
      if (b.accion === 'cerrar') {
        const r = cerrarMesConciliado(s.a, am.anio, am.mes, b.aceptar === true);
        if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
        return NextResponse.json(r.conciliacion);
      }
      return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
    },
  };
}
