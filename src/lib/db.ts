import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { type ModoAhorro } from './ahorro';
import { lineasRecurrentesMes, REGISTRO_LABEL, type RegistroTipo } from './recurrentes';
import { sugerirIcono } from './categoryIcons';
import type { SessionUser } from './auth-edge';
import { modeloUnicoMigrado } from './modelo/esquema';
import { migrarAlArrancar, migracionesModeloUnico } from './migraciones/arranque';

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
    pasarFijosConVencimientoARecurrentes(db);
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

function autoLockMes(db: Database.Database, m: Mes): Mes {
  if (!m.bloqueado && !m.autobloqueado && esMesVencido(m.mes, m.anio)) {
    db.prepare('UPDATE meses SET bloqueado = 1, autobloqueado = 1 WHERE id = ?').run(m.id);
    return { ...m, bloqueado: 1, autobloqueado: 1 };
  }
  return m;
}

export function getMeses(): Mes[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM meses ORDER BY anio DESC, mes DESC').all() as Mes[];
  return rows.map(m => autoLockMes(db, m));
}

export function getMes(mes: number, anio: number): Mes | undefined {
  const db = getDb();
  const row = db.prepare('SELECT * FROM meses WHERE mes = ? AND anio = ?').get(mes, anio) as Mes | undefined;
  return row ? autoLockMes(db, row) : undefined;
}

export function getOrCreateMes(mes: number, anio: number): Mes {
  const db = getDb();
  const existing = getMes(mes, anio);
  if (existing) return existing;
  const nombre = getNombreMes(mes, anio);
  // Un mes pasado creado ahora es para rellenarlo: nace desbloqueado y no se autobloquea
  db.prepare('INSERT INTO meses (nombre, mes, anio, autobloqueado) VALUES (?, ?, ?, ?)').run(nombre, mes, anio, esMesVencido(mes, anio) ? 1 : 0);
  return getMes(mes, anio)!;
}

export function setMesBloqueado(mesId: number, bloqueado: boolean): void {
  // Desbloquear a mano reabre el cierre: al volver a bloquearlo se decide otra vez con lo que quede
  getDb().prepare(`UPDATE meses SET bloqueado = ?, autobloqueado = 1${bloqueado ? '' : ', cierre = 0'} WHERE id = ?`).run(bloqueado ? 1 : 0, mesId);
}

// ── Hogar: cierre del mes y «Saldo del mes anterior» ──────────────────────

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
  type Fila = { id: number; mes: number; anio: number; nombre: string; bloqueado: number; cierre: number; neto: number };
  const rows = (a ? db.prepare(`
    SELECT m.id, m.mes, m.anio, '' AS nombre, m.bloqueado, m.cierre,
      COALESCE((SELECT SUM(importe) FROM personal_ingresos_mes WHERE user_id = m.user_id AND anio = m.anio AND mes = m.mes), 0)
      - COALESCE((SELECT SUM(importe) FROM personal_gastos_mes WHERE user_id = m.user_id AND anio = m.anio AND mes = m.mes), 0)
      - COALESCE((SELECT SUM(importe) FROM personal_hucha_movimientos WHERE mes_id = m.id), 0) AS neto
    FROM personal_meses m WHERE m.user_id = ? ORDER BY m.anio, m.mes
  `).all(a.userId) : db.prepare(`
    SELECT m.id, m.mes, m.anio, m.nombre, m.bloqueado, m.cierre,
      COALESCE((SELECT SUM(aportacion) FROM ingresos WHERE mes_id = m.id), 0)
      - COALESCE((SELECT SUM(importe) FROM gastos WHERE mes_id = m.id), 0)
      - COALESCE((SELECT SUM(importe) FROM hucha_movimientos WHERE mes_id = m.id), 0) AS neto
    FROM meses m ORDER BY m.anio, m.mes
  `).all()) as Fila[];
  const out = new Map<number, CuentaMes>();
  let prev: (CuentaMes & { clave: number }) | null = null;
  for (const r of rows) {
    const clave = claveMes(r.mes, r.anio);
    const aplica = clave >= desde;
    const saldoAnterior: number = aplica && prev && prev.clave === clave - 1 && prev.aplica && prev.cerrado ? prev.queda : 0;
    const c: CuentaMes = { mes_id: r.id, mes: r.mes, anio: r.anio, nombre: r.nombre, bloqueado: !!r.bloqueado,
      saldoAnterior, queda: Math.round((saldoAnterior + r.neto) * 100) / 100, cerrado: !!r.cierre, aplica };
    out.set(r.id, c);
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
    getDb().prepare(`UPDATE ${T(a).meses} SET cierre = 1 WHERE id = ?`).run(prev.mes_id);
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
    db.prepare(`UPDATE ${T(a).meses} SET cierre = 1, bloqueado = 1, autobloqueado = 1 WHERE id = ?`).run(mesId);
    return { ok: true as const };
  })();
}

export function isMesBloqueado(mesId: number, a: Ambito = HOGAR): boolean {
  const row = getDb().prepare(`SELECT bloqueado FROM ${T(a).meses} WHERE id = ?${a ? ' AND user_id = ?' : ''}`).get(...(a ? [mesId, a.userId] : [mesId])) as { bloqueado: number } | undefined;
  return !!row?.bloqueado;
}

/** El mes existe en el ámbito (en Personal, que es del usuario) */
export function mesDelAmbito(mesId: number, a: Ambito = HOGAR): { id: number; mes: number; anio: number } | undefined {
  return getDb().prepare(`SELECT id, mes, anio FROM ${T(a).meses} WHERE id = ?${a ? ' AND user_id = ?' : ''}`)
    .get(...(a ? [mesId, a.userId] : [mesId])) as { id: number; mes: number; anio: number } | undefined;
}

export function getMesIdDeGasto(id: number): number | undefined {
  const row = getDb().prepare('SELECT mes_id FROM gastos WHERE id = ?').get(id) as { mes_id: number } | undefined;
  return row?.mes_id;
}

export function getMesIdDeIngreso(id: number): number | undefined {
  const row = getDb().prepare('SELECT mes_id FROM ingresos WHERE id = ?').get(id) as { mes_id: number } | undefined;
  return row?.mes_id;
}

export function getGastos(mesId: number): Gasto[] {
  const db = getDb();
  return db.prepare('SELECT * FROM gastos WHERE mes_id = ? ORDER BY fecha ASC, id ASC').all(mesId) as Gasto[];
}

export function getPrestamos(mesId: number): Prestamo[] {
  const db = getDb();
  return db.prepare('SELECT * FROM prestamos WHERE mes_id = ? ORDER BY fecha ASC, id ASC').all(mesId) as Prestamo[];
}

export function getIngresos(mesId: number): Ingreso[] {
  const db = getDb();
  return db.prepare('SELECT * FROM ingresos WHERE mes_id = ? ORDER BY id ASC').all(mesId) as Ingreso[];
}

export function getCategorias(tipo: 'gasto' | 'prestamo' | 'luz' | 'agua'): Categoria[] {
  const db = getDb();
  // Las de gasto, agrupadas: por el orden del grupo (sin grupo, al final) y por nombre
  return db.prepare(`
    SELECT c.*, g.nombre AS grupo FROM categorias c LEFT JOIN categoria_grupos g ON g.id = c.grupo_id
    WHERE c.tipo = ? ORDER BY g.orden IS NULL, g.orden, g.id, c.nombre COLLATE NOCASE, c.id`).all(tipo) as Categoria[];
}

export function getFijos(tipo: 'gasto' | 'prestamo' | 'ingreso'): Fijo[] {
  const db = getDb();
  db.prepare("DELETE FROM fijos WHERE vencimiento IS NOT NULL AND substr(vencimiento, 1, 10) < ?").run(todayIso());
  return db.prepare('SELECT * FROM fijos WHERE tipo = ? ORDER BY id ASC').all(tipo) as Fijo[];
}

/** El Registro (luz o agua) que completará la línea lo decide su categoría del sistema */
export function createFijo(tipo: 'gasto' | 'prestamo' | 'ingreso', gasto: string, categoria: string | null, banco: string | null, importe: number, comentario: string | null, cobro: string | null, vencimiento: string | null): Fijo {
  const db = getDb();
  const result = db.prepare('INSERT INTO fijos (tipo, gasto, categoria, banco, importe, comentario, cobro, vencimiento, registro_tipo) VALUES (?,?,?,?,?,?,?,?,?)').run(tipo, gasto, categoria, banco, importe, comentario, cobro, vencimiento, tipo === 'gasto' ? registroDeCategoria(categoria) : null);
  return db.prepare('SELECT * FROM fijos WHERE id = ?').get(result.lastInsertRowid) as Fijo;
}

export function updateFijo(id: number, gasto: string, categoria: string | null, banco: string | null, importe: number, comentario: string | null, cobro: string | null, vencimiento: string | null) {
  const db = getDb();
  db.prepare("UPDATE fijos SET gasto=?, categoria=?, banco=?, importe=?, comentario=?, cobro=?, vencimiento=?, registro_tipo=CASE WHEN tipo='gasto' THEN ? END WHERE id=?").run(gasto, categoria, banco, importe, comentario, cobro, vencimiento, registroDeCategoria(categoria), id);
}

export function deleteFijo(id: number) {
  const db = getDb();
  db.prepare('DELETE FROM fijos WHERE id=?').run(id);
}

/** Borra el mes de Hogar con todos sus gastos, préstamos, ingresos y movimientos de huchas */
export function deleteMes(mesId: number): void {
  const db = getDb();
  db.transaction(() => {
    clearMesData(mesId);
    db.prepare('DELETE FROM hucha_movimientos WHERE mes_id = ?').run(mesId);
    db.prepare('DELETE FROM meses WHERE id = ?').run(mesId);
  })();
}

export function clearMesData(mesId: number) {
  const db = getDb();
  db.prepare('DELETE FROM gastos WHERE mes_id = ?').run(mesId);
  db.prepare('DELETE FROM prestamos WHERE mes_id = ?').run(mesId);
  db.prepare('DELETE FROM ingresos WHERE mes_id = ?').run(mesId);
  // Las aportaciones previstas sin hacer vuelven a salir del Previsto; las hechas se conservan
  db.prepare('DELETE FROM hucha_movimientos WHERE mes_id = ? AND hecho = 0').run(mesId);
}

export function applyFijosToMes(mesId: number, mes: number, anio: number) {
  const db = getDb();
  const gastosFijos = db.prepare("SELECT * FROM fijos WHERE tipo='gasto'").all() as Fijo[];
  const ingresosFijos = db.prepare("SELECT * FROM fijos WHERE tipo='ingreso'").all() as Fijo[];

  function isVencido(f: Fijo): boolean {
    if (!f.vencimiento) return false;
    const [vAnio, vMes] = f.vencimiento.split('T')[0].split('-').map(Number);
    return vAnio < anio || (vAnio === anio && vMes < mes);
  }

  function cobroFecha(cobro: string | null): string | null {
    if (!cobro) return null;
    const day = Math.min(parseInt(cobro), new Date(anio, mes, 0).getDate());
    return `${anio}-${String(mes).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  const insertGasto = db.prepare('INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, comentario) VALUES (?,?,?,?,?,?,?)');
  // Línea prevista que completará un Registro: guarda la estimación en importe_previsto
  const insertPrevista = db.prepare('INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, comentario, registro_tipo, importe_previsto) VALUES (?,?,?,?,?,?,?,?,?)');
  const insertIngreso = db.prepare('INSERT INTO ingresos (mes_id, inquilino, aportacion, comentario, banco, fecha) VALUES (?,?,?,?,?,?)');

  for (const f of gastosFijos) {
    if (isVencido(f)) continue;
    const regFijo = f.registro_tipo ?? registroDeCategoria(f.categoria);
    if (regFijo) insertPrevista.run(mesId, f.gasto, cobroFecha(f.cobro), f.categoria, f.banco, f.importe, f.comentario, regFijo, f.importe);
    else insertGasto.run(mesId, f.gasto, cobroFecha(f.cobro), f.categoria, f.banco, f.importe, f.comentario);
  }
  for (const f of ingresosFijos) {
    if (isVencido(f)) continue;
    insertIngreso.run(mesId, f.gasto, f.importe, f.comentario, f.banco, cobroFecha(f.cobro));
  }

  const autoConfigs = getPresupuestoAutoConfigsHogar();

  const recurrentesCfg = autoConfigs.find(c => c.tipo === 'recurrentes') ?? { banco: null, categoria: null };
  for (const l of lineasRecurrentesMes(getHogarRecurrentes(), recurrentesCfg, anio, mes)) {
    const regRec = l.registro_tipo ?? registroDeCategoria(l.categoria);
    if (regRec) insertPrevista.run(mesId, l.concepto, l.fecha, l.categoria, l.banco, l.importe, l.comentario, regRec, l.importe);
    else insertGasto.run(mesId, l.concepto, l.fecha, l.categoria, l.banco, l.importe, l.comentario);
  }

  // El ahorro no es un gasto: lo previsto en el Previsto entra como aportación pendiente a cada hucha
  const insertPrevistaHucha = db.prepare('INSERT INTO hucha_movimientos (hucha_id, mes_id, fecha, importe, comentario, hecho) VALUES (?, ?, NULL, ?, ?, 0)');
  for (const ap of getAhorroPrevisto()) {
    if (ap.importe > 0) insertPrevistaHucha.run(ap.hucha_id, mesId, ap.importe, ap.concepto);
  }

  // Registros ya apuntados con cobro en este mes: completan sus líneas (o crean la suya)
  vincularRegistrosPendientesMes(mes, anio);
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
  /** Total en huchas a fin de mes: saldos iniciales + movimientos hasta ese mes */
  saldoHuchas: number;
  /** Ingresos − gastos − préstamos (sin contar el ahorro) */
  balance: number;
  /** Lo que se dejó en cuenta al cerrar el mes anterior */
  saldoAnterior: number;
}

export function getBalanceHistory(limit = 6): MesBalance[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT
      m.id, m.nombre, m.mes, m.anio,
      COALESCE((SELECT SUM(aportacion) FROM ingresos WHERE mes_id = m.id), 0) AS totalIngresos,
      COALESCE((SELECT SUM(importe)    FROM gastos    WHERE mes_id = m.id), 0) AS totalGastos,
      COALESCE((SELECT SUM(importe)    FROM prestamos WHERE mes_id = m.id), 0) AS totalPrestamos,
      COALESCE((SELECT SUM(importe)    FROM hucha_movimientos WHERE mes_id = m.id), 0) AS ahorroNeto,
      COALESCE((SELECT SUM(saldo_inicial) FROM huchas), 0)
        + COALESCE((SELECT SUM(mv.importe) FROM hucha_movimientos mv JOIN meses m2 ON m2.id = mv.mes_id
                    WHERE mv.hecho = 1 AND m2.anio * 12 + m2.mes <= m.anio * 12 + m.mes), 0) AS saldoHuchas
    FROM meses m
    ORDER BY m.anio DESC, m.mes DESC
    LIMIT ?
  `).all(limit) as Array<{ id: number; nombre: string; mes: number; anio: number; totalIngresos: number; totalGastos: number; totalPrestamos: number; ahorroNeto: number; saldoHuchas: number }>;
  const cuenta = getCuentaMeses();
  return rows.map(r => ({ ...r, balance: r.totalIngresos - r.totalGastos - r.totalPrestamos, saldoAnterior: cuenta.get(r.id)?.saldoAnterior ?? 0 })).reverse();
}

export interface GastoCatTotal {
  categoria: string;
  total: number;
  color: string;
}

export function getGastosPorCategoria(mesId: number): GastoCatTotal[] {
  const db = getDb();
  const rows = db.prepare(`
    SELECT COALESCE(categoria, 'Sin categoría') AS categoria, SUM(importe) AS total
    FROM gastos WHERE mes_id = ?
    GROUP BY categoria ORDER BY total DESC
  `).all(mesId) as Array<{ categoria: string; total: number }>;
  const cats = db.prepare("SELECT nombre, color FROM categorias WHERE tipo='gasto'").all() as Array<{ nombre: string; color: string }>;
  const colorMap = Object.fromEntries(cats.map(c => [c.nombre, c.color]));
  const PALETTE = ['#6366f1','#0ea5e9','#10b981','#f97316','#f59e0b','#ec4899','#8b5cf6','#06b6d4'];
  const fuera = categoriasFueraDeInformes(null);
  return rows.filter(r => !fuera.has(r.categoria)).map((r, i) => ({ ...r, color: colorMap[r.categoria] ?? PALETTE[i % PALETTE.length] }));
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

const SIN_CATEGORIA = 'Sin categoría';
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

export function getEstadisticasGastos(filtro: EstadisticasFiltro | number = 12): EstadisticasData {
  const f: EstadisticasFiltro = typeof filtro === 'number' ? { limit: filtro } : filtro;
  const db = getDb();
  const mesesAsc = db.prepare('SELECT id, nombre, anio, mes FROM meses ORDER BY anio ASC, mes ASC')
    .all() as Array<{ id: number; nombre: string; anio: number; mes: number }>;
  const meses = filtrarMeses(mesesAsc, f);
  const cats = db.prepare("SELECT nombre, color, icono, grupo_id FROM categorias WHERE tipo='gasto' ORDER BY nombre").all() as Array<{ nombre: string; color: string; icono: string | null; grupo_id: number | null }>;
  const grupos = db.prepare('SELECT id, nombre, color, icono FROM categoria_grupos ORDER BY orden, id').all() as NonNullable<EstadisticasData['grupos']>;
  const PALETTE = ['#6366f1','#0ea5e9','#10b981','#f97316','#f59e0b','#ec4899','#8b5cf6','#06b6d4'];

  let rows: Array<{ anio: number; mes: number; categoria: string; total: number }> = [];
  if (meses.length) {
    const byId = new Map(meses.map(m => [m.id, m]));
    const placeholders = meses.map(() => '?').join(',');
    rows = (db.prepare(`
      SELECT mes_id, COALESCE(categoria, '${SIN_CATEGORIA}') AS categoria, SUM(importe) AS total
      FROM gastos WHERE mes_id IN (${placeholders})
      GROUP BY mes_id, categoria
    `).all(...meses.map(m => m.id)) as Array<{ mes_id: number; categoria: string; total: number }>)
      .map(r => ({ anio: byId.get(r.mes_id)!.anio, mes: byId.get(r.mes_id)!.mes, categoria: r.categoria, total: r.total }));
  }
  return construirEstadisticas(mesesAsc, meses, m => m.nombre, rows, cats, PALETTE, f, categoriasFueraDeInformes(null), grupos);
}

export function getPersonalEstadisticas(userId: number, filtro: EstadisticasFiltro | number = 12): EstadisticasData {
  const f: EstadisticasFiltro = typeof filtro === 'number' ? { limit: filtro } : filtro;
  const db = getDb();
  const mesesAsc = db.prepare('SELECT anio, mes FROM personal_meses WHERE user_id = ? ORDER BY anio ASC, mes ASC')
    .all(userId) as Array<{ anio: number; mes: number }>;
  const meses = filtrarMeses(mesesAsc, f);
  const cats = db.prepare('SELECT nombre, color, icono, grupo_id FROM personal_categorias WHERE user_id = ? ORDER BY nombre').all(userId) as Array<{ nombre: string; color: string; icono: string | null; grupo_id: number | null }>;
  const grupos = db.prepare('SELECT id, nombre, color, icono FROM personal_categoria_grupos WHERE user_id = ? ORDER BY orden, id').all(userId) as NonNullable<EstadisticasData['grupos']>;
  const PALETTE = ['#f97316','#10b981','#8b5cf6','#0ea5e9','#f59e0b','#ec4899','#6366f1','#06b6d4'];

  let rows: Array<{ anio: number; mes: number; categoria: string; total: number }> = [];
  if (meses.length) {
    const keys = meses.map(m => m.anio * 100 + m.mes);
    const placeholders = keys.map(() => '?').join(',');
    rows = db.prepare(`
      SELECT anio, mes, COALESCE(categoria, '${SIN_CATEGORIA}') AS categoria, SUM(importe) AS total
      FROM personal_gastos_mes
      WHERE user_id = ? AND (anio * 100 + mes) IN (${placeholders})
      GROUP BY anio, mes, categoria
    `).all(userId, ...keys) as Array<{ anio: number; mes: number; categoria: string; total: number }>;
  }
  return construirEstadisticas(mesesAsc, meses, m => `${MESES_NOMBRES_ES[m.mes - 1]} ${m.anio}`, rows, cats, PALETTE, f, categoriasFueraDeInformes({ userId }), grupos);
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
    'SELECT g.id AS gasto_id, g.registro_id, m.mes, m.anio FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE g.registro_tipo = ? AND g.registro_id IS NOT NULL'
  ).all(tipo) as (VinculoRegistro & { registro_id: number })[];
  const porRegistro = new Map(vinculos.map(v => [v.registro_id, { gasto_id: v.gasto_id, mes: v.mes, anio: v.anio }]));
  return rows.map(r => ({ ...r, vinculo: porRegistro.get(r.id) ?? null }));
}

function getRegistroBase(tipo: RegistroTipo, id: number): RegistroBase | undefined {
  return getDb().prepare(`SELECT id, nombre, anio, importe, fecha_cobro FROM ${TABLA_REGISTRO[tipo]} WHERE id = ?`).get(id) as RegistroBase | undefined;
}

function getGastoVinculado(tipo: RegistroTipo, registroId: number): (Gasto & { mes: number; anio: number; bloqueado: number }) | undefined {
  return getDb().prepare(
    'SELECT g.*, m.mes, m.anio, m.bloqueado FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE g.registro_tipo = ? AND g.registro_id = ? ORDER BY g.id LIMIT 1'
  ).get(tipo, registroId) as (Gasto & { mes: number; anio: number; bloqueado: number }) | undefined;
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
  if (g.importe_previsto == null) db.prepare('DELETE FROM gastos WHERE id = ?').run(g.id);
  else db.prepare('UPDATE gastos SET registro_id = NULL, importe = importe_previsto WHERE id = ?').run(g.id);
}

/** Categoría y banco para una línea nueva: los de la línea prevista del Previsto o la última vinculada */
function categoriaBancoRegistro(tipo: RegistroTipo): { categoria: string | null; banco: string | null } {
  const db = getDb();
  const fuente = (db.prepare("SELECT categoria, banco FROM fijos WHERE tipo = 'gasto' AND registro_tipo = ? ORDER BY id LIMIT 1").get(tipo)
    ?? db.prepare('SELECT categoria, banco FROM hogar_recurrentes WHERE registro_tipo = ? ORDER BY id LIMIT 1').get(tipo)
    ?? db.prepare('SELECT categoria, banco FROM gastos WHERE registro_tipo = ? ORDER BY id DESC LIMIT 1').get(tipo)) as { categoria: string | null; banco: string | null } | undefined;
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
          db.prepare('UPDATE gastos SET importe = ?, fecha = ? WHERE id = ?').run(reg.importe ?? 0, reg.fecha_cobro, actual.id);
        });
        return { estado: 'vinculado', mes: actual.mes, anio: actual.anio, gasto_id: actual.id, creado: false, bloqueado };
      }
      enMesDesbloqueado(actual.mes_id, () => soltarGasto(actual));
    }
    if (!reg || !destino) return { estado: 'sin_fecha' };

    const mesObj = getMes(destino.mes, destino.anio);
    if (!mesObj) return { estado: 'sin_mes', ...destino };

    let gastoId = 0;
    let creado = false;
    const bloqueado = enMesDesbloqueado(mesObj.id, () => {
      // La línea prevista o, si no la hay, un gasto de su categoría del sistema (Luz, Agua) sin registro
      const prevista = (db.prepare(
        'SELECT id FROM gastos WHERE mes_id = ? AND registro_tipo = ? AND registro_id IS NULL ORDER BY fecha ASC, id ASC LIMIT 1'
      ).get(mesObj.id, tipo) ?? db.prepare(
        'SELECT id FROM gastos WHERE mes_id = ? AND registro_tipo IS NULL AND registro_id IS NULL AND categoria = ? ORDER BY fecha ASC, id ASC LIMIT 1'
      ).get(mesObj.id, categoriaDeRegistro(tipo))) as { id: number } | undefined;
      if (prevista) {
        db.prepare('UPDATE gastos SET registro_tipo = ?, registro_id = ?, importe_previsto = COALESCE(importe_previsto, importe), importe = ?, fecha = COALESCE(?, fecha) WHERE id = ?')
          .run(tipo, registroId, reg.importe ?? 0, reg.fecha_cobro, prevista.id);
        gastoId = prevista.id;
        return;
      }
      const { categoria, banco } = categoriaBancoRegistro(tipo);
      const r = db.prepare(
        'INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, comentario, registro_tipo, registro_id) VALUES (?,?,?,?,?,?,?,?,?)'
      ).run(mesObj.id, `${REGISTRO_LABEL[tipo]} · ${reg.nombre}`, reg.fecha_cobro, categoria, banco, reg.importe ?? 0, null, tipo, registroId);
      gastoId = Number(r.lastInsertRowid);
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
    const gasto = db.prepare('SELECT g.*, m.mes, m.anio FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE g.id = ?')
      .get(gastoId) as (Gasto & { mes: number; anio: number }) | undefined;
    if (!reg || !gasto) return { estado: 'error' as const, error: 'No encontrado' };
    if (gasto.registro_id != null && !(gasto.registro_tipo === tipo && gasto.registro_id === registroId)) {
      return { estado: 'error' as const, error: 'Ese gasto ya está vinculado a otro registro' };
    }
    const actual = getGastoVinculado(tipo, registroId);
    if (actual && actual.id !== gastoId) enMesDesbloqueado(actual.mes_id, () => soltarGasto(actual));
    // Un gasto apuntado a mano conserva su importe como previsión: si se desvincula, vuelve a él
    const bloqueado = enMesDesbloqueado(gasto.mes_id, () => {
      db.prepare('UPDATE gastos SET registro_tipo = ?, registro_id = ?, importe = ?, importe_previsto = COALESCE(importe_previsto, importe) WHERE id = ?')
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
    ? (getDb().prepare('SELECT * FROM gastos WHERE mes_id = ? AND (registro_id IS NULL OR (registro_tipo = ? AND registro_id = ?)) ORDER BY fecha ASC, id ASC')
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
         AND NOT EXISTS (SELECT 1 FROM gastos g WHERE g.registro_tipo = ? AND g.registro_id = r.id)
       ORDER BY r.fecha_cobro, r.id`
    ).all(prefijo, tipo) as { id: number }[];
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
  db.prepare("INSERT INTO users (nombre, username, password_hash, role, theme) VALUES (?, ?, ?, ?, 'institucional')").run(nombre, username, passwordHash, role);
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
export function rutaInicio(u: Pick<DbUser, 'role' | 'modo_inicio'>): '/personal' | '/hogar' {
  return u.modo_inicio === 'hogar' && (u.role === 'admin' || isHogarActivated()) ? '/hogar' : '/personal';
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

// ── Personal: Categorías ───────────────────────────────────────────────────

export interface PersonalCategoria extends OpcionesCategoria { id: number; user_id: number; nombre: string; color: string; icono?: string | null; }

export function getPersonalCategorias(userId: number): PersonalCategoria[] {
  return getDb().prepare(`
    SELECT c.*, g.nombre AS grupo FROM personal_categorias c LEFT JOIN personal_categoria_grupos g ON g.id = c.grupo_id
    WHERE c.user_id = ? ORDER BY g.orden IS NULL, g.orden, g.id, c.nombre COLLATE NOCASE, c.id`).all(userId) as PersonalCategoria[];
}
export function createPersonalCategoria(userId: number, nombre: string, color: string, icono?: string | null, op: DatosOpcionesCategoria = {}): number {
  const result = getDb().prepare('INSERT INTO personal_categorias (user_id, nombre, color, icono, grupo_id, oculta, transferencia, ignorar) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(userId, nombre, color, icono || sugerirIcono(nombre), grupoValido({ userId }, op.grupo_id), op.oculta ? 1 : 0, op.transferencia ? 1 : 0, op.ignorar ? 1 : 0);
  return Number(result.lastInsertRowid);
}
export function updatePersonalCategoria(id: number, userId: number, nombre: string, color: string, icono?: string | null, op?: DatosOpcionesCategoria): void {
  const db = getDb();
  const prev = db.prepare('SELECT nombre FROM personal_categorias WHERE id = ? AND user_id = ?').get(id, userId) as { nombre: string } | undefined;
  db.prepare('UPDATE personal_categorias SET nombre = ?, color = ?, icono = COALESCE(?, icono) WHERE id = ? AND user_id = ?').run(nombre, color, icono || null, id, userId);
  if (op) setOpcionesCategoria({ userId }, id, op);
  if (prev && prev.nombre !== nombre) renombrarCategoriaEnUso({ userId }, prev.nombre, nombre);
}
export function deletePersonalCategoria(id: number, userId: number): void {
  getDb().prepare('DELETE FROM personal_categorias WHERE id = ? AND user_id = ?').run(id, userId);
}

// ── Grupos y opciones de categorías (Hogar: userId null) ──────────────────

type AmbitoCat = { userId: number } | null;
const TCAT = (a: AmbitoCat) => (a ? { c: 'personal_categorias', g: 'personal_categoria_grupos' } : { c: 'categorias', g: 'categoria_grupos' });
/** Filtro de usuario (vacío en Hogar) */
const deUsuarioCat = (a: AmbitoCat, alias?: string) => (a ? ` AND ${alias ? `${alias}.` : ''}user_id = ${Number(a.userId)}` : '');

export interface DatosOpcionesCategoria { grupo_id?: number | null; oculta?: boolean; transferencia?: boolean; ignorar?: boolean }

/** El grupo existe en el ámbito; si no, null (sin grupo) */
function grupoValido(a: AmbitoCat, grupoId: number | null | undefined): number | null {
  if (grupoId == null) return null;
  const g = getDb().prepare(`SELECT id FROM ${TCAT(a).g} WHERE id = ?${deUsuarioCat(a)}`).get(grupoId) as { id: number } | undefined;
  return g?.id ?? null;
}

export function setOpcionesCategoria(a: AmbitoCat, id: number, op: DatosOpcionesCategoria): void {
  getDb().prepare(`UPDATE ${TCAT(a).c} SET grupo_id = ?, oculta = ?, transferencia = ?, ignorar = ? WHERE id = ?${deUsuarioCat(a)}`)
    .run(grupoValido(a, op.grupo_id), op.oculta ? 1 : 0, op.transferencia ? 1 : 0, op.ignorar ? 1 : 0, id);
}

/** Lleva un cambio de nombre de categoría a todo lo que la usa (por nombre) */
export function renombrarCategoriaEnUso(a: AmbitoCat, antes: string, despues: string): void {
  const db = getDb();
  const tablas = a
    ? ['personal_gastos_fijos', 'personal_gastos_mes', 'personal_presupuesto_auto', 'personal_suscripciones']
    : ['gastos', 'fijos', 'presupuesto_auto', 'hogar_recurrentes'];
  for (const t of tablas) db.prepare(`UPDATE ${t} SET categoria = ? WHERE categoria = ?${deUsuarioCat(a)}`).run(despues, antes);
  db.prepare(`UPDATE import_reglas SET categoria = ? WHERE categoria = ? AND COALESCE(user_id, 0) = ?`).run(despues, antes, a ? a.userId : 0);
}

export function getGruposCategorias(a: AmbitoCat): GrupoCategoria[] {
  return getDb().prepare(`SELECT id, nombre, color, icono, orden FROM ${TCAT(a).g} WHERE 1 = 1${deUsuarioCat(a)} ORDER BY orden, id`).all() as GrupoCategoria[];
}
export function createGrupoCategoria(a: AmbitoCat, d: { nombre: string; color: string; icono: string | null }): number {
  const db = getDb();
  const { m } = db.prepare(`SELECT COALESCE(MAX(orden), -1) AS m FROM ${TCAT(a).g} WHERE 1 = 1${deUsuarioCat(a)}`).get() as { m: number };
  const r = a
    ? db.prepare('INSERT INTO personal_categoria_grupos (user_id, nombre, color, icono, orden) VALUES (?, ?, ?, ?, ?)').run(a.userId, d.nombre, d.color, d.icono, m + 1)
    : db.prepare('INSERT INTO categoria_grupos (nombre, color, icono, orden) VALUES (?, ?, ?, ?)').run(d.nombre, d.color, d.icono, m + 1);
  return Number(r.lastInsertRowid);
}
export function updateGrupoCategoria(a: AmbitoCat, id: number, d: { nombre: string; color: string; icono: string | null }): boolean {
  return getDb().prepare(`UPDATE ${TCAT(a).g} SET nombre = ?, color = ?, icono = ? WHERE id = ?${deUsuarioCat(a)}`).run(d.nombre, d.color, d.icono, id).changes > 0;
}
/** Borra el grupo; sus categorías quedan sin grupo */
export function deleteGrupoCategoria(a: AmbitoCat, id: number): boolean {
  const db = getDb();
  return db.transaction(() => {
    const ok = db.prepare(`DELETE FROM ${TCAT(a).g} WHERE id = ?${deUsuarioCat(a)}`).run(id).changes > 0;
    if (ok) db.prepare(`UPDATE ${TCAT(a).c} SET grupo_id = NULL WHERE grupo_id = ?${deUsuarioCat(a)}`).run(id);
    return ok;
  })();
}
/** Sube (-1) o baja (+1) un grupo un puesto */
export function moverGrupoCategoria(a: AmbitoCat, id: number, dir: -1 | 1): void {
  const db = getDb();
  db.transaction(() => {
    const grupos = getGruposCategorias(a);
    const i = grupos.findIndex(g => g.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= grupos.length) return;
    [grupos[i], grupos[j]] = [grupos[j], grupos[i]];
    const set = db.prepare(`UPDATE ${TCAT(a).g} SET orden = ? WHERE id = ?`);
    grupos.forEach((g, k) => set.run(k, g.id));
  })();
}

/** Nombre de la categoría del sistema de un Registro (Hogar) */
export function categoriaDeRegistro(tipo: RegistroTipo): string | null {
  const c = getDb().prepare("SELECT nombre FROM categorias WHERE tipo = 'gasto' AND sistema = ?").get(tipo) as { nombre: string } | undefined;
  return c?.nombre ?? null;
}
/** Registro que completa una categoría de Hogar (null si no es de sistema) */
export function registroDeCategoria(categoria: string | null | undefined): RegistroTipo | null {
  if (!categoria) return null;
  const c = getDb().prepare("SELECT sistema FROM categorias WHERE tipo = 'gasto' AND nombre = ? AND sistema IS NOT NULL").get(categoria) as { sistema: RegistroTipo } | undefined;
  return c?.sistema ?? null;
}

/** Categorías que no cuentan en los informes (tratadas como transferencia o ignoradas) */
export function categoriasFueraDeInformes(a: AmbitoCat): Set<string> {
  const filas = getDb().prepare(`SELECT nombre FROM ${TCAT(a).c} WHERE (transferencia = 1 OR ignorar = 1)${a ? '' : " AND tipo = 'gasto'"}${deUsuarioCat(a)}`).all() as { nombre: string }[];
  return new Set(filas.map(f => f.nombre));
}

// ── Personal: Bancos ───────────────────────────────────────────────────────

export type TipoCuenta = 'corriente' | 'ahorro' | 'tarjeta' | 'inversion' | 'efectivo' | 'otra';
export const TIPOS_CUENTA: TipoCuenta[] = ['corriente', 'ahorro', 'tarjeta', 'inversion', 'efectivo', 'otra'];

/** Cuenta de Personal (antes «banco»): los gastos e ingresos con su nombre son sus movimientos */
export interface PersonalBanco {
  id: number; user_id: number; nombre: string; color: string;
  tipo: TipoCuenta;
  /** Saldo al empezar el día `fecha_saldo`; lo anterior a esa fecha no cuenta */
  saldo_inicial: number;
  fecha_saldo: string | null;
  /** 1: de aquí salen por defecto las aportaciones a huchas que están en otra cuenta */
  principal: number;
}
export interface DatosCuenta { nombre: string; color: string; tipo?: TipoCuenta; saldo_inicial?: number; fecha_saldo?: string | null; principal?: boolean }

export function getPersonalBancos(userId: number): PersonalBanco[] {
  return getDb().prepare('SELECT * FROM personal_bancos WHERE user_id = ? ORDER BY principal DESC, nombre').all(userId) as PersonalBanco[];
}
export function getPersonalBanco(id: number, userId: number): PersonalBanco | undefined {
  return getDb().prepare('SELECT * FROM personal_bancos WHERE id = ? AND user_id = ?').get(id, userId) as PersonalBanco | undefined;
}
const tipoValido = (t: unknown): TipoCuenta => (TIPOS_CUENTA.includes(t as TipoCuenta) ? t as TipoCuenta : 'corriente');

export function createPersonalBanco(userId: number, d: DatosCuenta): number {
  const db = getDb();
  return db.transaction(() => {
    const hay = db.prepare('SELECT 1 FROM personal_bancos WHERE user_id = ?').get(userId);
    const principal = d.principal || !hay;
    if (principal) db.prepare('UPDATE personal_bancos SET principal = 0 WHERE user_id = ?').run(userId);
    return Number(db.prepare('INSERT INTO personal_bancos (user_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(userId, d.nombre, d.color, tipoValido(d.tipo), d.saldo_inicial ?? 0, d.fecha_saldo || todayIso(), principal ? 1 : 0).lastInsertRowid);
  })();
}
export function updatePersonalBanco(id: number, userId: number, d: DatosCuenta): void {
  const db = getDb();
  db.transaction(() => {
    const prev = getPersonalBanco(id, userId);
    if (!prev) return;
    if (d.principal) db.prepare('UPDATE personal_bancos SET principal = 0 WHERE user_id = ?').run(userId);
    db.prepare('UPDATE personal_bancos SET nombre = ?, color = ?, tipo = ?, saldo_inicial = ?, fecha_saldo = ?, principal = ? WHERE id = ? AND user_id = ?')
      .run(d.nombre, d.color, tipoValido(d.tipo ?? prev.tipo), d.saldo_inicial ?? prev.saldo_inicial, d.fecha_saldo ?? prev.fecha_saldo,
        d.principal === undefined ? prev.principal : d.principal || prev.principal ? 1 : 0, id, userId);
    if (prev.nombre !== d.nombre) {
      for (const t of ['personal_gastos_fijos', 'personal_gastos_mes', 'personal_presupuesto_auto', 'personal_ingresos_mes', 'personal_ingresos_fijos', 'personal_suscripciones']) {
        db.prepare(`UPDATE ${t} SET banco = ? WHERE banco = ? AND user_id = ?`).run(d.nombre, prev.nombre, userId);
      }
    }
  })();
}
/** Borra la cuenta y sus transferencias; si era la principal, pasa a serlo otra */
export function deletePersonalBanco(id: number, userId: number): void {
  const db = getDb();
  db.transaction(() => {
    const prev = getPersonalBanco(id, userId);
    if (!prev) return;
    db.prepare('UPDATE personal_huchas SET cuenta_id = NULL WHERE cuenta_id = ? AND user_id = ?').run(id, userId);
    db.prepare('UPDATE personal_hucha_movimientos SET cuenta_id = NULL WHERE cuenta_id = ?').run(id);
    db.prepare('DELETE FROM personal_transferencias WHERE user_id = ? AND (origen_id = ? OR destino_id = ?)').run(userId, id, id);
    db.prepare('DELETE FROM personal_bancos WHERE id = ? AND user_id = ?').run(id, userId);
    if (prev.principal) {
      db.prepare('UPDATE personal_bancos SET principal = 1 WHERE id = (SELECT id FROM personal_bancos WHERE user_id = ? ORDER BY id LIMIT 1)').run(userId);
    }
  })();
}

// ── Cuentas de Personal o de Hogar ─────────────────────────────────────────
// En Personal son personal_bancos; en Hogar, los bancos (categorías de tipo «prestamo»).

type AmbitoCuenta = { userId: number } | null;
const SELECT_CUENTA_HOGAR = "SELECT id, NULL AS user_id, nombre, color, tipo_cuenta AS tipo, saldo_inicial, fecha_saldo, principal FROM categorias WHERE tipo = 'prestamo'";

export function getCuentas(a: AmbitoCuenta): PersonalBanco[] {
  if (a) return getPersonalBancos(a.userId);
  return getDb().prepare(`${SELECT_CUENTA_HOGAR} ORDER BY principal DESC, nombre`).all() as PersonalBanco[];
}
export function getCuenta(id: number, a: AmbitoCuenta): PersonalBanco | undefined {
  if (a) return getPersonalBanco(id, a.userId);
  return getDb().prepare(`${SELECT_CUENTA_HOGAR} AND id = ?`).get(id) as PersonalBanco | undefined;
}
export function createCuenta(a: AmbitoCuenta, d: DatosCuenta): number {
  if (a) return createPersonalBanco(a.userId, d);
  const db = getDb();
  return db.transaction(() => {
    const hay = db.prepare("SELECT 1 FROM categorias WHERE tipo = 'prestamo'").get();
    const principal = d.principal || !hay;
    if (principal) db.prepare("UPDATE categorias SET principal = 0 WHERE tipo = 'prestamo'").run();
    return Number(db.prepare("INSERT INTO categorias (tipo, nombre, color, tipo_cuenta, saldo_inicial, fecha_saldo, principal) VALUES ('prestamo', ?, ?, ?, ?, ?, ?)")
      .run(d.nombre, d.color, tipoValido(d.tipo), d.saldo_inicial ?? 0, d.fecha_saldo || todayIso(), principal ? 1 : 0).lastInsertRowid);
  })();
}
export function updateCuenta(id: number, a: AmbitoCuenta, d: DatosCuenta): void {
  if (a) { updatePersonalBanco(id, a.userId, d); return; }
  const db = getDb();
  db.transaction(() => {
    const prev = getCuenta(id, null);
    if (!prev) return;
    if (d.principal) db.prepare("UPDATE categorias SET principal = 0 WHERE tipo = 'prestamo'").run();
    db.prepare("UPDATE categorias SET nombre = ?, color = ?, tipo_cuenta = ?, saldo_inicial = ?, fecha_saldo = ?, principal = ? WHERE id = ? AND tipo = 'prestamo'")
      .run(d.nombre, d.color, tipoValido(d.tipo ?? prev.tipo), d.saldo_inicial ?? prev.saldo_inicial, d.fecha_saldo ?? prev.fecha_saldo,
        d.principal === undefined ? prev.principal : d.principal || prev.principal ? 1 : 0, id);
    if (prev.nombre !== d.nombre) {
      for (const t of ['gastos', 'prestamos', 'fijos', 'presupuesto_auto', 'hogar_recurrentes']) {
        db.prepare(`UPDATE ${t} SET banco = ? WHERE banco = ?`).run(d.nombre, prev.nombre);
      }
      db.prepare('UPDATE prestamos SET categoria = ? WHERE categoria = ?').run(d.nombre, prev.nombre);
    }
  })();
}
/** Borra la cuenta y sus transferencias; si era la principal, pasa a serlo otra */
export function deleteCuenta(id: number, a: AmbitoCuenta): void {
  if (a) { deletePersonalBanco(id, a.userId); return; }
  const db = getDb();
  db.transaction(() => {
    const prev = getCuenta(id, null);
    if (!prev) return;
    db.prepare('UPDATE huchas SET cuenta_id = NULL WHERE cuenta_id = ?').run(id);
    db.prepare('UPDATE hucha_movimientos SET cuenta_id = NULL WHERE cuenta_id = ?').run(id);
    db.prepare('DELETE FROM transferencias WHERE origen_id = ? OR destino_id = ?').run(id, id);
    db.prepare("DELETE FROM categorias WHERE id = ? AND tipo = 'prestamo'").run(id);
    if (prev.principal) {
      db.prepare("UPDATE categorias SET principal = 1 WHERE id = (SELECT id FROM categorias WHERE tipo = 'prestamo' ORDER BY id LIMIT 1)").run();
    }
  })();
}

// ── Personal: Gastos Fijos ─────────────────────────────────────────────────

export interface PersonalGastoFijo {
  id: number; user_id: number; gasto: string; importe: number;
  categoria: string | null; banco: string | null;
  cobro: string | null; vencimiento: string | null; comentario: string | null;
  created_at: string;
}

export function getPersonalGastos(userId: number): PersonalGastoFijo[] {
  const db = getDb();
  db.prepare("DELETE FROM personal_gastos_fijos WHERE user_id = ? AND vencimiento IS NOT NULL AND substr(vencimiento, 1, 10) < ?").run(userId, todayIso());
  return db.prepare('SELECT * FROM personal_gastos_fijos WHERE user_id = ? ORDER BY gasto').all(userId) as PersonalGastoFijo[];
}
export function createPersonalGasto(userId: number, data: Omit<PersonalGastoFijo, 'id' | 'user_id' | 'created_at'>): void {
  getDb().prepare(
    'INSERT INTO personal_gastos_fijos (user_id, gasto, importe, categoria, banco, cobro, vencimiento, comentario) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, data.gasto, data.importe, data.categoria, data.banco, data.cobro, data.vencimiento, data.comentario);
}
export function updatePersonalGasto(id: number, userId: number, data: Omit<PersonalGastoFijo, 'id' | 'user_id' | 'created_at'>): void {
  getDb().prepare(
    'UPDATE personal_gastos_fijos SET gasto = ?, importe = ?, categoria = ?, banco = ?, cobro = ?, vencimiento = ?, comentario = ? WHERE id = ? AND user_id = ?'
  ).run(data.gasto, data.importe, data.categoria, data.banco, data.cobro, data.vencimiento, data.comentario, id, userId);
}
export function deletePersonalGasto(id: number, userId: number): void {
  getDb().prepare('DELETE FROM personal_gastos_fijos WHERE id = ? AND user_id = ?').run(id, userId);
}

// ── Personal: Ingresos Fijos ──────────────────────────────────────────────

export interface PersonalIngresoFijo {
  id: number; user_id: number; concepto: string; importe: number;
  comentario: string | null; created_at: string;
  /** Cuenta donde se cobra */
  banco: string | null;
  /** Día del mes en que se cobra ('1'–'31'); null si no tiene */
  cobro?: string | null;
}

export function getPersonalIngresosFijos(userId: number): PersonalIngresoFijo[] {
  return getDb().prepare('SELECT * FROM personal_ingresos_fijos WHERE user_id = ? ORDER BY concepto').all(userId) as PersonalIngresoFijo[];
}
export function createPersonalIngresoFijo(userId: number, data: Omit<PersonalIngresoFijo, 'id' | 'user_id' | 'created_at'>): void {
  getDb().prepare(
    'INSERT INTO personal_ingresos_fijos (user_id, concepto, importe, comentario, banco, cobro) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(userId, data.concepto, data.importe, data.comentario, data.banco ?? null, data.cobro ?? null);
}
export function updatePersonalIngresoFijo(id: number, userId: number, data: Omit<PersonalIngresoFijo, 'id' | 'user_id' | 'created_at'>): void {
  getDb().prepare(
    'UPDATE personal_ingresos_fijos SET concepto = ?, importe = ?, comentario = ?, banco = ?, cobro = ? WHERE id = ? AND user_id = ?'
  ).run(data.concepto, data.importe, data.comentario, data.banco ?? null, data.cobro ?? null, id, userId);
}
export function deletePersonalIngresoFijo(id: number, userId: number): void {
  getDb().prepare('DELETE FROM personal_ingresos_fijos WHERE id = ? AND user_id = ?').run(id, userId);
}

/**
 * Los gastos fijos con vencimiento (préstamos, hipoteca…) pasan a ser Recurrentes con fecha de fin,
 * cada uno en su propia línea del Mes. Se usa en la migración y al importar copias anteriores.
 */
export function pasarFijosConVencimientoARecurrentes(db: Database.Database = getDb()): void {
  // Los fijos guardan el día de cobro («25»); los recurrentes, la fecha de un cobro: se toma enero de este año
  const fechaCobro = (c: string | null) => (c && /^\d{1,2}$/.test(c.trim()) && Number(c) >= 1 && Number(c) <= 31
    ? `${new Date().getFullYear()}-01-${c.trim().padStart(2, '0')}` : c);
  db.transaction(() => {
    const hogar = db.prepare("SELECT * FROM fijos WHERE tipo = 'gasto' AND vencimiento IS NOT NULL AND vencimiento <> ''").all() as
      { id: number; gasto: string; importe: number; categoria: string | null; banco: string | null; cobro: string | null; vencimiento: string; comentario: string | null; registro_tipo: string | null }[];
    const insH = db.prepare("INSERT INTO hogar_recurrentes (nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, registro_tipo, fin, aparte) VALUES (?, ?, ?, 'mensual', NULL, ?, ?, ?, ?, ?, 1)");
    for (const f of hogar) {
      insH.run(f.gasto, f.importe, fechaCobro(f.cobro), f.comentario, f.categoria, f.banco, f.registro_tipo, f.vencimiento.slice(0, 10));
      db.prepare('DELETE FROM fijos WHERE id = ?').run(f.id);
    }
    const personal = db.prepare("SELECT * FROM personal_gastos_fijos WHERE vencimiento IS NOT NULL AND vencimiento <> ''").all() as
      { id: number; user_id: number; gasto: string; importe: number; categoria: string | null; banco: string | null; cobro: string | null; vencimiento: string; comentario: string | null }[];
    const insP = db.prepare("INSERT INTO personal_suscripciones (user_id, nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, fin, aparte) VALUES (?, ?, ?, ?, 'mensual', NULL, ?, ?, ?, ?, 1)");
    for (const f of personal) {
      insP.run(f.user_id, f.gasto, f.importe, fechaCobro(f.cobro), f.comentario, f.categoria, f.banco, f.vencimiento.slice(0, 10));
      db.prepare('DELETE FROM personal_gastos_fijos WHERE id = ?').run(f.id);
    }
  })();
}

// ── Personal: Suscripciones ────────────────────────────────────────────────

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

export function getPersonalSuscripciones(userId: number): PersonalSuscripcion[] {
  return getDb().prepare('SELECT * FROM personal_suscripciones WHERE user_id = ? ORDER BY nombre').all(userId) as PersonalSuscripcion[];
}
export function createPersonalSuscripcion(userId: number, data: Omit<PersonalSuscripcion, 'id' | 'user_id' | 'created_at'>): void {
  getDb().prepare(
    'INSERT INTO personal_suscripciones (user_id, nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, fin, aparte) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, data.nombre, data.importe, data.cobro, data.periodicidad, data.meses, data.comentario, data.categoria, data.banco, data.fin ?? null, data.aparte ? 1 : 0);
}
export function updatePersonalSuscripcion(id: number, userId: number, data: Omit<PersonalSuscripcion, 'id' | 'user_id' | 'created_at'>): void {
  getDb().prepare(
    'UPDATE personal_suscripciones SET nombre = ?, importe = ?, cobro = ?, periodicidad = ?, meses = ?, comentario = ?, categoria = ?, banco = ?, fin = ?, aparte = ? WHERE id = ? AND user_id = ?'
  ).run(data.nombre, data.importe, data.cobro, data.periodicidad, data.meses, data.comentario, data.categoria, data.banco, data.fin ?? null, data.aparte ? 1 : 0, id, userId);
}
export function deletePersonalSuscripcion(id: number, userId: number): void {
  getDb().prepare('DELETE FROM personal_suscripciones WHERE id = ? AND user_id = ?').run(id, userId);
}

// ── Hogar: Recurrentes ─────────────────────────────────────────────────────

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

export function getHogarRecurrentes(): HogarRecurrente[] {
  return getDb().prepare('SELECT * FROM hogar_recurrentes ORDER BY nombre').all() as HogarRecurrente[];
}
export function createHogarRecurrente(data: HogarRecurrenteInput): void {
  getDb().prepare(
    'INSERT INTO hogar_recurrentes (nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, registro_tipo, fin, aparte) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(data.nombre, data.importe, data.cobro, data.periodicidad, data.meses, data.comentario, data.categoria, data.banco, registroDeCategoria(data.categoria), data.fin ?? null, data.aparte ? 1 : 0);
}
export function updateHogarRecurrente(id: number, data: HogarRecurrenteInput): void {
  getDb().prepare(
    'UPDATE hogar_recurrentes SET nombre = ?, importe = ?, cobro = ?, periodicidad = ?, meses = ?, comentario = ?, categoria = ?, banco = ?, registro_tipo = ?, fin = ?, aparte = ? WHERE id = ?'
  ).run(data.nombre, data.importe, data.cobro, data.periodicidad, data.meses, data.comentario, data.categoria, data.banco, registroDeCategoria(data.categoria), data.fin ?? null, data.aparte ? 1 : 0, id);
}
export function deleteHogarRecurrente(id: number): void {
  getDb().prepare('DELETE FROM hogar_recurrentes WHERE id = ?').run(id);
}

// ── Personal: Ahorro ───────────────────────────────────────────────────────

export interface PersonalAhorro {
  id: number; user_id: number; anio: number; objetivo_anual: number; modo: ModoAhorro;
  meses: PersonalAhorroMes[];
}
export interface PersonalAhorroMes { id: number; ahorro_id: number; mes: number; aportado: number; }

export function getPersonalAhorro(userId: number, anio: number): PersonalAhorro {
  const db = getDb();
  let row = db.prepare('SELECT * FROM personal_ahorro WHERE user_id = ? AND anio = ?').get(userId, anio) as Omit<PersonalAhorro, 'meses'> | null;
  if (!row) {
    db.prepare('INSERT INTO personal_ahorro (user_id, anio, objetivo_anual) VALUES (?, ?, 0)').run(userId, anio);
    row = db.prepare('SELECT * FROM personal_ahorro WHERE user_id = ? AND anio = ?').get(userId, anio) as Omit<PersonalAhorro, 'meses'>;
  }
  // Ensure all 12 months exist
  for (let m = 1; m <= 12; m++) {
    db.prepare('INSERT OR IGNORE INTO personal_ahorro_mes (ahorro_id, mes, aportado) VALUES (?, ?, 0)').run(row.id, m);
  }
  const meses = db.prepare('SELECT * FROM personal_ahorro_mes WHERE ahorro_id = ? ORDER BY mes').all(row.id) as PersonalAhorroMes[];
  return { ...row, meses };
}

export function updatePersonalAhorroObjetivo(userId: number, anio: number, objetivoAnual: number, modo: ModoAhorro = 'anual'): PersonalAhorro {
  const db = getDb();
  db.prepare('INSERT INTO personal_ahorro (user_id, anio, objetivo_anual, modo) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, anio) DO UPDATE SET objetivo_anual = excluded.objetivo_anual, modo = excluded.modo').run(userId, anio, objetivoAnual, modo);
  return getPersonalAhorro(userId, anio);
}

export function updatePersonalAhorroMes(userId: number, anio: number, mes: number, aportado: number): void {
  const db = getDb();
  const row = db.prepare('SELECT id FROM personal_ahorro WHERE user_id = ? AND anio = ?').get(userId, anio) as { id: number } | null;
  if (!row) return;
  db.prepare('INSERT INTO personal_ahorro_mes (ahorro_id, mes, aportado) VALUES (?, ?, ?) ON CONFLICT(ahorro_id, mes) DO UPDATE SET aportado = excluded.aportado').run(row.id, mes, aportado);
}

// ── Personal: Objetivos de ahorro ──────────────────────────────────────────

export interface PersonalAhorroObjetivo {
  id: number; user_id: number; nombre: string; objetivo: number;
  fecha_objetivo: string; aportado: number; emoji: string | null; created_at: string;
}

export function getPersonalAhorroObjetivos(userId: number): PersonalAhorroObjetivo[] {
  return getDb().prepare('SELECT * FROM personal_ahorro_objetivos WHERE user_id = ? ORDER BY fecha_objetivo').all(userId) as PersonalAhorroObjetivo[];
}
export function createPersonalAhorroObjetivo(userId: number, data: { nombre: string; objetivo: number; fecha_objetivo: string; emoji: string | null }): void {
  getDb().prepare(
    'INSERT INTO personal_ahorro_objetivos (user_id, nombre, objetivo, fecha_objetivo, emoji) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, data.nombre, data.objetivo, data.fecha_objetivo, data.emoji);
}
export function updatePersonalAhorroObjetivoDatos(id: number, userId: number, data: { nombre: string; objetivo: number; fecha_objetivo: string; emoji: string | null }): void {
  getDb().prepare(
    'UPDATE personal_ahorro_objetivos SET nombre = ?, objetivo = ?, fecha_objetivo = ?, emoji = ? WHERE id = ? AND user_id = ?'
  ).run(data.nombre, data.objetivo, data.fecha_objetivo, data.emoji, id, userId);
}
export function updatePersonalAhorroObjetivoAportado(id: number, userId: number, aportado: number): void {
  getDb().prepare('UPDATE personal_ahorro_objetivos SET aportado = ? WHERE id = ? AND user_id = ?').run(aportado, id, userId);
}
export function deletePersonalAhorroObjetivo(id: number, userId: number): void {
  getDb().prepare('DELETE FROM personal_ahorro_objetivos WHERE id = ? AND user_id = ?').run(id, userId);
}

// ── Hogar: Ahorro anual ─────────────────────────────────────────────────────

export interface Ahorro {
  id: number; anio: number; objetivo_anual: number; modo: ModoAhorro;
  meses: AhorroMes[];
}
export interface AhorroMes { id: number; ahorro_id: number; mes: number; aportado: number; }

export function getAhorro(anio: number): Ahorro {
  const db = getDb();
  let row = db.prepare('SELECT * FROM ahorro WHERE anio = ?').get(anio) as Omit<Ahorro, 'meses'> | null;
  if (!row) {
    db.prepare('INSERT INTO ahorro (anio, objetivo_anual) VALUES (?, 0)').run(anio);
    row = db.prepare('SELECT * FROM ahorro WHERE anio = ?').get(anio) as Omit<Ahorro, 'meses'>;
  }
  // Ensure all 12 months exist
  for (let m = 1; m <= 12; m++) {
    db.prepare('INSERT OR IGNORE INTO ahorro_mes (ahorro_id, mes, aportado) VALUES (?, ?, 0)').run(row.id, m);
  }
  const meses = db.prepare('SELECT * FROM ahorro_mes WHERE ahorro_id = ? ORDER BY mes').all(row.id) as AhorroMes[];
  return { ...row, meses };
}

export function updateAhorroObjetivo(anio: number, objetivoAnual: number, modo: ModoAhorro = 'anual'): Ahorro {
  const db = getDb();
  db.prepare('INSERT INTO ahorro (anio, objetivo_anual, modo) VALUES (?, ?, ?) ON CONFLICT(anio) DO UPDATE SET objetivo_anual = excluded.objetivo_anual, modo = excluded.modo').run(anio, objetivoAnual, modo);
  return getAhorro(anio);
}

export function updateAhorroMes(anio: number, mes: number, aportado: number): void {
  const db = getDb();
  const row = db.prepare('SELECT id FROM ahorro WHERE anio = ?').get(anio) as { id: number } | null;
  if (!row) return;
  db.prepare('INSERT INTO ahorro_mes (ahorro_id, mes, aportado) VALUES (?, ?, ?) ON CONFLICT(ahorro_id, mes) DO UPDATE SET aportado = excluded.aportado').run(row.id, mes, aportado);
}

// ── Huchas (Hogar y Personal) ─────────────────────────────────────────────

/** Dónde viven las huchas: Hogar (compartidas, null) o el Personal de un usuario */
export type Ambito = { userId: number } | null;
export const HOGAR: Ambito = null;

function T(a: Ambito) {
  return a
    ? { h: 'personal_huchas', mv: 'personal_hucha_movimientos', ap: 'personal_ahorro_previsto', meses: 'personal_meses' }
    : { h: 'huchas', mv: 'hucha_movimientos', ap: 'ahorro_previsto', meses: 'meses' };
}
/** Filtro de usuario sobre el alias de la hucha (vacío en Hogar) */
const deUsuario = (a: Ambito, alias = 'h') => (a ? ` AND ${alias}.user_id = ${Number(a.userId)}` : '');

export interface Hucha {
  id: number; nombre: string; emoji: string | null;
  /** Icono de la biblioteca de categorías (id de categoryIcons); null = el de hucha */
  icono: string | null;
  saldo_inicial: number; objetivo: number | null; fecha_objetivo: string | null;
  orden: number; created_at: string;
  /** Personal: cuenta donde está el dinero de la hucha */
  cuenta_id?: number | null;
  /** Saldo actual: saldo inicial + aportaciones − retiradas ya hechas (las pendientes no cuentan) */
  saldo: number;
  /** Número de aportaciones y retiradas apuntadas */
  movimientos: number;
}
interface HuchaDatos { nombre: string; icono: string | null; saldo_inicial: number; objetivo: number | null; fecha_objetivo: string | null; cuenta_id?: number | null }
/** La cuenta es del ámbito; si no, null */
const cuentaDe = (a: Ambito, id: number | null | undefined) => (id ? getCuenta(id, a)?.id ?? null : null);

const selectHucha = (a: Ambito) => `
  SELECT h.*,
    h.saldo_inicial + COALESCE((SELECT SUM(importe) FROM ${T(a).mv} WHERE hucha_id = h.id AND hecho = 1), 0) AS saldo,
    (SELECT COUNT(*) FROM ${T(a).mv} WHERE hucha_id = h.id) AS movimientos
  FROM ${T(a).h} h WHERE 1 = 1${deUsuario(a)}`;

export function getHuchas(a: Ambito = HOGAR): Hucha[] {
  return getDb().prepare(`${selectHucha(a)} ORDER BY h.orden, h.id`).all() as Hucha[];
}
export function getHucha(id: number, a: Ambito = HOGAR): Hucha | undefined {
  return getDb().prepare(`${selectHucha(a)} AND h.id = ?`).get(id) as Hucha | undefined;
}
export function createHucha(d: HuchaDatos, a: Ambito = HOGAR): number {
  const db = getDb();
  const { m } = db.prepare(`SELECT COALESCE(MAX(orden), 0) AS m FROM ${T(a).h} h WHERE 1 = 1${deUsuario(a)}`).get() as { m: number };
  if (a) {
    return Number(db.prepare(
      'INSERT INTO personal_huchas (user_id, nombre, icono, saldo_inicial, objetivo, fecha_objetivo, orden, cuenta_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(a.userId, d.nombre, d.icono, d.saldo_inicial, d.objetivo, d.fecha_objetivo, m + 1, cuentaDe(a, d.cuenta_id)).lastInsertRowid);
  }
  return Number(db.prepare(
    'INSERT INTO huchas (nombre, icono, saldo_inicial, objetivo, fecha_objetivo, orden, cuenta_id) VALUES (?, ?, ?, ?, ?, ?, ?)'
  ).run(d.nombre, d.icono, d.saldo_inicial, d.objetivo, d.fecha_objetivo, m + 1, cuentaDe(a, d.cuenta_id)).lastInsertRowid);
}
export function updateHucha(id: number, d: HuchaDatos, a: Ambito = HOGAR): boolean {
  if (d.cuenta_id !== undefined) {
    if (a) getDb().prepare('UPDATE personal_huchas SET cuenta_id = ? WHERE id = ? AND user_id = ?').run(cuentaDe(a, d.cuenta_id), id, a.userId);
    else getDb().prepare('UPDATE huchas SET cuenta_id = ? WHERE id = ?').run(cuentaDe(a, d.cuenta_id), id);
  }
  return getDb().prepare(
    `UPDATE ${T(a).h} AS h SET nombre = ?, icono = ?, saldo_inicial = ?, objetivo = ?, fecha_objetivo = ? WHERE id = ?${deUsuario(a)}`
  ).run(d.nombre, d.icono, d.saldo_inicial, d.objetivo, d.fecha_objetivo, id).changes > 0;
}
export function deleteHucha(id: number, a: Ambito = HOGAR): boolean {
  return getDb().prepare(`DELETE FROM ${T(a).h} AS h WHERE id = ?${deUsuario(a)}`).run(id).changes > 0;
}

// ── Movimientos de huchas ─────────────────────────────────────────────────

export interface HuchaMovimiento {
  id: number; hucha_id: number; mes_id: number; fecha: string | null;
  /** Positivo: aportación; negativo: retirada */
  importe: number; comentario: string | null; created_at: string;
  /** 0: prevista desde el Previsto y aún sin hacer (no cuenta en el saldo) */
  hecho: number;
  hucha_nombre: string; hucha_icono: string | null;
  /** Personal: cuenta de donde sale el dinero (null: la principal) y cuenta donde está la hucha */
  cuenta_id?: number | null; hucha_cuenta_id?: number | null;
}
interface MovimientoDatos { hucha_id: number; fecha: string | null; importe: number; comentario: string | null; hecho?: boolean; cuenta_id?: number | null }

const selectMov = (a: Ambito) => `
  SELECT mv.*, h.nombre AS hucha_nombre, h.icono AS hucha_icono, h.cuenta_id AS hucha_cuenta_id
  FROM ${T(a).mv} mv JOIN ${T(a).h} h ON h.id = mv.hucha_id WHERE 1 = 1${deUsuario(a)}`;

export function getMovimientosMes(mesId: number, a: Ambito = HOGAR): HuchaMovimiento[] {
  return getDb().prepare(`${selectMov(a)} AND mv.mes_id = ? ORDER BY mv.fecha IS NULL, mv.fecha, mv.id`).all(mesId) as HuchaMovimiento[];
}
/** Todos los movimientos de una hucha, con su mes, del más reciente al más antiguo (página de la hucha) */
export function getMovimientosHucha(huchaId: number, a: Ambito = HOGAR): (HuchaMovimiento & { anio: number; mes: number; bloqueado: number })[] {
  return getDb().prepare(`
    SELECT mv.*, h.nombre AS hucha_nombre, h.icono AS hucha_icono, h.cuenta_id AS hucha_cuenta_id, m.anio, m.mes, m.bloqueado
    FROM ${T(a).mv} mv JOIN ${T(a).h} h ON h.id = mv.hucha_id JOIN ${T(a).meses} m ON m.id = mv.mes_id
    WHERE mv.hucha_id = ?${deUsuario(a)}
    ORDER BY m.anio DESC, m.mes DESC, mv.fecha IS NULL, mv.fecha DESC, mv.id DESC`).all(huchaId) as (HuchaMovimiento & { anio: number; mes: number; bloqueado: number })[];
}
export function getMovimiento(id: number, a: Ambito = HOGAR): HuchaMovimiento | undefined {
  return getDb().prepare(`${selectMov(a)} AND mv.id = ?`).get(id) as HuchaMovimiento | undefined;
}
/** Quien llama comprueba antes que la hucha y el mes son del ámbito */
export function createMovimiento(mesId: number, d: MovimientoDatos, a: Ambito = HOGAR): number {
  const id = Number(getDb().prepare(
    `INSERT INTO ${T(a).mv} (hucha_id, mes_id, fecha, importe, comentario, hecho) VALUES (?, ?, ?, ?, ?, ?)`
  ).run(d.hucha_id, mesId, d.fecha, d.importe, d.comentario, d.hecho === false ? 0 : 1).lastInsertRowid);
  if (d.cuenta_id) getDb().prepare(`UPDATE ${T(a).mv} SET cuenta_id = ? WHERE id = ?`).run(cuentaDe(a, d.cuenta_id), id);
  return id;
}
/** Con `mesId`, lo pasa también a ese mes (quien llama comprueba que es del ámbito y no está bloqueado) */
export function updateMovimiento(id: number, d: MovimientoDatos, a: Ambito = HOGAR, mesId?: number): void {
  getDb().prepare(`UPDATE ${T(a).mv} SET hucha_id = ?, fecha = ?, importe = ?, comentario = ?, mes_id = COALESCE(?, mes_id) WHERE id = ?`)
    .run(d.hucha_id, d.fecha, d.importe, d.comentario, mesId ?? null, id);
  if (d.cuenta_id !== undefined) getDb().prepare(`UPDATE ${T(a).mv} SET cuenta_id = ? WHERE id = ?`).run(cuentaDe(a, d.cuenta_id), id);
}
export function setMovimientoHecho(id: number, hecho: boolean, a: Ambito = HOGAR): void {
  getDb().prepare(`UPDATE ${T(a).mv} SET hecho = ? WHERE id = ?`).run(hecho ? 1 : 0, id);
}
export function deleteMovimiento(id: number, a: Ambito = HOGAR): void {
  getDb().prepare(`DELETE FROM ${T(a).mv} WHERE id = ?`).run(id);
}

// ── Ahorro previsto (Previsto) ─────────────────────────────────────────

export interface AhorroPrevisto {
  id: number; hucha_id: number; concepto: string | null; importe: number; orden: number;
  hucha_nombre: string; hucha_icono: string | null;
}
interface PrevistoDatos { hucha_id: number; concepto: string | null; importe: number }

const selectPrevisto = (a: Ambito) => `
  SELECT ap.*, h.nombre AS hucha_nombre, h.icono AS hucha_icono
  FROM ${T(a).ap} ap JOIN ${T(a).h} h ON h.id = ap.hucha_id WHERE 1 = 1${deUsuario(a)}`;

export function getAhorroPrevisto(a: Ambito = HOGAR): AhorroPrevisto[] {
  return getDb().prepare(`${selectPrevisto(a)} ORDER BY h.orden, h.id, ap.orden, ap.id`).all() as AhorroPrevisto[];
}
export function getAhorroPrevistoLinea(id: number, a: Ambito = HOGAR): AhorroPrevisto | undefined {
  return getDb().prepare(`${selectPrevisto(a)} AND ap.id = ?`).get(id) as AhorroPrevisto | undefined;
}
/** Quien llama comprueba antes que la hucha es del ámbito */
export function createAhorroPrevisto(d: PrevistoDatos, a: Ambito = HOGAR): number {
  const db = getDb();
  const { m } = db.prepare(`SELECT COALESCE(MAX(ap.orden), 0) AS m FROM ${T(a).ap} ap JOIN ${T(a).h} h ON h.id = ap.hucha_id WHERE 1 = 1${deUsuario(a)}`).get() as { m: number };
  return Number(db.prepare(`INSERT INTO ${T(a).ap} (hucha_id, concepto, importe, orden) VALUES (?, ?, ?, ?)`)
    .run(d.hucha_id, d.concepto, d.importe, m + 1).lastInsertRowid);
}
export function updateAhorroPrevisto(id: number, d: PrevistoDatos, a: Ambito = HOGAR): boolean {
  if (!getAhorroPrevistoLinea(id, a)) return false;
  return getDb().prepare(`UPDATE ${T(a).ap} SET hucha_id = ?, concepto = ?, importe = ? WHERE id = ?`)
    .run(d.hucha_id, d.concepto, d.importe, id).changes > 0;
}
export function deleteAhorroPrevisto(id: number, a: Ambito = HOGAR): boolean {
  if (!getAhorroPrevistoLinea(id, a)) return false;
  return getDb().prepare(`DELETE FROM ${T(a).ap} WHERE id = ?`).run(id).changes > 0;
}
/** Al crear (o sobrescribir) un Mes: cada línea del ahorro previsto entra como aportación pendiente */
export function insertarAhorroPrevistoMes(mesId: number, a: Ambito = HOGAR): void {
  const ins = getDb().prepare(`INSERT INTO ${T(a).mv} (hucha_id, mes_id, fecha, importe, comentario, hecho) VALUES (?, ?, NULL, ?, ?, 0)`);
  for (const l of getAhorroPrevisto(a)) ins.run(l.hucha_id, mesId, l.importe, l.concepto);
}

/** Aportado y retirado por hucha y mes (para la gráfica de Huchas) */
export interface HuchaMesTotal { hucha_id: number; anio: number; mes: number; aportado: number; retirado: number }
export function getHuchasPorMes(a: Ambito = HOGAR): HuchaMesTotal[] {
  return getDb().prepare(`
    SELECT mv.hucha_id, m.anio, m.mes,
      SUM(CASE WHEN mv.importe > 0 THEN mv.importe ELSE 0 END) AS aportado,
      SUM(CASE WHEN mv.importe < 0 THEN -mv.importe ELSE 0 END) AS retirado
    FROM ${T(a).mv} mv JOIN ${T(a).meses} m ON m.id = mv.mes_id JOIN ${T(a).h} h ON h.id = mv.hucha_id
    WHERE mv.hecho = 1${deUsuario(a)}
    GROUP BY mv.hucha_id, m.anio, m.mes ORDER BY m.anio, m.mes
  `).all() as HuchaMesTotal[];
}

/** Aportado − retirado (ya hecho) de todas las huchas en los meses de un año */
export function getAhorroNetoAnio(anio: number, a: Ambito = HOGAR): number {
  const r = getDb().prepare(`
    SELECT COALESCE(SUM(mv.importe), 0) AS t FROM ${T(a).mv} mv JOIN ${T(a).meses} m ON m.id = mv.mes_id JOIN ${T(a).h} h ON h.id = mv.hucha_id
    WHERE m.anio = ? AND mv.hecho = 1${deUsuario(a)}
  `).get(anio) as { t: number };
  return r.t;
}

/**
 * Convierte en aportaciones a huchas los gastos de Hogar que en realidad eran ahorro: los de la
 * categoría «Ahorro» (o la configurada para las filas de ahorro del Previsto) y las filas
 * automáticas «Ahorro mensual», «Objetivos» y «Huchas». Cada banco da nombre a su hucha («Ahorro»
 * si no tiene). Después quita esas categorías de gasto si ya nadie las usa. Devuelve cuántos convirtió.
 */
export function convertirGastosAhorro(db: Database.Database = getDb()): number {
  const autoCats = (db.prepare("SELECT categoria FROM presupuesto_auto WHERE tipo IN ('ahorro', 'objetivos') AND categoria IS NOT NULL").all() as { categoria: string }[])
    .map(r => r.categoria.toLowerCase());
  const cats = new Set(['ahorro', ...autoCats]);
  const conceptos = new Set(['ahorro mensual', 'objetivos', 'huchas']);
  const gastos = (db.prepare('SELECT id, mes_id, gasto, fecha, importe, categoria, banco, comentario, registro_tipo FROM gastos').all() as
    Array<{ id: number; mes_id: number; gasto: string; fecha: string | null; importe: number; categoria: string | null; banco: string | null; comentario: string | null; registro_tipo: string | null }>)
    .filter(g => !g.registro_tipo && ((g.categoria && cats.has(g.categoria.toLowerCase())) || conceptos.has(g.gasto.trim().toLowerCase())));
  if (!gastos.length) return 0;

  const huchaId = new Map<string, number>();
  const idHucha = (nombre: string) => {
    if (huchaId.has(nombre)) return huchaId.get(nombre)!;
    const ex = db.prepare('SELECT id FROM huchas WHERE nombre = ?').get(nombre) as { id: number } | undefined;
    let id = ex?.id;
    if (id == null) {
      const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM huchas').get() as { m: number };
      id = Number(db.prepare('INSERT INTO huchas (nombre, saldo_inicial, orden) VALUES (?, 0, ?)').run(nombre, m + 1).lastInsertRowid);
    }
    huchaId.set(nombre, id);
    return id;
  };
  const insert = db.prepare('INSERT INTO hucha_movimientos (hucha_id, mes_id, fecha, importe, comentario) VALUES (?, ?, ?, ?, ?)');
  const borrar = db.prepare('DELETE FROM gastos WHERE id = ?');
  for (const g of gastos) {
    const concepto = g.gasto.trim();
    // Las filas automáticas solo traían el texto que generaba la app: no se conserva
    const automatica = conceptos.has(concepto.toLowerCase());
    const comentario = automatica ? null
      : [concepto.toLowerCase() === 'ahorro' ? null : concepto, g.comentario?.trim()].filter(Boolean).join(' · ') || null;
    insert.run(idHucha(g.banco?.trim() || 'Ahorro'), g.mes_id, g.fecha, g.importe, comentario);
    borrar.run(g.id);
  }
  // Las categorías de ahorro dejan de tener sentido como gasto
  for (const c of db.prepare("SELECT id, nombre FROM categorias WHERE tipo = 'gasto'").all() as { id: number; nombre: string }[]) {
    if (!cats.has(c.nombre.toLowerCase())) continue;
    const enUso = db.prepare(`SELECT 1 FROM gastos WHERE categoria = ? UNION ALL SELECT 1 FROM fijos WHERE categoria = ?
      UNION ALL SELECT 1 FROM hogar_recurrentes WHERE categoria = ? LIMIT 1`).get(c.nombre, c.nombre, c.nombre);
    if (!enUso) db.prepare('DELETE FROM categorias WHERE id = ?').run(c.id);
  }
  db.prepare("UPDATE presupuesto_auto SET categoria = NULL WHERE tipo IN ('ahorro', 'objetivos')").run();
  return gastos.length;
}

/** Clave para juntar conceptos casi iguales: sin tildes ni mayúsculas, sin palabras de relleno
 *  y sin la vocal final («Ahorro conjunta» = «Ahorro conjunto», «Fondo INDEX» = «Fondo Index») */
function claveConcepto(s: string): string {
  const relleno = new Set(['ahorro', 'ahorros', 'ahorrar', 'fondo', 'de', 'del', 'para', 'el', 'la', 'los', 'las']);
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/)
    .filter(w => w && !relleno.has(w)).map(w => (w.length > 3 ? w.replace(/[aeo]$/, '') : w)).join(' ');
}

/**
 * Personal: convierte en aportaciones a huchas los gastos de ahorro de un usuario (categoría
 * «Ahorro» o la de sus filas automáticas de ahorro, y las filas «Ahorro mensual» y «Objetivos»).
 * Una hucha por concepto, juntando los casi iguales; los fijos de ahorro pasan al ahorro previsto.
 */
export function convertirGastosAhorroPersonal(userId: number, db: Database.Database = getDb()): number {
  const autoCats = (db.prepare("SELECT categoria FROM personal_presupuesto_auto WHERE user_id = ? AND tipo IN ('ahorro', 'objetivos') AND categoria IS NOT NULL").all(userId) as { categoria: string }[])
    .map(r => r.categoria.toLowerCase());
  const cats = new Set(['ahorro', ...autoCats]);
  const automaticos = new Set(['ahorro mensual', 'objetivos']);
  const esAhorro = (categoria: string | null, concepto: string) =>
    (categoria != null && cats.has(categoria.toLowerCase())) || automaticos.has(concepto.trim().toLowerCase());
  type GastoAhorro = { id: number; anio: number; mes: number; concepto: string; fecha: string | null; importe: number; categoria: string | null; comentario: string | null; cobrado: number };
  const gastos = (db.prepare('SELECT id, anio, mes, concepto, fecha, importe, categoria, comentario, cobrado FROM personal_gastos_mes WHERE user_id = ? ORDER BY anio, mes, id').all(userId) as GastoAhorro[])
    .filter(g => esAhorro(g.categoria, g.concepto));
  const fijos = (db.prepare('SELECT id, gasto, importe, categoria, comentario FROM personal_gastos_fijos WHERE user_id = ? ORDER BY id').all(userId) as
    Array<{ id: number; gasto: string; importe: number; categoria: string | null; comentario: string | null }>).filter(f => esAhorro(f.categoria, f.gasto));

  // Nombre de cada hucha: el concepto más usado del grupo (a igualdad, el más reciente)
  const grupos = new Map<string, Map<string, number>>();
  for (const c of [...gastos.map(g => g.concepto.trim()), ...fijos.map(f => f.gasto.trim())]) {
    const k = claveConcepto(c);
    const g = grupos.get(k) ?? new Map<string, number>();
    g.set(c, (g.get(c) ?? 0) + 1);
    grupos.set(k, g);
  }
  const ids = new Map<string, number>();
  const idHucha = (concepto: string) => {
    const k = claveConcepto(concepto);
    if (ids.has(k)) return ids.get(k)!;
    const nombre = [...grupos.get(k)!.entries()].reduce((a, b) => (b[1] >= a[1] ? b : a))[0];
    const ex = db.prepare('SELECT id FROM personal_huchas WHERE user_id = ? AND nombre = ?').get(userId, nombre) as { id: number } | undefined;
    let id = ex?.id;
    if (id == null) {
      const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM personal_huchas WHERE user_id = ?').get(userId) as { m: number };
      id = Number(db.prepare('INSERT INTO personal_huchas (user_id, nombre, saldo_inicial, orden) VALUES (?, ?, 0, ?)').run(userId, nombre, m + 1).lastInsertRowid);
    }
    ids.set(k, id);
    return id;
  };

  const mesId = (anio: number, mes: number) => {
    db.prepare('INSERT OR IGNORE INTO personal_meses (user_id, mes, anio) VALUES (?, ?, ?)').run(userId, mes, anio);
    return (db.prepare('SELECT id FROM personal_meses WHERE user_id = ? AND mes = ? AND anio = ?').get(userId, mes, anio) as { id: number }).id;
  };
  const insert = db.prepare('INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, comentario, hecho) VALUES (?, ?, ?, ?, ?, ?)');
  const borrar = db.prepare('DELETE FROM personal_gastos_mes WHERE id = ?');
  for (const g of gastos) {
    const concepto = g.concepto.trim();
    const hucha = idHucha(concepto);
    const nombre = (db.prepare('SELECT nombre FROM personal_huchas WHERE id = ?').get(hucha) as { nombre: string }).nombre;
    // Las filas automáticas solo traían el texto que generaba la app: no se conserva
    const comentario = automaticos.has(concepto.toLowerCase()) ? null
      : [concepto.toLowerCase() === nombre.toLowerCase() ? null : concepto, g.comentario?.trim()].filter(Boolean).join(' · ') || null;
    // En los meses pasados ya está hecha; en el actual o futuros, solo si el cargo ya vino
    const hecho = esMesVencido(g.mes, g.anio) || g.cobrado ? 1 : 0;
    insert.run(hucha, mesId(g.anio, g.mes), g.fecha, g.importe, comentario, hecho);
    borrar.run(g.id);
  }
  const insPrevisto = db.prepare('INSERT INTO personal_ahorro_previsto (hucha_id, concepto, importe, orden) VALUES (?, ?, ?, ?)');
  fijos.forEach((f, i) => {
    insPrevisto.run(idHucha(f.gasto.trim()), f.comentario?.trim() || null, f.importe, i + 1);
    db.prepare('DELETE FROM personal_gastos_fijos WHERE id = ?').run(f.id);
  });

  // Las categorías de ahorro dejan de tener sentido como gasto
  for (const c of db.prepare('SELECT id, nombre FROM personal_categorias WHERE user_id = ?').all(userId) as { id: number; nombre: string }[]) {
    if (!cats.has(c.nombre.toLowerCase())) continue;
    const enUso = db.prepare(`SELECT 1 FROM personal_gastos_mes WHERE user_id = ? AND categoria = ? UNION ALL
      SELECT 1 FROM personal_gastos_fijos WHERE user_id = ? AND categoria = ? UNION ALL
      SELECT 1 FROM personal_suscripciones WHERE user_id = ? AND categoria = ? LIMIT 1`).get(userId, c.nombre, userId, c.nombre, userId, c.nombre);
    if (!enUso) db.prepare('DELETE FROM personal_categorias WHERE id = ?').run(c.id);
  }
  db.prepare("UPDATE personal_presupuesto_auto SET categoria = NULL WHERE user_id = ? AND tipo IN ('ahorro', 'objetivos')").run(userId);
  return gastos.length;
}

// ── Personal: Gastos de mes ────────────────────────────────────────────────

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
}

export function getPersonalGastosMes(userId: number, anio: number, mes: number): PersonalGastoMes[] {
  return getDb().prepare(
    'SELECT * FROM personal_gastos_mes WHERE user_id = ? AND anio = ? AND mes = ? ORDER BY fecha ASC NULLS LAST, id ASC'
  ).all(userId, anio, mes) as PersonalGastoMes[];
}

export function createPersonalGastoMes(
  userId: number, anio: number, mes: number,
  data: Pick<PersonalGastoMes, 'concepto' | 'importe' | 'categoria' | 'banco' | 'fecha' | 'comentario'>
): void {
  getDb().prepare(
    'INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, comentario) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, anio, mes, data.concepto, data.importe, data.categoria, data.banco, data.fecha, data.comentario);
}

export function updatePersonalGastoMes(
  id: number, userId: number,
  data: Pick<PersonalGastoMes, 'concepto' | 'importe' | 'categoria' | 'banco' | 'fecha' | 'comentario'>
): void {
  getDb().prepare(
    'UPDATE personal_gastos_mes SET concepto = ?, importe = ?, categoria = ?, banco = ?, fecha = ?, comentario = ? WHERE id = ? AND user_id = ?'
  ).run(data.concepto, data.importe, data.categoria, data.banco, data.fecha, data.comentario, id, userId);
}

export function setPersonalGastoMesCobrado(id: number, userId: number, cobrado: boolean): void {
  getDb().prepare('UPDATE personal_gastos_mes SET cobrado = ? WHERE id = ? AND user_id = ?').run(cobrado ? 1 : 0, id, userId);
}

export function deletePersonalGastoMes(id: number, userId: number): void {
  getDb().prepare('DELETE FROM personal_gastos_mes WHERE id = ? AND user_id = ?').run(id, userId);
}

// ── Personal: Meses creados ────────────────────────────────────────────────

export interface PersonalMes { id: number; user_id: number; mes: number; anio: number; bloqueado: number; autobloqueado: number; cierre: number; }

function autoLockPersonalMes(db: Database.Database, m: PersonalMes): PersonalMes {
  if (!m.bloqueado && !m.autobloqueado && esMesVencido(m.mes, m.anio)) {
    db.prepare('UPDATE personal_meses SET bloqueado = 1, autobloqueado = 1 WHERE id = ?').run(m.id);
    return { ...m, bloqueado: 1, autobloqueado: 1 };
  }
  return m;
}

export function getPersonalMeses(userId: number): PersonalMes[] {
  const db = getDb();
  const rows = db.prepare(
    'SELECT * FROM personal_meses WHERE user_id = ? ORDER BY anio DESC, mes DESC'
  ).all(userId) as PersonalMes[];
  return rows.map(m => autoLockPersonalMes(db, m));
}

export function getPersonalMes(userId: number, mes: number, anio: number): PersonalMes | undefined {
  const db = getDb();
  const row = db.prepare('SELECT * FROM personal_meses WHERE user_id = ? AND mes = ? AND anio = ?').get(userId, mes, anio) as PersonalMes | undefined;
  return row ? autoLockPersonalMes(db, row) : undefined;
}

export function personalMesExists(userId: number, mes: number, anio: number): boolean {
  return !!getDb().prepare('SELECT 1 FROM personal_meses WHERE user_id = ? AND mes = ? AND anio = ?').get(userId, mes, anio);
}

export function createPersonalMes(userId: number, mes: number, anio: number): void {
  // Un mes pasado creado ahora es para rellenarlo: nace desbloqueado y no se autobloquea
  getDb().prepare('INSERT OR IGNORE INTO personal_meses (user_id, mes, anio, autobloqueado) VALUES (?, ?, ?, ?)').run(userId, mes, anio, esMesVencido(mes, anio) ? 1 : 0);
}

export function setPersonalMesBloqueado(userId: number, mes: number, anio: number, bloqueado: boolean): void {
  // Desbloquear a mano reabre el cierre, como en Hogar
  getDb().prepare(`UPDATE personal_meses SET bloqueado = ?, autobloqueado = 1${bloqueado ? '' : ', cierre = 0'} WHERE user_id = ? AND mes = ? AND anio = ?`).run(bloqueado ? 1 : 0, userId, mes, anio);
}

/** Al sobrescribir un mes con el Previsto se quitan sus aportaciones aún pendientes */
export function clearPersonalMesPrevistas(userId: number, mes: number, anio: number): void {
  getDb().prepare(`DELETE FROM personal_hucha_movimientos WHERE hecho = 0 AND mes_id IN
    (SELECT id FROM personal_meses WHERE user_id = ? AND mes = ? AND anio = ?)`).run(userId, mes, anio);
}

export function isPersonalMesBloqueado(userId: number, anio: number, mes: number): boolean {
  const row = getDb().prepare('SELECT bloqueado FROM personal_meses WHERE user_id = ? AND mes = ? AND anio = ?').get(userId, mes, anio) as { bloqueado: number } | undefined;
  return !!row?.bloqueado;
}

export function getPersonalGastoMesRef(id: number, userId: number): { anio: number; mes: number } | undefined {
  return getDb().prepare('SELECT anio, mes FROM personal_gastos_mes WHERE id = ? AND user_id = ?').get(id, userId) as { anio: number; mes: number } | undefined;
}

export function getPersonalIngresoMesRef(id: number, userId: number): { anio: number; mes: number } | undefined {
  return getDb().prepare('SELECT anio, mes FROM personal_ingresos_mes WHERE id = ? AND user_id = ?').get(id, userId) as { anio: number; mes: number } | undefined;
}

/** Borra el mes personal con todos sus gastos e ingresos */
export function deletePersonalMes(userId: number, mes: number, anio: number): void {
  const db = getDb();
  db.transaction(() => {
    clearPersonalMesGastos(userId, mes, anio);
    clearPersonalMesIngresos(userId, mes, anio);
    db.prepare('DELETE FROM personal_meses WHERE user_id = ? AND mes = ? AND anio = ?').run(userId, mes, anio);
  })();
}

export function clearPersonalMesGastos(userId: number, mes: number, anio: number): void {
  getDb().prepare('DELETE FROM personal_gastos_mes WHERE user_id = ? AND mes = ? AND anio = ?').run(userId, mes, anio);
}

export function clearPersonalMesIngresos(userId: number, mes: number, anio: number): void {
  getDb().prepare('DELETE FROM personal_ingresos_mes WHERE user_id = ? AND mes = ? AND anio = ?').run(userId, mes, anio);
}

// ── Personal: Ingresos de mes ──────────────────────────────────────────────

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
}

export function getPersonalIngresosMes(userId: number, anio: number, mes: number): PersonalIngresoMes[] {
  return getDb().prepare(
    'SELECT * FROM personal_ingresos_mes WHERE user_id = ? AND anio = ? AND mes = ? ORDER BY fecha ASC NULLS LAST, id ASC'
  ).all(userId, anio, mes) as PersonalIngresoMes[];
}

export function createPersonalIngresoMes(
  userId: number, anio: number, mes: number,
  data: Pick<PersonalIngresoMes, 'concepto' | 'importe' | 'fecha' | 'comentario'> & { banco?: string | null }
): void {
  getDb().prepare(
    'INSERT INTO personal_ingresos_mes (user_id, anio, mes, concepto, importe, fecha, comentario, banco) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  ).run(userId, anio, mes, data.concepto, data.importe, data.fecha, data.comentario, data.banco ?? null);
}

export function updatePersonalIngresoMes(
  id: number, userId: number,
  data: Pick<PersonalIngresoMes, 'concepto' | 'importe' | 'fecha' | 'comentario'> & { banco?: string | null }
): void {
  getDb().prepare(
    'UPDATE personal_ingresos_mes SET concepto = ?, importe = ?, fecha = ?, comentario = ?, banco = ? WHERE id = ? AND user_id = ?'
  ).run(data.concepto, data.importe, data.fecha, data.comentario, data.banco ?? null, id, userId);
}

export function deletePersonalIngresoMes(id: number, userId: number): void {
  getDb().prepare('DELETE FROM personal_ingresos_mes WHERE id = ? AND user_id = ?').run(id, userId);
}

// ── Personal: Evolución histórica ─────────────────────────────────────────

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
  const ingresos = db.prepare('SELECT anio, mes, SUM(importe) AS total FROM personal_ingresos_mes WHERE user_id = ? GROUP BY anio, mes').all(userId) as { anio: number; mes: number; total: number }[];
  const gastos   = db.prepare('SELECT anio, mes, SUM(importe) AS total FROM personal_gastos_mes   WHERE user_id = ? GROUP BY anio, mes').all(userId) as { anio: number; mes: number; total: number }[];

  const ingMap = Object.fromEntries(ingresos.map(r => [`${r.anio}-${r.mes}`, r.total]));
  const gasMap = Object.fromEntries(gastos.map(r =>   [`${r.anio}-${r.mes}`, r.total]));
  type MovMes = { anio: number; mes: number; neto: number; aportado: number; retirado: number; pendiente: number; hecho: number };
  const movs = db.prepare(`
    SELECT m.anio, m.mes, SUM(mv.importe) AS neto,
      SUM(CASE WHEN mv.importe > 0 THEN mv.importe ELSE 0 END) AS aportado,
      SUM(CASE WHEN mv.importe < 0 THEN -mv.importe ELSE 0 END) AS retirado,
      SUM(CASE WHEN mv.hecho = 0 AND mv.importe > 0 THEN mv.importe ELSE 0 END) AS pendiente,
      SUM(CASE WHEN mv.hecho = 1 THEN mv.importe ELSE 0 END) AS hecho
    FROM personal_hucha_movimientos mv JOIN personal_meses m ON m.id = mv.mes_id
    WHERE m.user_id = ? GROUP BY m.anio, m.mes
  `).all(userId) as MovMes[];
  const movMap = Object.fromEntries(movs.map(r => [`${r.anio}-${r.mes}`, r]));
  const { inicial } = db.prepare('SELECT COALESCE(SUM(saldo_inicial), 0) AS inicial FROM personal_huchas WHERE user_id = ?').get(userId) as { inicial: number };
  const saldoHasta = (anio: number, mes: number) => inicial
    + movs.filter(r => r.anio * 12 + r.mes <= anio * 12 + mes).reduce((t, r) => t + r.hecho, 0);
  const cuenta = new Map([...getCuentaMeses({ userId }).values()].map(c => [`${c.anio}-${c.mes}`, c.saldoAnterior]));

  // Los últimos `limit` meses hasta `hasta` (o el mes en curso)
  const result: PersonalMesEvolucion[] = [];
  const now = new Date();
  let anio = hasta?.anio ?? now.getFullYear();
  let mes  = hasta?.mes ?? now.getMonth() + 1;

  for (let i = 0; i < limit; i++) {
    const key = `${anio}-${mes}`;
    const totalIngresos = ingMap[key] ?? 0;
    const totalGastos   = gasMap[key] ?? 0;
    result.unshift({
      anio, mes,
      nombre: `${NOMBRES_MESES_ES[mes - 1].slice(0, 3)} ${anio}`,
      totalIngresos,
      totalGastos,
      balance: totalIngresos - totalGastos,
      ahorroNeto: movMap[key]?.neto ?? 0,
      aportado: movMap[key]?.aportado ?? 0,
      retirado: movMap[key]?.retirado ?? 0,
      pendiente: movMap[key]?.pendiente ?? 0,
      saldoHuchas: saldoHasta(anio, mes),
      saldoAnterior: cuenta.get(key) ?? 0,
    });
    mes--;
    if (mes === 0) { mes = 12; anio--; }
  }

  return result;
}

// ── Personal: Previsto auto-config ─────────────────────────────────────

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

export function getPresupuestoAutoConfigs(userId: number): PresupuestoAutoConfig[] {
  return getDb().prepare(
    'SELECT tipo, banco, categoria, redondeo, desglose FROM personal_presupuesto_auto WHERE user_id = ?'
  ).all(userId) as PresupuestoAutoConfig[];
}

export function upsertPresupuestoAuto(userId: number, tipo: string, banco: string | null, categoria: string | null, opts: PresupuestoAutoOpts = {}): void {
  const r = flag(opts.redondeo);
  const d = flag(opts.desglose);
  getDb().prepare(
    `INSERT INTO personal_presupuesto_auto (user_id, tipo, banco, categoria, redondeo, desglose) VALUES (?, ?, ?, ?, COALESCE(?, 1), COALESCE(?, 0))
     ON CONFLICT(user_id, tipo) DO UPDATE SET banco = excluded.banco, categoria = excluded.categoria,
       redondeo = CASE WHEN ? IS NULL THEN redondeo ELSE excluded.redondeo END,
       desglose = CASE WHEN ? IS NULL THEN desglose ELSE excluded.desglose END`
  ).run(userId, tipo, banco, categoria, r, d, r, d);
}

// ── Hogar: Previsto auto-config ─────────────────────────────────────────

export function getPresupuestoAutoConfigsHogar(): PresupuestoAutoConfig[] {
  return getDb().prepare('SELECT tipo, banco, categoria, redondeo, desglose FROM presupuesto_auto').all() as PresupuestoAutoConfig[];
}

export function upsertPresupuestoAutoHogar(tipo: string, banco: string | null, categoria: string | null, opts: PresupuestoAutoOpts = {}): void {
  const r = flag(opts.redondeo);
  const d = flag(opts.desglose);
  getDb().prepare(
    `INSERT INTO presupuesto_auto (tipo, banco, categoria, redondeo, desglose) VALUES (?, ?, ?, COALESCE(?, 1), COALESCE(?, 0))
     ON CONFLICT(tipo) DO UPDATE SET banco = excluded.banco, categoria = excluded.categoria,
       redondeo = CASE WHEN ? IS NULL THEN redondeo ELSE excluded.redondeo END,
       desglose = CASE WHEN ? IS NULL THEN desglose ELSE excluded.desglose END`
  ).run(tipo, banco, categoria, r, d, r, d);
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
