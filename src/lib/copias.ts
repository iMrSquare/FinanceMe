import { getDb, idAmbito, getAjustesAmbito, setAjusteAmbito, type Ambito } from './db';
import { APP_VERSION } from './constants';

/**
 * Copias de seguridad en JSON de un ámbito (Personal o Hogar), formato 2: las tablas del modelo único.
 * Las referencias van por id dentro de la copia y al importar se traducen a los ids de esta instalación.
 * Lo que ya existe (mismo nombre, mismo mes o mismo movimiento) cuenta como duplicado: con «Sobrescribir»
 * se actualiza lo que tiene datos propios (cuentas, categorías, plan, reglas, registros); los movimientos nunca se duplican.
 */

export const FORMATO_COPIA = 2;
type Fila = Record<string, unknown>;

const columnas = (tabla: string) => (getDb().prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[]).map(c => c.name);

export function exportarAmbito(a: Ambito) {
  const db = getDb();
  const amb = idAmbito(a);
  const de = (tabla: string, orden = 'id') => db.prepare(`SELECT * FROM ${tabla} WHERE ambito_id = ? ORDER BY ${orden}`).all(amb);
  return {
    version: APP_VERSION,
    formato: FORMATO_COPIA,
    type: a ? 'personal' : 'hogar',
    exportedAt: new Date().toISOString(),
    data: {
      ajustes: getAjustesAmbito(a),
      miembros: db.prepare('SELECT id, nombre_visible FROM miembros WHERE ambito_id = ?').all(amb),
      cuentas: de('cuentas'),
      grupos: de('grupos', 'orden, id'),
      categorias: de('categorias'),
      meses: de('meses', 'anio, mes'),
      movimientos: de('movimientos'),
      plan: de('plan'),
      plan_auto: de('plan_auto'),
      presupuestos: de('presupuestos', 'anio, mes, id'),
      reglas: de('reglas', 'clave'),
      ...(a ? {} : {
        companias: db.prepare("SELECT id, tipo, nombre, color, icono FROM hogar_categorias_v1 WHERE tipo IN ('luz', 'agua') ORDER BY id").all(),
        registro_luz: db.prepare('SELECT * FROM registro_luz ORDER BY anio, id').all(),
        registro_agua: db.prepare('SELECT * FROM registro_agua ORDER BY anio, id').all(),
      }),
    },
  };
}

export interface ResultadoCopia { importado: number; duplicates: number; breakdown: Record<string, number> }
class RollbackCheck extends Error {}

/** Importa una copia de formato 2. Con commit = false solo cuenta los duplicados (y lo deshace todo) */
export function importarAmbito(a: Ambito, data: Record<string, unknown>, opts: { commit: boolean; overwrite: boolean }): ResultadoCopia {
  const db = getDb();
  const amb = idAmbito(a);
  const r: ResultadoCopia = { importado: 0, duplicates: 0, breakdown: {} };
  const dup = (k: string) => { r.duplicates++; r.breakdown[k] = (r.breakdown[k] ?? 0) + 1; };
  const lista = (k: string) => (Array.isArray(data[k]) ? data[k] as Fila[] : []);
  const mapa = { cuentas: new Map<number, number>(), grupos: new Map<number, number>(), categorias: new Map<number, number>(),
    meses: new Map<number, number>(), movimientos: new Map<number, number>(), miembros: new Map<number, number>() };
  const tr = (m: Map<number, number>, v: unknown) => (v == null ? null : m.get(Number(v)) ?? null);
  const registros = { registro_luz: new Map<number, number>(), registro_agua: new Map<number, number>() };

  /** Inserta con las columnas que tenga la tabla (sin id) y los valores dados */
  const insertar = (tabla: string, f: Fila): number => {
    const cols = columnas(tabla).filter(c => c !== 'id' && f[c] !== undefined);
    return Number(db.prepare(`INSERT INTO ${tabla} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => f[c] as never)).lastInsertRowid);
  };
  const actualizar = (tabla: string, id: number, f: Fila, solo: string[]) => {
    const cols = solo.filter(c => f[c] !== undefined);
    if (cols.length) db.prepare(`UPDATE ${tabla} SET ${cols.map(c => `${c} = ?`).join(', ')} WHERE id = ?`).run(...cols.map(c => f[c] as never), id);
  };

  const txn = db.transaction(() => {
    for (const m of lista('miembros')) {
      const local = db.prepare('SELECT id FROM miembros WHERE ambito_id = ? AND lower(nombre_visible) = lower(?)').get(amb, String(m.nombre_visible ?? '')) as { id: number } | undefined;
      if (local) mapa.miembros.set(Number(m.id), local.id);
    }
    for (const c of lista('cuentas')) {
      const ya = db.prepare('SELECT id FROM cuentas WHERE ambito_id = ? AND nombre = ?').get(amb, c.nombre) as { id: number } | undefined;
      const datos = { ...c, ambito_id: amb, principal: 0 };
      if (ya) {
        dup('cuentas');
        if (opts.overwrite) { actualizar('cuentas', ya.id, datos, ['color', 'tipo', 'saldo_inicial', 'fecha_saldo', 'suma_en_total', 'objetivo', 'fecha_objetivo', 'icono']); r.importado++; }
        mapa.cuentas.set(Number(c.id), ya.id);
      } else { mapa.cuentas.set(Number(c.id), insertar('cuentas', datos)); r.importado++; }
    }
    // La principal de la copia lo es aquí si aún no hay ninguna
    const principal = lista('cuentas').find(c => c.principal);
    if (principal && !db.prepare('SELECT 1 FROM cuentas WHERE ambito_id = ? AND principal = 1').get(amb)) {
      db.prepare('UPDATE cuentas SET principal = 1 WHERE id = ?').run(tr(mapa.cuentas, principal.id));
    }
    for (const g of lista('grupos')) {
      const ya = db.prepare('SELECT id FROM grupos WHERE ambito_id = ? AND nombre = ?').get(amb, g.nombre) as { id: number } | undefined;
      if (ya) {
        dup('grupos');
        if (opts.overwrite) { actualizar('grupos', ya.id, g, ['color', 'icono']); r.importado++; }
        mapa.grupos.set(Number(g.id), ya.id);
      } else { mapa.grupos.set(Number(g.id), insertar('grupos', { ...g, ambito_id: amb })); r.importado++; }
    }
    for (const c of lista('categorias')) {
      const ya = db.prepare('SELECT id FROM categorias WHERE ambito_id = ? AND lower(nombre) = lower(?)').get(amb, c.nombre) as { id: number } | undefined;
      const datos = { ...c, ambito_id: amb, grupo_id: tr(mapa.grupos, c.grupo_id) };
      if (ya) {
        dup('categorias');
        if (opts.overwrite) { actualizar('categorias', ya.id, datos, ['color', 'icono', 'grupo_id', 'oculta', 'transferencia', 'ignorar']); r.importado++; }
        mapa.categorias.set(Number(c.id), ya.id);
      } else { mapa.categorias.set(Number(c.id), insertar('categorias', datos)); r.importado++; }
    }
    // Compañías y registros de luz y agua (Hogar): antes que los movimientos, que guardan el id de su registro
    if (!a) {
      for (const c of lista('companias')) {
        if (c.tipo !== 'luz' && c.tipo !== 'agua') continue;
        if (db.prepare('SELECT 1 FROM hogar_categorias_v1 WHERE tipo = ? AND nombre = ?').get(c.tipo, c.nombre)) { dup('companias'); continue; }
        db.prepare('INSERT INTO hogar_categorias_v1 (tipo, nombre, color, icono) VALUES (?, ?, ?, ?)').run(c.tipo, c.nombre, c.color ?? '#e5e7eb', c.icono ?? null);
        r.importado++;
      }
      for (const tabla of ['registro_luz', 'registro_agua'] as const) {
        const cols = columnas(tabla).filter(c => c !== 'id' && c !== 'anio' && c !== 'nombre');
        for (const reg of lista(tabla)) {
          const ya = db.prepare(`SELECT id FROM ${tabla} WHERE anio = ? AND nombre = ?`).get(reg.anio, reg.nombre) as { id: number } | undefined;
          if (ya) {
            dup(tabla);
            if (opts.overwrite) { actualizar(tabla, ya.id, reg, cols); r.importado++; }
            registros[tabla].set(Number(reg.id), ya.id);
          } else { registros[tabla].set(Number(reg.id), insertar(tabla, reg)); r.importado++; }
        }
      }
    }
    for (const m of lista('meses')) {
      const ya = db.prepare('SELECT id FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(amb, m.anio, m.mes) as { id: number } | undefined;
      if (ya) { dup('meses'); mapa.meses.set(Number(m.id), ya.id); }
      else { mapa.meses.set(Number(m.id), insertar('meses', { ...m, ambito_id: amb })); r.importado++; }
    }
    const enlaces: [number, unknown][] = [];
    for (const mv of lista('movimientos')) {
      const mesId = tr(mapa.meses, mv.mes_id);
      if (mesId == null) continue;
      const datos: Fila = { ...mv, ambito_id: amb, mes_id: mesId, cuenta_id: tr(mapa.cuentas, mv.cuenta_id), contracuenta_id: tr(mapa.cuentas, mv.contracuenta_id),
        categoria_id: tr(mapa.categorias, mv.categoria_id), miembro_id: tr(mapa.miembros, mv.miembro_id), enlace_id: null, enlace_tipo: null, legado: null,
        registro_id: mv.registro_tipo === 'luz' || mv.registro_tipo === 'agua' ? tr(registros[`registro_${mv.registro_tipo}`], mv.registro_id) : null };
      const ya = db.prepare(`SELECT id FROM movimientos WHERE ambito_id = ? AND mes_id = ? AND tipo = ? AND concepto = ? AND abs(importe - ?) < 0.005
        AND fecha IS ? AND cuenta_id IS ? AND contracuenta_id IS ?`).get(amb, mesId, mv.tipo, mv.concepto ?? '', Number(mv.importe), mv.fecha ?? null, datos.cuenta_id, datos.contracuenta_id) as { id: number } | undefined;
      if (ya) { dup('movimientos'); mapa.movimientos.set(Number(mv.id), ya.id); continue; }
      const id = insertar('movimientos', datos);
      mapa.movimientos.set(Number(mv.id), id);
      if (mv.enlace_id != null) enlaces.push([id, mv]);
      r.importado++;
    }
    // Enlaces entre dos movimientos de la misma copia (los del otro ámbito no vienen en ella)
    for (const [id, mv] of enlaces) {
      const otro = tr(mapa.movimientos, (mv as Fila).enlace_id);
      if (otro != null) db.prepare('UPDATE movimientos SET enlace_id = ?, enlace_tipo = ? WHERE id = ?').run(otro, (mv as Fila).enlace_tipo ?? null, id);
    }
    for (const p of lista('plan')) {
      const datos = { ...p, ambito_id: amb, cuenta_id: tr(mapa.cuentas, p.cuenta_id), contracuenta_id: tr(mapa.cuentas, p.contracuenta_id),
        categoria_id: tr(mapa.categorias, p.categoria_id), legado: null };
      if (p.clase === 'ahorro' && datos.contracuenta_id == null) continue;
      const ya = db.prepare('SELECT id FROM plan WHERE ambito_id = ? AND clase = ? AND tipo = ? AND concepto = ? AND contracuenta_id IS ?')
        .get(amb, p.clase, p.tipo, p.concepto, datos.contracuenta_id) as { id: number } | undefined;
      if (ya) {
        dup('plan');
        if (opts.overwrite) { actualizar('plan', ya.id, datos, ['importe', 'periodicidad', 'meses', 'dia_cobro', 'cuenta_id', 'categoria_id', 'fin', 'aparte', 'registro_tipo', 'comentario']); r.importado++; }
      } else { insertar('plan', datos); r.importado++; }
    }
    for (const p of lista('plan_auto')) {
      const datos = { ...p, ambito_id: amb, cuenta_id: tr(mapa.cuentas, p.cuenta_id), categoria_id: tr(mapa.categorias, p.categoria_id) };
      const ya = db.prepare('SELECT id FROM plan_auto WHERE ambito_id = ? AND tipo = ?').get(amb, p.tipo) as { id: number } | undefined;
      if (ya) {
        dup('presupuesto_auto');
        if (opts.overwrite) { actualizar('plan_auto', ya.id, datos, ['cuenta_id', 'categoria_id', 'redondeo', 'desglose']); r.importado++; }
      } else { insertar('plan_auto', datos); r.importado++; }
    }
    for (const p of lista('presupuestos')) {
      const cat = tr(mapa.categorias, p.categoria_id);
      if (cat == null) continue;
      const ya = db.prepare('SELECT id FROM presupuestos WHERE ambito_id = ? AND anio = ? AND mes = ? AND categoria_id = ?').get(amb, p.anio, p.mes, cat) as { id: number } | undefined;
      if (ya) {
        dup('presupuesto_categorias');
        if (opts.overwrite) { actualizar('presupuestos', ya.id, p, ['importe']); r.importado++; }
      } else { insertar('presupuestos', { ...p, ambito_id: amb, categoria_id: cat }); r.importado++; }
    }
    for (const g of lista('reglas')) {
      const datos = { ...g, ambito_id: amb, categoria_id: tr(mapa.categorias, g.categoria_id), cuenta_id: tr(mapa.cuentas, g.cuenta_id) };
      // La misma regla: mismo texto y mismas condiciones (las copias de antes no traen condiciones)
      const c = (k: string) => (g[k] ?? null) as never;
      const ya = db.prepare(`SELECT id FROM reglas WHERE ambito_id = ? AND clave = ? AND importe_min IS ? AND importe_max IS ? AND dia_min IS ? AND dia_max IS ? AND sentido IS ?`)
        .get(amb, g.clave, c('importe_min'), c('importe_max'), c('dia_min'), c('dia_max'), c('sentido')) as { id: number } | undefined;
      if (ya) {
        dup('reglas');
        if (opts.overwrite) { actualizar('reglas', ya.id, datos, ['accion', 'concepto', 'categoria_id', 'cuenta_id', 'updated_at']); r.importado++; }
      } else { insertar('reglas', datos); r.importado++; }
    }
    // Ajustes del ámbito: los de la copia completan los que falten (con «Sobrescribir», mandan los de la copia)
    const ajustes = (data.ajustes ?? {}) as Record<string, unknown>;
    const actuales = getAjustesAmbito(a);
    for (const [k, v] of Object.entries(ajustes)) if (opts.overwrite || actuales[k] === undefined) setAjusteAmbito(a, k, v);

    if (!opts.commit) throw new RollbackCheck();
  });
  try { txn(); } catch (e) { if (!(e instanceof RollbackCheck)) throw e; }
  return r;
}
