import fs from 'fs';
import path from 'path';
import type Database from 'better-sqlite3';
import { crearEsquemaModeloUnico } from '../modelo/esquema';
import { DECISIONES_VACIAS, informeEnTexto, migrarModeloUnico, type Decisiones } from './modeloUnico';
import { migrarReglasV2 } from './reglasV2';

export const ARCHIVO_DECISIONES = 'decisiones-modelo-unico.json';
export const ARCHIVO_INFORME = 'informe-modelo-unico.txt';
export const COPIA_ANTES = 'financeme-antes-modelo-unico.db';

/** Hay algo que migrar (en una instalación nueva no se hace copia) */
function tieneDatos(db: Database.Database): boolean {
  for (const t of ['gastos', 'ingresos', 'personal_gastos_mes', 'personal_ingresos_mes', 'huchas', 'personal_huchas', 'personal_bancos']) {
    try { if ((db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get() as { n: number }).n > 0) return true; } catch { /* no existe */ }
  }
  return false;
}

export function leerDecisiones(archivo: string): Decisiones {
  if (!fs.existsSync(archivo)) return structuredClone(DECISIONES_VACIAS);
  return { ...structuredClone(DECISIONES_VACIAS), ...JSON.parse(fs.readFileSync(archivo, 'utf8')) as Partial<Decisiones> };
}

/**
 * Migración al arrancar la app en una base de datos de antes del modelo único: copia la base de datos
 * (`financeme-antes-modelo-unico.db`, junto a ella), lee las decisiones de `decisiones-modelo-unico.json`
 * si existe y migra. Si no cuadra o falta una decisión, escribe el informe y no deja arrancar.
 */
export function migrarAlArrancar(db: Database.Database, ruta: string): void {
  const enMemoria = ruta === ':memory:' || ruta === '';
  const dir = enMemoria ? '' : path.dirname(ruta);
  const conDatos = tieneDatos(db);
  if (!enMemoria && conDatos) {
    const copia = path.join(dir, COPIA_ANTES);
    if (!fs.existsSync(copia)) db.exec(`VACUUM INTO '${copia.replace(/'/g, "''")}'`);
  }
  const decisiones = enMemoria ? DECISIONES_VACIAS : leerDecisiones(path.join(dir, ARCHIVO_DECISIONES));
  const inf = migrarModeloUnico(db, { decisiones });
  if (inf.ok) {
    if (!inf.yaMigrada && conDatos) console.log(informeEnTexto(inf));
    return;
  }
  const texto = informeEnTexto(inf);
  if (!enMemoria) {
    fs.writeFileSync(path.join(dir, ARCHIVO_INFORME), texto);
    fs.writeFileSync(path.join(dir, ARCHIVO_DECISIONES), JSON.stringify(inf.decisiones, null, 2));
  }
  console.error(texto);
  throw new Error(`No se ha podido migrar la base de datos al modelo único. Revisa ${enMemoria ? 'el informe' : path.join(dir, ARCHIVO_INFORME)} y ${ARCHIVO_DECISIONES}.`);
}

/** Cambios de esquema posteriores al modelo único (CREATE IF NOT EXISTS y ALTER en try/catch, como siempre) */
export function migracionesModeloUnico(db: Database.Database): void {
  crearEsquemaModeloUnico(db);
  // Fase 1: huella contra duplicados al importar
  try { db.exec('ALTER TABLE movimientos ADD COLUMN huella_contra TEXT'); } catch { /* ya existe */ }
  try { db.exec('ALTER TABLE cuentas ADD COLUMN alias TEXT'); } catch { /* ya existe */ }
  // Fase 1: reglas con condiciones (sin el UNIQUE por texto)
  migrarReglasV2(db);
  // Fase 2: resultado de la conciliación al cerrar el mes; reparto y estimado del plan
  for (const sql of [
    'ALTER TABLE meses ADD COLUMN conciliacion TEXT',
    'ALTER TABLE plan ADD COLUMN apartado TEXT',
    'ALTER TABLE plan ADD COLUMN estimado TEXT',
    'ALTER TABLE plan ADD COLUMN estimado_meses INTEGER',
  ]) { try { db.exec(sql); } catch { /* ya existe */ } }
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS idx_movimientos_huella ON movimientos(ambito_id, huella) WHERE huella IS NOT NULL;
    CREATE INDEX IF NOT EXISTS idx_movimientos_huella_contra ON movimientos(ambito_id, huella_contra) WHERE huella_contra IS NOT NULL;`);
}
