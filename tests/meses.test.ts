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

describe('limpieza de líneas del Previsto', () => {
  it('propone solo lo pendiente del plan en el mes actual o posterior, o de 0 €', async () => {
    const { candidatasPrevisto, limpiarPrevisto } = await import('@/lib/limpiezaPrevisto');
    const { createPersonalGastoMes, setPersonalMesBloqueado } = await import('@/lib/db');
    const a = crearUsuario('limpieza');
    createPersonalGasto(a.userId, { gasto: 'Gimnasio', importe: 30, categoria: null, banco: null, cobro: '3', vencimiento: null, comentario: null });
    createPersonalGasto(a.userId, { gasto: 'Ocio', importe: 0, categoria: null, banco: null, cobro: null, vencimiento: null, comentario: null });
    const linea = (anio: number, mes: number, concepto: string, importe: number) =>
      createPersonalGastoMes(a.userId, anio, mes, { concepto, importe, categoria: null, banco: null, fecha: null, comentario: null });
    linea(2026, 10, 'Gimnasio', 30);   // pasado y con importe: real, no entra
    linea(2026, 12, 'gimnasio', 32);   // mes actual, mismo concepto: entra
    linea(2026, 12, 'Cine', 12);       // no está en el plan: no entra
    linea(2026, 9, 'Ocio', 0);         // de 0 €: entra
    setPersonalMesBloqueado(a.userId, 9, 2026, true);
    const hoy = new Date(2026, 11, 9);
    const mias = () => candidatasPrevisto(getDb(), hoy).filter(c => c.ambito.includes(`usuario ${a.userId}`));
    expect(mias().map(c => `${c.anio}-${c.mes} ${c.concepto}${c.bloqueado ? ' bloqueado' : ''}`)).toEqual(['2026-9 Ocio bloqueado', '2026-12 gimnasio']);

    const r = limpiarPrevisto(getDb(), { incluirBloqueados: false, hoy });
    expect(r.saltadasBloqueadas).toBeGreaterThanOrEqual(1);
    expect(mias().map(c => c.concepto)).toEqual(['Ocio']);
    limpiarPrevisto(getDb(), { incluirBloqueados: true, hoy });
    expect(mias()).toEqual([]);
  });
});
