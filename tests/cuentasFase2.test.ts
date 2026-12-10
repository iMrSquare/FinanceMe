import { beforeAll, describe, expect, it } from 'vitest';
import { createCuenta, fechaSaldoPorDefecto, getCuenta, getUserById, updateCuenta } from '@/lib/db';
import { cuadrarCuenta, getResumenCuentas } from '@/lib/cuentas';
import { getTarjetasResumen } from '@/lib/resumenTarjetas';
import { guardarSaldoManual } from '@/lib/saldosBanco';
import { leerCuenta } from '@/lib/cuentasApi';
import { atenderMcp } from '@/lib/mcp';
import { crearUsuario, escenarioPersonal, fijarHoy } from './fixtures';

describe('cuentas: saldo inicial, suma en el total y cuadrar', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
  });

  it('la fecha por defecto del saldo inicial es el día 1 del primer mes con datos, nunca hoy', () => {
    // El primer mes con movimientos es marzo (el gasto con fecha anterior al saldo inicial cae ahí)
    expect(fechaSaldoPorDefecto(p.a)).toBe('2026-03-01');
    // Un ámbito sin datos: el día 1 del mes actual (hoy es el 15 de junio)
    expect(fechaSaldoPorDefecto(crearUsuario('vacio'))).toBe('2026-06-01');
  });

  it('una cuenta creada sin tocar la fecha no deja fuera los movimientos anteriores', () => {
    const id = createCuenta(p.a, { nombre: 'Efectivo', color: '#999999', saldo_inicial: 0 });
    expect(getCuenta(id, p.a)!.fecha_saldo).toBe('2026-03-01');
    // Si ya tiene movimientos más antiguos, la fecha por defecto de la cuenta es la del primero
    expect(fechaSaldoPorDefecto(p.a, p.cuentas.revolut)).toBe('2026-03-01');
  });

  it('al crear una cuenta hay que escribir el saldo inicial (0 vale)', () => {
    expect(leerCuenta({ nombre: 'Nueva' }, true)).toMatch(/saldo inicial/);
    expect(leerCuenta({ nombre: 'Nueva', saldo_inicial: 0 }, true)).toEqual(expect.objectContaining({ saldo_inicial: 0 }));
    // Al editar no hace falta mandarlo
    expect(typeof leerCuenta({ nombre: 'Nueva' })).toBe('object');
  });

  it('una cuenta desmarcada no suma en «Dinero en cuentas» y el Resumen lo indica; la principal no se desmarca', () => {
    const antes = getTarjetasResumen(p.a, 2026, 6).cuentas;
    expect(antes.fuera.n).toBe(0);
    const ahorro = getResumenCuentas(p.a).find(c => c.id === p.cuentas.ahorro)!;
    updateCuenta(p.cuentas.ahorro, p.a, { nombre: 'Ahorro', color: '#00aa00', suma_en_total: false });
    const despues = getTarjetasResumen(p.a, 2026, 6).cuentas;
    expect(despues.fuera).toEqual({ n: 1, saldo: ahorro.saldo_actual });
    expect(despues.saldo).toBeCloseTo(antes.saldo - ahorro.saldo_actual, 2);
    // La cuenta sigue con su saldo
    expect(getResumenCuentas(p.a).find(c => c.id === p.cuentas.ahorro)!.saldo_actual).toBe(ahorro.saldo_actual);

    updateCuenta(p.cuentas.revolut, p.a, { nombre: 'Revolut', color: '#000000', suma_en_total: false });
    expect(getCuenta(p.cuentas.revolut, p.a)!.suma_en_total).toBe(1);
    // Una cuenta desmarcada que pasa a ser la principal vuelve a sumar
    updateCuenta(p.cuentas.ahorro, p.a, { nombre: 'Ahorro', color: '#00aa00', principal: true });
    expect(getCuenta(p.cuentas.ahorro, p.a)!.suma_en_total).toBe(1);
    updateCuenta(p.cuentas.revolut, p.a, { nombre: 'Revolut', color: '#000000', principal: true });
  });

  it('cuadrar: diferencia con el banco y el último día que cuadraba', () => {
    // Revolut: 1.000 + 1.500 − 200 − 50 = 2.250 al acabar abril
    expect(cuadrarCuenta(p.a, p.cuentas.revolut, '2026-04-30', 2250)).toEqual({ fecha: '2026-04-30', banco: 2250, app: 2250, diferencia: 0, cuadrabaEl: null });
    guardarSaldoManual(p.cuentas.revolut, '2026-04-30', 2250);
    // Al acabar mayo: 2.250 + 1.500 − 300 − 100 = 3.350; el banco dice 3.340
    const c = cuadrarCuenta(p.a, p.cuentas.revolut, '2026-05-31', 3340)!;
    expect(c).toEqual({ fecha: '2026-05-31', banco: 3340, app: 3350, diferencia: -10, cuadrabaEl: '2026-04-30' });
  });

  it('MCP editar_cuenta: sin confirmar no cambia nada; con confirmar sí', async () => {
    const llamar = async (args: Record<string, unknown>) => {
      const r = await atenderMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'editar_cuenta', arguments: args } },
        { user: getUserById(p.a.userId)!, permiso: 2, claveId: 1 });
      const res = (r as { result: { isError?: boolean; content: { text: string }[] } }).result;
      if (res.isError) throw new Error(res.content[0].text);
      return JSON.parse(res.content[0].text);
    };
    const vista = await llamar({ cuenta: 'Ahorro', suma_en_total: false, saldo_inicial: 600 });
    expect(vista.confirmado).toBe(false);
    expect(vista.quedaria).toEqual({ saldo_inicial: 600, fecha_saldo: '2026-04-01', suma_en_total: false });
    expect(getCuenta(p.cuentas.ahorro, p.a)!.saldo_inicial).toBe(500);
    const hecho = await llamar({ cuenta: 'Ahorro', suma_en_total: false, saldo_inicial: 600, confirmar: true });
    expect(hecho.confirmado).toBe(true);
    expect(getCuenta(p.cuentas.ahorro, p.a)).toEqual(expect.objectContaining({ saldo_inicial: 600, suma_en_total: 0 }));
    await expect(llamar({ cuenta: 'Revolut', suma_en_total: false, confirmar: true })).rejects.toThrow(/principal/);
  });
});
