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
