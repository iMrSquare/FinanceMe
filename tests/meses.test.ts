import { describe, it, expect, beforeAll } from 'vitest';
import { getDb, idAmbito, getOrCreateMes, createFijo, createPersonalGasto, createPersonalIngresoFijo, createPersonalMes, getPersonalMes, HOGAR } from '@/lib/db';
import { fijarHoy, crearUsuario } from './fixtures';

const lineas = (mesId: number) => (getDb().prepare('SELECT COUNT(*) AS n FROM movimientos WHERE mes_id = ?').get(mesId) as { n: number }).n;
const plan = (amb: number) => (getDb().prepare('SELECT COUNT(*) AS n FROM plan WHERE ambito_id = ?').get(amb) as { n: number }).n;

// El mes nace vacío: el Plan es referencia y no escribe en `movimientos`
describe('crear un mes', () => {
  beforeAll(() => fijarHoy());

  it('del Hogar no mete ninguna línea del plan', () => {
    createFijo('gasto', 'Hipoteca', null, null, 500, null, '5', null);
    createFijo('ingreso', 'Aportación Ana', null, null, 700, null, '1', null);
    expect(plan(idAmbito(HOGAR))).toBeGreaterThan(0);
    expect(lineas(getOrCreateMes(12, 2026).id)).toBe(0);
  });

  it('de Personal no mete ninguna línea del plan', () => {
    const a = crearUsuario('mes-vacio');
    createPersonalGasto(a.userId, { gasto: 'Gimnasio', importe: 30, categoria: null, banco: null, cobro: '3', vencimiento: null, comentario: null });
    createPersonalIngresoFijo(a.userId, { concepto: 'Nómina', importe: 1500, cobro: '28', comentario: null, banco: null });
    expect(plan(idAmbito(a))).toBe(2);
    createPersonalMes(a.userId, 12, 2026);
    expect(lineas(getPersonalMes(a.userId, 12, 2026)!.id)).toBe(0);
  });
});
