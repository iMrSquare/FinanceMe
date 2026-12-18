import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, createCuenta } from '@/lib/db';
import { aplicarPorCuenta, proponerPorCuenta, type LineaImport, type Propuesta } from '@/lib/importacion';
import type { MovimientoExtracto } from '@/lib/extractos';
import { crearUsuario, fijarHoy } from './fixtures';

function aceptarTodo(movs: MovimientoExtracto[], propuestas: (Propuesta | null)[]): LineaImport[] {
  return movs.flatMap((m, i) => {
    const p = propuestas[i];
    return p ? [{
      fecha: m.fecha, importe: m.importe, concepto: p.concepto, concepto_banco: m.concepto, detalle: m.detalle,
      accion: p.accion, categoria: p.categoria, hucha_id: p.hucha_id, cuenta_id: p.cuenta_id,
      existente: p.existente ? { tipo: p.existente.tipo, id: p.existente.id } : null, recordar: false, huella: p.huella,
    }] : [];
  });
}
function importar(a: { userId: number }, banco: string, movs: MovimientoExtracto[]) {
  const { propuestas } = proponerPorCuenta(a, banco, movs);
  const r = aplicarPorCuenta(a, banco, aceptarTodo(movs, propuestas));
  if ('error' in r) throw new Error(r.error);
  return { ...r, propuestas };
}
const lineas = (a: { userId: number }) => getDb().prepare(`SELECT mv.tipo, mv.importe, c1.nombre AS desde, c2.nombre AS hacia FROM movimientos mv
  JOIN ambitos am ON am.id = mv.ambito_id LEFT JOIN cuentas c1 ON c1.id = mv.cuenta_id LEFT JOIN cuentas c2 ON c2.id = mv.contracuenta_id
  WHERE am.user_id = ? ORDER BY mv.id`).all(a.userId);

describe('traspasos entre cuentas propias', () => {
  beforeAll(() => fijarHoy());

  function preparar(nombre: string) {
    const a = crearUsuario(nombre);
    createCuenta(a, { nombre: 'Revolut', color: '#000000', saldo_inicial: 0, fecha_saldo: '2026-04-01', principal: true });
    createCuenta(a, { nombre: 'BBVA', color: '#0000ff', saldo_inicial: 0, fecha_saldo: '2026-04-01', alias: 'Banco Bilbao' });
    return a;
  }

  it('Revolut→BBVA importado desde las dos cuentas es un solo traspaso', () => {
    const a = preparar('traspaso1');
    const r1 = importar(a, 'Revolut', [{ fecha: '2026-05-10', concepto: 'To BBVA', detalle: 'Transfer', importe: -100 }]);
    expect(r1.propuestas[0]).toMatchObject({ accion: 'transferencia' });
    // BBVA lo fecha un día después y no nombra a Revolut
    const r2 = importar(a, 'BBVA', [{ fecha: '2026-05-11', concepto: 'Transferencia recibida', detalle: 'JUAN PEREZ', importe: 100 }]);
    expect(r2).toMatchObject({ creados: 0, yaEstaban: 1 });
    expect(lineas(a)).toEqual([{ tipo: 'traspaso', importe: 100, desde: 'Revolut', hacia: 'BBVA' }]);
    // Reimportar cualquiera de los dos no cambia nada
    expect(importar(a, 'BBVA', [{ fecha: '2026-05-11', concepto: 'Transferencia recibida', detalle: 'JUAN PEREZ', importe: 100 }])).toMatchObject({ creados: 0, yaEstaban: 1 });
    expect(importar(a, 'Revolut', [{ fecha: '2026-05-10', concepto: 'To BBVA', detalle: 'Transfer', importe: -100 }])).toMatchObject({ creados: 0, yaEstaban: 1 });
    expect(lineas(a)).toHaveLength(1);
  });

  it('si la cara de BBVA entró antes como ingreso, al importar Revolut se junta en un traspaso', () => {
    const a = preparar('traspaso2');
    importar(a, 'BBVA', [{ fecha: '2026-05-11', concepto: 'Transferencia recibida', detalle: 'JUAN PEREZ', importe: 200 }]);
    expect(lineas(a)).toEqual([{ tipo: 'ingreso', importe: 200, desde: 'BBVA', hacia: null }]);
    const r = importar(a, 'Revolut', [{ fecha: '2026-05-09', concepto: 'To BBVA', detalle: 'Transfer', importe: -200 }]);
    expect(r).toMatchObject({ creados: 0, yaEstaban: 1, juntados: 1 });
    expect(lineas(a)).toEqual([{ tipo: 'traspaso', importe: 200, desde: 'Revolut', hacia: 'BBVA' }]);
    expect(importar(a, 'BBVA', [{ fecha: '2026-05-11', concepto: 'Transferencia recibida', detalle: 'JUAN PEREZ', importe: 200 }])).toMatchObject({ creados: 0, yaEstaban: 1 });
  });

  it('reconoce la otra cuenta por su alias', () => {
    const a = preparar('traspaso3');
    const { propuestas } = proponerPorCuenta(a, 'Revolut', [{ fecha: '2026-05-12', concepto: 'Transfer to Banco Bilbao', detalle: '', importe: -30 }]);
    expect(propuestas[0]).toMatchObject({ accion: 'transferencia' });
  });
});
