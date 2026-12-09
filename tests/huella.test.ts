import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, createCuenta, createPersonalGastoMes } from '@/lib/db';
import { aplicarPorCuenta, huellas, proponerPorCuenta, type LineaImport, type Propuesta } from '@/lib/importacion';
import { leerExtracto, type MovimientoExtracto } from '@/lib/extractos';
import { crearUsuario, fijarHoy } from './fixtures';
import { REVOLUT_CSV, aBuffer } from './extractosEjemplo';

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
  const r = aplicarPorCuenta(a, banco, aceptarTodo(movs, proponerPorCuenta(a, banco, movs).propuestas));
  if ('error' in r) throw new Error(r.error);
  return r;
}
/** Todo lo apuntado en el ámbito, para comparar antes y después */
const foto = (a: { userId: number }) => getDb().prepare(`SELECT mv.tipo, mv.fecha, mv.importe, mv.concepto, mv.huella FROM movimientos mv
  JOIN ambitos am ON am.id = mv.ambito_id WHERE am.user_id = ? ORDER BY mv.id`).all(a.userId);

const cafe = (fecha: string): MovimientoExtracto => ({ fecha, concepto: 'Cafetería Sol', detalle: 'Pago con tarjeta', importe: -1.8 });

describe('huella contra duplicados', () => {
  let a: { userId: number };
  let revolut: number;
  let movs: MovimientoExtracto[];
  beforeAll(async () => {
    fijarHoy();
    a = crearUsuario('huella');
    revolut = createCuenta(a, { nombre: 'Revolut', color: '#000000', saldo_inicial: 0, fecha_saldo: '2026-04-01', principal: true });
    movs = (await leerExtracto(aBuffer(REVOLUT_CSV))).movimientos;
  });

  it('importar dos veces el mismo extracto de Revolut deja exactamente los mismos movimientos', () => {
    expect(importar(a, 'Revolut', movs).creados).toBe(movs.length);
    const antes = foto(a);
    const r = importar(a, 'Revolut', movs);
    expect(r).toMatchObject({ creados: 0, yaEstaban: movs.length });
    expect(foto(a)).toEqual(antes);
  });

  it('un extracto que se solapa solo crea lo nuevo', () => {
    const r = importar(a, 'Revolut', [...movs.slice(-2), cafe('2026-05-29')]);
    expect(r).toMatchObject({ creados: 1, yaEstaban: 2 });
  });

  it('dos cafés iguales el mismo día son dos movimientos, y reimportados siguen siendo dos', () => {
    const dos = [cafe('2026-05-20'), cafe('2026-05-20')];
    const hs = huellas(revolut, dos);
    expect(hs[0]).not.toBe(hs[1]);
    expect(importar(a, 'Revolut', dos).creados).toBe(2);
    expect(importar(a, 'Revolut', dos)).toMatchObject({ creados: 0, yaEstaban: 2 });
  });

  it('reconoce lo apuntado a mano antes (sin huella): misma cuenta, día e importe', () => {
    createPersonalGastoMes(a.userId, 2026, 5, { concepto: 'Gasolina', importe: 45.3, categoria: null, banco: 'Revolut', fecha: '2026-05-21', comentario: null, cobrado: true });
    const mov: MovimientoExtracto = { fecha: '2026-05-21', concepto: 'REPSOL 1234', detalle: '', importe: -45.3 };
    const { propuestas } = proponerPorCuenta(a, 'Revolut', [mov]);
    expect(propuestas[0]).toMatchObject({ accion: 'existente', existente: { concepto: 'Gasolina' } });
    expect(importar(a, 'Revolut', [mov])).toMatchObject({ creados: 0, yaEstaban: 1 });
    // Ya tiene la huella: la próxima vez se reconoce por ella
    const fila = getDb().prepare("SELECT huella FROM movimientos WHERE concepto = 'Gasolina'").get() as { huella: string | null };
    expect(fila.huella).toBe(huellas(revolut, [mov])[0]);
  });
});
