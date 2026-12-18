import { beforeAll, describe, expect, it } from 'vitest';
import {
  createPersonalGastoMes, createPersonalIngresoMes, createPersonalMes, getDb, getPersonalGastoMesRef, updatePersonalGastoMes,
  setPersonalMesBloqueado, MesBloqueadoError,
} from '@/lib/db';
import { INICIO_POR_DEFECTO, asignarMeses, getCortes, setInicioMes, validarInicioMes, claveMes, type InicioMes } from '@/lib/inicioMes';
import type { MovimientoExtracto } from '@/lib/extractos';
import { crearUsuario, fijarHoy } from './fixtures';

const mov = (fecha: string, importe: number, concepto = 'Compra'): MovimientoExtracto => ({ fecha, concepto, detalle: '', importe });
const alCobrar: InicioMes = { modo: 'nomina', concepto: 'Nomina Empresa', respaldo: 28 };

describe('inicio de mes', () => {
  let a: { userId: number };
  beforeAll(() => { fijarHoy(); a = crearUsuario('nomina'); });

  it('por defecto, cada movimiento va al mes de su fecha', () => {
    const r = asignarMeses(a, [mov('2026-05-10', -10), mov('2026-05-31', -10), mov('2026-06-01', -10)], INICIO_POR_DEFECTO);
    expect(r).toEqual({ claves: ['2026-05', '2026-05', '2026-06'], inicios: {} });
  });

  it('el día N: desde ese día, al mes siguiente', () => {
    const r = asignarMeses(a, [mov('2026-05-24', -10), mov('2026-05-25', -10), mov('2026-12-31', -10)], { modo: 'dia', dia: 25 });
    expect(r.claves).toEqual(['2026-05', '2026-06', '2027-01']);
    expect(r.inicios['2026-06']).toBe('2026-05-25');
  });

  it('al cobrar la nómina: desde el cobro del extracto, todo va al mes siguiente', () => {
    const r = asignarMeses(a, [
      mov('2026-05-10', -10),
      mov('2026-05-26', 1700, 'NOMINA EMPRESA SL'),
      mov('2026-05-27', -10),
    ], alCobrar);
    expect(r.claves).toEqual(['2026-05', '2026-06', '2026-06']);
    expect(r.inicios['2026-06']).toBe('2026-05-26');
  });

  it('el cobro visto se recuerda y corta también el extracto de otra cuenta', () => {
    expect(getCortes(a)['2026-05']).toBe('2026-05-26');
    const r = asignarMeses(a, [mov('2026-05-25', -10), mov('2026-05-26', -10)], alCobrar);
    expect(r.claves).toEqual(['2026-05', '2026-06']);
  });

  it('sin cobro en el mes, corta el día de respaldo', () => {
    const r = asignarMeses(a, [mov('2026-07-27', -10), mov('2026-07-28', -10)], alCobrar);
    expect(r.claves).toEqual(['2026-07', '2026-08']);
    expect(r.inicios['2026-08']).toBe('2026-07-28');
  });

  it('valida la configuración (también el formato antiguo)', () => {
    expect(validarInicioMes({ modo: 'natural' })).toEqual(INICIO_POR_DEFECTO);
    expect(validarInicioMes({ modo: 'ingreso', ingreso: '  Nómina  ', respaldo: 25 })).toEqual({ modo: 'nomina', concepto: 'Nómina', respaldo: 25 });
    expect(validarInicioMes({ modo: 'nomina', concepto: '' })).toBeNull();
    expect(validarInicioMes({ modo: 'dia', dia: 31 })).toBeNull();
    expect(validarInicioMes({ modo: 'nomina', concepto: 'Nomina', respaldo: 10 })).toBeNull();
  });
});

describe('el mes de lo apuntado a mano sale de la fecha', () => {
  let a: { userId: number };
  const mesDe = (id: number) => { const r = getPersonalGastoMesRef(id, a.userId)!; return `${r.anio}-${String(r.mes).padStart(2, '0')}`; };
  const gasto = (fecha: string, desde = { anio: 2026, mes: 9 }) =>
    createPersonalGastoMes(a.userId, desde.anio, desde.mes, { concepto: 'Cena', importe: 30, categoria: null, banco: null, fecha, comentario: null });

  beforeAll(() => { fijarHoy(); a = crearUsuario('manual'); setInicioMes(a, alCobrar); });

  it('un gasto del día 30 cae en el mes siguiente, igual que importado (respaldo)', () => {
    expect(mesDe(gasto('2026-09-30'))).toBe('2026-10');
    expect(asignarMeses(a, [mov('2026-09-30', -30)]).claves).toEqual(['2026-10']);
  });

  it('el cobro de la nómina apuntado a mano corta el mes desde su día', () => {
    createPersonalIngresoMes(a.userId, 2026, 9, { concepto: 'Nomina Empresa', importe: 1700, fecha: '2026-08-25', comentario: null, banco: null });
    expect(claveMes(a, '2026-08-24')).toBe('2026-08');
    expect(claveMes(a, '2026-08-25')).toBe('2026-09');
    expect(mesDe(gasto('2026-08-26'))).toBe('2026-09');
  });

  it('sin fecha, va al mes desde el que se apunta', () => {
    expect(mesDe(createPersonalGastoMes(a.userId, 2026, 9, { concepto: 'Sin fecha', importe: 5, categoria: null, banco: null, fecha: null, comentario: null }))).toBe('2026-09');
  });

  it('al cambiar la fecha, cambia de mes', () => {
    const id = gasto('2026-09-10');
    expect(mesDe(id)).toBe('2026-09');
    updatePersonalGastoMes(id, a.userId, { concepto: 'Cena', importe: 30, categoria: null, banco: null, fecha: '2026-10-05', comentario: null });
    expect(mesDe(id)).toBe('2026-10');
  });

  it('no deja apuntar en un mes bloqueado', () => {
    createPersonalMes(a.userId, 11, 2026);
    setPersonalMesBloqueado(a.userId, 11, 2026, true);
    expect(() => gasto('2026-11-05')).toThrow(MesBloqueadoError);
    expect((getDb().prepare("SELECT COUNT(*) AS n FROM movimientos WHERE concepto = 'Cena' AND fecha = '2026-11-05'").get() as { n: number }).n).toBe(0);
  });
});
