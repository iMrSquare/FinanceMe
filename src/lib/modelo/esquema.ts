import type Database from 'better-sqlite3';

/**
 * Esquema del modelo único (Fase 0): Personal y Hogar en las mismas tablas, separados por `ambito_id`.
 * Todas las referencias son por id. Las tablas antiguas (`personal_*`, `gastos`, `ingresos`, `huchas`…) se quedan
 * intactas y sin usar; `meses` y `categorias` antiguas se renombran a `hogar_meses_v1` y `hogar_categorias_v1`
 * al migrar (ver migraciones/modeloUnico.ts), porque las nuevas usan esos nombres.
 */

export const MARCA_MODELO_UNICO = 'modelo_unico_v1';

export const ESQUEMA_MODELO_UNICO = `
  CREATE TABLE IF NOT EXISTS ambitos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tipo TEXT NOT NULL CHECK (tipo IN ('personal', 'hogar')),
    nombre TEXT NOT NULL,
    -- Dueño del ámbito Personal (NULL en el Hogar)
    user_id INTEGER UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    -- Ajustes del ámbito en JSON (inicio del mes, cortes, cierre…)
    ajustes TEXT NOT NULL DEFAULT '{}',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  -- Un solo Hogar por instalación
  CREATE UNIQUE INDEX IF NOT EXISTS idx_ambitos_hogar ON ambitos(tipo) WHERE tipo = 'hogar';

  CREATE TABLE IF NOT EXISTS miembros (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    rol TEXT NOT NULL DEFAULT 'editar' CHECK (rol IN ('ver', 'editar')),
    -- Nombre con el que aparecen sus aportaciones en el Hogar
    nombre_visible TEXT NOT NULL,
    UNIQUE (ambito_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS cuentas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    nombre TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#64748b',
    tipo TEXT NOT NULL DEFAULT 'corriente',
    saldo_inicial REAL NOT NULL DEFAULT 0,
    -- Saldo al empezar ese día; lo anterior no cuenta
    fecha_saldo TEXT,
    principal INTEGER NOT NULL DEFAULT 0,
    -- Entra en «Dinero en cuentas» (la principal siempre)
    suma_en_total INTEGER NOT NULL DEFAULT 1,
    -- Cuenta de ahorro con objetivo (las antiguas huchas)
    objetivo REAL,
    fecha_objetivo TEXT,
    icono TEXT,
    orden INTEGER NOT NULL DEFAULT 0,
    -- Otros nombres con los que sale en los extractos, separados por comas (p. ej. «Revolut Ltd, R. Conjunta»)
    alias TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (ambito_id, nombre)
  );

  CREATE TABLE IF NOT EXISTS grupos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    nombre TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#64748b',
    icono TEXT,
    orden INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS categorias (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    nombre TEXT NOT NULL,
    color TEXT NOT NULL DEFAULT '#6366f1',
    icono TEXT,
    grupo_id INTEGER REFERENCES grupos(id) ON DELETE SET NULL,
    oculta INTEGER NOT NULL DEFAULT 0,
    transferencia INTEGER NOT NULL DEFAULT 0,
    ignorar INTEGER NOT NULL DEFAULT 0,
    -- 'luz' | 'agua': la usan los registros de suministros
    sistema TEXT,
    UNIQUE (ambito_id, nombre)
  );

  CREATE TABLE IF NOT EXISTS meses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    anio INTEGER NOT NULL,
    mes INTEGER NOT NULL CHECK (mes BETWEEN 1 AND 12),
    bloqueado INTEGER NOT NULL DEFAULT 0,
    autobloqueado INTEGER NOT NULL DEFAULT 0,
    cierre INTEGER NOT NULL DEFAULT 0,
    UNIQUE (ambito_id, anio, mes)
  );

  CREATE TABLE IF NOT EXISTS movimientos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    mes_id INTEGER NOT NULL REFERENCES meses(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('gasto', 'ingreso', 'traspaso')),
    -- Gasto/ingreso: su cuenta (NULL = sin cuenta). Traspaso: de dónde sale (NULL = de fuera)
    cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL,
    -- Traspaso: adónde va
    contracuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL,
    fecha TEXT,
    importe REAL NOT NULL DEFAULT 0,
    concepto TEXT NOT NULL DEFAULT '',
    categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
    -- Aportación de un miembro al Hogar
    miembro_id INTEGER REFERENCES miembros(id) ON DELETE SET NULL,
    -- Ya ha pasado por el banco (el antiguo cobrado / hecho)
    realizado INTEGER NOT NULL DEFAULT 1,
    comentario TEXT,
    -- Movimiento gemelo en el otro ámbito y por qué ('aportacion' | 'pagado_por_mi')
    enlace_id INTEGER REFERENCES movimientos(id) ON DELETE SET NULL,
    enlace_tipo TEXT,
    -- Importado: hash de cuenta, fecha, importe, texto del banco y orden entre iguales (ver importacion.ts)
    huella TEXT,
    -- Traspaso importado desde las dos cuentas: la huella de la línea de la otra cuenta
    huella_contra TEXT,
    origen TEXT NOT NULL DEFAULT 'manual',
    registro_tipo TEXT,
    registro_id INTEGER,
    importe_previsto REAL,
    -- De qué fila antigua viene ('tabla:id'), para la verificación de la migración
    legado TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_movimientos_mes ON movimientos(mes_id);
  CREATE INDEX IF NOT EXISTS idx_movimientos_ambito ON movimientos(ambito_id, tipo);
  CREATE INDEX IF NOT EXISTS idx_movimientos_cuenta ON movimientos(cuenta_id);
  CREATE INDEX IF NOT EXISTS idx_movimientos_contracuenta ON movimientos(contracuenta_id);
  CREATE INDEX IF NOT EXISTS idx_movimientos_enlace ON movimientos(enlace_id);

  CREATE TABLE IF NOT EXISTS plan (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL CHECK (tipo IN ('gasto', 'ingreso', 'traspaso')),
    concepto TEXT NOT NULL,
    importe REAL NOT NULL DEFAULT 0,
    -- 'mensual' | 'bimestral' | 'trimestral' | 'semestral' | 'anual'
    periodicidad TEXT NOT NULL DEFAULT 'mensual',
    -- Meses en que se cobra (JSON) si no es mensual
    meses TEXT,
    dia_cobro TEXT,
    cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL,
    contracuenta_id INTEGER REFERENCES cuentas(id) ON DELETE CASCADE,
    categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
    fin TEXT,
    aparte INTEGER NOT NULL DEFAULT 0,
    registro_tipo TEXT,
    comentario TEXT,
    orden INTEGER NOT NULL DEFAULT 0,
    -- 'fijo' (el antiguo Previsto) | 'recurrente' | 'ahorro'
    clase TEXT NOT NULL DEFAULT 'fijo',
    legado TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS plan_auto (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    tipo TEXT NOT NULL,
    cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL,
    categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
    redondeo INTEGER NOT NULL DEFAULT 1,
    desglose INTEGER NOT NULL DEFAULT 0,
    UNIQUE (ambito_id, tipo)
  );

  CREATE TABLE IF NOT EXISTS presupuestos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    anio INTEGER NOT NULL,
    mes INTEGER NOT NULL,
    categoria_id INTEGER NOT NULL REFERENCES categorias(id) ON DELETE CASCADE,
    importe REAL,
    UNIQUE (ambito_id, anio, mes, categoria_id)
  );

  CREATE TABLE IF NOT EXISTS reglas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ambito_id INTEGER NOT NULL REFERENCES ambitos(id) ON DELETE CASCADE,
    -- Texto del banco normalizado (claveMovimiento) que debe aparecer en la línea
    clave TEXT NOT NULL,
    -- 'gasto' | 'ingreso' | 'traspaso' | 'ignorar'
    accion TEXT NOT NULL,
    concepto TEXT,
    categoria_id INTEGER REFERENCES categorias(id) ON DELETE SET NULL,
    -- Traspaso: la otra cuenta (también las antiguas huchas)
    cuenta_id INTEGER REFERENCES cuentas(id) ON DELETE SET NULL,
    -- Condiciones opcionales: importe (en positivo; iguales = exacto), día del mes (dia_min > dia_max da la vuelta: 28–3)
    -- y sentido ('cargo' | 'abono')
    importe_min REAL,
    importe_max REAL,
    dia_min INTEGER,
    dia_max INTEGER,
    sentido TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_reglas_ambito ON reglas(ambito_id, clave);

  -- Fase 2: saldo de la cuenta en el banco al acabar un día (del extracto o escrito a mano), para conciliar
  CREATE TABLE IF NOT EXISTS saldos_banco (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cuenta_id INTEGER NOT NULL REFERENCES cuentas(id) ON DELETE CASCADE,
    fecha TEXT NOT NULL,
    saldo REAL NOT NULL,
    -- 'extracto' | 'manual'
    origen TEXT NOT NULL DEFAULT 'manual',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (cuenta_id, fecha)
  );

  -- Fase 2: líneas del plan que ya no llegarán ese mes («Ya no llegará» en la conciliación)
  CREATE TABLE IF NOT EXISTS plan_descartes (
    plan_id INTEGER NOT NULL REFERENCES plan(id) ON DELETE CASCADE,
    mes_id INTEGER NOT NULL REFERENCES meses(id) ON DELETE CASCADE,
    PRIMARY KEY (plan_id, mes_id)
  );
`;

/** Crea las tablas del modelo único que falten (no toca las que ya existen) */
export function crearEsquemaModeloUnico(db: Database.Database): void {
  db.exec(ESQUEMA_MODELO_UNICO);
}

export function modeloUnicoMigrado(db: Database.Database): boolean {
  const t = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_settings'").get();
  if (!t) return false;
  return !!db.prepare('SELECT 1 FROM app_settings WHERE key = ?').get(MARCA_MODELO_UNICO);
}
