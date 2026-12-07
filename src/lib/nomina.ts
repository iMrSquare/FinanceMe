import { getDb, getPersonalMes, isPersonalMesBloqueado, getNombreMes } from './db';
import { crearMesPersonalConPrevisto } from './mesesPersonal';
import { getCortes, getInicioMes, guardarCortes, ingresosFijos, quitarCorte, setInicioMes } from './inicioMes';

/**
 * Marcar un ingreso de una cuenta como la nómina (Personal): desde ese día empieza el mes siguiente.
 * Lo ya apuntado desde ese día en el mes de su fecha (de todas las cuentas) pasa al mes siguiente; si allí hay
 * una línea del Previsto que espera lo mismo, se completa con el real en vez de quedar duplicada.
 * Solo se mueve lo que ya ha pasado (gastos cobrados, aportaciones hechas e ingresos con fecha).
 */

interface MesYM { anio: number; mes: number }
export interface PlanNomina {
  fecha: string; concepto: string;
  origen: MesYM & { nombre: string };
  destino: MesYM & { nombre: string };
  /** El mes siguiente aún no existe: se crea con su Previsto */
  crearDestino: boolean;
  /** Movimientos que pasan al mes siguiente */
  mover: number;
  /** Si alguno de los dos meses está bloqueado, su nombre (no se puede aplicar) */
  bloqueado: string | null;
  /** Ya era la nómina de ese mes */
  marcada: boolean;
}

const sig = (m: MesYM): MesYM => (m.mes === 12 ? { anio: m.anio + 1, mes: 1 } : { anio: m.anio, mes: m.mes + 1 });
const clave = (m: MesYM) => `${m.anio}-${String(m.mes).padStart(2, '0')}`;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

function ingreso(userId: number, id: number) {
  const r = getDb().prepare('SELECT id, concepto, fecha FROM personal_ingresos_mes WHERE id = ? AND user_id = ?').get(id, userId) as
    { id: number; concepto: string; fecha: string | null } | undefined;
  return r?.fecha ? { ...r, fecha: r.fecha.slice(0, 10) } : null;
}

/** Lo que pasaría al mes siguiente: del mes natural de la fecha, desde ese día */
function filas(userId: number, origen: MesYM, fecha: string) {
  const db = getDb();
  return {
    gastos: db.prepare(`SELECT id, concepto, importe, fecha, categoria, banco FROM personal_gastos_mes
      WHERE user_id = ? AND anio = ? AND mes = ? AND cobrado = 1 AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ?`)
      .all(userId, origen.anio, origen.mes, fecha) as { id: number; concepto: string; importe: number; fecha: string; categoria: string | null; banco: string | null }[],
    ingresos: db.prepare(`SELECT id, concepto, importe, fecha, banco FROM personal_ingresos_mes
      WHERE user_id = ? AND anio = ? AND mes = ? AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ?`)
      .all(userId, origen.anio, origen.mes, fecha) as { id: number; concepto: string; importe: number; fecha: string; banco: string | null }[],
    huchas: db.prepare(`SELECT mv.id, mv.hucha_id, mv.importe, mv.fecha, mv.cuenta_id FROM personal_hucha_movimientos mv JOIN personal_meses m ON m.id = mv.mes_id
      WHERE m.user_id = ? AND m.anio = ? AND m.mes = ? AND mv.hecho = 1 AND mv.fecha IS NOT NULL AND substr(mv.fecha, 1, 10) >= ?`)
      .all(userId, origen.anio, origen.mes, fecha) as { id: number; hucha_id: number; importe: number; fecha: string; cuenta_id: number | null }[],
  };
}

export function planNomina(userId: number, ingresoId: number): PlanNomina | { error: string } {
  const ing = ingreso(userId, ingresoId);
  if (!ing) return { error: 'Ese ingreso no tiene fecha: ponle la fecha en que lo cobraste' };
  const origen = { anio: Number(ing.fecha.slice(0, 4)), mes: Number(ing.fecha.slice(5, 7)) };
  const destino = sig(origen);
  const f = filas(userId, origen, ing.fecha);
  const bloq = [origen, destino].find(m => isPersonalMesBloqueado(userId, m.anio, m.mes));
  return {
    fecha: ing.fecha, concepto: ing.concepto,
    origen: { ...origen, nombre: getNombreMes(origen.mes, origen.anio) },
    destino: { ...destino, nombre: getNombreMes(destino.mes, destino.anio) },
    crearDestino: !getPersonalMes(userId, destino.mes, destino.anio),
    mover: f.gastos.length + f.ingresos.length + f.huchas.length,
    bloqueado: bloq ? getNombreMes(bloq.mes, bloq.anio) : null,
    marcada: getCortes({ userId })[clave(origen)] === ing.fecha,
  };
}

export function marcarNomina(userId: number, ingresoId: number): { movidos: number; plan: PlanNomina } | { error: string } {
  const plan = planNomina(userId, ingresoId);
  if ('error' in plan) return plan;
  if (plan.bloqueado) return { error: `${plan.bloqueado} está bloqueado: desbloquéalo para pasar los movimientos` };
  const db = getDb();
  const origen = { anio: plan.origen.anio, mes: plan.origen.mes };
  const d = { anio: plan.destino.anio, mes: plan.destino.mes };
  let movidos = 0;
  db.transaction(() => {
    const destinoId = crearMesPersonalConPrevisto(userId, d.mes, d.anio);
    const f = filas(userId, origen, plan.fecha);
    for (const g of f.gastos) {
      // Una línea del Previsto pendiente con el mismo concepto se completa con el gasto real
      const prev = db.prepare('SELECT id FROM personal_gastos_mes WHERE user_id = ? AND anio = ? AND mes = ? AND cobrado = 0 AND lower(concepto) = lower(?) LIMIT 1')
        .get(userId, d.anio, d.mes, g.concepto) as { id: number } | undefined;
      if (prev) {
        db.prepare('UPDATE personal_gastos_mes SET importe = ?, fecha = ?, cobrado = 1, banco = COALESCE(?, banco), categoria = COALESCE(categoria, ?) WHERE id = ?')
          .run(g.importe, g.fecha, g.banco, g.categoria, prev.id);
        db.prepare('DELETE FROM personal_gastos_mes WHERE id = ?').run(g.id);
      } else {
        db.prepare('UPDATE personal_gastos_mes SET anio = ?, mes = ? WHERE id = ?').run(d.anio, d.mes, g.id);
      }
      movidos++;
    }
    for (const i of f.ingresos) {
      const prev = db.prepare('SELECT id FROM personal_ingresos_mes WHERE user_id = ? AND anio = ? AND mes = ? AND fecha IS NULL AND lower(concepto) = lower(?) LIMIT 1')
        .get(userId, d.anio, d.mes, i.concepto) as { id: number } | undefined;
      if (prev) {
        db.prepare('UPDATE personal_ingresos_mes SET importe = ?, fecha = ?, banco = COALESCE(?, banco) WHERE id = ?').run(i.importe, i.fecha, i.banco, prev.id);
        db.prepare('DELETE FROM personal_ingresos_mes WHERE id = ?').run(i.id);
      } else {
        db.prepare('UPDATE personal_ingresos_mes SET anio = ?, mes = ? WHERE id = ?').run(d.anio, d.mes, i.id);
      }
      movidos++;
    }
    for (const h of f.huchas) {
      const prev = db.prepare('SELECT id FROM personal_hucha_movimientos WHERE mes_id = ? AND hucha_id = ? AND hecho = 0 LIMIT 1').get(destinoId, h.hucha_id) as { id: number } | undefined;
      if (prev) {
        db.prepare('UPDATE personal_hucha_movimientos SET importe = ?, fecha = ?, hecho = 1, cuenta_id = COALESCE(?, cuenta_id) WHERE id = ?').run(h.importe, h.fecha, h.cuenta_id, prev.id);
        db.prepare('DELETE FROM personal_hucha_movimientos WHERE id = ?').run(h.id);
      } else {
        db.prepare('UPDATE personal_hucha_movimientos SET mes_id = ? WHERE id = ?').run(destinoId, h.id);
      }
      movidos++;
    }
    // El cobro queda como inicio del mes, también para importar extractos de otras cuentas
    guardarCortes({ userId }, { [clave(origen)]: plan.fecha });
    const fijo = ingresosFijos({ userId }).find(x => norm(x.concepto) === norm(plan.concepto));
    if (fijo) setInicioMes({ userId }, { ...getInicioMes({ userId }), modo: 'ingreso', ingreso: fijo.concepto });
  })();
  return { movidos, plan };
}

/** Deja de tratar ese ingreso como el inicio del mes (no devuelve nada al mes anterior) */
export function desmarcarNomina(userId: number, ingresoId: number): boolean {
  const ing = ingreso(userId, ingresoId);
  if (!ing) return false;
  const mes = ing.fecha.slice(0, 7);
  if (getCortes({ userId })[mes] !== ing.fecha) return false;
  quitarCorte({ userId }, mes);
  return true;
}
