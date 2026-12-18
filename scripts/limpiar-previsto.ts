/**
 * Quita las líneas del Previsto que entraron en un mes y nunca se cobraron.
 *
 *   npx tsx scripts/limpiar-previsto.ts --db data/financeme.prod-copia.db                 solo lista
 *   npx tsx scripts/limpiar-previsto.ts --db data/financeme.prod-copia.db --aplicar       las borra
 *   … --aplicar --incluir-bloqueados                                                      también en meses bloqueados
 *
 * El criterio está en src/lib/limpiezaPrevisto.ts. Haz una copia antes de aplicarlo.
 */
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { candidatasPrevisto, limpiarPrevisto } from '../src/lib/limpiezaPrevisto';

const args = process.argv.slice(2);
const opcion = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
// Sin valor por defecto: así nunca toca la base de datos de producción sin querer
const ruta = opcion('--db');
if (!ruta) { console.error('Indica la base de datos con --db (una copia, nunca data/financeme.db)'); process.exit(2); }
if (!fs.existsSync(ruta)) { console.error(`No existe ${ruta}`); process.exit(2); }
const aplicar = args.includes('--aplicar');
const incluirBloqueados = args.includes('--incluir-bloqueados');
const db = new Database(ruta, { readonly: !aplicar });

const eur = (n: number) => `${n.toFixed(2).replace('.', ',')} €`;
const lista = candidatasPrevisto(db);
let ambito = '';
for (const c of lista) {
  if (c.ambito !== ambito) { ambito = c.ambito; console.log(`\n## ${ambito}`); }
  console.log(`- ${c.anio}-${String(c.mes).padStart(2, '0')}  ${c.tipo.padEnd(8)} ${c.concepto.padEnd(28)} ${eur(c.importe).padStart(10)}  (id ${c.id})${c.bloqueado ? '  [mes bloqueado]' : ''}`);
}
const bloqueadas = lista.filter(c => c.bloqueado).length;
console.log(`\n${lista.length} candidatas, ${eur(lista.reduce((s, c) => s + c.importe, 0))} en total${bloqueadas ? `; ${bloqueadas} en meses bloqueados` : ''}.`);

if (!aplicar) {
  console.log('Modo prueba: no se ha borrado nada. Para borrarlas, --aplicar' + (bloqueadas ? ' (y --incluir-bloqueados para las de meses bloqueados).' : '.'));
} else {
  const r = limpiarPrevisto(db, { incluirBloqueados });
  console.log(`Borradas ${r.borradas}${r.saltadasBloqueadas ? `; ${r.saltadasBloqueadas} sin tocar por estar en meses bloqueados (usa --incluir-bloqueados)` : ''}.`);
  console.log(`Movimientos: ${r.antes.n} → ${r.despues.n}. Totales comprobados.`);
}
