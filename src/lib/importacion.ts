import {
  getDb, getHuchas, getMovimientosMes, getGastos, getIngresos,
  getPersonalGastosMes, getPersonalIngresosMes, getCuentas, getMes, getPersonalMes, getOrCreateMes, applyFijosToMes,
  mesDelAmbito, isMesBloqueado, idAmbito, idCategoria, createGasto, createIngreso, createPersonalGastoMes, createPersonalIngresoMes,
  createMovimiento, getMovimiento, updateMovimiento, insertarMovimiento, actualizarMovimiento, type Ambito,
} from './db';
import { crearMesPersonalConPrevisto } from './mesesPersonal';
import { asignarMeses } from './inicioMes';
import { claveMovimiento, conceptoSugerido, type MovimientoExtracto } from './extractos';

/**
 * Asistente de importación de extractos: propone qué hacer con cada movimiento del banco
 * (cruzándolo con lo que ya hay en el Mes y con lo aprendido) y luego lo aplica.
 */

export type AccionImport = 'gasto' | 'ingreso' | 'hucha' | 'transferencia' | 'existente' | 'ignorar';
export type TipoExistente = 'gasto' | 'prestamo' | 'ingreso' | 'movimiento' | 'transferencia';

export interface LineaExistente {
  tipo: TipoExistente; id: number; concepto: string;
  /** Con el signo del banco: negativo si es una salida */
  importe: number; fecha: string | null;
  /** Ya marcada como cobrada/hecha (o sin estado, como los ingresos) */
  hecho: boolean;
}

export interface Propuesta {
  accion: AccionImport;
  concepto: string;
  categoria: string | null;
  hucha_id: number | null;
  /** Transferencia: la otra cuenta (Personal) */
  cuenta_id: number | null;
  existente: LineaExistente | null;
  /** La acción viene de una regla aprendida */
  recordado: boolean;
}

export interface LineaImport {
  fecha: string; importe: number;
  /** Concepto con el que se apunta en el Mes (el que haya elegido quien importa) */
  concepto: string;
  /** Texto original del banco: con él se recuerda la decisión */
  concepto_banco: string; detalle: string;
  accion: AccionImport; categoria: string | null; hucha_id: number | null;
  cuenta_id: number | null;
  existente: { tipo: TipoExistente; id: number } | null;
  recordar: boolean;
  /** Mes (YYYY-MM) al que va: el de su fecha o, si el mes empieza al cobrar la nómina, el siguiente */
  mes?: string;
}

export interface Regla { accion: Exclude<AccionImport, 'existente'>; concepto: string | null; categoria: string | null; hucha_id: number | null; cuenta_id: number | null }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palabras = (s: string) => new Set(norm(s).replace(/[^a-z]+/g, ' ').split(' ').filter(w => w.length >= 4));
const VACIAS = new Set(['pago', 'tarjeta', 'compra', 'comercio', 'recibo', 'transferencia', 'recibida', 'realizada', 'adeudo', 'directo', 'sepa', 'cargo', 'abono', 'traspaso']);
const centimos = (n: number) => Math.round(n * 100);

// Las reglas se guardan en la tabla `reglas` del modelo único: un paso a una hucha o una transferencia es un traspaso
// hacia la otra cuenta (una hucha es una cuenta de ahorro). Aquí se les da la forma del asistente.
type FilaRegla = { clave: string; accion: string; concepto: string | null; categoria: string | null; cuenta_id: number | null; cuenta_tipo: string | null; updated_at: string | null };
const SELECT_REGLAS = `SELECT r.clave, r.accion, r.concepto, c.nombre AS categoria, r.cuenta_id, cu.tipo AS cuenta_tipo, r.updated_at
  FROM reglas r LEFT JOIN categorias c ON c.id = r.categoria_id LEFT JOIN cuentas cu ON cu.id = r.cuenta_id WHERE r.ambito_id = ?`;
function aRegla(f: FilaRegla): Regla & { clave: string; updated_at: string | null } {
  const hucha = f.accion === 'traspaso' && f.cuenta_tipo === 'ahorro';
  const accion = (f.accion === 'traspaso' ? (hucha ? 'hucha' : 'transferencia') : f.accion) as Regla['accion'];
  return { clave: f.clave, accion, concepto: f.concepto, categoria: f.categoria, hucha_id: hucha ? f.cuenta_id : null,
    cuenta_id: hucha ? null : f.cuenta_id, updated_at: f.updated_at };
}

function getReglas(a: Ambito): Map<string, Regla> {
  const filas = getDb().prepare(SELECT_REGLAS).all(idAmbito(a)) as FilaRegla[];
  return new Map(filas.map(f => [f.clave, aRegla(f)]));
}

/** Las reglas aprendidas al importar, con su clave (el texto del banco normalizado) */
export function listarReglas(a: Ambito): (Regla & { clave: string; updated_at: string | null })[] {
  return (getDb().prepare(`${SELECT_REGLAS} ORDER BY r.clave`).all(idAmbito(a)) as FilaRegla[]).map(aRegla);
}

/** Olvida una regla; false si no existía */
export function borrarRegla(a: Ambito, clave: string): boolean {
  return getDb().prepare('DELETE FROM reglas WHERE ambito_id = ? AND clave = ?').run(idAmbito(a), clave).changes > 0;
}

export function guardarRegla(a: Ambito, clave: string, r: Regla): void {
  const traspaso = r.accion === 'hucha' || r.accion === 'transferencia';
  getDb().prepare(`INSERT INTO reglas (ambito_id, clave, accion, concepto, categoria_id, cuenta_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(ambito_id, clave) DO UPDATE SET accion = excluded.accion, concepto = excluded.concepto, categoria_id = excluded.categoria_id,
      cuenta_id = excluded.cuenta_id, updated_at = excluded.updated_at`)
    .run(idAmbito(a), clave, traspaso ? 'traspaso' : r.accion, r.concepto, idCategoria(a, r.categoria),
      r.accion === 'hucha' ? r.hucha_id : r.accion === 'transferencia' ? r.cuenta_id : null);
}

/** Categoría con la que se apuntó por última vez un gasto con el mismo concepto */
function categoriaAnterior(a: Ambito, concepto: string): string | null {
  const fila = getDb().prepare(`SELECT c.nombre AS categoria FROM movimientos mv JOIN categorias c ON c.id = mv.categoria_id
    WHERE mv.ambito_id = ? AND mv.tipo = 'gasto' AND lower(mv.concepto) = lower(?) ORDER BY mv.mes_id DESC, mv.id DESC LIMIT 1`).get(idAmbito(a), concepto) as { categoria: string } | undefined;
  return fila?.categoria ?? null;
}

/** Cuentas del ámbito y la del extracto, por su nombre */
function cuentasDe(a: Ambito, banco: string | null) {
  const cuentas = getCuentas(a).map(c => ({ id: c.id, nombre: c.nombre }));
  const origen = banco ? cuentas.find(c => c.nombre.toLowerCase() === banco.toLowerCase()) ?? null : null;
  return { cuentas, origen };
}

/** Todo lo que ya hay apuntado en el Mes, con el signo con el que aparecería en el banco */
function lineasDelMes(mesId: number | null, a: Ambito, origenId: number | null = null): LineaExistente[] {
  if (mesId == null) return [];
  const m = mesDelAmbito(mesId, a)!;
  const out: LineaExistente[] = [];
  if (a) {
    for (const g of getPersonalGastosMes(a.userId, m.anio, m.mes)) out.push({ tipo: 'gasto', id: g.id, concepto: g.concepto, importe: -g.importe, fecha: g.fecha, hecho: !!g.cobrado });
    for (const i of getPersonalIngresosMes(a.userId, m.anio, m.mes)) out.push({ tipo: 'ingreso', id: i.id, concepto: i.concepto, importe: i.importe, fecha: i.fecha, hecho: true });
  } else {
    for (const g of getGastos(mesId)) out.push({ tipo: 'gasto', id: g.id, concepto: g.gasto, importe: -g.importe, fecha: g.fecha, hecho: !!g.cobrado });
    for (const i of getIngresos(mesId)) out.push({ tipo: 'ingreso', id: i.id, concepto: i.inquilino, importe: i.aportacion, fecha: null, hecho: true });
  }
  for (const mv of getMovimientosMes(mesId, a)) {
    out.push({ tipo: 'movimiento', id: mv.id, concepto: mv.comentario || mv.hucha_nombre, importe: -mv.importe, fecha: mv.fecha, hecho: !!mv.hecho });
  }
  // Transferencias de la cuenta del extracto (p. ej. ya importadas desde el extracto de la otra cuenta),
  // con unos días de margen a cada lado del mes
  if (origenId != null) {
    const desde = `${m.anio}-${String(m.mes).padStart(2, '0')}-01`;
    // Traspasos entre cuentas corrientes (los de huchas ya salen arriba como movimientos)
    const filas = getDb().prepare(`SELECT t.id, t.fecha, t.importe, t.cuenta_id AS origen_id, NULLIF(t.concepto, '') AS concepto, o.nombre AS origen, d.nombre AS destino
      FROM movimientos t JOIN cuentas o ON o.id = t.cuenta_id JOIN cuentas d ON d.id = t.contracuenta_id
      WHERE t.ambito_id = ? AND t.tipo = 'traspaso' AND o.tipo != 'ahorro' AND d.tipo != 'ahorro' AND (t.cuenta_id = ? OR t.contracuenta_id = ?)
        AND t.fecha >= date(?, '-12 days') AND t.fecha < date(?, '+1 month', '+3 days')`)
      .all(idAmbito(a), origenId, origenId, desde, desde) as { id: number; fecha: string; importe: number; origen_id: number; concepto: string | null; origen: string; destino: string }[];
    for (const t of filas) {
      const sale = t.origen_id === origenId;
      out.push({ tipo: 'transferencia', id: t.id, concepto: t.concepto || (sale ? `Transferencia a ${t.destino}` : `Transferencia desde ${t.origen}`), importe: sale ? -t.importe : t.importe, fecha: t.fecha, hecho: true });
    }
  }
  return out;
}

/** La otra cuenta propia que nombra el texto del movimiento (no la del extracto) */
function cuentaDelTexto(m: MovimientoExtracto, cuentas: { id: number; nombre: string }[], origenId: number | null): number | null {
  const texto = ` ${norm(`${m.concepto} ${m.detalle}`).replace(/[^a-z0-9]+/g, ' ')} `;
  const nombra = (c: { nombre: string }) => {
    const n = norm(c.nombre).replace(/[^a-z0-9]+/g, ' ').trim();
    return n.length >= 3 && texto.includes(` ${n} `) ? n.length : 0;
  };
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

const dias = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Lo bien que encaja un movimiento del banco con una línea del Mes (0 = nada).
 * Cuenta el importe, la fecha y que el concepto se parezca (o que lo diga una regla).
 */
function encaje(mov: MovimientoExtracto, l: LineaExistente, regla: Regla | undefined, huchaIdMov: (id: number) => number | undefined,
  ahorro: { ahorro: boolean; huchaId: number | null }): number {
  if (Math.sign(mov.importe) !== Math.sign(l.importe) && l.importe !== 0) return 0;
  const mismoImporte = centimos(mov.importe) === centimos(l.importe);
  // Una transferencia ya apuntada: mismo importe y como mucho 3 días de diferencia (cada banco la fecha a su manera)
  if (l.tipo === 'transferencia') return mismoImporte && l.fecha != null && dias(mov.fecha, l.fecha) <= 3 ? (mov.fecha === l.fecha ? 95 : 85) : 0;
  const cerca = l.fecha == null || dias(mov.fecha, l.fecha) <= 7;
  const mismoDia = l.fecha != null && mov.fecha === l.fecha.slice(0, 10);

  // Lo que dice la regla aprendida
  let porRegla = false;
  if (regla?.accion === 'hucha' && l.tipo === 'movimiento') porRegla = huchaIdMov(l.id) === regla.hucha_id;
  else if (regla?.concepto && l.tipo !== 'movimiento') porRegla = norm(regla.concepto) === norm(l.concepto);
  // Un paso al ahorro sin regla solo encaja con movimientos de huchas (de la hucha que nombre, si nombra una)
  if (ahorro.ahorro && !porRegla) {
    if (l.tipo !== 'movimiento') return 0;
    if (ahorro.huchaId != null && huchaIdMov(l.id) !== ahorro.huchaId) return 0;
  }
  // Concepto parecido: comparten alguna palabra con sentido
  const p = palabras(`${mov.concepto} ${mov.detalle}`);
  const parecido = [...palabras(l.concepto)].some(w => !VACIAS.has(w) && p.has(w));

  // Una línea ya cobrada solo es la misma si coincide del todo (reimportar el mismo extracto)
  if (l.hecho && l.tipo !== 'ingreso' && l.tipo !== 'prestamo') return mismoImporte && (mismoDia || l.fecha == null && (porRegla || parecido)) ? 90 : 0;

  let s = 0;
  if (porRegla) s += 60;
  else if (parecido) s += 40;
  if (mismoImporte) s += 50;
  else if (porRegla || parecido) {
    // Importe distinto: se acepta si no se va más de la mitad (el recibo real difiere del previsto)
    if (Math.abs(mov.importe - l.importe) > Math.abs(l.importe) * 0.5) return 0;
  } else return 0;
  // La fecha del Previsto es orientativa: lejos de ella vale el concepto, o un importe exacto
  // que no sea tan pequeño como para coincidir por casualidad
  if (mismoDia) s += 15;
  else if (cerca) s += 10;
  else if (!porRegla && !parecido && !(mismoImporte && Math.abs(l.importe) >= 20)) return 0;
  return s;
}

/** Propuesta para cada movimiento (en el mismo orden). Los de otros meses deben filtrarse antes. */
export function proponerImportacion(mesId: number | null, a: Ambito, movs: MovimientoExtracto[], banco: string | null = null): Propuesta[] {
  const reglas = getReglas(a);
  const { cuentas, origen } = cuentasDe(a, banco);
  const lineas = lineasDelMes(mesId, a, origen?.id ?? null);
  const huchas = getHuchas(a);
  const cuentaOk = (id: number | null | undefined) => id != null && id !== origen?.id && cuentas.some(c => c.id === id);
  const movHucha = new Map(mesId == null ? [] : getMovimientosMes(mesId, a).map(mv => [mv.id, mv.hucha_id]));

  // Cruce: se emparejan primero los encajes más claros y cada línea se usa una sola vez
  const pares: { i: number; l: LineaExistente; s: number }[] = [];
  const cuentaDeHucha = new Map(huchas.map(h => [h.id, h.cuenta_id ?? null]));
  movs.forEach((m, i) => {
    const regla = reglas.get(claveMovimiento(m));
    if (regla?.accion === 'ignorar') return;
    // Si nombra otra cuenta propia solo puede ser una transferencia o un movimiento de una hucha de esa cuenta
    const otra = origen ? cuentaDelTexto(m, cuentas, origen.id) : null;
    for (const l of lineas) {
      if (otra != null && l.tipo !== 'transferencia' && !(l.tipo === 'movimiento' && cuentaDeHucha.get(movHucha.get(l.id) ?? -1) === otra)) continue;
      const s = encaje(m, l, regla, id => movHucha.get(id), ahorroDelTexto(m, huchas));
      if (s > 0) pares.push({ i, l, s });
    }
  });
  pares.sort((x, y) => y.s - x.s);
  const emparejado = new Map<number, LineaExistente>();
  const usadas = new Set<string>();
  for (const { i, l } of pares) {
    const k = `${l.tipo}:${l.id}`;
    if (emparejado.has(i) || usadas.has(k)) continue;
    emparejado.set(i, l); usadas.add(k);
  }

  return movs.map((m, i): Propuesta => {
    const regla = reglas.get(claveMovimiento(m));
    const l = emparejado.get(i);
    if (l) {
      return {
        accion: 'existente', concepto: l.concepto,
        categoria: regla?.categoria ?? null,
        hucha_id: l.tipo === 'movimiento' ? movHucha.get(l.id) ?? null : null,
        cuenta_id: null, existente: l, recordado: !!regla,
      };
    }
    const porDefecto = m.importe < 0 ? 'gasto' : 'ingreso';
    if (regla) {
      const huchaOk = regla.hucha_id != null && huchas.some(h => h.id === regla.hucha_id);
      const transfOk = cuentaOk(regla.cuenta_id);
      const accion = (regla.accion === 'hucha' && !huchaOk) || (regla.accion === 'transferencia' && !transfOk) ? porDefecto : regla.accion;
      return {
        accion,
        concepto: regla.concepto || conceptoSugerido(m), categoria: regla.categoria,
        hucha_id: huchaOk ? regla.hucha_id : null, cuenta_id: accion === 'transferencia' ? regla.cuenta_id : null,
        existente: null, recordado: true,
      };
    }
    const concepto = conceptoSugerido(m);
    // Nombra otra cuenta propia: si es la de una hucha, es una aportación o retirada de esa hucha;
    // si no, una transferencia entre cuentas (no es gasto ni ingreso)
    const otra = origen ? cuentaDelTexto(m, cuentas, origen.id) : null;
    if (otra != null) {
      const h = huchas.find(x => x.cuenta_id === otra);
      if (h) return { accion: 'hucha', concepto, categoria: null, hucha_id: h.id, cuenta_id: null, existente: null, recordado: false };
      return { accion: 'transferencia', concepto, categoria: null, hucha_id: null, cuenta_id: otra, existente: null, recordado: false };
    }
    // Pasos a una cuenta de ahorro: a la hucha cuyo nombre aparezca, o a la primera
    const ah = ahorroDelTexto(m, huchas);
    if (huchas.length && ah.ahorro) {
      const h = huchas.find(x => x.id === ah.huchaId) ?? huchas[0];
      return { accion: 'hucha', concepto, categoria: null, hucha_id: h.id, cuenta_id: null, existente: null, recordado: false };
    }
    return {
      accion: porDefecto, concepto,
      categoria: m.importe < 0 ? categoriaAnterior(a, concepto) : null,
      hucha_id: null, cuenta_id: null, existente: null, recordado: false,
    };
  });
}

export interface ResultadoImport { creados: number; actualizados: number; ignorados: number }

/** Aplica lo revisado en el asistente, todo o nada */
export function aplicarImportacion(mesId: number, a: Ambito, banco: string | null, lineas: LineaImport[]): ResultadoImport | { error: string } {
  const m = mesDelAmbito(mesId, a);
  if (!m) return { error: 'Mes no encontrado' };
  if (isMesBloqueado(mesId, a)) return { error: 'El mes está bloqueado' };
  const huchas = new Set(getHuchas(a).map(h => h.id));
  const { cuentas, origen } = cuentasDe(a, banco);
  const existentes = new Map(lineasDelMes(mesId, a, origen?.id ?? null).map(l => [`${l.tipo}:${l.id}`, l]));
  const db = getDb();
  const amb = idAmbito(a);
  const r: ResultadoImport = { creados: 0, actualizados: 0, ignorados: 0 };
  // Del mes o de los últimos días del anterior, si el mes empieza al cobrar la nómina
  const anterior = m.mes === 1 ? `${m.anio - 1}-12` : `${m.anio}-${String(m.mes - 1).padStart(2, '0')}`;
  const dentroDelMes = (f: string) => f.slice(0, 7) === `${m.anio}-${String(m.mes).padStart(2, '0')}` || f.slice(0, 7) === anterior;

  try {
    db.transaction(() => {
      for (const l of lineas) {
        if (!dentroDelMes(l.fecha) || !Number.isFinite(l.importe)) throw new Error(`«${l.concepto}» no es de este mes`);
        const banco_ = { fecha: l.fecha, importe: l.importe, concepto: l.concepto_banco, detalle: l.detalle };
        const concepto = (l.concepto || '').trim().slice(0, 120) || conceptoSugerido(banco_);
        const imp = Math.round(l.importe * 100) / 100;
        if (l.accion === 'hucha' && (l.hucha_id == null || !huchas.has(l.hucha_id))) throw new Error(`Elige la hucha de «${concepto}»`);
        if (l.accion === 'transferencia') {
          if (!origen) throw new Error('Elige la cuenta del extracto para importar transferencias');
          if (l.cuenta_id == null || l.cuenta_id === origen.id || !cuentas.some(c => c.id === l.cuenta_id)) throw new Error(`Elige la otra cuenta de «${concepto}»`);
        }

        let base: Regla['accion'] = l.accion === 'existente' ? 'gasto' : l.accion;
        switch (l.accion) {
          case 'ignorar': r.ignorados++; break;
          case 'gasto':
            if (a) createPersonalGastoMes(a.userId, m.anio, m.mes, { concepto, importe: -imp, categoria: l.categoria, banco, fecha: l.fecha, comentario: null, cobrado: true, origen: 'importado' });
            else createGasto(mesId, { gasto: concepto, fecha: l.fecha, categoria: l.categoria, banco, importe: -imp, comentario: null, cobrado: true, origen: 'importado' });
            r.creados++; break;
          case 'ingreso':
            if (a) createPersonalIngresoMes(a.userId, m.anio, m.mes, { concepto, importe: imp, fecha: l.fecha, comentario: null, banco, origen: 'importado' });
            else createIngreso(mesId, { inquilino: concepto, aportacion: imp, comentario: null, fecha: l.fecha, banco, origen: 'importado' });
            r.creados++; break;
          case 'hucha':
            // El dinero sale de (o vuelve a) la cuenta del extracto
            createMovimiento(mesId, { hucha_id: l.hucha_id!, fecha: l.fecha, importe: -imp, comentario: concepto, hecho: true, cuenta_id: origen?.id ?? null }, a);
            r.creados++; break;
          case 'transferencia': {
            const sale = imp < 0;
            insertarMovimiento(amb, { mes_id: mesId, tipo: 'traspaso', fecha: l.fecha, cuenta_id: sale ? origen!.id : l.cuenta_id, contracuenta_id: sale ? l.cuenta_id : origen!.id,
              importe: Math.abs(imp), concepto, realizado: true, origen: 'importado' });
            r.creados++; break;
          }
          case 'existente': {
            const e = l.existente && existentes.get(`${l.existente.tipo}:${l.existente.id}`);
            if (!e) throw new Error(`La línea de «${concepto}» ya no está en el Mes`);
            existentes.delete(`${e.tipo}:${e.id}`);
            if (e.tipo === 'gasto') {
              // Las líneas de luz y agua toman el importe de su Registro
              db.prepare(`UPDATE movimientos SET importe = CASE WHEN registro_tipo IS NULL THEN ? ELSE importe END, fecha = ?, realizado = 1,
                cuenta_id = COALESCE(cuenta_id, ?) WHERE id = ? AND ambito_id = ?`).run(-imp, l.fecha, origen?.id ?? null, e.id, amb);
            } else if (e.tipo === 'transferencia') {
              // Ya estaba (vino del extracto de la otra cuenta): no se toca
              base = 'transferencia';
            } else if (e.tipo === 'ingreso') {
              base = 'ingreso';
              db.prepare('UPDATE movimientos SET importe = ?, fecha = ?, cuenta_id = COALESCE(cuenta_id, ?) WHERE id = ? AND ambito_id = ?').run(imp, l.fecha, origen?.id ?? null, e.id, amb);
            } else {
              base = 'hucha';
              const mv = getMovimiento(e.id, a);
              if (mv) {
                updateMovimiento(e.id, { hucha_id: mv.hucha_id, fecha: l.fecha, importe: -imp, comentario: mv.comentario }, a);
                actualizarMovimiento(amb, e.id, { realizado: true });
              }
            }
            r.actualizados++; break;
          }
          default: throw new Error('Acción desconocida');
        }

        // Una transferencia que ya estaba solo se recuerda si se sabe a qué cuenta va
        const otraCuenta = l.accion === 'transferencia' ? l.cuenta_id : null;
        if (l.recordar && !(base === 'transferencia' && otraCuenta == null)) {
          guardarRegla(a, claveMovimiento(banco_), {
            accion: base,
            concepto: base === 'ignorar' || base === 'hucha' ? null : concepto,
            categoria: base === 'gasto' ? l.categoria : null,
            hucha_id: base === 'hucha' ? (l.accion === 'existente' ? getMovimientosMes(mesId, a).find(mv => mv.id === l.existente!.id)?.hucha_id ?? null : l.hucha_id) : null,
            cuenta_id: otraCuenta,
          });
        }
      }
    })();
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo importar' };
  }
  return r;
}

// ── Importar desde una cuenta: cada movimiento va al Mes de su fecha ──────────

export type EstadoMesImport = 'abierto' | 'nuevo' | 'bloqueado';
export interface MesImport {
  clave: string; anio: number; mes: number; estado: EstadoMesImport; movimientos: number;
  /** Fecha en que empieza, si no es el día 1 (el mes empieza al cobrar la nómina) */
  desde: string | null;
}

const claveMes = (fecha: string) => fecha.slice(0, 7);

/** El mes (YYYY-MM) en el ámbito: su id y si está bloqueado; null si no existe */
function buscarMes(a: Ambito, clave: string): { id: number; bloqueado: boolean } | null {
  const [anio, mes] = clave.split('-').map(Number);
  const m = a ? getPersonalMes(a.userId, mes, anio) : getMes(mes, anio);
  return m ? { id: m.id, bloqueado: !!m.bloqueado } : null;
}

function mesesDe(a: Ambito, claves: string[], inicios: Record<string, string>): MesImport[] {
  const cuenta = new Map<string, number>();
  for (const k of claves) cuenta.set(k, (cuenta.get(k) ?? 0) + 1);
  return [...cuenta.entries()].sort(([x], [y]) => x.localeCompare(y)).map(([clave, n]) => {
    const m = buscarMes(a, clave);
    return {
      clave, anio: Number(clave.slice(0, 4)), mes: Number(clave.slice(5, 7)), estado: !m ? 'nuevo' : m.bloqueado ? 'bloqueado' : 'abierto', movimientos: n,
      desde: inicios[clave] ?? null,
    };
  });
}

/**
 * Propuesta para cada movimiento del extracto de una cuenta, cruzado con el Mes de su fecha.
 * Los de meses bloqueados quedan en null (no se importan); los de meses que no existen se proponen sin cruce.
 */
export function proponerPorCuenta(a: Ambito, banco: string, movs: MovimientoExtracto[]): { propuestas: (Propuesta | null)[]; meses: MesImport[]; claves: string[] } {
  const { claves, inicios } = asignarMeses(a, movs);
  const meses = mesesDe(a, claves, inicios);
  const propuestas: (Propuesta | null)[] = movs.map(() => null);
  for (const mi of meses) {
    if (mi.estado === 'bloqueado') continue;
    const idx = claves.map((k, i) => (k === mi.clave ? i : -1)).filter(i => i >= 0);
    const ps = proponerImportacion(mi.estado === 'nuevo' ? null : buscarMes(a, mi.clave)!.id, a, idx.map(i => movs[i]), banco);
    idx.forEach((i, k) => { propuestas[i] = ps[k]; });
  }
  return { propuestas, meses, claves };
}

export interface ResultadoImportCuenta extends ResultadoImport { mesesCreados: string[]; omitidosBloqueados: number }

/** El tipo de línea del Mes que corresponde a cada acción nueva, para cruzarla con lo del Previsto */
const COMPATIBLE: Partial<Record<AccionImport, TipoExistente[]>> = { gasto: ['gasto', 'prestamo'], ingreso: ['ingreso'], hucha: ['movimiento'] };

/**
 * Aplica lo revisado en el asistente de una cuenta, todo o nada: crea los meses que falten (con su Previsto,
 * como «Crear mes»), salta los bloqueados y aplica cada mes por separado.
 */
export function aplicarPorCuenta(a: Ambito, banco: string, lineas: LineaImport[]): ResultadoImportCuenta | { error: string } {
  const db = getDb();
  const r: ResultadoImportCuenta = { creados: 0, actualizados: 0, ignorados: 0, mesesCreados: [], omitidosBloqueados: 0 };
  const porMes = new Map<string, LineaImport[]>();
  for (const l of lineas) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(l.fecha)) return { error: `«${l.concepto}» no tiene una fecha válida` };
    // El mes de su fecha o el siguiente (si el mes empieza al cobrar la nómina)
    const natural = claveMes(l.fecha);
    const [y, mm] = natural.split('-').map(Number);
    const sig = mm === 12 ? `${y + 1}-01` : `${y}-${String(mm + 1).padStart(2, '0')}`;
    const k = l.mes === sig ? sig : natural;
    porMes.set(k, [...(porMes.get(k) ?? []), l]);
  }
  try {
    db.transaction(() => {
      for (const [clave, ls] of [...porMes.entries()].sort(([x], [y]) => x.localeCompare(y))) {
        const utiles = ls.filter(l => l.accion !== 'ignorar');
        r.ignorados += ls.length - utiles.length;
        if (!utiles.length) continue;
        let m = buscarMes(a, clave);
        if (m?.bloqueado) { r.omitidosBloqueados += utiles.length; continue; }
        let lineasMes = utiles;
        if (!m) {
          const [anio, mes] = clave.split('-').map(Number);
          const id = a ? crearMesPersonalConPrevisto(a.userId, mes, anio) : (() => { const x = getOrCreateMes(mes, anio); applyFijosToMes(x.id, mes, anio); return x.id; })();
          m = { id, bloqueado: false };
          r.mesesCreados.push(clave);
          // Lo que se iba a apuntar como nuevo puede ser ya una línea del Previsto que acaba de entrar en el mes
          const ps = proponerImportacion(id, a, utiles.map(l => ({ fecha: l.fecha, importe: l.importe, concepto: l.concepto_banco, detalle: l.detalle })), banco);
          lineasMes = utiles.map((l, k) => {
            const e = ps[k].existente;
            return e && ps[k].accion === 'existente' && COMPATIBLE[l.accion]?.includes(e.tipo)
              ? { ...l, accion: 'existente' as const, existente: { tipo: e.tipo, id: e.id } } : l;
          });
        }
        const res = aplicarImportacion(m.id, a, banco, lineasMes);
        if ('error' in res) throw new Error(res.error);
        r.creados += res.creados; r.actualizados += res.actualizados; r.ignorados += res.ignorados;
      }
    })();
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo importar' };
  }
  return r;
}
