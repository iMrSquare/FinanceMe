import { beforeAll, describe, expect, it } from 'vitest';
import { createCuenta, createPersonalCategoria, createPersonalMes, getDb, idAmbito } from '@/lib/db';
import { llenarMesConPrevisto } from '@/lib/previstoMes';
import { aplicarPorCuenta, proponerPorCuenta, type LineaImport, type Propuesta } from '@/lib/importacion';
import { conciliarMes } from '@/lib/conciliacion';
import { saldoEnFecha } from '@/lib/cuentas';
import type { MovimientoExtracto } from '@/lib/extractos';
import { crearUsuario, fijarHoy } from './fixtures';

const lineas = (movs: MovimientoExtracto[], ps: (Propuesta | null)[]): LineaImport[] => movs.flatMap((m, i) => {
  const p = ps[i];
  return p ? [{
    fecha: m.fecha, importe: m.importe, concepto: p.concepto, concepto_banco: m.concepto, detalle: m.detalle, accion: p.accion,
    categoria: p.categoria ?? 'Comida', hucha_id: p.hucha_id, cuenta_id: p.cuenta_id,
    existente: p.existente ? { tipo: p.existente.tipo, id: p.existente.id } : null, recordar: false, huella: p.huella,
  }] : [];
});

// «Rellenar con el Previsto» al crear un mes a mano, y el extracto que completa lo pendiente
describe('mes con el Previsto', () => {
  const a = { userId: 0 };
  let revolut: number, ahorro: number;
  const delMes = () => getDb().prepare(`SELECT mv.concepto, mv.tipo, mv.importe, mv.fecha, mv.realizado FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
    WHERE mv.ambito_id = ? AND m.anio = 2026 AND m.mes = 7 ORDER BY mv.id`).all(idAmbito(a)) as { concepto: string; tipo: string; importe: number; fecha: string | null; realizado: number }[];

  beforeAll(() => {
    fijarHoy();
    a.userId = crearUsuario('prev').userId;
    revolut = createCuenta(a, { nombre: 'Revolut', color: '#000', tipo: 'corriente', saldo_inicial: 1000, fecha_saldo: '2026-06-01', principal: true });
    ahorro = createCuenta(a, { nombre: 'Ahorro', color: '#0a0', tipo: 'ahorro', saldo_inicial: 0, fecha_saldo: '2026-06-01' });
    const comida = createPersonalCategoria(a.userId, 'Comida', '#f00');
    const plan = getDb().prepare(`INSERT INTO plan (ambito_id, tipo, concepto, importe, periodicidad, dia_cobro, clase, cuenta_id, contracuenta_id, categoria_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    plan.run(idAmbito(a), 'ingreso', 'Nómina', 1500, 'mensual', '2', 'fijo', revolut, null, null);
    plan.run(idAmbito(a), 'gasto', 'Netflix', 12.99, 'mensual', '5', 'recurrente', null, null, comida);
    plan.run(idAmbito(a), 'traspaso', 'Al ahorro', 100, 'mensual', '20', 'ahorro', revolut, ahorro, null);
    // Anual en marzo: no toca en julio
    plan.run(idAmbito(a), 'gasto', 'Seguro', 300, 'anual', '2026-03-10', 'fijo', revolut, null, comida);
  });

  it('mete como pendiente lo que toca en el mes, sin tocar el saldo (mes futuro) ni la conciliación', () => {
    createPersonalMes(a.userId, 7, 2026);
    expect(llenarMesConPrevisto(a, 2026, 7)).toBe(3);
    expect(delMes()).toEqual([
      { concepto: 'Nómina', tipo: 'ingreso', importe: 1500, fecha: '2026-07-02', realizado: 0 },
      { concepto: 'Netflix', tipo: 'gasto', importe: 12.99, fecha: '2026-07-05', realizado: 0 },
      { concepto: 'Al ahorro', tipo: 'traspaso', importe: 100, fecha: '2026-07-20', realizado: 0 },
    ]);
    expect(saldoEnFecha(a, revolut, '2026-07-31')).toBe(1000);
    const ingresos = conciliarMes(a, 2026, 7).comprobaciones.find(c => c.id === 'ingresos')!;
    expect(ingresos.lineas[0]).toEqual(expect.objectContaining({ estado: 'rojo', texto: 'Nómina' }));
  });

  it('al importar, cada movimiento del banco completa su línea pendiente en vez de duplicarla', () => {
    fijarHoy(new Date(2026, 6, 31, 12));
    const movs: MovimientoExtracto[] = [
      { fecha: '2026-07-01', concepto: 'Transferencia nomina empresa', detalle: '', importe: 1480 },
      { fecha: '2026-07-06', concepto: 'NETFLIX.COM', detalle: '', importe: -13.49 },
      { fecha: '2026-07-20', concepto: 'Traspaso', detalle: 'Pocket', importe: -100 },
      { fecha: '2026-07-08', concepto: 'Mercadona', detalle: '', importe: -40 },
    ];
    const { propuestas } = proponerPorCuenta(a, 'Revolut', movs);
    expect(propuestas.map(p => p!.accion)).toEqual(['existente', 'existente', 'existente', 'gasto']);
    expect(propuestas[1]!.motivo).toBe('Completa el previsto «Netflix» (12.99 € en el plan)');
    // Mismo importe y día: también lo dice, aunque se reconozca como «ya apuntado»
    expect(propuestas[2]!.motivo).toBe('Completa el previsto «Al ahorro»');

    const r = aplicarPorCuenta(a, 'Revolut', lineas(movs, propuestas));
    if ('error' in r) throw new Error(r.error);
    expect(r).toEqual(expect.objectContaining({ creados: 1, completados: 3 }));
    expect(delMes()).toEqual([
      { concepto: 'Nómina', tipo: 'ingreso', importe: 1480, fecha: '2026-07-01', realizado: 1 },
      { concepto: 'Netflix', tipo: 'gasto', importe: 13.49, fecha: '2026-07-06', realizado: 1 },
      { concepto: 'Al ahorro', tipo: 'traspaso', importe: 100, fecha: '2026-07-20', realizado: 1 },
      expect.objectContaining({ concepto: 'Mercadona', realizado: 1 }),
    ]);
    expect(saldoEnFecha(a, revolut, '2026-07-31')).toBe(1000 + 1480 - 13.49 - 100 - 40);

    // Reimportar el mismo extracto no crea ni completa nada
    const otra = proponerPorCuenta(a, 'Revolut', movs);
    expect(otra.propuestas.every(p => p!.accion === 'existente' && p!.motivo === 'Ya estaba')).toBe(true);
  });
});
