import { NextResponse } from 'next/server';
import type { Ambito } from './db';
import { copiarMesAnterior, guardarPresupuestoMes, getPresupuestoMes, mesValido, setPresupuestoCategoria, vaciarPresupuestoMes } from './presupuestoCategorias';

/** GET ?anio=&mes= — presupuesto y gastado por categoría del mes */
export function rutaLeer(a: Ambito, req: Request) {
  const { searchParams } = new URL(req.url);
  const anio = Number(searchParams.get('anio')), mes = Number(searchParams.get('mes'));
  if (!mesValido(anio, mes)) return NextResponse.json({ error: 'Mes no válido' }, { status: 400 });
  return NextResponse.json(getPresupuestoMes(a, anio, mes));
}

/**
 * PUT {anio, mes, categoria_id, importe} — importe vacío o null quita el presupuesto de esa categoría.
 * POST {anio, mes, accion: 'copiar' | 'vaciar'} — copia el último mes anterior con presupuesto, o lo quita todo.
 * POST {anio, mes, accion: 'guardar', items: [{categoria_id, importe}]} — el presupuesto del mes de una vez.
 */
export async function rutaEscribir(a: Ambito, req: Request, metodo: 'PUT' | 'POST') {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || !mesValido(body.anio, body.mes)) return NextResponse.json({ error: 'Mes no válido' }, { status: 400 });
  const anio = body.anio as number, mes = body.mes as number;
  if (metodo === 'PUT') {
    const categoriaId = Number(body.categoria_id);
    const importe = body.importe === null || body.importe === '' || body.importe === undefined ? null : Number(body.importe);
    if (!Number.isInteger(categoriaId)) return NextResponse.json({ error: 'Falta la categoría' }, { status: 400 });
    if (importe !== null && !(Number.isFinite(importe) && importe >= 0 && importe < 1e9)) return NextResponse.json({ error: 'Importe no válido' }, { status: 400 });
    if (!setPresupuestoCategoria(a, anio, mes, categoriaId, importe === null ? null : Math.round(importe * 100) / 100)) {
      return NextResponse.json({ error: 'Categoría no encontrada' }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  }
  if (body.accion === 'copiar') {
    const r = copiarMesAnterior(a, anio, mes);
    if (!r) return NextResponse.json({ error: 'No hay ningún mes anterior con presupuesto' }, { status: 404 });
    return NextResponse.json({ ok: true, ...r });
  }
  if (body.accion === 'guardar') {
    if (!Array.isArray(body.items)) return NextResponse.json({ error: 'Faltan las categorías' }, { status: 400 });
    const items: { categoria_id: number; importe: number }[] = [];
    const vistas = new Set<number>();
    for (const it of body.items as Array<Record<string, unknown>>) {
      const categoria_id = Number(it?.categoria_id), importe = Number(it?.importe);
      if (!Number.isInteger(categoria_id) || vistas.has(categoria_id)) return NextResponse.json({ error: 'Categoría no válida' }, { status: 400 });
      if (!(Number.isFinite(importe) && importe >= 0 && importe < 1e9)) return NextResponse.json({ error: 'Importe no válido' }, { status: 400 });
      vistas.add(categoria_id);
      items.push({ categoria_id, importe: Math.round(importe * 100) / 100 });
    }
    const err = guardarPresupuestoMes(a, anio, mes, items);
    if (err) return NextResponse.json({ error: err }, { status: 404 });
    return NextResponse.json({ ok: true, categorias: items.length });
  }
  if (body.accion === 'vaciar') return NextResponse.json({ ok: true, borradas: vaciarPresupuestoMes(a, anio, mes) });
  return NextResponse.json({ error: 'Acción no válida' }, { status: 400 });
}
