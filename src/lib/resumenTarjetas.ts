import { getResumenCuentas } from './cuentas';
import { getPresupuestoMes } from './presupuestoCategorias';
import type { Ambito } from './db';

/** Datos de las tarjetas del Resumen que no salen del propio mes: las cuentas y el presupuesto */
export interface TarjetasResumen {
  cuentas: { n: number; saldo: number; proyectado: number };
  /** null si el mes no tiene presupuesto */
  presupuesto: { limite: number; gastado: number; categorias: number; pasadas: number } | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function getTarjetasResumen(a: Ambito, anio: number, mes: number): TarjetasResumen {
  const cuentas = getResumenCuentas(a);
  const conLimite = getPresupuestoMes(a, anio, mes).categorias.filter(c => c.importe != null);
  return {
    cuentas: {
      n: cuentas.length,
      saldo: r2(cuentas.reduce((t, c) => t + c.saldo_actual, 0)),
      proyectado: r2(cuentas.reduce((t, c) => t + c.saldo_proyectado, 0)),
    },
    presupuesto: conLimite.length ? {
      limite: r2(conLimite.reduce((t, c) => t + (c.importe ?? 0), 0)),
      gastado: r2(conLimite.reduce((t, c) => t + c.gastado, 0)),
      categorias: conLimite.length,
      pasadas: conLimite.filter(c => c.gastado > (c.importe ?? 0) + 0.005).length,
    } : null,
  };
}
