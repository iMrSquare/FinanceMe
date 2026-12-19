import { beforeAll, describe, expect, it } from 'vitest';
import { atenderMcp } from '@/lib/mcp';
import { getDb, getUserById, idAmbito, setMesBloqueado } from '@/lib/db';
import { getInicioMes } from '@/lib/inicioMes';
import { saldosBanco } from '@/lib/saldosBanco';
import { escenarioPersonal, fijarHoy } from './fixtures';

// Herramientas del conector para ajustar datos: cuentas, saldos del banco, traspasos, inicio de mes y Plan
describe('conector de IA: ajustes de datos', () => {
  let p: ReturnType<typeof escenarioPersonal>;
  beforeAll(() => {
    fijarHoy();
    p = escenarioPersonal();
  });

  let n = 0;
  async function llamar(name: string, args: Record<string, unknown>, permiso: 0 | 1 | 2 = 2) {
    const r = await atenderMcp({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name, arguments: args } },
      { user: getUserById(p.a.userId)!, permiso, claveId: 1 });
    const res = (r as { result?: { isError?: boolean; content: { text: string }[] }; error?: { message: string } });
    if (res.error) throw new Error(res.error.message);
    if (res.result!.isError) throw new Error(res.result!.content[0].text);
    return JSON.parse(res.result!.content[0].text);
  }
  const mesDe = (id: number) => getDb().prepare('SELECT m.anio, m.mes FROM movimientos mv JOIN meses m ON m.id = mv.mes_id WHERE mv.id = ?').get(id);

  it('crea una cuenta y guarda el saldo del banco de un día', async () => {
    const r = await llamar('crear_cuenta', { nombre: 'Pockets', saldo_inicial: 50, fecha_saldo: '2026-04-01' });
    expect(r).toEqual(expect.objectContaining({ ok: true, cuenta: 'Pockets', tipo: 'corriente', saldo_inicial: 50, fecha_saldo: '2026-04-01' }));
    await expect(llamar('crear_cuenta', { nombre: 'pockets', saldo_inicial: 0 })).rejects.toThrow('Ya hay una cuenta');
    await expect(llamar('crear_cuenta', { nombre: 'Sin saldo' })).rejects.toThrow('saldo inicial');

    const s = await llamar('guardar_saldo_banco', { cuenta: 'Pockets', fecha: '2026-05-31', saldo: 55 });
    expect(s).toEqual(expect.objectContaining({ saldo_banco: 55, saldo_app: 50, diferencia: -5 }));
    expect(saldosBanco(r.id).map(x => [x.fecha, x.saldo, x.origen])).toEqual([['2026-05-31', 55, 'manual']]);
  });

  it('busca, cambia y borra un traspaso, sin tocar meses bloqueados', async () => {
    const { id } = await llamar('anadir_transferencia', { origen: 'Revolut', destino: 'Pockets', importe: 20, fecha: '2026-06-10', concepto: 'Al pocket' });
    let r = await llamar('buscar_traspasos', { texto: 'pocket' });
    expect(r.traspasos).toEqual([expect.objectContaining({ id, origen: 'Revolut', destino: 'Pockets', importe: 20, mes: '2026-06' })]);

    r = await llamar('editar_traspaso', { id, importe: 25, origen: 'Ahorro' });
    expect(r.ahora).toEqual(expect.objectContaining({ importe: 25, origen: 'Ahorro', destino: 'Pockets' }));
    await expect(llamar('editar_traspaso', { id, destino: 'Ahorro' })).rejects.toThrow('no pueden ser la misma');

    // Mayo bloqueado: no se puede llevar ahí
    setMesBloqueado(p.meses.mayo, true);
    await expect(llamar('editar_traspaso', { id, fecha: '2026-05-20' })).rejects.toThrow('desbloquear');
    expect(mesDe(id)).toEqual({ anio: 2026, mes: 6 });

    // Hace falta permiso de editar
    await expect(llamar('eliminar_traspaso', { id }, 1)).rejects.toThrow();
    r = await llamar('eliminar_traspaso', { id });
    expect(r.ok).toBe(true);
    expect((await llamar('buscar_traspasos', { texto: 'pocket' })).traspasos).toEqual([]);
  });

  it('cambia el inicio de mes y recoloca lo apuntado, con confirmación', async () => {
    const concierto = (getDb().prepare("SELECT id FROM movimientos WHERE ambito_id = ? AND concepto = 'Concierto'").get(idAmbito(p.a)) as { id: number }).id;
    const vista = await llamar('cambiar_inicio_mes', { modo: 'dia', dia: 15, recolocar_desde: '2026-06-01' });
    expect(vista).toEqual(expect.objectContaining({ confirmado: false, quedaria: { modo: 'dia', dia: 15 }, movimientos_que_cambian_de_mes: 1 }));
    expect(getInicioMes(p.a)).toEqual({ modo: 'dia', dia: 1 });

    // Desde mayo hay movimientos en un mes bloqueado: no se aplica
    const conBloqueo = await llamar('cambiar_inicio_mes', { modo: 'dia', dia: 15, recolocar_desde: '2026-05-01' });
    expect(conBloqueo.meses_bloqueados).toContain('Mayo 2026');
    await expect(llamar('cambiar_inicio_mes', { modo: 'dia', dia: 15, recolocar_desde: '2026-05-01', confirmar: true })).rejects.toThrow('desbloquea');
    expect(getInicioMes(p.a)).toEqual({ modo: 'dia', dia: 1 });

    const hecho = await llamar('cambiar_inicio_mes', { modo: 'dia', dia: 15, recolocar_desde: '2026-06-01', confirmar: true });
    expect(hecho.confirmado).toBe(true);
    expect(getInicioMes(p.a)).toEqual({ modo: 'dia', dia: 15 });
    // El concierto del 20 de junio pasa a julio
    expect(mesDe(concierto)).toEqual({ anio: 2026, mes: 7 });
  });

  it('lista y cambia líneas del Plan', async () => {
    const plan = getDb().prepare(`INSERT INTO plan (ambito_id, tipo, concepto, importe, periodicidad, dia_cobro, clase, cuenta_id, contracuenta_id)
      VALUES (?, ?, ?, ?, 'mensual', ?, ?, ?, ?)`);
    const intereses = Number(plan.run(idAmbito(p.a), 'gasto', 'Intereses', 42, '15', 'fijo', p.cuentas.revolut, null).lastInsertRowid);
    const pia = Number(plan.run(idAmbito(p.a), 'traspaso', 'PIA', 200, '10', 'ahorro', p.cuentas.revolut, p.cuentas.ahorro).lastInsertRowid);

    const lista = await llamar('listar_plan', {});
    expect(lista.lineas).toEqual(expect.arrayContaining([expect.objectContaining({ id: intereses, concepto: 'Intereses', al_mes: 42, cuenta: 'Revolut' })]));

    await expect(llamar('editar_linea_plan', { id: intereses, periodicidad: 'trimestral' })).rejects.toThrow('fecha completa');
    let r = await llamar('editar_linea_plan', { id: intereses, periodicidad: 'trimestral', dia_cobro: '2026-09-15', categoria: 'ocio' });
    expect(r.ahora).toEqual(expect.objectContaining({ periodicidad: 'trimestral', dia_cobro: '2026-09-15', categoria: 'Ocio', al_mes: 14 }));

    // El PIA sale de otra cuenta; el destino no puede ser la de origen y solo los traspasos lo tienen
    r = await llamar('editar_linea_plan', { id: pia, cuenta: 'Pockets' });
    expect(r.ahora).toEqual(expect.objectContaining({ cuenta: 'Pockets', destino: 'Ahorro' }));
    await expect(llamar('editar_linea_plan', { id: pia, destino: 'Pockets' })).rejects.toThrow('no pueden ser la misma');
    await expect(llamar('editar_linea_plan', { id: intereses, destino: 'Ahorro' })).rejects.toThrow('Solo los traspasos');
    await expect(llamar('editar_linea_plan', { id: 999999, importe: 1 })).rejects.toThrow('No existe');
  });
});
