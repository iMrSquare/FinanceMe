import {
  getDb, getHuchas, getMovimientosMes, getGastos, getIngresos, getPrestamos,
  getPersonalGastosMes, getPersonalIngresosMes, mesDelAmbito, isMesBloqueado, type Ambito,
} from './db';
import { claveMovimiento, conceptoSugerido, type MovimientoExtracto } from './extractos';

/**
 * Asistente de importación de extractos: propone qué hacer con cada movimiento del banco
 * (cruzándolo con lo que ya hay en el Mes y con lo aprendido) y luego lo aplica.
 */

export type AccionImport = 'gasto' | 'ingreso' | 'hucha' | 'existente' | 'ignorar';
export type TipoExistente = 'gasto' | 'prestamo' | 'ingreso' | 'movimiento';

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
  existente: { tipo: TipoExistente; id: number } | null;
  recordar: boolean;
}

interface Regla { accion: Exclude<AccionImport, 'existente'>; concepto: string | null; categoria: string | null; hucha_id: number | null }

const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const palabras = (s: string) => new Set(norm(s).replace(/[^a-z]+/g, ' ').split(' ').filter(w => w.length >= 4));
const VACIAS = new Set(['pago', 'tarjeta', 'compra', 'comercio', 'recibo', 'transferencia', 'recibida', 'realizada', 'adeudo', 'directo', 'sepa', 'cargo', 'abono', 'traspaso']);
const centimos = (n: number) => Math.round(n * 100);

function getReglas(a: Ambito): Map<string, Regla> {
  const filas = getDb().prepare('SELECT clave, accion, concepto, categoria, hucha_id FROM import_reglas WHERE COALESCE(user_id, 0) = ?')
    .all(a ? a.userId : 0) as (Regla & { clave: string })[];
  return new Map(filas.map(f => [f.clave, f]));
}

function guardarRegla(a: Ambito, clave: string, r: Regla): void {
  const db = getDb();
  db.prepare('DELETE FROM import_reglas WHERE COALESCE(user_id, 0) = ? AND clave = ?').run(a ? a.userId : 0, clave);
  db.prepare('INSERT INTO import_reglas (user_id, clave, accion, concepto, categoria, hucha_id) VALUES (?, ?, ?, ?, ?, ?)')
    .run(a ? a.userId : null, clave, r.accion, r.concepto, r.categoria, r.hucha_id);
}

/** Categoría con la que se apuntó por última vez un gasto con el mismo concepto */
function categoriaAnterior(a: Ambito, concepto: string): string | null {
  const sql = a
    ? 'SELECT categoria FROM personal_gastos_mes WHERE user_id = ? AND lower(concepto) = lower(?) AND categoria IS NOT NULL ORDER BY anio DESC, mes DESC, id DESC LIMIT 1'
    : 'SELECT categoria FROM gastos WHERE lower(gasto) = lower(?) AND categoria IS NOT NULL ORDER BY id DESC LIMIT 1';
  const fila = (a ? getDb().prepare(sql).get(a.userId, concepto) : getDb().prepare(sql).get(concepto)) as { categoria: string } | undefined;
  return fila?.categoria ?? null;
}

/** Todo lo que ya hay apuntado en el Mes, con el signo con el que aparecería en el banco */
function lineasDelMes(mesId: number, a: Ambito): LineaExistente[] {
  const m = mesDelAmbito(mesId, a)!;
  const out: LineaExistente[] = [];
  if (a) {
    for (const g of getPersonalGastosMes(a.userId, m.anio, m.mes)) out.push({ tipo: 'gasto', id: g.id, concepto: g.concepto, importe: -g.importe, fecha: g.fecha, hecho: !!g.cobrado });
    for (const i of getPersonalIngresosMes(a.userId, m.anio, m.mes)) out.push({ tipo: 'ingreso', id: i.id, concepto: i.concepto, importe: i.importe, fecha: i.fecha, hecho: true });
  } else {
    for (const g of getGastos(mesId)) out.push({ tipo: 'gasto', id: g.id, concepto: g.gasto, importe: -g.importe, fecha: g.fecha, hecho: !!g.cobrado });
    for (const p of getPrestamos(mesId)) out.push({ tipo: 'prestamo', id: p.id, concepto: p.gasto, importe: -p.importe, fecha: p.fecha, hecho: true });
    for (const i of getIngresos(mesId)) out.push({ tipo: 'ingreso', id: i.id, concepto: i.inquilino, importe: i.aportacion, fecha: null, hecho: true });
  }
  for (const mv of getMovimientosMes(mesId, a)) {
    out.push({ tipo: 'movimiento', id: mv.id, concepto: mv.comentario || mv.hucha_nombre, importe: -mv.importe, fecha: mv.fecha, hecho: !!mv.hecho });
  }
  return out;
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
  // La fecha del Presupuesto es orientativa: lejos de ella vale el concepto, o un importe exacto
  // que no sea tan pequeño como para coincidir por casualidad
  if (mismoDia) s += 15;
  else if (cerca) s += 10;
  else if (!porRegla && !parecido && !(mismoImporte && Math.abs(l.importe) >= 20)) return 0;
  return s;
}

/** Propuesta para cada movimiento (en el mismo orden). Los de otros meses deben filtrarse antes. */
export function proponerImportacion(mesId: number, a: Ambito, movs: MovimientoExtracto[]): Propuesta[] {
  const reglas = getReglas(a);
  const lineas = lineasDelMes(mesId, a);
  const huchas = getHuchas(a);
  const movHucha = new Map(getMovimientosMes(mesId, a).map(mv => [mv.id, mv.hucha_id]));

  // Cruce: se emparejan primero los encajes más claros y cada línea se usa una sola vez
  const pares: { i: number; l: LineaExistente; s: number }[] = [];
  movs.forEach((m, i) => {
    const regla = reglas.get(claveMovimiento(m));
    if (regla?.accion === 'ignorar') return;
    for (const l of lineas) {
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
        existente: l, recordado: !!regla,
      };
    }
    if (regla) {
      const huchaOk = regla.hucha_id != null && huchas.some(h => h.id === regla.hucha_id);
      return {
        accion: regla.accion === 'hucha' && !huchaOk ? (m.importe < 0 ? 'gasto' : 'ingreso') : regla.accion,
        concepto: regla.concepto || conceptoSugerido(m), categoria: regla.categoria,
        hucha_id: huchaOk ? regla.hucha_id : null, existente: null, recordado: true,
      };
    }
    const concepto = conceptoSugerido(m);
    // Pasos a una cuenta de ahorro: a la hucha cuyo nombre aparezca, o a la primera
    const ah = ahorroDelTexto(m, huchas);
    if (huchas.length && ah.ahorro) {
      const h = huchas.find(x => x.id === ah.huchaId) ?? huchas[0];
      return { accion: 'hucha', concepto, categoria: null, hucha_id: h.id, existente: null, recordado: false };
    }
    return {
      accion: m.importe < 0 ? 'gasto' : 'ingreso', concepto,
      categoria: m.importe < 0 ? categoriaAnterior(a, concepto) : null,
      hucha_id: null, existente: null, recordado: false,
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
  const existentes = new Map(lineasDelMes(mesId, a).map(l => [`${l.tipo}:${l.id}`, l]));
  const db = getDb();
  const r: ResultadoImport = { creados: 0, actualizados: 0, ignorados: 0 };
  const dentroDelMes = (f: string) => f.slice(0, 7) === `${m.anio}-${String(m.mes).padStart(2, '0')}`;

  try {
    db.transaction(() => {
      for (const l of lineas) {
        if (!dentroDelMes(l.fecha) || !Number.isFinite(l.importe)) throw new Error(`«${l.concepto}» no es de este mes`);
        const banco_ = { fecha: l.fecha, importe: l.importe, concepto: l.concepto_banco, detalle: l.detalle };
        const concepto = (l.concepto || '').trim().slice(0, 120) || conceptoSugerido(banco_);
        const imp = Math.round(l.importe * 100) / 100;
        if (l.accion === 'hucha' && (l.hucha_id == null || !huchas.has(l.hucha_id))) throw new Error(`Elige la hucha de «${concepto}»`);

        let base: Regla['accion'] = l.accion === 'existente' ? 'gasto' : l.accion;
        switch (l.accion) {
          case 'ignorar': r.ignorados++; break;
          case 'gasto':
            if (a) db.prepare('INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, comentario, cobrado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 1)')
              .run(a.userId, m.anio, m.mes, concepto, -imp, l.categoria, banco, l.fecha);
            else db.prepare('INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, comentario, cobrado) VALUES (?, ?, ?, ?, ?, ?, NULL, 1)')
              .run(mesId, concepto, l.fecha, l.categoria, banco, -imp);
            r.creados++; break;
          case 'ingreso':
            if (a) db.prepare('INSERT INTO personal_ingresos_mes (user_id, anio, mes, concepto, importe, fecha, comentario) VALUES (?, ?, ?, ?, ?, ?, NULL)')
              .run(a.userId, m.anio, m.mes, concepto, imp, l.fecha);
            else db.prepare('INSERT INTO ingresos (mes_id, inquilino, aportacion, comentario) VALUES (?, ?, ?, NULL)').run(mesId, concepto, imp);
            r.creados++; break;
          case 'hucha':
            db.prepare(`INSERT INTO ${a ? 'personal_hucha_movimientos' : 'hucha_movimientos'} (hucha_id, mes_id, fecha, importe, comentario, hecho) VALUES (?, ?, ?, ?, ?, 1)`)
              .run(l.hucha_id, mesId, l.fecha, -imp, concepto);
            r.creados++; break;
          case 'existente': {
            const e = l.existente && existentes.get(`${l.existente.tipo}:${l.existente.id}`);
            if (!e) throw new Error(`La línea de «${concepto}» ya no está en el Mes`);
            existentes.delete(`${e.tipo}:${e.id}`);
            if (e.tipo === 'gasto') {
              if (a) db.prepare('UPDATE personal_gastos_mes SET importe = ?, fecha = ?, cobrado = 1 WHERE id = ? AND user_id = ?').run(-imp, l.fecha, e.id, a.userId);
              // Las líneas de luz y agua toman el importe de su Registro
              else db.prepare('UPDATE gastos SET importe = CASE WHEN registro_tipo IS NULL THEN ? ELSE importe END, fecha = ?, cobrado = 1 WHERE id = ?').run(-imp, l.fecha, e.id);
            } else if (e.tipo === 'prestamo') {
              db.prepare('UPDATE prestamos SET importe = ?, fecha = ? WHERE id = ?').run(-imp, l.fecha, e.id);
            } else if (e.tipo === 'ingreso') {
              base = 'ingreso';
              if (a) db.prepare('UPDATE personal_ingresos_mes SET importe = ?, fecha = ? WHERE id = ? AND user_id = ?').run(imp, l.fecha, e.id, a.userId);
              else db.prepare('UPDATE ingresos SET aportacion = ? WHERE id = ?').run(imp, e.id);
            } else {
              base = 'hucha';
              db.prepare(`UPDATE ${a ? 'personal_hucha_movimientos' : 'hucha_movimientos'} SET importe = ?, fecha = ?, hecho = 1 WHERE id = ?`).run(-imp, l.fecha, e.id);
            }
            r.actualizados++; break;
          }
          default: throw new Error('Acción desconocida');
        }

        if (l.recordar) {
          guardarRegla(a, claveMovimiento(banco_), {
            accion: base,
            concepto: base === 'ignorar' || base === 'hucha' ? null : concepto,
            categoria: base === 'gasto' ? l.categoria : null,
            hucha_id: base === 'hucha' ? (l.accion === 'existente' ? getMovimientosMes(mesId, a).find(mv => mv.id === l.existente!.id)?.hucha_id ?? null : l.hucha_id) : null,
          });
        }
      }
    })();
  } catch (e) {
    return { error: e instanceof Error ? e.message : 'No se pudo importar' };
  }
  return r;
}
