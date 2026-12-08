import { getDb, getMes, getOrCreateMes, applyFijosToMes, getPersonalMes, getNombreMes, getCuentas, type Ambito } from './db';
import { crearMesPersonalConPrevisto } from './mesesPersonal';
import { getCortes, getInicioMes, guardarCortes, ingresosFijos, quitarCorte, setInicioMes } from './inicioMes';

/**
 * El ingreso que inicia el mes (Personal y Hogar): un cobro de la cuenta principal (la nómina, por ejemplo)
 * desde el que empieza el mes siguiente. Lo ya apuntado desde ese día en el mes de su fecha (de todas las cuentas)
 * pasa al mes siguiente; si allí hay una línea del Previsto que espera lo mismo, se completa con el real en vez de
 * quedar duplicada. Solo se mueve lo que ya ha pasado (gastos cobrados, aportaciones hechas e ingresos con fecha).
 */

interface MesYM { anio: number; mes: number }
export interface PlanInicioMes {
  fecha: string; concepto: string;
  origen: MesYM & { nombre: string };
  destino: MesYM & { nombre: string };
  /** El mes siguiente aún no existe: se crea con su Previsto */
  crearDestino: boolean;
  /** Movimientos que pasan al mes siguiente */
  mover: number;
  /** Si alguno de los dos meses está bloqueado, su nombre (no se puede aplicar) */
  bloqueado: string | null;
  /** Ya inicia ese mes */
  marcada: boolean;
}

const sig = (m: MesYM): MesYM => (m.mes === 12 ? { anio: m.anio + 1, mes: 1 } : { anio: m.anio, mes: m.mes + 1 });
const clave = (m: MesYM) => `${m.anio}-${String(m.mes).padStart(2, '0')}`;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** El mes creado (id y si está bloqueado), o null */
function mesDe(a: Ambito, m: MesYM): { id: number; bloqueado: boolean } | null {
  const x = a ? getPersonalMes(a.userId, m.mes, m.anio) : getMes(m.mes, m.anio);
  return x ? { id: x.id, bloqueado: !!x.bloqueado } : null;
}

/** El ingreso con fecha, si es de la cuenta principal (en Hogar, uno sin cuenta también entra en la principal) */
function ingreso(a: Ambito, id: number): { concepto: string; fecha: string } | { error: string } {
  const r = (a
    ? getDb().prepare('SELECT concepto, fecha, banco FROM personal_ingresos_mes WHERE id = ? AND user_id = ?').get(id, a.userId)
    : getDb().prepare('SELECT inquilino AS concepto, fecha, banco FROM ingresos WHERE id = ?').get(id)
  ) as { concepto: string; fecha: string | null; banco: string | null } | undefined;
  if (!r) return { error: 'No se encontró el ingreso' };
  if (!r.fecha) return { error: 'Ese ingreso no tiene fecha: ponle la fecha en que lo cobraste' };
  const principal = getCuentas(a).find(c => c.principal);
  if (!principal) return { error: 'Marca primero cuál es tu cuenta principal' };
  if (r.banco ? r.banco !== principal.nombre : !!a) return { error: `Solo un ingreso de la cuenta principal (${principal.nombre}) puede iniciar el mes` };
  return { concepto: r.concepto, fecha: r.fecha.slice(0, 10) };
}

type FilaGasto = { id: number; concepto: string; importe: number; fecha: string; categoria: string | null; banco: string | null; registro_id?: number | null };
type FilaIngreso = { id: number; concepto: string; importe: number; fecha: string; banco: string | null };
type FilaHucha = { id: number; hucha_id: number; importe: number; fecha: string; cuenta_id: number | null };

/** Lo que pasaría al mes siguiente: del mes natural de la fecha, desde ese día */
function filas(a: Ambito, origen: MesYM, fecha: string): { gastos: FilaGasto[]; ingresos: FilaIngreso[]; huchas: FilaHucha[] } {
  const db = getDb();
  if (a) {
    return {
      gastos: db.prepare(`SELECT id, concepto, importe, fecha, categoria, banco FROM personal_gastos_mes
        WHERE user_id = ? AND anio = ? AND mes = ? AND cobrado = 1 AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ?`)
        .all(a.userId, origen.anio, origen.mes, fecha) as FilaGasto[],
      ingresos: db.prepare(`SELECT id, concepto, importe, fecha, banco FROM personal_ingresos_mes
        WHERE user_id = ? AND anio = ? AND mes = ? AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ?`)
        .all(a.userId, origen.anio, origen.mes, fecha) as FilaIngreso[],
      huchas: db.prepare(`SELECT mv.id, mv.hucha_id, mv.importe, mv.fecha, mv.cuenta_id FROM personal_hucha_movimientos mv JOIN personal_meses m ON m.id = mv.mes_id
        WHERE m.user_id = ? AND m.anio = ? AND m.mes = ? AND mv.hecho = 1 AND mv.fecha IS NOT NULL AND substr(mv.fecha, 1, 10) >= ?`)
        .all(a.userId, origen.anio, origen.mes, fecha) as FilaHucha[],
    };
  }
  const m = mesDe(a, origen);
  if (!m) return { gastos: [], ingresos: [], huchas: [] };
  return {
    gastos: db.prepare(`SELECT id, gasto AS concepto, importe, fecha, categoria, banco, registro_id FROM gastos
      WHERE mes_id = ? AND cobrado = 1 AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ?`).all(m.id, fecha) as FilaGasto[],
    ingresos: db.prepare(`SELECT id, inquilino AS concepto, aportacion AS importe, fecha, banco FROM ingresos
      WHERE mes_id = ? AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ?`).all(m.id, fecha) as FilaIngreso[],
    huchas: db.prepare(`SELECT id, hucha_id, importe, fecha, cuenta_id FROM hucha_movimientos
      WHERE mes_id = ? AND hecho = 1 AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ?`).all(m.id, fecha) as FilaHucha[],
  };
}

/** Crea el mes con su Previsto si no existe; devuelve su id */
function crearConPrevisto(a: Ambito, m: MesYM): number {
  if (a) return crearMesPersonalConPrevisto(a.userId, m.mes, m.anio);
  const ya = getMes(m.mes, m.anio);
  if (ya) return ya.id;
  const nuevo = getOrCreateMes(m.mes, m.anio);
  applyFijosToMes(nuevo.id, m.mes, m.anio);
  return nuevo.id;
}

export function planInicioMes(a: Ambito, ingresoId: number): PlanInicioMes | { error: string } {
  const ing = ingreso(a, ingresoId);
  if ('error' in ing) return ing;
  const origen = { anio: Number(ing.fecha.slice(0, 4)), mes: Number(ing.fecha.slice(5, 7)) };
  const destino = sig(origen);
  const f = filas(a, origen, ing.fecha);
  const bloq = [origen, destino].find(m => mesDe(a, m)?.bloqueado);
  return {
    fecha: ing.fecha, concepto: ing.concepto,
    origen: { ...origen, nombre: getNombreMes(origen.mes, origen.anio) },
    destino: { ...destino, nombre: getNombreMes(destino.mes, destino.anio) },
    crearDestino: !mesDe(a, destino),
    mover: f.gastos.length + f.ingresos.length + f.huchas.length,
    bloqueado: bloq ? getNombreMes(bloq.mes, bloq.anio) : null,
    marcada: getCortes(a)[clave(origen)] === ing.fecha,
  };
}

export function marcarInicioMes(a: Ambito, ingresoId: number): { movidos: number; plan: PlanInicioMes } | { error: string } {
  const plan = planInicioMes(a, ingresoId);
  if ('error' in plan) return plan;
  if (plan.bloqueado) return { error: `${plan.bloqueado} está bloqueado: desbloquéalo para pasar los movimientos` };
  const db = getDb();
  const origen = { anio: plan.origen.anio, mes: plan.origen.mes };
  const d = { anio: plan.destino.anio, mes: plan.destino.mes };
  let movidos = 0;
  db.transaction(() => {
    const destinoId = crearConPrevisto(a, d);
    const f = filas(a, origen, plan.fecha);
    for (const g of f.gastos) {
      // Una línea del Previsto pendiente con el mismo concepto se completa con el gasto real
      const prev = (a
        ? db.prepare('SELECT id FROM personal_gastos_mes WHERE user_id = ? AND anio = ? AND mes = ? AND cobrado = 0 AND lower(concepto) = lower(?) LIMIT 1').get(a.userId, d.anio, d.mes, g.concepto)
        // Las líneas de luz y agua toman el importe de su Registro: no se completan aquí
        : g.registro_id == null
          ? db.prepare('SELECT id FROM gastos WHERE mes_id = ? AND cobrado = 0 AND registro_id IS NULL AND lower(gasto) = lower(?) LIMIT 1').get(destinoId, g.concepto)
          : undefined
      ) as { id: number } | undefined;
      const t = a ? 'personal_gastos_mes' : 'gastos';
      if (prev) {
        db.prepare(`UPDATE ${t} SET importe = ?, fecha = ?, cobrado = 1, banco = COALESCE(?, banco), categoria = COALESCE(categoria, ?) WHERE id = ?`)
          .run(g.importe, g.fecha, g.banco, g.categoria, prev.id);
        db.prepare(`DELETE FROM ${t} WHERE id = ?`).run(g.id);
      } else if (a) {
        db.prepare('UPDATE personal_gastos_mes SET anio = ?, mes = ? WHERE id = ?').run(d.anio, d.mes, g.id);
      } else {
        db.prepare('UPDATE gastos SET mes_id = ? WHERE id = ?').run(destinoId, g.id);
      }
      movidos++;
    }
    for (const i of f.ingresos) {
      const prev = (a
        ? db.prepare('SELECT id FROM personal_ingresos_mes WHERE user_id = ? AND anio = ? AND mes = ? AND fecha IS NULL AND lower(concepto) = lower(?) LIMIT 1').get(a.userId, d.anio, d.mes, i.concepto)
        : db.prepare('SELECT id FROM ingresos WHERE mes_id = ? AND fecha IS NULL AND lower(inquilino) = lower(?) LIMIT 1').get(destinoId, i.concepto)
      ) as { id: number } | undefined;
      if (prev) {
        if (a) db.prepare('UPDATE personal_ingresos_mes SET importe = ?, fecha = ?, banco = COALESCE(?, banco) WHERE id = ?').run(i.importe, i.fecha, i.banco, prev.id);
        else db.prepare('UPDATE ingresos SET aportacion = ?, fecha = ?, banco = COALESCE(?, banco) WHERE id = ?').run(i.importe, i.fecha, i.banco, prev.id);
        db.prepare(`DELETE FROM ${a ? 'personal_ingresos_mes' : 'ingresos'} WHERE id = ?`).run(i.id);
      } else if (a) {
        db.prepare('UPDATE personal_ingresos_mes SET anio = ?, mes = ? WHERE id = ?').run(d.anio, d.mes, i.id);
      } else {
        db.prepare('UPDATE ingresos SET mes_id = ? WHERE id = ?').run(destinoId, i.id);
      }
      movidos++;
    }
    const tH = a ? 'personal_hucha_movimientos' : 'hucha_movimientos';
    for (const h of f.huchas) {
      const prev = db.prepare(`SELECT id FROM ${tH} WHERE mes_id = ? AND hucha_id = ? AND hecho = 0 LIMIT 1`).get(destinoId, h.hucha_id) as { id: number } | undefined;
      if (prev) {
        db.prepare(`UPDATE ${tH} SET importe = ?, fecha = ?, hecho = 1, cuenta_id = COALESCE(?, cuenta_id) WHERE id = ?`).run(h.importe, h.fecha, h.cuenta_id, prev.id);
        db.prepare(`DELETE FROM ${tH} WHERE id = ?`).run(h.id);
      } else {
        db.prepare(`UPDATE ${tH} SET mes_id = ? WHERE id = ?`).run(destinoId, h.id);
      }
      movidos++;
    }
    // El cobro queda como inicio del mes, también para importar extractos de otras cuentas
    guardarCortes(a, { [clave(origen)]: plan.fecha });
    const fijo = ingresosFijos(a).find(x => norm(x.concepto) === norm(plan.concepto));
    if (fijo) setInicioMes(a, { ...getInicioMes(a), modo: 'ingreso', ingreso: fijo.concepto });
  })();
  return { movidos, plan };
}

/** Deja de usar ese ingreso como inicio del mes (no devuelve nada al mes anterior) */
export function desmarcarInicioMes(a: Ambito, ingresoId: number): boolean {
  const r = (a
    ? getDb().prepare('SELECT fecha FROM personal_ingresos_mes WHERE id = ? AND user_id = ?').get(ingresoId, a.userId)
    : getDb().prepare('SELECT fecha FROM ingresos WHERE id = ?').get(ingresoId)
  ) as { fecha: string | null } | undefined;
  if (!r?.fecha) return false;
  const fecha = r.fecha.slice(0, 10), mes = fecha.slice(0, 7);
  if (getCortes(a)[mes] !== fecha) return false;
  quitarCorte(a, mes);
  return true;
}
