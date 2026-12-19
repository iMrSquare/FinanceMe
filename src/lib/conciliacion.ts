import { getDb, idAmbito, getCuentas, type Ambito, type PersonalBanco } from './db';
import { movimientosPorCuenta } from './modelo/saldos';
import { saldoEnFecha } from './cuentas';
import { claveMes } from './inicioMes';
import { saldosBanco } from './saldosBanco';
import { billingDayInMonth } from './billing';
import { getPresupuestoMes } from './presupuestoCategorias';

/**
 * Conciliación de un mes (Personal o Hogar): comprobaciones en verde, ámbar o rojo con su detalle, y el cierre que
 * bloquea el mes y guarda el resultado. Solo lee; lo único que escribe es «Ya no llegará» y el cierre.
 *
 * - Saldos: el saldo de la app en la fecha del último saldo del banco del mes (por fecha, no por mes) es el del banco.
 *   Una cuenta sin saldo del banco en el mes sale en gris («sin comprobar») y no impide el verde.
 * - Traspasos: ninguna pareja gasto/ingreso entre cuentas propias sin juntar, ni traspaso sin cuenta de destino
 *   (un traspaso es una sola línea con sus dos cuentas, así que la entrada siempre cuadra con la salida).
 * - Ingresos: han llegado los ingresos del plan.
 * - Ahorro: lo que cambia cada cuenta de ahorro son aportaciones y retiradas (los rendimientos se muestran; un gasto sin categoría, en ámbar).
 * - Enlaces Personal ↔ Hogar: cada movimiento enlazado tiene su gemelo con el mismo importe.
 * - Pendientes: gastos sin categoría y líneas del plan que no han llegado (salvo «Ya no llegará»).
 * - Presupuesto: categorías que pasan de su límite (solo aviso).
 */

export type Estado = 'verde' | 'ambar' | 'rojo' | 'gris';
export type IdComprobacion = 'saldos' | 'traspasos' | 'ingresos' | 'ahorro' | 'enlaces' | 'pendientes' | 'presupuesto';

export interface Linea {
  estado: Estado;
  texto: string;
  /** Importe con signo o la cifra principal de la línea */
  importe?: number;
  /** Detalle secundario */
  nota?: string;
  /** Movimientos relacionados (ids) */
  movimientos?: { id: number; fecha: string | null; concepto: string; importe: number; cuenta: string | null }[];
  /** Lo que se puede hacer desde la línea */
  accion?: { tipo: 'saldo_banco'; cuenta_id: number; fecha: string } | { tipo: 'descartar'; plan_id: number } | { tipo: 'recuperar'; plan_id: number };
}

export interface Comprobacion { id: IdComprobacion; titulo: string; estado: Estado; resumen: string; lineas: Linea[] }

export interface Conciliacion {
  anio: number; mes: number; mes_id: number | null;
  /** Fechas que abarca el mes (con el inicio de mes del ámbito) */
  desde: string; hasta: string;
  bloqueado: boolean;
  /** Resultado guardado al cerrar */
  cierre: CierreGuardado | null;
  estado: Estado;
  comprobaciones: Comprobacion[];
}

export interface CierreGuardado { fecha: string; estado: Estado; comprobaciones: { id: IdComprobacion; estado: Estado; resumen: string }[] }

export const TITULOS: Record<IdComprobacion, string> = {
  saldos: 'Saldos por cuenta', traspasos: 'Traspasos', ingresos: 'Ingresos', ahorro: 'Ahorro',
  enlaces: 'Enlaces Personal ↔ Hogar', pendientes: 'Pendientes', presupuesto: 'Presupuesto',
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const eur = (n: number) => `${n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const masDias = (f: string, n: number) => { const d = new Date(`${f}T12:00:00`); d.setDate(d.getDate() + n); return iso(d); };
const peor = (estados: Estado[]): Estado =>
  estados.includes('rojo') ? 'rojo' : estados.includes('ambar') ? 'ambar' : estados.includes('verde') ? 'verde' : 'gris';
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;

interface Mov {
  id: number; tipo: 'gasto' | 'ingreso' | 'traspaso'; fecha: string | null; importe: number; concepto: string;
  cuenta_id: number | null; contracuenta_id: number | null; categoria_id: number | null; enlace_id: number | null;
  huella: string | null; huella_contra: string | null; miembro: string | null;
}

export interface FilaPlan {
  id: number; tipo: 'gasto' | 'ingreso' | 'traspaso'; concepto: string; importe: number; periodicidad: string; meses: string | null;
  dia_cobro: string | null; cuenta_id: number | null; contracuenta_id: number | null; categoria_id: number | null; fin: string | null;
  aparte: number; registro_tipo: string | null; clase: string;
}

/** Fechas del mes con el inicio de mes del ámbito (con nómina, p. ej. del 30 al 27) */
export function fechasDelMes(a: Ambito, anio: number, mes: number): { desde: string; hasta: string } {
  const clave = `${anio}-${pad(mes)}`;
  const ini = new Date(anio, mes - 1, 1);
  let desde: string | null = null;
  let hasta: string | null = null;
  for (let i = -25; i <= 56; i++) {
    const d = new Date(ini); d.setDate(d.getDate() + i);
    const f = iso(d);
    if (claveMes(a, f) === clave) { desde ??= f; hasta = f; }
  }
  return desde && hasta ? { desde, hasta } : { desde: iso(ini), hasta: iso(new Date(anio, mes, 0)) };
}

/** ¿Se espera esta línea del plan en el mes? Los no mensuales sin fecha de referencia no se esperan (no se sabe cuándo caen) */
export function esperadaEnMes(p: FilaPlan, anio: number, mes: number): boolean {
  if (Math.abs(p.importe) < 0.005) return false;
  if (p.fin && p.fin.slice(0, 7) < `${anio}-${pad(mes)}`) return false;
  if (!p.dia_cobro) return p.periodicidad === 'mensual';
  return billingDayInMonth({ cobro: p.dia_cobro, periodicidad: p.periodicidad, meses: p.meses }, anio, mes - 1) != null;
}

/**
 * Movimientos del mes que corresponden a cada línea del plan. Cada movimiento va a una sola línea: la de concepto
 * más largo contenido en el suyo («Jose BBVA» antes que «Jose»). Si una línea no encuentra ninguno por concepto:
 * un traspaso, los traspasos a su misma cuenta de destino; un gasto o ingreso con categoría, los de esa categoría
 * (y cuenta, si la tiene).
 */
function cruzarPlan(lineas: FilaPlan[], movs: Mov[]): Map<number, Mov[]> {
  const out = new Map<number, Mov[]>(lineas.map(l => [l.id, []]));
  const usados = new Set<number>();
  for (const m of movs) {
    const texto = ` ${norm(`${m.concepto} ${m.miembro ?? ''}`)} `;
    const candidatas = lineas.filter(l => l.tipo === m.tipo && norm(l.concepto) && texto.includes(` ${norm(l.concepto)} `))
      .sort((x, y) => norm(y.concepto).length - norm(x.concepto).length);
    if (candidatas.length) { out.get(candidatas[0].id)!.push(m); usados.add(m.id); }
  }
  for (const l of lineas) {
    if (out.get(l.id)!.length) continue;
    const libres = movs.filter(m => !usados.has(m.id) && m.tipo === l.tipo);
    const cand = l.tipo === 'traspaso'
      ? libres.filter(m => l.contracuenta_id != null && m.contracuenta_id === l.contracuenta_id)
      : l.categoria_id != null ? libres.filter(m => m.categoria_id === l.categoria_id && (l.cuenta_id == null || m.cuenta_id === l.cuenta_id)) : [];
    out.set(l.id, cand);
  }
  return out;
}

export function conciliarMes(a: Ambito, anio: number, mes: number): Conciliacion {
  const db = getDb();
  const amb = idAmbito(a);
  const fila = db.prepare('SELECT id, bloqueado, conciliacion FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(amb, anio, mes) as
    { id: number; bloqueado: number; conciliacion: string | null } | undefined;
  const { desde, hasta } = fechasDelMes(a, anio, mes);
  const cuentas = getCuentas(a);
  const nombre = new Map(cuentas.map(c => [c.id, c.nombre]));
  const movs: Mov[] = fila ? db.prepare(`SELECT mv.id, mv.tipo, mv.fecha, mv.importe, mv.concepto, mv.cuenta_id, mv.contracuenta_id, mv.categoria_id,
      mv.enlace_id, mv.huella, mv.huella_contra, mb.nombre_visible AS miembro
    FROM movimientos mv LEFT JOIN miembros mb ON mb.id = mv.miembro_id WHERE mv.mes_id = ? AND mv.realizado = 1 ORDER BY mv.fecha, mv.id`).all(fila.id) as Mov[] : [];
  const verMov = (m: Mov) => ({ id: m.id, fecha: m.fecha, concepto: m.concepto, importe: r2(m.importe), cuenta: m.cuenta_id != null ? nombre.get(m.cuenta_id) ?? null : null });
  const listas = movimientosPorCuenta(db, amb);

  const comprobaciones: Comprobacion[] = [
    comprobarSaldos(a, cuentas, desde, hasta, listas),
    comprobarTraspasos(movs, cuentas, verMov),
    ...comprobarPlan(a, fila?.id ?? null, anio, mes, movs, verMov),
    comprobarAhorro(cuentas, desde, hasta, listas),
    comprobarEnlaces(movs, verMov),
    comprobarPresupuesto(a, anio, mes),
  ];
  const orden: IdComprobacion[] = ['saldos', 'traspasos', 'ingresos', 'ahorro', 'enlaces', 'pendientes', 'presupuesto'];
  comprobaciones.sort((x, y) => orden.indexOf(x.id) - orden.indexOf(y.id));

  let cierre: CierreGuardado | null = null;
  try { cierre = fila?.conciliacion ? JSON.parse(fila.conciliacion) as CierreGuardado : null; } catch { cierre = null; }
  return {
    anio, mes, mes_id: fila?.id ?? null, desde, hasta, bloqueado: !!fila?.bloqueado, cierre,
    estado: peor(comprobaciones.map(c => c.estado)), comprobaciones,
  };
}

// ── Saldos ────────────────────────────────────────────────────────────────

function comprobarSaldos(a: Ambito, cuentas: PersonalBanco[], desde: string, hasta: string, listas: ReturnType<typeof movimientosPorCuenta>): Comprobacion {
  const lineas: Linea[] = [];
  for (const c of cuentas) {
    // La cuenta aún no existía
    if (c.fecha_saldo && c.fecha_saldo > hasta) continue;
    const banco = saldosBanco(c.id, desde, hasta).at(-1);
    const lista = listas.get(c.id) ?? [];
    const inicio = saldoEnFecha(a, c.id, masDias(desde, -1), listas);
    if (!banco) {
      const final = saldoEnFecha(a, c.id, hasta, listas);
      lineas.push({ estado: 'gris', texto: c.nombre, importe: final, nota: `Sin saldo del banco · en la app ${eur(final)} el ${hasta.slice(8)}/${hasta.slice(5, 7)}`,
        accion: { tipo: 'saldo_banco', cuenta_id: c.id, fecha: hasta } });
      continue;
    }
    const app = saldoEnFecha(a, c.id, banco.fecha, listas);
    const dif = r2(banco.saldo - app);
    const fechaCorta = `${banco.fecha.slice(8)}/${banco.fecha.slice(5, 7)}`;
    if (Math.abs(dif) < 0.005) {
      lineas.push({ estado: 'verde', texto: c.nombre, importe: banco.saldo, nota: `Banco ${fechaCorta}: ${eur(banco.saldo)} = app · empezó el mes con ${eur(inicio)}` });
      continue;
    }
    // Candidatas: del mes en esa cuenta, sin categoría, con importe parecido a la diferencia o posibles duplicados
    const delMes = lista.filter(m => m.fecha >= desde && m.fecha <= banco.fecha);
    const abs = Math.abs(dif);
    const parecido = (x: number) => Math.abs(Math.abs(x) - abs) <= 1 || Math.abs(Math.abs(x) - abs * 2) <= 0.01 || Math.abs(Math.abs(x) - abs / 2) <= 0.01;
    const repetidos = new Set(delMes.filter((m, i) => delMes.some((o, j) => j !== i && o.fecha === m.fecha && Math.abs(o.importe - m.importe) < 0.005)).map(m => m.clave));
    const candidatas = delMes.filter(m => parecido(m.importe) || repetidos.has(m.clave) || (m.tipo === 'gasto' && !m.categoria));
    lineas.push({
      estado: 'rojo', texto: c.nombre, importe: dif,
      nota: `Banco ${fechaCorta}: ${eur(banco.saldo)} · app ${eur(app)} · ${dif > 0 ? 'en el banco hay' : 'en el banco faltan'} ${eur(abs)}`,
      movimientos: candidatas.slice(0, 20).map(m => ({ id: m.id, fecha: m.conFecha ? m.fecha : null, concepto: m.concepto, importe: r2(m.importe), cuenta: c.nombre })),
      accion: { tipo: 'saldo_banco', cuenta_id: c.id, fecha: banco.fecha },
    });
  }
  const comparadas = lineas.filter(l => l.estado !== 'gris');
  const cuadran = comparadas.filter(l => l.estado === 'verde').length;
  const sin = lineas.length - comparadas.length;
  const resumen = !comparadas.length ? (lineas.length ? 'Sin saldos del banco: escribe el de alguna cuenta para comprobarla' : 'Sin cuentas')
    : `${cuadran} de ${comparadas.length} cuadran${sin ? ` · ${plural(sin, 'sin comprobar', 'sin comprobar')}` : ''}`;
  return { id: 'saldos', titulo: TITULOS.saldos, estado: peor(lineas.map(l => l.estado)), resumen, lineas };
}

// ── Traspasos ─────────────────────────────────────────────────────────────

function comprobarTraspasos(movs: Mov[], cuentas: PersonalBanco[], verMov: (m: Mov) => NonNullable<Linea['movimientos']>[number]): Comprobacion {
  const lineas: Linea[] = [];
  const nombre = new Map(cuentas.map(c => [c.id, c.nombre]));
  // Traspaso sin una de sus cuentas: falta adónde va (o de dónde sale) el dinero
  for (const m of movs.filter(x => x.tipo === 'traspaso' && x.contracuenta_id == null)) {
    lineas.push({ estado: 'rojo', texto: `«${m.concepto || 'Traspaso'}» sale de ${nombre.get(m.cuenta_id ?? -1) ?? '—'} sin cuenta de destino`, importe: -r2(m.importe), movimientos: [verMov(m)] });
  }
  // Parejas sin juntar: un gasto en una cuenta y un ingreso en otra propia, mismo importe, a ±3 días
  const sueltos = movs.filter(x => (x.tipo === 'gasto' || x.tipo === 'ingreso') && x.enlace_id == null && x.cuenta_id != null && x.fecha);
  const vistos = new Set<number>();
  for (const g of sueltos.filter(x => x.tipo === 'gasto')) {
    const i = sueltos.find(x => x.tipo === 'ingreso' && !vistos.has(x.id) && x.cuenta_id !== g.cuenta_id && Math.abs(x.importe - g.importe) < 0.005
      && Math.abs((Date.parse(x.fecha!) - Date.parse(g.fecha!)) / 864e5) <= 3);
    if (!i) continue;
    vistos.add(i.id);
    lineas.push({ estado: 'rojo', texto: `Salida de ${nombre.get(g.cuenta_id!)} y entrada en ${nombre.get(i.cuenta_id!)} sin juntar en un traspaso`, importe: r2(g.importe),
      movimientos: [verMov(g), verMov(i)] });
  }
  const resumen = lineas.length ? plural(lineas.length, 'traspaso cojo', 'traspasos cojos') : 'Ninguno cojo';
  return { id: 'traspasos', titulo: TITULOS.traspasos, estado: lineas.length ? 'rojo' : 'verde', resumen, lineas };
}

// ── Plan: ingresos y pendientes ──────────────────────────────────────────

function comprobarPlan(a: Ambito, mesId: number | null, anio: number, mes: number, movs: Mov[],
  verMov: (m: Mov) => NonNullable<Linea['movimientos']>[number]): Comprobacion[] {
  const db = getDb();
  const amb = idAmbito(a);
  const plan = (db.prepare(`SELECT id, tipo, concepto, importe, periodicidad, meses, dia_cobro, cuenta_id, contracuenta_id, categoria_id, fin, aparte, registro_tipo, clase
    FROM plan WHERE ambito_id = ? ORDER BY orden, id`).all(amb) as FilaPlan[])
    // Lo que se paga dentro de un total (recurrentes que no van en su propia línea) no se espera suelto
    .filter(p => p.clase !== 'recurrente' || p.aparte || p.registro_tipo)
    .filter(p => esperadaEnMes(p, anio, mes));
  const descartados = new Set(mesId == null ? [] : (db.prepare('SELECT plan_id FROM plan_descartes WHERE mes_id = ?').all(mesId) as { plan_id: number }[]).map(r => r.plan_id));
  const cruce = cruzarPlan(plan, movs);

  // Ingresos
  const ingresos: Linea[] = plan.filter(p => p.tipo === 'ingreso').map(p => {
    const llegados = cruce.get(p.id)!;
    const total = r2(llegados.reduce((t, m) => t + m.importe, 0));
    if (!llegados.length) {
      return descartados.has(p.id)
        ? { estado: 'verde' as Estado, texto: p.concepto, importe: p.importe, nota: 'Este mes no llegará', accion: { tipo: 'recuperar' as const, plan_id: p.id } }
        : { estado: 'rojo' as Estado, texto: p.concepto, importe: p.importe, nota: `No ha llegado (${eur(p.importe)} en el plan)`, accion: { tipo: 'descartar' as const, plan_id: p.id } };
    }
    const dias = [...new Set(llegados.map(m => m.fecha?.slice(8, 10)).filter(Boolean))].join(', ');
    // Un 5 % arriba o abajo cuenta como llegado (una nómina con pagas o retenciones distintas)
    const igual = Math.abs(total - p.importe) <= Math.max(0.005, p.importe * 0.05);
    return {
      estado: igual ? 'verde' as Estado : 'ambar' as Estado, texto: p.concepto, importe: total,
      nota: igual ? `${eur(total)}${dias ? ` · llegó el ${dias}` : ''}${Math.abs(total - p.importe) >= 0.005 ? ` (${eur(p.importe)} en el plan)` : ''}`
        : `Ha llegado ${eur(total)} y el plan dice ${eur(p.importe)}`,
      movimientos: llegados.map(verMov),
    };
  });

  // Pendientes: gastos sin categoría y lo que el plan esperaba y no ha llegado
  const pendientes: Linea[] = [];
  const sinCategoria = movs.filter(m => m.tipo === 'gasto' && m.categoria_id == null);
  if (sinCategoria.length) {
    pendientes.push({ estado: 'ambar', texto: `${plural(sinCategoria.length, 'gasto sin categoría', 'gastos sin categoría')}`,
      importe: -r2(sinCategoria.reduce((t, m) => t + m.importe, 0)), movimientos: sinCategoria.map(verMov) });
  }
  for (const p of plan.filter(x => x.tipo !== 'ingreso')) {
    if (cruce.get(p.id)!.length) continue;
    if (descartados.has(p.id)) pendientes.push({ estado: 'verde', texto: p.concepto, importe: p.importe, nota: 'Este mes no llegará', accion: { tipo: 'recuperar', plan_id: p.id } });
    else pendientes.push({ estado: 'ambar', texto: p.concepto, importe: p.importe, nota: 'No ha llegado', accion: { tipo: 'descartar', plan_id: p.id } });
  }
  const sinLlegar = pendientes.filter(l => l.accion?.tipo === 'descartar').length;
  const resumenPend = [sinCategoria.length ? plural(sinCategoria.length, 'sin categoría', 'sin categoría') : '', sinLlegar ? plural(sinLlegar, 'sin llegar', 'sin llegar') : '']
    .filter(Boolean).join(' · ') || 'Nada pendiente';
  const resumenIng = !ingresos.length ? 'El plan no espera ingresos este mes'
    : ingresos.filter(l => l.estado === 'verde').length === ingresos.length
      ? ingresos.map(l => `${l.texto} ${eur(l.importe ?? 0)}`).join(' · ')
      : `${ingresos.filter(l => l.estado !== 'rojo').length} de ${ingresos.length} han llegado`;
  return [
    { id: 'ingresos', titulo: TITULOS.ingresos, estado: ingresos.length ? peor(ingresos.map(l => l.estado)) : 'verde', resumen: resumenIng, lineas: ingresos },
    { id: 'pendientes', titulo: TITULOS.pendientes, estado: pendientes.some(l => l.estado === 'ambar') ? 'ambar' : 'verde', resumen: resumenPend, lineas: pendientes },
  ];
}

// ── Ahorro ────────────────────────────────────────────────────────────────

function comprobarAhorro(cuentas: PersonalBanco[], desde: string, hasta: string, listas: ReturnType<typeof movimientosPorCuenta>): Comprobacion {
  const lineas: Linea[] = [];
  for (const c of cuentas.filter(x => x.tipo === 'ahorro' || x.tipo === 'inversion')) {
    if (c.fecha_saldo && c.fecha_saldo > hasta) continue;
    const delMes = (listas.get(c.id) ?? []).filter(m => m.fecha >= desde && m.fecha <= hasta);
    if (!delMes.length) continue;
    const subida = r2(delMes.reduce((t, m) => t + m.importe, 0));
    const aportado = r2(delMes.filter(m => m.tipo === 'traspaso').reduce((t, m) => t + m.importe, 0));
    const otros = delMes.filter(m => m.tipo !== 'traspaso');
    const gastos = otros.filter(m => m.tipo === 'gasto');
    // Un gasto con categoría es dinero sacado del ahorro para pagar algo (bien); sin ella, quizá era una retirada
    const dudosos = gastos.filter(m => !m.categoria);
    const rendimientos = r2(otros.filter(m => m.tipo === 'ingreso').reduce((t, m) => t + m.importe, 0));
    const signo = (n: number) => `${n >= 0 ? '+' : '−'}${eur(Math.abs(n))}`;
    const partes = [`aportado ${signo(aportado)}`, rendimientos ? `rendimientos ${signo(rendimientos)}` : '', gastos.length ? `gastos ${signo(r2(gastos.reduce((t, m) => t + m.importe, 0)))}` : ''];
    lineas.push({
      estado: dudosos.length ? 'ambar' : 'verde', texto: c.nombre, importe: subida,
      nota: `${signo(subida)} en el mes: ${partes.filter(Boolean).join(' · ')}${dudosos.length ? ' · un gasto sin categoría en una cuenta de ahorro: ¿es una retirada?' : ''}`,
      movimientos: gastos.length ? gastos.map(m => ({ id: m.id, fecha: m.conFecha ? m.fecha : null, concepto: `${m.concepto}${m.categoria ? ` · ${m.categoria}` : ''}`, importe: r2(m.importe), cuenta: c.nombre })) : undefined,
    });
  }
  const resumen = lineas.length ? lineas.map(l => `${l.texto} ${(l.importe ?? 0) >= 0 ? '+' : '−'}${eur(Math.abs(l.importe ?? 0))}`).join(' · ') : 'Sin movimientos en cuentas de ahorro';
  return { id: 'ahorro', titulo: TITULOS.ahorro, estado: lineas.length ? peor(lineas.map(l => l.estado)) : 'verde', resumen, lineas };
}

// ── Enlaces ───────────────────────────────────────────────────────────────

function comprobarEnlaces(movs: Mov[], verMov: (m: Mov) => NonNullable<Linea['movimientos']>[number]): Comprobacion {
  const db = getDb();
  const enlazados = movs.filter(m => m.enlace_id != null);
  const lineas: Linea[] = [];
  for (const m of enlazados) {
    const g = db.prepare(`SELECT mv.importe, a.tipo AS ambito FROM movimientos mv JOIN ambitos a ON a.id = mv.ambito_id WHERE mv.id = ?`).get(m.enlace_id) as
      { importe: number; ambito: string } | undefined;
    if (!g) lineas.push({ estado: 'rojo', texto: `«${m.concepto}» no tiene su gemelo`, importe: r2(m.importe), movimientos: [verMov(m)] });
    else if (Math.abs(Math.abs(g.importe) - Math.abs(m.importe)) >= 0.005) {
      lineas.push({ estado: 'rojo', texto: `«${m.concepto}»: aquí ${eur(m.importe)} y en ${g.ambito === 'hogar' ? 'el Hogar' : 'Personal'} ${eur(g.importe)}`, importe: r2(m.importe), movimientos: [verMov(m)] });
    }
  }
  const resumen = !enlazados.length ? 'Ningún movimiento enlazado' : lineas.length ? plural(lineas.length, 'enlace roto', 'enlaces rotos')
    : `${enlazados.length} de ${enlazados.length} con su gemelo`;
  return { id: 'enlaces', titulo: TITULOS.enlaces, estado: lineas.length ? 'rojo' : 'verde', resumen, lineas };
}

// ── Presupuesto ───────────────────────────────────────────────────────────

function comprobarPresupuesto(a: Ambito, anio: number, mes: number): Comprobacion {
  const cats = getPresupuestoMes(a, anio, mes).categorias.filter(c => c.importe != null);
  const pasadas = cats.filter(c => c.gastado > (c.importe ?? 0) + 0.005);
  const lineas: Linea[] = pasadas.map(c => ({ estado: 'ambar', texto: c.nombre, importe: r2(c.gastado), nota: `${eur(c.gastado)} de ${eur(c.importe ?? 0)}` }));
  const resumen = !cats.length ? 'Sin presupuesto este mes' : pasadas.length ? pasadas.map(c => `${c.nombre}: ${eur(c.gastado)} de ${eur(c.importe ?? 0)}`).join(' · ')
    : 'Ninguna categoría se pasa';
  return { id: 'presupuesto', titulo: TITULOS.presupuesto, estado: pasadas.length ? 'ambar' : 'verde', resumen, lineas };
}

// ── Acciones ──────────────────────────────────────────────────────────────

/** «Ya no llegará» (o deshacerlo) para una línea del plan en un mes */
export function descartarPlan(a: Ambito, planId: number, anio: number, mes: number, descartar: boolean): boolean {
  const db = getDb();
  const amb = idAmbito(a);
  const p = db.prepare('SELECT 1 FROM plan WHERE id = ? AND ambito_id = ?').get(planId, amb);
  const m = db.prepare('SELECT id FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(amb, anio, mes) as { id: number } | undefined;
  if (!p || !m) return false;
  if (descartar) db.prepare('INSERT OR IGNORE INTO plan_descartes (plan_id, mes_id) VALUES (?, ?)').run(planId, m.id);
  else db.prepare('DELETE FROM plan_descartes WHERE plan_id = ? AND mes_id = ?').run(planId, m.id);
  return true;
}

/**
 * Cierra el mes: sin nada en rojo y con el ámbar aceptado, lo bloquea y guarda el resultado. Las cuentas sin saldo
 * del banco (en gris) no lo impiden.
 */
export function cerrarMesConciliado(a: Ambito, anio: number, mes: number, aceptarAmbar: boolean): { ok: true; conciliacion: Conciliacion } | { error: string } {
  const c = conciliarMes(a, anio, mes);
  if (c.mes_id == null) return { error: 'El mes no existe' };
  const rojas = c.comprobaciones.filter(x => x.estado === 'rojo');
  if (rojas.length) return { error: `No se puede cerrar con comprobaciones en rojo: ${rojas.map(x => x.titulo).join(', ')}` };
  if (c.estado === 'ambar' && !aceptarAmbar) return { error: 'Hay avisos en ámbar: acéptalos para cerrar el mes' };
  const guardado: CierreGuardado = {
    fecha: iso(new Date()), estado: c.estado,
    comprobaciones: c.comprobaciones.map(x => ({ id: x.id, estado: x.estado, resumen: x.resumen })),
  };
  getDb().prepare('UPDATE meses SET bloqueado = 1, autobloqueado = 1, conciliacion = ? WHERE id = ?').run(JSON.stringify(guardado), c.mes_id);
  return { ok: true, conciliacion: conciliarMes(a, anio, mes) };
}

/** El último mes ya pasado sin cerrar (con datos); si están todos cerrados, el mes actual */
export function mesParaConciliar(a: Ambito): { anio: number; mes: number } {
  const d = new Date();
  const actual = d.getFullYear() * 12 + d.getMonth();
  const r = getDb().prepare(`SELECT m.anio, m.mes FROM meses m WHERE m.ambito_id = ? AND m.conciliacion IS NULL AND m.anio * 12 + m.mes - 1 < ?
    AND EXISTS (SELECT 1 FROM movimientos mv WHERE mv.mes_id = m.id) ORDER BY m.anio DESC, m.mes DESC LIMIT 1`).get(idAmbito(a), actual) as { anio: number; mes: number } | undefined;
  return r ?? { anio: d.getFullYear(), mes: d.getMonth() + 1 };
}
