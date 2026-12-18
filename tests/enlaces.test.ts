import { beforeAll, describe, expect, it } from 'vitest';
import {
  getDb, createUser, getUserByUsername, createPersonalGastoMes, updatePersonalGastoMes, deletePersonalGastoMes, getPersonalGastoMes,
  getIngresos, getGastos, updateIngreso, deleteIngreso, enlazarConHogar, desenlazarDeHogar, bloqueoEnlace, setMesBloqueado, getOrCreateMes,
  tienePersonal, createGasto, getCuentas, getCuentaPrincipal, idMes, HOGAR, createCategoria,
} from '@/lib/db';
import { getResumenCuentas } from '@/lib/cuentas';
import { escenarioHogar, crearUsuario, fijarHoy } from './fixtures';

// Movimientos enlazados entre Personal y Hogar: se apuntan una vez en Personal y aparecen solos en el Hogar
describe('movimientos enlazados', () => {
  let jose: { userId: number };
  let mayoHogar: number;
  beforeAll(() => {
    fijarHoy();
    getDb().prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('hogar_activated', '1')").run();
    escenarioHogar();
    jose = crearUsuario('jose', 'Jose');
    // Las categorías solo se crean en Categorías
    for (const n of ['Vivienda', 'Mascotas']) createCategoria(jose, n, '#cccccc');
    mayoHogar = getOrCreateMes(5, 2026).id;
    setMesBloqueado(mayoHogar, false);
  });

  const gasto = (concepto: string, importe: number, fecha = '2026-05-01', categoria: string | null = null) =>
    createPersonalGastoMes(jose.userId, 2026, 5, { concepto, importe, categoria, banco: null, fecha, comentario: null, cobrado: true });
  const aportaciones = () => getIngresos(mayoHogar).filter(i => i.enlace_id != null);

  it('«Casa 700 € (aportación al Hogar)» crea el ingreso del miembro, y borrarlo lo borra en los dos lados', () => {
    const casa = gasto('Casa', 700);
    expect(enlazarConHogar(jose.userId, casa, 'aportacion')).toBeNull();
    const [h] = aportaciones();
    expect(h).toMatchObject({ inquilino: 'Jose', aportacion: 700, fecha: '2026-05-01', banco: 'Cajamar', enlace_id: casa });
    expect(getPersonalGastoMes(casa, jose.userId)).toMatchObject({ enlace_id: h.id, enlace_tipo: 'aportacion' });

    deletePersonalGastoMes(casa, jose.userId);
    expect(aportaciones()).toEqual([]);
  });

  it('cambiar el importe o la fecha en un lado lo cambia en el otro', () => {
    const casa = gasto('Casa', 700);
    enlazarConHogar(jose.userId, casa, 'aportacion');
    updatePersonalGastoMes(casa, jose.userId, { concepto: 'Casa', importe: 650, categoria: null, banco: null, fecha: '2026-05-02', comentario: null });
    let [h] = aportaciones();
    expect([h.aportacion, h.fecha]).toEqual([650, '2026-05-02']);

    // Desde el Hogar
    updateIngreso(h.id, { inquilino: 'Jose', aportacion: 720, comentario: null, fecha: '2026-05-03', banco: null });
    expect(getPersonalGastoMes(casa, jose.userId)).toMatchObject({ importe: 720, fecha: '2026-05-03' });

    // Borrar desde el Hogar borra también el de Personal
    [h] = aportaciones();
    deleteIngreso(h.id);
    expect(getPersonalGastoMes(casa, jose.userId)).toBeUndefined();
  });

  it('«pagado por mí» crea el gasto del Hogar y la aportación, sin tocar el saldo de sus cuentas', () => {
    const antes = Object.fromEntries(getResumenCuentas(HOGAR).map(c => [c.nombre, c.saldo_actual]));
    const prestamo = gasto('Prestamo BBVA', 121, '2026-05-01', 'Vivienda');
    expect(enlazarConHogar(jose.userId, prestamo, 'pagado_por_mi')).toBeNull();
    const g = getGastos(mayoHogar).find(x => x.enlace_id === prestamo)!;
    expect(g).toMatchObject({ gasto: 'Prestamo BBVA', importe: 121, categoria: 'Vivienda', banco: null });
    expect(aportaciones()).toEqual([expect.objectContaining({ inquilino: 'Jose', aportacion: 121, banco: null })]);
    expect(Object.fromEntries(getResumenCuentas(HOGAR).map(c => [c.nombre, c.saldo_actual]))).toEqual(antes);

    // Quitar el enlace borra lo del Hogar y deja el gasto de Personal
    desenlazarDeHogar(jose.userId, prestamo);
    expect(getGastos(mayoHogar).some(x => x.enlace_id === prestamo)).toBe(false);
    expect(aportaciones()).toEqual([]);
    expect(getPersonalGastoMes(prestamo, jose.userId)).toMatchObject({ enlace_id: null });
  });

  it('«pagado por mí» con una categoría que el Hogar no tiene: pide una del Hogar', () => {
    const pienso = gasto('Pienso', 30, '2026-05-03', 'Mascotas');
    expect(enlazarConHogar(jose.userId, pienso, 'pagado_por_mi')).toMatch(/^El Hogar no tiene la categoría «Mascotas»: elige una del Hogar\. Categorías: .*Vivienda/);
    expect(getGastos(mayoHogar).some(x => x.enlace_id === pienso)).toBe(false);
    expect(enlazarConHogar(jose.userId, pienso, 'pagado_por_mi', 'Suministros')).toBeNull();
    expect(getGastos(mayoHogar).find(x => x.enlace_id === pienso)).toMatchObject({ categoria: 'Suministros' });
    // Cambiar la categoría en Personal a una que el Hogar no tiene no se la quita allí
    updatePersonalGastoMes(pienso, jose.userId, { concepto: 'Pienso', importe: 30, categoria: 'Mascotas', banco: null, fecha: '2026-05-03', comentario: null });
    expect(getGastos(mayoHogar).find(x => x.enlace_id === pienso)).toMatchObject({ categoria: 'Suministros' });
    desenlazarDeHogar(jose.userId, pienso);
  });

  it('no se cambia si el otro lado está en un mes bloqueado', () => {
    const casa = gasto('Casa', 700);
    enlazarConHogar(jose.userId, casa, 'aportacion');
    setMesBloqueado(mayoHogar, true);
    expect(bloqueoEnlace(casa)).toMatch(/Hogar.*bloqueado/);
    setMesBloqueado(mayoHogar, false);
    expect(bloqueoEnlace(casa)).toBeNull();
    deletePersonalGastoMes(casa, jose.userId);
  });

  it('con permiso de solo ver en el Hogar no se puede enlazar', () => {
    createUser('Gema', 'gema', 'hash-de-prueba', 'visor');
    const gema = { userId: getUserByUsername('gema')!.id };
    const id = createPersonalGastoMes(gema.userId, 2026, 5, { concepto: 'Casa', importe: 700, categoria: null, banco: null, fecha: '2026-05-01', comentario: null });
    expect(enlazarConHogar(gema.userId, id, 'aportacion')).toMatch(/solo ver/);
    expect(aportaciones()).toEqual([]);
  });

  it('un usuario sin Personal usa el Hogar sin que se le cree uno', () => {
    createUser('Luis', 'luis', 'hash-de-prueba', 'editor');
    const luis = getUserByUsername('luis')!.id;
    createGasto(idMes(HOGAR, 5, 2026), { gasto: 'Ferretería', fecha: '2026-05-09', categoria: 'Vivienda', banco: 'Cajamar', importe: 30, comentario: null, cobrado: true });
    expect(getGastos(mayoHogar).some(g => g.gasto === 'Ferretería')).toBe(true);
    expect(getCuentas(HOGAR).length).toBeGreaterThan(0);
    expect(getCuentaPrincipal(HOGAR)?.nombre).toBe('Cajamar');
    expect(tienePersonal(luis)).toBe(false);
  });
});
