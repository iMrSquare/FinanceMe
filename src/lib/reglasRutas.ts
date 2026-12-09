import { NextResponse } from 'next/server';
import { requireEditor, requireHogar, requireSession } from './auth';
import { getCuentas, getDb, idAmbito, type Ambito } from './db';
import { borrarRegla, describirCondiciones, getRegla, guardarRegla, listarReglas, validarRegla } from './reglas';

/** Ámbito de la petición (?ambito=hogar|personal) y permiso: leer o cambiar */
export async function ambitoReglas(req: Request, cambiar: boolean): Promise<Ambito | NextResponse> {
  const hogar = new URL(req.url).searchParams.get('ambito') === 'hogar';
  const s = hogar ? await (cambiar ? requireEditor() : requireHogar()) : await requireSession();
  if (s instanceof NextResponse) return s;
  return hogar ? null : { userId: s.id };
}

/** Reglas, con lo que hace falta para el formulario (categorías de gasto y cuentas) */
export function listado(a: Ambito) {
  const amb = idAmbito(a);
  return {
    reglas: listarReglas(a).map(r => ({ ...r, condiciones: describirCondiciones(r), dudosa: r.accion === 'gasto' && r.categoria_id == null })),
    categorias: getDb().prepare("SELECT id, nombre FROM categorias WHERE ambito_id = ? AND oculta = 0 AND sistema IS NULL ORDER BY nombre").all(amb),
    cuentas: getCuentas(a).map(c => ({ id: c.id, nombre: c.nombre, tipo: c.tipo })),
  };
}

export async function guardar(req: Request, a: Ambito, id?: number) {
  if (id != null && !getRegla(a, id)) return NextResponse.json({ error: 'No existe esa regla' }, { status: 404 });
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Datos no válidos' }, { status: 400 });
  const d = validarRegla(a, body as Record<string, unknown>);
  if (typeof d === 'string') return NextResponse.json({ error: d }, { status: 400 });
  return NextResponse.json({ ok: true, id: guardarRegla(a, d, id) });
}

export function borrar(a: Ambito, id: number) {
  return borrarRegla(a, id) ? NextResponse.json({ ok: true }) : NextResponse.json({ error: 'No existe esa regla' }, { status: 404 });
}
