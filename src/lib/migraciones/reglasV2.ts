import type Database from 'better-sqlite3';

/**
 * Fase 1: reglas con condiciones. La tabla `reglas` del modelo único tenía UNIQUE (ambito_id, clave), así que
 * cada texto solo podía ir a un sitio. SQLite no deja quitar un UNIQUE: se reconstruye la tabla con las columnas
 * de condiciones (importe, día, sentido). Las reglas que había pasan como reglas de solo texto.
 * Idempotente (no hace nada si ya tiene las columnas nuevas), en una transacción y contando las filas.
 */
export function migrarReglasV2(db: Database.Database): void {
  const cols = new Set((db.prepare('PRAGMA table_info(reglas)').all() as { name: string }[]).map(c => c.name));
  if (!cols.size || cols.has('importe_min')) return;
  db.transaction(() => {
    const antes = (db.prepare('SELECT COUNT(*) AS n FROM reglas').get() as { n: number }).n;
    db.exec(`
      CREATE TABLE reglas_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
        clave TEXT NOT NULL,
        accion TEXT NOT NULL,
        concepto TEXT,
        categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
        cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL,
        importe_min REAL,
        importe_max REAL,
        dia_min INTEGER,
        dia_max INTEGER,
        sentido TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
      );
      INSERT INTO reglas_v2 (id, ambito_id, clave, accion, concepto, categoria_id, cuenta_id, created_at, updated_at)
        SELECT id, ambito_id, clave, accion, concepto, categoria_id, cuenta_id, COALESCE(updated_at, CURRENT_TIMESTAMP), updated_at FROM reglas;
      DROP TABLE reglas;
      ALTER TABLE reglas_v2 RENAME TO reglas;
      CREATE INDEX IF NOT EXISTS idx_reglas_ambito ON reglas(ambito_id, clave);
    `);
    const despues = (db.prepare('SELECT COUNT(*) AS n FROM reglas').get() as { n: number }).n;
    if (despues !== antes) throw new Error(`Reglas: había ${antes} y quedan ${despues}`);
  })();
}
