import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, idAmbito } from '@/lib/db';
import { getReparto, guardarReparto } from '@/lib/reparto';
import { escenarioPersonal, fijarHoy } from './fixtures';

describe('reparto del Plan', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  let amb: number;
  const idDe = (concepto: string) => (getDb().prepare('SELECT id FROM plan WHERE ambito_id = ? AND concepto = ?').get(amb, concepto) as { id: number }).id;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
    amb = idAmbito(p.a);
    const comida = (getDb().prepare("SELECT id FROM categorias WHERE ambito_id = ? AND nombre = 'Comida'").get(amb) as { id: number }).id;
    const plan = getDb().prepare(`INSERT INTO plan (ambito_id, tipo, concepto, importe, periodicidad, dia_cobro, clase, cuenta_id, contracuenta_id, categoria_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    plan.run(amb, 'ingreso', 'Nómina', 1500, 'mensual', '2026-01-02', 'fijo', p.cuentas.revolut, null, null);
    plan.run(amb, 'gasto', 'Seguro', 120, 'anual', '2026-03-10', 'fijo', p.cuentas.revolut, null, null);
    plan.run(amb, 'gasto', 'Agua', 60, 'bimensual', '2026-01-15', 'recurrente', p.cuentas.revolut, null, null);
    plan.run(amb, 'traspaso', 'Viaje', 100, 'mensual', '2026-01-03', 'ahorro', p.cuentas.revolut, p.cuentas.ahorro, null);
    plan.run(amb, 'gasto', 'Comida', 0, 'mensual', null, 'fijo', p.cuentas.revolut, null, comida);
  });

  it('pasa cada línea a su importe al mes y la agrupa por dónde se aparta', () => {
    const r = getReparto(p.a);
    const linea = (c: string) => r.grupos.flatMap(g => g.lineas).find(l => l.concepto === c);
    expect(linea('Seguro')).toEqual(expect.objectContaining({ mensual: 10, grupo: 'Se queda en Revolut' }));
    expect(linea('Agua')).toEqual(expect.objectContaining({ mensual: 30, grupo: 'Se queda en Revolut' }));
    expect(linea('Viaje')).toEqual(expect.objectContaining({ mensual: 100, grupo: 'Ahorro' }));
    // Sin importe y sin estimar no aparece
    expect(linea('Comida')).toBeUndefined();
    expect(r.totalIngresos).toBe(1500);
    expect(r.totalFijo).toBe(140);
    expect(r.libre).toBe(1360);
    // Lo que se queda en la principal va al final
    expect(r.grupos.map(g => g.nombre)).toEqual(['Ahorro', 'Se queda en Revolut']);
  });

  it('una línea estimada usa la media de lo gastado en su categoría', () => {
    // Comida: abril 200 y mayo 300 (junio es el mes en curso y no cuenta)
    guardarReparto(p.a, idDe('Comida'), { apartado: null, estimado: true, estimado_meses: 2 });
    const r = getReparto(p.a);
    const comida = r.grupos.flatMap(g => g.lineas).find(l => l.concepto === 'Comida')!;
    expect(comida).toEqual(expect.objectContaining({ mensual: 250, estimado: true, estimado_meses: 2 }));
    expect(r.estimado).toBe(true);
    expect(r.totalFijo).toBe(390);
  });

  it('un traspaso que sale de otra cuenta se aparta en la de origen, con su destino', () => {
    const db = getDb();
    const bbva = Number(db.prepare("INSERT INTO cuentas (ambito_id, nombre, tipo, saldo_inicial, fecha_saldo) VALUES (?, 'BBVA', 'corriente', 0, '2026-01-01')").run(amb).lastInsertRowid);
    db.prepare(`INSERT INTO plan (ambito_id, tipo, concepto, importe, periodicidad, dia_cobro, clase, cuenta_id, contracuenta_id)
      VALUES (?, 'traspaso', 'Plan de pensiones', 200, 'mensual', '2026-01-10', 'ahorro', ?, ?)`).run(amb, bbva, p.cuentas.ahorro);
    const r = getReparto(p.a);
    const pia = r.grupos.flatMap(g => g.lineas).find(l => l.concepto === 'Plan de pensiones')!;
    expect(pia).toEqual(expect.objectContaining({ grupo: 'BBVA', destino: 'Ahorro' }));
    // El que sale de la principal sigue yendo a su destino
    expect(r.grupos.flatMap(g => g.lineas).find(l => l.concepto === 'Viaje')).toEqual(expect.objectContaining({ grupo: 'Ahorro', destino: null }));
    db.prepare("DELETE FROM plan WHERE ambito_id = ? AND concepto = 'Plan de pensiones'").run(amb);
  });

  it('«Se aparta en» manda sobre lo deducido', () => {
    guardarReparto(p.a, idDe('Seguro'), { apartado: 'Pocket Seguros', estimado: false, estimado_meses: null });
    const r = getReparto(p.a);
    expect(r.grupos.find(g => g.nombre === 'Pocket Seguros')?.lineas.map(l => l.concepto)).toEqual(['Seguro']);
    expect(r.sugerencias).toEqual(expect.arrayContaining(['Revolut', 'Ahorro', 'Hogar', 'Pocket Seguros']));
  });
});
