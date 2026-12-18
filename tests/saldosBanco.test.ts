import { beforeAll, describe, expect, it } from 'vitest';
import { createCuenta } from '@/lib/db';
import { aplicarPorCuenta, proponerPorCuenta, type LineaImport } from '@/lib/importacion';
import { leerExtracto, saldosFinDeDia, saldosRevolut } from '@/lib/extractos';
import { guardarSaldoManual, saldosBanco } from '@/lib/saldosBanco';
import { crearUsuario, fijarHoy } from './fixtures';
import { REVOLUT_CSV, aBuffer, bbvaXlsx } from './extractosEjemplo';

describe('saldo del banco en los extractos', () => {
  it('Revolut: el saldo de cada día en que ya se había completado todo lo empezado', async () => {
    const { saldos } = await leerExtracto(aBuffer(REVOLUT_CSV));
    // Mercadona empieza el 3 y se completa el 4: el día 3 no tiene saldo fiable
    expect(saldos).toEqual([
      { fecha: '2026-05-04', saldo: 954.7 },
      { fecha: '2026-05-05', saldo: 941.71 },
      { fecha: '2026-05-28', saldo: 2641.71 },
      { fecha: '2026-05-29', saldo: 2590.21 },
    ]);
  });

  it('Revolut: un día con una compra a medias no da saldo', () => {
    const saldos = saldosRevolut([
      { inicio: '2026-05-01 10:00:00', fin: '2026-05-01 10:00:00', saldo: 100 },
      { inicio: '2026-05-01 22:00:00', fin: '2026-05-03 04:00:00', saldo: 80 },
      { inicio: '2026-05-02 09:00:00', fin: '2026-05-02 09:00:01', saldo: 90 },
    ]);
    // El 1 y el 2 se quedan fuera: la compra del 1 no se completa hasta el 3
    expect(saldos).toEqual([{ fecha: '2026-05-03', saldo: 80 }]);
  });

  it('BBVA y Cajamar: la última operación del día, vaya el fichero en un orden u otro', async () => {
    const { saldos } = await leerExtracto(await bbvaXlsx());
    expect(saldos).toEqual([{ fecha: '2026-05-02', saldo: 1000 }, { fecha: '2026-05-10', saldo: 2234.56 }]);
    const reciente = [{ fecha: '2026-05-10', saldo: 30 }, { fecha: '2026-05-10', saldo: 50 }, { fecha: '2026-05-09', saldo: 60 }];
    expect(saldosFinDeDia(reciente)).toEqual([{ fecha: '2026-05-09', saldo: 60 }, { fecha: '2026-05-10', saldo: 30 }]);
  });
});

describe('guardar el saldo del banco', () => {
  let a: { userId: number };
  let revolut: number;
  beforeAll(() => {
    fijarHoy();
    a = crearUsuario('saldos-banco');
    revolut = createCuenta(a, { nombre: 'Revolut', color: '#000000', saldo_inicial: 1000, fecha_saldo: '2026-05-01', principal: true });
  });

  it('al importar se guardan los saldos del extracto, y reimportar no los duplica', async () => {
    const ext = await leerExtracto(aBuffer(REVOLUT_CSV));
    const lineas = (): LineaImport[] => {
      const { propuestas } = proponerPorCuenta(a, 'Revolut', ext.movimientos);
      return ext.movimientos.map((m, i) => ({
        fecha: m.fecha, importe: m.importe, concepto: m.concepto, concepto_banco: m.concepto, detalle: m.detalle,
        accion: propuestas[i]!.accion === 'existente' ? 'existente' : m.importe < 0 ? 'gasto' : 'ingreso', categoria: null, hucha_id: null, cuenta_id: null,
        existente: propuestas[i]!.existente ? { tipo: propuestas[i]!.existente!.tipo, id: propuestas[i]!.existente!.id } : null,
        recordar: false, huella: propuestas[i]!.huella,
      }));
    };
    const r1 = aplicarPorCuenta(a, 'Revolut', lineas(), ext.saldos);
    if ('error' in r1) throw new Error(r1.error);
    expect(r1.saldos).toBe(4);
    const r2 = aplicarPorCuenta(a, 'Revolut', lineas(), ext.saldos);
    if ('error' in r2) throw new Error(r2.error);
    expect(saldosBanco(revolut).map(s => [s.fecha, s.saldo, s.origen])).toEqual([
      ['2026-05-04', 954.7, 'extracto'], ['2026-05-05', 941.71, 'extracto'], ['2026-05-28', 2641.71, 'extracto'], ['2026-05-29', 2590.21, 'extracto'],
    ]);
  });

  it('el saldo escrito a mano no lo pisa un extracto', async () => {
    guardarSaldoManual(revolut, '2026-05-05', 940);
    const ext = await leerExtracto(aBuffer(REVOLUT_CSV));
    aplicarPorCuenta(a, 'Revolut', [], ext.saldos);
    expect(saldosBanco(revolut, '2026-05-05', '2026-05-05')).toEqual([expect.objectContaining({ saldo: 940, origen: 'manual' })]);
  });
});
