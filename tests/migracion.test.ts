import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import { prepararEsquemaLegado } from '@/lib/db';
import { migrarModeloUnico, type Decisiones } from '@/lib/migraciones/modeloUnico';
import { saldosDeAmbito, totalesPorMes } from '@/lib/modelo/saldos';

const HOY = new Date(2026, 5, 15, 12);

/**
 * Base de datos de v0.2.2 con datos de las dos formas:
 * - Jose (Personal y Hogar): Revolut (principal) y BBVA; hucha «PIA» sin cuenta; hucha «Viaje» en BBVA;
 *   hucha «Trade Republic» sin cuenta que se llama como una cuenta.
 * - Gema: solo Hogar (no tiene nada en Personal).
 * - Hogar: Cajamar (principal) y Revolut; aportaciones de Jose (una en «Revolut») y de Gema (sin cuenta)
 *   y una devolución sin miembro; un gasto en una cuenta que no existe («Revolut Conjunta»); hucha «Ahorro» sin cuenta.
 */
function bdAntigua(): Database.Database {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'financeme-migra-'));
  const db = new Database(path.join(dir, 'antigua.db'));
  db.pragma('foreign_keys = ON');
  prepararEsquemaLegado(db);
  const run = (sql: string, ...p: unknown[]) => Number(db.prepare(sql).run(...p).lastInsertRowid);
  const jose = run("INSERT INTO users (nombre, username, password_hash, role) VALUES ('Jose Cuadrado', 'jose', 'x', 'admin')");
  run("INSERT INTO users (nombre, username, password_hash, role) VALUES ('Gema', 'gema', 'x', 'visor')");

  // Personal de Jose
  const revolut = run("INSERT INTO personal_bancos (user_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal) VALUES (?, 'Revolut', '#000', 'corriente', 1000, '2026-04-01', 1)", jose);
  const bbva = run("INSERT INTO personal_bancos (user_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal) VALUES (?, 'BBVA', '#00f', 'corriente', 200, '2026-04-01', 0)", jose);
  run("INSERT INTO personal_bancos (user_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal) VALUES (?, 'Trade Republic', '#9f0', 'corriente', 0, '2026-04-01', 0)", jose);
  run("INSERT INTO personal_categorias (user_id, nombre, color) VALUES (?, 'Hogar', '#f00')", jose);
  const abril = run('INSERT INTO personal_meses (user_id, mes, anio, autobloqueado) VALUES (?, 4, 2026, 1)', jose);
  const mayo = run('INSERT INTO personal_meses (user_id, mes, anio, autobloqueado) VALUES (?, 5, 2026, 1)', jose);
  run("INSERT INTO personal_ingresos_mes (user_id, anio, mes, concepto, importe, fecha, banco) VALUES (?, 2026, 4, 'Nómina', 1700, '2026-04-01', 'Revolut')", jose);
  run("INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, cobrado) VALUES (?, 2026, 4, 'Casa', 700, 'Hogar', 'Revolut', '2026-04-01', 1)", jose);
  run("INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, cobrado) VALUES (?, 2026, 5, 'Cena', 40, 'Ocio', 'BBVA', '2026-05-10', 0)", jose);
  // Un gasto de junio (mes en curso, sin crear) pendiente
  run("INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, cobrado) VALUES (?, 2026, 6, 'Seguro', 30, NULL, 'Revolut', '2026-06-20', 0)", jose);
  const pia = run("INSERT INTO personal_huchas (user_id, nombre, saldo_inicial, orden) VALUES (?, 'PIA', 100, 1)", jose);
  const viaje = run("INSERT INTO personal_huchas (user_id, nombre, saldo_inicial, orden, cuenta_id) VALUES (?, 'Viaje', 0, 2, ?)", jose, bbva);
  const tr = run("INSERT INTO personal_huchas (user_id, nombre, saldo_inicial, orden) VALUES (?, 'Trade Republic', 0, 3)", jose);
  run("INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, hecho) VALUES (?, ?, '2026-04-30', 200, 1)", pia, abril);
  run("INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, hecho) VALUES (?, ?, '2026-05-30', 200, 0)", pia, mayo);
  run("INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, hecho) VALUES (?, ?, '2026-04-15', 150, 1)", viaje, abril);
  run("INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, hecho) VALUES (?, ?, '2026-05-15', -50, 1)", viaje, mayo);
  run("INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, hecho) VALUES (?, ?, '2026-05-01', 80, 1)", tr, mayo);
  run("INSERT INTO personal_transferencias (user_id, fecha, origen_id, destino_id, importe, concepto) VALUES (?, '2026-05-02', ?, ?, 100, 'A BBVA')", jose, revolut, bbva);
  run("INSERT INTO personal_suscripciones (user_id, nombre, importe, cobro, periodicidad, banco, categoria) VALUES (?, 'iCloud', 2.99, '2026-04-20', 'mensual', 'Revolut', 'Ocio')", jose);
  run("INSERT INTO import_reglas (user_id, clave, accion, hucha_id) VALUES (?, 'transferencia pia', 'hucha', ?)", jose, pia);

  // Hogar
  db.prepare("INSERT INTO categorias (tipo, nombre, color, tipo_cuenta, saldo_inicial, fecha_saldo, principal) VALUES ('prestamo', 'Cajamar', '#0a0', 'corriente', 500, '2026-04-01', 1)").run();
  db.prepare("INSERT INTO categorias (tipo, nombre, color, tipo_cuenta, saldo_inicial, fecha_saldo, principal) VALUES ('prestamo', 'Revolut', '#000', 'corriente', 0, '2026-04-01', 0)").run();
  db.prepare("INSERT OR IGNORE INTO categorias (tipo, nombre, color) VALUES ('gasto', 'Vivienda', '#ccc')").run();
  const hAbril = run("INSERT INTO meses (nombre, mes, anio, autobloqueado) VALUES ('Abril 2026', 4, 2026, 1)");
  const hMayo = run("INSERT INTO meses (nombre, mes, anio, autobloqueado) VALUES ('Mayo 2026', 5, 2026, 1)");
  run("INSERT INTO ingresos (mes_id, inquilino, aportacion, fecha, banco) VALUES (?, 'Jose', 700, '2026-04-01', 'Revolut')", hAbril);
  run("INSERT INTO ingresos (mes_id, inquilino, aportacion, fecha, banco) VALUES (?, 'Gema', 650, '2026-04-02', NULL)", hAbril);
  run("INSERT INTO ingresos (mes_id, inquilino, aportacion, fecha, banco) VALUES (?, 'Devolución notaría', 90, NULL, NULL)", hMayo);
  run("INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, cobrado) VALUES (?, 'Hipoteca', '2026-04-05', 'Vivienda', 'Cajamar', 600, 0)", hAbril);
  run("INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, cobrado) VALUES (?, 'Internet', '2026-05-27', 'Suministros', 'Revolut Conjunta', 37, 1)", hMayo);
  run("INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, cobrado) VALUES (?, 'Mercado', NULL, 'Vivienda', NULL, 55, 1)", hMayo);
  const ahorro = run("INSERT INTO huchas (nombre, saldo_inicial, orden) VALUES ('Ahorro', 10, 1)");
  run("INSERT INTO hucha_movimientos (hucha_id, mes_id, fecha, importe, hecho) VALUES (?, ?, '2026-05-20', 120, 1)", ahorro, hMayo);
  run("INSERT INTO fijos (tipo, gasto, importe, banco) VALUES ('ingreso', 'Jose', 700, NULL)");
  return db;
}

const decisiones = (d: Partial<Decisiones>): Decisiones => ({ cuentas_desconocidas: {}, fundir_huchas: {}, enlazar: [], ...d });
const ambito = (db: Database.Database, tipo: string, userId: number | null = null) =>
  (db.prepare(`SELECT id FROM ambitos WHERE tipo = ? AND ${userId == null ? 'user_id IS NULL' : 'user_id = ?'}`).get(...[tipo, ...(userId == null ? [] : [userId])]) as { id: number } | undefined)?.id;

describe('migración al modelo único', () => {
  it('se para si una línea nombra una cuenta que no existe, y lo lista', () => {
    const db = bdAntigua();
    const inf = migrarModeloUnico(db, { hoy: HOY });
    expect(inf.ok).toBe(false);
    expect(inf.errores.join('\n')).toContain('«Revolut Conjunta»');
    expect(inf.decisiones.cuentas_desconocidas).toEqual({ hogar: { 'Revolut Conjunta': null } });
    // No ha escrito nada: las tablas antiguas siguen con su nombre
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'ambitos'").get()).toBeUndefined();
    expect((db.prepare("SELECT COUNT(*) AS n FROM categorias WHERE tipo = 'prestamo'").get() as { n: number }).n).toBe(2);
  });

  it('el modo prueba informa sin escribir', () => {
    const db = bdAntigua();
    const inf = migrarModeloUnico(db, { hoy: HOY, dryRun: true, decisiones: decisiones({ cuentas_desconocidas: { hogar: { 'Revolut Conjunta': '' } } }) });
    expect(inf.ok).toBe(true);
    expect(inf.diferencias).toEqual([]);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'ambitos'").get()).toBeUndefined();
  });

  it('migra con los mismos saldos y totales, y es idempotente', () => {
    const db = bdAntigua();
    const dec = decisiones({ cuentas_desconocidas: { hogar: { 'Revolut Conjunta': 'Revolut' } }, fundir_huchas: { 'personal:2': { 'Trade Republic': true } } });
    const inf = migrarModeloUnico(db, { hoy: HOY, decisiones: dec });
    expect(inf.errores).toEqual([]);
    expect(inf.diferencias).toEqual([]);
    expect(inf.ok).toBe(true);

    // Gema no tiene Personal; los dos son miembros del Hogar (Gema con permiso de ver)
    const personal = ambito(db, 'personal', 2)!;
    expect(ambito(db, 'personal', 3)).toBeUndefined();
    const hogar = ambito(db, 'hogar')!;
    expect(db.prepare('SELECT user_id, rol, nombre_visible FROM miembros WHERE ambito_id = ? ORDER BY user_id').all(hogar))
      .toEqual([
        { user_id: 1, rol: 'editar', nombre_visible: 'Administrador' }, // el que crea la app al arrancar por primera vez
        { user_id: 2, rol: 'editar', nombre_visible: 'Jose' },
        { user_id: 3, rol: 'ver', nombre_visible: 'Gema' },
      ]);

    // Las huchas son cuentas de ahorro: «Viaje» se funde con BBVA (tenía cuenta), «Trade Republic» con su cuenta (decisión)
    vi.useFakeTimers({ toFake: ['Date'], now: HOY });
    const cuentasP = Object.fromEntries(saldosDeAmbito(db, personal).map(c => [c.nombre, [c.tipo, c.saldo_actual, c.saldo_proyectado]]));
    vi.useRealTimers();
    expect(cuentasP).toEqual({
      // 1000 + 1700 − 700 − 100 (a BBVA) − 150 + 50 (Viaje sale y vuelve a la principal); el Seguro de junio (30) está pendiente
      Revolut: ['corriente', 1800, 1770],
      // 200 + 100 + 150 − 50 (Viaje) − 40 (Cena de mayo, mes pasado)
      BBVA: ['ahorro', 360, 360],
      // Hucha sin cuenta fundida con su cuenta: lo aportado entra sin salir de ninguna otra
      'Trade Republic': ['ahorro', 80, 80],
      // 100 de saldo inicial + 200 hechos; los 200 pendientes solo en el proyectado
      PIA: ['ahorro', 300, 500],
    });

    // Aportaciones: Jose y Gema son miembros; la devolución queda sin miembro; la de Gema sin cuenta va a la principal
    const aport = db.prepare(`SELECT mv.concepto, mb.nombre_visible AS miembro, c.nombre AS cuenta FROM movimientos mv
      LEFT JOIN miembros mb ON mb.id = mv.miembro_id LEFT JOIN cuentas c ON c.id = mv.cuenta_id
      WHERE mv.ambito_id = ? AND mv.tipo = 'ingreso' ORDER BY mv.id`).all(hogar);
    expect(aport).toEqual([
      { concepto: 'Jose', miembro: 'Jose', cuenta: 'Revolut' },
      { concepto: 'Gema', miembro: 'Gema', cuenta: 'Cajamar' },
      { concepto: 'Devolución notaría', miembro: null, cuenta: 'Cajamar' },
    ]);
    // El gasto de «Revolut Conjunta» va a Revolut según la decisión
    expect((db.prepare("SELECT c.nombre FROM movimientos mv JOIN cuentas c ON c.id = mv.cuenta_id WHERE mv.concepto = 'Internet'").get() as { nombre: string }).nombre).toBe('Revolut');

    // Totales de mayo en Personal: el ahorro neto incluye lo pendiente (200 a PIA) y la retirada de Viaje
    const mayoP = totalesPorMes(db, personal).find(m => m.mes === 5)!;
    // 200 (PIA, pendiente) − 50 (retirada de Viaje) + 80 (Trade Republic) + 100: la transferencia a BBVA ahora es ahorro
    // porque BBVA es la cuenta de la hucha «Viaje». La verificación lo descuenta y lo avisa.
    expect([mayoP.ingresos, mayoP.gastos, mayoP.ahorro]).toEqual([0, 40, 200 - 50 + 80 + 100]);
    expect(inf.avisos).toContain('personal:2 2026-05: el ahorro cambia +100 € porque una transferencia va a (o sale de) una cuenta que ahora es de ahorro.');
    expect(inf.avisos).toContain('hogar: «Revolut» cambia -37 € por las líneas que la decisión le asigna (antes no estaban en ninguna cuenta).');

    // Reglas: la de hucha pasa a traspaso hacia la cuenta de PIA
    expect(db.prepare("SELECT r.accion, c.nombre FROM reglas r JOIN cuentas c ON c.id = r.cuenta_id WHERE r.clave = 'transferencia pia'").get()).toEqual({ accion: 'traspaso', nombre: 'PIA' });

    // Las tablas antiguas siguen ahí, intactas
    expect((db.prepare('SELECT COUNT(*) AS n FROM personal_gastos_mes').get() as { n: number }).n).toBe(3);
    expect((db.prepare("SELECT COUNT(*) AS n FROM hogar_categorias_v1 WHERE tipo = 'prestamo'").get() as { n: number }).n).toBe(2);

    const otra = migrarModeloUnico(db, { hoy: HOY, decisiones: dec });
    expect(otra.yaMigrada).toBe(true);
    expect((db.prepare('SELECT COUNT(*) AS n FROM ambitos').get() as { n: number }).n).toBe(2);
  });

  it('propone enlazar los pares y solo enlaza los marcados', () => {
    const db = bdAntigua();
    const base = { cuentas_desconocidas: { hogar: { 'Revolut Conjunta': '' } } };
    const prueba = migrarModeloUnico(db, { hoy: HOY, dryRun: true, decisiones: decisiones(base) });
    expect(prueba.decisiones.enlazar).toHaveLength(1);
    expect(prueba.decisiones.enlazar[0]).toMatchObject({ enlazar: false, tipo: 'aportacion' });
    const enlazar = prueba.decisiones.enlazar.map(e => ({ ...e, enlazar: true }));
    const inf = migrarModeloUnico(db, { hoy: HOY, decisiones: decisiones({ ...base, enlazar }) });
    expect(inf.ok).toBe(true);
    const par = db.prepare('SELECT a.concepto AS p, b.concepto AS h, a.enlace_tipo FROM movimientos a JOIN movimientos b ON b.id = a.enlace_id WHERE a.tipo = \'gasto\'').all();
    expect(par).toEqual([{ p: 'Casa', h: 'Jose', enlace_tipo: 'aportacion' }]);
  });
});
