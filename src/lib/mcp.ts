import {
  getDb, getMes, getMeses, getGastos, getIngresos, getPrestamos, getMovimientosMes, getHuchas,
  getCategorias, getPersonalCategorias, getPersonalMes, getPersonalMeses,
  getPersonalGastosMes, getPersonalIngresosMes, getEstadisticasGastos, getPersonalEstadisticas,
  createMovimiento, updateMovimiento, deleteMovimiento, getMovimiento, getMovimientosHucha, setMovimientoHecho, getHucha, isMesBloqueado, isPersonalMesBloqueado,
  isHogarActivated, getNombreMes, getHogarRecurrentes, getPersonalSuscripciones, type Ambito, type DbUser,
} from './db';
import { getResumenCuentas, getCuentaDetalle, validarTransferencia, createTransferencia } from './cuentas';
import { getPresupuestoMes, setPresupuestoCategoria } from './presupuestoCategorias';
import { terminado } from './recurrentes';
import { monthlyEquivalent } from './billing';
import { mensualHucha } from './huchas';
import { leerExtracto, claveMovimiento, type MovimientoExtracto } from './extractos';
import { proponerPorCuenta, aplicarPorCuenta, listarReglas, guardarRegla, borrarRegla, type AccionImport, type LineaImport, type Regla } from './importacion';
import { getInicioMes } from './inicioMes';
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
const MES_DESTINO = {
  type: 'string', description: 'YYYY-MM: mes donde se apunta, si no es el de la fecha (p. ej. la nómina de finales de noviembre que empieza diciembre)',
};
const CUENTA = { type: ['integer', 'string'], description: 'Id o nombre de la cuenta (de listar_cuentas)' };

/** El extracto: los movimientos ya leídos o el fichero tal cual (CSV, XLS o XLSX de Revolut, BBVA, Cajamar u otro banco) */
const ENTRADA_EXTRACTO = {
  movimientos: {
    type: 'array', description: 'Movimientos del extracto (si no se pasa el fichero)',
    items: {
      type: 'object', required: ['fecha', 'concepto', 'importe'], properties: {
        fecha: { type: 'string', description: 'YYYY-MM-DD' },
        concepto: { type: 'string', description: 'Texto del banco' },
        detalle: { type: 'string', description: 'Texto secundario del banco (tipo de operación, referencia…)' },
        importe: { type: 'number', description: 'Con signo: negativo si sale de la cuenta' },
      },
    },
  },
  contenido: { type: 'string', description: 'Texto del fichero CSV del banco, tal cual' },
  contenido_base64: { type: 'string', description: 'Fichero del banco (XLS, XLSX o CSV) en base64' },
};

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
      id: h.id, nombre: h.nombre, icono: h.icono, saldo: redondea(h.saldo),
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
    name: 'buscar_ingresos', title: 'Buscar ingresos', nivel: 0,
    description: 'Busca ingresos por texto del concepto (en Hogar, quién aporta), cuenta y rango de meses. Devuelve como mucho 200, del más reciente al más antiguo, y la suma.',
    inputSchema: {
      type: 'object', properties: {
        ambito: AMBITO,
        texto: { type: 'string', description: 'Parte del concepto (sin distinguir mayúsculas)' },
        cuenta: CUENTA,
        desde: { type: 'string', description: 'Mes inicial YYYY-MM' },
        hasta: { type: 'string', description: 'Mes final YYYY-MM' },
      },
    },
    run: buscarIngresos,
  },
  {
    name: 'movimientos_hucha', title: 'Movimientos de huchas', nivel: 0,
    description: 'Aportaciones y retiradas de una hucha o de todas, con su mes, fecha, cuenta, si están hechas y su id (para editar_movimiento_hucha). '
      + 'Devuelve como mucho 200, del más reciente al más antiguo.',
    inputSchema: {
      type: 'object', properties: {
        ambito: AMBITO,
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha (de listar_huchas). Sin ella, todas' },
        desde: { type: 'string', description: 'Mes inicial YYYY-MM' },
        hasta: { type: 'string', description: 'Mes final YYYY-MM' },
      },
    },
    run: movimientosHuchaMcp,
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
    description: 'Apunta un gasto en el mes de su fecha (o en el que digas con mes). El mes tiene que existir y no estar bloqueado. Usa una categoría de listar_categorias.',
    inputSchema: {
      type: 'object', required: ['concepto', 'importe'], properties: {
        ambito: AMBITO,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0, description: 'Importe en euros, en positivo' },
        fecha: FECHA,
        mes: MES_DESTINO,
        categoria: { type: 'string' },
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta de la que sale (de listar_cuentas). Por defecto, la principal.' },
        comentario: { type: 'string' },
        cobrado: { type: 'boolean', description: 'Si el cargo ya ha llegado al banco. Por defecto, sí.' },
      },
    },
    run: anadirGasto,
  },
  {
    name: 'anadir_ingreso', title: 'Apuntar un ingreso', nivel: 1,
    description: 'Apunta un ingreso en el mes de su fecha (o en el que digas con mes), en una cuenta. En Hogar, el concepto es quién aporta. El mes tiene que existir y no estar bloqueado.',
    inputSchema: {
      type: 'object', required: ['concepto', 'importe'], properties: {
        ambito: AMBITO,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: FECHA,
        mes: MES_DESTINO,
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta donde entra (de listar_cuentas). Por defecto, la principal.' },
        comentario: { type: 'string' },
      },
    },
    run: anadirIngreso,
  },
  {
    name: 'mover_hucha', title: 'Aportar o retirar de una hucha', nivel: 1,
    description: 'Apunta una aportación a una hucha o una retirada, en el mes de su fecha (o en el que digas con mes). La hucha se indica por id o por nombre (de listar_huchas). '
      + 'El comentario es su concepto en el Mes.',
    inputSchema: {
      type: 'object', required: ['hucha', 'tipo', 'importe'], properties: {
        ambito: AMBITO,
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha' },
        tipo: { type: 'string', enum: ['aportar', 'retirar'] },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: FECHA,
        mes: MES_DESTINO,
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta de la que sale (o a la que vuelve) el dinero, si la hucha está en otra cuenta. Por defecto, la principal.' },
        hecho: { type: 'boolean', description: 'Si el dinero ya se ha movido. Si no, queda pendiente y no cuenta en el saldo. Por defecto, sí.' },
        comentario: { type: 'string', description: 'Concepto del movimiento' },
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
    description: 'Cambia un gasto ya apuntado, en Personal o en Hogar (solo los campos que pases): concepto, importe, fecha, categoría, cuenta, comentario o si ya se ha cobrado. '
      + 'Para pasarlo a otro mes, usa mes. Ni su mes ni el de destino pueden estar bloqueados, '
      + 'salvo si solo cambias la categoría: eso se puede en cualquier mes, también en los bloqueados (no cambia ningún importe).',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: ID,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD; vacía para quitarla. No cambia el mes' },
        mes: { type: 'string', description: 'YYYY-MM: para pasarlo a otro mes' },
        categoria: { type: 'string', description: 'De listar_categorias; vacía para dejarlo sin categoría' },
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta de la que sale (de listar_cuentas)' },
        comentario: { type: 'string' },
        cobrado: { type: 'boolean', description: 'Si el cargo ya ha llegado al banco' },
      },
    },
    run: editarGasto,
  },
  {
    name: 'cambiar_categoria', title: 'Cambiar la categoría de gastos', nivel: 2,
    description: 'Pone otra categoría a gastos ya apuntados, de cualquier mes, también de los bloqueados (no cambia ningún importe). '
      + 'Pasa los ids (de buscar_gastos o resumen_mes) o un concepto: entonces cambia todos los gastos con ese concepto exacto (sin distinguir mayúsculas ni tildes), '
      + 'opcionalmente solo entre desde y hasta. Antes de cambiar muchos, enseña al usuario cuáles son con buscar_gastos.',
    inputSchema: {
      type: 'object', required: ['categoria'], properties: {
        ambito: AMBITO,
        categoria: { type: 'string', description: 'Categoría nueva (de listar_categorias); vacía para dejarlos sin categoría' },
        ids: { type: 'array', items: { type: 'integer' }, description: 'Ids de los gastos' },
        concepto: { type: 'string', description: 'Concepto exacto de los gastos, si no pasas ids' },
        desde: { type: 'string', description: 'YYYY-MM, primer mes (con concepto)' },
        hasta: { type: 'string', description: 'YYYY-MM, último mes (con concepto)' },
      },
    },
    run: cambiarCategoria,
  },
  {
    name: 'eliminar_gasto', title: 'Borrar un gasto', nivel: 2,
    description: 'Borra un gasto de un mes no bloqueado. No se puede deshacer: confirma antes con el usuario.',
    inputSchema: { type: 'object', required: ['id'], properties: { ambito: AMBITO, id: ID } },
    run: eliminarGasto,
  },
  {
    name: 'editar_ingreso', title: 'Cambiar un ingreso', nivel: 2,
    description: 'Cambia un ingreso ya apuntado, en Personal o en Hogar (solo los campos que pases): concepto, importe, fecha, cuenta o comentario. '
      + 'Para pasarlo a otro mes, usa mes. Ni su mes ni el de destino pueden estar bloqueados.',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: ID,
        concepto: { type: 'string', description: 'En Hogar, quién aporta' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD; vacía para quitarla. No cambia el mes' },
        mes: { type: 'string', description: 'YYYY-MM: para pasarlo a otro mes' },
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta donde entra (de listar_cuentas)' },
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
    description: 'Cambia una aportación o retirada de una hucha, en Personal o en Hogar (solo los campos que pases): hucha, tipo, importe, fecha, cuenta, '
      + 'si ya está hecho o el comentario (su concepto). Para pasarlo a otro mes, usa mes. '
      + 'Ninguna hucha puede quedar en negativo y ni su mes ni el de destino pueden estar bloqueados.',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: { type: 'integer', description: 'Id del movimiento (lo devuelve resumen_mes en «huchas»)' },
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha, para pasarlo a otra' },
        tipo: { type: 'string', enum: ['aportar', 'retirar'] },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD; vacía para quitarla. No cambia el mes' },
        mes: { type: 'string', description: 'YYYY-MM: para pasarlo a otro mes' },
        cuenta: { type: ['integer', 'string', 'null'], description: 'Id o nombre de la cuenta de la que sale el dinero (de listar_cuentas); null o vacía para la principal' },
        hecho: { type: 'boolean', description: 'Si el dinero ya se ha movido (si no, queda pendiente)' },
        comentario: { type: 'string', description: 'Concepto del movimiento' },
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
    name: 'dividir_ingreso', title: 'Dividir un ingreso entre cuentas', nivel: 2,
    description: 'Parte un ingreso ya apuntado en varios, cada uno en su cuenta, dentro del mismo mes. Las partes tienen que sumar exactamente lo mismo que el ingreso. '
      + 'La primera parte se queda con el id original; el resto son ingresos nuevos. El mes no puede estar bloqueado.',
    inputSchema: {
      type: 'object', required: ['id', 'partes'], properties: {
        ambito: AMBITO, id: ID,
        partes: {
          type: 'array', minItems: 2, maxItems: 20, items: {
            type: 'object', required: ['importe', 'cuenta'], properties: {
              importe: { type: 'number', exclusiveMinimum: 0 },
              cuenta: CUENTA,
              concepto: { type: 'string', description: 'Por defecto, el del ingreso original' },
              fecha: { type: 'string', description: 'YYYY-MM-DD. Por defecto, la del original' },
              comentario: { type: 'string' },
            },
          },
        },
      },
    },
    run: dividirIngreso,
  },
  {
    name: 'desbloquear_meses', title: 'Desbloquear meses', nivel: 2,
    description: 'Desbloquea uno o varios meses para poder cambiarlos. ANTES de llamarla, pide permiso al usuario diciéndole qué meses y para qué, '
      + 'y pasa confirmado=true solo si te lo ha aprobado expresamente en esta conversación. No deshace el cierre del mes: lo que se dejó en cuenta '
      + 'o se mandó a huchas se mantiene, y lo que pasa al mes siguiente se recalcula con los cambios. Al terminar, vuelve a bloquearlos con bloquear_meses.',
    inputSchema: {
      type: 'object', required: ['meses', 'confirmado'], properties: {
        ambito: AMBITO,
        meses: { type: 'array', minItems: 1, maxItems: 120, items: { type: 'string' }, description: 'Meses YYYY-MM' },
        confirmado: { type: 'boolean', description: 'true solo si el usuario ha aprobado desbloquear estos meses' },
      },
    },
    run: (args, ctx) => bloquearMeses(args, ctx, false),
  },
  {
    name: 'bloquear_meses', title: 'Bloquear meses', nivel: 2,
    description: 'Bloquea uno o varios meses para que no se cambien. ANTES de llamarla, pide permiso al usuario diciéndole qué meses, '
      + 'y pasa confirmado=true solo si te lo ha aprobado expresamente en esta conversación. '
      + 'Si el mes no se había cerrado, no hace el cierre: lo que sobre o falte lo decide el usuario en la aplicación.',
    inputSchema: {
      type: 'object', required: ['meses', 'confirmado'], properties: {
        ambito: AMBITO,
        meses: { type: 'array', minItems: 1, maxItems: 120, items: { type: 'string' }, description: 'Meses YYYY-MM' },
        confirmado: { type: 'boolean', description: 'true solo si el usuario ha aprobado bloquear estos meses' },
      },
    },
    run: (args, ctx) => bloquearMeses(args, ctx, true),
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
  // ── Importar extractos y reglas ─────────────────────────────────────────
  {
    name: 'revisar_extracto', title: 'Revisar un extracto antes de importarlo', nivel: 1,
    description: 'Lee el extracto de una cuenta y propone qué hacer con cada movimiento, como el asistente «Importar extracto» de la app: '
      + '«existente» completa una línea que ya está en el Mes (p. ej. del Previsto), «gasto» o «ingreso» la apunta, «hucha» es una aportación (salida) o retirada (entrada), '
      + '«transferencia» es un traspaso a otra cuenta propia (no cuenta como gasto) e «ignorar» no la apunta. «recordado» indica que viene de una regla aprendida. '
      + 'Cada movimiento va al Mes de su fecha (o al siguiente si el mes empieza al cobrar la nómina); los de meses bloqueados no se importan. No guarda nada: para guardar, usa importar_extracto con los mismos movimientos.',
    inputSchema: {
      type: 'object', required: ['cuenta'], properties: {
        ambito: AMBITO,
        cuenta: { type: ['integer', 'string'], description: 'Id o nombre de la cuenta del extracto (de listar_cuentas)' },
        ...ENTRADA_EXTRACTO,
      },
    },
    run: revisarExtracto,
  },
  {
    name: 'importar_extracto', title: 'Importar un extracto', nivel: 1,
    description: 'Guarda en los Meses los movimientos de un extracto, con lo que propone revisar_extracto y los cambios que indiques por número de movimiento («n»). '
      + 'Crea los meses que falten con su Previsto y salta los bloqueados. Pasa exactamente los mismos movimientos que a revisar_extracto, '
      + 'y enseña antes al usuario lo que se va a apuntar. Lo que ya está apuntado (coincide_con con el mismo importe y día) no se puede cambiar de acción aquí: '
      + 'corrígelo con editar_/eliminar_ y deja aquí la acción propuesta.',
    inputSchema: {
      type: 'object', required: ['cuenta'], properties: {
        ambito: AMBITO,
        cuenta: { type: ['integer', 'string'], description: 'Id o nombre de la cuenta del extracto' },
        ...ENTRADA_EXTRACTO,
        cambios: {
          type: 'array', description: 'Cambios sobre la propuesta, por número de movimiento',
          items: {
            type: 'object', required: ['n'], properties: {
              n: { type: 'integer', description: 'Número del movimiento (de revisar_extracto)' },
              accion: { type: 'string', enum: ['gasto', 'ingreso', 'hucha', 'transferencia', 'ignorar', 'existente'] },
              concepto: { type: 'string' },
              categoria: { type: 'string', description: 'Categoría del gasto (de listar_categorias)' },
              hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha (acción «hucha»)' },
              cuenta: { type: ['integer', 'string'], description: 'La otra cuenta (acción «transferencia»)' },
              recordar: { type: 'boolean', description: 'Recordar esta decisión para los próximos extractos (crea o cambia la regla)' },
            },
          },
        },
        omitir_meses: { type: 'array', items: { type: 'string' }, description: 'Meses (YYYY-MM) que no se importan' },
      },
    },
    run: importarExtracto,
  },
  {
    name: 'listar_reglas', title: 'Reglas de importación', nivel: 0,
    description: 'Lo que se recuerda al importar extractos: para cada texto del banco («clave», sin números ni tildes), qué hacer, con qué concepto, categoría, hucha o cuenta.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO, texto: { type: 'string', description: 'Solo las reglas cuya clave contenga este texto' } } },
    run: listarReglasMcp,
  },
  {
    name: 'guardar_regla', title: 'Crear o cambiar una regla de importación', nivel: 2,
    description: 'Crea o cambia lo que se hará con un movimiento del banco en los próximos extractos. Indica la «clave» (de revisar_extracto o listar_reglas) '
      + 'o el texto del banco con su detalle tal como salen en revisar_extracto. No cambia lo ya importado.',
    inputSchema: {
      type: 'object', required: ['accion'], properties: {
        ambito: AMBITO,
        clave: { type: 'string', description: 'Clave de la regla' },
        texto_banco: { type: 'string', description: 'Texto del banco (si no se da la clave)' },
        detalle: { type: 'string', description: 'Detalle del banco que acompaña al texto (p. ej. el tipo de operación)' },
        accion: { type: 'string', enum: ['gasto', 'ingreso', 'hucha', 'transferencia', 'ignorar'] },
        concepto: { type: 'string', description: 'Concepto con el que se apunta en el Mes' },
        categoria: { type: 'string' },
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha (acción «hucha»)' },
        cuenta: { type: ['integer', 'string'], description: 'La otra cuenta (acción «transferencia»)' },
      },
    },
    run: guardarReglaMcp,
  },
  {
    name: 'borrar_regla', title: 'Olvidar una regla de importación', nivel: 2,
    description: 'Olvida una regla: el movimiento volverá a proponerse sin ella. No cambia lo ya importado.',
    inputSchema: { type: 'object', required: ['clave'], properties: { ambito: AMBITO, clave: { type: 'string' } } },
    run: borrarReglaMcp,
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

/** Fecha de un alta y su mes: el de la fecha o el que se pida con mes («YYYY-MM») */
function fechaYMes(args: Args): { fecha: string; anio: number; mes: number } {
  const f = fechaDe(args);
  if (args.mes == null || args.mes === '') return f;
  const k = ym(args.mes) ?? fallo('mes no válido: usa YYYY-MM');
  return { fecha: f.fecha, anio: Number(k!.slice(0, 4)), mes: Number(k!.slice(5, 7)) };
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
  if (m!.bloqueado) fallo(`${nombre} está bloqueado. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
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

  const cuentas = getResumenCuentas(a);
  const nombreCuenta = (id: number | null | undefined) => (id ? cuentas.find(c => c.id === id)?.nombre ?? null : null);
  const principal = cuentas.find(c => c.principal)?.nombre ?? null;
  const huchas = getMovimientosMes(m.id, a).map(mv => ({
    id: mv.id, hucha: mv.hucha_nombre, fecha: mv.fecha, importe: redondea(mv.importe), comentario: mv.comentario, hecho: !!mv.hecho,
    cuenta: nombreCuenta(mv.cuenta_id) ?? (mv.hucha_cuenta_id ? principal : null),
  }));
  const ahorro = huchas.reduce((s, h) => s + h.importe, 0);

  if (lugar === 'hogar') {
    const ingresos = getIngresos(m.id).map(i => ({ id: i.id, concepto: i.inquilino, fecha: i.fecha, cuenta: i.banco ?? principal, importe: i.aportacion, comentario: i.comentario }));
    const gastos = getGastos(m.id).map(g => ({ id: g.id, concepto: g.gasto, fecha: g.fecha, categoria: g.categoria, cuenta: g.banco, importe: g.importe, comentario: g.comentario, cobrado: !!g.cobrado }));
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
  const ingresos = getPersonalIngresosMes(ctx.user.id, anio, mes).map(i => ({ id: i.id, concepto: i.concepto, fecha: i.fecha, cuenta: i.banco ?? null, importe: i.importe, comentario: i.comentario }));
  const gastos = getPersonalGastosMes(ctx.user.id, anio, mes).map(g => ({ id: g.id, concepto: g.concepto, fecha: g.fecha, categoria: g.categoria, cuenta: g.banco, importe: g.importe, comentario: g.comentario, cobrado: !!g.cobrado }));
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
    gastos: filas.map(({ banco, ...f }) => ({ ...f, cuenta: banco, cobrado: !!f.cobrado })),
  };
}

function buscarIngresos(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, false);
  const desde = ym(args.desde), hasta = ym(args.hasta);
  const t = texto(args.texto);
  const hogar = lugar === 'hogar';
  const principal = getResumenCuentas(a).find(c => c.principal)?.nombre ?? null;
  const cuenta = args.cuenta == null || args.cuenta === '' ? null : cuentaDe(a, args.cuenta).nombre;
  const conds: string[] = [];
  const params: unknown[] = [];
  const clave = hogar ? 'm.anio * 100 + m.mes' : 'i.anio * 100 + i.mes';
  if (desde) { conds.push(`${clave} >= ?`); params.push(Number(desde.replace('-', ''))); }
  if (hasta) { conds.push(`${clave} <= ?`); params.push(Number(hasta.replace('-', ''))); }
  if (t) { conds.push(`lower(${hogar ? 'i.inquilino' : 'i.concepto'}) LIKE ?`); params.push(`%${t.toLowerCase()}%`); }
  // En Hogar, un ingreso sin cuenta entra en la principal
  if (cuenta) { conds.push(hogar ? 'COALESCE(i.banco, ?) = ?' : 'i.banco = ?'); params.push(...(hogar ? [principal, cuenta] : [cuenta])); }
  const sql = hogar
    ? `SELECT i.id, m.anio, m.mes, i.fecha, i.inquilino AS concepto, i.banco, i.aportacion AS importe, i.comentario
       FROM ingresos i JOIN meses m ON m.id = i.mes_id WHERE 1 = 1 ${conds.map(c => 'AND ' + c).join(' ')}
       ORDER BY m.anio DESC, m.mes DESC, i.fecha DESC, i.id DESC LIMIT 200`
    : `SELECT i.id, i.anio, i.mes, i.fecha, i.concepto, i.banco, i.importe, i.comentario
       FROM personal_ingresos_mes i WHERE i.user_id = ? ${conds.map(c => 'AND ' + c).join(' ')}
       ORDER BY i.anio DESC, i.mes DESC, i.fecha DESC, i.id DESC LIMIT 200`;
  const filas = getDb().prepare(sql).all(...(hogar ? params : [ctx.user.id, ...params])) as
    { id: number; anio: number; mes: number; fecha: string | null; concepto: string; banco: string | null; importe: number; comentario: string | null }[];
  return {
    encontrados: filas.length,
    total: redondea(filas.reduce((s, f) => s + f.importe, 0)),
    ingresos: filas.map(({ banco, ...f }) => ({ ...f, cuenta: banco ?? (hogar ? principal : null) })),
  };
}

function movimientosHuchaMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const desde = ym(args.desde), hasta = ym(args.hasta);
  const huchas = args.hucha == null || args.hucha === '' ? getHuchas(a) : [huchaDe(a, args.hucha)];
  const cuentas = getResumenCuentas(a);
  const principal = cuentas.find(c => c.principal)?.nombre ?? null;
  const dentro = (anio: number, mes: number) => {
    const k = `${anio}-${String(mes).padStart(2, '0')}`;
    return (!desde || k >= desde) && (!hasta || k <= hasta);
  };
  const movs = huchas.flatMap(h => getMovimientosHucha(h.id, a))
    .filter(m => dentro(m.anio, m.mes))
    .sort((x, y) => y.anio * 100 + y.mes - (x.anio * 100 + x.mes) || (y.fecha ?? '').localeCompare(x.fecha ?? '') || y.id - x.id)
    .slice(0, 200);
  return {
    huchas: huchas.map(h => ({ id: h.id, nombre: h.nombre, saldo: redondea(h.saldo) })),
    encontrados: movs.length,
    movimientos: movs.map(m => ({
      id: m.id, hucha: m.hucha_nombre, mes: `${m.anio}-${String(m.mes).padStart(2, '0')}`, bloqueado: !!m.bloqueado,
      tipo: m.importe < 0 ? 'retirar' : 'aportar', importe: redondea(Math.abs(m.importe)), fecha: m.fecha, hecho: !!m.hecho,
      cuenta: cuentas.find(c => c.id === m.cuenta_id)?.nombre ?? (m.hucha_cuenta_id ? principal : null), comentario: m.comentario,
    })),
  };
}

// ── Altas ─────────────────────────────────────────────────────────────────

function anadirGasto(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const concepto = texto(args.concepto) ?? fallo('Falta el concepto');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes } = fechaYMes(args);
  const mesId = mesAbierto(lugar, ctx.user.id, anio, mes);
  const categoria = categoriaValida(lugar, ctx.user.id, texto(args.categoria));
  const banco = cuentaIngreso(a, args.cuenta ?? args.banco), comentario = texto(args.comentario);
  const cobrado = args.cobrado === false ? 0 : 1;
  const db = getDb();
  const id = lugar === 'hogar'
    ? db.prepare('INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, comentario, cobrado) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(mesId, concepto, fecha, categoria, banco, importe, comentario, cobrado).lastInsertRowid
    : db.prepare('INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, comentario, cobrado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ctx.user.id, anio, mes, concepto, importe, categoria, banco, fecha, comentario, cobrado).lastInsertRowid;
  return { ok: true, id: Number(id), mensaje: `Gasto «${concepto}» de ${importe} € apuntado en ${getNombreMes(mes, anio)}${banco ? ` desde ${banco}` : ''} (${lugar})` };
}

/** Cuenta de un gasto o un ingreso (se guarda por nombre). Sin cuenta: la principal, si la hay */
function cuentaIngreso(a: Ambito, v: unknown): string | null {
  if (v == null || v === '') return getResumenCuentas(a).find(c => c.principal)?.nombre ?? null;
  return cuentaDe(a, v).nombre;
}

function anadirIngreso(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const concepto = texto(args.concepto) ?? fallo('Falta el concepto');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes } = fechaYMes(args);
  const mesId = mesAbierto(lugar, ctx.user.id, anio, mes);
  const comentario = texto(args.comentario);
  const banco = cuentaIngreso(a, args.cuenta);
  const db = getDb();
  const id = lugar === 'hogar'
    ? db.prepare('INSERT INTO ingresos (mes_id, inquilino, aportacion, comentario, fecha, banco) VALUES (?, ?, ?, ?, ?, ?)').run(mesId, concepto, importe, comentario, fecha, banco).lastInsertRowid
    : db.prepare('INSERT INTO personal_ingresos_mes (user_id, anio, mes, concepto, importe, fecha, comentario, banco) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(ctx.user.id, anio, mes, concepto, importe, fecha, comentario, banco).lastInsertRowid;
  return { ok: true, id: Number(id), mensaje: `Ingreso «${concepto}» de ${importe} € apuntado en ${getNombreMes(mes, anio)}${banco ? ` en ${banco}` : ''} (${lugar})` };
}

/** Hucha por id o nombre (sin distinguir mayúsculas ni tildes) */
function huchaDe(a: Ambito, ref: unknown) {
  const huchas = getHuchas(a);
  const hucha = huchas.find(h => h.id === entero(ref)) ?? (typeof ref === 'string' ? huchas.find(h => norm(h.nombre) === norm(ref)) : undefined);
  if (!hucha) fallo(`No encuentro la hucha «${String(ref)}». Huchas: ${huchas.map(h => h.nombre).join(', ') || 'ninguna'}`);
  return hucha!;
}

function moverHucha(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const hucha = huchaDe(a, args.hucha);
  const tipo = args.tipo === 'retirar' ? 'retirar' : args.tipo === 'aportar' ? 'aportar' : fallo('tipo debe ser «aportar» o «retirar»');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes } = fechaYMes(args);
  const mesId = mesAbierto(lugar, ctx.user.id, anio, mes);
  const hecho = args.hecho !== false;
  if (hecho && tipo === 'retirar' && hucha!.saldo - importe < -0.005) fallo(`En «${hucha!.nombre}» solo hay ${redondea(hucha!.saldo)} €`);
  const cuenta = args.cuenta == null || args.cuenta === '' ? null : cuentaDe(a, args.cuenta);
  const id = createMovimiento(mesId, { hucha_id: hucha!.id, fecha, importe: tipo === 'retirar' ? -importe : importe, comentario: texto(args.comentario), hecho, cuenta_id: cuenta?.id ?? null }, a);
  const saldo = getHuchas(a).find(h => h.id === hucha!.id)!.saldo;
  return { ok: true, id, saldo: redondea(saldo), mensaje: `${tipo === 'aportar' ? 'Aportados' : 'Retirados'} ${importe} € ${tipo === 'aportar' ? 'a' : 'de'} «${hucha!.nombre}» en ${getNombreMes(mes, anio)}. Saldo: ${redondea(saldo)} €` };
}

// ── Cambios y borrados (permiso de editar) ────────────────────────────────

/** Valor nuevo de un campo de texto: undefined si no se pasa (no cambia), null si se vacía */
const campo = (args: Args, k: string): string | null | undefined => (k in args ? texto(args[k]) : undefined);

interface LineaHogar { id: number; mes_id: number; anio: number; mes: number; bloqueado: number }
/** La línea a cambiar; con aunqueBloqueado, también de un mes bloqueado (solo para cambios que no tocan importes) */
function lineaHogar(tabla: 'gastos' | 'ingresos', id: number, aunqueBloqueado = false): LineaHogar & Record<string, unknown> {
  const fila = getDb().prepare(`SELECT t.*, m.anio, m.mes FROM ${tabla} t JOIN meses m ON m.id = t.mes_id WHERE t.id = ?`).get(id) as (LineaHogar & Record<string, unknown>) | undefined;
  if (!fila) fallo(`No existe ningún ${tabla === 'gastos' ? 'gasto' : 'ingreso'} con id ${id} en el Hogar`);
  if (!aunqueBloqueado && isMesBloqueado(fila!.mes_id)) fallo(`${getNombreMes(fila!.mes, fila!.anio)} está bloqueado. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
  return fila!;
}
interface LineaPersonal { id: number; anio: number; mes: number }
function lineaPersonal(tabla: 'personal_gastos_mes' | 'personal_ingresos_mes', id: number, userId: number, aunqueBloqueado = false): LineaPersonal & Record<string, unknown> {
  const fila = getDb().prepare(`SELECT * FROM ${tabla} WHERE id = ? AND user_id = ?`).get(id, userId) as (LineaPersonal & Record<string, unknown>) | undefined;
  if (!fila) fallo(`No existe ningún ${tabla === 'personal_gastos_mes' ? 'gasto' : 'ingreso'} con id ${id} en Personal`);
  if (!aunqueBloqueado && isPersonalMesBloqueado(userId, fila!.anio, fila!.mes)) fallo(`${getNombreMes(fila!.mes, fila!.anio)} está bloqueado. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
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
  const { lugar, a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del gasto');
  const db = getDb();
  const importe = 'importe' in args ? importeDe(args.importe) : undefined;
  const cobrado = typeof args.cobrado === 'boolean' ? (args.cobrado ? 1 : 0) : undefined;
  // Cambiar solo la categoría no toca importes ni saldos: se puede también en un mes bloqueado
  const soloCategoria = 'categoria' in args && Object.keys(args).every(k => k === 'categoria' || k === 'id' || k === 'ambito');
  const hayCuenta = 'cuenta' in args || 'banco' in args;
  const banco = hayCuenta ? cuentaIngreso(a, args.cuenta ?? args.banco) : undefined;
  const fecha = fechaNueva(args);
  const categoria = 'categoria' in args ? categoriaValida(lugar, ctx.user.id, texto(args.categoria)) : undefined;
  const comentario = campo(args, 'comentario');
  if (lugar === 'hogar') {
    const g = lineaHogar('gastos', id!, soloCategoria);
    if (importe !== undefined && g.registro_id != null) fallo('Este gasto toma el importe de su Registro de luz o agua: cámbialo en el Registro.');
    const f = mesNuevo(args, lugar, ctx.user.id);
    const nuevo = {
      concepto: campo(args, 'concepto') ?? g.gasto as string, fecha: fecha !== undefined ? fecha : g.fecha,
      categoria: categoria !== undefined ? categoria : g.categoria, cuenta: banco !== undefined ? banco : g.banco,
      importe: importe ?? g.importe, comentario: comentario !== undefined ? comentario : g.comentario, cobrado: cobrado ?? g.cobrado,
    };
    db.prepare('UPDATE gastos SET gasto = ?, fecha = ?, categoria = ?, banco = ?, importe = ?, comentario = ?, cobrado = ?, mes_id = ? WHERE id = ?')
      .run(nuevo.concepto, nuevo.fecha, nuevo.categoria, nuevo.cuenta, nuevo.importe, nuevo.comentario, nuevo.cobrado, f?.mesId ?? g.mes_id, id);
    const donde = f ? getNombreMes(f.mes, f.anio) : getNombreMes(g.mes, g.anio);
    return { ok: true, gasto: { id, ...nuevo, cobrado: !!nuevo.cobrado }, mensaje: `Gasto «${nuevo.concepto}» cambiado en ${donde} (hogar)` };
  }
  const g = lineaPersonal('personal_gastos_mes', id!, ctx.user.id, soloCategoria);
  const f = mesNuevo(args, lugar, ctx.user.id);
  const nuevo = {
    concepto: campo(args, 'concepto') ?? g.concepto as string, fecha: fecha !== undefined ? fecha : g.fecha,
    categoria: categoria !== undefined ? categoria : g.categoria, cuenta: banco !== undefined ? banco : g.banco,
    importe: importe ?? g.importe, comentario: comentario !== undefined ? comentario : g.comentario, cobrado: cobrado ?? g.cobrado,
  };
  const anio = f?.anio ?? g.anio, mes = f?.mes ?? g.mes;
  db.prepare('UPDATE personal_gastos_mes SET concepto = ?, fecha = ?, categoria = ?, banco = ?, importe = ?, comentario = ?, cobrado = ?, anio = ?, mes = ? WHERE id = ? AND user_id = ?')
    .run(nuevo.concepto, nuevo.fecha, nuevo.categoria, nuevo.cuenta, nuevo.importe, nuevo.comentario, nuevo.cobrado, anio, mes, id, ctx.user.id);
  return { ok: true, gasto: { id, ...nuevo, cobrado: !!nuevo.cobrado }, mensaje: `Gasto «${nuevo.concepto}» cambiado en ${getNombreMes(mes, anio)} (personal)` };
}

/** Otra categoría para gastos ya apuntados (por ids o por concepto), en cualquier mes, bloqueado o no */
function cambiarCategoria(args: Args, ctx: Contexto) {
  const { lugar } = ambitoDe(args, ctx, true);
  const categoria = categoriaValida(lugar, ctx.user.id, texto(args.categoria));
  const ids = Array.isArray(args.ids) ? [...new Set(args.ids.map(entero).filter((x): x is number => x != null))].slice(0, 2000) : [];
  const concepto = texto(args.concepto);
  if (!ids.length && !concepto) fallo('Pasa los ids de los gastos o su concepto');
  const desde = ym(args.desde), hasta = ym(args.hasta);
  const db = getDb();
  const hogar = lugar === 'hogar';
  type Fila = { id: number; concepto: string; anio: number; mes: number };
  const base = hogar
    ? 'SELECT g.id, g.gasto AS concepto, m.anio, m.mes FROM gastos g JOIN meses m ON m.id = g.mes_id WHERE 1 = 1'
    : 'SELECT g.id, g.concepto, g.anio, g.mes FROM personal_gastos_mes g WHERE g.user_id = ?';
  const pre = hogar ? [] : [ctx.user.id];
  let filas: Fila[];
  if (ids.length) {
    filas = db.prepare(`${base} AND g.id IN (${ids.map(() => '?').join(',')})`).all(...pre, ...ids) as Fila[];
    const faltan = ids.filter(i => !filas.some(f => f.id === i));
    if (faltan.length) fallo(`No existen estos gastos en ${hogar ? 'el Hogar' : 'Personal'}: ${faltan.join(', ')}`);
  } else {
    const clave = hogar ? 'm.anio * 100 + m.mes' : 'g.anio * 100 + g.mes';
    const conds: string[] = [];
    const params: unknown[] = [];
    if (desde) { conds.push(`${clave} >= ?`); params.push(Number(desde.replace('-', ''))); }
    if (hasta) { conds.push(`${clave} <= ?`); params.push(Number(hasta.replace('-', ''))); }
    // El concepto, sin distinguir mayúsculas ni tildes
    filas = (db.prepare(`${base} ${conds.map(c => 'AND ' + c).join(' ')}`).all(...pre, ...params) as Fila[])
      .filter(f => norm(f.concepto) === norm(concepto!));
    if (!filas.length) fallo(`No hay gastos con el concepto «${concepto}»${desde || hasta ? ' en esas fechas' : ''}. Búscalos con buscar_gastos.`);
  }
  const upd = hogar
    ? db.prepare('UPDATE gastos SET categoria = ? WHERE id = ?')
    : db.prepare('UPDATE personal_gastos_mes SET categoria = ? WHERE id = ? AND user_id = ?');
  db.transaction(() => { for (const f of filas) (hogar ? upd.run(categoria, f.id) : upd.run(categoria, f.id, ctx.user.id)); })();
  const meses = [...new Set(filas.sort((a, b) => a.anio * 100 + a.mes - (b.anio * 100 + b.mes)).map(f => getNombreMes(f.mes, f.anio)))];
  return {
    ok: true, cambiados: filas.length, categoria, meses,
    mensaje: `${filas.length} gasto${filas.length !== 1 ? 's' : ''} ${categoria ? `pasan a «${categoria}»` : 'quedan sin categoría'} (${lugar}): ${meses.join(', ')}`,
  };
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

/** Fecha nueva de una línea: undefined si no se pasa (no cambia), null si se vacía */
function fechaNueva(args: Args): string | null | undefined {
  if (!('fecha' in args)) return undefined;
  if (args.fecha == null || args.fecha === '') return null;
  return fechaDe(args).fecha;
}

/** Mes al que pasar una línea (args.mes «YYYY-MM»): tiene que existir y estar abierto */
function mesNuevo(args: Args, lugar: Lugar, userId: number): { anio: number; mes: number; mesId: number } | undefined {
  if (args.mes == null || args.mes === '') return undefined;
  const k = ym(args.mes) ?? fallo('mes no válido: usa YYYY-MM');
  const anio = Number(k!.slice(0, 4)), mes = Number(k!.slice(5, 7));
  return { anio, mes, mesId: mesAbierto(lugar, userId, anio, mes) };
}

function editarIngreso(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del ingreso');
  const importe = 'importe' in args ? importeDe(args.importe) : undefined;
  const banco = 'cuenta' in args ? cuentaIngreso(a, args.cuenta) : undefined;
  const db = getDb();
  if (lugar === 'hogar') {
    const i = lineaHogar('ingresos', id!);
    const f = mesNuevo(args, lugar, ctx.user.id);
    const fecha = fechaNueva(args);
    const nuevo = {
      concepto: campo(args, 'concepto') ?? i.inquilino, importe: importe ?? i.aportacion,
      fecha: fecha !== undefined ? fecha : i.fecha, cuenta: banco !== undefined ? banco : i.banco,
      comentario: campo(args, 'comentario') !== undefined ? campo(args, 'comentario') : i.comentario,
    };
    const mesId = f?.mesId ?? i.mes_id;
    db.prepare('UPDATE ingresos SET inquilino = ?, aportacion = ?, fecha = ?, banco = ?, comentario = ?, mes_id = ? WHERE id = ?')
      .run(nuevo.concepto, nuevo.importe, nuevo.fecha, nuevo.cuenta, nuevo.comentario, mesId, id);
    const donde = f ? getNombreMes(f.mes, f.anio) : getNombreMes(i.mes, i.anio);
    return { ok: true, ingreso: { id, ...nuevo }, mensaje: `Ingreso «${nuevo.concepto}» cambiado en ${donde} (hogar)` };
  }
  const i = lineaPersonal('personal_ingresos_mes', id!, ctx.user.id);
  const f = mesNuevo(args, lugar, ctx.user.id);
  const fecha = fechaNueva(args);
  const nuevo = {
    concepto: campo(args, 'concepto') ?? i.concepto, importe: importe ?? i.importe,
    fecha: fecha !== undefined ? fecha : i.fecha, cuenta: banco !== undefined ? banco : i.banco,
    comentario: campo(args, 'comentario') !== undefined ? campo(args, 'comentario') : i.comentario,
  };
  const anio = f?.anio ?? i.anio, mes = f?.mes ?? i.mes;
  db.prepare('UPDATE personal_ingresos_mes SET concepto = ?, importe = ?, fecha = ?, banco = ?, comentario = ?, anio = ?, mes = ? WHERE id = ? AND user_id = ?')
    .run(nuevo.concepto, nuevo.importe, nuevo.fecha, nuevo.cuenta, nuevo.comentario, anio, mes, id, ctx.user.id);
  return { ok: true, ingreso: { id, ...nuevo }, mensaje: `Ingreso «${nuevo.concepto}» cambiado en ${getNombreMes(mes, anio)} (personal)` };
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

function dividirIngreso(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del ingreso');
  const lista = Array.isArray(args.partes) ? args.partes as Args[] : [];
  if (lista.length < 2 || lista.length > 20) fallo('Pasa entre 2 y 20 partes');
  const hogar = lugar === 'hogar';
  const orig = hogar ? lineaHogar('ingresos', id!) : lineaPersonal('personal_ingresos_mes', id!, ctx.user.id);
  const total = Number(hogar ? orig.aportacion : orig.importe);
  const concepto0 = String(hogar ? orig.inquilino : orig.concepto);
  const partes = lista.map((x, n) => {
    if (!x || typeof x !== 'object') fallo(`Parte ${n + 1}: no válida`);
    const fecha = x.fecha == null || x.fecha === '' ? (orig.fecha as string | null) : fechaDe({ fecha: x.fecha }).fecha;
    return {
      importe: importeDe(x.importe), banco: cuentaDe(a, x.cuenta ?? fallo(`Parte ${n + 1}: falta la cuenta`)).nombre,
      concepto: texto(x.concepto) ?? concepto0, fecha, comentario: x.comentario === undefined ? (orig.comentario as string | null) : texto(x.comentario),
    };
  });
  const suma = redondea(partes.reduce((t, x) => t + x.importe, 0));
  if (Math.abs(suma - total) > 0.005) fallo(`Las partes suman ${suma} € y el ingreso es de ${redondea(total)} €: tienen que sumar lo mismo`);
  const db = getDb();
  const ids: number[] = [id!];
  db.transaction(() => {
    const [p0, ...resto] = partes;
    if (hogar) {
      db.prepare('UPDATE ingresos SET inquilino = ?, aportacion = ?, banco = ?, fecha = ?, comentario = ? WHERE id = ?').run(p0.concepto, p0.importe, p0.banco, p0.fecha, p0.comentario, id);
      const ins = db.prepare('INSERT INTO ingresos (mes_id, inquilino, aportacion, comentario, fecha, banco) VALUES (?, ?, ?, ?, ?, ?)');
      for (const x of resto) ids.push(Number(ins.run(orig.mes_id, x.concepto, x.importe, x.comentario, x.fecha, x.banco).lastInsertRowid));
    } else {
      db.prepare('UPDATE personal_ingresos_mes SET concepto = ?, importe = ?, banco = ?, fecha = ?, comentario = ? WHERE id = ? AND user_id = ?').run(p0.concepto, p0.importe, p0.banco, p0.fecha, p0.comentario, id, ctx.user.id);
      const ins = db.prepare('INSERT INTO personal_ingresos_mes (user_id, anio, mes, concepto, importe, fecha, comentario, banco) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
      for (const x of resto) ids.push(Number(ins.run(ctx.user.id, orig.anio, orig.mes, x.concepto, x.importe, x.fecha, x.comentario, x.banco).lastInsertRowid));
    }
  })();
  return {
    ok: true, mes: getNombreMes(orig.mes, orig.anio),
    ingresos: partes.map((x, n) => ({ id: ids[n], concepto: x.concepto, importe: x.importe, cuenta: x.banco, fecha: x.fecha })),
    mensaje: `«${concepto0}» (${redondea(total)} €) dividido en ${partes.length}: ${partes.map(x => `${x.importe} € en ${x.banco}`).join(', ')}`,
  };
}

/** Bloquea o desbloquea meses; solo con la aprobación del usuario (confirmado) */
function bloquearMeses(args: Args, ctx: Contexto, bloquear: boolean) {
  const { lugar } = ambitoDe(args, ctx, true);
  if (args.confirmado !== true) {
    fallo(`Pide antes permiso al usuario para ${bloquear ? 'bloquear' : 'desbloquear'} estos meses y vuelve a llamar con confirmado=true cuando lo apruebe.`);
  }
  const lista = Array.isArray(args.meses) ? [...new Set(args.meses.map(String))] : [];
  if (!lista.length || lista.length > 120) fallo('Pasa entre 1 y 120 meses YYYY-MM');
  const meses = lista.map(k => {
    const v = ym(k) ?? fallo(`Mes no válido: «${k}» (usa YYYY-MM)`);
    const anio = Number(v!.slice(0, 4)), mes = Number(v!.slice(5, 7));
    const m = lugar === 'hogar' ? getMes(mes, anio) : getPersonalMes(ctx.user.id, mes, anio);
    if (!m) fallo(`${getNombreMes(mes, anio)} no existe en ${lugar === 'hogar' ? 'el Hogar' : 'Personal'}`);
    return { anio, mes, id: m!.id, bloqueado: !!m!.bloqueado };
  });
  const cambian = meses.filter(m => m.bloqueado !== bloquear);
  // A diferencia del botón de la aplicación, no reabre el cierre: lo decidido al cerrar se mantiene
  // y lo que se arrastra al mes siguiente se recalcula con los cambios
  const upd = getDb().prepare(lugar === 'hogar'
    ? 'UPDATE meses SET bloqueado = ?, autobloqueado = 1 WHERE id = ?'
    : 'UPDATE personal_meses SET bloqueado = ?, autobloqueado = 1 WHERE id = ? AND user_id = ?');
  getDb().transaction(() => {
    for (const m of cambian) (lugar === 'hogar' ? upd.run(bloquear ? 1 : 0, m.id) : upd.run(bloquear ? 1 : 0, m.id, ctx.user.id));
  })();
  const nombres = (l: typeof meses) => l.map(m => getNombreMes(m.mes, m.anio)).join(', ');
  const iguales = meses.filter(m => m.bloqueado === bloquear);
  return {
    ok: true, cambiados: cambian.length,
    mensaje: (cambian.length ? `${bloquear ? 'Bloqueados' : 'Desbloqueados'} (${lugar}): ${nombres(cambian)}.` : 'Ningún mes ha cambiado.')
      + (iguales.length ? ` Ya estaban ${bloquear ? 'bloqueados' : 'desbloqueados'}: ${nombres(iguales)}.` : '')
      + (!bloquear && cambian.length ? ' Al terminar, vuelve a bloquearlos con bloquear_meses (pidiendo permiso).' : ''),
  };
}

/** Movimiento de hucha del ámbito, en un mes abierto */
function movimientoAbierto(id: number, a: Ambito) {
  const mov = getMovimiento(id, a);
  if (!mov) fallo(`No existe ningún movimiento de hucha con id ${id}`);
  if (isMesBloqueado(mov!.mes_id, a)) fallo('El mes de ese movimiento está bloqueado. Pide permiso al usuario para desbloquearlo con desbloquear_meses.');
  return mov!;
}

function editarMovimiento(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const mov = movimientoAbierto(entero(args.id) ?? fallo('Falta el id del movimiento'), a);
  const huchaId = args.hucha != null ? huchaDe(a, args.hucha).id : mov.hucha_id;
  const tipo = args.tipo === 'retirar' ? 'retirar' : args.tipo === 'aportar' ? 'aportar' : mov.importe < 0 ? 'retirar' : 'aportar';
  const abs = 'importe' in args ? importeDe(args.importe) : Math.abs(mov.importe);
  const importe = tipo === 'retirar' ? -abs : abs;
  const f = mesNuevo(args, lugar, ctx.user.id);
  const fn = fechaNueva(args);
  const fecha = fn !== undefined ? fn : mov.fecha;
  const comentario = campo(args, 'comentario') !== undefined ? campo(args, 'comentario')! : mov.comentario;
  const cuentaId = 'cuenta' in args ? (args.cuenta == null || args.cuenta === '' ? null : cuentaDe(a, args.cuenta).id) : undefined;
  const hecho = typeof args.hecho === 'boolean' ? args.hecho : mov.hecho === 1;

  // Mismas reglas que en la aplicación: lo hecho cuenta en el saldo y ninguna hucha puede quedar en negativo
  const antes = mov.hecho === 1 ? mov.importe : 0;
  if (hecho) {
    const destino = getHucha(huchaId, a)!;
    const disponible = destino.saldo - (mov.hucha_id === huchaId ? antes : 0);
    if (disponible + importe < -0.005) fallo(`En «${destino.nombre}» solo hay ${redondea(disponible)} €`);
  }
  if (antes && (mov.hucha_id !== huchaId || !hecho)) {
    const anterior = getHucha(mov.hucha_id, a);
    if (anterior && anterior.saldo - antes < -0.005) fallo(`«${anterior.nombre}» se quedaría en negativo`);
  }
  getDb().transaction(() => {
    updateMovimiento(mov.id, { hucha_id: huchaId, fecha, importe, comentario, cuenta_id: cuentaId }, a, f?.mesId);
    if (hecho !== (mov.hecho === 1)) setMovimientoHecho(mov.id, hecho, a);
  })();
  const h = getHucha(huchaId, a)!;
  const actual = getMovimiento(mov.id, a)!;
  const cuentas = getResumenCuentas(a);
  const cuenta = cuentas.find(c => c.id === actual.cuenta_id)?.nombre ?? (actual.hucha_cuenta_id ? cuentas.find(c => c.principal)?.nombre ?? null : null);
  return {
    ok: true, id: mov.id, saldo: redondea(h.saldo),
    movimiento: { hucha: h.nombre, tipo, importe: abs, fecha: actual.fecha, cuenta, hecho: !!actual.hecho, comentario: actual.comentario },
    mensaje: `Movimiento cambiado: ${tipo === 'aportar' ? 'aportación' : 'retirada'} de ${abs} € en «${h.nombre}»${f ? ` (${getNombreMes(f.mes, f.anio)})` : ''}${hecho ? '' : ', pendiente'}. Saldo: ${redondea(h.saldo)} €`,
  };
}

function eliminarMovimiento(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const mov = movimientoAbierto(entero(args.id) ?? fallo('Falta el id del movimiento'), a);
  const h = getHucha(mov.hucha_id, a);
  if (h && mov.hecho === 1 && h.saldo - mov.importe < -0.005) fallo(`«${h.nombre}» se quedaría en negativo: borra antes la retirada`);
  deleteMovimiento(mov.id, a);
  return { ok: true, mensaje: `${mov.importe < 0 ? 'Retirada' : 'Aportación'} de ${Math.abs(mov.importe)} € de «${mov.hucha_nombre}» borrada` };
}

// ── Importar extractos y reglas ───────────────────────────────────────────

const ACCIONES_REGLA = ['gasto', 'ingreso', 'hucha', 'transferencia', 'ignorar'] as const;

/** Los movimientos del extracto: del fichero (CSV o base64) o de la lista ya leída */
async function movimientosDe(args: Args): Promise<{ formato: string; movs: MovimientoExtracto[] }> {
  let datos: ArrayBuffer | null = null;
  if (typeof args.contenido_base64 === 'string' && args.contenido_base64.trim()) {
    const b = Buffer.from(args.contenido_base64.trim(), 'base64');
    datos = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
  } else if (typeof args.contenido === 'string' && args.contenido.trim()) {
    datos = new TextEncoder().encode(args.contenido).buffer as ArrayBuffer;
  }
  if (datos) {
    const ext = await leerExtracto(datos).catch(() => fallo('No he podido leer el fichero del extracto'));
    if (!ext.movimientos.length) fallo('El fichero no tiene movimientos que reconozca (fecha, concepto e importe)');
    return { formato: ext.formato, movs: ext.movimientos.slice(0, 3000) };
  }
  if (!Array.isArray(args.movimientos) || !args.movimientos.length) fallo('Pasa el extracto: «movimientos», «contenido» (CSV) o «contenido_base64»');
  const movs = (args.movimientos as Record<string, unknown>[]).slice(0, 3000).map((m, i) => {
    const f = String(m?.fecha ?? '');
    const imp = Number(m?.importe);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f))) fallo(`Movimiento ${i + 1}: fecha no válida (YYYY-MM-DD)`);
    if (!Number.isFinite(imp) || imp === 0) fallo(`Movimiento ${i + 1}: importe no válido`);
    return { fecha: f, concepto: String(m.concepto ?? '').trim().slice(0, 300), detalle: String(m.detalle ?? '').trim().slice(0, 300), importe: redondea(imp) };
  });
  return { formato: 'lista', movs };
}

/** La cuenta del extracto y lo que propone el asistente para cada movimiento */
async function propuestaExtracto(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const cuenta = cuentaDe(a, args.cuenta);
  const { formato, movs } = await movimientosDe(args);
  return { lugar, a, cuenta, formato, movs, ...proponerPorCuenta(a, cuenta.nombre, movs) };
}

async function revisarExtracto(args: Args, ctx: Contexto) {
  const { a, cuenta, formato, movs, propuestas, meses, claves } = await propuestaExtracto(args, ctx);
  const huchas = new Map(getHuchas(a).map(h => [h.id, h.nombre]));
  const cuentas = new Map(getResumenCuentas(a).map(c => [c.id, c.nombre]));
  const resumen: Record<string, number> = {};
  const movimientos = movs.map((m, i) => {
    const p = propuestas[i];
    const accion = p ? p.accion : 'bloqueado';
    resumen[accion] = (resumen[accion] ?? 0) + 1;
    return {
      n: i + 1, fecha: m.fecha, mes: claves[i], importe: m.importe, texto_banco: m.concepto, detalle: m.detalle,
      accion, concepto: p?.concepto ?? null, categoria: p?.categoria ?? null,
      hucha: p?.hucha_id != null ? huchas.get(p.hucha_id) ?? null : null,
      cuenta_destino: p?.cuenta_id != null ? cuentas.get(p.cuenta_id) ?? null : null,
      coincide_con: p?.existente ? { tipo: p.existente.tipo, id: p.existente.id, concepto: p.existente.concepto, importe: redondea(p.existente.importe), fecha: p.existente.fecha } : null,
      recordado: !!p?.recordado, clave: claveMovimiento(m),
    };
  });
  return {
    cuenta: cuenta.nombre, formato, inicio_mes: getInicioMes(a),
    meses: meses.map(mi => ({ mes: mi.clave, nombre: getNombreMes(mi.mes, mi.anio), estado: mi.estado, movimientos: mi.movimientos, empieza: mi.desde })),
    resumen, movimientos,
  };
}

async function importarExtracto(args: Args, ctx: Contexto) {
  const { lugar, a, cuenta, movs, propuestas, claves } = await propuestaExtracto(args, ctx);
  const omitir = new Set(Array.isArray(args.omitir_meses) ? args.omitir_meses.map(String) : []);
  const cambios = new Map<number, Args>();
  for (const c of Array.isArray(args.cambios) ? (args.cambios as Args[]) : []) {
    const n = entero(c?.n);
    if (n == null || n < 1 || n > movs.length) fallo(`Cambio con un número de movimiento no válido: ${String(c?.n)}`);
    cambios.set(n!, c);
  }

  const lineas: LineaImport[] = [];
  let bloqueados = 0;
  movs.forEach((m, i) => {
    const p = propuestas[i];
    if (!p) { bloqueados++; return; }
    if (omitir.has(claves[i])) return;
    const c = cambios.get(i + 1) ?? {};
    const accion = (c.accion ?? p.accion) as AccionImport;
    if (accion === 'existente' && !p.existente) fallo(`Movimiento ${i + 1}: no hay ninguna línea del Mes con la que completarlo`);
    // Ya importado (mismo importe y día): cambiar la acción lo duplicaría; se corrige la línea que ya hay
    const ex = p.existente;
    if (ex && accion !== 'existente' && ex.fecha?.slice(0, 10) === m.fecha && Math.round(ex.importe * 100) === Math.round(m.importe * 100)) {
      const como = { gasto: 'editar_gasto o eliminar_gasto', prestamo: 'la aplicación', ingreso: 'editar_ingreso o eliminar_ingreso', movimiento: 'editar_movimiento_hucha o eliminar_movimiento_hucha', transferencia: 'la aplicación' }[ex.tipo];
      fallo(`Movimiento ${i + 1}: ya está apuntado como «${ex.concepto}» (${ex.tipo} ${ex.id}). Cambiar su acción lo duplicaría: corrígelo con ${como}, o deja la acción y usa «recordar» o guardar_regla para los próximos extractos.`);
    }
    const concepto = (texto(c.concepto) ?? p.concepto ?? m.concepto).slice(0, 120);
    const categoria = 'categoria' in c ? categoriaValida(lugar, ctx.user.id, texto(c.categoria)) : p.categoria;
    const hucha_id = c.hucha != null ? huchaDe(a, c.hucha).id : p.hucha_id;
    if (accion === 'hucha' && hucha_id == null) fallo(`Movimiento ${i + 1}: indica la hucha`);
    const cuenta_id = c.cuenta != null ? cuentaDe(a, c.cuenta).id : p.cuenta_id;
    if (accion === 'transferencia' && (cuenta_id == null || cuenta_id === cuenta.id)) fallo(`Movimiento ${i + 1}: indica la otra cuenta de la transferencia`);
    lineas.push({
      fecha: m.fecha, importe: m.importe, concepto, concepto_banco: m.concepto, detalle: m.detalle,
      accion, categoria, hucha_id: accion === 'hucha' ? hucha_id : null, cuenta_id: accion === 'transferencia' ? cuenta_id : null,
      existente: accion === 'existente' && p.existente ? { tipo: p.existente.tipo, id: p.existente.id } : null,
      recordar: c.recordar === true, mes: claves[i],
    });
  });
  if (!lineas.length) fallo('No queda ningún movimiento que importar');
  const r = aplicarPorCuenta(a, cuenta.nombre, lineas);
  if ('error' in r) fallo(r.error);
  const ok = r as Exclude<typeof r, { error: string }>;
  const partes = [`${ok.creados} apuntados`, `${ok.actualizados} completados`, `${ok.ignorados} ignorados`];
  if (ok.mesesCreados.length) partes.push(`meses creados: ${ok.mesesCreados.join(', ')}`);
  if (bloqueados + ok.omitidosBloqueados) partes.push(`${bloqueados + ok.omitidosBloqueados} en meses bloqueados, sin importar`);
  return { ok: true, ...ok, mensaje: `Extracto de ${cuenta.nombre} importado: ${partes.join(', ')}.` };
}

function listarReglasMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const filtro = texto(args.texto);
  const huchas = new Map(getHuchas(a).map(h => [h.id, h.nombre]));
  const cuentas = new Map(getResumenCuentas(a).map(c => [c.id, c.nombre]));
  const reglas = listarReglas(a).filter(r => !filtro || r.clave.includes(norm(filtro)));
  return {
    reglas: reglas.map(r => ({
      clave: r.clave, accion: r.accion, concepto: r.concepto, categoria: r.categoria,
      hucha: r.hucha_id != null ? huchas.get(r.hucha_id) ?? null : null,
      cuenta: r.cuenta_id != null ? cuentas.get(r.cuenta_id) ?? null : null,
      actualizada: r.updated_at,
    })),
  };
}

/** La clave de la regla: la que se pase o la del texto del banco */
function claveDe(args: Args): string {
  const dada = texto(args.clave);
  if (dada) return dada;
  const t = texto(args.texto_banco) ?? fallo('Indica la «clave» o el «texto_banco» del movimiento');
  const clave = claveMovimiento({ concepto: t!, detalle: texto(args.detalle) ?? '' });
  if (!clave) fallo('Ese texto no sirve para reconocer el movimiento');
  return clave;
}

function guardarReglaMcp(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const clave = claveDe(args);
  const accion = ACCIONES_REGLA.find(x => x === args.accion) ?? fallo(`accion debe ser una de: ${ACCIONES_REGLA.join(', ')}`);
  const regla: Regla = {
    accion: accion!, concepto: accion === 'ignorar' ? null : texto(args.concepto)?.slice(0, 120) ?? null,
    categoria: accion === 'gasto' ? categoriaValida(lugar, ctx.user.id, texto(args.categoria)) : null,
    hucha_id: accion === 'hucha' ? huchaDe(a, args.hucha ?? fallo('Indica la hucha')).id : null,
    cuenta_id: accion === 'transferencia' ? cuentaDe(a, args.cuenta ?? fallo('Indica la otra cuenta')).id : null,
  };
  const habia = listarReglas(a).some(r => r.clave === clave);
  guardarRegla(a, clave, regla);
  return { ok: true, clave, mensaje: `Regla ${habia ? 'cambiada' : 'creada'}: «${clave}» → ${accion}${regla.concepto ? ` «${regla.concepto}»` : ''}${regla.categoria ? ` (${regla.categoria})` : ''}` };
}

function borrarReglaMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const clave = texto(args.clave) ?? fallo('Falta la clave');
  if (!borrarRegla(a, clave!)) fallo(`No hay ninguna regla con la clave «${clave}». Búscala con listar_reglas.`);
  return { ok: true, mensaje: `Regla «${clave}» olvidada` };
}

// ── JSON-RPC ──────────────────────────────────────────────────────────────

interface Peticion { jsonrpc?: string; id?: string | number | null; method?: string; params?: Args }
type Respuesta = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const INSTRUCCIONES = `FinanceMe es una aplicación de finanzas personales y del hogar organizada por meses.
- ambito «personal» son las finanzas del usuario; «hogar», las compartidas de la casa.
- Solo se pueden apuntar movimientos en meses que ya existan y no estén bloqueados (listar_meses). Para cambiar meses bloqueados, pide permiso al usuario y usa desbloquear_meses; al acabar, vuelve a bloquearlos con bloquear_meses (también con su permiso).
- El ahorro no es un gasto: se aparta en huchas con mover_hucha.
- Importes en euros. Antes de apuntar un gasto, consulta las categorías con listar_categorias.
- Para cambiar o borrar una línea, busca antes su id con resumen_mes, buscar_gastos, buscar_ingresos o movimientos_hucha, y confirma con el usuario antes de borrar.
- Cada gasto, ingreso o movimiento de hucha va en una cuenta (listar_cuentas) y en un mes; el mes suele ser el de la fecha, pero si el mes empieza con la nómina puede no serlo: indícalo con mes (YYYY-MM).
- Para importar el extracto de un banco: revisar_extracto, enseña al usuario la propuesta y corrige lo que diga, e importar_extracto con los mismos movimientos. Las transferencias entre cuentas propias y los pasos a huchas no son gasto. Lo que el usuario quiera que se haga siempre igual se guarda con «recordar» o guardar_regla.`;

const AVISO_PERMISO: Record<Permiso, string> = {
  0: '\n- Esta conexión es de solo consulta: no puede añadir, cambiar ni borrar datos.',
  1: '\n- Esta conexión puede consultar y añadir, pero no cambiar ni borrar lo que ya hay.',
  2: '',
};

/** Atiende un mensaje JSON-RPC; null si era una notificación (sin respuesta) */
export async function atenderMcp(msg: Peticion, acceso: AccesoIntegracion): Promise<Respuesta | null> {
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
        const datos = await h.run(args, ctx);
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
