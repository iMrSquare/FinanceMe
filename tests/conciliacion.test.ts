import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, idAmbito, insertarMovimiento, setMesBloqueado, getOrCreateMes, getUserById } from '@/lib/db';
import { cerrarMesConciliado, conciliarMes, descartarPlan, type IdComprobacion } from '@/lib/conciliacion';
import { guardarSaldoManual } from '@/lib/saldosBanco';
import { atenderMcp } from '@/lib/mcp';
import { escenarioPersonal, fijarHoy } from './fixtures';

const estados = (c: ReturnType<typeof conciliarMes>) =>
  Object.fromEntries(c.comprobaciones.map(k => [k.id, k.estado])) as Record<IdComprobacion, string>;

describe('conciliación del mes', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  let amb: number;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
    amb = idAmbito(p.a);
    const plan = getDb().prepare(`INSERT INTO plan (ambito_id, tipo, concepto, importe, periodicidad, clase, cuenta_id, contracuenta_id, categoria_id)
      VALUES (?, ?, ?, ?, 'mensual', ?, ?, ?, NULL)`);
    plan.run(amb, 'ingreso', 'Nómina', 1500, 'fijo', p.cuentas.revolut, null);
    plan.run(amb, 'traspaso', 'Viaje', 100, 'ahorro', p.cuentas.revolut, p.cuentas.ahorro);
    plan.run(amb, 'gasto', 'Gimnasio', 30, 'fijo', p.cuentas.revolut, null);
  });

  it('un mes que cuadra sale en verde (con los saldos del banco)', () => {
    // Mayo: Revolut 2.250 + 1.500 − 300 − 100 = 3.350; Ahorro 500 + 100 = 600
    guardarSaldoManual(p.cuentas.revolut, '2026-05-31', 3350);
    guardarSaldoManual(p.cuentas.ahorro, '2026-05-31', 600);
    const gym = getDb().prepare("SELECT id FROM plan WHERE ambito_id = ? AND concepto = 'Gimnasio'").get(amb) as { id: number };
    // El gimnasio no ha llegado: ámbar hasta que se marca «Ya no llegará»
    expect(estados(conciliarMes(p.a, 2026, 5)).pendientes).toBe('ambar');
    descartarPlan(p.a, gym.id, 2026, 5, true);
    const c = conciliarMes(p.a, 2026, 5);
    expect(c.estado).toBe('verde');
    expect(estados(c)).toEqual({ saldos: 'verde', traspasos: 'verde', ingresos: 'verde', ahorro: 'verde', enlaces: 'verde', pendientes: 'verde', presupuesto: 'verde' });
    expect(c.comprobaciones.find(k => k.id === 'saldos')!.resumen).toBe('2 de 2 cuadran');
  });

  it('una cuenta sin saldo del banco sale en gris y no impide el verde', () => {
    getDb().prepare('DELETE FROM saldos_banco WHERE cuenta_id = ?').run(p.cuentas.ahorro);
    const c = conciliarMes(p.a, 2026, 5);
    const ahorro = c.comprobaciones.find(k => k.id === 'saldos')!.lineas.find(l => l.texto === 'Ahorro')!;
    expect(ahorro.estado).toBe('gris');
    expect(ahorro.accion).toEqual({ tipo: 'saldo_banco', cuenta_id: p.cuentas.ahorro, fecha: '2026-05-31' });
    expect(c.estado).toBe('verde');
  });

  it('cerrar el mes lo bloquea y guarda el estado; desbloquearlo lo borra', () => {
    const r = cerrarMesConciliado(p.a, 2026, 5, false);
    expect('error' in r).toBe(false);
    const fila = () => getDb().prepare('SELECT bloqueado, conciliacion FROM meses WHERE id = ?').get(p.meses.mayo) as { bloqueado: number; conciliacion: string | null };
    expect(fila().bloqueado).toBe(1);
    expect(JSON.parse(fila().conciliacion!)).toEqual(expect.objectContaining({ estado: 'verde', comprobaciones: expect.arrayContaining([expect.objectContaining({ id: 'saldos', estado: 'verde' })]) }));
    expect(conciliarMes(p.a, 2026, 5).cierre?.estado).toBe('verde');
    setMesBloqueado(p.meses.mayo, false);
    expect(fila()).toEqual({ bloqueado: 0, conciliacion: null });
  });

  it('con ámbar, cerrar pide aceptarlo', () => {
    const gym = getDb().prepare("SELECT id FROM plan WHERE ambito_id = ? AND concepto = 'Gimnasio'").get(amb) as { id: number };
    descartarPlan(p.a, gym.id, 2026, 5, false);
    expect(cerrarMesConciliado(p.a, 2026, 5, false)).toEqual({ error: expect.stringMatching(/ámbar/) });
    expect('error' in cerrarMesConciliado(p.a, 2026, 5, true)).toBe(false);
    setMesBloqueado(p.meses.mayo, false);
  });

  it('un mes con 3 descuadres: saldo, traspaso cojo y enlace roto', () => {
    // Abril: Revolut termina en 2.250, pero el banco dice 2.240
    guardarSaldoManual(p.cuentas.revolut, '2026-04-30', 2240);
    // Traspaso cojo: sale de Revolut como gasto y entra en Ahorro como ingreso, sin juntar
    insertarMovimiento(amb, { mes_id: p.meses.abril, tipo: 'gasto', fecha: '2026-04-20', importe: 50, concepto: 'A la cuenta de ahorro', cuenta_id: p.cuentas.revolut, categoria_id: null });
    insertarMovimiento(amb, { mes_id: p.meses.abril, tipo: 'ingreso', fecha: '2026-04-21', importe: 50, concepto: 'De Revolut', cuenta_id: p.cuentas.ahorro });
    // Enlace roto: el gemelo del Hogar tiene otro importe
    const hogar = idAmbito(null);
    const gemelo = insertarMovimiento(hogar, { mes_id: getOrCreateMes(4, 2026).id, tipo: 'ingreso', fecha: '2026-04-03', importe: 700, concepto: 'ana' });
    const casa = insertarMovimiento(amb, { mes_id: p.meses.abril, tipo: 'gasto', fecha: '2026-04-03', importe: 700, concepto: 'Casa', cuenta_id: p.cuentas.revolut, enlace_id: gemelo, enlace_tipo: 'aportacion' });
    getDb().prepare('UPDATE movimientos SET enlace_id = ?, importe = 650 WHERE id = ?').run(casa, gemelo);

    const c = conciliarMes(p.a, 2026, 4);
    const e = estados(c);
    expect([e.saldos, e.traspasos, e.enlaces]).toEqual(['rojo', 'rojo', 'rojo']);
    expect(c.estado).toBe('rojo');
    const saldo = c.comprobaciones.find(k => k.id === 'saldos')!.lineas.find(l => l.texto === 'Revolut')!;
    // 2.250 − 50 − 700 = 1.500 en la app; el banco dice 2.240
    expect(saldo.importe).toBe(740);
    expect(c.comprobaciones.find(k => k.id === 'traspasos')!.lineas[0].movimientos!.map(m => m.concepto)).toEqual(['A la cuenta de ahorro', 'De Revolut']);
    expect(c.comprobaciones.find(k => k.id === 'enlaces')!.lineas[0].texto).toMatch(/700,00 €.*650,00 €/);
    // Con algo en rojo no se puede cerrar
    expect(cerrarMesConciliado(p.a, 2026, 4, true)).toEqual({ error: expect.stringMatching(/rojo/) });
  });

  it('MCP conciliar_mes devuelve las comprobaciones', async () => {
    const r = await atenderMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'conciliar_mes', arguments: { anio: 2026, mes: 4 } } },
      { user: getUserById(p.a.userId)!, permiso: 0, claveId: 1 });
    const res = JSON.parse((r as { result: { content: { text: string }[] } }).result.content[0].text);
    expect(res.estado).toBe('rojo');
    expect(res.comprobaciones.map((k: { id: string }) => k.id)).toEqual(['saldos', 'traspasos', 'ingresos', 'ahorro', 'enlaces', 'pendientes', 'presupuesto']);
  });
});

describe('gastos pagados desde una cuenta de ahorro', () => {
  it('con categoría es un gasto (verde); sin ella, quizá una retirada (ámbar)', () => {
    fijarHoy();
    const p = escenarioPersonal('bea');
    const amb = idAmbito(p.a);
    const ocio = (getDb().prepare("SELECT id FROM categorias WHERE ambito_id = ? AND nombre = 'Ocio'").get(amb) as { id: number }).id;
    const gasto = getDb().prepare(`INSERT INTO movimientos (ambito_id, mes_id, tipo, cuenta_id, fecha, importe, concepto, categoria_id, realizado)
      VALUES (?, ?, 'gasto', ?, '2026-05-19', 100, ?, ?, 1)`);
    gasto.run(amb, p.meses.mayo, p.cuentas.ahorro, 'Asesoría', ocio);
    const ahorro = () => conciliarMes(p.a, 2026, 5).comprobaciones.find(k => k.id === 'ahorro')!;
    expect(ahorro().estado).toBe('verde');
    gasto.run(amb, p.meses.mayo, p.cuentas.ahorro, 'Sin saber', null);
    expect(ahorro().estado).toBe('ambar');
  });
});
