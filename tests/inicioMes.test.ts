import { beforeAll, describe, expect, it } from 'vitest';
import { createPersonalIngresoFijo } from '@/lib/db';
import { INICIO_NATURAL, asignarMeses, getCortes, leerInicioMes, type InicioMes } from '@/lib/inicioMes';
import type { MovimientoExtracto } from '@/lib/extractos';
import { crearUsuario } from './fixtures';

const mov = (fecha: string, importe: number, concepto = 'Compra'): MovimientoExtracto => ({ fecha, concepto, detalle: '', importe });

describe('inicio de mes', () => {
  let a: { userId: number };
  const alCobrar: InicioMes = { modo: 'ingreso', ingreso: 'Nómina Empresa', respaldo: 28 };
  beforeAll(() => {
    a = crearUsuario('nomina');
    createPersonalIngresoFijo(a.userId, { concepto: 'Nómina Empresa', importe: 1700, comentario: null, banco: 'Revolut' });
  });

  it('modo natural: cada movimiento va al mes de su fecha', () => {
    const r = asignarMeses(a, [mov('2026-05-10', -10), mov('2026-05-31', -10), mov('2026-06-01', -10)], INICIO_NATURAL);
    expect(r).toEqual({ claves: ['2026-05', '2026-05', '2026-06'], inicios: {} });
  });

  it('al cobrar la nómina: desde el cobro, todo va al mes siguiente', () => {
    const r = asignarMeses(a, [
      mov('2026-05-10', -10),
      mov('2026-05-28', 1700, 'Nómina Empresa SL'),
      mov('2026-05-30', -10),
    ], alCobrar);
    expect(r.claves).toEqual(['2026-05', '2026-06', '2026-06']);
    expect(r.inicios['2026-06']).toBe('2026-05-28');
  });

  it('el cobro visto se recuerda y corta también el extracto de otra cuenta', () => {
    expect(getCortes(a)['2026-05']).toBe('2026-05-28');
    const r = asignarMeses(a, [mov('2026-05-27', -10), mov('2026-05-29', -10)], alCobrar);
    expect(r.claves).toEqual(['2026-05', '2026-06']);
  });

  it('sin cobro en el mes, corta el día de respaldo', () => {
    const r = asignarMeses(a, [mov('2026-07-27', -10), mov('2026-07-28', -10)], alCobrar);
    expect(r.claves).toEqual(['2026-07', '2026-08']);
    expect(r.inicios['2026-08']).toBe('2026-07-28');
  });

  it('valida la configuración', () => {
    expect(leerInicioMes({ modo: 'natural' })).toEqual(INICIO_NATURAL);
    expect(leerInicioMes({ modo: 'ingreso', ingreso: '  Nómina  ', respaldo: 25 })).toEqual({ modo: 'ingreso', ingreso: 'Nómina', respaldo: 25 });
    expect(leerInicioMes({ modo: 'ingreso', ingreso: '' })).toBeNull();
    expect(leerInicioMes({ modo: 'natural', respaldo: 10 })).toBeNull();
  });
});
