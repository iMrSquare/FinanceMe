import {
  getDb, getMes, getMeses, getMovimientosMes, getHuchas,
  getCategorias, getPersonalCategorias, getPersonalMes, getPersonalMeses,
  getEstadisticasGastos, getPersonalEstadisticas,
  createMovimiento, updateMovimiento, deleteMovimiento, getMovimiento, getMovimientosHucha, setMovimientoHecho, getHucha, isMesBloqueado,
  isHogarActivated, getNombreMes, getHogarRecurrentes, getPersonalSuscripciones, type Ambito, type DbUser,
  idAmbito, idCategoria, idCuenta, insertarMovimiento, actualizarMovimiento, borrarMovimiento, miembroDeConcepto,
  enlazarConHogar, desenlazarDeHogar, miembroQueEnlaza, bloqueoEnlace, mesDeFechaAmbito, MesBloqueadoError, CategoriaDesconocidaError, updateCuenta,
  createCuenta, fechaSaldoPorDefecto,
} from './db';
import { leerEnlace, TEXTO_ENLACE } from './enlaces';
import { getResumenCuentas, getCuentaDetalle, validarTransferencia, createTransferencia, saldoEnFecha } from './cuentas';
import { guardarSaldoManual } from './saldosBanco';
import { listarPlan, getLineaPlan, editarLineaPlan, validarCambiosPlan, type CambiosPlan } from './planLineas';
import { claveMesDeFecha, validarInicioMes } from './modelo/mesDeFecha';
import { getPresupuestoMes, setPresupuestoCategoria } from './presupuestoCategorias';
import { terminado } from './recurrentes';
import { monthlyEquivalent } from './billing';
import { mensualHucha } from './huchas';
import { conciliarMes } from './conciliacion';
import { leerExtracto, claveMovimiento, type MovimientoExtracto, type SaldoDia } from './extractos';
import { proponerPorCuenta, aplicarPorCuenta, type AccionImport, type LineaImport } from './importacion';
import { listarReglas, guardarRegla, borrarRegla, getRegla, validarRegla, describirCondiciones } from './reglas';
import { getInicioMes, setInicioMes } from './inicioMes';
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

const CATEGORIA_HOGAR = { type: 'string', description: 'Con «pagado_por_mi»: la categoría del gasto en el Hogar, si no es la del mismo nombre (o el Hogar no la tiene)' };
const ENLACE = {
  type: 'string', enum: ['aportacion', 'pagado_por_mi'],
  description: 'Solo en Personal. «aportacion»: es dinero que aportas al Hogar (crea allí tu ingreso). «pagado_por_mi»: pagas un gasto del Hogar desde tu cuenta (crea allí el gasto y tu aportación). Cambiar o borrar el gasto cambia también lo del Hogar.',
};
const ID = { type: 'integer', description: 'Id de la línea (lo devuelven resumen_mes y buscar_gastos)' };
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
    description: 'Cuentas (bancos, tarjetas, efectivo) con su saldo actual y el proyectado con lo pendiente de cobrar y pagar. saldo_total es «Dinero en cuentas»: solo las que tienen suma_en_total. Con «cuenta» devuelve además sus últimos movimientos.',
    inputSchema: { type: 'object', properties: {
      ambito: AMBITO,
      cuenta: { type: ['integer', 'string'], description: 'Id o nombre de una cuenta para ver sus movimientos' },
      limite: { type: 'integer', minimum: 1, maximum: 200, description: 'Movimientos a devolver (por defecto 30)' },
    } },
    run: listarCuentas,
  },
  {
    name: 'conciliar_mes', title: 'Conciliación de un mes', nivel: 0,
    description: 'Comprueba un mes: saldos de cada cuenta frente al banco, traspasos cojos, ingresos del plan, ahorro, enlaces Personal ↔ Hogar, pendientes y presupuesto. Cada comprobación sale en verde, ambar, rojo o gris (cuenta sin saldo del banco: sin comprobar). Solo lee; cerrar el mes se hace en la aplicación.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO, anio: ANIO, mes: MES } },
    run: (args, ctx) => {
      const { a } = ambitoDe(args, ctx, false);
      const { anio, mes } = anioMes(args);
      const c = conciliarMes(a, anio, mes);
      return {
        anio: c.anio, mes: c.mes, desde: c.desde, hasta: c.hasta, estado: c.estado, cerrado: !!c.cierre, bloqueado: c.bloqueado,
        comprobaciones: c.comprobaciones.map(k => ({
          id: k.id, titulo: k.titulo, estado: k.estado, resumen: k.resumen,
          lineas: k.lineas.map(l => ({ estado: l.estado, texto: l.texto, importe: l.importe ?? null, nota: l.nota ?? null, movimientos: l.movimientos ?? [] })),
        })),
      };
    },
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
    description: 'Apunta un gasto. Su mes sale de la fecha y del inicio de mes configurado (la respuesta dice cuál); si no existe, se crea vacío, y no puede estar bloqueado. Usa una categoría de listar_categorias.',
    inputSchema: {
      type: 'object', required: ['concepto', 'importe'], properties: {
        ambito: AMBITO,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0, description: 'Importe en euros, en positivo' },
        fecha: FECHA,
        categoria: { type: 'string' },
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta de la que sale (de listar_cuentas). Por defecto, la principal.' },
        comentario: { type: 'string' },
        cobrado: { type: 'boolean', description: 'Si el cargo ya ha llegado al banco. Por defecto, sí.' },
        enlace: ENLACE,
        categoria_hogar: CATEGORIA_HOGAR,
      },
    },
    run: anadirGasto,
  },
  {
    name: 'anadir_ingreso', title: 'Apuntar un ingreso', nivel: 1,
    description: 'Apunta un ingreso en una cuenta. Su mes sale de la fecha y del inicio de mes configurado (la respuesta dice cuál); no puede estar bloqueado. En Hogar, el concepto es quién aporta.',
    inputSchema: {
      type: 'object', required: ['concepto', 'importe'], properties: {
        ambito: AMBITO,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: FECHA,
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta donde entra (de listar_cuentas). Por defecto, la principal.' },
        comentario: { type: 'string' },
      },
    },
    run: anadirIngreso,
  },
  {
    name: 'mover_hucha', title: 'Aportar o retirar de una hucha', nivel: 1,
    description: 'Apunta una aportación a una hucha o una retirada; su mes sale de la fecha. La hucha se indica por id o por nombre (de listar_huchas). '
      + 'El comentario es su concepto en el Mes.',
    inputSchema: {
      type: 'object', required: ['hucha', 'tipo', 'importe'], properties: {
        ambito: AMBITO,
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha' },
        tipo: { type: 'string', enum: ['aportar', 'retirar'] },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: FECHA,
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
      + 'Si cambias la fecha, pasa al mes que le toque. Ni su mes ni el de destino pueden estar bloqueados, '
      + 'salvo si solo cambias la categoría: eso se puede en cualquier mes, también en los bloqueados (no cambia ningún importe).',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: ID,
        concepto: { type: 'string' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD; vacía para quitarla. El movimiento pasa al mes que le toque por ella' },
        categoria: { type: 'string', description: 'De listar_categorias; vacía para dejarlo sin categoría' },
        cuenta: { ...CUENTA, description: 'Id o nombre de la cuenta de la que sale (de listar_cuentas)' },
        comentario: { type: 'string' },
        cobrado: { type: 'boolean', description: 'Si el cargo ya ha llegado al banco' },
        enlace: { ...ENLACE, type: ['string', 'null'], enum: ['aportacion', 'pagado_por_mi', null], description: `${ENLACE.description} null quita el enlace (y borra lo del Hogar).` },
        categoria_hogar: CATEGORIA_HOGAR,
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
      + 'Si cambias la fecha, pasa al mes que le toque. Ni su mes ni el de destino pueden estar bloqueados.',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: ID,
        concepto: { type: 'string', description: 'En Hogar, quién aporta' },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD; vacía para quitarla. El movimiento pasa al mes que le toque por ella' },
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
      + 'si ya está hecho o el comentario (su concepto). Si cambias la fecha, pasa al mes que le toque. '
      + 'Ninguna hucha puede quedar en negativo y ni su mes ni el de destino pueden estar bloqueados.',
    inputSchema: {
      type: 'object', required: ['id'], properties: {
        ambito: AMBITO, id: { type: 'integer', description: 'Id del movimiento (lo devuelve resumen_mes en «huchas»)' },
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha, para pasarlo a otra' },
        tipo: { type: 'string', enum: ['aportar', 'retirar'] },
        importe: { type: 'number', exclusiveMinimum: 0 },
        fecha: { type: 'string', description: 'YYYY-MM-DD; vacía para quitarla. El movimiento pasa al mes que le toque por ella' },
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
    description: 'Cómo se clasifican las líneas de los extractos. Cada regla exige un texto del banco (sin números ni tildes) y, si se quiere, '
      + 'un importe, un día del mes y un sentido. Si varias encajan, gana la que tiene más condiciones. «dudosa»: regla de gasto sin categoría.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO, texto: { type: 'string', description: 'Solo las reglas cuyo texto contenga esto' } } },
    run: listarReglasMcp,
  },
  {
    name: 'guardar_regla', title: 'Crear o cambiar una regla de importación', nivel: 2,
    description: 'Crea una regla (o la cambia, con «id») para los próximos extractos. Un gasto necesita categoría y un traspaso la otra cuenta '
      + '(o la hucha). Con las condiciones se distinguen líneas con el mismo texto: p. ej. 50 € → hucha y el resto → gasto. No cambia lo ya importado.',
    inputSchema: {
      type: 'object', required: ['accion'], properties: {
        ambito: AMBITO,
        id: { type: 'integer', description: 'Regla que se cambia (de listar_reglas)' },
        texto: { type: 'string', description: 'Texto del banco que tiene que aparecer (o la clave de revisar_extracto)' },
        detalle: { type: 'string', description: 'Detalle del banco que acompaña al texto' },
        accion: { type: 'string', enum: ['gasto', 'ingreso', 'hucha', 'transferencia', 'traspaso', 'ignorar'] },
        concepto: { type: 'string', description: 'Concepto con el que se apunta' },
        categoria: { type: 'string', description: 'Obligatoria en un gasto' },
        hucha: { type: ['integer', 'string'], description: 'Id o nombre de la hucha (acción «hucha»)' },
        cuenta: { type: ['integer', 'string'], description: 'La otra cuenta (acción «transferencia» o «traspaso»)' },
        importe: { type: 'number', description: 'Importe exacto, en positivo' },
        importe_min: { type: 'number' }, importe_max: { type: 'number' },
        dia_min: { type: 'integer', description: 'Día del mes desde el que vale (28 con dia_max 3 da la vuelta al mes)' },
        dia_max: { type: 'integer' },
        sentido: { type: 'string', enum: ['cargo', 'abono'] },
      },
    },
    run: guardarReglaMcp,
  },
  {
    name: 'editar_cuenta', title: 'Cambiar el saldo inicial o si suma en el total', nivel: 2,
    description: 'Cambia el saldo inicial de una cuenta, la fecha de ese saldo (lo anterior no cuenta) o si suma en «Dinero en cuentas» (la principal siempre suma). Sin confirmar=true solo devuelve lo que cambiaría y cómo queda el saldo: enséñaselo al usuario y pídele confirmación antes de repetir la llamada con confirmar=true.',
    inputSchema: { type: 'object', required: ['cuenta'], properties: {
      ambito: AMBITO, cuenta: CUENTA,
      saldo_inicial: { type: 'number', description: 'Saldo de la cuenta al empezar el día fecha_saldo' },
      fecha_saldo: { type: 'string', description: 'YYYY-MM-DD' },
      suma_en_total: { type: 'boolean', description: 'false: la cuenta no entra en «Dinero en cuentas» (p. ej. un plan de pensiones)' },
      confirmar: { type: 'boolean', description: 'true para aplicar el cambio, después de que el usuario lo haya confirmado' },
    } },
    run: editarCuentaMcp,
  },
  {
    name: 'borrar_regla', title: 'Olvidar una regla de importación', nivel: 2,
    description: 'Olvida una regla: esas líneas volverán a proponerse sin ella. No cambia lo ya importado.',
    inputSchema: { type: 'object', required: ['id'], properties: { ambito: AMBITO, id: { type: 'integer' } } },
    run: borrarReglaMcp,
  },
  {
    name: 'crear_cuenta', title: 'Crear una cuenta', nivel: 1,
    description: 'Crea una cuenta (banco, pocket, tarjeta, efectivo, inversión o cuenta de ahorro) con su saldo en un día. El saldo inicial es obligatorio (0 vale). La fecha del saldo debe ser anterior a los movimientos que vaya a tener: por defecto, la que propone la aplicación (anterior a todo lo apuntado).',
    inputSchema: { type: 'object', required: ['nombre', 'saldo_inicial'], properties: {
      ambito: AMBITO,
      nombre: { type: 'string' },
      tipo: { type: 'string', enum: ['corriente', 'ahorro', 'tarjeta', 'efectivo', 'inversion'], description: 'Por defecto, corriente. «ahorro» para una hucha o cuenta de ahorro.' },
      saldo_inicial: { type: 'number', description: 'Saldo al empezar el día fecha_saldo' },
      fecha_saldo: { type: 'string', description: 'YYYY-MM-DD' },
      suma_en_total: { type: 'boolean', description: 'false si no debe entrar en «Dinero en cuentas» (p. ej. un plan de pensiones). Por defecto, sí.' },
    } },
    run: crearCuentaMcp,
  },
  {
    name: 'guardar_saldo_banco', title: 'Escribir el saldo del banco de un día', nivel: 1,
    description: 'Guarda el saldo que dice el banco para una cuenta al acabar un día, como «Escribir saldo» en Conciliar. Con él, conciliar_mes comprueba esa cuenta. Devuelve también el saldo de la aplicación ese día y la diferencia.',
    inputSchema: { type: 'object', required: ['cuenta', 'fecha', 'saldo'], properties: {
      ambito: AMBITO, cuenta: CUENTA,
      fecha: { type: 'string', description: 'YYYY-MM-DD' },
      saldo: { type: 'number', description: 'Saldo del banco al acabar ese día' },
    } },
    run: guardarSaldoBancoMcp,
  },
  {
    name: 'buscar_traspasos', title: 'Buscar traspasos entre cuentas', nivel: 0,
    description: 'Traspasos entre cuentas propias (también aportaciones y retiradas de cuentas de ahorro), con su id para editar_traspaso o eliminar_traspaso. Los 200 más recientes que cumplan los filtros.',
    inputSchema: { type: 'object', properties: {
      ambito: AMBITO,
      desde: { type: 'string', description: 'Mes YYYY-MM desde el que buscar' },
      hasta: { type: 'string', description: 'Mes YYYY-MM hasta el que buscar' },
      cuenta: { ...CUENTA, description: 'Solo los que salen de esta cuenta o llegan a ella' },
      texto: { type: 'string', description: 'Parte del concepto' },
    } },
    run: buscarTraspasos,
  },
  {
    name: 'editar_traspaso', title: 'Cambiar un traspaso', nivel: 2,
    description: 'Cambia un traspaso entre cuentas propias (de buscar_traspasos): fecha, importe, cuenta de origen o de destino, concepto o comentario. Solo los campos que pases. Si la fecha lo lleva a otro mes, pasa a ese mes. Los meses bloqueados hay que desbloquearlos antes con permiso del usuario.',
    inputSchema: { type: 'object', required: ['id'], properties: {
      ambito: AMBITO, id: { type: 'integer', description: 'Id del traspaso (de buscar_traspasos)' },
      fecha: { type: 'string', description: 'YYYY-MM-DD' },
      importe: { type: 'number', exclusiveMinimum: 0 },
      origen: { ...CUENTA, description: 'Cuenta de la que sale' },
      destino: { ...CUENTA, description: 'Cuenta a la que llega' },
      concepto: { type: 'string' }, comentario: { type: 'string' },
    } },
    run: editarTraspaso,
  },
  {
    name: 'eliminar_traspaso', title: 'Borrar un traspaso', nivel: 2,
    description: 'Borra un traspaso entre cuentas propias (de buscar_traspasos). Confirma antes con el usuario. Su mes no puede estar bloqueado.',
    inputSchema: { type: 'object', required: ['id'], properties: { ambito: AMBITO, id: { type: 'integer' } } },
    run: eliminarTraspaso,
  },
  {
    name: 'cambiar_inicio_mes', title: 'Cambiar cuándo empieza el mes', nivel: 2,
    description: 'Cambia el inicio de mes de Personal o del Hogar: un día fijo (1 = mes natural) o al cobrar un ingreso (la nómina), con un día de respaldo si no llega. Decide a qué mes va cada movimiento nuevo. Con recolocar_desde (YYYY-MM-DD), además pasa a su mes los movimientos desde esa fecha; sus meses no pueden estar bloqueados. Sin confirmar=true solo devuelve cómo quedaría y cuántos movimientos cambiarían de mes: enséñaselo al usuario y pide confirmación.',
    inputSchema: { type: 'object', required: ['modo'], properties: {
      ambito: AMBITO,
      modo: { type: 'string', enum: ['dia', 'nomina'] },
      dia: { type: 'integer', minimum: 1, maximum: 28, description: 'Con modo dia: día en que empieza el mes' },
      concepto: { type: 'string', description: 'Con modo nomina: texto del cobro en el banco' },
      respaldo: { type: 'integer', minimum: 15, maximum: 31, description: 'Con modo nomina: día en que empieza el mes si no llega el cobro. Por defecto, 28.' },
      recolocar_desde: { type: 'string', description: 'YYYY-MM-DD: pasar a su mes lo apuntado desde ese día' },
      confirmar: { type: 'boolean', description: 'true para aplicar el cambio, después de que el usuario lo haya confirmado' },
    } },
    run: cambiarInicioMesMcp,
  },
  {
    name: 'listar_plan', title: 'Líneas del Plan', nivel: 0,
    description: 'Todas las líneas del Plan (Previsto, Recurrentes y ahorro previsto) con su id para editar_linea_plan: tipo, concepto, importe, periodicidad, día de cobro, fin, cuenta, destino (traspasos), categoría y su importe al mes.',
    inputSchema: { type: 'object', properties: { ambito: AMBITO } },
    run: listarPlanMcp,
  },
  {
    name: 'editar_linea_plan', title: 'Cambiar una línea del Plan', nivel: 2,
    description: 'Cambia una línea del Plan (de listar_plan): concepto, importe, periodicidad (mensual, bimensual, trimestral, anual), dia_cobro (día del mes, o fecha YYYY-MM-DD de un cobro; obligatoria si no es mensual), fin (YYYY-MM), cuenta (de la que sale o en la que entra), destino (solo traspasos), categoría (solo gastos) o comentario. Solo los campos que pases; null en dia_cobro, fin, cuenta, categoría o comentario los vacía. No cambia lo ya apuntado en los meses.',
    inputSchema: { type: 'object', required: ['id'], properties: {
      ambito: AMBITO, id: { type: 'integer', description: 'Id de la línea (de listar_plan)' },
      concepto: { type: 'string' }, importe: { type: 'number', minimum: 0 },
      periodicidad: { type: 'string', enum: ['mensual', 'bimensual', 'trimestral', 'anual'] },
      dia_cobro: { type: ['string', 'integer', 'null'] }, fin: { type: ['string', 'null'] },
      cuenta: { type: ['integer', 'string', 'null'] }, destino: CUENTA,
      categoria: { type: ['string', 'null'] }, comentario: { type: ['string', 'null'] },
    } },
    run: editarLineaPlanMcp,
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

/** Fecha de un alta y su mes: lo decide la fecha con el inicio de mes del ámbito (se crea vacío si falta). Falla si está bloqueado */
function fechaYMes(args: Args, a: Ambito): { fecha: string; anio: number; mes: number; mesId: number } {
  if (args.mes != null && args.mes !== '') fallo('El mes ya no se elige: sale de la fecha y del inicio de mes configurado. Quita «mes» y pasa la fecha.');
  const f = fechaDe(args);
  const m = mesDeFechaAmbito(idAmbito(a), f.fecha);
  if (m.bloqueado) fallo(`${getNombreMes(m.mes, m.anio)} está bloqueado. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
  return { fecha: f.fecha, anio: m.anio, mes: m.mes, mesId: m.id };
}

function importeDe(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) fallo('El importe debe ser un número mayor que 0');
  return redondea(n);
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
    id: c.id, nombre: c.nombre, tipo: c.tipo, principal: !!c.principal, suma_en_total: !!(c.principal || c.suma_en_total),
    saldo_inicial: redondea(c.saldo_inicial), fecha_saldo: c.fecha_saldo,
    saldo_actual: redondea(c.saldo_actual), saldo_proyectado: redondea(c.saldo_proyectado),
  });
  if (args.cuenta == null || args.cuenta === '') {
    const cuentas = getResumenCuentas(a).map(resumen);
    // «Dinero en cuentas» del Resumen: sin las cuentas que no suman en el total
    return { cuentas, saldo_total: redondea(cuentas.filter(c => c.suma_en_total).reduce((s, c) => s + c.saldo_actual, 0)) };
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

function editarCuentaMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const c = cuentaDe(a, args.cuenta);
  const cambios: { saldo_inicial?: number; fecha_saldo?: string; suma_en_total?: boolean } = {};
  if (args.saldo_inicial != null && args.saldo_inicial !== '') {
    const n = Number(args.saldo_inicial);
    if (!Number.isFinite(n)) fallo('Saldo inicial no válido');
    cambios.saldo_inicial = redondea(n);
  }
  if (args.fecha_saldo != null && args.fecha_saldo !== '') {
    const f = String(args.fecha_saldo);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f))) fallo('Fecha no válida: usa YYYY-MM-DD');
    cambios.fecha_saldo = f;
  }
  if (typeof args.suma_en_total === 'boolean') {
    if (!args.suma_en_total && c.principal) fallo('La cuenta principal siempre suma en «Dinero en cuentas»');
    cambios.suma_en_total = args.suma_en_total;
  }
  if (!Object.keys(cambios).length) fallo('Indica qué cambiar: saldo_inicial, fecha_saldo o suma_en_total');
  const antes = getResumenCuentas(a).find(x => x.id === c.id)!;
  const describe = (x: { saldo_inicial: number; fecha_saldo: string | null; suma_en_total: number | boolean; principal: number }) => ({
    saldo_inicial: redondea(x.saldo_inicial), fecha_saldo: x.fecha_saldo, suma_en_total: !!(x.principal || x.suma_en_total),
  });
  if (args.confirmar !== true) {
    return {
      confirmado: false, cuenta: c.nombre, ahora: describe(antes), quedaria: describe({ ...antes, ...cambios }),
      mensaje: 'No he cambiado nada. Enseña el cambio al usuario y, si lo confirma, repite la llamada con confirmar=true.',
    };
  }
  updateCuenta(c.id, a, { nombre: c.nombre, color: c.color, ...cambios });
  const despues = getResumenCuentas(a).find(x => x.id === c.id)!;
  return {
    confirmado: true, cuenta: c.nombre, antes: describe(antes), ahora: describe(despues),
    saldo_actual: { antes: redondea(antes.saldo_actual), ahora: redondea(despues.saldo_actual) },
    mensaje: `Cuenta ${c.nombre} cambiada.`,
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

  const lineas = (tipo: 'gasto' | 'ingreso') => getDb().prepare(`${SELECT_LINEA} AND mv.mes_id = ? ORDER BY mv.fecha, mv.id`).all(idAmbito(a), tipo, m.id) as Linea[];
  const ingresos = lineas('ingreso').map(i => ({ id: i.id, concepto: i.concepto, fecha: i.fecha, cuenta: i.banco, importe: i.importe, comentario: i.comentario }));
  const gastos = lineas('gasto').map(g => ({ id: g.id, concepto: g.concepto, fecha: g.fecha, categoria: g.categoria, cuenta: g.banco, importe: g.importe, comentario: g.comentario, cobrado: !!g.cobrado }));
  const tIng = ingresos.reduce((s, x) => s + x.importe, 0);
  const tGas = gastos.reduce((s, x) => s + x.importe, 0);
  return {
    mes: nombre, ambito: lugar, bloqueado: !!m.bloqueado,
    totales: { ingresos: redondea(tIng), gastos: redondea(tGas), ahorro_huchas: redondea(ahorro), queda: redondea(tIng - tGas - ahorro) },
    ingresos, gastos, huchas,
  };
}

// Gastos e ingresos de cualquier ámbito: una fila de `movimientos` con los nombres de su cuenta y su categoría
type Linea = { id: number; mes_id: number; anio: number; mes: number; bloqueado: number; fecha: string | null; concepto: string; categoria: string | null;
  banco: string | null; importe: number; comentario: string | null; cobrado: number; registro_id: number | null };
const SELECT_LINEA = `SELECT mv.id, mv.mes_id, m.anio, m.mes, m.bloqueado, mv.fecha, mv.concepto, c.nombre AS categoria, cu.nombre AS banco,
    mv.importe, mv.comentario, mv.realizado AS cobrado, mv.registro_id
  FROM movimientos mv JOIN meses m ON m.id = mv.mes_id LEFT JOIN categorias c ON c.id = mv.categoria_id LEFT JOIN cuentas cu ON cu.id = mv.cuenta_id
  WHERE mv.ambito_id = ? AND mv.tipo = ?`;
const nombreTipo = (tipo: 'gasto' | 'ingreso') => (tipo === 'gasto' ? 'gasto' : 'ingreso');

/** Gastos o ingresos filtrados por meses (YYYY-MM), texto del concepto y otras condiciones; los 200 más recientes */
function buscarLineas(a: Ambito, tipo: 'gasto' | 'ingreso', args: Args, extra: { conds: string[]; params: unknown[] } = { conds: [], params: [] }): Linea[] {
  const desde = ym(args.desde), hasta = ym(args.hasta);
  const t = texto(args.texto);
  const conds = [...extra.conds];
  const params = [...extra.params];
  if (desde) { conds.push('m.anio * 100 + m.mes >= ?'); params.push(Number(desde.replace('-', ''))); }
  if (hasta) { conds.push('m.anio * 100 + m.mes <= ?'); params.push(Number(hasta.replace('-', ''))); }
  if (t) { conds.push('lower(mv.concepto) LIKE ?'); params.push(`%${t.toLowerCase()}%`); }
  return getDb().prepare(`${SELECT_LINEA} ${conds.map(c => 'AND ' + c).join(' ')} ORDER BY m.anio DESC, m.mes DESC, mv.fecha DESC, mv.id DESC LIMIT 200`)
    .all(idAmbito(a), tipo, ...params) as Linea[];
}

function buscarGastos(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const cat = texto(args.categoria);
  const filas = buscarLineas(a, 'gasto', args, cat ? { conds: ['lower(c.nombre) = lower(?)'], params: [cat] } : undefined);
  return {
    encontrados: filas.length,
    total: redondea(filas.reduce((s, f) => s + f.importe, 0)),
    gastos: filas.map(f => ({ id: f.id, anio: f.anio, mes: f.mes, fecha: f.fecha, concepto: f.concepto, categoria: f.categoria, cuenta: f.banco,
      importe: f.importe, comentario: f.comentario, cobrado: !!f.cobrado })),
  };
}

function buscarIngresos(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const cuenta = args.cuenta == null || args.cuenta === '' ? null : cuentaDe(a, args.cuenta).id;
  const filas = buscarLineas(a, 'ingreso', args, cuenta ? { conds: ['mv.cuenta_id = ?'], params: [cuenta] } : undefined);
  return {
    encontrados: filas.length,
    total: redondea(filas.reduce((s, f) => s + f.importe, 0)),
    ingresos: filas.map(f => ({ id: f.id, anio: f.anio, mes: f.mes, fecha: f.fecha, concepto: f.concepto, cuenta: f.banco, importe: f.importe, comentario: f.comentario })),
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

/** Apunta un gasto o un ingreso en un mes abierto del ámbito. Un ingreso del Hogar queda a nombre del miembro que nombre */
function apuntar(a: Ambito, tipo: 'gasto' | 'ingreso', d: { mesId: number; concepto: string; importe: number; fecha: string | null; categoria?: string | null;
  cuenta: string | null; comentario: string | null; cobrado?: boolean }): number {
  const amb = idAmbito(a);
  return insertarMovimiento(amb, {
    mes_id: d.mesId, tipo, concepto: d.concepto, importe: d.importe, fecha: d.fecha, categoria_id: idCategoria(a, d.categoria), cuenta_id: idCuenta(a, d.cuenta),
    comentario: d.comentario, realizado: d.cobrado ?? true, miembro_id: tipo === 'ingreso' && !a ? miembroDeConcepto(amb, d.concepto) : null, origen: 'ia',
  });
}

function anadirGasto(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const concepto = texto(args.concepto) ?? fallo('Falta el concepto');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes, mesId } = fechaYMes(args, a);
  const categoria = categoriaValida(lugar, ctx.user.id, texto(args.categoria));
  const banco = cuentaIngreso(a, args.cuenta ?? args.banco), comentario = texto(args.comentario);
  const enlace = leerEnlace(args.enlace);
  if (enlace === false) fallo('enlace debe ser «aportacion» o «pagado_por_mi»');
  if (enlace && a == null) fallo('El enlace se pone en un gasto de Personal');
  if (enlace) { const m = miembroQueEnlaza(ctx.user.id); if (typeof m === 'string') fallo(m); }
  const id = getDb().transaction(() => {
    const nuevo = apuntar(a, 'gasto', { mesId, concepto, importe, fecha, categoria, cuenta: banco, comentario, cobrado: args.cobrado !== false });
    const error = enlace ? enlazarConHogar(ctx.user.id, nuevo, enlace, texto(args.categoria_hogar)) : null;
    if (error) fallo(error);
    return nuevo;
  })();
  return { ok: true, id, mensaje: `Gasto «${concepto}» de ${importe} € apuntado en ${getNombreMes(mes, anio)}${banco ? ` desde ${banco}` : ''} (${lugar})`
    + (enlace ? `, enlazado con el Hogar (${TEXTO_ENLACE[enlace].toLowerCase()})` : '') };
}

/** Cuenta de un gasto o un ingreso. Sin cuenta: la principal, si la hay */
function cuentaIngreso(a: Ambito, v: unknown): string | null {
  if (v == null || v === '') return getResumenCuentas(a).find(c => c.principal)?.nombre ?? null;
  return cuentaDe(a, v).nombre;
}

function anadirIngreso(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const concepto = texto(args.concepto) ?? fallo('Falta el concepto');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes, mesId } = fechaYMes(args, a);
  const banco = cuentaIngreso(a, args.cuenta);
  const id = apuntar(a, 'ingreso', { mesId, concepto, importe, fecha, cuenta: banco, comentario: texto(args.comentario) });
  return { ok: true, id, mensaje: `Ingreso «${concepto}» de ${importe} € apuntado en ${getNombreMes(mes, anio)}${banco ? ` en ${banco}` : ''} (${lugar})` };
}

/** Hucha por id o nombre (sin distinguir mayúsculas ni tildes) */
function huchaDe(a: Ambito, ref: unknown) {
  const huchas = getHuchas(a);
  const hucha = huchas.find(h => h.id === entero(ref)) ?? (typeof ref === 'string' ? huchas.find(h => norm(h.nombre) === norm(ref)) : undefined);
  if (!hucha) fallo(`No encuentro la hucha «${String(ref)}». Huchas: ${huchas.map(h => h.nombre).join(', ') || 'ninguna'}`);
  return hucha!;
}

function moverHucha(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const hucha = huchaDe(a, args.hucha);
  const tipo = args.tipo === 'retirar' ? 'retirar' : args.tipo === 'aportar' ? 'aportar' : fallo('tipo debe ser «aportar» o «retirar»');
  const importe = importeDe(args.importe);
  const { fecha, anio, mes, mesId } = fechaYMes(args, a);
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

/** La línea a cambiar; con aunqueBloqueado, también de un mes bloqueado (solo para cambios que no tocan importes) */
function linea(a: Ambito, tipo: 'gasto' | 'ingreso', id: number, aunqueBloqueado = false): Linea {
  const fila = getDb().prepare(`${SELECT_LINEA} AND mv.id = ?`).get(idAmbito(a), tipo, id) as Linea | undefined;
  if (!fila) fallo(`No existe ningún ${nombreTipo(tipo)} con id ${id} en ${a ? 'Personal' : 'el Hogar'}`);
  if (!aunqueBloqueado && fila!.bloqueado) fallo(`${getNombreMes(fila!.mes, fila!.anio)} está bloqueado. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
  const enlace = aunqueBloqueado ? null : bloqueoEnlace(id);
  if (enlace) fallo(`${enlace}. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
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
  const importe = 'importe' in args ? importeDe(args.importe) : undefined;
  const cobrado = typeof args.cobrado === 'boolean' ? (args.cobrado ? 1 : 0) : undefined;
  // Cambiar solo la categoría no toca importes ni saldos: se puede también en un mes bloqueado
  const soloCategoria = 'categoria' in args && Object.keys(args).every(k => k === 'categoria' || k === 'id' || k === 'ambito');
  const hayCuenta = 'cuenta' in args || 'banco' in args;
  const banco = hayCuenta ? cuentaIngreso(a, args.cuenta ?? args.banco) : undefined;
  const fecha = fechaNueva(args);
  const categoria = 'categoria' in args ? categoriaValida(lugar, ctx.user.id, texto(args.categoria)) : undefined;
  const comentario = campo(args, 'comentario');
  const g = linea(a, 'gasto', id!, soloCategoria);
  if (importe !== undefined && g.registro_id != null) fallo('Este gasto toma el importe de su Registro de luz o agua: cámbialo en el Registro.');
  sinMesManual(args);
  const nuevo = {
    concepto: campo(args, 'concepto') ?? g.concepto, fecha: fecha !== undefined ? fecha : g.fecha,
    categoria: categoria !== undefined ? categoria : g.categoria, cuenta: banco !== undefined ? banco : g.banco,
    importe: importe ?? g.importe, comentario: comentario !== undefined ? comentario : g.comentario, cobrado: cobrado ?? g.cobrado,
  };
  actualizarMovimiento(idAmbito(a), id!, {
    concepto: nuevo.concepto, fecha: nuevo.fecha, categoria_id: idCategoria(a, nuevo.categoria), cuenta_id: idCuenta(a, nuevo.cuenta),
    importe: nuevo.importe, comentario: nuevo.comentario, realizado: nuevo.cobrado,
  });
  if ('enlace' in args) {
    const enlace = leerEnlace(args.enlace);
    if (enlace === false) fallo('enlace debe ser «aportacion», «pagado_por_mi» o null');
    if (a == null) fallo('El enlace se pone en un gasto de Personal');
    if (enlace === null) desenlazarDeHogar(ctx.user.id, id!);
    else if (enlace) { const error = enlazarConHogar(ctx.user.id, id!, enlace, texto(args.categoria_hogar)); if (error) fallo(error); }
  }
  const donde = mesDeLinea(id!);
  return { ok: true, gasto: { id, ...nuevo, cobrado: !!nuevo.cobrado }, mensaje: `Gasto «${nuevo.concepto}» cambiado en ${donde} (${lugar})` };
}

/** Otra categoría para gastos ya apuntados (por ids o por concepto), en cualquier mes, bloqueado o no */
function cambiarCategoria(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const categoria = categoriaValida(lugar, ctx.user.id, texto(args.categoria));
  const ids = Array.isArray(args.ids) ? [...new Set(args.ids.map(entero).filter((x): x is number => x != null))].slice(0, 2000) : [];
  const concepto = texto(args.concepto);
  if (!ids.length && !concepto) fallo('Pasa los ids de los gastos o su concepto');
  const desde = ym(args.desde), hasta = ym(args.hasta);
  const db = getDb();
  const amb = idAmbito(a);
  type Fila = { id: number; concepto: string; anio: number; mes: number };
  const base = "SELECT mv.id, mv.concepto, m.anio, m.mes FROM movimientos mv JOIN meses m ON m.id = mv.mes_id WHERE mv.ambito_id = ? AND mv.tipo = 'gasto'";
  let filas: Fila[];
  if (ids.length) {
    filas = db.prepare(`${base} AND mv.id IN (${ids.map(() => '?').join(',')})`).all(amb, ...ids) as Fila[];
    const faltan = ids.filter(i => !filas.some(f => f.id === i));
    if (faltan.length) fallo(`No existen estos gastos en ${a ? 'Personal' : 'el Hogar'}: ${faltan.join(', ')}`);
  } else {
    const conds: string[] = [];
    const params: unknown[] = [];
    if (desde) { conds.push('m.anio * 100 + m.mes >= ?'); params.push(Number(desde.replace('-', ''))); }
    if (hasta) { conds.push('m.anio * 100 + m.mes <= ?'); params.push(Number(hasta.replace('-', ''))); }
    // El concepto, sin distinguir mayúsculas ni tildes
    filas = (db.prepare(`${base} ${conds.map(c => 'AND ' + c).join(' ')}`).all(amb, ...params) as Fila[])
      .filter(f => norm(f.concepto) === norm(concepto!));
    if (!filas.length) fallo(`No hay gastos con el concepto «${concepto}»${desde || hasta ? ' en esas fechas' : ''}. Búscalos con buscar_gastos.`);
  }
  const categoriaId = idCategoria(a, categoria);
  db.transaction(() => { for (const f of filas) actualizarMovimiento(amb, f.id, { categoria_id: categoriaId }); })();
  const meses = [...new Set(filas.sort((x, y) => x.anio * 100 + x.mes - (y.anio * 100 + y.mes)).map(f => getNombreMes(f.mes, f.anio)))];
  return {
    ok: true, cambiados: filas.length, categoria, meses,
    mensaje: `${filas.length} gasto${filas.length !== 1 ? 's' : ''} ${categoria ? `pasan a «${categoria}»` : 'quedan sin categoría'} (${lugar}): ${meses.join(', ')}`,
  };
}

function eliminarLinea(args: Args, ctx: Contexto, tipo: 'gasto' | 'ingreso') {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo(`Falta el id del ${nombreTipo(tipo)}`);
  const l = linea(a, tipo, id!);
  borrarMovimiento(idAmbito(a), id!);
  return { ok: true, mensaje: `${tipo === 'gasto' ? 'Gasto' : 'Ingreso'} «${l.concepto}» de ${l.importe} € borrado de ${getNombreMes(l.mes, l.anio)} (${lugar})` };
}
function eliminarGasto(args: Args, ctx: Contexto) { return eliminarLinea(args, ctx, 'gasto'); }

/** Fecha nueva de una línea: undefined si no se pasa (no cambia), null si se vacía */
function fechaNueva(args: Args): string | null | undefined {
  if (!('fecha' in args)) return undefined;
  if (args.fecha == null || args.fecha === '') return null;
  return fechaDe(args).fecha;
}

/** Cambiar de mes a mano ya no se puede: el mes sale de la fecha */
function sinMesManual(args: Args): void {
  if (args.mes != null && args.mes !== '') fallo('El mes ya no se elige: cambia la fecha y el movimiento pasa al mes que le toque.');
}

/** Nombre del mes en el que ha quedado un movimiento */
function mesDeLinea(id: number): string {
  const m = getDb().prepare('SELECT m.anio, m.mes FROM movimientos mv JOIN meses m ON m.id = mv.mes_id WHERE mv.id = ?').get(id) as { anio: number; mes: number };
  return getNombreMes(m.mes, m.anio);
}

function editarIngreso(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del ingreso');
  const importe = 'importe' in args ? importeDe(args.importe) : undefined;
  const banco = 'cuenta' in args ? cuentaIngreso(a, args.cuenta) : undefined;
  const i = linea(a, 'ingreso', id!);
  sinMesManual(args);
  const fecha = fechaNueva(args);
  const comentario = campo(args, 'comentario');
  const nuevo = {
    concepto: campo(args, 'concepto') ?? i.concepto, importe: importe ?? i.importe,
    fecha: fecha !== undefined ? fecha : i.fecha, cuenta: banco !== undefined ? banco : i.banco,
    comentario: comentario !== undefined ? comentario : i.comentario,
  };
  actualizarMovimiento(idAmbito(a), id!, {
    concepto: nuevo.concepto, importe: nuevo.importe, fecha: nuevo.fecha, cuenta_id: idCuenta(a, nuevo.cuenta), comentario: nuevo.comentario,
  });
  const donde = mesDeLinea(id!);
  return { ok: true, ingreso: { id, ...nuevo }, mensaje: `Ingreso «${nuevo.concepto}» cambiado en ${donde} (${lugar})` };
}

function eliminarIngreso(args: Args, ctx: Contexto) { return eliminarLinea(args, ctx, 'ingreso'); }

function dividirIngreso(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id del ingreso');
  const lista = Array.isArray(args.partes) ? args.partes as Args[] : [];
  if (lista.length < 2 || lista.length > 20) fallo('Pasa entre 2 y 20 partes');
  const orig = linea(a, 'ingreso', id!);
  const total = orig.importe;
  const concepto0 = orig.concepto;
  const partes = lista.map((x, n) => {
    if (!x || typeof x !== 'object') fallo(`Parte ${n + 1}: no válida`);
    const fecha = x.fecha == null || x.fecha === '' ? orig.fecha : fechaDe({ fecha: x.fecha }).fecha;
    return {
      importe: importeDe(x.importe), banco: cuentaDe(a, x.cuenta ?? fallo(`Parte ${n + 1}: falta la cuenta`)).nombre,
      concepto: texto(x.concepto) ?? concepto0, fecha, comentario: x.comentario === undefined ? orig.comentario : texto(x.comentario),
    };
  });
  const suma = redondea(partes.reduce((t, x) => t + x.importe, 0));
  if (Math.abs(suma - total) > 0.005) fallo(`Las partes suman ${suma} € y el ingreso es de ${redondea(total)} €: tienen que sumar lo mismo`);
  const db = getDb();
  const ids: number[] = [id!];
  db.transaction(() => {
    const [p0, ...resto] = partes;
    actualizarMovimiento(idAmbito(a), id!, { concepto: p0.concepto, importe: p0.importe, cuenta_id: idCuenta(a, p0.banco), fecha: p0.fecha, comentario: p0.comentario });
    for (const x of resto) ids.push(apuntar(a, 'ingreso', { mesId: orig.mes_id, concepto: x.concepto, importe: x.importe, fecha: x.fecha, cuenta: x.banco, comentario: x.comentario }));
  })();
  return {
    ok: true, mes: getNombreMes(orig.mes, orig.anio),
    ingresos: partes.map((x, n) => ({ id: ids[n], concepto: x.concepto, importe: x.importe, cuenta: x.banco, fecha: x.fecha })),
    mensaje: `«${concepto0}» (${redondea(total)} €) dividido en ${partes.length}: ${partes.map(x => `${x.importe} € en ${x.banco}`).join(', ')}`,
  };
}

/** Bloquea o desbloquea meses; solo con la aprobación del usuario (confirmado) */
function bloquearMeses(args: Args, ctx: Contexto, bloquear: boolean) {
  const { lugar, a } = ambitoDe(args, ctx, true);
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
  const upd = getDb().prepare('UPDATE meses SET bloqueado = ?, autobloqueado = 1 WHERE id = ? AND ambito_id = ?');
  const amb = idAmbito(a);
  getDb().transaction(() => { for (const m of cambian) upd.run(bloquear ? 1 : 0, m.id, amb); })();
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
  const { a } = ambitoDe(args, ctx, true);
  const mov = movimientoAbierto(entero(args.id) ?? fallo('Falta el id del movimiento'), a);
  const huchaId = args.hucha != null ? huchaDe(a, args.hucha).id : mov.hucha_id;
  const tipo = args.tipo === 'retirar' ? 'retirar' : args.tipo === 'aportar' ? 'aportar' : mov.importe < 0 ? 'retirar' : 'aportar';
  const abs = 'importe' in args ? importeDe(args.importe) : Math.abs(mov.importe);
  const importe = tipo === 'retirar' ? -abs : abs;
  sinMesManual(args);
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
    updateMovimiento(mov.id, { hucha_id: huchaId, fecha, importe, comentario, cuenta_id: cuentaId }, a);
    if (hecho !== (mov.hecho === 1)) setMovimientoHecho(mov.id, hecho, a);
  })();
  const h = getHucha(huchaId, a)!;
  const actual = getMovimiento(mov.id, a)!;
  const cuentas = getResumenCuentas(a);
  const cuenta = cuentas.find(c => c.id === actual.cuenta_id)?.nombre ?? (actual.hucha_cuenta_id ? cuentas.find(c => c.principal)?.nombre ?? null : null);
  return {
    ok: true, id: mov.id, saldo: redondea(h.saldo),
    movimiento: { hucha: h.nombre, tipo, importe: abs, fecha: actual.fecha, cuenta, hecho: !!actual.hecho, comentario: actual.comentario },
    mensaje: `Movimiento cambiado: ${tipo === 'aportar' ? 'aportación' : 'retirada'} de ${abs} € en «${h.nombre}» (${mesDeLinea(mov.id)})${hecho ? '' : ', pendiente'}. Saldo: ${redondea(h.saldo)} €`,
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

// ── Cuentas, saldos del banco, traspasos, inicio de mes y Plan ────────────

function crearCuentaMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const nombre = texto(args.nombre) ?? fallo('Falta el nombre de la cuenta');
  if (getResumenCuentas(a).some(c => norm(c.nombre) === norm(nombre!))) fallo(`Ya hay una cuenta «${nombre}»`);
  const saldo = Number(args.saldo_inicial);
  if (args.saldo_inicial == null || args.saldo_inicial === '' || !Number.isFinite(saldo)) fallo('Falta el saldo inicial (0 vale)');
  const tipo = (['corriente', 'ahorro', 'tarjeta', 'efectivo', 'inversion'] as const).find(t => t === args.tipo) ?? 'corriente';
  let fecha = fechaSaldoPorDefecto(a);
  if (args.fecha_saldo != null && args.fecha_saldo !== '') {
    fecha = String(args.fecha_saldo);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(fecha))) fallo('Fecha no válida: usa YYYY-MM-DD');
  }
  const id = createCuenta(a, {
    nombre: nombre!, color: '#64748b', tipo, saldo_inicial: redondea(saldo), fecha_saldo: fecha, principal: false,
    suma_en_total: args.suma_en_total !== false,
  });
  return { ok: true, id, cuenta: nombre, tipo, saldo_inicial: redondea(saldo), fecha_saldo: fecha, mensaje: `Cuenta «${nombre}» creada con ${redondea(saldo)} € el ${fecha}` };
}

function guardarSaldoBancoMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const c = cuentaDe(a, args.cuenta);
  const f = String(args.fecha ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f))) fallo('Fecha no válida: usa YYYY-MM-DD');
  const saldo = Number(args.saldo);
  if (args.saldo == null || args.saldo === '' || !Number.isFinite(saldo)) fallo('Falta el saldo del banco');
  guardarSaldoManual(c.id, f, saldo);
  const app = redondea(saldoEnFecha(a, c.id, f));
  return { ok: true, cuenta: c.nombre, fecha: f, saldo_banco: redondea(saldo), saldo_app: app, diferencia: redondea(app - saldo) };
}

interface FilaTraspaso { id: number; fecha: string | null; anio: number; mes: number; bloqueado: number; concepto: string; importe: number; comentario: string | null;
  cuenta_id: number | null; contracuenta_id: number | null; origen: string | null; destino: string | null; enlace_id: number | null }
const SELECT_TRASPASO = `SELECT mv.id, mv.fecha, m.anio, m.mes, m.bloqueado, mv.concepto, mv.importe, mv.comentario, mv.cuenta_id, mv.contracuenta_id,
    o.nombre AS origen, d.nombre AS destino, mv.enlace_id
  FROM movimientos mv JOIN meses m ON m.id = mv.mes_id LEFT JOIN cuentas o ON o.id = mv.cuenta_id LEFT JOIN cuentas d ON d.id = mv.contracuenta_id
  WHERE mv.ambito_id = ? AND mv.tipo = 'traspaso'`;
const traspasoJson = (t: FilaTraspaso) => ({
  id: t.id, fecha: t.fecha, mes: `${t.anio}-${String(t.mes).padStart(2, '0')}`, concepto: t.concepto, importe: redondea(t.importe),
  origen: t.origen, destino: t.destino, comentario: t.comentario, bloqueado: !!t.bloqueado,
});

function buscarTraspasos(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const conds: string[] = [], params: unknown[] = [idAmbito(a)];
  const desde = ym(args.desde), hasta = ym(args.hasta);
  if (desde) { conds.push("printf('%04d-%02d', m.anio, m.mes) >= ?"); params.push(desde); }
  if (hasta) { conds.push("printf('%04d-%02d', m.anio, m.mes) <= ?"); params.push(hasta); }
  if (args.cuenta != null && args.cuenta !== '') { const c = cuentaDe(a, args.cuenta); conds.push('(mv.cuenta_id = ? OR mv.contracuenta_id = ?)'); params.push(c.id, c.id); }
  const t = texto(args.texto);
  const filas = (getDb().prepare(`${SELECT_TRASPASO}${conds.map(c => ` AND ${c}`).join('')} ORDER BY mv.fecha DESC, mv.id DESC LIMIT 1000`).all(...params) as FilaTraspaso[])
    .filter(f => !t || norm(f.concepto).includes(norm(t!)) || norm(f.comentario ?? '').includes(norm(t!)))
    .slice(0, 200);
  return { traspasos: filas.map(traspasoJson) };
}

function traspasoAbierto(a: Ambito, id: number): FilaTraspaso {
  const t = getDb().prepare(`${SELECT_TRASPASO} AND mv.id = ?`).get(idAmbito(a), id) as FilaTraspaso | undefined;
  if (!t) fallo(`No existe ningún traspaso con id ${id} en ${a ? 'Personal' : 'el Hogar'}`);
  if (t!.bloqueado) fallo(`${getNombreMes(t!.mes, t!.anio)} está bloqueado. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
  const enlace = bloqueoEnlace(id);
  if (enlace) fallo(`${enlace}. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
  return t!;
}

function editarTraspaso(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const t = traspasoAbierto(a, entero(args.id) ?? fallo('Falta el id del traspaso'));
  sinMesManual(args);
  const fn = fechaNueva(args);
  const origen = args.origen != null && args.origen !== '' ? cuentaDe(a, args.origen).id : t.cuenta_id;
  const destino = args.destino != null && args.destino !== '' ? cuentaDe(a, args.destino).id : t.contracuenta_id;
  if (origen == null || destino == null) fallo('Un traspaso necesita cuenta de origen y de destino');
  if (origen === destino) fallo('La cuenta de origen y la de destino no pueden ser la misma');
  const cambios = {
    fecha: fn === undefined ? undefined : fn ?? fallo('Un traspaso necesita fecha'),
    importe: 'importe' in args ? importeDe(args.importe) : undefined,
    cuenta_id: origen!, contracuenta_id: destino!,
    concepto: campo(args, 'concepto') ?? undefined,
    comentario: campo(args, 'comentario'),
  };
  try { actualizarMovimiento(idAmbito(a), t.id, cambios); } catch (e) {
    if (e instanceof MesBloqueadoError) fallo(`${e.message}. Pide permiso al usuario para desbloquearlo con desbloquear_meses.`);
    throw e;
  }
  const nuevo = getDb().prepare(`${SELECT_TRASPASO} AND mv.id = ?`).get(idAmbito(a), t.id) as FilaTraspaso;
  return { ok: true, antes: traspasoJson(t), ahora: traspasoJson(nuevo), mensaje: `Traspaso cambiado: ${redondea(nuevo.importe)} € de ${nuevo.origen} a ${nuevo.destino} (${getNombreMes(nuevo.mes, nuevo.anio)})` };
}

function eliminarTraspaso(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const t = traspasoAbierto(a, entero(args.id) ?? fallo('Falta el id del traspaso'));
  borrarMovimiento(idAmbito(a), t.id);
  return { ok: true, mensaje: `Traspaso «${t.concepto}» de ${redondea(t.importe)} € (${t.origen} → ${t.destino}, ${t.fecha ?? 'sin fecha'}) borrado` };
}

function cambiarInicioMesMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const nuevo = validarInicioMes(args.modo === 'dia'
    ? { modo: 'dia', dia: args.dia }
    : { modo: 'nomina', concepto: args.concepto, respaldo: args.respaldo ?? 28 });
  if (!nuevo) fallo(args.modo === 'dia' ? 'Con modo dia, indica dia del 1 al 28' : 'Con modo nomina, indica concepto (texto del cobro) y respaldo (15-31)');
  let desde: string | null = null;
  if (args.recolocar_desde != null && args.recolocar_desde !== '') {
    desde = String(args.recolocar_desde);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || Number.isNaN(Date.parse(desde))) fallo('recolocar_desde no válida: usa YYYY-MM-DD');
  }
  const amb = idAmbito(a);
  const db = getDb();
  const antes = getInicioMes(a);
  // Qué movimientos cambiarían de mes con el inicio nuevo (sin guardar nada)
  const aMover = () => {
    if (!desde) return [];
    const movs = db.prepare(`SELECT mv.id, substr(mv.fecha, 1, 10) AS fecha, m.anio, m.mes, m.bloqueado FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
      WHERE mv.ambito_id = ? AND mv.fecha IS NOT NULL AND substr(mv.fecha, 1, 10) >= ?`).all(amb, desde) as { id: number; fecha: string; anio: number; mes: number; bloqueado: number }[];
    return movs.map(m => ({ ...m, destino: claveMesDeFecha(db, amb, m.fecha, nuevo!) }))
      .filter(m => m.destino !== `${m.anio}-${String(m.mes).padStart(2, '0')}`);
  };
  const mover = aMover();
  const bloqueados = new Set<string>();
  for (const m of mover) {
    if (m.bloqueado) bloqueados.add(getNombreMes(m.mes, m.anio));
    const [an, me] = m.destino.split('-').map(Number);
    const dest = db.prepare('SELECT bloqueado FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(amb, an, me) as { bloqueado: number } | undefined;
    if (dest?.bloqueado) bloqueados.add(getNombreMes(me, an));
  }
  const vista = { ahora: antes, quedaria: nuevo, movimientos_que_cambian_de_mes: mover.length };
  if (args.confirmar !== true) {
    return {
      confirmado: false, ...vista,
      ...(bloqueados.size ? { meses_bloqueados: [...bloqueados] } : {}),
      mensaje: bloqueados.size
        ? `No he cambiado nada. Para recolocar hay que desbloquear antes (con permiso del usuario): ${[...bloqueados].join(', ')}.`
        : 'No he cambiado nada. Enseña el cambio al usuario y, si lo confirma, repite la llamada con confirmar=true.',
    };
  }
  if (bloqueados.size) fallo(`Para recolocar, desbloquea antes con permiso del usuario: ${[...bloqueados].join(', ')}`);
  db.transaction(() => {
    setInicioMes(a, nuevo!);
    const upd = db.prepare('UPDATE movimientos SET mes_id = ? WHERE id = ? AND ambito_id = ?');
    for (const m of mover) upd.run(mesDeFechaAmbito(amb, m.fecha).id, m.id, amb);
  })();
  return { confirmado: true, ...vista, mensaje: `Inicio de mes cambiado${mover.length ? ` y ${mover.length} movimientos pasados a su mes` : ''}.` };
}

function listarPlanMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  return {
    lineas: listarPlan(a).map(l => ({
      id: l.id, clase: l.clase, tipo: l.tipo, concepto: l.concepto, importe: redondea(l.importe), periodicidad: l.periodicidad,
      dia_cobro: l.dia_cobro, fin: l.fin, cuenta: l.cuenta, destino: l.destino, categoria: l.categoria, comentario: l.comentario, al_mes: l.mensual,
    })),
  };
}

function editarLineaPlanMcp(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id de la línea');
  const l = getLineaPlan(a, id!) ?? fallo(`No existe ninguna línea del Plan con id ${id}`);
  const vacio = (v: unknown) => v === null || v === '';
  const c: CambiosPlan = {};
  if ('concepto' in args) c.concepto = String(args.concepto ?? '');
  if ('importe' in args) { const n = Number(args.importe); if (!Number.isFinite(n)) fallo('Importe no válido'); c.importe = n; }
  if ('periodicidad' in args) c.periodicidad = String(args.periodicidad) as CambiosPlan['periodicidad'];
  if ('dia_cobro' in args) c.dia_cobro = vacio(args.dia_cobro) ? null : String(args.dia_cobro);
  if ('fin' in args) c.fin = vacio(args.fin) ? null : String(args.fin);
  if ('cuenta' in args) c.cuenta_id = vacio(args.cuenta) ? null : cuentaDe(a, args.cuenta).id;
  if ('destino' in args) c.contracuenta_id = cuentaDe(a, args.destino).id;
  if ('categoria' in args) {
    const nombre = vacio(args.categoria) ? null : categoriaValida(lugar, ctx.user.id, texto(args.categoria));
    c.categoria_id = nombre == null ? null : idCategoria(a, nombre);
  }
  if ('comentario' in args) c.comentario = vacio(args.comentario) ? null : String(args.comentario);
  if (!Object.keys(c).length) fallo('Indica qué cambiar de la línea');
  const err = validarCambiosPlan(l!, c);
  if (err) fallo(err);
  editarLineaPlan(a, id!, c);
  const ahora = listarPlan(a).find(x => x.id === id)!;
  const json = (x: typeof l) => ({ concepto: x!.concepto, importe: redondea(x!.importe), periodicidad: x!.periodicidad, dia_cobro: x!.dia_cobro, fin: x!.fin, cuenta: x!.cuenta, destino: x!.destino, categoria: x!.categoria });
  return { ok: true, id, antes: json(l), ahora: { ...json(ahora), al_mes: ahora.mensual }, mensaje: `Línea «${ahora.concepto}» del Plan cambiada` };
}

// ── Importar extractos y reglas ───────────────────────────────────────────

/** Los movimientos del extracto: del fichero (CSV o base64) o de la lista ya leída */
async function movimientosDe(args: Args): Promise<{ formato: string; movs: MovimientoExtracto[]; saldos: SaldoDia[] }> {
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
    return { formato: ext.formato, movs: ext.movimientos.slice(0, 3000), saldos: ext.saldos };
  }
  if (!Array.isArray(args.movimientos) || !args.movimientos.length) fallo('Pasa el extracto: «movimientos», «contenido» (CSV) o «contenido_base64»');
  const movs = (args.movimientos as Record<string, unknown>[]).slice(0, 3000).map((m, i) => {
    const f = String(m?.fecha ?? '');
    const imp = Number(m?.importe);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f) || Number.isNaN(Date.parse(f))) fallo(`Movimiento ${i + 1}: fecha no válida (YYYY-MM-DD)`);
    if (!Number.isFinite(imp) || imp === 0) fallo(`Movimiento ${i + 1}: importe no válido`);
    return { fecha: f, concepto: String(m.concepto ?? '').trim().slice(0, 300), detalle: String(m.detalle ?? '').trim().slice(0, 300), importe: redondea(imp) };
  });
  return { formato: 'lista', movs, saldos: [] as SaldoDia[] };
}

/** La cuenta del extracto y lo que propone el asistente para cada movimiento */
async function propuestaExtracto(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const cuenta = cuentaDe(a, args.cuenta);
  const { formato, movs, saldos } = await movimientosDe(args);
  return { lugar, a, cuenta, formato, movs, saldos, ...proponerPorCuenta(a, cuenta.nombre, movs) };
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
      motivo: p?.motivo ?? 'Mes bloqueado', regla: p?.regla_id ?? null, dudosa: !!p?.dudosa,
    };
  });
  return {
    cuenta: cuenta.nombre, formato, inicio_mes: getInicioMes(a),
    meses: meses.map(mi => ({ mes: mi.clave, nombre: getNombreMes(mi.mes, mi.anio), estado: mi.estado, movimientos: mi.movimientos, empieza: mi.desde })),
    resumen, movimientos,
  };
}

async function importarExtracto(args: Args, ctx: Contexto) {
  const { lugar, a, cuenta, movs, saldos, propuestas, claves } = await propuestaExtracto(args, ctx);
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
      recordar: c.recordar === true, mes: claves[i], huella: p.huella,
    });
  });
  if (!lineas.length) fallo('No queda ningún movimiento que importar');
  const r = aplicarPorCuenta(a, cuenta.nombre, lineas, saldos);
  if ('error' in r) fallo(r.error);
  const ok = r as Exclude<typeof r, { error: string }>;
  const partes = [`${ok.creados} apuntados`, `${ok.yaEstaban} ya estaban`, `${ok.ignorados} ignorados`];
  if (ok.juntados) partes.push(`${ok.juntados} traspasos juntados con la otra cuenta`);
  if (ok.saldos) partes.push(`saldo del banco de ${ok.saldos} días guardado`);
  if (ok.mesesCreados.length) partes.push(`meses creados: ${ok.mesesCreados.join(', ')}`);
  if (bloqueados + ok.omitidosBloqueados) partes.push(`${bloqueados + ok.omitidosBloqueados} en meses bloqueados, sin importar`);
  return { ok: true, ...ok, mensaje: `Extracto de ${cuenta.nombre} importado: ${partes.join(', ')}.` };
}

function listarReglasMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, false);
  const filtro = texto(args.texto);
  const reglas = listarReglas(a).filter(r => !filtro || r.texto.includes(claveMovimiento({ concepto: filtro, detalle: '' })));
  return {
    reglas: reglas.map(r => ({
      id: r.id, texto: r.texto, condiciones: describirCondiciones(r) || null, accion: r.accion, concepto: r.concepto, categoria: r.categoria,
      cuenta: r.cuenta, hucha: r.cuenta_tipo === 'ahorro', dudosa: r.accion === 'gasto' && r.categoria_id == null, actualizada: r.updated_at,
    })),
  };
}

function guardarReglaMcp(args: Args, ctx: Contexto) {
  const { lugar, a } = ambitoDe(args, ctx, true);
  const id = entero(args.id);
  const previa = id != null ? getRegla(a, id) ?? fallo(`No hay ninguna regla con id ${id}. Búscala con listar_reglas.`) : null;
  const t = texto(args.texto) ?? previa?.texto ?? fallo('Indica el «texto» del banco');
  const textoRegla = claveMovimiento({ concepto: t!, detalle: texto(args.detalle) ?? '' });
  const accionDada = String(args.accion ?? '');
  const accion = accionDada === 'hucha' || accionDada === 'transferencia' ? 'traspaso' : accionDada;
  const categoria = accion === 'gasto' ? categoriaValida(lugar, ctx.user.id, texto(args.categoria) ?? fallo('Una regla de gasto necesita una categoría')) : null;
  const categoria_id = categoria ? (getDb().prepare("SELECT id FROM categorias WHERE ambito_id = ? AND nombre = ?").get(idAmbito(a), categoria) as { id: number }).id : null;
  const cuenta_id = accion !== 'traspaso' ? null
    : accionDada === 'hucha' ? huchaDe(a, args.hucha ?? fallo('Indica la hucha')).id
      : cuentaDe(a, args.cuenta ?? args.hucha ?? fallo('Indica la otra cuenta')).id;
  const importe = args.importe != null ? Number(args.importe) : null;
  const datos = validarRegla(a, {
    texto: textoRegla, accion, concepto: texto(args.concepto), categoria_id, cuenta_id,
    importe_min: importe ?? args.importe_min, importe_max: importe ?? args.importe_max, dia_min: args.dia_min, dia_max: args.dia_max, sentido: args.sentido,
  });
  if (typeof datos === 'string') fallo(datos);
  const d = datos as Exclude<typeof datos, string>;
  const nuevoId = guardarRegla(a, d, id ?? undefined);
  const cond = describirCondiciones(d);
  return { ok: true, id: nuevoId, mensaje: `Regla ${previa ? 'cambiada' : 'guardada'}: «${d.texto}»${cond ? ` (${cond})` : ''} → ${accionDada}${d.concepto ? ` «${d.concepto}»` : ''}${categoria ? ` (${categoria})` : ''}` };
}

function borrarReglaMcp(args: Args, ctx: Contexto) {
  const { a } = ambitoDe(args, ctx, true);
  const id = entero(args.id) ?? fallo('Falta el id de la regla');
  if (!borrarRegla(a, id!)) fallo(`No hay ninguna regla con id ${id}. Búscala con listar_reglas.`);
  return { ok: true, mensaje: 'Regla olvidada' };
}

// ── JSON-RPC ──────────────────────────────────────────────────────────────

interface Peticion { jsonrpc?: string; id?: string | number | null; method?: string; params?: Args }
type Respuesta = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } };

const INSTRUCCIONES = `FinanceMe es una aplicación de finanzas personales y del hogar organizada por meses.
- ambito «personal» son las finanzas del usuario; «hogar», las compartidas de la casa.
- Solo se pueden apuntar movimientos en meses que ya existan y no estén bloqueados (listar_meses). Para cambiar meses bloqueados, pide permiso al usuario y usa desbloquear_meses; al acabar, vuelve a bloquearlos con bloquear_meses (también con su permiso).
- El ahorro no es un gasto: se aparta en huchas con mover_hucha.
- Importes en euros. Antes de apuntar un gasto, consulta las categorías con listar_categorias.
- Para cambiar o borrar una línea, busca antes su id con resumen_mes, buscar_gastos, buscar_ingresos, buscar_traspasos o movimientos_hucha, y confirma con el usuario antes de borrar.
- Cada gasto, ingreso o movimiento de hucha va en una cuenta (listar_cuentas) y en un mes. El mes no se elige: sale de la fecha y del inicio de mes (cambiar_inicio_mes).
- Para cuadrar con el banco: conciliar_mes, guardar_saldo_banco si falta el saldo del banco de una cuenta, y crear_cuenta si el dinero está en una cuenta que aún no existe. El Plan se consulta con listar_plan y se cambia con editar_linea_plan.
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
        if (e instanceof MesBloqueadoError) return ok({ isError: true, content: [{ type: 'text', text: `${e.message}. Pide permiso al usuario para desbloquearlo con desbloquear_meses, o usa otra fecha.` }] });
        if (e instanceof CategoriaDesconocidaError) return ok({ isError: true, content: [{ type: 'text', text: `${e.message}. Las categorías solo se crean en Categorías (Ajustes).` }] });
        console.error('[mcp]', nombre, e);
        return ok({ isError: true, content: [{ type: 'text', text: 'Error interno al ejecutar la herramienta' }] });
      }
    }
    default:
      return err(-32601, `Método no soportado: ${msg.method}`);
  }
}
