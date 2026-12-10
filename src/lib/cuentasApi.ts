import { TIPOS_CUENTA, type DatosCuenta, type TipoCuenta } from './db';
import type { DatosTransferencia } from './cuentas';

const COLOR = /^#[0-9a-f]{6}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Datos de una cuenta tal como llegan en la petición; devuelve el error si falta algo.
 * Al crearla, el saldo inicial es obligatorio (0 vale, pero hay que escribirlo).
 */
export function leerCuenta(b: Record<string, unknown>, crear = false): DatosCuenta | string {
  const nombre = typeof b.nombre === 'string' ? b.nombre.trim() : '';
  if (!nombre) return 'Nombre requerido';
  if (nombre.length > 60) return 'El nombre es demasiado largo';
  const vacio = b.saldo_inicial === '' || b.saldo_inicial == null;
  if (crear && vacio) return 'Escribe el saldo inicial: el que tenía la cuenta ese día';
  const saldo = vacio ? 0 : Number(b.saldo_inicial);
  if (!Number.isFinite(saldo)) return 'Saldo inicial no válido';
  return {
    nombre,
    color: typeof b.color === 'string' && COLOR.test(b.color) ? b.color : '#64748b',
    tipo: TIPOS_CUENTA.includes(b.tipo as TipoCuenta) ? b.tipo as TipoCuenta : 'corriente',
    saldo_inicial: Math.round(saldo * 100) / 100,
    fecha_saldo: typeof b.fecha_saldo === 'string' && FECHA.test(b.fecha_saldo) ? b.fecha_saldo : null,
    principal: !!b.principal,
    ...(b.suma_en_total === undefined ? {} : { suma_en_total: b.suma_en_total !== false }),
    ...(b.alias === undefined ? {} : {
      alias: typeof b.alias === 'string' ? b.alias.split(',').map(x => x.trim()).filter(Boolean).join(', ').slice(0, 200) || null : null,
    }),
  };
}

export function leerTransferencia(b: Record<string, unknown>): DatosTransferencia {
  const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 200) : null);
  return {
    fecha: typeof b.fecha === 'string' ? b.fecha.slice(0, 10) : '',
    origen_id: Number(b.origen_id),
    destino_id: Number(b.destino_id),
    importe: Math.round(Number(b.importe) * 100) / 100,
    concepto: texto(b.concepto),
    comentario: texto(b.comentario),
  };
}
