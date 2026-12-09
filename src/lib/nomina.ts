import { getDb, getMes, getOrCreateMes, idMes, getPersonalMes, getNombreMes, getCuentas, idAmbito, type Ambito } from './db';
import { getCortes, getInicioMes, guardarCortes, quitarCorte, setInicioMes } from './inicioMes';

/**
 * El ingreso que inicia el mes (Personal y Hogar): un cobro de la cuenta principal (la nómina, por ejemplo)
 * desde el que empieza el mes siguiente. Lo ya apuntado desde ese día en el mes de su fecha (de todas las cuentas)
 * pasa al mes siguiente. Solo se mueve lo que ya ha pasado (gastos cobrados, aportaciones hechas e ingresos con fecha).
 */

interface MesYM { anio: number; mes: number }
export interface PlanInicioMes {
  fecha: string; concepto: string;
  origen: MesYM & { nombre: string };
  destino: MesYM & { nombre: string };
  /** El mes siguiente aún no existe: se crea (vacío) */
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

/** El mes creado (id y si está bloqueado), o null */
function mesDe(a: Ambito, m: MesYM): { id: number; bloqueado: boolean } | null {
  const x = a ? getPersonalMes(a.userId, m.mes, m.anio) : getMes(m.mes, m.anio);
  return x ? { id: x.id, bloqueado: !!x.bloqueado } : null;
}

/** El ingreso con fecha, si es de la cuenta principal */
function ingreso(a: Ambito, id: number): { concepto: string; fecha: string } | { error: string } {
  const r = getDb().prepare("SELECT concepto, fecha, cuenta_id FROM movimientos WHERE id = ? AND ambito_id = ? AND tipo = 'ingreso'")
    .get(id, idAmbito(a)) as { concepto: string; fecha: string | null; cuenta_id: number | null } | undefined;
  if (!r) return { error: 'No se encontró el ingreso' };
  if (!r.fecha) return { error: 'Ese ingreso no tiene fecha: ponle la fecha en que lo cobraste' };
  const principal = getCuentas(a).find(c => c.principal);
  if (!principal) return { error: 'Marca primero cuál es tu cuenta principal' };
  if (r.cuenta_id !== principal.id) return { error: `Solo un ingreso de la cuenta principal (${principal.nombre}) puede iniciar el mes` };
  return { concepto: r.concepto, fecha: r.fecha.slice(0, 10) };
}

type Fila = { id: number; tipo: 'gasto' | 'ingreso' | 'traspaso'; concepto: string; importe: number; fecha: string; categoria_id: number | null;
  cuenta_id: number | null; contracuenta_id: number | null; registro_id: number | null };

/** Lo que pasaría al mes siguiente: del mes natural de la fecha, desde ese día (gastos cobrados, ingresos y aportaciones hechas) */
function filas(a: Ambito, origen: MesYM, fecha: string): { gastos: Fila[]; ingresos: Fila[]; huchas: Fila[] } {
  const m = mesDe(a, origen);
  if (!m) return { gastos: [], ingresos: [], huchas: [] };
  const todas = getDb().prepare(`SELECT id, tipo, concepto, importe, fecha, categoria_id, cuenta_id, contracuenta_id, registro_id FROM movimientos
    WHERE mes_id = ? AND fecha IS NOT NULL AND substr(fecha, 1, 10) >= ? AND (tipo = 'ingreso' OR realizado = 1)`).all(m.id, fecha) as Fila[];
  return { gastos: todas.filter(f => f.tipo === 'gasto'), ingresos: todas.filter(f => f.tipo === 'ingreso'), huchas: todas.filter(f => f.tipo === 'traspaso') };
}

/** Crea el mes (vacío) si no existe; devuelve su id */
function crearMes(a: Ambito, m: MesYM): number {
  return a ? idMes(a, m.mes, m.anio) : getOrCreateMes(m.mes, m.anio).id;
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
    const destinoId = crearMes(a, d);
    const f = filas(a, origen, plan.fecha);
    const pasar = db.prepare('UPDATE movimientos SET mes_id = ? WHERE id = ?');
    for (const x of [...f.gastos, ...f.ingresos, ...f.huchas]) { pasar.run(destinoId, x.id); movidos++; }
    // El cobro queda como inicio del mes, también para importar extractos de otras cuentas
    guardarCortes(a, { [clave(origen)]: plan.fecha });
    // Si el mes empezaba un día fijo, desde ahora empieza al cobrar este ingreso
    if (getInicioMes(a).modo === 'dia') setInicioMes(a, { modo: 'nomina', concepto: plan.concepto, respaldo: 28 });
  })();
  return { movidos, plan };
}

/** Deja de usar ese ingreso como inicio del mes (no devuelve nada al mes anterior) */
export function desmarcarInicioMes(a: Ambito, ingresoId: number): boolean {
  const r = getDb().prepare("SELECT fecha FROM movimientos WHERE id = ? AND ambito_id = ? AND tipo = 'ingreso'").get(ingresoId, idAmbito(a)) as { fecha: string | null } | undefined;
  if (!r?.fecha) return false;
  const fecha = r.fecha.slice(0, 10), mes = fecha.slice(0, 7);
  if (getCortes(a)[mes] !== fecha) return false;
  quitarCorte(a, mes);
  return true;
}
