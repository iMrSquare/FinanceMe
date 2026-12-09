import { beforeAll, describe, expect, it } from 'vitest';
import { getResumenCuentas, getCuentaDetalle } from '@/lib/cuentas';
import { escenarioPersonal, escenarioHogar, fijarHoy } from './fixtures';

// Caracterización de los saldos de cuentas.ts (comportamiento de v0.2.2)
describe('saldos de cuentas', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  let h: ReturnType<typeof escenarioHogar>;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
    h = escenarioHogar();
  });

  const cuenta = (a: Parameters<typeof getResumenCuentas>[0], id: number) => getResumenCuentas(a).find(c => c.id === id)!;

  it('Personal: saldo inicial + movimientos realizados = saldo actual', () => {
    // 1000 + 1500 − 200 − 50 + 1500 − 300 − 100 (hucha) − 100 (Mercado, cobrado)
    expect(cuenta(p.a, p.cuentas.revolut).saldo_actual).toBe(3250);
    expect(cuenta(p.a, p.cuentas.ahorro).saldo_actual).toBe(600);
  });

  it('lo pendiente solo entra en el saldo proyectado', () => {
    // El Concierto de 40 € de junio está sin cobrar
    expect(cuenta(p.a, p.cuentas.revolut).saldo_proyectado).toBe(3210);
    expect(cuenta(p.a, p.cuentas.ahorro).saldo_proyectado).toBe(600);
  });

  it('lo anterior a fecha_saldo no cuenta', () => {
    const detalle = getCuentaDetalle(p.a, p.cuentas.revolut)!;
    expect(detalle.movimientos.map(m => m.concepto)).not.toContain('Anterior al saldo');
    // El saldo tras el último movimiento es el proyectado
    expect(detalle.movimientos.at(-1)!.saldo).toBe(3210);
  });

  it('Hogar: las aportaciones sin cuenta entran en la principal', () => {
    // 2000 + 1400 − 680 + 1400 − 600 − 150 (hucha en Revolut Hogar)
    expect(cuenta(h.a, h.cuentas.cajamar).saldo_actual).toBe(3370);
    expect(cuenta(h.a, h.cuentas.revolut).saldo_actual).toBe(150);
  });
});
