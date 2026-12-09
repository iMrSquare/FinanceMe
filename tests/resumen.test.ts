import { beforeAll, describe, expect, it } from 'vitest';
import { getBalanceHistory, getPersonalEvolucion } from '@/lib/db';
import { escenarioHogar, escenarioPersonal, fijarHoy } from './fixtures';

// Caracterización de los totales del Resumen: ingresos, gastos y ahorro de cada mes
describe('resumen del mes', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
    escenarioHogar();
  });

  it('Personal: ingresos, gastos (también lo pendiente) y ahorro neto', () => {
    const meses = getPersonalEvolucion(p.a.userId, 3, { anio: 2026, mes: 6 });
    expect(meses.map(m => ({ mes: m.mes, ingresos: m.totalIngresos, gastos: m.totalGastos, balance: m.balance, ahorro: m.ahorroNeto, huchas: m.saldoHuchas }))).toEqual([
      // El gasto del 31 de marzo va a marzo: el mes sale de la fecha, aunque se apuntara desde abril.
      // La hucha «Viaje» se funde con su cuenta «Ahorro» (500 €): el saldo de huchas es la suma de las dos partes
      { mes: 4, ingresos: 1500, gastos: 250, balance: 1250, ahorro: 0, huchas: 500 },
      { mes: 5, ingresos: 1500, gastos: 300, balance: 1200, ahorro: 100, huchas: 600 },
      { mes: 6, ingresos: 0, gastos: 140, balance: -140, ahorro: 0, huchas: 600 },
    ]);
  });

  it('Hogar: aportaciones, gastos y ahorro neto', () => {
    const meses = getBalanceHistory(6);
    expect(meses.map(m => ({ mes: m.mes, ingresos: m.totalIngresos, gastos: m.totalGastos, balance: m.balance, ahorro: m.ahorroNeto, huchas: m.saldoHuchas }))).toEqual([
      { mes: 4, ingresos: 1400, gastos: 680, balance: 720, ahorro: 0, huchas: 0 },
      { mes: 5, ingresos: 1400, gastos: 600, balance: 800, ahorro: 150, huchas: 150 },
    ]);
  });
});
