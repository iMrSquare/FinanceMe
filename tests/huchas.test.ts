import { beforeAll, describe, expect, it } from 'vitest';
import { getResumenCuentas } from '@/lib/cuentas';
import { createHucha, createMovimiento, getHucha } from '@/lib/db';
import { escenarioPersonal, fijarHoy } from './fixtures';

// Caracterización. En el modelo único una hucha es una cuenta de ahorro (docs/fase-0-plan.md):
// - la hucha con cuenta_id se funde con su cuenta, y su saldo es la suma de las dos partes (500 + 100);
// - una hucha nueva sin cuenta es una cuenta más, y su aportación sale de la principal.
describe('huchas y saldos de cuentas', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
  });

  const saldos = () => Object.fromEntries(getResumenCuentas(p.a).map(c => [c.nombre, c.saldo_actual]));

  it('con cuenta_id: sale de la principal y entra en la cuenta de la hucha', () => {
    // La fixture ya aporta 100 a «Viaje» (en Ahorro) desde Revolut
    expect(saldos()).toEqual({ Revolut: 3250, Ahorro: 600 });
    expect(getHucha(p.huchas.viaje, p.a)!.saldo).toBe(600);
  });

  it('sin cuenta_id: la hucha es una cuenta nueva y la aportación sale de la principal', () => {
    const antes = saldos();
    const colchon = createHucha({ nombre: 'Colchón', icono: null, saldo_inicial: 0, objetivo: null, fecha_objetivo: null }, p.a);
    createMovimiento(p.meses.mayo, { hucha_id: colchon, fecha: '2026-05-21', importe: 70, comentario: null }, p.a);
    expect(getHucha(colchon, p.a)!.saldo).toBe(70);
    expect(saldos()).toEqual({ ...antes, Revolut: antes.Revolut - 70, Colchón: 70 });
  });

  it('una aportación no hecha no cuenta en el saldo de la hucha ni en el actual de la cuenta', () => {
    const antes = saldos();
    createMovimiento(p.meses.junio, { hucha_id: p.huchas.viaje, fecha: '2026-06-28', importe: 25, comentario: null, hecho: false }, p.a);
    expect(getHucha(p.huchas.viaje, p.a)!.saldo).toBe(600);
    expect(saldos()).toEqual(antes);
  });
});
