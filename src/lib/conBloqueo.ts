import { NextResponse } from 'next/server';
import { CategoriaDesconocidaError, MesBloqueadoError } from './db';

/**
 * El mes de un movimiento sale de su fecha, así que una alta o un cambio de fecha puede caer en un mes bloqueado:
 * estas envolturas devuelven entonces un 409 con el motivo en vez de un error 500. Una categoría que no existe da un 400.
 */
type Manejador = (...args: never[]) => Promise<Response>;

export function conBloqueo<F extends Manejador>(fn: F): F {
  return (async (...args: Parameters<F>) => {
    try {
      return await fn(...args);
    } catch (e) {
      if (e instanceof MesBloqueadoError) return NextResponse.json({ error: `${e.message}: desbloquéalo o cambia la fecha`, bloqueado: true }, { status: 409 });
      // Las categorías solo se crean en Categorías: una que no existe es un error de la petición
      if (e instanceof CategoriaDesconocidaError) return NextResponse.json({ error: e.message, categorias: e.validas }, { status: 400 });
      throw e;
    }
  }) as F;
}

export function conBloqueoTodas<T extends Record<string, Manejador>>(o: T): T {
  return Object.fromEntries(Object.entries(o).map(([k, f]) => [k, conBloqueo(f)])) as T;
}
