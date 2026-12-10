import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { type ModoAhorro } from './ahorro';
import { REGISTRO_LABEL, type RegistroTipo } from './recurrentes';
import { sugerirIcono } from './categoryIcons';
import type { SessionUser } from './auth-edge';
import { modeloUnicoMigrado } from './modelo/esquema';
import { migrarAlArrancar, migracionesModeloUnico } from './migraciones/arranque';
import { convertirGastosAhorro, convertirGastosAhorroPersonal, pasarFijosConVencimientoARecurrentesLegado } from './migraciones/ahorroLegado';
import { cuentasDeAmbito, movimientosPorCuenta, saldosDeAmbito, totalesPorMes } from './modelo/saldos';
import { claveMesDeFecha } from './modelo/mesDeFecha';

// FINANCEME_DB_PATH permite usar otra base de datos (los tests usan una temporal)
const DB_PATH = process.env.FINANCEME_DB_PATH || path.join(process.cwd(), 'data', 'financeme.db');

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

let db: Database.Database;

export function getDb(): Database.Database {
  if (!db) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    const nueva = new Database(DB_PATH);
    nueva.pragma('journal_mode = WAL');
    nueva.pragma('foreign_keys = ON');
    abrirModeloUnico(nueva, DB_PATH);
    db = nueva;
  }
  return db;
}

/** Esquema y migraciones de las versiones anteriores al modelo único (solo se ejecutan antes de migrar) */
export function prepararEsquemaLegado(d: Database.Database): void {
  initSchema(d);
  runMigrations(d);
}

/**
 * Deja la base de datos en el modelo único: si aún no lo está, la pone al día con las migraciones antiguas
 * y la migra (con copia previa y verificación). Si la migración no cuadra, la app no arranca.
 */
export function abrirModeloUnico(d: Database.Database, ruta: string): void {
  if (!modeloUnicoMigrado(d)) {
    prepararEsquemaLegado(d);
    migrarAlArrancar(d, ruta);
  }
  migracionesModeloUnico(d);
}

function initSchema(db: Database.Database) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS meses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      mes INTEGER NOT NULL,
      anio INTEGER NOT NULL,
      UNIQUE(mes, anio)
    );

    CREATE TABLE IF NOT EXISTS ingresos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mes_id INTEGER REFERENCES meses(id) ON DELETE CASCADE,
      inquilino TEXT NOT NULL,
      aportacion REAL NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS gastos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mes_id INTEGER NOT NULL REFERENCES meses(id) ON DELETE CASCADE,
      gasto TEXT NOT NULL,
      fecha TEXT,
      categoria TEXT,
      importe REAL DEFAULT 0,
      comentario TEXT
    );

    CREATE TABLE IF NOT EXISTS prestamos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mes_id INTEGER NOT NULL REFERENCES meses(id) ON DELETE CASCADE,
      gasto TEXT NOT NULL,
      fecha TEXT,
      categoria TEXT,
      importe REAL DEFAULT 0,
      comentario TEXT
    );

    CREATE TABLE IF NOT EXISTS categorias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL,
      nombre TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#e5e7eb',
      UNIQUE(tipo, nombre)
    );

    CREATE TABLE IF NOT EXISTS registro_luz (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anio INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      importe REAL DEFAULT 0,
      comentario TEXT,
      UNIQUE(mes, anio)
    );

    CREATE TABLE IF NOT EXISTS registro_agua (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anio INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      importe REAL DEFAULT 0,
      comentario TEXT,
      UNIQUE(mes, anio)
    );

    CREATE TABLE IF NOT EXISTS fijos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL,
      gasto TEXT NOT NULL,
      categoria TEXT,
      importe REAL NOT NULL DEFAULT 0,
      comentario TEXT
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'visor' CHECK(role IN ('admin', 'editor', 'visor')),
      avatar_url TEXT,
      must_change_password INTEGER NOT NULL DEFAULT 0,
      tutorial_seen INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS personal_categorias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nombre TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#6366f1',
      UNIQUE(user_id, nombre)
    );

    CREATE TABLE IF NOT EXISTS personal_bancos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nombre TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#64748b',
      UNIQUE(user_id, nombre)
    );

    CREATE TABLE IF NOT EXISTS personal_gastos_fijos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      gasto TEXT NOT NULL,
      importe REAL NOT NULL DEFAULT 0,
      categoria TEXT,
      banco TEXT,
      cobro TEXT,
      vencimiento TEXT,
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS personal_suscripciones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nombre TEXT NOT NULL,
      importe REAL NOT NULL DEFAULT 0,
      cobro TEXT,
      periodicidad TEXT NOT NULL DEFAULT 'mensual',
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS personal_ahorro (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anio INTEGER NOT NULL,
      objetivo_anual REAL NOT NULL DEFAULT 0,
      UNIQUE(user_id, anio)
    );

    CREATE TABLE IF NOT EXISTS personal_ahorro_mes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ahorro_id INTEGER NOT NULL REFERENCES personal_ahorro(id) ON DELETE CASCADE,
      mes INTEGER NOT NULL,
      aportado REAL NOT NULL DEFAULT 0,
      UNIQUE(ahorro_id, mes)
    );

    CREATE TABLE IF NOT EXISTS personal_meses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      mes INTEGER NOT NULL,
      anio INTEGER NOT NULL,
      UNIQUE(user_id, mes, anio)
    );

    CREATE TABLE IF NOT EXISTS personal_gastos_mes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anio INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      concepto TEXT NOT NULL,
      importe REAL NOT NULL DEFAULT 0,
      categoria TEXT,
      fecha TEXT,
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS personal_presupuesto_auto (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tipo TEXT NOT NULL,
      banco TEXT,
      categoria TEXT,
      redondeo INTEGER NOT NULL DEFAULT 1,
      UNIQUE(user_id, tipo)
    );

    CREATE TABLE IF NOT EXISTS personal_ingresos_mes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anio INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      concepto TEXT NOT NULL,
      importe REAL NOT NULL DEFAULT 0,
      fecha TEXT,
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS personal_ingresos_fijos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      concepto TEXT NOT NULL,
      importe REAL NOT NULL DEFAULT 0,
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS personal_ahorro_objetivos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nombre TEXT NOT NULL,
      objetivo REAL NOT NULL DEFAULT 0,
      fecha_objetivo TEXT NOT NULL,
      aportado REAL NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ahorro_objetivos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      objetivo REAL NOT NULL DEFAULT 0,
      fecha_objetivo TEXT NOT NULL,
      aportado REAL NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS ahorro (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anio INTEGER NOT NULL,
      objetivo_anual REAL NOT NULL DEFAULT 0,
      UNIQUE(anio)
    );

    CREATE TABLE IF NOT EXISTS ahorro_mes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ahorro_id INTEGER NOT NULL REFERENCES ahorro(id) ON DELETE CASCADE,
      mes INTEGER NOT NULL,
      aportado REAL NOT NULL DEFAULT 0,
      UNIQUE(ahorro_id, mes)
    );

    CREATE TABLE IF NOT EXISTS presupuesto_auto (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tipo TEXT NOT NULL UNIQUE,
      banco TEXT,
      categoria TEXT
    );

    CREATE TABLE IF NOT EXISTS hogar_recurrentes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      importe REAL NOT NULL DEFAULT 0,
      cobro TEXT,
      periodicidad TEXT NOT NULL DEFAULT 'mensual',
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS push_subscriptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      endpoint TEXT NOT NULL UNIQUE,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      notify_hogar INTEGER NOT NULL DEFAULT 0,
      notify_personal INTEGER NOT NULL DEFAULT 0,
      user_agent TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS push_enviados (
      clave TEXT PRIMARY KEY,
      enviado_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
}

// TODO(v0.4): borrar las tablas antiguas (personal_*, gastos, ingresos, prestamos, fijos, huchas, hucha_movimientos,
// ahorro*, presupuesto_*, hogar_recurrentes, transferencias, categoria_grupos, import_reglas, hogar_meses_v1) y estas
// migraciones. Desde el modelo único no se leen ni se escriben; se guardan solo para poder volver atrás.
// Excepción: las compañías de luz y agua siguen en hogar_categorias_v1, y registro_luz / registro_agua no cambian.
function runMigrations(db: Database.Database) {
  try {
    db.exec('ALTER TABLE ingresos ADD COLUMN mes_id INTEGER REFERENCES meses(id) ON DELETE CASCADE');
  } catch { /* already exists */ }
  db.exec('DELETE FROM ingresos WHERE mes_id IS NULL');
  db.exec('DROP TABLE IF EXISTS totales');
  for (const sql of [
    'ALTER TABLE registro_luz ADD COLUMN kwh REAL',
    'ALTER TABLE registro_luz ADD COLUMN fecha_lectura_inicio TEXT',
    'ALTER TABLE registro_luz ADD COLUMN fecha_lectura_fin TEXT',
    'ALTER TABLE registro_luz ADD COLUMN fecha_cobro TEXT',
    'ALTER TABLE registro_luz ADD COLUMN precio_kwh REAL',
    'ALTER TABLE registro_luz ADD COLUMN compania TEXT',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // Recreate registro_luz replacing mes INTEGER with nombre TEXT
  const luzCols = (db.prepare('PRAGMA table_info(registro_luz)').all() as { name: string }[]).map(c => c.name);
  if (!luzCols.includes('nombre')) {
    db.exec(`
      CREATE TABLE registro_luz_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        anio INTEGER NOT NULL,
        nombre TEXT NOT NULL DEFAULT '',
        importe REAL DEFAULT 0,
        kwh REAL,
        fecha_lectura_inicio TEXT,
        fecha_lectura_fin TEXT,
        fecha_cobro TEXT,
        precio_kwh REAL,
        compania TEXT
      );
      INSERT INTO registro_luz_v2 (id, anio, nombre, importe, kwh, fecha_lectura_inicio, fecha_lectura_fin, fecha_cobro, precio_kwh, compania)
        SELECT id, anio,
          CASE mes
            WHEN 1 THEN 'Enero' WHEN 2 THEN 'Febrero' WHEN 3 THEN 'Marzo' WHEN 4 THEN 'Abril'
            WHEN 5 THEN 'Mayo' WHEN 6 THEN 'Junio' WHEN 7 THEN 'Julio' WHEN 8 THEN 'Agosto'
            WHEN 9 THEN 'Septiembre' WHEN 10 THEN 'Octubre' WHEN 11 THEN 'Noviembre' WHEN 12 THEN 'Diciembre'
            ELSE CAST(mes AS TEXT) END,
          importe, kwh, fecha_lectura_inicio, fecha_lectura_fin, fecha_cobro, precio_kwh, compania
        FROM registro_luz;
      DROP TABLE registro_luz;
      ALTER TABLE registro_luz_v2 RENAME TO registro_luz;
    `);
  }

  // Recreate registro_agua with new schema (nombre, m3, reading dates, compania)
  const aguaCols = (db.prepare('PRAGMA table_info(registro_agua)').all() as { name: string }[]).map(c => c.name);
  if (!aguaCols.includes('nombre')) {
    db.exec(`
      CREATE TABLE registro_agua_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        anio INTEGER NOT NULL,
        nombre TEXT NOT NULL DEFAULT '',
        importe REAL DEFAULT 0,
        m3 REAL,
        fecha_lectura_inicio TEXT,
        fecha_lectura_fin TEXT,
        fecha_cobro TEXT,
        compania TEXT
      );
      INSERT INTO registro_agua_v2 (id, anio, nombre, importe)
        SELECT id, anio, CAST(mes AS TEXT), importe FROM registro_agua;
      DROP TABLE registro_agua;
      ALTER TABLE registro_agua_v2 RENAME TO registro_agua;
    `);
  }

  // Migration: add must_change_password column to existing databases
  try {
    db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0');
  } catch {}

  // Migration: add tutorial_seen column to existing databases
  try {
    db.exec('ALTER TABLE users ADD COLUMN tutorial_seen INTEGER NOT NULL DEFAULT 0');
  } catch {}

  // Migration: add redondeo column to personal_presupuesto_auto
  try {
    db.exec('ALTER TABLE personal_presupuesto_auto ADD COLUMN redondeo INTEGER NOT NULL DEFAULT 1');
  } catch {}

  // Migration: recurrentes volcados al mes como una línea total (0) o desglosados (1)
  for (const sql of [
    'ALTER TABLE personal_presupuesto_auto ADD COLUMN desglose INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE presupuesto_auto ADD COLUMN redondeo INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE presupuesto_auto ADD COLUMN desglose INTEGER NOT NULL DEFAULT 0',
  ]) {
    try { db.exec(sql); } catch {}
  }

  // Migration: add version_seen column to existing databases.
  // Backfilled to an old version so existing users see the "new version"
  // badge once when this feature itself is deployed.
  try {
    db.exec("ALTER TABLE users ADD COLUMN version_seen TEXT NOT NULL DEFAULT 'v0.1.0'");
  } catch {}

  // Migration: add appearance columns (theme system) to existing databases
  for (const sql of [
    "ALTER TABLE users ADD COLUMN theme TEXT NOT NULL DEFAULT 'indigo'",
    "ALTER TABLE users ADD COLUMN color_mode TEXT NOT NULL DEFAULT 'system'",
    'ALTER TABLE users ADD COLUMN accent_personal TEXT',
    'ALTER TABLE users ADD COLUMN accent_hogar TEXT',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // v0.1.3: icono por categoría; a las existentes se les sugiere uno según su nombre
  for (const sql of ['ALTER TABLE categorias ADD COLUMN icono TEXT', 'ALTER TABLE personal_categorias ADD COLUMN icono TEXT']) {
    try { db.exec(sql); } catch { /* ya existe */ }
  }
  for (const tabla of ['categorias', 'personal_categorias'] as const) {
    const sinIcono = db.prepare(`SELECT id, nombre FROM ${tabla} WHERE icono IS NULL`).all() as { id: number; nombre: string }[];
    const set = db.prepare(`UPDATE ${tabla} SET icono = ? WHERE id = ?`);
    for (const c of sinIcono) set.run(sugerirIcono(c.nombre), c.id);
  }

  // v0.1.3: el tema Institucional pasa a ser el predeterminado. Una sola vez, los usuarios
  // que seguían con el tema de serie (Clásico) pasan a Institucional; los demás conservan el suyo.
  const temaMigrado = db.prepare("SELECT value FROM app_settings WHERE key = 'tema_institucional'").get();
  if (!temaMigrado) {
    db.prepare("UPDATE users SET theme = 'institucional' WHERE theme = 'indigo'").run();
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('tema_institucional', '1')").run();
  }
  // v0.1.3: se retiran los temas Clásico, Monokai y Dracula; quien los usara pasa a Institucional
  db.prepare("UPDATE users SET theme = 'institucional' WHERE theme IN ('indigo', 'monokai', 'dracula')").run();

  // v0.1.3: el tutorial se renovó; una sola vez se vuelve a mostrar a todos los usuarios.
  // Al cerrarlo se marca como visto y ya solo se abre desde Mi perfil › Tutorial.
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'tutorial_v1_2_0'").get()) {
    db.prepare('UPDATE users SET tutorial_seen = 0').run();
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('tutorial_v1_2_0', '1')").run();
  }

  // v0.1.3: cada recurrente lleva su categoría y banco (se usan al añadirlos desglosados)
  for (const t of ['personal_suscripciones', 'hogar_recurrentes']) {
    // meses: meses (1-12) en que se cobra, separados por comas; NULL = todos
    for (const col of ['categoria', 'banco', 'meses']) {
      try { db.exec(`ALTER TABLE ${t} ADD COLUMN ${col} TEXT`); } catch { /* ya existe */ }
    }
  }

  // v0.1.3: modo (Personal u Hogar) con el que se abre la aplicación al iniciar sesión
  try { db.exec("ALTER TABLE users ADD COLUMN modo_inicio TEXT NOT NULL DEFAULT 'personal'"); } catch { /* ya existe */ }

  // Verificación en dos pasos (TOTP): clave activa, clave pendiente de confirmar, si está activada,
  // si el administrador la obliga, hashes de los códigos de recuperación y último paso usado (evita reutilizar un código)
  for (const sql of [
    'ALTER TABLE users ADD COLUMN totp_secret TEXT',
    'ALTER TABLE users ADD COLUMN totp_pending TEXT',
    'ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN totp_required INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE users ADD COLUMN totp_recovery TEXT',
    'ALTER TABLE users ADD COLUMN totp_last_step INTEGER NOT NULL DEFAULT 0',
  ]) { try { db.exec(sql); } catch { /* ya existe */ } }

  // Migration: add banco column to personal_gastos_mes
  try { db.exec('ALTER TABLE personal_gastos_mes ADD COLUMN banco TEXT'); } catch {}

  // Migration: add banco to gastos and prestamos, comentario to ingresos
  for (const sql of [
    'ALTER TABLE gastos ADD COLUMN banco TEXT',
    'ALTER TABLE prestamos ADD COLUMN banco TEXT',
    'ALTER TABLE ingresos ADD COLUMN comentario TEXT',
    // Fecha y cuenta de cobro de los ingresos de Hogar (como en Personal)
    'ALTER TABLE ingresos ADD COLUMN fecha TEXT',
    'ALTER TABLE ingresos ADD COLUMN banco TEXT',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // Migration: add cobro, vencimiento and banco to fijos
  for (const sql of [
    'ALTER TABLE fijos ADD COLUMN cobro TEXT',
    'ALTER TABLE fijos ADD COLUMN vencimiento TEXT',
    'ALTER TABLE fijos ADD COLUMN banco TEXT',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // Migration: convert prestamo fijos → gasto with 'Préstamo' category
  db.exec(`
    INSERT INTO categorias (tipo, nombre, color)
    SELECT 'gasto', 'Préstamo', '#3b82f6'
    WHERE NOT EXISTS (SELECT 1 FROM categorias WHERE tipo='gasto' AND nombre='Préstamo');
    UPDATE fijos SET tipo='gasto', categoria='Préstamo' WHERE tipo='prestamo';
  `);

  // Migration: move prestamos → gastos (new UI no longer has a separate prestamos section)
  db.exec(`
    INSERT INTO gastos (mes_id, gasto, fecha, categoria, importe, comentario, banco)
    SELECT mes_id, gasto, fecha, COALESCE(categoria, 'Préstamo'), importe, comentario, banco
    FROM prestamos;
    DELETE FROM prestamos;
  `);

  // Migration: add candado de bloqueo a meses (Hogar) y personal_meses
  for (const sql of [
    'ALTER TABLE meses ADD COLUMN bloqueado INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE personal_meses ADD COLUMN bloqueado INTEGER NOT NULL DEFAULT 0',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // Migration: el bloqueo automático de meses pasados se aplica una sola vez (autobloqueado = 1);
  // después manda el candado, para que un mes pasado se pueda desbloquear y siga así
  for (const t of ['meses', 'personal_meses']) {
    try {
      db.exec(`ALTER TABLE ${t} ADD COLUMN autobloqueado INTEGER NOT NULL DEFAULT 0`);
      db.exec(`UPDATE ${t} SET autobloqueado = 1 WHERE bloqueado = 1`);
    } catch { /* already exists */ }
  }

  // Migration: add emoji a los objetivos de ahorro (Hogar y Personal)
  // (las huchas llevan un icono de la biblioteca de categorías: ver más abajo)
  for (const sql of [
    'ALTER TABLE personal_ahorro_objetivos ADD COLUMN emoji TEXT',
    'ALTER TABLE ahorro_objetivos ADD COLUMN emoji TEXT',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // Migration: check de «ya ha venido» en los gastos del mes (Hogar y Personal)
  for (const sql of [
    'ALTER TABLE gastos ADD COLUMN cobrado INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE personal_gastos_mes ADD COLUMN cobrado INTEGER NOT NULL DEFAULT 0',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // Migration: modo del objetivo de ahorro ('anual' recalcula la cuota; 'mensual' la deja fija)
  for (const sql of [
    "ALTER TABLE personal_ahorro ADD COLUMN modo TEXT NOT NULL DEFAULT 'anual'",
    "ALTER TABLE ahorro ADD COLUMN modo TEXT NOT NULL DEFAULT 'anual'",
  ]) { try { db.exec(sql); } catch { /* already exists */ } }

  // v0.1.6: vínculo entre Registros (luz/agua) y gastos del Mes de Hogar.
  // fijos/hogar_recurrentes.registro_tipo marca qué línea del Previsto completa el registro;
  // en gastos, registro_tipo + registro_id enlazan la línea con su registro e importe_previsto
  // guarda la estimación del Previsto (NULL si la línea la creó el propio registro).
  for (const sql of [
    'ALTER TABLE fijos ADD COLUMN registro_tipo TEXT',
    'ALTER TABLE hogar_recurrentes ADD COLUMN registro_tipo TEXT',
    'ALTER TABLE gastos ADD COLUMN registro_tipo TEXT',
    'ALTER TABLE gastos ADD COLUMN registro_id INTEGER',
    'ALTER TABLE gastos ADD COLUMN importe_previsto REAL',
  ]) { try { db.exec(sql); } catch { /* already exists */ } }
  db.exec('CREATE INDEX IF NOT EXISTS idx_gastos_registro ON gastos(registro_tipo, registro_id)');

  // v0.1.7: los Registros solo se configuran en Recurrentes. Las líneas fijas del Previsto que esperaban
  // un Registro (Luz, Agua) pasan a ser recurrentes mensuales con el mismo importe, categoría y banco.
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'registros_en_recurrentes'").get()) {
    db.transaction(() => {
      const fijosRegistro = db.prepare("SELECT * FROM fijos WHERE tipo = 'gasto' AND registro_tipo IS NOT NULL").all() as
        { id: number; gasto: string; categoria: string | null; banco: string | null; importe: number; comentario: string | null; registro_tipo: string }[];
      const ins = db.prepare("INSERT INTO hogar_recurrentes (nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, registro_tipo) VALUES (?, ?, NULL, 'mensual', NULL, ?, ?, ?, ?)");
      for (const f of fijosRegistro) {
        // Si ya hay un recurrente para ese Registro, solo se quita la línea fija
        const yaHay = db.prepare('SELECT 1 FROM hogar_recurrentes WHERE registro_tipo = ?').get(f.registro_tipo);
        if (!yaHay) ins.run(f.gasto, f.importe, f.comentario, f.categoria, f.banco, f.registro_tipo);
        db.prepare('DELETE FROM fijos WHERE id = ?').run(f.id);
      }
      db.prepare("UPDATE fijos SET registro_tipo = NULL WHERE registro_tipo IS NOT NULL").run();
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('registros_en_recurrentes', '1')").run();
    })();
  }

  // v0.2.0: grupos de categorías y opciones por categoría (ocultar, tratar como transferencia, ignorar).
  // En Hogar, Luz y Agua son categorías del sistema (sistema = 'luz' | 'agua'): los Registros completan
  // el gasto de esa categoría en su mes. Las categorías existentes quedan en el grupo «Otros».
  db.exec(`
    CREATE TABLE IF NOT EXISTS categoria_grupos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#64748b',
      icono TEXT,
      orden INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS personal_categoria_grupos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nombre TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#64748b',
      icono TEXT,
      orden INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_pcat_grupos_user ON personal_categoria_grupos(user_id);
  `);
  for (const tabla of ['categorias', 'personal_categorias']) {
    for (const col of ['grupo_id INTEGER', 'oculta INTEGER NOT NULL DEFAULT 0', 'transferencia INTEGER NOT NULL DEFAULT 0', 'ignorar INTEGER NOT NULL DEFAULT 0', 'sistema TEXT']) {
      try { db.exec(`ALTER TABLE ${tabla} ADD COLUMN ${col}`); } catch { /* ya existe */ }
    }
  }
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'categorias_grupos_v1'").get()) {
    db.transaction(() => {
      // Hogar: «Suministros» con Luz y Agua del sistema; el resto, a «Otros»
      const nuevoGrupo = (nombre: string, color: string, icono: string, orden: number) =>
        Number(db.prepare('INSERT INTO categoria_grupos (nombre, color, icono, orden) VALUES (?, ?, ?, ?)').run(nombre, color, icono, orden).lastInsertRowid);
      const suministros = nuevoGrupo('Suministros', '#f59e0b', 'Zap', 0);
      const otros = nuevoGrupo('Otros', '#64748b', 'Tag', 1);
      db.prepare("UPDATE categorias SET grupo_id = ? WHERE tipo = 'gasto' AND grupo_id IS NULL").run(otros);
      for (const [sistema, nombre, color, icono] of [['luz', 'Luz', '#f59e0b', 'Zap'], ['agua', 'Agua', '#0ea5e9', 'Droplet']] as const) {
        const existe = db.prepare("SELECT id FROM categorias WHERE tipo = 'gasto' AND lower(nombre) = ?").get(nombre.toLowerCase()) as { id: number } | undefined;
        if (existe) db.prepare('UPDATE categorias SET nombre = ?, sistema = ?, grupo_id = ? WHERE id = ?').run(nombre, sistema, suministros, existe.id);
        else db.prepare("INSERT INTO categorias (tipo, nombre, color, icono, grupo_id, sistema) VALUES ('gasto', ?, ?, ?, ?, ?)").run(nombre, color, icono, suministros, sistema);
        // Lo que ya esperaba o llevaba un Registro pasa a esa categoría
        db.prepare('UPDATE gastos SET categoria = ? WHERE registro_tipo = ?').run(nombre, sistema);
        db.prepare('UPDATE hogar_recurrentes SET categoria = ? WHERE registro_tipo = ?').run(nombre, sistema);
        db.prepare("UPDATE fijos SET categoria = ? WHERE tipo = 'gasto' AND registro_tipo = ?").run(nombre, sistema);
      }
      // Personal: un grupo «Otros» por usuario con categorías
      const usuarios = db.prepare('SELECT DISTINCT user_id FROM personal_categorias').all() as { user_id: number }[];
      for (const { user_id } of usuarios) {
        const g = Number(db.prepare("INSERT INTO personal_categoria_grupos (user_id, nombre, color, icono, orden) VALUES (?, 'Otros', '#64748b', 'Tag', 0)").run(user_id).lastInsertRowid);
        db.prepare('UPDATE personal_categorias SET grupo_id = ? WHERE user_id = ? AND grupo_id IS NULL').run(g, user_id);
      }
      // Y al revés: lo que ya tenía la categoría Luz o Agua lo completará su Registro
      for (const t of ['hogar_recurrentes', 'fijos']) {
        db.prepare(`UPDATE ${t} SET registro_tipo = (SELECT sistema FROM categorias c WHERE c.tipo = 'gasto' AND c.nombre = ${t}.categoria AND c.sistema IS NOT NULL)
          WHERE registro_tipo IS NULL AND categoria IN (SELECT nombre FROM categorias WHERE tipo = 'gasto' AND sistema IS NOT NULL)${t === 'fijos' ? " AND tipo = 'gasto'" : ''}`).run();
      }
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('categorias_grupos_v1', '1')").run();
    })();
  }

  // v0.2.0: huchas de Hogar. Cada hucha tiene saldo y un objetivo opcional; sustituyen a los Objetivos.
  db.exec(`
    CREATE TABLE IF NOT EXISTS huchas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL,
      emoji TEXT,
      saldo_inicial REAL NOT NULL DEFAULT 0,
      objetivo REAL,
      fecha_objetivo TEXT,
      orden INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  // Una sola vez: cada objetivo pasa a ser una hucha con lo aportado como saldo inicial.
  // La tabla ahorro_objetivos se conserva intacta por si hubiera que volver atrás.
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'huchas_desde_objetivos'").get()) {
    db.transaction(() => {
      db.exec(`
        INSERT INTO huchas (nombre, emoji, saldo_inicial, objetivo, fecha_objetivo, orden, created_at)
        SELECT nombre, emoji, aportado, NULLIF(objetivo, 0),
               CASE WHEN objetivo > 0 THEN substr(fecha_objetivo, 1, 7) END, id, created_at
        FROM ahorro_objetivos ORDER BY id
      `);
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('huchas_desde_objetivos', '1')").run();
    })();
  }

  // v0.2.0: movimientos de las huchas. Cada aportación (+) o retirada (−) se apunta en un Mes de Hogar.
  db.exec(`
    CREATE TABLE IF NOT EXISTS hucha_movimientos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hucha_id INTEGER NOT NULL REFERENCES huchas(id) ON DELETE CASCADE,
      mes_id INTEGER NOT NULL REFERENCES meses(id) ON DELETE CASCADE,
      fecha TEXT,
      importe REAL NOT NULL,
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_hucha_mov_mes ON hucha_movimientos(mes_id);
    CREATE INDEX IF NOT EXISTS idx_hucha_mov_hucha ON hucha_movimientos(hucha_id);
  `);
  // v0.2.0: aportaciones previstas. El Previsto guarda lo que va a cada hucha al mes; al crear un Mes
  // entran como movimientos pendientes (hecho = 0), que solo cuentan en el saldo al marcarlos.
  db.exec(`
    CREATE TABLE IF NOT EXISTS ahorro_previsto (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hucha_id INTEGER NOT NULL REFERENCES huchas(id) ON DELETE CASCADE,
      concepto TEXT,
      importe REAL NOT NULL,
      orden INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  try { db.exec('ALTER TABLE hucha_movimientos ADD COLUMN hecho INTEGER NOT NULL DEFAULT 1'); } catch { /* already exists */ }

  // Una sola vez: el ahorro apuntado como gasto pasa a ser una aportación a una hucha
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'ahorro_gastos_a_huchas'").get()) {
    db.transaction(() => {
      convertirGastosAhorro(db);
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('ahorro_gastos_a_huchas', '1')").run();
    })();
  }

  // Cierre del mes: 1 cuando ya se decidió qué hacer con lo que queda en cuenta
  try { db.exec('ALTER TABLE meses ADD COLUMN cierre INTEGER NOT NULL DEFAULT 0'); } catch { /* already exists */ }
  // El «Saldo del mes anterior» cuenta desde el último mes vencido al estrenarlo: los meses
  // anteriores se quedan como estaban y no se pregunta por ellos
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'cierre_desde'").get()) {
    const hoy = new Date();
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('cierre_desde', ?)").run(String(hoy.getFullYear() * 12 + hoy.getMonth() - 1));
  }

  // v0.2.0: huchas de Personal, de cada usuario. Igual que las de Hogar: movimientos en sus Meses
  // personales y aportaciones previstas en su Previsto.
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_huchas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nombre TEXT NOT NULL,
      emoji TEXT,
      saldo_inicial REAL NOT NULL DEFAULT 0,
      objetivo REAL,
      fecha_objetivo TEXT,
      orden INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_phuchas_user ON personal_huchas(user_id);
    CREATE TABLE IF NOT EXISTS personal_hucha_movimientos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hucha_id INTEGER NOT NULL REFERENCES personal_huchas(id) ON DELETE CASCADE,
      mes_id INTEGER NOT NULL REFERENCES personal_meses(id) ON DELETE CASCADE,
      fecha TEXT,
      importe REAL NOT NULL,
      comentario TEXT,
      hecho INTEGER NOT NULL DEFAULT 1,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_phucha_mov_mes ON personal_hucha_movimientos(mes_id);
    CREATE INDEX IF NOT EXISTS idx_phucha_mov_hucha ON personal_hucha_movimientos(hucha_id);
    CREATE TABLE IF NOT EXISTS personal_ahorro_previsto (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hucha_id INTEGER NOT NULL REFERENCES personal_huchas(id) ON DELETE CASCADE,
      concepto TEXT,
      importe REAL NOT NULL,
      orden INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
  `);
  // Las huchas llevan un icono de la misma biblioteca que las categorías (sustituye al emoji, que ya no se muestra)
  for (const sql of ['ALTER TABLE huchas ADD COLUMN icono TEXT', 'ALTER TABLE personal_huchas ADD COLUMN icono TEXT']) {
    try { db.exec(sql); } catch { /* ya existe */ }
  }
  try { db.exec('ALTER TABLE personal_meses ADD COLUMN cierre INTEGER NOT NULL DEFAULT 0'); } catch { /* already exists */ }
  // Una sola vez: objetivos personales → huchas, y los gastos de ahorro → aportaciones a huchas
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'personal_huchas_v1'").get()) {
    db.transaction(() => {
      db.exec(`
        INSERT INTO personal_huchas (user_id, nombre, emoji, saldo_inicial, objetivo, fecha_objetivo, orden, created_at)
        SELECT user_id, nombre, emoji, aportado, NULLIF(objetivo, 0),
               CASE WHEN objetivo > 0 THEN substr(fecha_objetivo, 1, 7) END, id, created_at
        FROM personal_ahorro_objetivos ORDER BY id
      `);
      for (const { id } of db.prepare('SELECT id FROM users').all() as { id: number }[]) convertirGastosAhorroPersonal(id, db);
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('personal_huchas_v1', '1')").run();
    })();
  }

  // Asistente de importación: lo que se decidió para cada tipo de movimiento del banco
  // (user_id NULL = Hogar). hucha_id apunta a huchas o a personal_huchas según el ámbito.
  db.exec(`
    CREATE TABLE IF NOT EXISTS import_reglas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
      clave TEXT NOT NULL,
      accion TEXT NOT NULL,
      concepto TEXT,
      categoria TEXT,
      hucha_id INTEGER,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_import_reglas_clave ON import_reglas(COALESCE(user_id, 0), clave);
  `);

  // Intentos fallidos de inicio de sesión y de códigos (src/lib/intentos.ts)
  db.exec(`
    CREATE TABLE IF NOT EXISTS intentos_fallidos (
      clave TEXT PRIMARY KEY,
      n INTEGER NOT NULL,
      desde INTEGER NOT NULL,
      hasta INTEGER NOT NULL DEFAULT 0
    );
  `);

  // Índices para las consultas por mes (cada pantalla del Mes, el Resumen y las estadísticas)
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_gastos_mes ON gastos(mes_id);
    CREATE INDEX IF NOT EXISTS idx_ingresos_mes ON ingresos(mes_id);
    CREATE INDEX IF NOT EXISTS idx_prestamos_mes ON prestamos(mes_id);
    CREATE INDEX IF NOT EXISTS idx_pgastos_mes ON personal_gastos_mes(user_id, anio, mes);
    CREATE INDEX IF NOT EXISTS idx_pingresos_mes ON personal_ingresos_mes(user_id, anio, mes);
  `);

  // Integraciones: claves con las que una aplicación de IA se conecta al servidor MCP (/api/mcp).
  // Solo se guarda el hash; la clave se enseña una vez al crearla.
  db.exec(`
    CREATE TABLE IF NOT EXISTS integracion_claves (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      nombre TEXT NOT NULL,
      prefijo TEXT NOT NULL,
      hash TEXT NOT NULL UNIQUE,
      escritura INTEGER NOT NULL DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME
    );
  `);

  // OAuth 2.1 para conectar la IA sin clave (claude.ai, ChatGPT…): clientes registrados
  // dinámicamente, códigos de autorización de un solo uso y conexiones con sus tokens (hash).
  db.exec(`
    CREATE TABLE IF NOT EXISTS oauth_clientes (
      client_id TEXT PRIMARY KEY,
      nombre TEXT NOT NULL,
      redirect_uris TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_codigos (
      hash TEXT PRIMARY KEY,
      client_id TEXT NOT NULL REFERENCES oauth_clientes(client_id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      redirect_uri TEXT NOT NULL,
      challenge TEXT NOT NULL,
      escritura INTEGER NOT NULL,
      expira INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS oauth_conexiones (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      client_id TEXT NOT NULL REFERENCES oauth_clientes(client_id) ON DELETE CASCADE,
      escritura INTEGER NOT NULL,
      access_hash TEXT NOT NULL UNIQUE,
      access_expira INTEGER NOT NULL,
      refresh_hash TEXT NOT NULL UNIQUE,
      refresh_expira INTEGER NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      last_used_at DATETIME
    );
  `);

  // v0.2.0 fase 2: los bancos de Personal pasan a ser Cuentas (tipo, saldo inicial a una fecha y
  // cuenta principal), los ingresos y las huchas llevan cuenta y hay transferencias entre cuentas propias.
  for (const col of [
    "ALTER TABLE personal_bancos ADD COLUMN tipo TEXT NOT NULL DEFAULT 'corriente'",
    'ALTER TABLE personal_bancos ADD COLUMN saldo_inicial REAL NOT NULL DEFAULT 0',
    'ALTER TABLE personal_bancos ADD COLUMN fecha_saldo TEXT',
    'ALTER TABLE personal_bancos ADD COLUMN principal INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE personal_ingresos_mes ADD COLUMN banco TEXT',
    'ALTER TABLE personal_ingresos_fijos ADD COLUMN banco TEXT',
    // Día de cobro de los ingresos fijos (la fecha con la que entran en cada mes)
    'ALTER TABLE personal_ingresos_fijos ADD COLUMN cobro TEXT',
    'ALTER TABLE personal_huchas ADD COLUMN cuenta_id INTEGER',
    'ALTER TABLE personal_hucha_movimientos ADD COLUMN cuenta_id INTEGER',
    // Regla del importador «es una transferencia a/desde esta cuenta»
    'ALTER TABLE import_reglas ADD COLUMN cuenta_id INTEGER',
  ]) {
    try { db.exec(col); } catch { /* ya existe */ }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS personal_transferencias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      fecha TEXT NOT NULL,
      origen_id INTEGER NOT NULL REFERENCES personal_bancos(id) ON DELETE CASCADE,
      destino_id INTEGER NOT NULL REFERENCES personal_bancos(id) ON DELETE CASCADE,
      importe REAL NOT NULL,
      concepto TEXT,
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_ptransf_user ON personal_transferencias(user_id, fecha);

    -- v0.2.0: Presupuesto por categoría y mes (lo que se quiere gastar como máximo)
    CREATE TABLE IF NOT EXISTS presupuesto_categorias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      anio INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      categoria_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
      importe REAL NOT NULL,
      UNIQUE(anio, mes, categoria_id)
    );
    CREATE TABLE IF NOT EXISTS personal_presupuesto_categorias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      anio INTEGER NOT NULL,
      mes INTEGER NOT NULL,
      categoria_id INTEGER NOT NULL REFERENCES personal_categorias(id) ON DELETE CASCADE,
      importe REAL NOT NULL,
      UNIQUE(user_id, anio, mes, categoria_id)
    );
  `);
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'cuentas_v1'").get()) {
    db.transaction(() => {
      // Cuenta principal: la más usada en los gastos; saldo inicial 0 al empezar el primer mes
      const usuarios = db.prepare('SELECT DISTINCT user_id FROM personal_bancos').all() as { user_id: number }[];
      for (const { user_id } of usuarios) {
        const primero = db.prepare('SELECT anio, mes FROM personal_meses WHERE user_id = ? ORDER BY anio, mes LIMIT 1').get(user_id) as { anio: number; mes: number } | undefined;
        const fecha = primero ? `${primero.anio}-${String(primero.mes).padStart(2, '0')}-01` : todayIso();
        db.prepare('UPDATE personal_bancos SET fecha_saldo = ? WHERE user_id = ? AND fecha_saldo IS NULL').run(fecha, user_id);
        const masUsada = db.prepare(`SELECT b.id FROM personal_bancos b
          LEFT JOIN personal_gastos_mes g ON g.user_id = b.user_id AND g.banco = b.nombre
          WHERE b.user_id = ? GROUP BY b.id ORDER BY COUNT(g.id) DESC, b.id LIMIT 1`).get(user_id) as { id: number } | undefined;
        if (masUsada) db.prepare('UPDATE personal_bancos SET principal = 1 WHERE id = ?').run(masUsada.id);
      }
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('cuentas_v1', '1')").run();
    })();
  }

  // v0.2.0 fase 5: Cuentas en Hogar. Los bancos de Hogar (categorías de tipo «prestamo») pasan a ser cuentas
  // con tipo, saldo inicial y principal; hay transferencias entre ellas y las huchas pueden estar en una.
  for (const col of [
    "ALTER TABLE categorias ADD COLUMN tipo_cuenta TEXT NOT NULL DEFAULT 'corriente'",
    'ALTER TABLE categorias ADD COLUMN saldo_inicial REAL NOT NULL DEFAULT 0',
    'ALTER TABLE categorias ADD COLUMN fecha_saldo TEXT',
    'ALTER TABLE categorias ADD COLUMN principal INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE huchas ADD COLUMN cuenta_id INTEGER',
    'ALTER TABLE hucha_movimientos ADD COLUMN cuenta_id INTEGER',
  ]) {
    try { db.exec(col); } catch { /* ya existe */ }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS transferencias (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha TEXT NOT NULL,
      origen_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
      destino_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
      importe REAL NOT NULL,
      concepto TEXT,
      comentario TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    );
    CREATE INDEX IF NOT EXISTS idx_transf_fecha ON transferencias(fecha);
  `);
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'cuentas_hogar_v1'").get()) {
    db.transaction(() => {
      // Igual que en Personal: saldo 0 al empezar el primer mes y principal la más usada en los gastos
      const primero = db.prepare('SELECT anio, mes FROM meses ORDER BY anio, mes LIMIT 1').get() as { anio: number; mes: number } | undefined;
      const fecha = primero ? `${primero.anio}-${String(primero.mes).padStart(2, '0')}-01` : todayIso();
      db.prepare("UPDATE categorias SET fecha_saldo = ? WHERE tipo = 'prestamo' AND fecha_saldo IS NULL").run(fecha);
      const masUsada = db.prepare(`SELECT c.id FROM categorias c LEFT JOIN gastos g ON g.banco = c.nombre
        WHERE c.tipo = 'prestamo' GROUP BY c.id ORDER BY COUNT(g.id) DESC, c.id LIMIT 1`).get() as { id: number } | undefined;
      if (masUsada && !db.prepare("SELECT 1 FROM categorias WHERE tipo = 'prestamo' AND principal = 1").get()) {
        db.prepare('UPDATE categorias SET principal = 1 WHERE id = ?').run(masUsada.id);
      }
      db.prepare("INSERT INTO app_settings (key, value) VALUES ('cuentas_hogar_v1', '1')").run();
    })();
  }

  // v0.2.0 fase 3: los Recurrentes tienen fecha de fin y pueden ir en su propia línea del Mes;
  // los gastos fijos del Previsto con vencimiento (préstamos, hipoteca…) pasan a ser Recurrentes.
  for (const col of [
    'ALTER TABLE personal_suscripciones ADD COLUMN fin TEXT',
    'ALTER TABLE personal_suscripciones ADD COLUMN aparte INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE hogar_recurrentes ADD COLUMN fin TEXT',
    'ALTER TABLE hogar_recurrentes ADD COLUMN aparte INTEGER NOT NULL DEFAULT 0',
  ]) {
    try { db.exec(col); } catch { /* ya existe */ }
  }
  if (!db.prepare("SELECT value FROM app_settings WHERE key = 'previsto_v1'").get()) {
    pasarFijosConVencimientoARecurrentesLegado(db);
    db.prepare("INSERT INTO app_settings (key, value) VALUES ('previsto_v1', '1')").run();
  }

  // Seed default admin user if no users exist
  const userCount = (db.prepare('SELECT COUNT(*) as n FROM users').get() as { n: number }).n;
  if (userCount === 0) {
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.scryptSync('admin123', salt, 64).toString('hex');
    db.prepare(
      "INSERT INTO users (nombre, username, password_hash, role, must_change_password, theme) VALUES (?, ?, ?, ?, ?, 'institucional')"
    ).run('Administrador', 'admin', `${salt}:${hash}`, 'admin', 1);
  }
}

// Types
export interface Mes {
  id: number;
  nombre: string;
  mes: number;
  anio: number;
  bloqueado: number;
  /** 1 si ya se aplicó (o no procede) el bloqueo automático del mes vencido */
  autobloqueado: number;
  /** 1 si ya se decidió qué hacer con lo que quedó en cuenta al cerrar el mes */
  cierre: number;
}

export interface Ingreso {
  id: number;
  mes_id: number;
  inquilino: string;
  aportacion: number;
  comentario: string | null;
  fecha: string | null;
  /** Cuenta donde entra; sin cuenta, va a la principal */
  banco: string | null;
  cuenta_id?: number | null;
  miembro_id?: number | null;
  /** Gasto de Personal del que viene (aportación o pagado por mí) */
  enlace_id?: number | null;
  enlace_tipo?: TipoEnlace | null;
}

export interface Gasto {
  id: number;
  mes_id: number;
  gasto: string;
  fecha: string | null;
  categoria: string | null;
  banco: string | null;
  importe: number;
  comentario: string | null;
  /** 1 si el cargo ya ha llegado */
  cobrado: number;
  /** 'luz' | 'agua' si la línea la completa un Registro */
  registro_tipo: RegistroTipo | null;
  /** Registro vinculado; NULL mientras la línea espera el importe real */
  registro_id: number | null;
  /** Importe estimado por el Previsto antes de vincular el registro */
  importe_previsto: number | null;
  categoria_id?: number | null;
  cuenta_id?: number | null;
  /** Gasto de Personal del que viene (pagado por mí) */
  enlace_id?: number | null;
  enlace_tipo?: TipoEnlace | null;
}

export interface Prestamo {
  id: number;
  mes_id: number;
  gasto: string;
  fecha: string | null;
  categoria: string | null;
  banco: string | null;
  importe: number;
  comentario: string | null;
}

export interface Categoria extends OpcionesCategoria {
  id: number;
  tipo: 'gasto' | 'prestamo' | 'luz' | 'agua';
  nombre: string;
  color: string;
  icono?: string | null;
  /** Cuentas de Hogar (tipo 'prestamo'): 1 si es la principal */
  principal?: number;
}

/** Grupo, opciones y nombre del grupo de una categoría de gasto (Hogar o Personal) */
export interface OpcionesCategoria {
  grupo_id?: number | null;
  /** Nombre del grupo (para los selectores agrupados) */
  grupo?: string | null;
  /** 1: no sale en los selectores, pero lo ya apuntado la conserva */
  oculta?: number;
  /** 1: no cuenta como gasto ni ingreso en los informes (movimientos entre cuentas propias) */
  transferencia?: number;
  /** 1: no sale en los informes */
  ignorar?: number;
  /** 'luz' | 'agua': categoría fija del sistema que completan los Registros (solo Hogar) */
  sistema?: RegistroTipo | null;
}

export interface GrupoCategoria { id: number; nombre: string; color: string; icono: string | null; orden: number }

export interface RegistroAgua {
  id: number;
  anio: number;
  nombre: string;
  importe: number;
  m3: number | null;
  fecha_lectura_inicio: string | null;
  fecha_lectura_fin: string | null;
  fecha_cobro: string | null;
  compania: string | null;
  vinculo: VinculoRegistro | null;
}

/** Línea del Mes a la que está vinculado un registro */
export interface VinculoRegistro { gasto_id: number; mes: number; anio: number; }

export interface RegistroLuz {
  id: number;
  anio: number;
  nombre: string;
  importe: number;
  kwh: number | null;
  fecha_lectura_inicio: string | null;
  fecha_lectura_fin: string | null;
  fecha_cobro: string | null;
  precio_kwh: number | null;
  compania: string | null;
  vinculo: VinculoRegistro | null;
}

export interface Fijo {
  id: number;
  tipo: 'gasto' | 'prestamo' | 'ingreso';
  gasto: string;
  categoria: string | null;
  banco: string | null;
  importe: number;
  cobro: string | null;
  vencimiento: string | null;
  comentario: string | null;
  /** 'luz' | 'agua' si el importe real lo pone un Registro */
  registro_tipo: RegistroTipo | null;
}

export interface RegistroServicio {
  id: number;
  anio: number;
  mes: number;
  importe: number;
  comentario: string | null;
}

const NOMBRES_MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
  'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export function getNombreMes(mes: number, anio: number): string {
  return `${NOMBRES_MESES[mes - 1]} ${anio}`;
}

export function getMesActual(): { mes: number; anio: number } {
  const now = new Date();
  return { mes: now.getMonth() + 1, anio: now.getFullYear() };
}

export function esMesVencido(mes: number, anio: number): boolean {
  const { mes: mesActual, anio: anioActual } = getMesActual();
  return anio < anioActual || (anio === anioActual && mes < mesActual);
}

// ── Ámbitos (modelo único) ──────────────────────────────────────────────────
// Personal y Hogar viven en las mismas tablas, separados por ambito_id. `Ambito` solo se usa en el borde
// (rutas, MCP y estas funciones), donde se traduce a ambito_id con idAmbito().

/** Personal de un usuario o Hogar (null) */
export type Ambito = { userId: number } | null;
export const HOGAR: Ambito = null;

/** Primera palabra del nombre: así aparece un miembro en el Hogar («Jose», «Gema») */
const nombreVisible = (nombre: string | null | undefined) => (nombre ?? '').trim().split(/\s+/)[0] || 'Miembro';

/** id del ámbito; el Hogar y el Personal de un usuario se crean la primera vez que hacen falta */
export function idAmbito(a: Ambito, db: Database.Database = getDb()): number {
  if (!a) {
    const h = db.prepare("SELECT id FROM ambitos WHERE tipo = 'hogar'").get() as { id: number } | undefined;
    return h?.id ?? Number(db.prepare("INSERT INTO ambitos (tipo, nombre) VALUES ('hogar', 'Hogar')").run().lastInsertRowid);
  }
  const p = db.prepare('SELECT id FROM ambitos WHERE user_id = ?').get(a.userId) as { id: number } | undefined;
  if (p) return p.id;
  const u = db.prepare('SELECT nombre FROM users WHERE id = ?').get(a.userId) as { nombre: string } | undefined;
  const id = Number(db.prepare("INSERT INTO ambitos (tipo, nombre, user_id) VALUES ('personal', 'Personal', ?)").run(a.userId).lastInsertRowid);
  db.prepare("INSERT INTO miembros (ambito_id, user_id, rol, nombre_visible) VALUES (?, ?, 'editar', ?)").run(id, a.userId, nombreVisible(u?.nombre));
  return id;
}

/**
 * El usuario usa Personal: lo ha empezado (ajuste «activo») o ya tiene cuentas o movimientos.
 * Abrir una pantalla de Personal crea el ámbito vacío, pero eso no cuenta.
 */
export function tienePersonal(userId: number): boolean {
  const am = getDb().prepare('SELECT id, ajustes FROM ambitos WHERE user_id = ?').get(userId) as { id: number; ajustes: string | null } | undefined;
  if (!am) return false;
  try { if ((JSON.parse(am.ajustes || '{}') as { activo?: boolean }).activo) return true; } catch { /* ajustes no válidos */ }
  return !!getDb().prepare('SELECT 1 FROM cuentas WHERE ambito_id = ? UNION ALL SELECT 1 FROM movimientos WHERE ambito_id = ? LIMIT 1').get(am.id, am.id);
}

/** «Empezar a usar Personal» */
export function activarPersonal(userId: number): void {
  setAjusteAmbito({ userId }, 'activo', true);
}

export interface Miembro { id: number; user_id: number; rol: 'ver' | 'editar'; nombre_visible: string }

export function getMiembrosHogar(): Miembro[] {
  return getDb().prepare('SELECT id, user_id, rol, nombre_visible FROM miembros WHERE ambito_id = ? ORDER BY id').all(idAmbito(HOGAR)) as Miembro[];
}
export function getMiembroHogar(userId: number): Miembro | undefined {
  return getDb().prepare('SELECT id, user_id, rol, nombre_visible FROM miembros WHERE ambito_id = ? AND user_id = ?').get(idAmbito(HOGAR), userId) as Miembro | undefined;
}
/** Alta o cambio de rol de un usuario en el Hogar (visor: ver; admin y editor: editar) */
function sincronizarMiembroHogar(userId: number): void {
  const db = getDb();
  const u = db.prepare('SELECT nombre, role FROM users WHERE id = ?').get(userId) as { nombre: string; role: string } | undefined;
  if (!u) return;
  const rol = u.role === 'visor' ? 'ver' : 'editar';
  db.prepare(`INSERT INTO miembros (ambito_id, user_id, rol, nombre_visible) VALUES (?, ?, ?, ?)
    ON CONFLICT(ambito_id, user_id) DO UPDATE SET rol = excluded.rol`).run(idAmbito(HOGAR), userId, rol, nombreVisible(u.nombre));
}
/** Miembro del Hogar cuyo nombre visible empieza el concepto de un ingreso («Jose - BBVA» → Jose) */
export function miembroDeConcepto(ambitoId: number, concepto: string): number | null {
  const c = concepto.trim().toLowerCase();
  const m = (getDb().prepare('SELECT id, nombre_visible FROM miembros WHERE ambito_id = ?').all(ambitoId) as { id: number; nombre_visible: string }[])
    .filter(x => { const n = x.nombre_visible.toLowerCase(); return c === n || c.startsWith(`${n} `) || c.startsWith(`${n}-`); })
    .sort((x, y) => y.nombre_visible.length - x.nombre_visible.length)[0];
  return m?.id ?? null;
}

/** id de la categoría del ámbito con ese nombre (se crea si no existe); null si está vacío */
export const idCategoria = (a: Ambito, nombre: string | null | undefined) => categoriaPorNombre(idAmbito(a), nombre);
/** id de la cuenta del ámbito con ese nombre; null si está vacío o no existe */
export const idCuenta = (a: Ambito, nombre: string | null | undefined) => cuentaPorNombre(idAmbito(a), nombre);

/** Cuenta del ámbito por nombre (null si está vacío o no existe: «sin cuenta») */
function cuentaPorNombre(ambitoId: number, nombre: string | null | undefined): number | null {
  if (!nombre?.trim()) return null;
  const r = getDb().prepare('SELECT id FROM cuentas WHERE ambito_id = ? AND nombre = ?').get(ambitoId, nombre.trim()) as { id: number } | undefined;
  return r?.id ?? null;
}
/** Categoría del ámbito por nombre; si no existe, se crea para no perder lo escrito */
/** Una categoría que no existe: las categorías solo se crean en Categorías (Ajustes) */
export class CategoriaDesconocidaError extends Error {
  constructor(public nombre: string, public validas: string[], prefijo = `La categoría «${nombre}» no existe`) {
    super(`${prefijo}. Categorías: ${validas.join(', ') || 'ninguna'}`);
    this.name = 'CategoriaDesconocidaError';
  }
}

/** Nombres de las categorías del ámbito (sin las ocultas) */
export function nombresCategorias(ambitoId: number): string[] {
  return (getDb().prepare('SELECT nombre FROM categorias WHERE ambito_id = ? AND oculta = 0 ORDER BY nombre').all(ambitoId) as { nombre: string }[]).map(c => c.nombre);
}

/** Id de la categoría por su nombre (sin distinguir mayúsculas), o undefined si no existe */
function buscarCategoria(ambitoId: number, nombre: string): number | undefined {
  const db = getDb();
  const r = (db.prepare('SELECT id FROM categorias WHERE ambito_id = ? AND nombre = ?').get(ambitoId, nombre.trim())
    ?? db.prepare('SELECT id FROM categorias WHERE ambito_id = ? AND lower(nombre) = lower(?)').get(ambitoId, nombre.trim())) as { id: number } | undefined;
  return r?.id;
}

/** Id de la categoría por su nombre; si no existe, CategoriaDesconocidaError con las válidas (no se crea) */
function categoriaPorNombre(ambitoId: number, nombre: string | null | undefined): number | null {
  if (!nombre?.trim()) return null;
  const id = buscarCategoria(ambitoId, nombre);
  if (id == null) throw new CategoriaDesconocidaError(nombre.trim(), nombresCategorias(ambitoId));
  return id;
}

/** Las categorías del sistema (Luz, Agua) que usan los registros: esas sí se crean si faltan */
function categoriaSistema(ambitoId: number, nombre: string): number {
  return buscarCategoria(ambitoId, nombre) ?? Number(getDb().prepare('INSERT INTO categorias (ambito_id, nombre, color, icono) VALUES (?, ?, ?, ?)')
    .run(ambitoId, nombre, '#94a3b8', sugerirIcono(nombre)).lastInsertRowid);
}

// ── Movimientos (gastos, ingresos y traspasos de los dos ámbitos) ─────────────

export interface DatosMovimiento {
  mes_id: number; tipo: 'gasto' | 'ingreso' | 'traspaso'; concepto: string; importe: number;
  fecha?: string | null; cuenta_id?: number | null; contracuenta_id?: number | null; categoria_id?: number | null;
  miembro_id?: number | null; realizado?: boolean | number; comentario?: string | null; origen?: string;
  registro_tipo?: string | null; registro_id?: number | null; importe_previsto?: number | null;
  enlace_id?: number | null; enlace_tipo?: string | null; huella?: string | null; huella_contra?: string | null;
  /** No es una columna: deja escribir en un mes bloqueado (desde la página de una hucha, tras avisar) */
  permitir_bloqueado?: boolean;
}

/** Escribir en un mes bloqueado: las rutas lo devuelven como 409 */
export class MesBloqueadoError extends Error {
  constructor(public anio: number, public mes: number) { super(`${getNombreMes(mes, anio)} está bloqueado`); }
}

/**
 * El mes del ámbito al que va un movimiento con esa fecha según su inicio de mes (se crea vacío si falta).
 * Un mes pasado creado así nace desbloqueado, como al crearlo a mano.
 */
export function mesDeFechaAmbito(ambitoId: number, fecha: string): { id: number; anio: number; mes: number; bloqueado: boolean } {
  const db = getDb();
  const [anio, mes] = claveMesDeFecha(db, ambitoId, fecha).split('-').map(Number);
  db.prepare('INSERT OR IGNORE INTO meses (ambito_id, anio, mes, autobloqueado) VALUES (?, ?, ?, ?)').run(ambitoId, anio, mes, esMesVencido(mes, anio) ? 1 : 0);
  const m = autoLockMes(db, db.prepare(`${SELECT_MES} WHERE ambito_id = ? AND anio = ? AND mes = ?`).get(ambitoId, anio, mes) as MesFila);
  return { id: m.id, anio, mes, bloqueado: !!m.bloqueado };
}

/** El mes que toca por la fecha; si está bloqueado (y no se permite), MesBloqueadoError */
function mesPorFecha(ambitoId: number, fecha: string, permitirBloqueado = false): number {
  const m = mesDeFechaAmbito(ambitoId, fecha);
  if (m.bloqueado && !permitirBloqueado) throw new MesBloqueadoError(m.anio, m.mes);
  return m.id;
}

/**
 * Inserta un movimiento. Si tiene fecha, su mes sale de ella (el `mes_id` dado solo vale para lo que no tiene fecha).
 * Lanza MesBloqueadoError si ese mes está bloqueado.
 */
export function insertarMovimiento(ambitoId: number, d: DatosMovimiento): number {
  if (d.fecha) d = { ...d, mes_id: mesPorFecha(ambitoId, d.fecha, d.permitir_bloqueado) };
  return Number(getDb().prepare(`INSERT INTO movimientos (ambito_id, mes_id, tipo, cuenta_id, contracuenta_id, fecha, importe, concepto, categoria_id,
      miembro_id, realizado, comentario, origen, registro_tipo, registro_id, importe_previsto, enlace_id, enlace_tipo, huella, huella_contra)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    ambitoId, d.mes_id, d.tipo, d.cuenta_id ?? null, d.contracuenta_id ?? null, d.fecha || null, d.importe, d.concepto ?? '', d.categoria_id ?? null,
    d.miembro_id ?? null, d.realizado === undefined ? 1 : d.realizado ? 1 : 0, d.comentario ?? null, d.origen ?? 'manual',
    d.registro_tipo ?? null, d.registro_id ?? null, d.importe_previsto ?? null, d.enlace_id ?? null, d.enlace_tipo ?? null, d.huella ?? null, d.huella_contra ?? null,
  ).lastInsertRowid);
}

/**
 * Cambia las columnas dadas de un movimiento del ámbito; devuelve si existía. Lo que comparten los enlazados cambia también en ellos.
 * Si cambia la fecha, el movimiento pasa al mes que le toca (MesBloqueadoError si está bloqueado).
 */
export function actualizarMovimiento(ambitoId: number, id: number, d: Partial<DatosMovimiento>): boolean {
  const { permitir_bloqueado, ...resto } = d;
  d = resto;
  if (d.fecha) d = { ...d, mes_id: mesPorFecha(ambitoId, d.fecha, permitir_bloqueado) };
  const cols = Object.entries(d).filter(([, v]) => v !== undefined)
    .map(([k, v]) => [k, typeof v === 'boolean' ? (v ? 1 : 0) : v] as const);
  if (!cols.length) return !!getDb().prepare('SELECT 1 FROM movimientos WHERE id = ? AND ambito_id = ?').get(id, ambitoId);
  const permitidas = new Set(['mes_id', 'tipo', 'concepto', 'importe', 'fecha', 'cuenta_id', 'contracuenta_id', 'categoria_id', 'miembro_id', 'realizado',
    'comentario', 'origen', 'registro_tipo', 'registro_id', 'importe_previsto', 'enlace_id', 'enlace_tipo', 'huella', 'huella_contra']);
  const validas = cols.filter(([k]) => permitidas.has(k));
  const db = getDb();
  return db.transaction(() => {
    const ok = db.prepare(`UPDATE movimientos SET ${validas.map(([k]) => `${k} = ?`).join(', ')} WHERE id = ? AND ambito_id = ?`)
      .run(...validas.map(([, v]) => v), id, ambitoId).changes > 0;
    if (ok) propagarEnlace(id, Object.fromEntries(validas));
    return ok;
  })();
}

/** Borra un movimiento del ámbito y, si está enlazado, también sus gemelos del otro ámbito */
export function borrarMovimiento(ambitoId: number, id: number): boolean {
  const db = getDb();
  return db.transaction(() => {
    if (!db.prepare('SELECT 1 FROM movimientos WHERE id = ? AND ambito_id = ?').get(id, ambitoId)) return false;
    const g = grupoEnlace(id);
    const ids = g ? [g.raiz, ...g.gemelos] : [id];
    const del = db.prepare('DELETE FROM movimientos WHERE id = ?');
    for (const x of ids) del.run(x);
    return true;
  })();
}

// ── Movimientos enlazados entre Personal y Hogar ────────────────────────────
// Un gasto de Personal (la raíz) puede tener gemelos en el Hogar, que apuntan a él con enlace_id:
// - «aportacion»: el ingreso del miembro en el Hogar;
// - «pagado_por_mi»: el gasto del Hogar (sin cuenta) y el ingreso del miembro (sin cuenta).
// Importe, fecha, realizado y mes son de todos; el concepto y la categoría se copian al gasto gemelo.

export type TipoEnlace = 'aportacion' | 'pagado_por_mi';

/** La raíz de Personal y sus gemelos del Hogar; null si el movimiento no está enlazado */
export function grupoEnlace(id: number): { raiz: number; gemelos: number[]; tipo: TipoEnlace } | null {
  const db = getDb();
  const f = db.prepare(`SELECT mv.id, mv.enlace_id, mv.enlace_tipo, am.tipo AS ambito FROM movimientos mv JOIN ambitos am ON am.id = mv.ambito_id WHERE mv.id = ?`)
    .get(id) as { id: number; enlace_id: number | null; enlace_tipo: TipoEnlace | null; ambito: string } | undefined;
  if (!f || f.enlace_id == null) return null;
  const raiz = f.ambito === 'personal' ? f.id : f.enlace_id;
  if (!db.prepare('SELECT 1 FROM movimientos WHERE id = ?').get(raiz)) return null;
  const gemelos = (db.prepare('SELECT id FROM movimientos WHERE enlace_id = ? AND id != ?').all(raiz, raiz) as { id: number }[]).map(x => x.id);
  return { raiz, gemelos, tipo: f.enlace_tipo ?? 'aportacion' };
}

/** El mes con el mismo año y número en otro ámbito (se crea si no existe) */
function mesEquivalente(ambitoId: number, mesId: number): number {
  const db = getDb();
  const m = db.prepare('SELECT anio, mes FROM meses WHERE id = ?').get(mesId) as { anio: number; mes: number };
  db.prepare('INSERT OR IGNORE INTO meses (ambito_id, anio, mes, autobloqueado) VALUES (?, ?, ?, 1)').run(ambitoId, m.anio, m.mes);
  return (db.prepare('SELECT id FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(ambitoId, m.anio, m.mes) as { id: number }).id;
}

function propagarEnlace(id: number, cambios: Record<string, unknown>): void {
  const g = grupoEnlace(id);
  if (!g) return;
  const db = getDb();
  const otros = [g.raiz, ...g.gemelos].filter(x => x !== id);
  for (const otro of otros) {
    const o = db.prepare('SELECT ambito_id, tipo FROM movimientos WHERE id = ?').get(otro) as { ambito_id: number; tipo: string };
    const set: Record<string, unknown> = {};
    for (const k of ['importe', 'fecha', 'realizado'] as const) if (k in cambios) set[k] = cambios[k];
    // Cada gemelo va al mes que le toca por su fecha en su ámbito
    if (typeof cambios.fecha === 'string' && cambios.fecha) set.mes_id = mesPorFecha(o.ambito_id, cambios.fecha);
    else if ('mes_id' in cambios) set.mes_id = mesEquivalente(o.ambito_id, Number(cambios.mes_id));
    // El gasto del Hogar pagado por mí lleva el concepto y la categoría del de Personal
    if (otro !== g.raiz && o.tipo === 'gasto' && id === g.raiz) {
      if ('concepto' in cambios) set.concepto = cambios.concepto;
      // Si el Hogar no tiene esa categoría, el gasto del Hogar conserva la suya
      if ('categoria_id' in cambios) {
        const eq = categoriaEquivalente(o.ambito_id, cambios.categoria_id as number | null);
        if (eq !== undefined) set.categoria_id = eq;
      }
    }
    const ks = Object.keys(set);
    if (ks.length) db.prepare(`UPDATE movimientos SET ${ks.map(k => `${k} = ?`).join(', ')} WHERE id = ?`).run(...ks.map(k => set[k] as never), otro);
  }
}

/** La categoría con el mismo nombre en otro ámbito; undefined si allí no existe (no se crea) */
function categoriaEquivalente(ambitoId: number, categoriaId: number | null): number | null | undefined {
  if (categoriaId == null) return null;
  const c = getDb().prepare('SELECT nombre FROM categorias WHERE id = ?').get(categoriaId) as { nombre: string } | undefined;
  return c ? buscarCategoria(ambitoId, c.nombre) : null;
}

/** Mensaje de error si algún movimiento enlazado con este está en un mes bloqueado (con mesNuevo: o si lo estaría el mes al que pasa) */
export function bloqueoEnlace(id: number, mesNuevo?: number): string | null {
  const g = grupoEnlace(id);
  if (!g) return null;
  const db = getDb();
  for (const otro of [g.raiz, ...g.gemelos].filter(x => x !== id)) {
    const o = db.prepare(`SELECT m.bloqueado, m.anio, m.mes, am.tipo AS ambito, mv.ambito_id FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
      JOIN ambitos am ON am.id = mv.ambito_id WHERE mv.id = ?`).get(otro) as { bloqueado: number; anio: number; mes: number; ambito: string; ambito_id: number };
    const donde = o.ambito === 'hogar' ? 'el Hogar' : 'Personal';
    if (o.bloqueado) return `Está enlazado con ${donde}, y allí ${getNombreMes(o.mes, o.anio)} está bloqueado`;
    if (mesNuevo != null) {
      const n = db.prepare('SELECT anio, mes FROM meses WHERE id = ?').get(mesNuevo) as { anio: number; mes: number };
      const b = db.prepare('SELECT bloqueado FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(o.ambito_id, n.anio, n.mes) as { bloqueado: number } | undefined;
      if (b?.bloqueado) return `Está enlazado con ${donde}, y allí ${getNombreMes(n.mes, n.anio)} está bloqueado`;
    }
  }
  return null;
}

/** Quién puede enlazar con el Hogar: un miembro con permiso de editar. Devuelve el miembro o el motivo */
export function miembroQueEnlaza(userId: number): Miembro | string {
  if (!isHogarActivated()) return 'El Hogar no está activado';
  const m = getMiembroHogar(userId);
  if (!m) return 'No eres miembro del Hogar';
  if (m.rol !== 'editar') return 'Con permiso de solo ver en el Hogar no puedes enlazar movimientos';
  return m;
}

/**
 * Enlaza un gasto de Personal con el Hogar (o lo vuelve a enlazar con otro tipo): crea sus gemelos en el mes del Hogar con el mismo año y número.
 * Devuelve un mensaje de error, o null si se ha hecho.
 */
export function enlazarConHogar(userId: number, personalId: number, tipo: TipoEnlace,
  /** Pagado por mí: la categoría del Hogar, si no se quiere (o no existe allí) la del mismo nombre */
  categoriaHogar?: string | null): string | null {
  const miembro = miembroQueEnlaza(userId);
  if (typeof miembro === 'string') return miembro;
  const db = getDb();
  const amb = idAmbito({ userId });
  const p = db.prepare(`SELECT mv.*, m.anio, m.mes FROM movimientos mv JOIN meses m ON m.id = mv.mes_id WHERE mv.id = ? AND mv.ambito_id = ? AND mv.tipo = 'gasto'`)
    .get(personalId, amb) as (DatosMovimiento & { id: number; anio: number; mes: number; enlace_tipo: string | null }) | undefined;
  if (!p) return 'Gasto no encontrado';
  const hogar = idAmbito(HOGAR);
  const mesHogar = mesEquivalente(hogar, p.mes_id);
  if (isMesBloqueado(mesHogar, HOGAR)) return `${getNombreMes(p.mes, p.anio)} está bloqueado en el Hogar`;
  let catHogar: number | null = null;
  if (tipo === 'pagado_por_mi') {
    if (categoriaHogar?.trim()) {
      const id = buscarCategoria(hogar, categoriaHogar);
      if (id == null) return new CategoriaDesconocidaError(categoriaHogar.trim(), nombresCategorias(hogar), `El Hogar no tiene la categoría «${categoriaHogar.trim()}»`).message;
      catHogar = id;
    } else {
      const eq = categoriaEquivalente(hogar, p.categoria_id ?? null);
      if (eq === undefined) {
        const nombre = (db.prepare('SELECT nombre FROM categorias WHERE id = ?').get(p.categoria_id) as { nombre: string }).nombre;
        return new CategoriaDesconocidaError(nombre, nombresCategorias(hogar), `El Hogar no tiene la categoría «${nombre}»: elige una del Hogar`).message;
      }
      catHogar = eq;
    }
  }
  return db.transaction(() => {
    const g = grupoEnlace(personalId);
    if (g) for (const x of g.gemelos) db.prepare('DELETE FROM movimientos WHERE id = ?').run(x);
    const comun = { mes_id: mesHogar, importe: p.importe, fecha: p.fecha, realizado: p.realizado, enlace_id: personalId, enlace_tipo: tipo, origen: 'enlace' };
    const aportacion = (cuenta: number | null) => insertarMovimiento(hogar, {
      ...comun, tipo: 'ingreso', concepto: miembro.nombre_visible, cuenta_id: cuenta, miembro_id: miembro.id,
    });
    let primero: number;
    if (tipo === 'aportacion') {
      primero = aportacion(getCuentaPrincipal(HOGAR)?.id ?? null);
    } else {
      // Pagado por mí: el gasto es del Hogar, pero el dinero no sale de ninguna de sus cuentas (y la aportación tampoco entra en ellas)
      primero = insertarMovimiento(hogar, { ...comun, tipo: 'gasto', concepto: p.concepto, categoria_id: catHogar, cuenta_id: null });
      aportacion(null);
    }
    db.prepare('UPDATE movimientos SET enlace_id = ?, enlace_tipo = ? WHERE id = ?').run(primero, tipo, personalId);
    return null;
  })();
}

/** Quita el enlace de un gasto de Personal: sus gemelos del Hogar se borran */
export function desenlazarDeHogar(userId: number, personalId: number): void {
  const db = getDb();
  const amb = idAmbito({ userId });
  if (!db.prepare('SELECT 1 FROM movimientos WHERE id = ? AND ambito_id = ?').get(personalId, amb)) return;
  db.transaction(() => {
    const g = grupoEnlace(personalId);
    if (g) for (const x of g.gemelos) db.prepare('DELETE FROM movimientos WHERE id = ?').run(x);
    db.prepare('UPDATE movimientos SET enlace_id = NULL, enlace_tipo = NULL WHERE id = ?').run(personalId);
  })();
}

// ── Meses ───────────────────────────────────────────────────────────────────

type MesFila = { id: number; anio: number; mes: number; bloqueado: number; autobloqueado: number; cierre: number };
const SELECT_MES = 'SELECT id, anio, mes, bloqueado, autobloqueado, cierre FROM meses';

function autoLockMes<T extends MesFila>(db: Database.Database, m: T): T {
  if (!m.bloqueado && !m.autobloqueado && esMesVencido(m.mes, m.anio)) {
    db.prepare('UPDATE meses SET bloqueado = 1, autobloqueado = 1 WHERE id = ?').run(m.id);
    return { ...m, bloqueado: 1, autobloqueado: 1 };
  }
  return m;
}
function mesesDe(a: Ambito): MesFila[] {
  const db = getDb();
  return (db.prepare(`${SELECT_MES} WHERE ambito_id = ? ORDER BY anio DESC, mes DESC`).all(idAmbito(a)) as MesFila[]).map(m => autoLockMes(db, m));
}
function mesDe(a: Ambito, mes: number, anio: number): MesFila | undefined {
  const db = getDb();
  const m = db.prepare(`${SELECT_MES} WHERE ambito_id = ? AND anio = ? AND mes = ?`).get(idAmbito(a), anio, mes) as MesFila | undefined;
  return m ? autoLockMes(db, m) : undefined;
}
/** id del mes del ámbito; si no existe, lo crea (un mes pasado creado ahora nace desbloqueado y no se autobloquea) */
export function idMes(a: Ambito, mes: number, anio: number): number {
  const db = getDb();
  const amb = idAmbito(a);
  db.prepare('INSERT OR IGNORE INTO meses (ambito_id, anio, mes, autobloqueado) VALUES (?, ?, ?, ?)').run(amb, anio, mes, esMesVencido(mes, anio) ? 1 : 0);
  return (db.prepare('SELECT id FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(amb, anio, mes) as { id: number }).id;
}
const conNombre = (m: MesFila): Mes => ({ ...m, nombre: getNombreMes(m.mes, m.anio) });

export function getMeses(): Mes[] {
  return mesesDe(HOGAR).map(conNombre);
}
export function getMes(mes: number, anio: number): Mes | undefined {
  const m = mesDe(HOGAR, mes, anio);
  return m ? conNombre(m) : undefined;
}
/** El mes del Hogar; si no existe lo crea vacío (solo entran los Registros de luz y agua ya apuntados con cobro en él) */
export function getOrCreateMes(mes: number, anio: number): Mes {
  const nuevo = !getMes(mes, anio);
  idMes(HOGAR, mes, anio);
  if (nuevo) vincularRegistrosPendientesMes(mes, anio);
  return getMes(mes, anio)!;
}
export function setMesBloqueado(mesId: number, bloqueado: boolean): void {
  // Desbloquear a mano reabre el cierre y borra la conciliación guardada: hay que volver a conciliarlo
  getDb().prepare(`UPDATE meses SET bloqueado = ?, autobloqueado = 1${bloqueado ? '' : ', cierre = 0, conciliacion = NULL'} WHERE id = ?`).run(bloqueado ? 1 : 0, mesId);
}

// ── Cierre del mes y «Saldo del mes anterior» (Hogar y Personal) ─────────────

export interface CuentaMes {
  mes_id: number; mes: number; anio: number; nombre: string; bloqueado: boolean;
  /** Lo que se dejó en cuenta al cerrar el mes anterior (0 si no se decidió o no aplica) */
  saldoAnterior: number;
  /** Saldo anterior + ingresos − gastos − ahorro neto */
  queda: number;
  /** Ya se decidió qué hacer con lo que queda */
  cerrado: boolean;
  /** El mes es posterior al estreno del cierre: se pregunta por él */
  aplica: boolean;
}

const claveMes = (mes: number, anio: number) => anio * 12 + (mes - 1);

/** Cuenta de cada mes, en orden: el saldo arrastrado encadena los meses cerrados */
export function getCuentaMeses(a: Ambito = HOGAR): Map<number, CuentaMes> {
  const db = getDb();
  const desde = Number((db.prepare("SELECT value FROM app_settings WHERE key = 'cierre_desde'").get() as { value: string } | undefined)?.value ?? 0);
  const amb = idAmbito(a);
  const estado = new Map((db.prepare('SELECT id, bloqueado, cierre FROM meses WHERE ambito_id = ?').all(amb) as { id: number; bloqueado: number; cierre: number }[]).map(m => [m.id, m]));
  const out = new Map<number, CuentaMes>();
  let prev: (CuentaMes & { clave: number }) | null = null;
  for (const t of totalesPorMes(db, amb)) {
    const e = estado.get(t.mes_id)!;
    const clave = claveMes(t.mes, t.anio);
    const aplica = clave >= desde;
    const saldoAnterior: number = aplica && prev && prev.clave === clave - 1 && prev.aplica && prev.cerrado ? prev.queda : 0;
    const neto = t.ingresos - t.gastos - t.ahorro;
    const c: CuentaMes = { mes_id: t.mes_id, mes: t.mes, anio: t.anio, nombre: a ? '' : getNombreMes(t.mes, t.anio), bloqueado: !!e.bloqueado,
      saldoAnterior, queda: Math.round((saldoAnterior + neto) * 100) / 100, cerrado: !!e.cierre, aplica };
    out.set(t.mes_id, c);
    prev = { ...c, clave };
  }
  return out;
}

/**
 * Mes anterior bloqueado sin decidir qué hacer con lo que quedó en cuenta.
 * Si no quedó nada, se da por cerrado sin preguntar.
 */
export function getCierrePendiente(mes: number, anio: number, a: Ambito = HOGAR): CuentaMes | null {
  const clave = claveMes(mes, anio) - 1;
  const prev = [...getCuentaMeses(a).values()].find(c => claveMes(c.mes, c.anio) === clave);
  if (!prev || !prev.aplica || prev.cerrado || !prev.bloqueado) return null;
  if (Math.abs(prev.queda) < 0.005) {
    getDb().prepare('UPDATE meses SET cierre = 1 WHERE id = ?').run(prev.mes_id);
    return null;
  }
  return prev;
}

/**
 * Cierra el mes: opcionalmente reparte el sobrante entre una o varias huchas (o retira de
 * ellas para cubrir el déficit) y lo que quede pasa al mes siguiente. También lo bloquea.
 */
export function cerrarMes(mesId: number, repartos: { hucha_id: number; importe: number }[], a: Ambito = HOGAR): { ok: true } | { error: string } {
  const db = getDb();
  return db.transaction(() => {
    const c = getCuentaMeses(a).get(mesId);
    if (!c) return { error: 'Mes no encontrado' };
    if (repartos.length) {
      if (Math.abs(c.queda) < 0.005) return { error: 'No queda nada en cuenta' };
      const vistos = new Set<number>();
      const lineas: { h: Hucha; importe: number }[] = [];
      for (const r of repartos) {
        const h = getHucha(r.hucha_id, a);
        if (!h) return { error: 'Hucha no encontrada' };
        if (vistos.has(h.id)) return { error: `«${h.nombre}» está repetida` };
        vistos.add(h.id);
        const importe = Math.round(r.importe * 100) / 100;
        if (!(importe > 0)) return { error: 'Cada importe debe ser mayor que 0' };
        if (c.queda < 0 && importe > h.saldo + 0.005) return { error: `«${h.nombre}» solo tiene ${h.saldo.toFixed(2).replace('.', ',')} €` };
        lineas.push({ h, importe });
      }
      const suma = lineas.reduce((t, l) => t + l.importe, 0);
      if (c.queda > 0 && suma > c.queda + 0.005) return { error: `Solo quedan ${c.queda.toFixed(2).replace('.', ',')} € en cuenta` };
      if (c.queda < 0 && suma > -c.queda + 0.005) return { error: 'No hace falta retirar más que el déficit' };
      const { mes: mesHoy, anio: anioHoy } = getMesActual();
      const esActual = c.mes === mesHoy && c.anio === anioHoy;
      const ultimo = new Date(c.anio, c.mes, 0).getDate();
      const dia = esActual ? new Date().getDate() : ultimo;
      const fecha = `${c.anio}-${String(c.mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
      for (const { h, importe } of lineas) {
        createMovimiento(mesId, {
          hucha_id: h.id, fecha, importe: c.queda > 0 ? importe : -importe,
          comentario: c.queda > 0 ? 'Sobrante del mes' : 'Para cubrir el déficit del mes',
        }, a);
      }
    }
    db.prepare('UPDATE meses SET cierre = 1, bloqueado = 1, autobloqueado = 1 WHERE id = ?').run(mesId);
    return { ok: true as const };
  })();
}

export function isMesBloqueado(mesId: number, a: Ambito = HOGAR): boolean {
  const row = getDb().prepare('SELECT bloqueado FROM meses WHERE id = ? AND ambito_id = ?').get(mesId, idAmbito(a)) as { bloqueado: number } | undefined;
  return !!row?.bloqueado;
}

/** El mes existe en el ámbito */
export function mesDelAmbito(mesId: number, a: Ambito = HOGAR): { id: number; mes: number; anio: number } | undefined {
  return getDb().prepare('SELECT id, mes, anio FROM meses WHERE id = ? AND ambito_id = ?').get(mesId, idAmbito(a)) as { id: number; mes: number; anio: number } | undefined;
}

// ── Hogar: gastos e ingresos del Mes ─────────────────────────────────────────

const SELECT_GASTO = `SELECT mv.id, mv.mes_id, mv.concepto AS gasto, mv.fecha, c.nombre AS categoria, cu.nombre AS banco, mv.importe, mv.comentario,
    mv.realizado AS cobrado, mv.registro_tipo, mv.registro_id, mv.importe_previsto, mv.categoria_id, mv.cuenta_id, mv.enlace_id, mv.enlace_tipo
  FROM movimientos mv LEFT JOIN categorias c ON c.id = mv.categoria_id LEFT JOIN cuentas cu ON cu.id = mv.cuenta_id
  WHERE mv.tipo = 'gasto'`;
const SELECT_INGRESO = `SELECT mv.id, mv.mes_id, mv.concepto AS inquilino, mv.importe AS aportacion, mv.comentario, mv.fecha, cu.nombre AS banco,
    mv.cuenta_id, mv.miembro_id, mv.enlace_id, mv.enlace_tipo
  FROM movimientos mv LEFT JOIN cuentas cu ON cu.id = mv.cuenta_id
  WHERE mv.tipo = 'ingreso'`;

export function getMesIdDeGasto(id: number): number | undefined {
  const row = getDb().prepare("SELECT mes_id FROM movimientos WHERE id = ? AND tipo = 'gasto' AND ambito_id = ?").get(id, idAmbito(HOGAR)) as { mes_id: number } | undefined;
  return row?.mes_id;
}
export function getMesIdDeIngreso(id: number): number | undefined {
  const row = getDb().prepare("SELECT mes_id FROM movimientos WHERE id = ? AND tipo = 'ingreso' AND ambito_id = ?").get(id, idAmbito(HOGAR)) as { mes_id: number } | undefined;
  return row?.mes_id;
}

export function getGastos(mesId: number): Gasto[] {
  return getDb().prepare(`${SELECT_GASTO} AND mv.mes_id = ? AND mv.ambito_id = ? ORDER BY mv.fecha ASC, mv.id ASC`).all(mesId, idAmbito(HOGAR)) as Gasto[];
}
export function getGasto(id: number): Gasto | undefined {
  return getDb().prepare(`${SELECT_GASTO} AND mv.id = ? AND mv.ambito_id = ?`).get(id, idAmbito(HOGAR)) as Gasto | undefined;
}
/** Los préstamos de los meses antiguos se migraron como gastos */
export function getPrestamos(mesId: number): Prestamo[] {
  void mesId;
  return [];
}
export function getIngresos(mesId: number): Ingreso[] {
  return getDb().prepare(`${SELECT_INGRESO} AND mv.mes_id = ? AND mv.ambito_id = ? ORDER BY mv.id ASC`).all(mesId, idAmbito(HOGAR)) as Ingreso[];
}
export function getIngreso(id: number): Ingreso | undefined {
  return getDb().prepare(`${SELECT_INGRESO} AND mv.id = ? AND mv.ambito_id = ?`).get(id, idAmbito(HOGAR)) as Ingreso | undefined;
}

export interface DatosGastoHogar { gasto: string; fecha: string | null; categoria: string | null; banco: string | null; importe: number; comentario: string | null }
export function createGasto(mesId: number, d: DatosGastoHogar & { cobrado?: boolean; registro_tipo?: string | null; registro_id?: number | null; importe_previsto?: number | null; origen?: string }): number {
  const amb = idAmbito(HOGAR);
  return insertarMovimiento(amb, {
    mes_id: mesId, tipo: 'gasto', concepto: d.gasto, importe: d.importe, fecha: d.fecha, cuenta_id: cuentaPorNombre(amb, d.banco),
    categoria_id: categoriaPorNombre(amb, d.categoria), comentario: d.comentario, realizado: !!d.cobrado,
    registro_tipo: d.registro_tipo, registro_id: d.registro_id, importe_previsto: d.importe_previsto, origen: d.origen,
  });
}
/** Una línea vinculada a un Registro toma el importe de él: aquí no se cambia */
export function updateGasto(id: number, d: DatosGastoHogar): boolean {
  const amb = idAmbito(HOGAR);
  const vinculado = getGasto(id)?.registro_id != null;
  return actualizarMovimiento(amb, id, {
    concepto: d.gasto, fecha: d.fecha || null, categoria_id: categoriaPorNombre(amb, d.categoria), cuenta_id: cuentaPorNombre(amb, d.banco),
    importe: vinculado ? undefined : d.importe, comentario: d.comentario,
  });
}
export function setGastoCobrado(id: number, cobrado: boolean): void {
  actualizarMovimiento(idAmbito(HOGAR), id, { realizado: cobrado });
}
export function deleteGasto(id: number): void {
  borrarMovimiento(idAmbito(HOGAR), id);
}

export interface DatosIngresoHogar { inquilino: string; aportacion: number; comentario: string | null; fecha: string | null; banco: string | null }
/** Sin cuenta, una aportación entra en la principal (como hasta ahora) */
function cuentaIngresoHogar(amb: number, banco: string | null): number | null {
  return cuentaPorNombre(amb, banco)
    ?? (getDb().prepare('SELECT id FROM cuentas WHERE ambito_id = ? AND principal = 1').get(amb) as { id: number } | undefined)?.id ?? null;
}
export function createIngreso(mesId: number, d: DatosIngresoHogar & { origen?: string }): number {
  const amb = idAmbito(HOGAR);
  return insertarMovimiento(amb, {
    mes_id: mesId, tipo: 'ingreso', concepto: d.inquilino, importe: d.aportacion, fecha: d.fecha, comentario: d.comentario,
    cuenta_id: cuentaIngresoHogar(amb, d.banco), miembro_id: miembroDeConcepto(amb, d.inquilino), origen: d.origen,
  });
}
export function updateIngreso(id: number, d: DatosIngresoHogar): boolean {
  const amb = idAmbito(HOGAR);
  return actualizarMovimiento(amb, id, {
    concepto: d.inquilino, importe: d.aportacion, comentario: d.comentario, fecha: d.fecha || null,
    cuenta_id: cuentaIngresoHogar(amb, d.banco), miembro_id: miembroDeConcepto(amb, d.inquilino),
  });
}
export function deleteIngreso(id: number): void {
  borrarMovimiento(idAmbito(HOGAR), id);
}

// ── Categorías de Hogar (y cuentas y compañías con la forma antigua) ─────────

export function getCategorias(tipo: 'gasto' | 'prestamo' | 'luz' | 'agua'): Categoria[] {
  const db = getDb();
  if (tipo === 'prestamo') {
    // Las cuentas del Hogar, con la forma de las antiguas categorías «prestamo»
    return db.prepare(`SELECT id, 'prestamo' AS tipo, nombre, color, icono, principal FROM cuentas WHERE ambito_id = ? ORDER BY principal DESC, orden, nombre`)
      .all(idAmbito(HOGAR)) as Categoria[];
  }
  if (tipo === 'luz' || tipo === 'agua') {
    // Compañías de suministro: siguen en la tabla antigua (no son categorías de gasto)
    return db.prepare('SELECT id, tipo, nombre, color, icono FROM hogar_categorias_v1 WHERE tipo = ? ORDER BY nombre COLLATE NOCASE').all(tipo) as Categoria[];
  }
  return getCategoriasAmbito(HOGAR).map(c => ({ ...c, tipo: 'gasto' as const }));
}

/** Categorías de gasto de un ámbito, agrupadas: por el orden del grupo (sin grupo, al final) y por nombre */
export function getCategoriasAmbito(a: Ambito): (PersonalCategoria & { sistema: RegistroTipo | null })[] {
  return getDb().prepare(`
    SELECT c.id, c.nombre, c.color, c.icono, c.grupo_id, c.oculta, c.transferencia, c.ignorar, c.sistema, g.nombre AS grupo
    FROM categorias c LEFT JOIN grupos g ON g.id = c.grupo_id
    WHERE c.ambito_id = ? ORDER BY g.orden IS NULL, g.orden, g.id, c.nombre COLLATE NOCASE, c.id`).all(idAmbito(a)) as (PersonalCategoria & { sistema: RegistroTipo | null })[];
}

// ── Previsto (plan): fijos y recurrentes ─────────────────────────────────────

const SELECT_PLAN = `SELECT p.*, c.nombre AS categoria, cu.nombre AS banco
  FROM plan p LEFT JOIN categorias c ON c.id = p.categoria_id LEFT JOIN cuentas cu ON cu.id = p.cuenta_id`;
type FilaPlan = { id: number; tipo: string; concepto: string; importe: number; periodicidad: string; meses: string | null; dia_cobro: string | null;
  fin: string | null; aparte: number; registro_tipo: RegistroTipo | null; comentario: string | null; categoria: string | null; banco: string | null; created_at: string };

/** Quita del Previsto lo que ya venció */
function borrarFijosVencidos(amb: number): void {
  getDb().prepare("DELETE FROM plan WHERE ambito_id = ? AND clase = 'fijo' AND fin IS NOT NULL AND substr(fin, 1, 10) < ?").run(amb, todayIso());
}

export function getFijos(tipo: 'gasto' | 'prestamo' | 'ingreso'): Fijo[] {
  const amb = idAmbito(HOGAR);
  borrarFijosVencidos(amb);
  if (tipo === 'prestamo') return [];
  return (getDb().prepare(`${SELECT_PLAN} WHERE p.ambito_id = ? AND p.clase = 'fijo' AND p.tipo = ? ORDER BY p.id ASC`).all(amb, tipo) as FilaPlan[])
    .map(p => ({ id: p.id, tipo, gasto: p.concepto, categoria: p.categoria, banco: p.banco, importe: p.importe, cobro: p.dia_cobro,
      vencimiento: p.fin, comentario: p.comentario, registro_tipo: p.registro_tipo }));
}

/** El Registro (luz o agua) que completará la línea lo decide su categoría del sistema */
export function createFijo(tipo: 'gasto' | 'prestamo' | 'ingreso', gasto: string, categoria: string | null, banco: string | null, importe: number, comentario: string | null, cobro: string | null, vencimiento: string | null): Fijo {
  const amb = idAmbito(HOGAR);
  const t = tipo === 'ingreso' ? 'ingreso' : 'gasto';
  const id = Number(getDb().prepare(`INSERT INTO plan (ambito_id, tipo, clase, concepto, importe, dia_cobro, fin, cuenta_id, categoria_id, comentario, registro_tipo)
    VALUES (?, ?, 'fijo', ?, ?, ?, ?, ?, ?, ?, ?)`).run(amb, t, gasto, importe, cobro, vencimiento, cuentaPorNombre(amb, banco),
    t === 'gasto' ? categoriaPorNombre(amb, categoria) : null, comentario, t === 'gasto' ? registroDeCategoria(categoria) : null).lastInsertRowid);
  return getFijos(t).find(f => f.id === id)!;
}

export function updateFijo(id: number, gasto: string, categoria: string | null, banco: string | null, importe: number, comentario: string | null, cobro: string | null, vencimiento: string | null) {
  const amb = idAmbito(HOGAR);
  getDb().prepare(`UPDATE plan SET concepto = ?, categoria_id = CASE WHEN tipo = 'gasto' THEN ? END, cuenta_id = ?, importe = ?, comentario = ?, dia_cobro = ?, fin = ?,
      registro_tipo = CASE WHEN tipo = 'gasto' THEN ? END WHERE id = ? AND ambito_id = ? AND clase = 'fijo'`)
    .run(gasto, categoriaPorNombre(amb, categoria), cuentaPorNombre(amb, banco), importe, comentario, cobro, vencimiento, registroDeCategoria(categoria), id, amb);
}

export function deleteFijo(id: number) {
  getDb().prepare("DELETE FROM plan WHERE id = ? AND ambito_id = ? AND clase = 'fijo'").run(id, idAmbito(HOGAR));
}

/** Borra el mes de Hogar con todos sus movimientos */
export function deleteMes(mesId: number): void {
  const db = getDb();
  db.transaction(() => {
    db.prepare('DELETE FROM movimientos WHERE mes_id = ? AND ambito_id = ?').run(mesId, idAmbito(HOGAR));
    db.prepare('DELETE FROM meses WHERE id = ? AND ambito_id = ?').run(mesId, idAmbito(HOGAR));
  })();
}

export interface MesBalance {
  id: number;
  nombre: string;
  mes: number;
  anio: number;
  totalIngresos: number;
  totalGastos: number;
  totalPrestamos: number;
  /** Aportado − retirado de las huchas en el mes */
  ahorroNeto: number;
  /** Total en huchas a fin de mes: saldos iniciales + movimientos hechos hasta ese mes */
  saldoHuchas: number;
  /** Ingresos − gastos − préstamos (sin contar el ahorro) */
  balance: number;
  /** Lo que se dejó en cuenta al cerrar el mes anterior */
  saldoAnterior: number;
}

/** Lo que hay en las cuentas de ahorro (huchas) a fin de cada mes, contando solo lo hecho */
function saldoHuchasHasta(amb: number): (anio: number, mes: number) => number {
  const db = getDb();
  const ahorro = cuentasDeAmbito(db, amb).filter(c => c.tipo === 'ahorro');
  const movs = movimientosPorCuenta(db, amb, ahorro);
  const inicial = ahorro.reduce((t, c) => t + c.saldo_inicial, 0);
  const lista = [...movs.values()].flat().filter(m => m.realizado);
  return (anio, mes) => Math.round((inicial + lista.filter(m => m.anio * 12 + m.mes <= anio * 12 + mes).reduce((t, m) => t + m.importe, 0)) * 100) / 100;
}

export function getBalanceHistory(limit = 6): MesBalance[] {
  const amb = idAmbito(HOGAR);
  const totales = totalesPorMes(getDb(), amb).slice(-limit);
  const saldoHuchas = saldoHuchasHasta(amb);
  const cuenta = getCuentaMeses();
  return totales.map(t => ({
    id: t.mes_id, nombre: getNombreMes(t.mes, t.anio), mes: t.mes, anio: t.anio,
    totalIngresos: t.ingresos, totalGastos: t.gastos, totalPrestamos: 0, ahorroNeto: t.ahorro, saldoHuchas: saldoHuchas(t.anio, t.mes),
    balance: t.ingresos - t.gastos, saldoAnterior: cuenta.get(t.mes_id)?.saldoAnterior ?? 0,
  }));
}

export interface GastoCatTotal {
  categoria: string;
  total: number;
  color: string;
}

const SIN_CATEGORIA = 'Sin categoría';

export function getGastosPorCategoria(mesId: number): GastoCatTotal[] {
  const rows = getDb().prepare(`
    SELECT COALESCE(c.nombre, '${SIN_CATEGORIA}') AS categoria, c.color, SUM(mv.importe) AS total
    FROM movimientos mv LEFT JOIN categorias c ON c.id = mv.categoria_id
    WHERE mv.mes_id = ? AND mv.ambito_id = ? AND mv.tipo = 'gasto'
    GROUP BY mv.categoria_id ORDER BY total DESC
  `).all(mesId, idAmbito(HOGAR)) as Array<{ categoria: string; color: string | null; total: number }>;
  const PALETTE = ['#6366f1','#0ea5e9','#10b981','#f97316','#f59e0b','#ec4899','#8b5cf6','#06b6d4'];
  const fuera = categoriasFueraDeInformes(null);
  return rows.filter(r => !fuera.has(r.categoria)).map((r, i) => ({ categoria: r.categoria, total: r.total, color: r.color ?? PALETTE[i % PALETTE.length] }));
}

export interface CategoriaStats {
  categoria: string;
  color: string;
  icono?: string | null;
  totalesPorMes: number[];
  total: number;
  promedio: number;
  /** Grupo de la categoría (null = sin grupo) */
  grupo_id?: number | null;
}

export interface EstadisticasData {
  mesesLabels: string[];
  categorias: CategoriaStats[];
  /** Grupos de categorías del ámbito, para ver el gasto por grupo */
  grupos?: { id: number; nombre: string; color: string; icono: string | null }[];
  /** YYYY-MM de cada columna de mesesLabels */
  mesesKeys?: string[];
  /** Todos los meses con datos (YYYY-MM, ascendente), para los filtros */
  disponibles?: string[];
  /** Todas las categorías del ámbito, para los filtros */
  categoriasDisponibles?: { nombre: string; color: string; icono?: string | null }[];
}

export interface EstadisticasFiltro {
  /** YYYY-MM */
  desde?: string;
  /** YYYY-MM */
  hasta?: string;
  categorias?: string[];
  /** Últimos N meses cuando no se indica rango */
  limit?: number;
}

const MESES_NOMBRES_ES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
const ymKey = (anio: number, mes: number) => `${anio}-${String(mes).padStart(2, '0')}`;
const ymNum = (ym: string) => { const [y, m] = ym.split('-').map(Number); return y * 100 + m; };

function filtrarMeses<T extends { anio: number; mes: number }>(mesesAsc: T[], f: EstadisticasFiltro): T[] {
  const d = f.desde ? ymNum(f.desde) : null;
  const h = f.hasta ? ymNum(f.hasta) : null;
  if (d !== null || h !== null) {
    return mesesAsc.filter(m => { const k = m.anio * 100 + m.mes; return (d === null || k >= d) && (h === null || k <= h); });
  }
  return f.limit ? mesesAsc.slice(-f.limit) : mesesAsc;
}

function construirEstadisticas<T extends { anio: number; mes: number }>(
  mesesAsc: T[],
  meses: T[],
  label: (m: T) => string,
  rows: Array<{ anio: number; mes: number; categoria: string; total: number }>,
  cats: Array<{ nombre: string; color: string; icono?: string | null; grupo_id?: number | null }>,
  palette: string[],
  f: EstadisticasFiltro,
  excluir: Set<string> = new Set(),
  grupos: EstadisticasData['grupos'] = [],
): EstadisticasData {
  // Las categorías tratadas como transferencia o ignoradas no cuentan
  cats = cats.filter(c => !excluir.has(c.nombre));
  rows = rows.filter(r => !excluir.has(r.categoria));
  const colorMap = Object.fromEntries(cats.map(c => [c.nombre, c.color]));
  const iconoMap = Object.fromEntries(cats.map(c => [c.nombre, c.icono ?? null]));
  const grupoMap = Object.fromEntries(cats.map(c => [c.nombre, c.grupo_id ?? null]));
  const catNames = [...new Set([...cats.map(c => c.nombre), ...rows.map(r => r.categoria)])];
  const colorDe = (cat: string, i: number) => colorMap[cat] ?? palette[i % palette.length];
  const seleccion = f.categorias?.length ? new Set(f.categorias) : null;

  const categorias: CategoriaStats[] = catNames
    .map((cat, i) => {
      const totalesPorMes = meses.map(m => rows.find(r => r.anio === m.anio && r.mes === m.mes && r.categoria === cat)?.total ?? 0);
      const total = totalesPorMes.reduce((s, v) => s + v, 0);
      return { categoria: cat, color: colorDe(cat, i), icono: iconoMap[cat] ?? null, grupo_id: grupoMap[cat] ?? null, totalesPorMes, total, promedio: meses.length > 0 ? total / meses.length : 0 };
    })
    .filter(c => c.total > 0 && (!seleccion || seleccion.has(c.categoria)))
    .sort((a, b) => b.total - a.total);

  const hayMesesSinCategoria = rows.some(r => r.categoria === SIN_CATEGORIA);
  return {
    mesesLabels: meses.map(label),
    mesesKeys: meses.map(m => ymKey(m.anio, m.mes)),
    categorias,
    grupos,
    disponibles: mesesAsc.map(m => ymKey(m.anio, m.mes)),
    categoriasDisponibles: [
      ...cats.map((c, i) => ({ nombre: c.nombre, color: colorDe(c.nombre, i), icono: c.icono ?? null })),
      ...(hayMesesSinCategoria && !colorMap[SIN_CATEGORIA] ? [{ nombre: SIN_CATEGORIA, color: '#94a3b8' }] : []),
    ],
  };
}

function estadisticasDe(a: Ambito, f: EstadisticasFiltro, label: (m: { anio: number; mes: number }) => string, palette: string[]): EstadisticasData {
  const db = getDb();
  const amb = idAmbito(a);
  const mesesAsc = db.prepare('SELECT id, anio, mes FROM meses WHERE ambito_id = ? ORDER BY anio ASC, mes ASC').all(amb) as Array<{ id: number; anio: number; mes: number }>;
  const meses = filtrarMeses(mesesAsc, f);
  const cats = db.prepare('SELECT nombre, color, icono, grupo_id FROM categorias WHERE ambito_id = ? ORDER BY nombre').all(amb) as Array<{ nombre: string; color: string; icono: string | null; grupo_id: number | null }>;
  const grupos = db.prepare('SELECT id, nombre, color, icono FROM grupos WHERE ambito_id = ? ORDER BY orden, id').all(amb) as NonNullable<EstadisticasData['grupos']>;
  let rows: Array<{ anio: number; mes: number; categoria: string; total: number }> = [];
  if (meses.length) {
    rows = db.prepare(`
      SELECT m.anio, m.mes, COALESCE(c.nombre, '${SIN_CATEGORIA}') AS categoria, SUM(mv.importe) AS total
      FROM movimientos mv JOIN meses m ON m.id = mv.mes_id LEFT JOIN categorias c ON c.id = mv.categoria_id
      WHERE mv.ambito_id = ? AND mv.tipo = 'gasto' AND mv.mes_id IN (${meses.map(() => '?').join(',')})
      GROUP BY mv.mes_id, mv.categoria_id
    `).all(amb, ...meses.map(m => m.id)) as Array<{ anio: number; mes: number; categoria: string; total: number }>;
  }
  return construirEstadisticas(mesesAsc, meses, label, rows, cats, palette, f, categoriasFueraDeInformes(a), grupos);
}

export function getEstadisticasGastos(filtro: EstadisticasFiltro | number = 12): EstadisticasData {
  const f: EstadisticasFiltro = typeof filtro === 'number' ? { limit: filtro } : filtro;
  return estadisticasDe(HOGAR, f, m => getNombreMes(m.mes, m.anio), ['#6366f1','#0ea5e9','#10b981','#f97316','#f59e0b','#ec4899','#8b5cf6','#06b6d4']);
}

export function getPersonalEstadisticas(userId: number, filtro: EstadisticasFiltro | number = 12): EstadisticasData {
  const f: EstadisticasFiltro = typeof filtro === 'number' ? { limit: filtro } : filtro;
  return estadisticasDe({ userId }, f, m => `${MESES_NOMBRES_ES[m.mes - 1]} ${m.anio}`, ['#f97316','#10b981','#8b5cf6','#0ea5e9','#f59e0b','#ec4899','#6366f1','#06b6d4']);
}

export function getRegistroLuz(): RegistroLuz[] {
  const db = getDb();
  return conVinculo('luz', db.prepare('SELECT * FROM registro_luz ORDER BY anio DESC, fecha_lectura_inicio ASC NULLS LAST, id ASC').all() as Omit<RegistroLuz, 'vinculo'>[]);
}

export function getRegistroAgua(): RegistroAgua[] {
  const db = getDb();
  return conVinculo('agua', db.prepare('SELECT * FROM registro_agua ORDER BY anio DESC, fecha_lectura_inicio ASC NULLS LAST, id ASC').all() as Omit<RegistroAgua, 'vinculo'>[]);
}

// ── Hogar: vínculo Registros ↔ gastos del Mes ──────────────────────────────
// El Previsto pone la previsión (línea marcada con registro_tipo y sin registro_id) y el
// Registro la completa con el importe real. Si en el mes no hay línea prevista, se crea una.

const TABLA_REGISTRO: Record<RegistroTipo, string> = { luz: 'registro_luz', agua: 'registro_agua' };

interface RegistroBase { id: number; nombre: string; anio: number; importe: number; fecha_cobro: string | null; }

function conVinculo<T extends { id: number }>(tipo: RegistroTipo, rows: T[]): (T & { vinculo: VinculoRegistro | null })[] {
  const vinculos = getDb().prepare(
    "SELECT mv.id AS gasto_id, mv.registro_id, m.mes, m.anio FROM movimientos mv JOIN meses m ON m.id = mv.mes_id WHERE mv.ambito_id = ? AND mv.tipo = 'gasto' AND mv.registro_tipo = ? AND mv.registro_id IS NOT NULL"
  ).all(idAmbito(HOGAR), tipo) as (VinculoRegistro & { registro_id: number })[];
  const porRegistro = new Map(vinculos.map(v => [v.registro_id, { gasto_id: v.gasto_id, mes: v.mes, anio: v.anio }]));
  return rows.map(r => ({ ...r, vinculo: porRegistro.get(r.id) ?? null }));
}

function getRegistroBase(tipo: RegistroTipo, id: number): RegistroBase | undefined {
  return getDb().prepare(`SELECT id, nombre, anio, importe, fecha_cobro FROM ${TABLA_REGISTRO[tipo]} WHERE id = ?`).get(id) as RegistroBase | undefined;
}

function getGastoVinculado(tipo: RegistroTipo, registroId: number): (Gasto & { mes: number; anio: number; bloqueado: number }) | undefined {
  return getDb().prepare(
    `SELECT g.*, m.mes, m.anio, m.bloqueado FROM (${SELECT_GASTO} AND mv.ambito_id = ? AND mv.registro_tipo = ? AND mv.registro_id = ?) g JOIN meses m ON m.id = g.mes_id ORDER BY g.id LIMIT 1`
  ).get(idAmbito(HOGAR), tipo, registroId) as (Gasto & { mes: number; anio: number; bloqueado: number }) | undefined;
}

/** Mes (1-12) y año de la fecha de cobro de un registro */
function mesDeCobro(fecha: string | null): { mes: number; anio: number } | null {
  const m = fecha?.match(/^(\d{4})-(\d{2})/);
  if (!m) return null;
  const mes = Number(m[2]);
  return mes >= 1 && mes <= 12 ? { mes, anio: Number(m[1]) } : null;
}

/** Suelta un gasto de su registro: vuelve al importe previsto o, si lo creó el registro, se borra */
function soltarGasto(g: Pick<Gasto, 'id' | 'importe_previsto'>): void {
  const db = getDb();
  if (g.importe_previsto == null) db.prepare('DELETE FROM movimientos WHERE id = ?').run(g.id);
  else db.prepare('UPDATE movimientos SET registro_id = NULL, importe = importe_previsto WHERE id = ?').run(g.id);
}

/** Categoría y cuenta para una línea nueva: las de la línea prevista del Previsto o la última vinculada */
function categoriaBancoRegistro(tipo: RegistroTipo): { categoria: string | null; banco: string | null } {
  const db = getDb();
  const amb = idAmbito(HOGAR);
  const fuente = (db.prepare(`SELECT c.nombre AS categoria, cu.nombre AS banco FROM plan p LEFT JOIN categorias c ON c.id = p.categoria_id LEFT JOIN cuentas cu ON cu.id = p.cuenta_id
      WHERE p.ambito_id = ? AND p.tipo = 'gasto' AND p.registro_tipo = ? ORDER BY p.clase = 'fijo' DESC, p.id LIMIT 1`).get(amb, tipo)
    ?? db.prepare(`SELECT categoria, banco FROM (${SELECT_GASTO} AND mv.ambito_id = ? AND mv.registro_tipo = ?) ORDER BY id DESC LIMIT 1`).get(amb, tipo)) as { categoria: string | null; banco: string | null } | undefined;
  return { categoria: categoriaDeRegistro(tipo) ?? fuente?.categoria ?? null, banco: fuente?.banco ?? null };
}

export type EstadoVinculo =
  /** bloqueado: el Mes estaba bloqueado; se desbloqueó para actualizarlo y se volvió a bloquear */
  | { estado: 'vinculado'; mes: number; anio: number; gasto_id: number; creado: boolean; bloqueado: boolean }
  | { estado: 'sin_fecha' }
  | { estado: 'sin_mes'; mes: number; anio: number };

/**
 * Un registro manda sobre su línea del Mes aunque el Mes esté bloqueado: lo desbloquea,
 * hace el cambio y lo vuelve a bloquear (todo dentro de la misma transacción).
 * Devuelve true si el Mes estaba bloqueado.
 */
function enMesDesbloqueado(mesId: number, fn: () => void): boolean {
  const db = getDb();
  const bloqueado = isMesBloqueado(mesId);
  if (bloqueado) db.prepare('UPDATE meses SET bloqueado = 0 WHERE id = ?').run(mesId);
  try { fn(); } finally {
    if (bloqueado) db.prepare('UPDATE meses SET bloqueado = 1 WHERE id = ?').run(mesId);
  }
  return bloqueado;
}

/**
 * Lleva el registro a su línea del Mes según su fecha de cobro: actualiza la línea vinculada,
 * completa la línea prevista del Previsto o crea una nueva. Si el Mes está bloqueado,
 * se desbloquea solo para el cambio y se vuelve a bloquear.
 */
export function sincronizarRegistro(tipo: RegistroTipo, registroId: number): EstadoVinculo {
  const db = getDb();
  return db.transaction((): EstadoVinculo => {
    const reg = getRegistroBase(tipo, registroId);
    const destino = reg ? mesDeCobro(reg.fecha_cobro) : null;
    const actual = getGastoVinculado(tipo, registroId);

    if (actual) {
      const mismoMes = destino && actual.mes === destino.mes && actual.anio === destino.anio;
      if (reg && mismoMes) {
        const bloqueado = enMesDesbloqueado(actual.mes_id, () => {
          db.prepare('UPDATE movimientos SET importe = ?, fecha = ? WHERE id = ?').run(reg.importe ?? 0, reg.fecha_cobro, actual.id);
        });
        return { estado: 'vinculado', mes: actual.mes, anio: actual.anio, gasto_id: actual.id, creado: false, bloqueado };
      }
      enMesDesbloqueado(actual.mes_id, () => soltarGasto(actual));
    }
    if (!reg || !destino) return { estado: 'sin_fecha' };

    const mesObj = getMes(destino.mes, destino.anio);
    if (!mesObj) return { estado: 'sin_mes', ...destino };

    const amb = idAmbito(HOGAR);
    const catSistema = categoriaDeRegistro(tipo);
    const catSistemaId = catSistema ? categoriaSistema(amb, catSistema) : null;
    let gastoId = 0;
    let creado = false;
    const bloqueado = enMesDesbloqueado(mesObj.id, () => {
      // La línea prevista o, si no la hay, un gasto de su categoría del sistema (Luz, Agua) sin registro
      const prevista = (db.prepare(
        "SELECT id FROM movimientos WHERE mes_id = ? AND tipo = 'gasto' AND registro_tipo = ? AND registro_id IS NULL ORDER BY fecha ASC, id ASC LIMIT 1"
      ).get(mesObj.id, tipo) ?? db.prepare(
        "SELECT id FROM movimientos WHERE mes_id = ? AND tipo = 'gasto' AND registro_tipo IS NULL AND registro_id IS NULL AND categoria_id = ? ORDER BY fecha ASC, id ASC LIMIT 1"
      ).get(mesObj.id, catSistemaId)) as { id: number } | undefined;
      if (prevista) {
        db.prepare('UPDATE movimientos SET registro_tipo = ?, registro_id = ?, importe_previsto = COALESCE(importe_previsto, importe), importe = ?, fecha = COALESCE(?, fecha) WHERE id = ?')
          .run(tipo, registroId, reg.importe ?? 0, reg.fecha_cobro, prevista.id);
        gastoId = prevista.id;
        return;
      }
      const { categoria, banco } = categoriaBancoRegistro(tipo);
      gastoId = createGasto(mesObj.id, { gasto: `${REGISTRO_LABEL[tipo]} · ${reg.nombre}`, fecha: reg.fecha_cobro, categoria, banco,
        importe: reg.importe ?? 0, comentario: null, registro_tipo: tipo, registro_id: registroId });
      creado = true;
    });
    return { estado: 'vinculado', ...destino, gasto_id: gastoId, creado, bloqueado };
  })();
}

/**
 * Antes de borrar un registro: su línea vuelve a la previsión (o se borra si la creó él).
 * Devuelve el Mes si estaba bloqueado (se desbloqueó para el cambio y se volvió a bloquear).
 */
export function desvincularRegistro(tipo: RegistroTipo, registroId: number): { mes: number; anio: number } | null {
  const actual = getGastoVinculado(tipo, registroId);
  if (!actual) return null;
  const bloqueado = getDb().transaction(() => enMesDesbloqueado(actual.mes_id, () => soltarGasto(actual)))();
  return bloqueado ? { mes: actual.mes, anio: actual.anio } : null;
}

/** Vincula a mano un registro con un gasto ya existente del Mes (para lo apuntado dos veces) */
export function vincularRegistroConGasto(tipo: RegistroTipo, registroId: number, gastoId: number): EstadoVinculo | { estado: 'error'; error: string } {
  const db = getDb();
  return db.transaction(() => {
    const reg = getRegistroBase(tipo, registroId);
    const gasto = db.prepare('SELECT g.*, m.mes, m.anio FROM (' + SELECT_GASTO + ' AND mv.id = ? AND mv.ambito_id = ?) g JOIN meses m ON m.id = g.mes_id')
      .get(gastoId, idAmbito(HOGAR)) as (Gasto & { mes: number; anio: number }) | undefined;
    if (!reg || !gasto) return { estado: 'error' as const, error: 'No encontrado' };
    if (gasto.registro_id != null && !(gasto.registro_tipo === tipo && gasto.registro_id === registroId)) {
      return { estado: 'error' as const, error: 'Ese gasto ya está vinculado a otro registro' };
    }
    const actual = getGastoVinculado(tipo, registroId);
    if (actual && actual.id !== gastoId) enMesDesbloqueado(actual.mes_id, () => soltarGasto(actual));
    // Un gasto apuntado a mano conserva su importe como previsión: si se desvincula, vuelve a él
    const bloqueado = enMesDesbloqueado(gasto.mes_id, () => {
      db.prepare('UPDATE movimientos SET registro_tipo = ?, registro_id = ?, importe = ?, importe_previsto = COALESCE(importe_previsto, importe) WHERE id = ?')
        .run(tipo, registroId, reg.importe ?? 0, gastoId);
    });
    return { estado: 'vinculado' as const, mes: gasto.mes, anio: gasto.anio, gasto_id: gastoId, creado: false, bloqueado };
  })();
}

/** Gastos del mes de cobro de un registro, para elegir con cuál vincularlo */
export function getGastosCandidatosRegistro(tipo: RegistroTipo, registroId: number): { mes: number; anio: number; gastos: Gasto[] } | null {
  const reg = getRegistroBase(tipo, registroId);
  const destino = reg ? mesDeCobro(reg.fecha_cobro) : null;
  if (!destino) return null;
  const mesObj = getMes(destino.mes, destino.anio);
  const gastos = mesObj
    ? (getDb().prepare(`${SELECT_GASTO} AND mv.mes_id = ? AND (mv.registro_id IS NULL OR (mv.registro_tipo = ? AND mv.registro_id = ?)) ORDER BY mv.fecha ASC, mv.id ASC`)
      .all(mesObj.id, tipo, registroId) as Gasto[])
    : [];
  return { ...destino, gastos };
}

/** Al crear (o rehacer) un Mes: los registros con cobro en él que aún no tienen línea se vinculan */
function vincularRegistrosPendientesMes(mes: number, anio: number): void {
  const db = getDb();
  const prefijo = `${anio}-${String(mes).padStart(2, '0')}`;
  for (const tipo of ['luz', 'agua'] as const) {
    const ids = db.prepare(
      `SELECT r.id FROM ${TABLA_REGISTRO[tipo]} r
       WHERE substr(r.fecha_cobro, 1, 7) = ?
         AND NOT EXISTS (SELECT 1 FROM movimientos g WHERE g.ambito_id = ? AND g.registro_tipo = ? AND g.registro_id = r.id)
       ORDER BY r.fecha_cobro, r.id`
    ).all(prefijo, idAmbito(HOGAR), tipo) as { id: number }[];
    for (const { id } of ids) sincronizarRegistro(tipo, id);
  }
}

// ── Users ──────────────────────────────────────────────────────────────────

export interface DbUser {
  id: number;
  nombre: string;
  username: string;
  password_hash: string;
  role: 'admin' | 'editor' | 'visor';
  avatar_url: string | null;
  must_change_password: number;
  tutorial_seen: number;
  version_seen: string;
  theme: string;
  color_mode: 'light' | 'dark' | 'system';
  accent_personal: string | null;
  accent_hogar: string | null;
  modo_inicio: 'personal' | 'hogar';
  totp_secret: string | null;
  totp_pending: string | null;
  totp_enabled: number;
  totp_required: number;
  /** JSON con los hashes sha256 de los códigos de recuperación que quedan */
  totp_recovery: string | null;
  totp_last_step: number;
  created_at: string;
}

export interface PublicUser {
  id: number;
  nombre: string;
  username: string;
  role: 'admin' | 'editor' | 'visor';
  avatar_url: string | null;
  totp_enabled: number;
  totp_required: number;
  created_at: string;
}

export function getUserByUsername(username: string): DbUser | null {
  const db = getDb();
  return (db.prepare('SELECT * FROM users WHERE username = ?').get(username) as DbUser) ?? null;
}

export function getUserById(id: number): DbUser | null {
  const db = getDb();
  return (db.prepare('SELECT * FROM users WHERE id = ?').get(id) as DbUser) ?? null;
}

export function getAllUsers(): PublicUser[] {
  const db = getDb();
  return db.prepare('SELECT id, nombre, username, role, avatar_url, totp_enabled, totp_required, created_at FROM users ORDER BY created_at ASC').all() as PublicUser[];
}

export function createUser(nombre: string, username: string, passwordHash: string, role: 'admin' | 'editor' | 'visor'): void {
  const db = getDb();
  const id = Number(db.prepare("INSERT INTO users (nombre, username, password_hash, role, theme) VALUES (?, ?, ?, ?, 'institucional')").run(nombre, username, passwordHash, role).lastInsertRowid);
  // Todos los usuarios son miembros del Hogar (los visores, solo para ver)
  sincronizarMiembroHogar(id);
}

export function deleteUser(id: number): void {
  const db = getDb();
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
}

export function countAdminUsers(): number {
  const db = getDb();
  return ((db.prepare("SELECT COUNT(*) as n FROM users WHERE role = 'admin'").get() as { n: number }).n);
}

export function updateUserPassword(id: number, passwordHash: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?').run(passwordHash, id);
}

export function resetUserPassword(id: number, passwordHash: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?').run(passwordHash, id);
}

export function updateUserRole(id: number, role: 'admin' | 'editor' | 'visor'): void {
  const db = getDb();
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  sincronizarMiembroHogar(id);
}

export function clearMustChangePassword(id: number): void {
  const db = getDb();
  db.prepare('UPDATE users SET must_change_password = 0 WHERE id = ?').run(id);
}

export function markTutorialSeen(id: number): void {
  const db = getDb();
  db.prepare('UPDATE users SET tutorial_seen = 1 WHERE id = ?').run(id);
}

export function markVersionSeen(id: number, version: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET version_seen = ? WHERE id = ?').run(version, id);
}

export function updateUserAvatar(id: number, avatarUrl: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(avatarUrl, id);
}

export function clearUserAvatar(id: number): void {
  const db = getDb();
  db.prepare('UPDATE users SET avatar_url = NULL WHERE id = ?').run(id);
}

export interface AppearanceInput {
  theme: string;
  colorMode: 'light' | 'dark' | 'system';
  accentPersonal: string | null;
  accentHogar: string | null;
}

export function updateUserAppearance(id: number, appearance: AppearanceInput): void {
  const db = getDb();
  db.prepare('UPDATE users SET theme = ?, color_mode = ?, accent_personal = ?, accent_hogar = ? WHERE id = ?')
    .run(appearance.theme, appearance.colorMode, appearance.accentPersonal, appearance.accentHogar, id);
}

export function toSessionUser(u: DbUser): SessionUser {
  return {
    id: u.id,
    username: u.username,
    nombre: u.nombre,
    role: u.role,
    avatarUrl: u.avatar_url,
    mustChangePassword: !!u.must_change_password,
    tutorialSeen: !!u.tutorial_seen,
    theme: u.theme,
    colorMode: u.color_mode,
    accentPersonal: u.accent_personal,
    accentHogar: u.accent_hogar,
    modoInicio: u.modo_inicio === 'hogar' ? 'hogar' : 'personal',
    // Misma huella que huellaPassword() de auth.ts
    pv: crypto.createHash('sha256').update(u.password_hash).digest('base64url').slice(0, 16),
  };
}

// ── Verificación en dos pasos ──

export function setTotpPending(id: number, secret: string): void {
  getDb().prepare('UPDATE users SET totp_pending = ? WHERE id = ?').run(secret, id);
}

/** Confirma la clave pendiente: pasa a ser la activa, con sus códigos de recuperación */
export function enableTotp(id: number, secret: string, recoveryHashes: string[], step: number): void {
  getDb().prepare('UPDATE users SET totp_secret = ?, totp_pending = NULL, totp_enabled = 1, totp_recovery = ?, totp_last_step = ? WHERE id = ?')
    .run(secret, JSON.stringify(recoveryHashes), step, id);
}

export function disableTotp(id: number): void {
  getDb().prepare('UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_enabled = 0, totp_recovery = NULL, totp_last_step = 0 WHERE id = ?').run(id);
}

export function setTotpRecovery(id: number, recoveryHashes: string[]): void {
  getDb().prepare('UPDATE users SET totp_recovery = ? WHERE id = ?').run(JSON.stringify(recoveryHashes), id);
}

export function setTotpLastStep(id: number, step: number): void {
  getDb().prepare('UPDATE users SET totp_last_step = ? WHERE id = ?').run(step, id);
}

export function setTotpRequired(id: number, required: boolean): void {
  getDb().prepare('UPDATE users SET totp_required = ? WHERE id = ?').run(required ? 1 : 0, id);
}

export function updateUserModoInicio(id: number, modo: 'personal' | 'hogar'): void {
  getDb().prepare('UPDATE users SET modo_inicio = ? WHERE id = ?').run(modo, id);
}

/** Ruta con la que se abre la aplicación: el modo elegido por el usuario, si tiene acceso a él */
/** Donde empieza al entrar: el Hogar si lo ha elegido o si aún no usa Personal (y puede ver el Hogar) */
export function rutaInicio(u: Pick<DbUser, 'id' | 'role' | 'modo_inicio'>): '/personal' | '/hogar' {
  const hogar = u.role === 'admin' || isHogarActivated();
  return hogar && (u.modo_inicio === 'hogar' || !tienePersonal(u.id)) ? '/hogar' : '/personal';
}

export function isHogarActivated(): boolean {
  const db = getDb();
  const row = db.prepare("SELECT value FROM app_settings WHERE key = 'hogar_activated'").get() as { value: string } | undefined;
  return row?.value === '1';
}

export function activateHogar(): void {
  const db = getDb();
  db.prepare("INSERT INTO app_settings (key, value) VALUES ('hogar_activated', '1') ON CONFLICT(key) DO UPDATE SET value = '1'").run();
}

export function updateUserProfile(id: number, nombre: string): void {
  const db = getDb();
  db.prepare('UPDATE users SET nombre = ? WHERE id = ?').run(nombre, id);
}

// ── Categorías (Personal y Hogar) ──────────────────────────────────────────

export interface PersonalCategoria extends OpcionesCategoria { id: number; user_id?: number; nombre: string; color: string; icono?: string | null; }
export interface DatosOpcionesCategoria { grupo_id?: number | null; oculta?: boolean; transferencia?: boolean; ignorar?: boolean }

export function getPersonalCategorias(userId: number): PersonalCategoria[] {
  return getCategoriasAmbito({ userId }).map(c => ({ ...c, user_id: userId }));
}
export function getCategoria(id: number, a: Ambito): (PersonalCategoria & { sistema: RegistroTipo | null }) | undefined {
  return getCategoriasAmbito(a).find(c => c.id === id);
}
/** Ya hay una categoría con ese nombre (sin distinguir mayúsculas) */
export function existeCategoria(a: Ambito, nombre: string, salvoId?: number): boolean {
  return !!getDb().prepare('SELECT 1 FROM categorias WHERE ambito_id = ? AND lower(nombre) = lower(?) AND id != ?').get(idAmbito(a), nombre.trim(), salvoId ?? 0);
}
export function createCategoria(a: Ambito, nombre: string, color: string, icono?: string | null, op: DatosOpcionesCategoria = {}): number {
  return Number(getDb().prepare('INSERT INTO categorias (ambito_id, nombre, color, icono, grupo_id, oculta, transferencia, ignorar) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(idAmbito(a), nombre, color, icono || sugerirIcono(nombre), grupoValido(a, op.grupo_id), op.oculta ? 1 : 0, op.transferencia ? 1 : 0, op.ignorar ? 1 : 0).lastInsertRowid);
}
/** Lo apuntado guarda el id de la categoría: cambiarle el nombre no toca nada más */
export function updateCategoria(a: Ambito, id: number, nombre: string, color: string, icono?: string | null, op?: DatosOpcionesCategoria): boolean {
  const ok = getDb().prepare('UPDATE categorias SET nombre = ?, color = ?, icono = COALESCE(?, icono) WHERE id = ? AND ambito_id = ?').run(nombre, color, icono || null, id, idAmbito(a)).changes > 0;
  if (ok && op) setOpcionesCategoria(a, id, op);
  return ok;
}
/** Lo apuntado con ella queda sin categoría; las del sistema (Luz, Agua) no se borran */
export interface ResultadoFusion { movimientos: number; presupuestos: number; reglas: number; plan: number }

/**
 * Fusiona una categoría con otra del mismo ámbito: sus movimientos, presupuestos (sumando si coinciden mes y año),
 * reglas y Previsto pasan a la otra, y se borra. Todo o nada, comprobando que no se pierde ningún importe.
 */
export function fusionarCategoria(a: Ambito, origenId: number, destinoId: number): ResultadoFusion | string {
  const db = getDb();
  const amb = idAmbito(a);
  if (origenId === destinoId) return 'Elige otra categoría';
  const cat = (id: number) => db.prepare('SELECT id, nombre, sistema FROM categorias WHERE id = ? AND ambito_id = ?').get(id, amb) as { id: number; nombre: string; sistema: string | null } | undefined;
  const origen = cat(origenId), destino = cat(destinoId);
  if (!origen || !destino) return 'Categoría no encontrada';
  if (origen.sistema) return `«${origen.nombre}» es del sistema: no se puede fusionar`;
  const totales = () => ({
    mov: db.prepare('SELECT COUNT(*) AS n, ROUND(COALESCE(SUM(importe), 0), 2) AS s FROM movimientos WHERE ambito_id = ? AND categoria_id IN (?, ?)').get(amb, origenId, destinoId),
    pre: (db.prepare('SELECT ROUND(COALESCE(SUM(importe), 0), 2) AS s FROM presupuestos WHERE ambito_id = ? AND categoria_id IN (?, ?)').get(amb, origenId, destinoId) as { s: number }).s,
  });
  try {
    return db.transaction(() => {
      const antes = totales();
      const r: ResultadoFusion = {
        movimientos: db.prepare('UPDATE movimientos SET categoria_id = ? WHERE ambito_id = ? AND categoria_id = ?').run(destinoId, amb, origenId).changes,
        presupuestos: 0,
        reglas: db.prepare('UPDATE reglas SET categoria_id = ? WHERE ambito_id = ? AND categoria_id = ?').run(destinoId, amb, origenId).changes,
        plan: db.prepare('UPDATE plan SET categoria_id = ? WHERE ambito_id = ? AND categoria_id = ?').run(destinoId, amb, origenId).changes,
      };
      db.prepare('UPDATE plan_auto SET categoria_id = ? WHERE ambito_id = ? AND categoria_id = ?').run(destinoId, amb, origenId);
      for (const p of db.prepare('SELECT id, anio, mes, importe FROM presupuestos WHERE ambito_id = ? AND categoria_id = ?').all(amb, origenId) as { id: number; anio: number; mes: number; importe: number | null }[]) {
        const ya = db.prepare('SELECT id, importe FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ? AND categoria_id = ?').get(amb, p.anio, p.mes, destinoId) as { id: number; importe: number | null } | undefined;
        if (ya) {
          if (p.importe != null) db.prepare('UPDATE presupuestos SET importe = ? WHERE id = ?').run(Math.round(((ya.importe ?? 0) + p.importe) * 100) / 100, ya.id);
          db.prepare('DELETE FROM presupuestos WHERE id = ?').run(p.id);
        } else db.prepare('UPDATE presupuestos SET categoria_id = ? WHERE id = ?').run(destinoId, p.id);
        r.presupuestos++;
      }
      db.prepare('DELETE FROM categorias WHERE id = ? AND ambito_id = ?').run(origenId, amb);
      const despues = totales();
      if (JSON.stringify(antes) !== JSON.stringify(despues)) throw new Error('Los totales no cuadran después de fusionar: no se ha cambiado nada');
      return r;
    })();
  } catch (e) {
    return e instanceof Error ? e.message : 'No se pudo fusionar';
  }
}

export function deleteCategoria(a: Ambito, id: number): boolean {
  return getDb().prepare('DELETE FROM categorias WHERE id = ? AND ambito_id = ? AND sistema IS NULL').run(id, idAmbito(a)).changes > 0;
}
export function createPersonalCategoria(userId: number, nombre: string, color: string, icono?: string | null, op: DatosOpcionesCategoria = {}): number {
  return createCategoria({ userId }, nombre, color, icono, op);
}
export function updatePersonalCategoria(id: number, userId: number, nombre: string, color: string, icono?: string | null, op?: DatosOpcionesCategoria): void {
  updateCategoria({ userId }, id, nombre, color, icono, op);
}
export function deletePersonalCategoria(id: number, userId: number): void {
  deleteCategoria({ userId }, id);
}

// ── Grupos y opciones de categorías ────────────────────────────────────────

/** El grupo existe en el ámbito; si no, null (sin grupo) */
function grupoValido(a: Ambito, grupoId: number | null | undefined): number | null {
  if (grupoId == null) return null;
  const g = getDb().prepare('SELECT id FROM grupos WHERE id = ? AND ambito_id = ?').get(grupoId, idAmbito(a)) as { id: number } | undefined;
  return g?.id ?? null;
}

export function setOpcionesCategoria(a: Ambito, id: number, op: DatosOpcionesCategoria): void {
  getDb().prepare('UPDATE categorias SET grupo_id = ?, oculta = ?, transferencia = ?, ignorar = ? WHERE id = ? AND ambito_id = ?')
    .run(grupoValido(a, op.grupo_id), op.oculta ? 1 : 0, op.transferencia ? 1 : 0, op.ignorar ? 1 : 0, id, idAmbito(a));
}

export function getGruposCategorias(a: Ambito): GrupoCategoria[] {
  return getDb().prepare('SELECT id, nombre, color, icono, orden FROM grupos WHERE ambito_id = ? ORDER BY orden, id').all(idAmbito(a)) as GrupoCategoria[];
}
export function createGrupoCategoria(a: Ambito, d: { nombre: string; color: string; icono: string | null }): number {
  const db = getDb();
  const amb = idAmbito(a);
  const { m } = db.prepare('SELECT COALESCE(MAX(orden), -1) AS m FROM grupos WHERE ambito_id = ?').get(amb) as { m: number };
  return Number(db.prepare('INSERT INTO grupos (ambito_id, nombre, color, icono, orden) VALUES (?, ?, ?, ?, ?)').run(amb, d.nombre, d.color, d.icono, m + 1).lastInsertRowid);
}
export function updateGrupoCategoria(a: Ambito, id: number, d: { nombre: string; color: string; icono: string | null }): boolean {
  return getDb().prepare('UPDATE grupos SET nombre = ?, color = ?, icono = ? WHERE id = ? AND ambito_id = ?').run(d.nombre, d.color, d.icono, id, idAmbito(a)).changes > 0;
}
/** Borra el grupo; sus categorías quedan sin grupo */
export function deleteGrupoCategoria(a: Ambito, id: number): boolean {
  return getDb().prepare('DELETE FROM grupos WHERE id = ? AND ambito_id = ?').run(id, idAmbito(a)).changes > 0;
}
/** Sube (-1) o baja (+1) un grupo un puesto */
export function moverGrupoCategoria(a: Ambito, id: number, dir: -1 | 1): void {
  const db = getDb();
  db.transaction(() => {
    const grupos = getGruposCategorias(a);
    const i = grupos.findIndex(g => g.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= grupos.length) return;
    [grupos[i], grupos[j]] = [grupos[j], grupos[i]];
    const set = db.prepare('UPDATE grupos SET orden = ? WHERE id = ?');
    grupos.forEach((g, k) => set.run(k, g.id));
  })();
}

/** Nombre de la categoría del sistema de un Registro (Hogar) */
export function categoriaDeRegistro(tipo: RegistroTipo): string | null {
  const c = getDb().prepare('SELECT nombre FROM categorias WHERE ambito_id = ? AND sistema = ?').get(idAmbito(HOGAR), tipo) as { nombre: string } | undefined;
  return c?.nombre ?? null;
}
/** Registro que completa una categoría de Hogar (null si no es de sistema) */
export function registroDeCategoria(categoria: string | null | undefined): RegistroTipo | null {
  if (!categoria) return null;
  const c = getDb().prepare('SELECT sistema FROM categorias WHERE ambito_id = ? AND nombre = ? AND sistema IS NOT NULL').get(idAmbito(HOGAR), categoria) as { sistema: RegistroTipo } | undefined;
  return c?.sistema ?? null;
}

/** Categorías que no cuentan en los informes (tratadas como transferencia o ignoradas) */
export function categoriasFueraDeInformes(a: Ambito): Set<string> {
  const filas = getDb().prepare('SELECT nombre FROM categorias WHERE ambito_id = ? AND (transferencia = 1 OR ignorar = 1)').all(idAmbito(a)) as { nombre: string }[];
  return new Set(filas.map(f => f.nombre));
}

// ── Cuentas (Personal y Hogar) ─────────────────────────────────────────────

export type TipoCuenta = 'corriente' | 'ahorro' | 'tarjeta' | 'inversion' | 'efectivo' | 'otra';
export const TIPOS_CUENTA: TipoCuenta[] = ['corriente', 'ahorro', 'tarjeta', 'inversion', 'efectivo', 'otra'];

/** Cuenta de un ámbito: los movimientos con su cuenta_id son los suyos */
export interface PersonalBanco {
  id: number; user_id: number | null; nombre: string; color: string;
  tipo: TipoCuenta;
  /** Saldo al empezar el día `fecha_saldo`; lo anterior a esa fecha no cuenta */
  saldo_inicial: number;
  fecha_saldo: string | null;
  /** 1: de aquí salen por defecto las aportaciones a huchas */
  principal: number;
  objetivo?: number | null; fecha_objetivo?: string | null; icono?: string | null;
  /** Otros nombres con los que sale en los extractos, separados por comas */
  alias?: string | null;
  /** 1: entra en «Dinero en cuentas» del Resumen (la principal siempre) */
  suma_en_total: number;
}
export interface DatosCuenta {
  nombre: string; color: string; tipo?: TipoCuenta; saldo_inicial?: number; fecha_saldo?: string | null; principal?: boolean; alias?: string | null;
  suma_en_total?: boolean;
}

const SELECT_CUENTA = `SELECT c.id, a.user_id, c.nombre, c.color, c.tipo, c.saldo_inicial, c.fecha_saldo, c.principal, c.objetivo, c.fecha_objetivo, c.icono, c.alias, c.suma_en_total
  FROM cuentas c JOIN ambitos a ON a.id = c.ambito_id`;
const tipoValido = (t: unknown): TipoCuenta => (TIPOS_CUENTA.includes(t as TipoCuenta) ? t as TipoCuenta : 'corriente');

export function getCuentas(a: Ambito): PersonalBanco[] {
  return getDb().prepare(`${SELECT_CUENTA} WHERE c.ambito_id = ? ORDER BY c.principal DESC, c.nombre`).all(idAmbito(a)) as PersonalBanco[];
}
export function getCuenta(id: number, a: Ambito): PersonalBanco | undefined {
  return getDb().prepare(`${SELECT_CUENTA} WHERE c.ambito_id = ? AND c.id = ?`).get(idAmbito(a), id) as PersonalBanco | undefined;
}
export function getCuentaPrincipal(a: Ambito): PersonalBanco | undefined {
  return getCuentas(a).find(c => c.principal);
}
/**
 * Fecha por defecto del saldo inicial: nunca hoy, para no dejar fuera lo anterior. La más antigua entre el primer
 * movimiento de la cuenta (si ya tiene) y el día 1 del primer mes con datos del ámbito; sin datos, el día 1 de este mes.
 */
export function fechaSaldoPorDefecto(a: Ambito, cuentaId?: number): string {
  const db = getDb();
  const amb = idAmbito(a);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const candidatas: string[] = [];
  const primerMes = db.prepare(`SELECT m.anio, m.mes FROM meses m WHERE m.ambito_id = ? AND EXISTS (SELECT 1 FROM movimientos mv WHERE mv.mes_id = m.id)
    ORDER BY m.anio, m.mes LIMIT 1`).get(amb) as { anio: number; mes: number } | undefined;
  if (primerMes) candidatas.push(`${primerMes.anio}-${pad2(primerMes.mes)}-01`);
  if (cuentaId != null) {
    const r = db.prepare(`SELECT MIN(substr(fecha, 1, 10)) AS f FROM movimientos WHERE ambito_id = ? AND fecha IS NOT NULL AND (cuenta_id = ? OR contracuenta_id = ?)`)
      .get(amb, cuentaId, cuentaId) as { f: string | null };
    if (r.f) candidatas.push(r.f);
  }
  if (!candidatas.length) { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`; }
  return candidatas.sort()[0];
}

export function createCuenta(a: Ambito, d: DatosCuenta & { objetivo?: number | null; fecha_objetivo?: string | null; icono?: string | null; sinFechaSaldo?: boolean }): number {
  const db = getDb();
  const amb = idAmbito(a);
  return db.transaction(() => {
    const hay = db.prepare('SELECT 1 FROM cuentas WHERE ambito_id = ?').get(amb);
    const principal = d.principal || !hay;
    if (principal) db.prepare('UPDATE cuentas SET principal = 0, suma_en_total = 1 WHERE ambito_id = ? AND principal = 1').run(amb);
    const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM cuentas WHERE ambito_id = ?').get(amb) as { m: number };
    const suma = principal || d.suma_en_total !== false ? 1 : 0;
    return Number(db.prepare(`INSERT INTO cuentas (ambito_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal, objetivo, fecha_objetivo, icono, orden, alias, suma_en_total)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(amb, d.nombre, d.color, tipoValido(d.tipo), d.saldo_inicial ?? 0,
      d.sinFechaSaldo ? null : d.fecha_saldo || fechaSaldoPorDefecto(a), principal ? 1 : 0,
      d.objetivo ?? null, d.fecha_objetivo ?? null, d.icono ?? null, m + 1, d.alias || null, suma).lastInsertRowid);
  })();
}
/** Lo apuntado guarda el id de la cuenta: cambiarle el nombre no toca nada más */
export function updateCuenta(id: number, a: Ambito, d: DatosCuenta): void {
  const db = getDb();
  const amb = idAmbito(a);
  db.transaction(() => {
    const prev = getCuenta(id, a);
    if (!prev) return;
    if (d.principal) db.prepare('UPDATE cuentas SET principal = 0 WHERE ambito_id = ?').run(amb);
    const principal = d.principal === undefined ? prev.principal : d.principal || prev.principal ? 1 : 0;
    // La principal siempre suma en «Dinero en cuentas»
    const suma = principal ? 1 : d.suma_en_total === undefined ? prev.suma_en_total : d.suma_en_total ? 1 : 0;
    db.prepare('UPDATE cuentas SET nombre = ?, color = ?, tipo = ?, saldo_inicial = ?, fecha_saldo = ?, principal = ?, alias = ?, suma_en_total = ? WHERE id = ? AND ambito_id = ?')
      .run(d.nombre, d.color, tipoValido(d.tipo ?? prev.tipo), d.saldo_inicial ?? prev.saldo_inicial, d.fecha_saldo ?? prev.fecha_saldo,
        principal, d.alias === undefined ? prev.alias ?? null : d.alias || null, suma, id, amb);
  })();
}
/** Borra la cuenta y sus traspasos (lo demás queda sin cuenta); si era la principal, pasa a serlo otra */
export function deleteCuenta(id: number, a: Ambito): void {
  const db = getDb();
  const amb = idAmbito(a);
  db.transaction(() => {
    const prev = getCuenta(id, a);
    if (!prev) return;
    db.prepare("DELETE FROM movimientos WHERE ambito_id = ? AND tipo = 'traspaso' AND (cuenta_id = ? OR contracuenta_id = ?)").run(amb, id, id);
    db.prepare('DELETE FROM cuentas WHERE id = ? AND ambito_id = ?').run(id, amb);
    if (prev.principal) {
      db.prepare('UPDATE cuentas SET principal = 1 WHERE id = (SELECT id FROM cuentas WHERE ambito_id = ? ORDER BY id LIMIT 1)').run(amb);
    }
  })();
}
export function getPersonalBancos(userId: number): PersonalBanco[] { return getCuentas({ userId }); }
export function getPersonalBanco(id: number, userId: number): PersonalBanco | undefined { return getCuenta(id, { userId }); }
export function createPersonalBanco(userId: number, d: DatosCuenta): number { return createCuenta({ userId }, d); }
export function updatePersonalBanco(id: number, userId: number, d: DatosCuenta): void { updateCuenta(id, { userId }, d); }
export function deletePersonalBanco(id: number, userId: number): void { deleteCuenta(id, { userId }); }

// ── Previsto (plan) de Personal: gastos e ingresos fijos ───────────────────

export interface PersonalGastoFijo {
  id: number; user_id: number; gasto: string; importe: number;
  categoria: string | null; banco: string | null;
  cobro: string | null; vencimiento: string | null; comentario: string | null;
  created_at: string;
}

export function getPersonalGastos(userId: number): PersonalGastoFijo[] {
  const amb = idAmbito({ userId });
  borrarFijosVencidos(amb);
  return (getDb().prepare(`${SELECT_PLAN} WHERE p.ambito_id = ? AND p.clase = 'fijo' AND p.tipo = 'gasto' ORDER BY p.concepto`).all(amb) as FilaPlan[])
    .map(p => ({ id: p.id, user_id: userId, gasto: p.concepto, importe: p.importe, categoria: p.categoria, banco: p.banco, cobro: p.dia_cobro,
      vencimiento: p.fin, comentario: p.comentario, created_at: p.created_at }));
}
export function createPersonalGasto(userId: number, data: Omit<PersonalGastoFijo, 'id' | 'user_id' | 'created_at'>): void {
  const amb = idAmbito({ userId });
  getDb().prepare(`INSERT INTO plan (ambito_id, tipo, clase, concepto, importe, categoria_id, cuenta_id, dia_cobro, fin, comentario) VALUES (?, 'gasto', 'fijo', ?, ?, ?, ?, ?, ?, ?)`)
    .run(amb, data.gasto, data.importe, categoriaPorNombre(amb, data.categoria), cuentaPorNombre(amb, data.banco), data.cobro, data.vencimiento, data.comentario);
}
export function updatePersonalGasto(id: number, userId: number, data: Omit<PersonalGastoFijo, 'id' | 'user_id' | 'created_at'>): void {
  const amb = idAmbito({ userId });
  getDb().prepare(`UPDATE plan SET concepto = ?, importe = ?, categoria_id = ?, cuenta_id = ?, dia_cobro = ?, fin = ?, comentario = ? WHERE id = ? AND ambito_id = ? AND clase = 'fijo'`)
    .run(data.gasto, data.importe, categoriaPorNombre(amb, data.categoria), cuentaPorNombre(amb, data.banco), data.cobro, data.vencimiento, data.comentario, id, amb);
}
export function deletePersonalGasto(id: number, userId: number): void {
  getDb().prepare("DELETE FROM plan WHERE id = ? AND ambito_id = ? AND clase = 'fijo'").run(id, idAmbito({ userId }));
}

export interface PersonalIngresoFijo {
  id: number; user_id: number; concepto: string; importe: number;
  comentario: string | null; created_at: string;
  /** Cuenta donde se cobra */
  banco: string | null;
  /** Día del mes en que se cobra ('1'–'31'); null si no tiene */
  cobro?: string | null;
}

export function getPersonalIngresosFijos(userId: number): PersonalIngresoFijo[] {
  return (getDb().prepare(`${SELECT_PLAN} WHERE p.ambito_id = ? AND p.clase = 'fijo' AND p.tipo = 'ingreso' ORDER BY p.concepto`).all(idAmbito({ userId })) as FilaPlan[])
    .map(p => ({ id: p.id, user_id: userId, concepto: p.concepto, importe: p.importe, comentario: p.comentario, created_at: p.created_at, banco: p.banco, cobro: p.dia_cobro }));
}
export function createPersonalIngresoFijo(userId: number, data: Omit<PersonalIngresoFijo, 'id' | 'user_id' | 'created_at'>): void {
  const amb = idAmbito({ userId });
  getDb().prepare(`INSERT INTO plan (ambito_id, tipo, clase, concepto, importe, comentario, cuenta_id, dia_cobro) VALUES (?, 'ingreso', 'fijo', ?, ?, ?, ?, ?)`)
    .run(amb, data.concepto, data.importe, data.comentario, cuentaPorNombre(amb, data.banco), data.cobro ?? null);
}
export function updatePersonalIngresoFijo(id: number, userId: number, data: Omit<PersonalIngresoFijo, 'id' | 'user_id' | 'created_at'>): void {
  const amb = idAmbito({ userId });
  getDb().prepare(`UPDATE plan SET concepto = ?, importe = ?, comentario = ?, cuenta_id = ?, dia_cobro = ? WHERE id = ? AND ambito_id = ? AND clase = 'fijo'`)
    .run(data.concepto, data.importe, data.comentario, cuentaPorNombre(amb, data.banco), data.cobro ?? null, id, amb);
}
export function deletePersonalIngresoFijo(id: number, userId: number): void {
  getDb().prepare("DELETE FROM plan WHERE id = ? AND ambito_id = ? AND clase = 'fijo'").run(id, idAmbito({ userId }));
}

/**
 * Los gastos fijos con vencimiento (préstamos, hipoteca…) pasan a ser Recurrentes con fecha de fin,
 * cada uno en su propia línea del Mes.
 */
export function pasarFijosConVencimientoARecurrentes(db: Database.Database = getDb()): void {
  // Los fijos guardan el día de cobro («25»); los recurrentes, la fecha de un cobro: se toma enero de este año
  const fechaCobro = (c: string | null) => (c && /^\d{1,2}$/.test(c.trim()) && Number(c) >= 1 && Number(c) <= 31
    ? `${new Date().getFullYear()}-01-${c.trim().padStart(2, '0')}` : c);
  db.transaction(() => {
    const filas = db.prepare("SELECT id, dia_cobro, fin FROM plan WHERE clase = 'fijo' AND tipo = 'gasto' AND fin IS NOT NULL AND fin <> ''").all() as { id: number; dia_cobro: string | null; fin: string }[];
    const upd = db.prepare("UPDATE plan SET clase = 'recurrente', periodicidad = 'mensual', meses = NULL, aparte = 1, dia_cobro = ?, fin = ? WHERE id = ?");
    for (const f of filas) upd.run(fechaCobro(f.dia_cobro), f.fin.slice(0, 10), f.id);
  })();
}

// ── Recurrentes (Personal: «suscripciones»; Hogar) ─────────────────────────

export interface PersonalSuscripcion {
  id: number; user_id: number; nombre: string; importe: number;
  cobro: string | null; periodicidad: 'mensual' | 'bimensual' | 'trimestral' | 'anual'; meses: string | null; comentario: string | null;
  categoria: string | null; banco: string | null;
  /** Fecha de fin (AAAA-MM-DD); pasado su mes queda «Terminado» */
  fin: string | null;
  /** 1 = en su propia línea en el Mes */
  aparte: number;
  created_at: string;
}

export interface HogarRecurrente {
  id: number; nombre: string; importe: number;
  cobro: string | null; periodicidad: 'mensual' | 'bimensual' | 'trimestral' | 'anual'; meses: string | null; comentario: string | null;
  categoria: string | null; banco: string | null;
  /** 'luz' | 'agua' si el importe real lo pone un Registro */
  registro_tipo: RegistroTipo | null;
  /** Fecha de fin (AAAA-MM-DD); pasado su mes queda «Terminado» */
  fin: string | null;
  /** 1 = en su propia línea en el Mes */
  aparte: number;
  created_at: string;
}
export type HogarRecurrenteInput = Omit<HogarRecurrente, 'id' | 'created_at'>;
type DatosRecurrente = Omit<HogarRecurrente, 'id' | 'created_at' | 'registro_tipo'>;

function getRecurrentes(a: Ambito): HogarRecurrente[] {
  return (getDb().prepare(`${SELECT_PLAN} WHERE p.ambito_id = ? AND p.clase = 'recurrente' ORDER BY p.concepto`).all(idAmbito(a)) as FilaPlan[])
    .map(p => ({ id: p.id, nombre: p.concepto, importe: p.importe, cobro: p.dia_cobro, periodicidad: p.periodicidad as HogarRecurrente['periodicidad'],
      meses: p.meses, comentario: p.comentario, categoria: p.categoria, banco: p.banco, registro_tipo: p.registro_tipo, fin: p.fin, aparte: p.aparte, created_at: p.created_at }));
}
function createRecurrente(a: Ambito, d: DatosRecurrente): void {
  const amb = idAmbito(a);
  getDb().prepare(`INSERT INTO plan (ambito_id, tipo, clase, concepto, importe, dia_cobro, periodicidad, meses, comentario, categoria_id, cuenta_id, registro_tipo, fin, aparte)
    VALUES (?, 'gasto', 'recurrente', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(amb, d.nombre, d.importe, d.cobro, d.periodicidad, d.meses, d.comentario,
    categoriaPorNombre(amb, d.categoria), cuentaPorNombre(amb, d.banco), a ? null : registroDeCategoria(d.categoria), d.fin ?? null, d.aparte ? 1 : 0);
}
function updateRecurrente(a: Ambito, id: number, d: DatosRecurrente): void {
  const amb = idAmbito(a);
  getDb().prepare(`UPDATE plan SET concepto = ?, importe = ?, dia_cobro = ?, periodicidad = ?, meses = ?, comentario = ?, categoria_id = ?, cuenta_id = ?, registro_tipo = ?, fin = ?, aparte = ?
    WHERE id = ? AND ambito_id = ? AND clase = 'recurrente'`).run(d.nombre, d.importe, d.cobro, d.periodicidad, d.meses, d.comentario,
    categoriaPorNombre(amb, d.categoria), cuentaPorNombre(amb, d.banco), a ? null : registroDeCategoria(d.categoria), d.fin ?? null, d.aparte ? 1 : 0, id, amb);
}
function deleteRecurrente(a: Ambito, id: number): void {
  getDb().prepare("DELETE FROM plan WHERE id = ? AND ambito_id = ? AND clase = 'recurrente'").run(id, idAmbito(a));
}

export function getPersonalSuscripciones(userId: number): PersonalSuscripcion[] {
  return getRecurrentes({ userId }).map(r => {
    const { registro_tipo, ...resto } = r;
    void registro_tipo;
    return { ...resto, user_id: userId };
  });
}
export function createPersonalSuscripcion(userId: number, data: Omit<PersonalSuscripcion, 'id' | 'user_id' | 'created_at'>): void { createRecurrente({ userId }, data); }
export function updatePersonalSuscripcion(id: number, userId: number, data: Omit<PersonalSuscripcion, 'id' | 'user_id' | 'created_at'>): void { updateRecurrente({ userId }, id, data); }
export function deletePersonalSuscripcion(id: number, userId: number): void { deleteRecurrente({ userId }, id); }

export function getHogarRecurrentes(): HogarRecurrente[] { return getRecurrentes(HOGAR); }
export function createHogarRecurrente(data: HogarRecurrenteInput): void { createRecurrente(HOGAR, data); }
export function updateHogarRecurrente(id: number, data: HogarRecurrenteInput): void { updateRecurrente(HOGAR, id, data); }
export function deleteHogarRecurrente(id: number): void { deleteRecurrente(HOGAR, id); }

// ── Ajustes de cada ámbito (ambitos.ajustes, JSON) ─────────────────────────

export function getAjustesAmbito(a: Ambito): Record<string, unknown> {
  const r = getDb().prepare('SELECT ajustes FROM ambitos WHERE id = ?').get(idAmbito(a)) as { ajustes: string } | undefined;
  try { return r ? JSON.parse(r.ajustes) as Record<string, unknown> : {}; } catch { return {}; }
}
export function setAjusteAmbito(a: Ambito, clave: string, valor: unknown): void {
  const ajustes = getAjustesAmbito(a);
  if (valor === undefined) delete ajustes[clave]; else ajustes[clave] = valor;
  getDb().prepare('UPDATE ambitos SET ajustes = ? WHERE id = ?').run(JSON.stringify(ajustes), idAmbito(a));
}

// ── Objetivo de ahorro anual (pantalla Ahorro) ─────────────────────────────

export interface AhorroMes { id: number; ahorro_id: number; mes: number; aportado: number; }
export interface Ahorro { id: number; anio: number; objetivo_anual: number; modo: ModoAhorro; meses: AhorroMes[]; }
export interface PersonalAhorro extends Ahorro { user_id: number }
export type PersonalAhorroMes = AhorroMes;
type AhorroGuardado = Record<string, { objetivo_anual: number; modo: ModoAhorro; meses: Record<string, number> }>;

function ahorroDe(a: Ambito, anio: number): Ahorro {
  const g = ((getAjustesAmbito(a).ahorro ?? {}) as AhorroGuardado)[String(anio)];
  return {
    id: anio, anio, objetivo_anual: g?.objetivo_anual ?? 0, modo: g?.modo ?? 'anual',
    meses: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, ahorro_id: anio, mes: i + 1, aportado: g?.meses?.[String(i + 1)] ?? 0 })),
  };
}
function guardarAhorro(a: Ambito, anio: number, cambio: (g: AhorroGuardado[string]) => void): void {
  const todo = { ...((getAjustesAmbito(a).ahorro ?? {}) as AhorroGuardado) };
  const g = todo[String(anio)] ?? { objetivo_anual: 0, modo: 'anual' as ModoAhorro, meses: {} };
  cambio(g);
  todo[String(anio)] = g;
  setAjusteAmbito(a, 'ahorro', todo);
}

export function getAhorro(anio: number): Ahorro { return ahorroDe(HOGAR, anio); }
export function updateAhorroObjetivo(anio: number, objetivoAnual: number, modo: ModoAhorro = 'anual'): Ahorro {
  guardarAhorro(HOGAR, anio, g => { g.objetivo_anual = objetivoAnual; g.modo = modo; });
  return getAhorro(anio);
}
export function updateAhorroMes(anio: number, mes: number, aportado: number): void {
  guardarAhorro(HOGAR, anio, g => { g.meses[String(mes)] = aportado; });
}
export function getPersonalAhorro(userId: number, anio: number): PersonalAhorro { return { ...ahorroDe({ userId }, anio), user_id: userId }; }
export function updatePersonalAhorroObjetivo(userId: number, anio: number, objetivoAnual: number, modo: ModoAhorro = 'anual'): PersonalAhorro {
  guardarAhorro({ userId }, anio, g => { g.objetivo_anual = objetivoAnual; g.modo = modo; });
  return getPersonalAhorro(userId, anio);
}
export function updatePersonalAhorroMes(userId: number, anio: number, mes: number, aportado: number): void {
  guardarAhorro({ userId }, anio, g => { g.meses[String(mes)] = aportado; });
}

// ── Huchas: las cuentas de ahorro ──────────────────────────────────────────
// Una hucha es una cuenta tipo 'ahorro'. Aportar es un traspaso hacia ella; retirar, un traspaso desde ella.

export interface Hucha {
  id: number; nombre: string; emoji: string | null;
  /** Icono de la biblioteca de categorías (id de categoryIcons); null = el de hucha */
  icono: string | null;
  saldo_inicial: number; objetivo: number | null; fecha_objetivo: string | null;
  orden: number; created_at: string;
  /** La cuenta donde está el dinero: la propia hucha */
  cuenta_id?: number | null;
  /** Saldo actual de la cuenta (lo pendiente no cuenta) */
  saldo: number;
  /** Número de aportaciones y retiradas apuntadas */
  movimientos: number;
}
interface HuchaDatos { nombre: string; icono: string | null; saldo_inicial: number; objetivo: number | null; fecha_objetivo: string | null; cuenta_id?: number | null }

export function getHuchas(a: Ambito = HOGAR): Hucha[] {
  const db = getDb();
  const amb = idAmbito(a);
  const n = new Map((db.prepare(`SELECT h.id, COUNT(mv.id) AS n FROM cuentas h JOIN movimientos mv ON mv.tipo = 'traspaso' AND (mv.cuenta_id = h.id OR mv.contracuenta_id = h.id)
    WHERE h.ambito_id = ? AND h.tipo = 'ahorro' GROUP BY h.id`).all(amb) as { id: number; n: number }[]).map(r => [r.id, r.n]));
  return saldosDeAmbito(db, amb).filter(c => c.tipo === 'ahorro')
    .sort((x, y) => x.orden - y.orden || x.id - y.id)
    .map(c => ({ id: c.id, nombre: c.nombre, emoji: null, icono: c.icono, saldo_inicial: c.saldo_inicial, objetivo: c.objetivo, fecha_objetivo: c.fecha_objetivo,
      orden: c.orden, created_at: (c as unknown as { created_at: string }).created_at, cuenta_id: c.id, saldo: c.saldo_actual, movimientos: n.get(c.id) ?? 0 }));
}
export function getHucha(id: number, a: Ambito = HOGAR): Hucha | undefined {
  return getHuchas(a).find(h => h.id === id);
}
/** Con `cuenta_id`, esa cuenta pasa a ser la hucha; si no, se crea una cuenta de ahorro */
export function createHucha(d: HuchaDatos, a: Ambito = HOGAR): number {
  const db = getDb();
  const amb = idAmbito(a);
  const existente = d.cuenta_id ? getCuenta(d.cuenta_id, a) : undefined;
  if (existente) {
    db.prepare("UPDATE cuentas SET tipo = 'ahorro', objetivo = ?, fecha_objetivo = ?, icono = COALESCE(?, icono), saldo_inicial = saldo_inicial + ? WHERE id = ?")
      .run(d.objetivo, d.fecha_objetivo, d.icono, d.saldo_inicial, existente.id);
    return existente.id;
  }
  const libre = (n: string) => !db.prepare('SELECT 1 FROM cuentas WHERE ambito_id = ? AND nombre = ?').get(amb, n);
  const nombre = libre(d.nombre) ? d.nombre : `${d.nombre} (hucha)`;
  // El saldo de una hucha cuenta todas sus aportaciones, también las de fechas anteriores a crearla
  return createCuenta(a, { nombre, color: '#10b981', tipo: 'ahorro', saldo_inicial: d.saldo_inicial, objetivo: d.objetivo, fecha_objetivo: d.fecha_objetivo, icono: d.icono, sinFechaSaldo: true });
}
export function updateHucha(id: number, d: HuchaDatos, a: Ambito = HOGAR): boolean {
  return getDb().prepare("UPDATE cuentas SET nombre = ?, icono = ?, saldo_inicial = ?, objetivo = ?, fecha_objetivo = ? WHERE id = ? AND ambito_id = ? AND tipo = 'ahorro'")
    .run(d.nombre, d.icono, d.saldo_inicial, d.objetivo, d.fecha_objetivo, id, idAmbito(a)).changes > 0;
}
export function deleteHucha(id: number, a: Ambito = HOGAR): boolean {
  if (!getHucha(id, a)) return false;
  deleteCuenta(id, a);
  return true;
}

// ── Aportaciones y retiradas de huchas ─────────────────────────────────────

export interface HuchaMovimiento {
  id: number; hucha_id: number; mes_id: number; fecha: string | null;
  /** Positivo: aportación; negativo: retirada */
  importe: number; comentario: string | null; created_at: string;
  /** 0: prevista desde el Previsto y aún sin hacer (no cuenta en el saldo) */
  hecho: number;
  hucha_nombre: string; hucha_icono: string | null;
  /** Cuenta de donde sale (o adonde vuelve) el dinero y cuenta de la hucha */
  cuenta_id?: number | null; hucha_cuenta_id?: number | null;
}
interface MovimientoDatos { hucha_id: number; fecha: string | null; importe: number; comentario: string | null; hecho?: boolean; cuenta_id?: number | null }

// La hucha es la cuenta de ahorro del traspaso: el destino si lo es (aportación), si no el origen (retirada)
const SELECT_MOV_HUCHA = `
  SELECT mv.id, h.id AS hucha_id, mv.mes_id, mv.fecha,
    CASE WHEN h.id = mv.contracuenta_id THEN mv.importe ELSE -mv.importe END AS importe,
    COALESCE(mv.comentario, NULLIF(NULLIF(NULLIF(mv.concepto, ''), 'Aportación'), 'Retirada')) AS comentario,
    mv.created_at, mv.realizado AS hecho, h.nombre AS hucha_nombre, h.icono AS hucha_icono,
    CASE WHEN h.id = mv.contracuenta_id THEN mv.cuenta_id ELSE mv.contracuenta_id END AS cuenta_id, h.id AS hucha_cuenta_id,
    m.anio, m.mes, m.bloqueado
  FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
  LEFT JOIN cuentas d ON d.id = mv.contracuenta_id AND d.tipo = 'ahorro'
  JOIN cuentas h ON h.id = COALESCE(d.id, mv.cuenta_id) AND h.tipo = 'ahorro'
  WHERE mv.tipo = 'traspaso' AND mv.ambito_id = ?`;
type FilaMovHucha = HuchaMovimiento & { anio: number; mes: number; bloqueado: number };
const sinMes = (f: FilaMovHucha): HuchaMovimiento => {
  const { anio, mes, bloqueado, ...r } = f;
  void anio; void mes; void bloqueado;
  return r;
};

export function getMovimientosMes(mesId: number, a: Ambito = HOGAR): HuchaMovimiento[] {
  return (getDb().prepare(`${SELECT_MOV_HUCHA} AND mv.mes_id = ? ORDER BY mv.fecha IS NULL, mv.fecha, mv.id`).all(idAmbito(a), mesId) as FilaMovHucha[]).map(sinMes);
}
/** Todos los movimientos de una hucha, con su mes, del más reciente al más antiguo (página de la hucha) */
export function getMovimientosHucha(huchaId: number, a: Ambito = HOGAR): FilaMovHucha[] {
  return getDb().prepare(`${SELECT_MOV_HUCHA} AND h.id = ? ORDER BY m.anio DESC, m.mes DESC, mv.fecha IS NULL, mv.fecha DESC, mv.id DESC`).all(idAmbito(a), huchaId) as FilaMovHucha[];
}
export function getMovimiento(id: number, a: Ambito = HOGAR): HuchaMovimiento | undefined {
  const r = getDb().prepare(`${SELECT_MOV_HUCHA} AND mv.id = ?`).get(idAmbito(a), id) as FilaMovHucha | undefined;
  return r ? sinMes(r) : undefined;
}
/** Columnas del traspaso: el dinero sale de `cuenta_id` (o de la principal) y entra en la hucha; al retirar, al revés */
function traspasoHucha(a: Ambito, d: MovimientoDatos): Pick<DatosMovimiento, 'cuenta_id' | 'contracuenta_id' | 'importe' | 'concepto' | 'fecha' | 'comentario'> {
  const otraPedida = d.cuenta_id ? getCuenta(d.cuenta_id, a)?.id ?? null : null;
  let otra = otraPedida ?? getCuentaPrincipal(a)?.id ?? null;
  if (otra === d.hucha_id) otra = null;
  const aporta = d.importe >= 0;
  return {
    cuenta_id: aporta ? otra : d.hucha_id, contracuenta_id: aporta ? d.hucha_id : otra, importe: Math.abs(d.importe),
    concepto: d.comentario?.trim() || (aporta ? 'Aportación' : 'Retirada'), fecha: d.fecha || null, comentario: null,
  };
}
/** Quien llama comprueba antes que la hucha y el mes son del ámbito */
/** Con fecha, va al mes que le toca por ella; `mesId` es para lo que no tiene fecha. `forzar` deja escribir en un mes bloqueado */
export function createMovimiento(mesId: number, d: MovimientoDatos, a: Ambito = HOGAR, forzar = false): number {
  return insertarMovimiento(idAmbito(a), { mes_id: mesId, tipo: 'traspaso', ...traspasoHucha(a, d), realizado: d.hecho !== false, permitir_bloqueado: forzar });
}
/** Si cambia la fecha, pasa al mes que le toca. `forzar` deja escribir en un mes bloqueado */
export function updateMovimiento(id: number, d: MovimientoDatos, a: Ambito = HOGAR, forzar = false): void {
  const prev = getMovimiento(id, a);
  if (!prev) return;
  const cuenta_id = d.cuenta_id !== undefined ? d.cuenta_id : prev.cuenta_id;
  actualizarMovimiento(idAmbito(a), id, { ...traspasoHucha(a, { ...d, cuenta_id }), permitir_bloqueado: forzar });
}
export function setMovimientoHecho(id: number, hecho: boolean, a: Ambito = HOGAR): void {
  actualizarMovimiento(idAmbito(a), id, { realizado: hecho });
}
export function deleteMovimiento(id: number, a: Ambito = HOGAR): void {
  borrarMovimiento(idAmbito(a), id);
}

// ── Ahorro previsto (plan clase 'ahorro') ──────────────────────────────────

export interface AhorroPrevisto {
  id: number; hucha_id: number; concepto: string | null; importe: number; orden: number;
  hucha_nombre: string; hucha_icono: string | null;
}
interface PrevistoDatos { hucha_id: number; concepto: string | null; importe: number }

const SELECT_PREVISTO = `SELECT p.id, p.contracuenta_id AS hucha_id, p.concepto, p.importe, p.orden, p.cuenta_id, h.nombre AS hucha_nombre, h.icono AS hucha_icono
  FROM plan p JOIN cuentas h ON h.id = p.contracuenta_id WHERE p.clase = 'ahorro' AND p.ambito_id = ?`;

export function getAhorroPrevisto(a: Ambito = HOGAR): AhorroPrevisto[] {
  return getDb().prepare(`${SELECT_PREVISTO} ORDER BY h.orden, h.id, p.orden, p.id`).all(idAmbito(a)) as AhorroPrevisto[];
}
export function getAhorroPrevistoLinea(id: number, a: Ambito = HOGAR): AhorroPrevisto | undefined {
  return getDb().prepare(`${SELECT_PREVISTO} AND p.id = ?`).get(idAmbito(a), id) as AhorroPrevisto | undefined;
}
/** Quien llama comprueba antes que la hucha es del ámbito. El dinero sale de la cuenta principal */
export function createAhorroPrevisto(d: PrevistoDatos, a: Ambito = HOGAR): number {
  const db = getDb();
  const amb = idAmbito(a);
  const { m } = db.prepare("SELECT COALESCE(MAX(orden), 0) AS m FROM plan WHERE ambito_id = ? AND clase = 'ahorro'").get(amb) as { m: number };
  const principal = getCuentaPrincipal(a)?.id ?? null;
  return Number(db.prepare(`INSERT INTO plan (ambito_id, tipo, clase, concepto, importe, cuenta_id, contracuenta_id, orden) VALUES (?, 'traspaso', 'ahorro', ?, ?, ?, ?, ?)`)
    .run(amb, d.concepto ?? '', d.importe, principal === d.hucha_id ? null : principal, d.hucha_id, m + 1).lastInsertRowid);
}
export function updateAhorroPrevisto(id: number, d: PrevistoDatos, a: Ambito = HOGAR): boolean {
  return getDb().prepare("UPDATE plan SET contracuenta_id = ?, concepto = ?, importe = ? WHERE id = ? AND ambito_id = ? AND clase = 'ahorro'")
    .run(d.hucha_id, d.concepto ?? '', d.importe, id, idAmbito(a)).changes > 0;
}
export function deleteAhorroPrevisto(id: number, a: Ambito = HOGAR): boolean {
  return getDb().prepare("DELETE FROM plan WHERE id = ? AND ambito_id = ? AND clase = 'ahorro'").run(id, idAmbito(a)).changes > 0;
}
/** Aportado y retirado por hucha y mes (para la gráfica de Huchas) */
export interface HuchaMesTotal { hucha_id: number; anio: number; mes: number; aportado: number; retirado: number }
export function getHuchasPorMes(a: Ambito = HOGAR): HuchaMesTotal[] {
  return getDb().prepare(`
    SELECT hucha_id, anio, mes,
      SUM(CASE WHEN importe > 0 THEN importe ELSE 0 END) AS aportado,
      SUM(CASE WHEN importe < 0 THEN -importe ELSE 0 END) AS retirado
    FROM (${SELECT_MOV_HUCHA}) WHERE hecho = 1
    GROUP BY hucha_id, anio, mes ORDER BY anio, mes
  `).all(idAmbito(a)) as HuchaMesTotal[];
}

/** Aportado − retirado (ya hecho) de todas las huchas en los meses de un año */
export function getAhorroNetoAnio(anio: number, a: Ambito = HOGAR): number {
  return (getDb().prepare(`SELECT COALESCE(SUM(importe), 0) AS t FROM (${SELECT_MOV_HUCHA}) WHERE anio = ? AND hecho = 1`).get(idAmbito(a), anio) as { t: number }).t;
}

// ── Personal: gastos e ingresos del Mes ────────────────────────────────────

export interface PersonalGastoMes {
  id: number;
  user_id: number;
  anio: number;
  mes: number;
  concepto: string;
  importe: number;
  categoria: string | null;
  banco: string | null;
  fecha: string | null;
  comentario: string | null;
  /** 1 si el cargo ya ha llegado */
  cobrado: number;
  created_at: string;
  categoria_id?: number | null; cuenta_id?: number | null; enlace_id?: number | null; enlace_tipo?: string | null;
}

const SELECT_MOV_PERSONAL = (tipo: 'gasto' | 'ingreso') => `SELECT mv.id, a.user_id, m.anio, m.mes, mv.concepto, mv.importe, c.nombre AS categoria, cu.nombre AS banco,
    mv.fecha, mv.comentario, mv.realizado AS cobrado, mv.created_at, mv.categoria_id, mv.cuenta_id, mv.enlace_id, mv.enlace_tipo
  FROM movimientos mv JOIN meses m ON m.id = mv.mes_id JOIN ambitos a ON a.id = mv.ambito_id
  LEFT JOIN categorias c ON c.id = mv.categoria_id LEFT JOIN cuentas cu ON cu.id = mv.cuenta_id
  WHERE mv.tipo = '${tipo}' AND mv.ambito_id = ?`;

export function getPersonalGastosMes(userId: number, anio: number, mes: number): PersonalGastoMes[] {
  return getDb().prepare(`${SELECT_MOV_PERSONAL('gasto')} AND m.anio = ? AND m.mes = ? ORDER BY mv.fecha ASC NULLS LAST, mv.id ASC`)
    .all(idAmbito({ userId }), anio, mes) as PersonalGastoMes[];
}
export function getPersonalGastoMes(id: number, userId: number): PersonalGastoMes | undefined {
  return getDb().prepare(`${SELECT_MOV_PERSONAL('gasto')} AND mv.id = ?`).get(idAmbito({ userId }), id) as PersonalGastoMes | undefined;
}

type DatosGastoPersonal = Pick<PersonalGastoMes, 'concepto' | 'importe' | 'categoria' | 'banco' | 'fecha' | 'comentario'>;
export function createPersonalGastoMes(userId: number, anio: number, mes: number, data: DatosGastoPersonal & { cobrado?: boolean; origen?: string }): number {
  const a = { userId };
  const amb = idAmbito(a);
  return insertarMovimiento(amb, {
    mes_id: idMes(a, mes, anio), tipo: 'gasto', concepto: data.concepto, importe: data.importe, categoria_id: categoriaPorNombre(amb, data.categoria),
    cuenta_id: cuentaPorNombre(amb, data.banco), fecha: data.fecha, comentario: data.comentario, realizado: !!data.cobrado, origen: data.origen,
  });
}
export function updatePersonalGastoMes(id: number, userId: number, data: DatosGastoPersonal): void {
  const amb = idAmbito({ userId });
  actualizarMovimiento(amb, id, { concepto: data.concepto, importe: data.importe, categoria_id: categoriaPorNombre(amb, data.categoria),
    cuenta_id: cuentaPorNombre(amb, data.banco), fecha: data.fecha || null, comentario: data.comentario });
}
export function setPersonalGastoMesCobrado(id: number, userId: number, cobrado: boolean): void {
  actualizarMovimiento(idAmbito({ userId }), id, { realizado: cobrado });
}
export function deletePersonalGastoMes(id: number, userId: number): void {
  borrarMovimiento(idAmbito({ userId }), id);
}

// ── Personal: meses ────────────────────────────────────────────────────────

export interface PersonalMes { id: number; user_id: number; mes: number; anio: number; bloqueado: number; autobloqueado: number; cierre: number; }

export function getPersonalMeses(userId: number): PersonalMes[] {
  return mesesDe({ userId }).map(m => ({ ...m, user_id: userId }));
}
export function getPersonalMes(userId: number, mes: number, anio: number): PersonalMes | undefined {
  const m = mesDe({ userId }, mes, anio);
  return m ? { ...m, user_id: userId } : undefined;
}
export function personalMesExists(userId: number, mes: number, anio: number): boolean {
  return !!getDb().prepare('SELECT 1 FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(idAmbito({ userId }), anio, mes);
}
export function createPersonalMes(userId: number, mes: number, anio: number): void {
  idMes({ userId }, mes, anio);
}
export function setPersonalMesBloqueado(userId: number, mes: number, anio: number, bloqueado: boolean): void {
  // Desbloquear a mano reabre el cierre, como en Hogar
  getDb().prepare(`UPDATE meses SET bloqueado = ?, autobloqueado = 1${bloqueado ? '' : ', cierre = 0'} WHERE ambito_id = ? AND anio = ? AND mes = ?`)
    .run(bloqueado ? 1 : 0, idAmbito({ userId }), anio, mes);
}
export function isPersonalMesBloqueado(userId: number, anio: number, mes: number): boolean {
  const row = getDb().prepare('SELECT bloqueado FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(idAmbito({ userId }), anio, mes) as { bloqueado: number } | undefined;
  return !!row?.bloqueado;
}
function refMovimiento(id: number, userId: number, tipo: 'gasto' | 'ingreso'): { anio: number; mes: number } | undefined {
  return getDb().prepare('SELECT m.anio, m.mes FROM movimientos mv JOIN meses m ON m.id = mv.mes_id WHERE mv.id = ? AND mv.ambito_id = ? AND mv.tipo = ?')
    .get(id, idAmbito({ userId }), tipo) as { anio: number; mes: number } | undefined;
}
export function getPersonalGastoMesRef(id: number, userId: number): { anio: number; mes: number } | undefined { return refMovimiento(id, userId, 'gasto'); }
export function getPersonalIngresoMesRef(id: number, userId: number): { anio: number; mes: number } | undefined { return refMovimiento(id, userId, 'ingreso'); }

/** Borra el mes personal con todo lo apuntado en él */
export function deletePersonalMes(userId: number, mes: number, anio: number): void {
  const db = getDb();
  const amb = idAmbito({ userId });
  db.transaction(() => {
    db.prepare('DELETE FROM movimientos WHERE ambito_id = ? AND mes_id IN (SELECT id FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?)').run(amb, amb, anio, mes);
    db.prepare('DELETE FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').run(amb, anio, mes);
  })();
}
export interface PersonalIngresoMes {
  id: number;
  user_id: number;
  anio: number;
  mes: number;
  concepto: string;
  importe: number;
  fecha: string | null;
  comentario: string | null;
  created_at: string;
  /** Cuenta donde se cobra */
  banco: string | null;
  cuenta_id?: number | null; enlace_id?: number | null; enlace_tipo?: string | null;
}

export function getPersonalIngresosMes(userId: number, anio: number, mes: number): PersonalIngresoMes[] {
  return getDb().prepare(`${SELECT_MOV_PERSONAL('ingreso')} AND m.anio = ? AND m.mes = ? ORDER BY mv.fecha ASC NULLS LAST, mv.id ASC`)
    .all(idAmbito({ userId }), anio, mes) as PersonalIngresoMes[];
}
type DatosIngresoPersonal = Pick<PersonalIngresoMes, 'concepto' | 'importe' | 'fecha' | 'comentario'> & { banco?: string | null };
export function createPersonalIngresoMes(userId: number, anio: number, mes: number, data: DatosIngresoPersonal & { origen?: string }): number {
  const a = { userId };
  const amb = idAmbito(a);
  return insertarMovimiento(amb, { mes_id: idMes(a, mes, anio), tipo: 'ingreso', concepto: data.concepto, importe: data.importe, fecha: data.fecha,
    comentario: data.comentario, cuenta_id: cuentaPorNombre(amb, data.banco), origen: data.origen });
}
export function updatePersonalIngresoMes(id: number, userId: number, data: DatosIngresoPersonal): void {
  const amb = idAmbito({ userId });
  actualizarMovimiento(amb, id, { concepto: data.concepto, importe: data.importe, fecha: data.fecha || null, comentario: data.comentario, cuenta_id: cuentaPorNombre(amb, data.banco) });
}
export function deletePersonalIngresoMes(id: number, userId: number): void {
  borrarMovimiento(idAmbito({ userId }), id);
}

// ── Personal: evolución de los últimos meses ───────────────────────────────

const NOMBRES_MESES_ES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

export interface PersonalMesEvolucion {
  anio: number;
  mes: number;
  nombre: string;
  totalIngresos: number;
  totalGastos: number;
  balance: number;
  /** Aportado − retirado de las huchas en el mes (también lo pendiente) */
  ahorroNeto: number;
  aportado: number;
  retirado: number;
  /** Aportaciones previstas aún sin hacer */
  pendiente: number;
  /** Total en huchas a fin de mes (solo lo hecho) */
  saldoHuchas: number;
  /** Lo que se dejó en cuenta al cerrar el mes anterior */
  saldoAnterior: number;
}

/** Los `limit` meses que acaban en `hasta` (por defecto, el mes en curso) */
export function getPersonalEvolucion(userId: number, limit = 6, hasta?: { anio: number; mes: number }): PersonalMesEvolucion[] {
  const db = getDb();
  const a = { userId };
  const amb = idAmbito(a);
  const tot = new Map(totalesPorMes(db, amb).map(t => [`${t.anio}-${t.mes}`, t]));
  type MovMes = { anio: number; mes: number; aportado: number; retirado: number; pendiente: number };
  const movMap = new Map((db.prepare(`
    SELECT anio, mes,
      SUM(CASE WHEN importe > 0 THEN importe ELSE 0 END) AS aportado,
      SUM(CASE WHEN importe < 0 THEN -importe ELSE 0 END) AS retirado,
      SUM(CASE WHEN hecho = 0 AND importe > 0 THEN importe ELSE 0 END) AS pendiente
    FROM (${SELECT_MOV_HUCHA}) GROUP BY anio, mes`).all(amb) as MovMes[]).map(r => [`${r.anio}-${r.mes}`, r]));
  const saldoHuchas = saldoHuchasHasta(amb);
  const cuenta = new Map([...getCuentaMeses(a).values()].map(c => [`${c.anio}-${c.mes}`, c.saldoAnterior]));

  const result: PersonalMesEvolucion[] = [];
  const now = new Date();
  let anio = hasta?.anio ?? now.getFullYear();
  let mes = hasta?.mes ?? now.getMonth() + 1;
  for (let i = 0; i < limit; i++) {
    const key = `${anio}-${mes}`;
    const t = tot.get(key);
    const totalIngresos = t?.ingresos ?? 0;
    const totalGastos = t?.gastos ?? 0;
    result.unshift({
      anio, mes,
      nombre: `${NOMBRES_MESES_ES[mes - 1].slice(0, 3)} ${anio}`,
      totalIngresos,
      totalGastos,
      balance: totalIngresos - totalGastos,
      ahorroNeto: t?.ahorro ?? 0,
      aportado: movMap.get(key)?.aportado ?? 0,
      retirado: movMap.get(key)?.retirado ?? 0,
      pendiente: movMap.get(key)?.pendiente ?? 0,
      saldoHuchas: saldoHuchas(anio, mes),
      saldoAnterior: cuenta.get(key) ?? 0,
    });
    mes--;
    if (mes === 0) { mes = 12; anio--; }
  }
  return result;
}

// ── Previsto automático (plan_auto) ────────────────────────────────────────

// 'suscripciones' es el nombre interno histórico de los Recurrentes de Personal; 'recurrentes' es el de Hogar
export type PresupuestoAutoTipo = 'suscripciones' | 'recurrentes' | 'ahorro' | 'objetivos';

export interface PresupuestoAutoConfig {
  tipo: PresupuestoAutoTipo;
  banco: string | null;
  categoria: string | null;
  redondeo: number;
  desglose: number;
}

export interface PresupuestoAutoOpts {
  redondeo?: boolean;
  desglose?: boolean;
}

const flag = (v: boolean | undefined) => (v === undefined ? null : v ? 1 : 0);

function configsAuto(a: Ambito): PresupuestoAutoConfig[] {
  return getDb().prepare(`SELECT pa.tipo, cu.nombre AS banco, c.nombre AS categoria, pa.redondeo, pa.desglose
    FROM plan_auto pa LEFT JOIN cuentas cu ON cu.id = pa.cuenta_id LEFT JOIN categorias c ON c.id = pa.categoria_id WHERE pa.ambito_id = ?`).all(idAmbito(a)) as PresupuestoAutoConfig[];
}
function upsertAuto(a: Ambito, tipo: string, banco: string | null, categoria: string | null, opts: PresupuestoAutoOpts): void {
  const amb = idAmbito(a);
  const r = flag(opts.redondeo);
  const d = flag(opts.desglose);
  getDb().prepare(
    `INSERT INTO plan_auto (ambito_id, tipo, cuenta_id, categoria_id, redondeo, desglose) VALUES (?, ?, ?, ?, COALESCE(?, 1), COALESCE(?, 0))
     ON CONFLICT(ambito_id, tipo) DO UPDATE SET cuenta_id = excluded.cuenta_id, categoria_id = excluded.categoria_id,
       redondeo = CASE WHEN ? IS NULL THEN redondeo ELSE excluded.redondeo END,
       desglose = CASE WHEN ? IS NULL THEN desglose ELSE excluded.desglose END`
  ).run(amb, tipo, cuentaPorNombre(amb, banco), categoriaPorNombre(amb, categoria), r, d, r, d);
}
export function getPresupuestoAutoConfigs(userId: number): PresupuestoAutoConfig[] { return configsAuto({ userId }); }
export function upsertPresupuestoAuto(userId: number, tipo: string, banco: string | null, categoria: string | null, opts: PresupuestoAutoOpts = {}): void {
  upsertAuto({ userId }, tipo, banco, categoria, opts);
}
export function getPresupuestoAutoConfigsHogar(): PresupuestoAutoConfig[] { return configsAuto(HOGAR); }
export function upsertPresupuestoAutoHogar(tipo: string, banco: string | null, categoria: string | null, opts: PresupuestoAutoOpts = {}): void {
  upsertAuto(HOGAR, tipo, banco, categoria, opts);
}

// ── App settings ───────────────────────────────────────────────────────────

export function getAppSetting(key: string): string | null {
  const row = getDb().prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row?.value ?? null;
}

export function setAppSetting(key: string, value: string): void {
  getDb().prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

// ── Web Push ───────────────────────────────────────────────────────────────

export type PushScope = 'hogar' | 'personal';

export interface PushSubscriptionRow {
  id: number;
  user_id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  notify_hogar: number;
  notify_personal: number;
  user_agent: string | null;
  created_at: string;
}

const scopeColumn = (scope: PushScope) => (scope === 'hogar' ? 'notify_hogar' : 'notify_personal');

export function getPushSubscription(endpoint: string, userId: number): PushSubscriptionRow | null {
  return (getDb().prepare('SELECT * FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').get(endpoint, userId) as PushSubscriptionRow | undefined) ?? null;
}

/** Guarda la suscripción del dispositivo y activa/desactiva un ámbito; devuelve la fila resultante */
export function savePushSubscription(
  userId: number,
  sub: { endpoint: string; p256dh: string; auth: string; userAgent: string | null },
  scope: PushScope,
  enabled: boolean,
): PushSubscriptionRow {
  const db = getDb();
  const col = scopeColumn(scope);
  // Un endpoint pertenece a un único navegador: si otro usuario inicia sesión en él, pasa a ser suyo
  db.prepare(
    `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, ${col}) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(endpoint) DO UPDATE SET
       notify_hogar    = CASE WHEN user_id = excluded.user_id THEN notify_hogar ELSE 0 END,
       notify_personal = CASE WHEN user_id = excluded.user_id THEN notify_personal ELSE 0 END,
       user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`
  ).run(userId, sub.endpoint, sub.p256dh, sub.auth, sub.userAgent, enabled ? 1 : 0);
  db.prepare(`UPDATE push_subscriptions SET ${col} = ? WHERE endpoint = ?`).run(enabled ? 1 : 0, sub.endpoint);
  return getPushSubscription(sub.endpoint, userId)!;
}

/**
 * Reconciliación de arranque: actualiza claves y dueño de la suscripción sin tocar sus avisos.
 * Si el navegador la rotó (`replaces`), la nueva hereda los avisos de la anterior.
 * Si el endpoint pasa a otro usuario, sus avisos se reinician (no recibe los del anterior).
 */
export function syncPushSubscription(
  userId: number,
  sub: { endpoint: string; p256dh: string; auth: string; userAgent: string | null },
  replaces: string | null,
): PushSubscriptionRow | null {
  const db = getDb();
  return db.transaction(() => {
    const previa = replaces && replaces !== sub.endpoint
      ? (db.prepare('SELECT * FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').get(replaces, userId) as PushSubscriptionRow | undefined)
      : undefined;
    if (previa) db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(replaces);
    const actual = db.prepare('SELECT user_id FROM push_subscriptions WHERE endpoint = ?').get(sub.endpoint) as { user_id: number } | undefined;
    if (!actual && !previa) return null; // Nunca se activó en este dispositivo: nada que mantener
    db.prepare(
      `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent, notify_hogar, notify_personal) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(endpoint) DO UPDATE SET
         notify_hogar    = CASE WHEN user_id = excluded.user_id THEN MAX(notify_hogar, excluded.notify_hogar) ELSE 0 END,
         notify_personal = CASE WHEN user_id = excluded.user_id THEN MAX(notify_personal, excluded.notify_personal) ELSE 0 END,
         user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent`
    ).run(userId, sub.endpoint, sub.p256dh, sub.auth, sub.userAgent, previa?.notify_hogar ?? 0, previa?.notify_personal ?? 0);
    const row = getPushSubscription(sub.endpoint, userId);
    if (row && !row.notify_hogar && !row.notify_personal) {
      db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(sub.endpoint);
      return null;
    }
    return row;
  })();
}

export function deletePushSubscriptionForUser(endpoint: string, userId: number): void {
  getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(endpoint, userId);
}

export function deletePushSubscription(endpoint: string): void {
  getDb().prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').run(endpoint);
}

/** Suscripciones que deben recibir avisos de un ámbito. Hogar: solo usuarios con acceso a Hogar */
export function getPushSubscriptionsForScope(scope: PushScope): (PushSubscriptionRow & { role: string })[] {
  const col = scopeColumn(scope);
  const rows = getDb().prepare(
    `SELECT s.*, u.role FROM push_subscriptions s JOIN users u ON u.id = s.user_id WHERE s.${col} = 1`
  ).all() as (PushSubscriptionRow & { role: string })[];
  if (scope === 'hogar' && !isHogarActivated()) return rows.filter(r => r.role === 'admin');
  return rows;
}

/** Marca un aviso como enviado; false si ya se había enviado antes */
export function markPushEnviado(clave: string): boolean {
  return getDb().prepare('INSERT OR IGNORE INTO push_enviados (clave) VALUES (?)').run(clave).changes > 0;
}

export function prunePushEnviados(dias = 90): void {
  getDb().prepare(`DELETE FROM push_enviados WHERE enviado_at < datetime('now', ?)`).run(`-${dias} days`);
}

export function isPushEnviado(clave: string): boolean {
  return !!getDb().prepare('SELECT 1 FROM push_enviados WHERE clave = ?').get(clave);
}
