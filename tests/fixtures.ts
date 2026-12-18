import { vi } from 'vitest';
import {
  getDb, createUser, getUserByUsername, createCuenta, createPersonalCategoria, createPersonalMes, getPersonalMes,
  createPersonalGastoMes, createPersonalIngresoMes, setPersonalGastoMesCobrado, getOrCreateMes,
  createHucha, createMovimiento, createCategoria, existeCategoria, createGasto, createIngreso, type Ambito,
} from '@/lib/db';

/**
 * Datos de ejemplo para los tests. Cada archivo de tests tiene su propia base de datos temporal
 * (tests/setup.ts), así que un escenario se crea una vez por archivo, en un beforeAll.
 *
 * Los saldos dependen de la fecha de hoy (lo de meses pasados cuenta como realizado), así que los tests
 * fijan hoy en HOY con fijarHoy(): abril y mayo de 2026 son meses pasados y junio es el mes en curso.
 */
export const HOY = new Date(2026, 5, 15, 12, 0, 0); // 15 de junio de 2026, hora local

export function fijarHoy(fecha: Date = HOY): void {
  vi.useFakeTimers({ toFake: ['Date'], now: fecha });
}

export function crearUsuario(username: string, nombre = username): { userId: number } {
  createUser(nombre, username, 'hash-de-prueba', 'admin');
  return { userId: getUserByUsername(username)!.id };
}

/** Crea el mes de Personal si no existe y devuelve su id */
export function mesPersonal(a: { userId: number }, anio: number, mes: number): number {
  createPersonalMes(a.userId, mes, anio);
  return getPersonalMes(a.userId, mes, anio)!.id;
}

function idGastoPersonal(a: { userId: number }, concepto: string): number {
  return (getDb().prepare(`SELECT mv.id FROM movimientos mv JOIN ambitos am ON am.id = mv.ambito_id
    WHERE am.user_id = ? AND mv.tipo = 'gasto' AND mv.concepto = ? ORDER BY mv.id DESC`).get(a.userId, concepto) as { id: number }).id;
}

/**
 * Personal de un usuario:
 * - Revolut (principal, 1.000 € el 1-4-2026) y Ahorro (tipo ahorro, 500 € el 1-4-2026).
 * - Abril: nómina 1.500, Comida 200, Ocio 50 y un gasto de 999 con fecha anterior al saldo inicial
 *   (apuntado desde abril, va a marzo por su fecha; no cuenta en el saldo).
 * - Mayo: nómina 1.500, Comida 300 y una aportación de 100 desde Revolut a la hucha «Viaje», que está en Ahorro.
 * - Junio (en curso): Comida 100 ya cobrada y Ocio 40 pendiente.
 */
export function escenarioPersonal(username = 'ana') {
  const a = crearUsuario(username);
  const revolut = createCuenta(a, { nombre: 'Revolut', color: '#000000', tipo: 'corriente', saldo_inicial: 1000, fecha_saldo: '2026-04-01', principal: true });
  const ahorro = createCuenta(a, { nombre: 'Ahorro', color: '#00aa00', tipo: 'ahorro', saldo_inicial: 500, fecha_saldo: '2026-04-01' });
  createPersonalCategoria(a.userId, 'Comida', '#ff0000');
  createPersonalCategoria(a.userId, 'Ocio', '#0000ff');

  const gasto = (anio: number, mes: number, concepto: string, importe: number, categoria: string | null, fecha: string) =>
    createPersonalGastoMes(a.userId, anio, mes, { concepto, importe, categoria, banco: 'Revolut', fecha, comentario: null });
  const ingreso = (anio: number, mes: number, concepto: string, importe: number, fecha: string) =>
    createPersonalIngresoMes(a.userId, anio, mes, { concepto, importe, fecha, comentario: null, banco: 'Revolut' });

  const abril = mesPersonal(a, 2026, 4);
  ingreso(2026, 4, 'Nómina', 1500, '2026-04-02');
  gasto(2026, 4, 'Supermercado', 200, 'Comida', '2026-04-10');
  gasto(2026, 4, 'Cine', 50, 'Ocio', '2026-04-15');
  gasto(2026, 4, 'Anterior al saldo', 999, 'Ocio', '2026-03-31');

  const mayo = mesPersonal(a, 2026, 5);
  ingreso(2026, 5, 'Nómina', 1500, '2026-05-02');
  gasto(2026, 5, 'Supermercado', 300, 'Comida', '2026-05-12');
  const viaje = createHucha({ nombre: 'Viaje', icono: null, saldo_inicial: 0, objetivo: null, fecha_objetivo: null, cuenta_id: ahorro }, a);
  createMovimiento(mayo, { hucha_id: viaje, fecha: '2026-05-20', importe: 100, comentario: null }, a);

  const junio = mesPersonal(a, 2026, 6);
  gasto(2026, 6, 'Mercado', 100, 'Comida', '2026-06-05');
  setPersonalGastoMesCobrado(idGastoPersonal(a, 'Mercado'), a.userId, true);
  gasto(2026, 6, 'Concierto', 40, 'Ocio', '2026-06-20');

  return { a, cuentas: { revolut, ahorro }, meses: { abril, mayo, junio }, huchas: { viaje } };
}

/**
 * Hogar (único por instalación: un escenario por archivo de tests):
 * - Cajamar (principal, 2.000 € el 1-4-2026) y Revolut Hogar (0 € el 1-4-2026).
 * - Abril: aportaciones de Ana y Luis (700 cada una, sin cuenta: entran en la principal); Hipoteca 600 y Luz 80 en Cajamar.
 * - Mayo: aportaciones de 700 y 700; Hipoteca 600 en Cajamar; aportación de 150 desde Cajamar a la hucha «Vacaciones», que está en Revolut Hogar.
 */
export function escenarioHogar() {
  const a: Ambito = null;
  const cajamar = createCuenta(a, { nombre: 'Cajamar', color: '#008000', tipo: 'corriente', saldo_inicial: 2000, fecha_saldo: '2026-04-01', principal: true });
  const revolut = createCuenta(a, { nombre: 'Revolut Hogar', color: '#000000', tipo: 'ahorro', saldo_inicial: 0, fecha_saldo: '2026-04-01' });
  for (const nombre of ['Vivienda', 'Suministros']) if (!existeCategoria(a, nombre)) createCategoria(a, nombre, '#cccccc');

  const gasto = (mesId: number, gasto: string, importe: number, categoria: string, fecha: string) =>
    createGasto(mesId, { gasto, fecha, categoria, banco: 'Cajamar', importe, comentario: null, cobrado: true });
  const aportacion = (mesId: number, inquilino: string, importe: number, fecha: string) =>
    createIngreso(mesId, { inquilino, aportacion: importe, fecha, comentario: null, banco: null });

  const abril = getOrCreateMes(4, 2026).id;
  aportacion(abril, 'Ana', 700, '2026-04-01');
  aportacion(abril, 'Luis', 700, '2026-04-01');
  gasto(abril, 'Hipoteca', 600, 'Vivienda', '2026-04-05');
  gasto(abril, 'Luz', 80, 'Suministros', '2026-04-12');

  const mayo = getOrCreateMes(5, 2026).id;
  aportacion(mayo, 'Ana', 700, '2026-05-01');
  aportacion(mayo, 'Luis', 700, '2026-05-01');
  gasto(mayo, 'Hipoteca', 600, 'Vivienda', '2026-05-05');
  const vacaciones = createHucha({ nombre: 'Vacaciones', icono: null, saldo_inicial: 0, objetivo: null, fecha_objetivo: null, cuenta_id: revolut }, a);
  createMovimiento(mayo, { hucha_id: vacaciones, fecha: '2026-05-25', importe: 150, comentario: null }, a);

  return { a, cuentas: { cajamar, revolut }, meses: { abril, mayo }, huchas: { vacaciones } };
}
