import {
  getDb, getMes, getMeses, getGastos, getIngresos, getPrestamos, getMovimientosMes, getHuchas,
  getCategorias, getPersonalCategorias, getPersonalBancos, getPersonalMes, getPersonalMeses,
  getPersonalGastosMes, getPersonalIngresosMes, getEstadisticasGastos, getPersonalEstadisticas,
  createMovimiento, isHogarActivated, getNombreMes, type Ambito, type DbUser,
} from './db';
import { mensualHucha } from './huchas';
import { canEdit } from './auth';
import type { AccesoIntegracion } from './integraciones';

/**
 * Servidor MCP de FinanceMe (JSON-RPC 2.0 sobre HTTP, sin estado).
 * Herramientas de consulta para cualquier clave; las de alta, solo con claves de escritura.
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
  escritura: boolean;
  run: (args: Args, ctx: Contexto) => unknown;
}

interface Contexto { user: DbUser; escritura: boolean }

const HERRAMIENTAS: Herramienta[] = [
  {
    name: 'resumen_mes', title: 'Resumen de un mes', escritura: false,
    description: 'Ingresos, gastos, préstamos (Hogar) y aportaciones a huchas de un mes, con los totales y lo que queda en cuenta. Los gastos con cobrado=false aún no han llegado al banco.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO, anio: ANIO, mes: MES } },
    run: resumenMes,
  },
  {
    name: 'listar_meses', title: 'Meses creados', escritura: false,
    description: 'Meses que existen en la aplicación (solo en ellos se pueden apuntar movimientos), del más reciente al más antiguo.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO } },
    run: (args, ctx) => {
      const { lugar } = ambitoDe(args, ctx, false);
      const meses = lugar === 'hogar' ? getMeses() : getPersonalMeses(ctx.user.id);
      return meses.map(m => ({ anio: m.anio, mes: m.mes, nombre: getNombreMes(m.mes, m.anio), bloqueado: !!m.bloqueado }));
    },
  },
  {
    name: 'listar_huchas', title: 'Huchas de ahorro', escritura: false,
    description: 'Huchas con su saldo actual, el objetivo (si tienen) y lo que habría que aportar al mes para llegar a tiempo.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO } },
    run: (args, ctx) => getHuchas(ambitoDe(args, ctx, false).a).map(h => ({
      id: h.id, nombre: h.nombre, emoji: h.emoji, saldo: redondea(h.saldo),
      objetivo: h.objetivo, fecha_objetivo: h.fecha_objetivo, aportacion_mensual_necesaria: redondeaONull(mensualHucha(h)),
    })),
  },
  {
    name: 'listar_categorias', title: 'Categorías y bancos', escritura: false,
    description: 'Categorías de gasto (y bancos en Personal) que se pueden usar al apuntar un gasto.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO } },
    run: (args, ctx) => {
      const { lugar } = ambitoDe(args, ctx, false);
      if (lugar === 'hogar') return { categorias: getCategorias('gasto').map(c => c.nombre) };
      return { categorias: getPersonalCategorias(ctx.user.id).map(c => c.nombre), bancos: getPersonalBancos(ctx.user.id).map(b => b.nombre) };
    },
  },
  {
    name: 'buscar_gastos', title: 'Buscar gastos', escritura: false,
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
    name: 'gastos_por_categoria', title: 'Gasto por categoría', escritura: false,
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
    name: 'anadir_gasto', title: 'Apuntar un gasto', escritura: true,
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
    name: 'anadir_ingreso', title: 'Apuntar un ingreso', escritura: true,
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
    name: 'mover_hucha', title: 'Aportar o retirar de una hucha', escritura: true,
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

function resumenMes(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, false);
  const { anio, mes } = anioMes(args);
  const nombre = getNombreMes(mes, anio);
  const m = lugar === 'hogar' ? getMes(mes, anio) : getPersonalMes(ctx.user.id, mes, anio);
  if (!m) return { mes: nombre, existe: false, aviso: 'Este mes no está creado en la aplicación' };

  const huchas = getMovimientosMes(m.id, a).map(mv => ({
    hucha: mv.hucha_nombre, fecha: mv.fecha, importe: redondea(mv.importe), comentario: mv.comentario, hecho: !!mv.hecho,
  }));
  const ahorro = huchas.reduce((s, h) => s + h.importe, 0);

  if (lugar === 'hogar') {
    const ingresos = getIngresos(m.id).map(i => ({ concepto: i.inquilino, importe: i.aportacion, comentario: i.comentario }));
    const gastos = getGastos(m.id).map(g => ({ concepto: g.gasto, fecha: g.fecha, categoria: g.categoria, banco: g.banco, importe: g.importe, comentario: g.comentario, cobrado: !!g.cobrado }));
    const prestamos = getPrestamos(m.id).map(p => ({ concepto: p.gasto, fecha: p.fecha, categoria: p.categoria, banco: p.banco, importe: p.importe, comentario: p.comentario }));
    const tIng = ingresos.reduce((s, x) => s + x.importe, 0);
    const tGas = gastos.reduce((s, x) => s + x.importe, 0);
    const tPre = prestamos.reduce((s, x) => s + x.importe, 0);
    return {
      mes: nombre, ambito: 'hogar', bloqueado: !!m.bloqueado,
      totales: { ingresos: redondea(tIng), gastos: redondea(tGas), prestamos: redondea(tPre), ahorro_huchas: redondea(ahorro), queda: redondea(tIng - tGas - tPre - ahorro) },
      ingresos, gastos, prestamos, huchas,
    };
  }
  const ingresos = getPersonalIngresosMes(ctx.user.id, anio, mes).map(i => ({ concepto: i.concepto, fecha: i.fecha, importe: i.importe, comentario: i.comentario }));
  const gastos = getPersonalGastosMes(ctx.user.id, anio, mes).map(g => ({ concepto: g.concepto, fecha: g.fecha, categoria: g.categoria, banco: g.banco, importe: g.importe, comentario: g.comentario, cobrado: !!g.cobrado }));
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
    ? `SELECT m.anio, m.mes, g.fecha, g.gasto AS concepto, g.categoria, g.banco, g.importe, g.comentario, g.cobrado
       FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE 1 = 1 ${conds.map(c => 'AND ' + c).join(' ')}
       ORDER BY m.anio DESC, m.mes DESC, g.fecha DESC, g.id DESC LIMIT 200`
    : `SELECT g.anio, g.mes, g.fecha, g.concepto, g.categoria, g.banco, g.importe, g.comentario, g.cobrado
       FROM personal_gastos_mes g WHERE g.user_id = ? ${conds.map(c => 'AND ' + c).join(' ')}
       ORDER BY g.anio DESC, g.mes DESC, g.fecha DESC, g.id DESC LIMIT 200`;
  const filas = getDb().prepare(sql).all(...(lugar === 'hogar' ? params : [ctx.user.id, ...params])) as
    { anio: number; mes: number; fecha: string | null; concepto: string; categoria: string | null; banco: string | null; importe: number; comentario: string | null; cobrado: number }[];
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

// ── JSON-RPC ──────────────────────────────────────────────────────────────

interface Peticion { jsonrpc?: string; id?: string | number | null; method?: string; params?: Args }
type Respuesta = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const INSTRUCCIONES = `FinanceMe es una aplicación de finanzas personales y del hogar organizada por meses.
- ambito «personal» son las finanzas del usuario; «hogar», las compartidas de la casa.
- Solo se pueden apuntar movimientos en meses que ya existan y no estén bloqueados (listar_meses).
- El ahorro no es un gasto: se aparta en huchas con mover_hucha.
- Importes en euros. Antes de apuntar un gasto, consulta las categorías con listar_categorias.`;

/** Atiende un mensaje JSON-RPC; null si era una notificación (sin respuesta) */
export function atenderMcp(msg: Peticion, acceso: AccesoIntegracion): Respuesta | null {
  const id = msg.id ?? null;
  const ok = (result: unknown): Respuesta => ({ jsonrpc: '2.0', id, result });
  const err = (code: number, message: string): Respuesta => ({ jsonrpc: '2.0', id, error: { code, message } });

  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return err(-32600, 'Petición no válida');
  if (msg.id === undefined) return null; // notificaciones: initialized, cancelled…

  const ctx: Contexto = { user: acceso.user, escritura: acceso.escritura };
  const disponibles = HERRAMIENTAS.filter(h => !h.escritura || ctx.escritura);

  switch (msg.method) {
    case 'initialize': {
      const pedida = String(msg.params?.protocolVersion ?? '');
      return ok({
        protocolVersion: VERSIONES_PROTOCOLO.includes(pedida) ? pedida : VERSIONES_PROTOCOLO[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'financeme', title: 'FinanceMe', version: process.env.npm_package_version ?? '1.0.0' },
        instructions: INSTRUCCIONES + (ctx.escritura ? '' : '\n- Esta conexión es de solo consulta: no puede añadir datos.'),
      });
    }
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({
        tools: disponibles.map(h => ({
          name: h.name, title: h.title, description: h.description, inputSchema: h.inputSchema,
          annotations: { readOnlyHint: !h.escritura, destructiveHint: false, idempotentHint: !h.escritura, openWorldHint: false },
        })),
      });
    case 'tools/call': {
      const nombre = String(msg.params?.name ?? '');
      const h = disponibles.find(x => x.name === nombre);
      if (!h) {
        const existe = HERRAMIENTAS.some(x => x.name === nombre);
        return existe
          ? ok({ isError: true, content: [{ type: 'text', text: 'Esta conexión es de solo consulta: no puede añadir datos.' }] })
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
