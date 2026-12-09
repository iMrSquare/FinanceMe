import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, createCuenta, createHucha } from '@/lib/db';
import { aplicarPorCuenta, proponerPorCuenta, type LineaImport, type Propuesta } from '@/lib/importacion';
import { guardarRegla, validarRegla, type DatosRegla } from '@/lib/reglas';
import { leerExtracto, type MovimientoExtracto } from '@/lib/extractos';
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
      existente: p.existente ? { tipo: p.existente.tipo, id: p.existente.id } : null, recordar: false, mes: claves[i], huella: p.huella,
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

  it('reimportar el mismo extracto no crea líneas nuevas: ya estaban', () => {
    const r = importar(a, 'Revolut', movs);
    expect(r.creados).toBe(0);
    expect(r.yaEstaban).toBe(4);
    expect(contar(a)).toEqual({ gastos: 3, ingresos: 1 });
  });
});

describe('reglas con condiciones', () => {
  let a: { userId: number };
  let pia: number;
  let otros: number;
  let ocio: number;
  const gema = (fecha: string, importe: number): MovimientoExtracto => ({ fecha, concepto: 'Transferencia realizada', detalle: 'MARIA GEMA', importe });
  const regla = (v: Record<string, unknown>): DatosRegla => {
    const d = validarRegla(a, v);
    if (typeof d === 'string') throw new Error(d);
    return d;
  };
  beforeAll(() => {
    fijarHoy();
    a = crearUsuario('reglas');
    createCuenta(a, { nombre: 'BBVA', color: '#0000ff', saldo_inicial: 0, fecha_saldo: '2026-04-01', principal: true });
    pia = createHucha({ nombre: 'PIA Intensa', icono: null, saldo_inicial: 0, objetivo: null, fecha_objetivo: null, cuenta_id: null }, a);
    const db = getDb();
    const amb = (db.prepare('SELECT id FROM ambitos WHERE user_id = ?').get(a.userId) as { id: number }).id;
    const cat = (nombre: string) => Number(db.prepare("INSERT INTO categorias (ambito_id, nombre, color) VALUES (?, ?, '#888888')").run(amb, nombre).lastInsertRowid);
    otros = cat('Otros');
    ocio = cat('Ocio');
  });

  it('Gema: 50 € el día 30 es aportación a PIA Intensa; 60 € el día 2 es gasto «Otros»', () => {
    guardarRegla(a, regla({ texto: 'maria gema', accion: 'gasto', categoria_id: otros }));
    guardarRegla(a, regla({ texto: 'maria gema', accion: 'traspaso', cuenta_id: pia, importe_min: 50, importe_max: 50 }));
    const { propuestas } = proponerPorCuenta(a, 'BBVA', [gema('2026-05-30', -50), gema('2026-05-02', -60)]);
    expect(propuestas.map(p => [p?.accion, p?.hucha_id, p?.categoria])).toEqual([['hucha', pia, null], ['gasto', null, 'Otros']]);
  });

  it('importar con «Recordar» lo que ya dice una regla no la cambia', () => {
    const movs = [gema('2026-05-30', -50), gema('2026-05-02', -60)];
    const { propuestas, claves } = proponerPorCuenta(a, 'BBVA', movs);
    expect(propuestas.map(p => p?.motivo)).toEqual(['Regla «maria gema» (50 €)', 'Regla «maria gema»']);
    const lineas = aceptarTodo(movs, propuestas, claves).map(l => ({ ...l, recordar: true }));
    const antes = getDb().prepare("SELECT accion, categoria_id, cuenta_id, importe_min FROM reglas WHERE clave = 'maria gema' ORDER BY id").all();
    const r = aplicarPorCuenta(a, 'BBVA', lineas);
    expect(r).toMatchObject({ creados: 2 });
    expect(getDb().prepare("SELECT accion, categoria_id, cuenta_id, importe_min FROM reglas WHERE clave = 'maria gema' ORDER BY id").all()).toEqual(antes);
  });

  it('gana la regla con más condiciones; si empatan, la más reciente', () => {
    guardarRegla(a, regla({ texto: 'cine yelmo', accion: 'gasto', categoria_id: otros, dia_min: 28, dia_max: 3 }));
    guardarRegla(a, regla({ texto: 'cine yelmo', accion: 'gasto', categoria_id: ocio, dia_min: 1, dia_max: 15 }));
    const cine = (fecha: string): MovimientoExtracto => ({ fecha, concepto: 'CINE YELMO', detalle: '', importe: -9 });
    const { propuestas } = proponerPorCuenta(a, 'BBVA', [cine('2026-05-02'), cine('2026-05-29'), cine('2026-05-10'), cine('2026-05-20')]);
    // Día 2: encajan las dos (una condición cada una) → la más reciente (Ocio). Día 29: solo la 28–3. Día 20: ninguna → dudosa
    expect(propuestas.map(p => p?.categoria)).toEqual(['Ocio', 'Otros', 'Ocio', null]);
    expect(propuestas[3]?.dudosa).toBe(true);
  });

  it('una regla de gasto sin categoría no se acepta', () => {
    expect(validarRegla(a, { texto: 'mercadona', accion: 'gasto' })).toBe('Una regla de gasto necesita una categoría');
    expect(validarRegla(a, { texto: 'bizum', accion: 'traspaso' })).toBe('Un traspaso necesita la otra cuenta');
  });
});
