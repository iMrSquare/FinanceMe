/**
 * Saldos de todas las cuentas de todos los ámbitos, para comprobar que un cambio no los mueve.
 *
 *   npx tsx scripts/saldos.ts --db data/financeme.prod-copia.db > antes.json
 *   npx tsx scripts/saldos.ts --comparar antes.json despues.json
 */
import fs from 'node:fs';
import Database from 'better-sqlite3';
import { saldosDeAmbito } from '../src/lib/modelo/saldos';

type Fila = { ambito: string; cuenta: string; actual: number; proyectado: number };
const args = process.argv.slice(2);
const opcion = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

if (args[0] === '--comparar') {
  const leer = (f: string) => new Map((JSON.parse(fs.readFileSync(f, 'utf8')) as Fila[]).map(x => [`${x.ambito} · ${x.cuenta}`, x]));
  const a = leer(args[1]), b = leer(args[2]);
  let dif = 0;
  for (const k of new Set([...a.keys(), ...b.keys()])) {
    const x = a.get(k), y = b.get(k);
    if (x?.actual !== y?.actual || x?.proyectado !== y?.proyectado) {
      dif++;
      console.log(`${k}: actual ${x?.actual ?? '—'} → ${y?.actual ?? '—'}; proyectado ${x?.proyectado ?? '—'} → ${y?.proyectado ?? '—'}`);
    }
  }
  console.log(`${a.size} cuentas comparadas; ${dif} diferencias.`);
  process.exit(dif ? 1 : 0);
}

const ruta = opcion('--db');
if (!ruta) { console.error('Indica la base de datos con --db'); process.exit(2); }
const db = new Database(ruta, { readonly: true });
const ambitos = db.prepare('SELECT id, tipo, user_id FROM ambitos ORDER BY id').all() as { id: number; tipo: string; user_id: number | null }[];
const out: Fila[] = [];
for (const am of ambitos) {
  const nombre = am.tipo === 'hogar' ? 'hogar' : `personal:${am.user_id}`;
  for (const c of saldosDeAmbito(db, am.id)) out.push({ ambito: nombre, cuenta: c.nombre, actual: c.saldo_actual, proyectado: c.saldo_proyectado });
}
console.log(JSON.stringify(out, null, 2));
