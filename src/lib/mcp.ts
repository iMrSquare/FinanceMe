import {
  getDb, getMes, getMeses, getGastos, getIngresos, getPrestamos, getMovimientosMes, getHuchas,
  getCategorias, getPersonalCategorias, getPersonalMes, getPersonalMeses,
  getPersonalGastosMes, getPersonalIngresosMes, getEstadisticasGastos, getPersonalEstadisticas,
  createMovimiento, updateMovimiento, deleteMovimiento, getMovimiento, getHucha, isMesBloqueado, isPersonalMesBloqueado,
  isHogarActivated, getNombreMes, getHogarRecurrentes, getPersonalSuscripciones, type Ambito, type DbUser,
} from './db';
import { getResumenCuentas, getCuentaDetalle, validarTransferencia, createTransferencia } from './cuentas';
import { getPresupuestoMes, setPresupuestoCategoria } from './presupuestoCategorias';
import { terminado } from './recurrentes';
import { monthlyEquivalent } from './billing';
import { mensualHucha } from './huchas';
import { canEdit } from './auth';
import type { AccesoIntegracion } from './integraciones';
import type { Permiso } from './permisos';

/**
 * Servidor MCP de FinanceMe (JSON-RPC 2.0 sobre HTTP, sin estado).
 * Herramientas de consulta para cualquier clave; las de alta, con permiso de añadir; las de cambiar y
 * borrar, solo con permiso de editar.
 */

export const VERSIONES_PROTOCOLO = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

type Lugar = 'personal' | 'hogar';
type Args = Record<string, unknown>;

class ErrorHerramienta extends Error {}
const fallo = (msg: string): never => { throw new ErrorHerramienta(msg); };

// ── Esquemas ──────────────────────────────────────────────────────────────

const AMBITO = {
  type: 'string', enum: ['personal', 'hogar'],
  description: 'Finanzas personales del usuario o las compartidas del Hogar. Por defecto, personal.',
};
const ANIO = { type: 'integer', description: 'Año, p. ej. 2026. Por defecto, el actual.' };
const MES = { type: 'integer', minimum: 1, maximum: 12, description: 'Mes del 1 al 12. Por defecto, el actual.' };
const FECHA = { type: 'string', description: 'Fecha YYYY-MM-DD. Decide en qué mes se apunta. Por defecto, hoy.' };

interface Herramienta {
  name: string; title: string; description: string;
  inputSchema: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  /** Permiso mínimo: 0 consultar, 1 añadir, 2 editar y eliminar */
  nivel: Permiso;
  run: (args: Args, ctx: Contexto) => unknown;
}

interface Contexto { user: DbUser; permiso: Permiso }

const ID = { type: 'integer', description: 'Id de la línea (lo devuelven resumen_mes y buscar_gastos)' };

const HERRAMIENTAS: Herramienta[] = [
  {
    name: 'resumen_mes', title: 'Resumen de un mes', nivel: 0,
    description: 'Ingresos, gastos, préstamos (Hogar) y aportaciones a huchas de un mes, con los totales y lo que queda en cuenta. Los gastos con cobrado=false aún no han llegado al banco.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO, anio: ANIO, mes: MES } },
    run: resumenMes,
  },
  {
    name: 'listar_meses', title: 'Meses creados', nivel: 0,
    description: 'Meses que existen en la aplicación (solo en ellos se pueden apuntar movimientos), del más reciente al más antiguo.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO } },
    run: (args, ctx) => {
      const { lugar } = ambitoDe(args, ctx, false);
      const meses = lugar === 'hogar' ? getMeses() : getPersonalMeses(ctx.user.id);
      return meses.map(m => ({ anio: m.anio, mes: m.mes, nombre: getNombreMes(m.mes, m.anio), bloqueado: !!m.bloqueado }));
    },
  },
  {
    name: 'listar_huchas', title: 'Huchas de ahorro', nivel: 0,
    description: 'Huchas con su saldo actual, el objetivo (si tienen) y lo que habría que aportar al mes para llegar a tiempo.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO } },
    run: (args, ctx) => getHuchas(ambitoDe(args, ctx, false).a).map(h => ({
      id: h.id, nombre: h.nombre, emoji: h.emoji, saldo: redondea(h.saldo),
      objetivo: h.objetivo, fecha_objetivo: h.fecha_objetivo, aportacion_mensual_necesaria: redondeaONull(mensualHucha(h)),
    })),
  },
  {
    name: 'listar_categorias', title: 'Categorías y cuentas', nivel: 0,
    description: 'Categorías de gasto y cuentas (bancos) que se pueden usar al apuntar un gasto.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO } },
    run: (args, ctx) => {
      const { lugar, a } = ambitoDe(args, ctx, false);
      const cats = lugar === 'hogar' ? getCategorias('gasto') : getPersonalCategorias(ctx.user.id);
      return { categorias: cats.filter(c => !c.oculta).map(c => c.nombre), bancos: getResumenCuentas(a).map(b => b.nombre) };
    },
  },
  {
    name: 'listar_cuentas', title: 'Cuentas y saldos', nivel: 0,
    description: 'Cuentas (bancos, tarjetas, efectivo) con su saldo actual y el proyectado con lo pendiente de cobrar y pagar. Con «cuenta» devuelve además sus últimos movimientos.',
    inputSchema: { type: 'object', properties: {
      ambito: AMBITO,
      cuenta: { type: ['integer', 'string'], description: 'Id o nombre de una cuenta para ver sus movimientos' },
      limite: { type: 'integer', minimum: 1, maximum: 200, description: 'Movimientos a devolver (por defecto 30)' },
    } },
    run: listarCuentas,
  },
  {
    name: 'presupuesto_mes', title: 'Presupuesto de un mes', nivel: 0,
    description: 'Presupuesto por categoría de un mes: lo previsto, lo gastado y lo que queda, agrupado por grupo de categorías.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO, anio: ANIO, mes: MES } },
    run: presupuestoMes,
  },
  {
    name: 'listar_recurrentes', title: 'Pagos recurrentes', nivel: 0,
    description: 'Suscripciones, préstamos y pagos que se repiten, con su periodicidad, el equivalente mensual y la fecha de fin si la tienen. «aparte» indica que salen en su propia línea en el Mes.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO, incluir_terminados: { type: 'boolean', description: 'Incluir los que ya terminaron (por defecto no)' } } },
    run: (args, ctx) => {
      const { lugar } = ambitoDe(args, ctx, false);
      const todos = lugar === 'hogar' ? getHogarRecurrentes() : getPersonalSuscripciones(ctx.user.id);
      return todos.filter(r => args.incluir_terminados === true || !terminado(r)).map(r => ({
        id: r.id, nombre: r.nombre, importe: r.importe, periodicidad: r.periodicidad, meses: r.meses, cobro: r.cobro,
        equivalente_mensual: redondea(monthlyEquivalent(r)), categoria: r.categoria, banco: r.banco,
        fin: r.fin, terminado: terminado(r), aparte: !!r.aparte, comentario: r.comentario,
      }));
    },
  },
  {
    name: 'buscar_gastos', title: 'Buscar gastos', nivel: 0,
    description: 'Busca gastos por texto del concepto, categoría y rango de meses. Devuelve como mucho 200, del más reciente al más antiguo, y la suma.',
    inputSchema: {
      type: 'object', properties: {
        ambito: AMBITO,
        texto: { type: 'string', description: 'Parte del concepto (sin distinguir mayúsculas)' },
        categoria: { type: 'string' },
        desde: { type: 'string', description: 'Mes inicial YYYY-MM' },
        hasta: { type: 'string', description: 'Mes final YYYY-MM' },
      },
    },
    run: buscarGastos,
  },
  {
    name: 'gastos_por_categoria', title: 'Gasto por categoría', nivel: 0,
    description: 'Total y media mensual de gasto por categoría en los últimos meses o en un rango.',
    inputSchema: {
      type: 'object', properties: {
        ambito: AMBITO,
        meses: { type: 'integer', minimum: 1, maximum: 60, description: 'Últimos N meses (por defecto 6) si no se da rango' },
        desde: { type: 'string', description: 'Mes inicial YYYY-MM' },
        hasta: { type: 'string', description: 'Mes final YYYY-MM' },
      },
    },
    run: (args, ctx) => {
      const { lugar } = ambitoDe(args, ctx, false);
      const desde = ym(args.desde), hasta = ym(args.hasta);
      const filtro = desde || hasta ? { desde: desde ?? undefined, hasta: hasta ?? undefined } : { limit: entero(args.meses) ?? 6 };
      const e = lugar === 'hogar' ? getEstadisticasGastos(filtro) : getPersonalEstadisticas(ctx.user.id, filtro);
      return {
        meses: e.mesesKeys ?? e.mesesLabels,
        categorias: e.categorias.map(c => ({ categoria: c.categoria, total: redondea(c.total), media_mensual: redondea(c.promedio), por_mes: c.totalesPorMes.map(redondea) })),
      };
    },
  },
  {
    name: 'anadir_gasto', title: 'Apuntar un gasto', nivel: 1,
    description: 'Apunta un gasto en el mes de su fecha. El mes tiene que existir y no estar bloqueado. Usa una categoría de listar_categorias.',
    inputSchema: {
      type: 'object', required: ['concepto', 'importe'], properties: {
        ambito: AMBITO,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0, description: 'Importe en euros, en positivo' },
        fecha: FECHA,
        categoria: { type: 'string' },
        banco: { type: 'string' },
        comentario: { type: 'string' },
        cobrado: { type: 'boolean', description: 'Si el cargo ya ha llegado al banco. Por defecto, sí.' },
      },
    },
    run: anadirGasto,
  },
  {
    name: 'anadir_ingreso', title: 'Apuntar un ingreso', nivel: 1,
    description: 'Apunta un ingreso en el mes de su fecha. En Hogar, el concepto es quién aporta. El mes tiene que existir y no estar bloqueado.',
    inputSchema: {
      type: 'object', required: ['concepto', 'importe'], properties: {
        ambito: AMBITO,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: FECHA,
        comentario: { type: 'string' },
      },
    },
    run: anadirIngreso,
  },
  {
    name: 'mover_hucha', title: 'Aportar o retirar de una hucha', nivel: 1,
    description: 'Apunta una aportación a una hucha o una retirada, en el mes de su fecha. La hucha se indica por id o por nombre (de listar_huchas).',
    inputSchema: {
      type: 'object', required: ['hucha', 'tipo', 'importe'], properties: {
        ambito: AMBITO,
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha' },
        tipo: { type: 'string', enum: ['aportar', 'retirar'] },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: FECHA,
        comentario: { type: 'string' },
      },
    },
    run: moverHucha,
  },
  {
    name: 'anadir_transferencia', title: 'Apuntar una transferencia', nivel: 1,
    description: 'Apunta un traspaso de dinero entre dos cuentas propias (de listar_cuentas). No es gasto ni ingreso: solo mueve saldo.',
    inputSchema: {
      type: 'object', required: ['origen', 'destino', 'importe'], properties: {
        ambito: AMBITO,
        origen: { type: ['integer', 'string'], description: 'Id o nombre de la cuenta de la que sale' },
        destino: { type: ['integer', 'string'], description: 'Id o nombre de la cuenta a la que llega' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: FECHA,
        concepto: { type: 'string' }, comentario: { type: 'string' },
      },
    },
    run: anadirTransferencia,
  },
  {
    name: 'editar_gasto', title: 'Cambiar un gasto', nivel: 2,
    description: 'Cambia un gasto ya apuntado. Solo se modifican los campos que pases. La fecha tiene que seguir dentro del mismo mes y el mes no puede estar bloqueado.',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: ID,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD, del mismo mes' },
        categoria: { type: 'string' }, banco: { type: 'string' }, comentario: { type: 'string' },
        cobrado: { type: 'boolean' },
      },
    },
    run: editarGasto,
  },
  {
    name: 'eliminar_gasto', title: 'Borrar un gasto', nivel: 2,
    description: 'Borra un gasto de un mes no bloqueado. No se puede deshacer: confirma antes con el usuario.',
    inputSchema: { type: 'object', required: ['id'], properties: { ambito: AMBITO, id: ID } },
    run: eliminarGasto,
  },
  {
    name: 'editar_ingreso', title: 'Cambiar un ingreso', nivel: 2,
    description: 'Cambia un ingreso ya apuntado (solo los campos que pases). En Hogar no hay fecha. El mes no puede estar bloqueado.',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: ID,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD, del mismo mes (solo Personal)' },
        comentario: { type: 'string' },
      },
    },
    run: editarIngreso,
  },
  {
    name: 'eliminar_ingreso', title: 'Borrar un ingreso', nivel: 2,
    description: 'Borra un ingreso de un mes no bloqueado. No se puede deshacer: confirma antes con el usuario.',
    inputSchema: { type: 'object', required: ['id'], properties: { ambito: AMBITO, id: ID } },
    run: eliminarIngreso,
  },
  {
    name: 'editar_movimiento_hucha', title: 'Cambiar un movimiento de hucha', nivel: 2,
    description: 'Cambia una aportación o retirada de una hucha (solo los campos que pases). Ninguna hucha puede quedar en negativo y el mes no puede estar bloqueado.',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: { type: 'integer', description: 'Id del movimiento (lo devuelve resumen_mes en «huchas»)' },
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha, para pasarlo a otra' },
        tipo: { type: 'string', enum: ['aportar', 'retirar'] },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD' },
        comentario: { type: 'string' },
      },
    },
    run: editarMovimiento,
  },
  {
    name: 'eliminar_movimiento_hucha', title: 'Borrar un movimiento de hucha', nivel: 2,
    description: 'Borra una aportación o retirada de una hucha en un mes no bloqueado. No se puede deshacer: confirma antes con el usuario.',
    inputSchema: { type: 'object', required: ['id'], properties: { ambito: AMBITO, id: { type: 'integer' } } },
    run: eliminarMovimiento,
  },
  {
    name: 'fijar_presupuesto', title: 'Poner el presupuesto de una categoría', nivel: 2,
    description: 'Pone, cambia o quita (importe null) el presupuesto de una categoría en un mes.',
    inputSchema: {
      type: 'object', required: ['categoria'], properties: {
        ambito: AMBITO, anio: ANIO, mes: MES,
        categoria: { type: 'string', description: 'Nombre de la categoría (de listar_categorias)' },
        importe: { type: ['number', 'null'], minimum: 0, description: 'Máximo a gastar ese mes; null para quitarlo' },
      },
    },
    run: fijarPresupuesto,
  },
];

// ── Ayudantes ─────────────────────────────────────────────────────────────

const redondea = (n: number) => Math.round(n * 100) / 100;
const redondeaONull = (n: number | null) => (n == null ? null : redondea(n));
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const entero = (v: unknown) => (Number.isInteger(Number(v)) && v != null && v !== '' ? Number(v) : null);
const ym = (v: unknown) => (typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v) ? v : null);
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

function hoy(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function ambitoDe(args: Args, ctx: Contexto, escribir: boolean): { lugar: Lugar; a: Ambito } {
  const lugar: Lugar = args.ambito === 'hogar' ? 'hogar' : 'personal';
  if (lugar === 'hogar') {
    if (ctx.user.role !== 'admin' && !isHogarActivated()) fallo('El Hogar no está activado para este usuario');
    if (escribir && !canEdit(ctx.user.role)) fallo('Tu usuario solo puede consultar el Hogar, no añadir datos');
    return { lugar, a: null };
  }
  return { lugar, a: { userId: ctx.user.id } };
}

function anioMes(args: Args): { anio: number; mes: number } {
  const d = new Date();
  const anio = entero(args.anio) ?? d.getFullYear();
  const mes = entero(args.mes) ?? d.getMonth() + 1;
  if (mes < 1 || mes > 12) fallo('Mes no válido (1-12)');
  return { anio, mes };
}

function fechaDe(args: Args): { fecha: string; anio: number; mes: number } {
  const f = args.fecha == null || args.fecha === '' ? hoy() : String(args.fecha);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f))) fallo('Fecha no válida: usa YYYY-MM-DD');
  return { fecha: f, anio: Number(f.slice(0, 4)), mes: Number(f.slice(5, 7)) };
}

function importeDe(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) fallo('El importe debe ser un número mayor que 0');
  return redondea(n);
}

/** Mes abierto donde apuntar; falla si no existe o está bloqueado */
function mesAbierto(lugar: Lugar, userId: number, anio: number, mes: number): number {
  const m = lugar === 'hogar' ? getMes(mes, anio) : getPersonalMes(userId, mes, anio);
  const nombre = getNombreMes(mes, anio);
  if (!m) fallo(`${nombre} no existe todavía en ${lugar === 'hogar' ? 'el Hogar' : 'Personal'}. Créalo primero en la aplicación.`);
  if (m!.bloqueado) fallo(`${nombre} está bloqueado. Desbloquéalo en la aplicación para añadir movimientos.`);
  return m!.id;
}

/** Categoría tal como existe en la app (sin distinguir mayúsculas ni tildes) */
function categoriaValida(lugar: Lugar, userId: number, cat: string | null): string | null {
  if (!cat) return null;
  const todas = lugar === 'hogar' ? getCategorias('gasto').map(c => c.nombre) : getPersonalCategorias(userId).map(c => c.nombre);
  const encontrada = todas.find(c => norm(c) === norm(cat));
  if (!encontrada) fallo(`La categoría «${cat}» no existe. Categorías disponibles: ${todas.join(', ') || 'ninguna'}`);
  return encontrada!;
}

// ── Consultas ─────────────────────────────────────────────────────────────

/** Cuenta por id o nombre (sin distinguir mayúsculas ni tildes) */
function cuentaDe(a: Ambito, v: unknown) {
  const cuentas = getResumenCuentas(a);
  const c = cuentas.find(x => x.id === entero(v)) ?? cuentas.find(x => typeof v === 'string' && norm(x.nombre) === norm(v));
  if (!c) fallo(`La cuenta «${String(v)}» no existe. Cuentas: ${cuentas.map(x => x.nombre).join(', ') || 'ninguna'}`);
  return c!;
}

function listarCuentas(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const resumen = (c: ReturnType<typeof getResumenCuentas>[number]) => ({
    id: c.id, nombre: c.nombre, tipo: c.tipo, principal: !!c.principal,
    saldo_actual: redondea(c.saldo_actual), saldo_proyectado: redondea(c.saldo_proyectado),
  });
  if (args.cuenta == null || args.cuenta === '') {
    const cuentas = getResumenCuentas(a).map(resumen);
    return { cuentas, saldo_total: redondea(cuentas.reduce((s, c) => s + c.saldo_actual, 0)) };
  }
  const det = getCuentaDetalle(a, cuentaDe(a, args.cuenta).id)!;
  const limite = Math.min(200, Math.max(1, entero(args.limite) ?? 30));
  return {
    ...resumen(det.cuenta),
    movimientos: det.movimientos.slice(-limite).reverse().map(m => ({
      tipo: m.tipo, id: m.id, fecha: m.conFecha ? m.fecha : null, mes: `${m.anio}-${String(m.mes).padStart(2, '0')}`,
      concepto: m.concepto, categoria: m.categoria, contraparte: m.contraparte, importe: redondea(m.importe),
      pendiente: !m.realizado, saldo: redondea(m.saldo), comentario: m.comentario,
    })),
  };
}

function presupuestoMes(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const { anio, mes } = anioMes(args);
  const p = getPresupuestoMes(a, anio, mes);
  const conPres = p.categorias.filter(c => c.importe != null);
  const grupo = (id: number | null) => p.grupos.find(g => g.id === id)?.nombre ?? 'Sin grupo';
  const previsto = conPres.reduce((s, c) => s + (c.importe ?? 0), 0);
  const gastado = conPres.reduce((s, c) => s + c.gastado, 0);
  return {
    mes: getNombreMes(mes, anio), tiene_presupuesto: conPres.length > 0,
    totales: { previsto: redondea(previsto), gastado: redondea(gastado), queda: redondea(previsto - gastado) },
    categorias: conPres.map(c => ({ categoria: c.nombre, grupo: grupo(c.grupo_id), previsto: c.importe, gastado: redondea(c.gastado), queda: redondea((c.importe ?? 0) - c.gastado) })),
    fuera_del_presupuesto: p.categorias.filter(c => c.importe == null && Math.abs(c.gastado) >= 0.005).map(c => ({ categoria: c.nombre, gastado: redondea(c.gastado) })),
    sin_categoria: redondea(p.sinCategoria),
  };
}

function resumenMes(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, false);
  const { anio, mes } = anioMes(args);
  const nombre = getNombreMes(mes, anio);
  const m = lugar === 'hogar' ? getMes(mes, anio) : getPersonalMes(ctx.user.id, mes, anio);
  if (!m) return { mes: nombre, existe: false, aviso: 'Este mes no está creado en la aplicación' };

  const huchas = getMovimientosMes(m.id, a).map(mv => ({
    id: mv.id, hucha: mv.hucha_nombre, fecha: mv.fecha, importe: redondea(mv.importe), comentario: mv.comentario, hecho: !!mv.hecho,
  }));
  const ahorro = huchas.reduce((s, h) => s + h.importe, 0);

  if (lugar === 'hogar') {
    const ingresos = getIngresos(m.id).map(i => ({ id: i.id, concepto: i.inquilino, importe: i.aportacion, comentario: i.comentario }));
    const gastos = getGastos(m.id).map(g => ({ id: g.id, concepto: g.gasto, fecha: g.fecha, categoria: g.categoria, banco: g.banco, importe: g.importe, comentario: g.comentario, cobrado: !!g.cobrado }));
    const prestamos = getPrestamos(m.id).map(p => ({ id: p.id, concepto: p.gasto, fecha: p.fecha, categoria: p.categoria, banco: p.banco, importe: p.importe, comentario: p.comentario }));
    const tIng = ingresos.reduce((s, x) => s + x.importe, 0);
    const tGas = gastos.reduce((s, x) => s + x.importe, 0);
    const tPre = prestamos.reduce((s, x) => s + x.importe, 0);
    return {
      mes: nombre, ambito: 'hogar', bloqueado: !!m.bloqueado,
      totales: { ingresos: redondea(tIng), gastos: redondea(tGas), prestamos: redondea(tPre), ahorro_huchas: redondea(ahorro), queda: redondea(tIng - tGas - tPre - ahorro) },
      ingresos, gastos, prestamos, huchas,
    };
  }
  const ingresos = getPersonalIngresosMes(ctx.user.id, anio, mes).map(i => ({ id: i.id, concepto: i.concepto, fecha: i.fecha, importe: i.importe, comentario: i.comentario }));
  const gastos = getPersonalGastosMes(ctx.user.id, anio, mes).map(g => ({ id: g.id, concepto: g.concepto, fecha: g.fecha, categoria: g.categoria, banco: g.banco, importe: g.importe, comentario: g.comentario, cobrado: !!g.cobrado }));
  const tIng = ingresos.reduce((s, x) => s + x.importe, 0);
  const tGas = gastos.reduce((s, x) => s + x.importe, 0);
  return {
    mes: nombre, ambito: 'personal', bloqueado: !!m.bloqueado,
    totales: { ingresos: redondea(tIng), gastos: redondea(tGas), ahorro_huchas: redondea(ahorro), queda: redondea(tIng - tGas - ahorro) },
    ingresos, gastos, huchas,
  };
}

function buscarGastos(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, false);
  const desde = ym(args.desde), hasta = ym(args.hasta);
  const t = texto(args.texto), cat = texto(args.categoria);
  const conds: string[] = [];
  const params: unknown[] = [];
  const clave = lugar === 'hogar' ? 'm.anio * 100 + m.mes' : 'g.anio * 100 + g.mes';
  if (desde) { conds.push(`${clave} >= ?`); params.push(Number(desde.replace('-', ''))); }
  if (hasta) { conds.push(`${clave} <= ?`); params.push(Number(hasta.replace('-', ''))); }
  if (t) { conds.push(`lower(${lugar === 'hogar' ? 'g.gasto' : 'g.concepto'}) LIKE ?`); params.push(`%${t.toLowerCase()}%`); }
  if (cat) { conds.push('lower(g.categoria) = lower(?)'); params.push(cat); }

  const sql = lugar === 'hogar'
    ? `SELECT g.id, m.anio, m.mes, g.fecha, g.gasto AS concepto, g.categoria, g.banco, g.importe, g.comentario, g.cobrado
       FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE 1 = 1 ${conds.map(c => 'AND ' + c).join(' ')}
       ORDER BY m.anio DESC, m.mes DESC, g.fecha DESC, g.id DESC LIMIT 200`
    : `SELECT g.id, g.anio, g.mes, g.fecha, g.concepto, g.categoria, g.banco, g.importe, g.comentario, g.cobrado
       FROM personal_gastos_mes g WHERE g.user_id = ? ${conds.map(c => 'AND ' + c).join(' ')}
       ORDER BY g.anio DESC, g.mes DESC, g.fecha DESC, g.id DESC LIMIT 200`;
  const filas = getDb().prepare(sql).all(...(lugar === 'hogar' ? params : [ctx.user.id, ...params])) as
    { id: number; anio: number; mes: number; fecha: string | null; concepto: string; categoria: string | null; banco: string | null; importe: number; comentario: string | null; cobrado: number }[];
  return {
    encontrados: filas.length,
    total: redondea(filas.reduce((s, f) => s + f.importe, 0)),
    gastos: filas.map(f => ({ ...f, cobrado: !!f.cobrado })),
  };
}

// ── Altas ─────────────────────────────────────────────────────────────────

function anadirGasto(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, true);
  const concepto = texto(args.concepto) ?? fallo('Falta el concepto');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes } = fechaDe(args);
  const mesId = mesAbierto(lugar, ctx.user.id, anio, mes);
  const categoria = categoriaValida(lugar, ctx.user.id, texto(args.categoria));
  const banco = texto(args.banco), comentario = texto(args.comentario);
  const cobrado = args.cobrado === false ? 0 : 1;
  const db = getDb();
  const id = lugar === 'hogar'
    ? db.prepare('INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, comentario, cobrado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(mesId, concepto, fecha, categoria, banco, importe, comentario, cobrado).lastInsertRowid
    : db.prepare('INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, comentario, cobrado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ctx.user.id, anio, mes, concepto, importe, categoria, banco, fecha, comentario, cobrado).lastInsertRowid;
  return { ok: true, id: Number(id), mensaje: `Gasto «${concepto}» de ${importe} € apuntado en ${getNombreMes(mes, anio)} (${lugar})` };
}

function anadirIngreso(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, true);
  const concepto = texto(args.concepto) ?? fallo('Falta el concepto');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes } = fechaDe(args);
  const mesId = mesAbierto(lugar, ctx.user.id, anio, mes);
  const comentario = texto(args.comentario);
  const db = getDb();
  const id = lugar === 'hogar'
    ? db.prepare('INSERT INTO ingresos (mes_id, inquilino, aportacion, comentario) VALUES (?, ?, ?, ?)').run(mesId, concepto, importe, comentario).lastInsertRowid
    : db.prepare('INSERT INTO personal_ingresos_mes (user_id, anio, mes, concepto, importe, fecha, comentario) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(ctx.user.id, anio, mes, concepto, importe, fecha, comentario).lastInsertRowid;
  return { ok: true, id: Number(id), mensaje: `Ingreso «${concepto}» de ${importe} € apuntado en ${getNombreMes(mes, anio)} (${lugar})` };
}

function moverHucha(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const huchas = getHuchas(a);
  const ref = args.hucha;
  const hucha = huchas.find(h => h.id === Number(ref)) ?? (typeof ref === 'string' ? huchas.find(h => norm(h.nombre) === norm(ref)) : undefined);
  if (!hucha) fallo(`No encuentro la hucha «${String(ref)}». Huchas: ${huchas.map(h => h.nombre).join(', ') || 'ninguna'}`);
  const tipo = args.tipo === 'retirar' ? 'retirar' : args.tipo === 'aportar' ? 'aportar' : fallo('tipo debe ser «aportar» o «retirar»');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes } = fechaDe(args);
  const mesId = mesAbierto(lugar, ctx.user.id, anio, mes);
  const id = createMovimiento(mesId, { hucha_id: hucha!.id, fecha, importe: tipo === 'retirar' ? -importe : importe, comentario: texto(args.comentario) }, a);
  const saldo = getHuchas(a).find(h => h.id === hucha!.id)!.saldo;
  return { ok: true, id, saldo: redondea(saldo), mensaje: `${tipo === 'aportar' ? 'Aportados' : 'Retirados'} ${importe} € ${tipo === 'aportar' ? 'a' : 'de'} «${hucha!.nombre}» en ${getNombreMes(mes, anio)}. Saldo: ${redondea(saldo)} €` };
}

// ── Cambios y borrados (permiso de editar) ────────────────────────────────

/** Valor nuevo de un campo de texto: undefined si no se pasa (no cambia), null si se vacía */
const campo = (args: Args, k: string): string | null | undefined => (k in args ? texto(args[k]) : undefined);

/** Fecha nueva, que tiene que caer en el mismo mes que la línea */
function fechaMismoMes(args: Args, anio: number, mes: number): string | null | undefined {
  if (!('fecha' in args)) return undefined;
  if (args.fecha == null || args.fecha === '') return null;
  const { fecha, anio: a2, mes: m2 } = fechaDe(args);
  if (a2 !== anio || m2 !== mes) fallo(`La fecha tiene que ser de ${getNombreMes(mes, anio)}. Para cambiarla de mes, bórrala y apúntala otra vez.`);
  return fecha;
}

interface LineaHogar { id: number; mes_id: number; anio: number; mes: number; bloqueado: number }
function lineaHogar(tabla: 'gastos' | 'ingresos', id: number): LineaHogar & Record<string, unknown> {
  const fila = getDb().prepare(`SELECT t.*, m.anio, m.mes FROM ${tabla} t JOIN meses m ON m.id = t.mes_id WHERE t.id = ?`).get(id) as (LineaHogar & Record<string, unknown>) | undefined;
  if (!fila) fallo(`No existe ningún ${tabla === 'gastos' ? 'gasto' : 'ingreso'} con id ${id} en el Hogar`);
  if (isMesBloqueado(fila!.mes_id)) fallo(`${getNombreMes(fila!.mes, fila!.anio)} está bloqueado. Desbloquéalo en la aplicación para cambiarlo.`);
  return fila!;
}
interface LineaPersonal { id: number; anio: number; mes: number }
function lineaPersonal(tabla: 'personal_gastos_mes' | 'personal_ingresos_mes', id: number, userId: number): LineaPersonal & Record<string, unknown> {
  const fila = getDb().prepare(`SELECT * FROM ${tabla} WHERE id = ? AND user_id = ?`).get(id, userId) as (LineaPersonal & Record<string, unknown>) | undefined;
  if (!fila) fallo(`No existe ningún ${tabla === 'personal_gastos_mes' ? 'gasto' : 'ingreso'} con id ${id} en Personal`);
  if (isPersonalMesBloqueado(userId, fila!.anio, fila!.mes)) fallo(`${getNombreMes(fila!.mes, fila!.anio)} está bloqueado. Desbloquéalo en la aplicación para cambiarlo.`);
  return fila!;
}

function anadirTransferencia(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const { fecha } = fechaDe(args);
  const origen = cuentaDe(a, args.origen), destino = cuentaDe(a, args.destino);
  const d = { fecha, origen_id: origen.id, destino_id: destino.id, importe: importeDe(args.importe), concepto: texto(args.concepto), comentario: texto(args.comentario) };
  const err = validarTransferencia(a, d);
  if (err) fallo(err);
  const id = createTransferencia(a, d);
  return { ok: true, id, transferencia: `${d.importe} € de ${origen.nombre} a ${destino.nombre} el ${fecha}` };
}

function fijarPresupuesto(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const { anio, mes } = anioMes(args);
  const nombre = categoriaValida(lugar, ctx.user.id, texto(args.categoria));
  if (!nombre) fallo('Indica la categoría');
  const cats = lugar === 'hogar' ? getCategorias('gasto') : getPersonalCategorias(ctx.user.id);
  const cat = cats.find(c => c.nombre === nombre)!;
  if (cat.transferencia || cat.ignorar) fallo(`«${nombre}» no cuenta como gasto y no lleva presupuesto`);
  const importe = args.importe == null ? null : Number(args.importe);
  if (importe != null && !(Number.isFinite(importe) && importe >= 0)) fallo('El importe debe ser un número mayor o igual que 0');
  setPresupuestoCategoria(a, anio, mes, cat.id, importe == null ? null : redondea(importe));
  return { ok: true, mes: getNombreMes(mes, anio), categoria: nombre, presupuesto: importe == null ? null : redondea(importe) };
}

function editarGasto(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del gasto');
  const db = getDb();
  const importe = 'importe' in args ? importeDe(args.importe) : undefined;
  const cobrado = typeof args.cobrado === 'boolean' ? (args.cobrado ? 1 : 0) : undefined;
  if (lugar === 'hogar') {
    const g = lineaHogar('gastos', id!);
    if (importe !== undefined && g.registro_id != null) fallo('Este gasto toma el importe de su Registro de luz o agua: cámbialo en el Registro.');
    const nuevo = {
      gasto: campo(args, 'concepto') ?? g.gasto, fecha: fechaMismoMes(args, g.anio, g.mes) ?? (('fecha' in args) ? null : g.fecha),
      categoria: 'categoria' in args ? categoriaValida(lugar, ctx.user.id, texto(args.categoria)) : g.categoria,
      banco: campo(args, 'banco') !== undefined ? campo(args, 'banco') : g.banco,
      importe: importe ?? g.importe, comentario: campo(args, 'comentario') !== undefined ? campo(args, 'comentario') : g.comentario,
      cobrado: cobrado ?? g.cobrado,
    };
    db.prepare('UPDATE gastos SET gasto = ?, fecha = ?, categoria = ?, banco = ?, importe = ?, comentario = ?, cobrado = ? WHERE id = ?')
      .run(nuevo.gasto, nuevo.fecha, nuevo.categoria, nuevo.banco, nuevo.importe, nuevo.comentario, nuevo.cobrado, id);
    return { ok: true, gasto: { id, ...nuevo, cobrado: !!nuevo.cobrado }, mensaje: `Gasto «${nuevo.gasto}» cambiado en ${getNombreMes(g.mes, g.anio)} (hogar)` };
  }
  const g = lineaPersonal('personal_gastos_mes', id!, ctx.user.id);
  const nuevo = {
    concepto: campo(args, 'concepto') ?? g.concepto, fecha: fechaMismoMes(args, g.anio, g.mes) ?? (('fecha' in args) ? null : g.fecha),
    categoria: 'categoria' in args ? categoriaValida(lugar, ctx.user.id, texto(args.categoria)) : g.categoria,
    banco: campo(args, 'banco') !== undefined ? campo(args, 'banco') : g.banco,
    importe: importe ?? g.importe, comentario: campo(args, 'comentario') !== undefined ? campo(args, 'comentario') : g.comentario,
    cobrado: cobrado ?? g.cobrado,
  };
  db.prepare('UPDATE personal_gastos_mes SET concepto = ?, fecha = ?, categoria = ?, banco = ?, importe = ?, comentario = ?, cobrado = ? WHERE id = ? AND user_id = ?')
    .run(nuevo.concepto, nuevo.fecha, nuevo.categoria, nuevo.banco, nuevo.importe, nuevo.comentario, nuevo.cobrado, id, ctx.user.id);
  return { ok: true, gasto: { id, ...nuevo, cobrado: !!nuevo.cobrado }, mensaje: `Gasto «${nuevo.concepto}» cambiado en ${getNombreMes(g.mes, g.anio)} (personal)` };
}

function eliminarGasto(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del gasto');
  if (lugar === 'hogar') {
    const g = lineaHogar('gastos', id!);
    getDb().prepare('DELETE FROM gastos WHERE id = ?').run(id);
    return { ok: true, mensaje: `Gasto «${g.gasto}» de ${g.importe} € borrado de ${getNombreMes(g.mes, g.anio)} (hogar)` };
  }
  const g = lineaPersonal('personal_gastos_mes', id!, ctx.user.id);
  getDb().prepare('DELETE FROM personal_gastos_mes WHERE id = ? AND user_id = ?').run(id, ctx.user.id);
  return { ok: true, mensaje: `Gasto «${g.concepto}» de ${g.importe} € borrado de ${getNombreMes(g.mes, g.anio)} (personal)` };
}

function editarIngreso(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del ingreso');
  const importe = 'importe' in args ? importeDe(args.importe) : undefined;
  const db = getDb();
  if (lugar === 'hogar') {
    const i = lineaHogar('ingresos', id!);
    const nuevo = {
      concepto: campo(args, 'concepto') ?? i.inquilino, importe: importe ?? i.aportacion,
      comentario: campo(args, 'comentario') !== undefined ? campo(args, 'comentario') : i.comentario,
    };
    db.prepare('UPDATE ingresos SET inquilino = ?, aportacion = ?, comentario = ? WHERE id = ?').run(nuevo.concepto, nuevo.importe, nuevo.comentario, id);
    return { ok: true, ingreso: { id, ...nuevo }, mensaje: `Ingreso «${nuevo.concepto}» cambiado en ${getNombreMes(i.mes, i.anio)} (hogar)` };
  }
  const i = lineaPersonal('personal_ingresos_mes', id!, ctx.user.id);
  const nuevo = {
    concepto: campo(args, 'concepto') ?? i.concepto, importe: importe ?? i.importe,
    fecha: fechaMismoMes(args, i.anio, i.mes) ?? (('fecha' in args) ? null : i.fecha),
    comentario: campo(args, 'comentario') !== undefined ? campo(args, 'comentario') : i.comentario,
  };
  db.prepare('UPDATE personal_ingresos_mes SET concepto = ?, importe = ?, fecha = ?, comentario = ? WHERE id = ? AND user_id = ?')
    .run(nuevo.concepto, nuevo.importe, nuevo.fecha, nuevo.comentario, id, ctx.user.id);
  return { ok: true, ingreso: { id, ...nuevo }, mensaje: `Ingreso «${nuevo.concepto}» cambiado en ${getNombreMes(i.mes, i.anio)} (personal)` };
}

function eliminarIngreso(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del ingreso');
  if (lugar === 'hogar') {
    const i = lineaHogar('ingresos', id!);
    getDb().prepare('DELETE FROM ingresos WHERE id = ?').run(id);
    return { ok: true, mensaje: `Ingreso «${i.inquilino}» de ${i.aportacion} € borrado de ${getNombreMes(i.mes, i.anio)} (hogar)` };
  }
  const i = lineaPersonal('personal_ingresos_mes', id!, ctx.user.id);
  getDb().prepare('DELETE FROM personal_ingresos_mes WHERE id = ? AND user_id = ?').run(id, ctx.user.id);
  return { ok: true, mensaje: `Ingreso «${i.concepto}» de ${i.importe} € borrado de ${getNombreMes(i.mes, i.anio)} (personal)` };
}

/** Movimiento de hucha del ámbito, en un mes abierto */
function movimientoAbierto(id: number, a: Ambito) {
  const mov = getMovimiento(id, a);
  if (!mov) fallo(`No existe ningún movimiento de hucha con id ${id}`);
  if (isMesBloqueado(mov!.mes_id, a)) fallo('El mes de ese movimiento está bloqueado. Desbloquéalo en la aplicación para cambiarlo.');
  return mov!;
}

function editarMovimiento(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const mov = movimientoAbierto(entero(args.id) ?? fallo('Falta el id del movimiento'), a);
  const huchas = getHuchas(a);
  let huchaId = mov.hucha_id;
  if (args.hucha != null) {
    const ref = args.hucha;
    const h = huchas.find(x => x.id === Number(ref)) ?? (typeof ref === 'string' ? huchas.find(x => norm(x.nombre) === norm(ref)) : undefined);
    if (!h) fallo(`No encuentro la hucha «${String(ref)}». Huchas: ${huchas.map(x => x.nombre).join(', ') || 'ninguna'}`);
    huchaId = h!.id;
  }
  const tipo = args.tipo === 'retirar' ? 'retirar' : args.tipo === 'aportar' ? 'aportar' : mov.importe < 0 ? 'retirar' : 'aportar';
  const abs = 'importe' in args ? importeDe(args.importe) : Math.abs(mov.importe);
  const importe = tipo === 'retirar' ? -abs : abs;
  let fecha = mov.fecha;
  if ('fecha' in args) fecha = args.fecha == null || args.fecha === '' ? null : fechaDe(args).fecha;
  const comentario = campo(args, 'comentario') !== undefined ? campo(args, 'comentario')! : mov.comentario;

  // Mismas reglas que en la aplicación: una hecha cuenta en el saldo y no puede dejar huchas en negativo
  if (mov.hecho === 1) {
    const destino = getHucha(huchaId, a)!;
    const disponible = destino.saldo - (mov.hucha_id === huchaId ? mov.importe : 0);
    if (disponible + importe < -0.005) fallo(`En «${destino.nombre}» solo hay ${redondea(disponible)} €`);
    if (mov.hucha_id !== huchaId) {
      const anterior = getHucha(mov.hucha_id, a);
      if (anterior && anterior.saldo - mov.importe < -0.005) fallo(`«${anterior.nombre}» se quedaría en negativo`);
    }
  }
  updateMovimiento(mov.id, { hucha_id: huchaId, fecha, importe, comentario }, a);
  const h = getHucha(huchaId, a)!;
  return { ok: true, id: mov.id, saldo: redondea(h.saldo), mensaje: `Movimiento cambiado: ${tipo === 'aportar' ? 'aportación' : 'retirada'} de ${abs} € en «${h.nombre}». Saldo: ${redondea(h.saldo)} €` };
}

function eliminarMovimiento(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const mov = movimientoAbierto(entero(args.id) ?? fallo('Falta el id del movimiento'), a);
  const h = getHucha(mov.hucha_id, a);
  if (h && mov.hecho === 1 && h.saldo - mov.importe < -0.005) fallo(`«${h.nombre}» se quedaría en negativo: borra antes la retirada`);
  deleteMovimiento(mov.id, a);
  return { ok: true, mensaje: `${mov.importe < 0 ? 'Retirada' : 'Aportación'} de ${Math.abs(mov.importe)} € de «${mov.hucha_nombre}» borrada` };
}

// ── JSON-RPC ──────────────────────────────────────────────────────────────

interface Peticion { jsonrpc?: string; id?: string | number | null; method?: string; params?: Args }
type Respuesta = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const INSTRUCCIONES = `FinanceMe es una aplicación de finanzas personales y del hogar organizada por meses.
- ambito «personal» son las finanzas del usuario; «hogar», las compartidas de la casa.
- Solo se pueden apuntar movimientos en meses que ya existan y no estén bloqueados (listar_meses).
- El ahorro no es un gasto: se aparta en huchas con mover_hucha.
- Importes en euros. Antes de apuntar un gasto, consulta las categorías con listar_categorias.
- Para cambiar o borrar una línea, busca antes su id con resumen_mes o buscar_gastos, y confirma con el usuario antes de borrar.`;

const AVISO_PERMISO: Record<Permiso, string> = {
  0: '\n- Esta conexión es de solo consulta: no puede añadir, cambiar ni borrar datos.',
  1: '\n- Esta conexión puede consultar y añadir, pero no cambiar ni borrar lo que ya hay.',
  2: '',
};

/** Atiende un mensaje JSON-RPC; null si era una notificación (sin respuesta) */
export function atenderMcp(msg: Peticion, acceso: AccesoIntegracion): Respuesta | null {
  const id = msg.id ?? null;
  const ok = (result: unknown): Respuesta => ({ jsonrpc: '2.0', id, result });
  const err = (code: number, message: string): Respuesta => ({ jsonrpc: '2.0', id, error: { code, message } });

  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return err(-32600, 'Petición no válida');
  if (msg.id === undefined) return null; // notificaciones: initialized, cancelled…

  const ctx: Contexto = { user: acceso.user, permiso: acceso.permiso };
  const disponibles = HERRAMIENTAS.filter(h => h.nivel <= ctx.permiso);

  switch (msg.method) {
    case 'initialize': {
      const pedida = String(msg.params?.protocolVersion ?? '');
      return ok({
        protocolVersion: VERSIONES_PROTOCOLO.includes(pedida) ? pedida : VERSIONES_PROTOCOLO[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'financeme', title: 'FinanceMe', version: process.env.npm_package_version ?? '1.0.0' },
        instructions: INSTRUCCIONES + AVISO_PERMISO[ctx.permiso],
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({
        tools: disponibles.map(h => ({
          name: h.name, title: h.title, description: h.description, inputSchema: h.inputSchema,
          annotations: { readOnlyHint: h.nivel === 0, destructiveHint: h.nivel === 2, idempotentHint: h.nivel !== 1, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const nombre = String(msg.params?.name ?? '');
      const h = disponibles.find(x => x.name === nombre);
      if (!h) {
        const existe = HERRAMIENTAS.some(x => x.name === nombre);
        return existe
          ? ok({ isError: true, content: [{ type: 'text', text: AVISO_PERMISO[ctx.permiso].replace('\n- ', '') || 'Sin permiso' }] })
          : err(-32602, `Herramienta desconocida: ${nombre}`);
      }
      const args = (msg.params?.arguments && typeof msg.params.arguments === 'object' ? msg.params.arguments : {}) as Args;
      try {
        const datos = h.run(args, ctx);
        return ok({ content: [{ type: 'text', text: JSON.stringify(datos, null, 2) }] });
      } catch (e) {
        if (e instanceof ErrorHerramienta) return ok({ isError: true, content: [{ type: 'text', text: e.message }] });
        console.error('[mcp]', nombre, e);
        return ok({ isError: true, content: [{ type: 'text', text: 'Error interno al ejecutar la herramienta' }] });
      }
    }
    default:
      return err(-32601, `Método no soportado: ${msg.method}`);
  }
}
