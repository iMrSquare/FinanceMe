import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, createCuenta, createHucha } from '@/lib/db';
import { aplicarPorCuenta, guardarRegla, proponerPorCuenta, type LineaImport, type Propuesta } from '@/lib/importacion';
import { claveMovimiento, leerExtracto, type MovimientoExtracto } from '@/lib/extractos';
import { crearUsuario, fijarHoy } from './fixtures';
import { REVOLUT_CSV, aBuffer } from './extractosEjemplo';

/** Lo que haría el asistente si se acepta la propuesta tal cual */
function aceptarTodo(movs: MovimientoExtracto[], propuestas: (Propuesta | null)[], claves: string[]): LineaImport[] {
  return movs.flatMap((m, i) => {
    const p = propuestas[i];
    if (!p) return [];
    return [{
      fecha: m.fecha, importe: m.importe, concepto: p.concepto, concepto_banco: m.concepto, detalle: m.detalle,
      accion: p.accion, categoria: p.categoria, hucha_id: p.hucha_id, cuenta_id: p.cuenta_id,
      existente: p.existente ? { tipo: p.existente.tipo, id: p.existente.id } : null, recordar: false, mes: claves[i],
    }];
  });
}

function importar(a: { userId: number }, banco: string, movs: MovimientoExtracto[]) {
  const { propuestas, claves } = proponerPorCuenta(a, banco, movs);
  const r = aplicarPorCuenta(a, banco, aceptarTodo(movs, propuestas, claves));
  if ('error' in r) throw new Error(r.error);
  return r;
}

const contar = (a: { userId: number }) => {
  const db = getDb();
  const n = (tipo: string) => (db.prepare(`SELECT COUNT(*) AS n FROM movimientos mv JOIN ambitos am ON am.id = mv.ambito_id
    WHERE am.user_id = ? AND mv.tipo = ?`).get(a.userId, tipo) as { n: number }).n;
  return { gastos: n('gasto'), ingresos: n('ingreso') };
};

describe('importación de un extracto en una cuenta de Personal', () => {
  let a: { userId: number };
  let movs: MovimientoExtracto[];
  beforeAll(async () => {
    fijarHoy();
    a = crearUsuario('importa');
    createCuenta(a, { nombre: 'Revolut', color: '#000000', saldo_inicial: 0, fecha_saldo: '2026-04-01', principal: true });
    movs = (await leerExtracto(aBuffer(REVOLUT_CSV))).movimientos;
  });

  it('la primera vez crea el mes y una línea por movimiento', () => {
    const r = importar(a, 'Revolut', movs);
    expect(r.mesesCreados).toEqual(['2026-05']);
    expect(r.creados).toBe(4);
    expect(contar(a)).toEqual({ gastos: 3, ingresos: 1 });
  });

  it('reimportar el mismo extracto no crea líneas nuevas: las cruza con las que ya están', () => {
    const r = importar(a, 'Revolut', movs);
    expect(r.creados).toBe(0);
    expect(r.actualizados).toBe(4);
    expect(contar(a)).toEqual({ gastos: 3, ingresos: 1 });
  });
});

describe('reglas aprendidas', () => {
  let a: { userId: number };
  let pia: number;
  beforeAll(() => {
    fijarHoy();
    a = crearUsuario('reglas');
    const banco = createCuenta(a, { nombre: 'BBVA', color: '#0000ff', saldo_inicial: 0, fecha_saldo: '2026-04-01', principal: true });
    pia = createHucha({ nombre: 'PIA Intensa', icono: null, saldo_inicial: 0, objetivo: null, fecha_objetivo: null, cuenta_id: null }, a);
    void banco;
  });

  it('la regla se reconoce solo por el texto: todas las transferencias a la misma persona van a la hucha', () => {
    // Comportamiento actual (la Fase 1 lo cambia con condiciones de importe y día)
    const gema = (fecha: string, importe: number): MovimientoExtracto => ({ fecha, concepto: 'Transferencia realizada', detalle: 'MARIA GEMA', importe });
    guardarRegla(a, claveMovimiento(gema('2026-05-30', -50)), { accion: 'hucha', concepto: null, categoria: null, hucha_id: pia, cuenta_id: null });
    const { propuestas } = proponerPorCuenta(a, 'BBVA', [gema('2026-05-30', -50), gema('2026-05-02', -60)]);
    expect(propuestas.map(p => [p?.accion, p?.hucha_id, p?.recordado])).toEqual([['hucha', pia, true], ['hucha', pia, true]]);
  });
});
