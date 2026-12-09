import { beforeAll, describe, expect, it } from 'vitest';
import { atenderMcp } from '@/lib/mcp';
import { getUserById, setMesBloqueado } from '@/lib/db';
import { setInicioMes } from '@/lib/inicioMes';
import { escenarioHogar, escenarioPersonal, fijarHoy } from './fixtures';

// El conector de IA sobre el modelo único: las mismas herramientas para Personal y Hogar
describe('conector de IA (MCP)', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  let h: ReturnType<typeof escenarioHogar>;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
    h = escenarioHogar();
    setMesBloqueado(p.meses.abril, true);
  });

  let n = 0;
  async function llamar(name: string, args: Record<string, unknown>) {
    const r = await atenderMcp({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } },
      { user: getUserById(p.a.userId)!, permiso: 2, claveId: 1 });
    const res = (r as { result: { isError?: boolean; content: { text: string }[] } }).result;
    if (res.isError) throw new Error(res.content[0].text);
    return JSON.parse(res.content[0].text);
  }

  it('resume el mes de Personal y del Hogar con los mismos totales que la aplicación', async () => {
    const per = await llamar('resumen_mes', { ambito: 'personal', anio: 2026, mes: 5 });
    expect(per.totales).toEqual({ ingresos: 1500, gastos: 300, ahorro_huchas: 100, queda: 1100 });
    const hog = await llamar('resumen_mes', { ambito: 'hogar', anio: 2026, mes: 4 });
    expect(hog.totales).toEqual({ ingresos: 1400, gastos: 680, ahorro_huchas: 0, queda: 720 });
    // Una aportación sin cuenta entra en la principal
    expect(hog.ingresos.map((i: { cuenta: string }) => i.cuenta)).toEqual(['Cajamar', 'Cajamar']);
  });

  it('apunta, busca, cambia y borra un gasto', async () => {
    const { id } = await llamar('anadir_gasto', { ambito: 'personal', concepto: 'Farmacia', importe: 12.5, fecha: '2026-05-14', categoria: 'comida' });
    let r = await llamar('buscar_gastos', { ambito: 'personal', texto: 'farma' });
    expect(r.gastos).toEqual([expect.objectContaining({ id, concepto: 'Farmacia', categoria: 'Comida', cuenta: 'Revolut', importe: 12.5, cobrado: true })]);
    await llamar('editar_gasto', { ambito: 'personal', id, importe: 15, categoria: 'Ocio' });
    r = await llamar('buscar_gastos', { ambito: 'personal', categoria: 'ocio', desde: '2026-05', hasta: '2026-05' });
    expect(r.gastos.map((g: { id: number; importe: number }) => [g.id, g.importe])).toEqual([[id, 15]]);
    await llamar('eliminar_gasto', { ambito: 'personal', id });
    expect((await llamar('buscar_gastos', { ambito: 'personal', texto: 'farma' })).encontrados).toBe(0);
  });

  it('divide un ingreso del Hogar entre dos cuentas', async () => {
    const { id } = await llamar('anadir_ingreso', { ambito: 'hogar', concepto: 'Ana', importe: 100, fecha: '2026-05-03' });
    const r = await llamar('dividir_ingreso', { ambito: 'hogar', id, partes: [{ importe: 60, cuenta: 'Cajamar' }, { importe: 40, cuenta: 'Revolut Hogar' }] });
    expect(r.ingresos.map((i: { importe: number; cuenta: string }) => [i.importe, i.cuenta])).toEqual([[60, 'Cajamar'], [40, 'Revolut Hogar']]);
    const b = await llamar('buscar_ingresos', { ambito: 'hogar', cuenta: 'Revolut Hogar' });
    expect(b.ingresos.map((i: { concepto: string; importe: number }) => [i.concepto, i.importe])).toEqual([['Ana', 40]]);
  });

  it('no apunta en un mes bloqueado', async () => {
    await expect(llamar('anadir_gasto', { ambito: 'personal', concepto: 'X', importe: 1, fecha: '2026-04-10' })).rejects.toThrow(/bloqueado/);
  });

  it('el mes sale de la fecha y del inicio de mes, no de un parámetro', async () => {
    await expect(llamar('anadir_gasto', { ambito: 'personal', concepto: 'X', importe: 1, fecha: '2026-05-10', mes: '2026-06' })).rejects.toThrow(/sale de la fecha/);
    setInicioMes(p.a, { modo: 'nomina', concepto: 'Nomina', respaldo: 28 });
    const r = await llamar('anadir_gasto', { ambito: 'personal', concepto: 'Cena', importe: 20, fecha: '2026-05-30' });
    expect(r.mensaje).toMatch(/junio 2026/i);
    // Al cambiar la fecha pasa a su mes
    const e = await llamar('editar_gasto', { ambito: 'personal', id: r.id, fecha: '2026-05-20' });
    expect(e.mensaje).toMatch(/mayo 2026/i);
    setInicioMes(p.a, { modo: 'dia', dia: 1 });
  });
});
