import { describe, expect, it } from 'vitest';
import { claveMovimiento, conceptoSugerido, leerExtracto } from '@/lib/extractos';
import { REVOLUT_CSV, aBuffer, bbvaXlsx } from './extractosEjemplo';

describe('lectura de extractos', () => {
  it('Revolut: solo la cuenta corriente y los completados, con la comisión descontada', async () => {
    const { formato, movimientos } = await leerExtracto(aBuffer(REVOLUT_CSV));
    expect(formato).toBe('revolut');
    expect(movimientos).toEqual([
      { fecha: '2026-05-03', concepto: 'Mercadona', detalle: 'Pago con tarjeta', importe: -45.3 },
      { fecha: '2026-05-05', concepto: 'Netflix', detalle: 'Pago con tarjeta', importe: -12.99 },
      { fecha: '2026-05-28', concepto: 'Nómina Empresa SL', detalle: 'Transferencia', importe: 1700 },
      { fecha: '2026-05-29', concepto: 'Cajero', detalle: 'Retirada de efectivo', importe: -51.5 },
    ]);
  });

  it('Revolut: lo hecho por la tarde se queda en su día', async () => {
    const csv = [
      'Tipo,Producto,Fecha de inicio,Fecha de finalización,Descripción,Importe,Comisión,Divisa,State,Saldo',
      'Transferir,Actual,2026-11-30 20:15:38,2026-11-30 20:15:40,Transferencia a MARIA GEMA,-50.00,0.00,EUR,COMPLETADO,272.12',
      'Pago con tarjeta,Actual,2026-11-01 23:59:00,2026-11-02 03:00:00,Bar,-3.00,0.00,EUR,COMPLETADO,269.12',
    ].join('\n');
    const { movimientos } = await leerExtracto(aBuffer(csv));
    expect(movimientos.map(m => m.fecha)).toEqual(['2026-11-30', '2026-11-01']);
  });

  it('Revolut: los pockets («Ahorros») salen aparte, con su saldo', async () => {
    const csv = [
      'Tipo,Producto,Fecha de inicio,Fecha de finalización,Descripción,Importe,Comisión,Divisa,State,Saldo',
      'Transferir,Actual,2026-10-30 20:29:05,2026-10-30 20:29:05,Al Pocket EUR Coche desde EUR,-100.00,0.00,EUR,COMPLETADO,331.13',
      'Transferir,Ahorros,2026-10-30 20:29:05,2026-10-30 20:29:05,Al Pocket EUR Coche desde EUR,100.00,0.00,EUR,COMPLETADO,187.25',
      'Pago con tarjeta,Ahorros,2026-11-01 04:19:16,2026-11-02 03:20:56,Synergym 171,-3.99,0.00,EUR,COMPLETADO,183.26',
    ].join('\n');
    const e = await leerExtracto(aBuffer(csv));
    expect(e.movimientos.map(m => m.importe)).toEqual([-100]);
    expect(e.saldos).toEqual([{ fecha: '2026-10-30', saldo: 331.13 }]);
    expect(e.pockets?.movimientos.map(m => [m.fecha, m.importe])).toEqual([['2026-10-30', 100], ['2026-11-01', -3.99]]);
    expect(e.pockets?.saldos).toEqual([{ fecha: '2026-10-30', saldo: 187.25 }, { fecha: '2026-11-02', saldo: 183.26 }]);
  });

  it('BBVA (Excel): fechas e importes y detalle con movimiento y observaciones', async () => {
    const { formato, movimientos } = await leerExtracto(await bbvaXlsx());
    expect(formato).toBe('bbva');
    expect(movimientos).toEqual([
      { fecha: '2026-05-02', concepto: 'Recibo préstamo', detalle: 'Adeudo · Préstamo 1234', importe: -120.72 },
      { fecha: '2026-05-10', concepto: 'Transferencia recibida', detalle: 'Transferencia · MARIA GEMA', importe: 1234.56 },
    ]);
  });
});

describe('claveMovimiento', () => {
  it('quita números, tildes, signos y palabras de una letra', () => {
    expect(claveMovimiento({ concepto: 'Pago en CONSUM 1234*', detalle: 'Tarjeta ****5678 Área' })).toBe('pago en consum tarjeta area');
  });

  it('la misma operación con otra referencia da la misma clave', () => {
    const a = claveMovimiento({ concepto: 'Transferencia', detalle: 'N 2026050112 MARIA GEMA' });
    const b = claveMovimiento({ concepto: 'Transferencia', detalle: 'N 2026060299 MARIA GEMA' });
    expect(a).toBe(b);
    expect(a).toBe('transferencia maria gema');
  });

  it('conceptoSugerido usa el detalle cuando el concepto es genérico', () => {
    expect(conceptoSugerido({ fecha: '2026-05-01', concepto: 'Pago de adeudo directo SEPA', detalle: 'N 2026050112345 AXA AURORA VIDA S.A. CIF A12345678', importe: -30 }))
      .toBe('AXA AURORA VIDA S.A.');
  });
});
