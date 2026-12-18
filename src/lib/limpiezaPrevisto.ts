import type Database from 'better-sqlite3';

/**
 * Líneas que entraron en el mes desde el Previsto y nunca se cobraron (de cuando crear un mes copiaba el Previsto).
 *
 * Una línea es candidata si cumple todo:
 * - no está realizada, ni enlazada con el otro ámbito, ni vinculada a un Registro de luz o agua;
 * - coincide con una línea del plan de su ámbito: el mismo concepto (sin mayúsculas ni tildes) o, si es una
 *   aportación, la misma cuenta de ahorro; el importe puede ser otro;
 * - es del mes actual o posterior, o es de 0 €.
 * Lo de meses pasados con importe no entra nunca: en el Hogar y en Personal hay líneas reales sin marcar como cobradas.
 */

export interface CandidataPrevisto {
  id: number; ambito: string; anio: number; mes: number; bloqueado: boolean;
  tipo: string; concepto: string; importe: number;
}

const norm = (s: string | null) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function candidatasPrevisto(db: Database.Database, hoy = new Date()): CandidataPrevisto[] {
  const mesActual = hoy.getFullYear() * 100 + hoy.getMonth() + 1;
  const filas = db.prepare(`SELECT mv.id, mv.ambito_id, mv.tipo, mv.concepto, mv.importe, mv.contracuenta_id, m.anio, m.mes, m.bloqueado,
      a.tipo AS ambito_tipo, a.user_id
    FROM movimientos mv JOIN meses m ON m.id = mv.mes_id JOIN ambitos a ON a.id = mv.ambito_id
    WHERE mv.realizado = 0 AND mv.enlace_id IS NULL AND mv.registro_id IS NULL
    ORDER BY a.id, m.anio, m.mes, mv.id`).all() as {
      id: number; ambito_id: number; tipo: string; concepto: string; importe: number; contracuenta_id: number | null;
      anio: number; mes: number; bloqueado: number; ambito_tipo: string; user_id: number | null }[];
  const planes = new Map<number, { tipo: string; concepto: string; contracuenta_id: number | null }[]>();
  const planDe = (amb: number) => {
    if (!planes.has(amb)) planes.set(amb, db.prepare('SELECT tipo, concepto, contracuenta_id FROM plan WHERE ambito_id = ?').all(amb) as never);
    return planes.get(amb)!;
  };
  return filas.filter(f => {
    if (f.anio * 100 + f.mes < mesActual && f.importe !== 0) return false;
    return planDe(f.ambito_id).some(p => p.tipo === f.tipo && (f.tipo === 'traspaso'
      ? p.contracuenta_id != null && p.contracuenta_id === f.contracuenta_id
      : norm(p.concepto) === norm(f.concepto)));
  }).map(f => ({
    id: f.id, ambito: f.ambito_tipo === 'hogar' ? 'Hogar' : `Personal (usuario ${f.user_id})`, anio: f.anio, mes: f.mes, bloqueado: !!f.bloqueado,
    tipo: f.tipo, concepto: f.concepto, importe: f.importe,
  }));
}

export interface ResultadoLimpieza { borradas: number; saltadasBloqueadas: number; antes: { n: number; total: number }; despues: { n: number; total: number } }

const totales = (db: Database.Database) => {
  const t = db.prepare('SELECT COUNT(*) AS n, ROUND(COALESCE(SUM(importe), 0), 2) AS total FROM movimientos').get() as { n: number; total: number };
  return { n: t.n, total: t.total };
};

/** Borra las candidatas (las de meses bloqueados solo con `incluirBloqueados`), en una transacción y comprobando los totales */
export function limpiarPrevisto(db: Database.Database, op: { incluirBloqueados: boolean; hoy?: Date }): ResultadoLimpieza {
  return db.transaction(() => {
    const antes = totales(db);
    const todas = candidatasPrevisto(db, op.hoy);
    const borrar = todas.filter(c => op.incluirBloqueados || !c.bloqueado);
    const del = db.prepare('DELETE FROM movimientos WHERE id = ?');
    for (const c of borrar) del.run(c.id);
    const despues = totales(db);
    const quitado = Math.round(borrar.reduce((s, c) => s + c.importe, 0) * 100) / 100;
    if (despues.n !== antes.n - borrar.length || Math.abs(despues.total - (antes.total - quitado)) > 0.005) {
      throw new Error(`Los totales no cuadran: ${antes.n} líneas (${antes.total}) − ${borrar.length} (${quitado}) ≠ ${despues.n} (${despues.total})`);
    }
    return { borradas: borrar.length, saltadasBloqueadas: todas.length - borrar.length, antes, despues };
  })();
}
