import { NextResponse } from 'next/server';
import {
  getGruposCategorias, createGrupoCategoria, updateGrupoCategoria, deleteGrupoCategoria, moverGrupoCategoria,
  type DatosOpcionesCategoria,
} from './db';

type AmbitoCat = { userId: number } | null;

/** Grupo y opciones de una categoría tal como llegan en el cuerpo de la petición */
export function leerOpcionesCategoria(b: Record<string, unknown>): DatosOpcionesCategoria {
  const g = b.grupo_id;
  return {
    grupo_id: g == null || g === '' ? null : Number(g) || null,
    oculta: !!b.oculta,
    transferencia: !!b.transferencia,
    ignorar: !!b.ignorar,
  };
}

const COLOR = /^#[0-9a-f]{6}$/i;

function leerGrupo(b: Record<string, unknown>): { nombre: string; color: string; icono: string | null } | string {
  const nombre = typeof b.nombre === 'string' ? b.nombre.trim() : '';
  if (!nombre) return 'Pon un nombre al grupo';
  if (nombre.length > 60) return 'El nombre es demasiado largo';
  const color = typeof b.color === 'string' && COLOR.test(b.color) ? b.color : '#64748b';
  const icono = typeof b.icono === 'string' && b.icono.trim() ? b.icono.trim().slice(0, 40) : null;
  return { nombre, color, icono };
}

export const listarGrupos = (a: AmbitoCat) => NextResponse.json(getGruposCategorias(a));

export async function crearGrupo(a: AmbitoCat, req: Request) {
  const d = leerGrupo(await req.json().catch(() => ({})));
  if (typeof d === 'string') return NextResponse.json({ error: d }, { status: 400 });
  return NextResponse.json({ id: createGrupoCategoria(a, d) }, { status: 201 });
}

/** PUT: con { mover: -1 | 1 } cambia el orden; si no, edita nombre, color e icono */
export async function editarGrupo(a: AmbitoCat, id: number, req: Request) {
  const b = await req.json().catch(() => ({}));
  if (b.mover === -1 || b.mover === 1) {
    moverGrupoCategoria(a, id, b.mover);
    return NextResponse.json({ ok: true });
  }
  const d = leerGrupo(b);
  if (typeof d === 'string') return NextResponse.json({ error: d }, { status: 400 });
  if (!updateGrupoCategoria(a, id, d)) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export function borrarGrupo(a: AmbitoCat, id: number) {
  if (!deleteGrupoCategoria(a, id)) return NextResponse.json({ error: 'No encontrado' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
