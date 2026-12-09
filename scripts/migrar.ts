/**
 * Migración al modelo único desde la línea de comandos.
 *
 *   npm run migrar -- --dry-run --db data/financeme.prod-copia.db   prueba: informa sin escribir nada
 *   npm run migrar -- --db data/financeme.prod-copia.db             migra (antes hace una copia)
 *
 * Opciones: --decisiones <archivo> (por defecto, decisiones-modelo-unico.json junto a la base de datos).
 * El modo prueba trabaja sobre una copia temporal y escribe el informe y la plantilla de decisiones
 * (con lo que falte por decidir) junto a la base de datos.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { prepararEsquemaLegado } from '../src/lib/db';
import { migrarModeloUnico, informeEnTexto } from '../src/lib/migraciones/modeloUnico';
import { ARCHIVO_DECISIONES, ARCHIVO_INFORME, COPIA_ANTES, leerDecisiones } from '../src/lib/migraciones/arranque';
import { crearEsquemaModeloUnico, modeloUnicoMigrado } from '../src/lib/modelo/esquema';

const args = process.argv.slice(2);
const opcion = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const dryRun = args.includes('--dry-run');
const ruta = path.resolve(opcion('--db') ?? 'data/financeme.db');
if (!fs.existsSync(ruta)) { console.error(`No existe ${ruta}`); process.exit(2); }
const dir = path.dirname(ruta);
const archivoDecisiones = path.resolve(opcion('--decisiones') ?? path.join(dir, ARCHIVO_DECISIONES));
const decisiones = leerDecisiones(archivoDecisiones);

let trabajo = ruta;
let temporal: string | null = null;
if (dryRun) {
  temporal = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'financeme-migrar-')), 'prueba.db');
  const origen = new Database(ruta, { readonly: true });
  origen.exec(`VACUUM INTO '${temporal.replace(/'/g, "''")}'`);
  origen.close();
  trabajo = temporal;
}

const db = new Database(trabajo);
db.pragma('foreign_keys = ON');
let ok = false;
try {
  if (!modeloUnicoMigrado(db)) {
    prepararEsquemaLegado(db);
    if (!dryRun) {
      const copia = path.join(dir, COPIA_ANTES);
      if (!fs.existsSync(copia)) { db.exec(`VACUUM INTO '${copia.replace(/'/g, "''")}'`); console.log(`Copia previa: ${copia}`); }
    }
  }
  const inf = migrarModeloUnico(db, { decisiones });
  if (inf.ok && !inf.yaMigrada) crearEsquemaModeloUnico(db);
  const texto = informeEnTexto({ ...inf, dryRun });
  console.log(texto);
  fs.writeFileSync(path.join(dir, ARCHIVO_INFORME), texto);
  fs.writeFileSync(archivoDecisiones, JSON.stringify(inf.decisiones, null, 2));
  console.log(`\nInforme: ${path.join(dir, ARCHIVO_INFORME)}\nDecisiones: ${archivoDecisiones}`);
  ok = inf.ok;
} finally {
  db.close();
  if (temporal) fs.rmSync(path.dirname(temporal), { recursive: true, force: true });
}
process.exit(ok ? 0 : 1);
