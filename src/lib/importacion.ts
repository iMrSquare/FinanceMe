import crypto from 'node:crypto';
import {
  getDb, getHuchas, getCuentas, getMes, getPersonalMes, idAmbito, idCategoria, insertarMovimiento, miembroDeConcepto, mesDeFechaAmbito, type Ambito,
} from './db';
import { asignarMeses } from './inicioMes';
import { claveMovimiento, conceptoSugerido, textoHuella, type MovimientoExtracto, type SaldoDia } from './extractos';
import { guardarSaldosExtracto } from './saldosBanco';
import { describirCondiciones, encajaSoloPorTexto, guardarRegla as guardarReglaV2, listarReglas, reglaPara, validarRegla, type Regla as ReglaV2 } from './reglas';

/**
 * Asistente de importación de extractos de una cuenta: propone qué hacer con cada movimiento del banco
 * (con lo aprendido y sin repetir lo que ya está) y luego lo aplica. Cada movimiento va al mes que le toca
 * por su fecha (inicio de mes del ámbito); los meses que falten se crean vacíos.
 *
 * Contra duplicados, cada línea importada guarda su huella: hash de la cuenta, la fecha, el importe, el texto del
 * banco y su orden entre las iguales del mismo día. Reimportar el mismo extracto, o uno que se solapa, no crea nada.
 */

export type AccionImport = 'gasto' | 'ingreso' | 'hucha' | 'transferencia' | 'existente' | 'ignorar';
export type TipoExistente = 'gasto' | 'ingreso' | 'movimiento' | 'transferencia';

/** Lo que ya está apuntado y corresponde a la línea del banco */
export interface LineaExistente {
  tipo: TipoExistente; id: number; concepto: string;
  /** Con el signo del banco: negativo si es una salida */
  importe: number; fecha: string | null;
}

export interface Propuesta {
  accion: AccionImport;
  concepto: string;
  categoria: string | null;
  hucha_id: number | null;
  /** Transferencia: la otra cuenta */
  cuenta_id: number | null;
  existente: LineaExistente | null;
  /** La acción viene de una regla aprendida */
  recordado: boolean;
  /** La regla que se aplicó */
  regla_id: number | null;
  /** Hay que mirarla: una regla encaja por el texto pero no por el importe o el día, o la regla está incompleta */
  dudosa: boolean;
  /** Por qué se propone así, en pocas palabras */
  motivo: string;
  /** Huella de la línea del banco */
  huella: string;
}

export interface LineaImport {
  fecha: string; importe: number;
  /** Concepto con el que se apunta (el que haya elegido quien importa) */
  concepto: string;
  /** Texto original del banco: con él se recuerda la decisión y se calcula la huella */
  concepto_banco: string; detalle: string;
  accion: AccionImport; categoria: string | null; hucha_id: number | null;
  cuenta_id: number | null;
  existente: { tipo: TipoExistente; id: number } | null;
  recordar: boolean;
  /** Huella que dio la propuesta; si falta, se calcula de nuevo con el orden de las líneas */
  huella?: string;
  /** Mes (YYYY-MM) que dio la propuesta; solo informativo: el mes sale siempre de la fecha */
  mes?: string;
}

export interface Regla { accion: Exclude<AccionImport, 'existente'>; concepto: string | null; categoria: string | null; hucha_id: number | null; cuenta_id: number | null }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palabras = (s: string) => new Set(norm(s).replace(/[^a-z]+/g, ' ').split(' ').filter(w => w.length >= 4));
const centimos = (n: number) => Math.round(n * 100);
const r2 = (n: number) => Math.round(n * 100) / 100;

// ── Huella ─────────────────────────────────────────────────────────────────

/** Huella de cada movimiento del extracto de una cuenta (en el orden dado) */
export function huellas(cuentaId: number, movs: Pick<MovimientoExtracto, 'fecha' | 'importe' | 'concepto' | 'detalle'>[]): string[] {
  const vistos = new Map<string, number>();
  return movs.map(m => {
    const base = `${cuentaId}|${m.fecha.slice(0, 10)}|${centimos(m.importe)}|${textoHuella(m)}`;
    const n = vistos.get(base) ?? 0;
    vistos.set(base, n + 1);
    return crypto.createHash('sha1').update(`${base}|${n}`).digest('hex').slice(0, 24);
  });
}

type FilaMov = { id: number; tipo: 'gasto' | 'ingreso' | 'traspaso'; concepto: string; importe: number; fecha: string | null;
  cuenta_id: number | null; contracuenta_id: number | null; huella: string | null; huella_contra: string | null; contra_tipo: string | null; realizado: number; origen: string };
const SELECT_FILA = `SELECT mv.id, mv.tipo, mv.concepto, mv.importe, mv.fecha, mv.cuenta_id, mv.contracuenta_id, mv.huella, mv.huella_contra, c.tipo AS contra_tipo, mv.realizado, mv.origen
  FROM movimientos mv LEFT JOIN cuentas c ON c.id = mv.contracuenta_id`;

/** Lo ya apuntado con esa huella (importado antes, desde esta cuenta o desde la otra de un traspaso) */
function porHuella(amb: number, huella: string): FilaMov | undefined {
  return getDb().prepare(`${SELECT_FILA} WHERE mv.ambito_id = ? AND (mv.huella = ? OR mv.huella_contra = ?)`).get(amb, huella, huella) as FilaMov | undefined;
}

/** Cómo se ve lo ya apuntado desde la cuenta del extracto */
function comoExistente(f: FilaMov, origenId: number): LineaExistente {
  const fecha = f.fecha?.slice(0, 10) ?? null;
  if (f.tipo === 'gasto') return { tipo: 'gasto', id: f.id, concepto: f.concepto, importe: -f.importe, fecha };
  if (f.tipo === 'ingreso') return { tipo: 'ingreso', id: f.id, concepto: f.concepto, importe: f.importe, fecha };
  const sale = f.cuenta_id === origenId;
  return { tipo: f.contra_tipo === 'ahorro' ? 'movimiento' : 'transferencia', id: f.id, concepto: f.concepto, importe: sale ? -f.importe : f.importe, fecha };
}

/**
 * Lo que ya está apuntado sin huella (de antes de la huella, o apuntado a mano) y es esta línea del banco:
 * de la misma cuenta, el mismo día y el mismo importe. Un traspaso entre cuentas propias vale con hasta 3 días
 * de diferencia (cada banco lo fecha a su manera). Cada línea apuntada se usa una sola vez.
 */
function sinHuella(amb: number, origenId: number, m: Pick<MovimientoExtracto, 'fecha' | 'importe'>, usados: Set<number>): FilaMov | undefined {
  const sale = m.importe < 0 ? 1 : 0;
  const filas = getDb().prepare(`${SELECT_FILA}
    WHERE mv.ambito_id = ? AND ROUND(ABS(mv.importe), 2) = ? AND mv.fecha IS NOT NULL
      AND substr(mv.fecha, 1, 10) BETWEEN date(?, '-3 days') AND date(?, '+3 days')
      AND (
        (mv.tipo = 'gasto' AND ? = 1 AND mv.cuenta_id = ? AND mv.huella IS NULL) OR
        (mv.tipo = 'ingreso' AND ? = 0 AND mv.cuenta_id = ? AND mv.huella IS NULL) OR
        (mv.tipo = 'traspaso' AND ((? = 1 AND mv.cuenta_id = ?) OR (? = 0 AND mv.contracuenta_id = ?)) AND (mv.huella IS NULL OR mv.huella_contra IS NULL))
      )
    ORDER BY ABS(julianday(substr(mv.fecha, 1, 10)) - julianday(?)), mv.id`)
    .all(amb, Math.abs(r2(m.importe)), m.fecha, m.fecha, sale, origenId, sale, origenId, sale, origenId, sale, origenId, m.fecha) as FilaMov[];
  return filas.find(f => !usados.has(f.id) && (f.tipo === 'traspaso' || f.fecha?.slice(0, 10) === m.fecha.slice(0, 10)));
}

/**
 * Línea pendiente del Previsto (de «Rellenar con el Previsto») que es este movimiento del banco: del mismo mes,
 * de la misma cuenta y en el mismo sentido, y con su concepto en el texto del banco (el importe puede ser otro)
 * o con el mismo importe y hasta 5 días de diferencia. Gana la de concepto más largo y luego la de importe más cercano.
 */
function previstoPendiente(amb: number, origenId: number, mesId: number | null, m: MovimientoExtracto, usados: Set<number>): FilaMov | undefined {
  if (mesId == null) return undefined;
  const sale = m.importe < 0 ? 1 : 0;
  const filas = (getDb().prepare(`${SELECT_FILA}
    WHERE mv.ambito_id = ? AND mv.mes_id = ? AND mv.realizado = 0 AND mv.origen = 'previsto' AND mv.enlace_id IS NULL AND mv.huella IS NULL
      AND ((mv.tipo = 'gasto' AND ? = 1 AND mv.cuenta_id = ?) OR (mv.tipo = 'ingreso' AND ? = 0 AND mv.cuenta_id = ?)
        OR (mv.tipo = 'traspaso' AND ((? = 1 AND mv.cuenta_id = ?) OR (? = 0 AND mv.contracuenta_id = ?))))`)
    .all(amb, mesId, sale, origenId, sale, origenId, sale, origenId, sale, origenId) as FilaMov[]).filter(f => !usados.has(f.id));
  const texto = ` ${norm(`${m.concepto} ${m.detalle}`).replace(/[^a-z0-9]+/g, ' ')} `;
  const nombre = (f: FilaMov) => {
    const n = norm(f.concepto).replace(/[^a-z0-9]+/g, ' ').trim();
    return n.length >= 3 && texto.includes(` ${n} `) ? n.length : 0;
  };
  const dif = (f: FilaMov) => Math.abs(Math.abs(f.importe) - Math.abs(m.importe));
  const dias = (f: FilaMov) => f.fecha ? Math.abs(Date.parse(f.fecha.slice(0, 10)) - Date.parse(m.fecha.slice(0, 10))) / 86400000 : 99;
  return filas
    .filter(f => nombre(f) > 0 || (dif(f) < 0.005 && dias(f) <= 5))
    .sort((x, y) => nombre(y) - nombre(x) || dif(x) - dif(y) || dias(x) - dias(y))[0];
}

/** Completa la línea pendiente del Previsto con lo que dice el banco: su fecha, su importe y la huella */
function completarPrevisto(f: FilaMov, amb: number, fecha: string, importe: number, huella: string): void {
  getDb().prepare("UPDATE movimientos SET realizado = 1, fecha = ?, importe = ?, huella = ?, mes_id = ? WHERE id = ?")
    .run(fecha, Math.abs(r2(importe)), huella, mesDeFechaAmbito(amb, fecha).id, f.id);
}

/**
 * La otra cara de un traspaso ya importada desde la otra cuenta como gasto o ingreso (cuando allí no se supo que era
 * un traspaso): en la otra cuenta, del mismo importe, en sentido contrario y con hasta 3 días de diferencia.
 */
function parejaTraspaso(amb: number, origenId: number, otraId: number, m: Pick<MovimientoExtracto, 'fecha' | 'importe'>, usados: Set<number>): FilaMov | undefined {
  // Si sale de la cuenta del extracto, en la otra entró: un ingreso; y al revés
  const tipo = m.importe < 0 ? 'ingreso' : 'gasto';
  const filas = getDb().prepare(`${SELECT_FILA}
    WHERE mv.ambito_id = ? AND mv.tipo = ? AND mv.cuenta_id = ? AND mv.enlace_id IS NULL AND mv.realizado = 1 AND ROUND(ABS(mv.importe), 2) = ? AND mv.fecha IS NOT NULL
      AND substr(mv.fecha, 1, 10) BETWEEN date(?, '-3 days') AND date(?, '+3 days')
    ORDER BY ABS(julianday(substr(mv.fecha, 1, 10)) - julianday(?)), mv.id`)
    .all(amb, tipo, otraId, Math.abs(r2(m.importe)), m.fecha, m.fecha, m.fecha) as FilaMov[];
  return filas.find(f => !usados.has(f.id));
}

/** Convierte el gasto o ingreso de la otra cuenta en el traspaso entre las dos (una sola línea) */
function juntarTraspaso(f: FilaMov, origenId: number, sale: boolean, huella: string): void {
  const otra = f.cuenta_id!;
  getDb().prepare(`UPDATE movimientos SET tipo = 'traspaso', importe = ?, cuenta_id = ?, contracuenta_id = ?, categoria_id = NULL, miembro_id = NULL, huella_contra = ?
    WHERE id = ?`).run(Math.abs(f.importe), sale ? origenId : otra, sale ? otra : origenId, huella, f.id);
}

// ── Reglas aprendidas ──────────────────────────────────────────────────────

/**
 * Lo que recuerda el asistente con «Recordar»: una regla de solo texto (las condiciones se ponen en Reglas).
 * Un paso a una hucha o una transferencia se guarda como traspaso hacia la otra cuenta (una hucha es una cuenta).
 */
export function recordarRegla(a: Ambito, clave: string, r: Regla): number {
  const accion = r.accion === 'hucha' || r.accion === 'transferencia' ? 'traspaso' : r.accion;
  const datos = validarRegla(a, {
    texto: clave, accion, concepto: r.concepto, categoria_id: r.accion === 'gasto' ? idCategoriaExistente(a, r.categoria) : null,
    cuenta_id: r.accion === 'hucha' ? r.hucha_id : r.accion === 'transferencia' ? r.cuenta_id : null,
  });
  if (typeof datos === 'string') throw new Error(datos);
  return guardarReglaV2(a, datos);
}

/** Id de una categoría de gasto del ámbito por su nombre, sin crearla */
function idCategoriaExistente(a: Ambito, nombre: string | null): number | null {
  if (!nombre) return null;
  const f = getDb().prepare("SELECT id FROM categorias WHERE ambito_id = ? AND lower(nombre) = lower(?)").get(idAmbito(a), nombre) as { id: number } | undefined;
  return f?.id ?? null;
}

/** Categoría con la que se apuntó por última vez un gasto con el mismo concepto */
function categoriaAnterior(a: Ambito, concepto: string): string | null {
  const fila = getDb().prepare(`SELECT c.nombre AS categoria FROM movimientos mv JOIN categorias c ON c.id = mv.categoria_id
    WHERE mv.ambito_id = ? AND mv.tipo = 'gasto' AND lower(mv.concepto) = lower(?) ORDER BY mv.mes_id DESC, mv.id DESC LIMIT 1`).get(idAmbito(a), concepto) as { categoria: string } | undefined;
  return fila?.categoria ?? null;
}

// ── Propuesta ──────────────────────────────────────────────────────────────

/** Cuentas del ámbito y la del extracto, por su nombre */
function cuentasDe(a: Ambito, banco: string) {
  const cuentas = getCuentas(a).map(c => ({ id: c.id, nombre: c.nombre, alias: c.alias ?? null }));
  const origen = cuentas.find(c => c.nombre.toLowerCase() === banco.toLowerCase()) ?? null;
  return { cuentas, origen };
}

type CuentaOpc = { id: number; nombre: string; alias?: string | null };

/** La otra cuenta propia que nombra el texto del movimiento, por su nombre o uno de sus alias (no la del extracto) */
function cuentaDelTexto(m: MovimientoExtracto, cuentas: CuentaOpc[], origenId: number | null): number | null {
  const texto = ` ${norm(`${m.concepto} ${m.detalle}`).replace(/[^a-z0-9]+/g, ' ')} `;
  // Lo largo que es el nombre más largo que aparece: así gana «Revolut Conjunta» sobre «Revolut»
  const nombra = (c: CuentaOpc) => Math.max(0, ...[c.nombre, ...(c.alias ?? '').split(',')].map(x => {
    const n = norm(x).replace(/[^a-z0-9]+/g, ' ').trim();
    return n.length >= 3 && texto.includes(` ${n} `) ? n.length : 0;
  }));
  const c = cuentas.filter(c => c.id !== origenId && nombra(c) > 0).sort((x, y) => nombra(y) - nombra(x))[0];
  return c?.id ?? null;
}

/**
 * Si el movimiento parece un paso a (o desde) una cuenta de ahorro, y qué hucha nombra:
 * la que tenga más palabras de su nombre en el texto.
 */
function ahorroDelTexto(m: MovimientoExtracto, huchas: { id: number; nombre: string }[]): { ahorro: boolean; huchaId: number | null } {
  if (!/\b(ahorro|hucha)/i.test(`${m.concepto} ${m.detalle}`)) return { ahorro: false, huchaId: null };
  const texto = norm(`${m.concepto} ${m.detalle}`);
  const enTexto = (h: { nombre: string }) => {
    const ws = [...palabras(h.nombre)];
    return ws.length && ws.every(w => texto.includes(w)) ? ws.length : 0;
  };
  const h = [...huchas].sort((x, y) => enTexto(y) - enTexto(x)).find(h => enTexto(h) > 0);
  return { ahorro: true, huchaId: h?.id ?? null };
}

interface Contexto { reglas: ReglaV2[]; cuentas: CuentaOpc[]; origenId: number; huchas: { id: number; nombre: string; cuenta_id?: number | null }[] }

/** Qué hacer con un movimiento nuevo (que no está apuntado) */
function clasificar(a: Ambito, m: MovimientoExtracto, ctx: Contexto): Omit<Propuesta, 'existente' | 'huella'> {
  const porDefecto = m.importe < 0 ? 'gasto' : 'ingreso';
  const regla = reglaPara(ctx.reglas, m);
  const dudosaPorTexto = !regla && encajaSoloPorTexto(ctx.reglas, m);
  if (regla) {
    const otra = regla.accion === 'traspaso' ? regla.cuenta_id : null;
    const hucha = otra != null ? ctx.huchas.find(h => h.id === otra || h.cuenta_id === otra) ?? null : null;
    const otraOk = otra != null && otra !== ctx.origenId && ctx.cuentas.some(c => c.id === otra);
    const accion: AccionImport = regla.accion === 'traspaso' ? (hucha ? 'hucha' : otraOk ? 'transferencia' : porDefecto) : regla.accion;
    // Una regla de gasto sin categoría (de antes de que fuera obligatoria) se aplica, pero hay que mirarla
    const incompleta = (regla.accion === 'gasto' && regla.categoria_id == null) || (regla.accion === 'traspaso' && !hucha && !otraOk);
    return {
      accion, concepto: regla.concepto || conceptoSugerido(m), categoria: regla.categoria,
      hucha_id: accion === 'hucha' ? hucha!.id : null, cuenta_id: accion === 'transferencia' ? otra : null,
      recordado: true, regla_id: regla.id, dudosa: incompleta,
      motivo: `Regla «${regla.texto}»${describirCondiciones(regla) ? ` (${describirCondiciones(regla)})` : ''}${incompleta ? ': le falta la categoría o la cuenta' : ''}`,
    };
  }
  const base = { recordado: false, regla_id: null, dudosa: dudosaPorTexto };
  const concepto = conceptoSugerido(m);
  const motivoTexto = dudosaPorTexto ? 'Hay una regla con este texto, pero no encaja el importe o el día' : '';
  // Nombra otra cuenta propia: si es la de una hucha, es una aportación o retirada de esa hucha;
  // si no, una transferencia entre cuentas (no es gasto ni ingreso)
  const otra = cuentaDelTexto(m, ctx.cuentas, ctx.origenId);
  if (otra != null) {
    const h = ctx.huchas.find(x => x.cuenta_id === otra || x.id === otra);
    const nombre = ctx.cuentas.find(c => c.id === otra)?.nombre ?? '';
    if (h) return { ...base, accion: 'hucha', concepto, categoria: null, hucha_id: h.id, cuenta_id: null, motivo: motivoTexto || `Nombra la hucha ${nombre}` };
    return { ...base, accion: 'transferencia', concepto, categoria: null, hucha_id: null, cuenta_id: otra, motivo: motivoTexto || `Nombra la cuenta ${nombre}` };
  }
  // Pasos a una cuenta de ahorro: a la hucha cuyo nombre aparezca, o a la primera
  const ah = ahorroDelTexto(m, ctx.huchas);
  if (ctx.huchas.length && ah.ahorro) {
    const h = ctx.huchas.find(x => x.id === ah.huchaId) ?? ctx.huchas[0];
    return { ...base, accion: 'hucha', concepto, categoria: null, hucha_id: h.id, cuenta_id: null, motivo: motivoTexto || 'Habla de ahorro' };
  }
  const categoria = m.importe < 0 ? categoriaAnterior(a, concepto) : null;
  return { ...base, accion: porDefecto, concepto, categoria, hucha_id: null, cuenta_id: null,
    motivo: motivoTexto || (categoria ? 'Como la última vez' : 'Nuevo') };
}

export type EstadoMesImport = 'abierto' | 'nuevo' | 'bloqueado';
export interface MesImport {
  clave: string; anio: number; mes: number; estado: EstadoMesImport; movimientos: number;
  /** Fecha en que empieza, si no es el día 1 */
  desde: string | null;
}

/** Si el mes (YYYY-MM) del ámbito existe y si está bloqueado (también por el bloqueo automático de los meses pasados) */
function estadoMes(a: Ambito, clave: string): EstadoMesImport {
  const [anio, mes] = clave.split('-').map(Number);
  const m = a ? getPersonalMes(a.userId, mes, anio) : getMes(mes, anio);
  return !m ? 'nuevo' : m.bloqueado ? 'bloqueado' : 'abierto';
}

/**
 * Propuesta para cada movimiento del extracto de una cuenta. Los de meses bloqueados quedan en null (no se importan).
 * `claves` es el mes (YYYY-MM) de cada movimiento.
 */
export function proponerPorCuenta(a: Ambito, banco: string, movs: MovimientoExtracto[]): { propuestas: (Propuesta | null)[]; meses: MesImport[]; claves: string[] } {
  const amb = idAmbito(a);
  const { cuentas, origen } = cuentasDe(a, banco);
  if (!origen) throw new Error(`No existe la cuenta «${banco}»`);
  const { claves, inicios } = asignarMeses(a, movs);
  const cuenta = new Map<string, number>();
  for (const k of claves) cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
  const meses: MesImport[] = [...cuenta.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([clave, n]) => ({
    clave, anio: Number(clave.slice(0, 4)), mes: Number(clave.slice(5, 7)), estado: estadoMes(a, clave), movimientos: n, desde: inicios[clave] ?? null,
  }));
  const bloqueados = new Set(meses.filter(m => m.estado === 'bloqueado').map(m => m.clave));
  const mesIds = new Map((getDb().prepare('SELECT id, anio, mes FROM meses WHERE ambito_id = ?').all(amb) as { id: number; anio: number; mes: number }[])
    .map(x => [`${x.anio}-${String(x.mes).padStart(2, '0')}`, x.id]));
  const ctx: Contexto = { reglas: listarReglas(a), cuentas, origenId: origen.id, huchas: getHuchas(a) };
  const hs = huellas(origen.id, movs);
  const usados = new Set<number>();
  const propuestas = movs.map((m, i): Propuesta | null => {
    if (bloqueados.has(claves[i])) return null;
    const ya = porHuella(amb, hs[i]) ?? sinHuella(amb, origen.id, m, usados);
    if (ya) {
      usados.add(ya.id);
      return { accion: 'existente', concepto: ya.concepto, categoria: null, hucha_id: null, cuenta_id: null, existente: comoExistente(ya, origen.id),
        recordado: false, regla_id: null, dudosa: false, huella: hs[i],
        // Lo pendiente sin huella se completa al importar (ver aplicarPorCuenta)
        motivo: ya.realizado || ya.huella ? 'Ya estaba' : ya.origen === 'previsto' ? `Completa el previsto «${ya.concepto}»` : 'Completa lo pendiente' };
    }
    const prev = previstoPendiente(amb, origen.id, mesIds.get(claves[i]) ?? null, m, usados);
    if (prev) {
      usados.add(prev.id);
      const plan = Math.abs(prev.importe);
      const igual = Math.abs(plan - Math.abs(m.importe)) < 0.005;
      return { accion: 'existente', concepto: prev.concepto, categoria: null, hucha_id: null, cuenta_id: null, existente: comoExistente(prev, origen.id),
        recordado: false, regla_id: null, dudosa: false, huella: hs[i],
        motivo: `Completa el previsto «${prev.concepto}»${igual ? '' : ` (${r2(plan)} € en el plan)`}` };
    }
    const p = clasificar(a, m, ctx);
    if (p.accion === 'transferencia' && p.cuenta_id != null) {
      const par = parejaTraspaso(amb, origen.id, p.cuenta_id, m, usados);
      if (par) {
        usados.add(par.id);
        return { ...p, accion: 'existente', concepto: par.concepto, existente: { ...comoExistente(par, origen.id), tipo: 'transferencia' },
          motivo: `Ya estaba en ${ctx.cuentas.find(c => c.id === p.cuenta_id)?.nombre ?? 'la otra cuenta'}: se junta en un traspaso`, huella: hs[i] };
      }
    }
    return { ...p, existente: null, huella: hs[i] };
  });
  return { propuestas, meses, claves };
}

// ── Aplicar ────────────────────────────────────────────────────────────────

/** Si la regla que encaja con la línea ya hace lo que se ha decidido (no hace falta recordar nada) */
function reglaDiceLoMismo(reglas: ReglaV2[], m: MovimientoExtracto, l: LineaImport): boolean {
  const r = reglaPara(reglas, m);
  if (!r) return false;
  if (l.accion === 'hucha' || l.accion === 'transferencia') return r.accion === 'traspaso' && r.cuenta_id === (l.accion === 'hucha' ? l.hucha_id : l.cuenta_id);
  if (r.accion !== l.accion) return false;
  return l.accion !== 'gasto' || (r.categoria ?? '').toLowerCase() === (l.categoria ?? '').toLowerCase();
}

export interface ResultadoImportCuenta {
  creados: number;
  /** Ya estaban apuntadas (misma huella, o lo mismo apuntado antes sin huella) */
  yaEstaban: number;
  ignorados: number;
  mesesCreados: string[];
  omitidosBloqueados: number;
  /** Traspasos cuya otra cara ya estaba como gasto o ingreso: se juntaron en una sola línea */
  juntados: number;
  /** Saldos del banco (uno por día) que traía el extracto y se han guardado */
  saldos: number;
  /** Líneas pendientes del Previsto que se han completado con el banco */
  completados: number;
}

/**
 * Aplica lo revisado en el asistente de una cuenta, todo o nada. Cada línea va al mes de su fecha
 * (los que falten se crean vacíos); las de meses bloqueados se saltan.
 */
export function aplicarPorCuenta(a: Ambito, banco: string, lineas: LineaImport[], saldos: SaldoDia[] = []): ResultadoImportCuenta | { error: string } {
  const db = getDb();
  const amb = idAmbito(a);
  const { cuentas, origen } = cuentasDe(a, banco);
  if (!origen) return { error: `No existe la cuenta «${banco}»` };
  for (const l of lineas) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.fecha) || !Number.isFinite(l.importe)) return { error: `«${l.concepto}» no tiene una fecha o un importe válidos` };
  }
  const huchas = new Set(getHuchas(a).map(h => h.id));
  const r: ResultadoImportCuenta = { creados: 0, yaEstaban: 0, ignorados: 0, mesesCreados: [], omitidosBloqueados: 0, juntados: 0, saldos: 0, completados: 0 };
  const hs = huellas(origen.id, lineas.map(l => ({ fecha: l.fecha, importe: l.importe, concepto: l.concepto_banco, detalle: l.detalle })));
  const mesesAntes = new Set((db.prepare('SELECT anio, mes FROM meses WHERE ambito_id = ?').all(amb) as { anio: number; mes: number }[])
    .map(m => `${m.anio}-${String(m.mes).padStart(2, '0')}`));

  const reglas = listarReglas(a);
  try {
    db.transaction(() => {
      const usados = new Set<number>();
      lineas.forEach((l, i) => {
        if (l.accion === 'ignorar') { r.ignorados++; return; }
        const huella = l.huella || hs[i];
        const delBanco = { fecha: l.fecha, importe: l.importe, concepto: l.concepto_banco, detalle: l.detalle };
        const concepto = (l.concepto || '').trim().slice(0, 120) || conceptoSugerido(delBanco);
        const imp = r2(l.importe);

        // Ya está apuntado: solo se le pone la huella (o la de la otra cuenta, si es un traspaso importado desde allí)
        const elegido = l.accion === 'existente' && l.existente
          ? db.prepare(`${SELECT_FILA} WHERE mv.id = ? AND mv.ambito_id = ?`).get(l.existente.id, amb) as FilaMov | undefined
          : undefined;
        const ya = porHuella(amb, huella) ?? elegido ?? sinHuella(amb, origen.id, delBanco, usados);
        if (ya) {
          usados.add(ya.id);
          // Pendiente del Previsto: pasa a hecha con la fecha y el importe del banco
          if (!ya.realizado && !ya.huella) {
            if (mesDeFechaAmbito(amb, l.fecha).bloqueado) { r.omitidosBloqueados++; return; }
            completarPrevisto(ya, amb, l.fecha, imp, huella);
            r.yaEstaban++;
            r.completados++;
            return;
          }
          // La otra cara de un traspaso, apuntada en la otra cuenta como gasto o ingreso: pasa a ser el traspaso
          if (ya.tipo !== 'traspaso' && ya.cuenta_id != null && ya.cuenta_id !== origen.id) {
            juntarTraspaso(ya, origen.id, imp < 0, huella);
            r.yaEstaban++;
            r.juntados++;
            return;
          }
          if (ya.huella !== huella && ya.huella_contra !== huella) {
            if (!ya.huella) db.prepare('UPDATE movimientos SET huella = ? WHERE id = ?').run(huella, ya.id);
            else if (ya.tipo === 'traspaso' && !ya.huella_contra) db.prepare('UPDATE movimientos SET huella_contra = ? WHERE id = ?').run(huella, ya.id);
          }
          r.yaEstaban++;
          return;
        }
        if (l.accion === 'existente') throw new Error(`La línea de «${concepto}» ya no está apuntada`);

        const mes = mesDeFechaAmbito(amb, l.fecha);
        if (mes.bloqueado) { r.omitidosBloqueados++; return; }
        if (l.accion === 'hucha' && (l.hucha_id == null || !huchas.has(l.hucha_id))) throw new Error(`Elige la hucha de «${concepto}»`);
        if (l.accion === 'transferencia' && (l.cuenta_id == null || l.cuenta_id === origen.id || !cuentas.some(c => c.id === l.cuenta_id))) {
          throw new Error(`Elige la otra cuenta de «${concepto}»`);
        }

        const comun = { mes_id: mes.id, fecha: l.fecha, concepto, realizado: true, origen: 'importado', huella };
        switch (l.accion) {
          case 'gasto':
            insertarMovimiento(amb, { ...comun, tipo: 'gasto', importe: -imp, cuenta_id: origen.id, categoria_id: idCategoria(a, l.categoria) });
            break;
          case 'ingreso':
            insertarMovimiento(amb, { ...comun, tipo: 'ingreso', importe: imp, cuenta_id: origen.id, miembro_id: a ? null : miembroDeConcepto(amb, concepto) });
            break;
          case 'hucha':
          case 'transferencia': {
            // El dinero sale de (o entra en) la cuenta del extracto
            const otra = l.accion === 'hucha' ? l.hucha_id! : l.cuenta_id!;
            const sale = imp < 0;
            insertarMovimiento(amb, { ...comun, tipo: 'traspaso', importe: Math.abs(imp), cuenta_id: sale ? origen.id : otra, contracuenta_id: sale ? otra : origen.id });
            break;
          }
          default: throw new Error('Acción desconocida');
        }
        r.creados++;
        const clave = `${mes.anio}-${String(mes.mes).padStart(2, '0')}`;
        if (!mesesAntes.has(clave) && !r.mesesCreados.includes(clave)) r.mesesCreados.push(clave);

        // Una regla de gasto necesita categoría: sin ella, no se recuerda. Tampoco si ya hay una regla que dice lo mismo
        if (l.recordar && !(l.accion === 'gasto' && !l.categoria) && !reglaDiceLoMismo(reglas, delBanco, l)) {
          recordarRegla(a, claveMovimiento(delBanco), {
            accion: l.accion,
            concepto: l.accion === 'hucha' ? null : concepto,
            categoria: l.accion === 'gasto' ? l.categoria : null,
            hucha_id: l.accion === 'hucha' ? l.hucha_id : null,
            cuenta_id: l.accion === 'transferencia' ? l.cuenta_id : null,
          });
        }
      });
      r.saldos = guardarSaldosExtracto(origen.id, saldos);
    })();
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo importar' };
  }
  r.mesesCreados.sort();
  return r;
}
