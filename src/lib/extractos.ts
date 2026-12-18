/** Movimiento de un extracto bancario, ya normalizado */
export interface MovimientoExtracto {
  /** AAAA-MM-DD */
  fecha: string;
  /** Texto principal (comercio, tipo de operación…) */
  concepto: string;
  /** Texto secundario del banco (referencias, ordenante…) */
  detalle: string;
  /** Con signo: negativo sale de la cuenta, positivo entra */
  importe: number;
}

/** Saldo de la cuenta en el banco al acabar un día, según el extracto */
export interface SaldoDia { fecha: string; saldo: number }

export type FormatoExtracto = 'revolut' | 'bbva' | 'cajamar' | 'generico';
export interface Extracto {
  formato: FormatoExtracto; movimientos: MovimientoExtracto[]; saldos: SaldoDia[];
  /** Revolut: los pockets (producto «Ahorros»), con su saldo conjunto; van a otra cuenta */
  pockets?: { movimientos: MovimientoExtracto[]; saldos: SaldoDia[] };
}
type Lectura = Omit<Extracto, 'formato'>;

export const NOMBRE_FORMATO: Record<FormatoExtracto, string> = {
  revolut: 'Revolut', bbva: 'BBVA', cajamar: 'Cajamar', generico: 'Formato no reconocido',
};

type Celda = string | number | boolean | Date | null | undefined;

const limpio = (s: Celda) => String(s ?? '').replace(/\s+/g, ' ').trim();
const sinTildes = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const pad = (n: number) => String(n).padStart(2, '0');

/** Fecha de una celda: Date de Excel, «dd/mm/aaaa», «aaaa-mm-dd[ hh:mm:ss]» */
function fecha(v: Celda): string | null {
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    // Con hora (Revolut: «2026-11-30 20:15:38», que SheetJS lee en hora local): el día local
    const medianoche = (h: number, m: number) => h === 0 && m === 0;
    if (!medianoche(v.getHours(), v.getMinutes()) && !medianoche(v.getUTCHours(), v.getUTCMinutes())) {
      return `${v.getFullYear()}-${pad(v.getMonth() + 1)}-${pad(v.getDate())}`;
    }
    // Solo el día: Excel lo guarda a medianoche (local o UTC); sumar medio día evita que la zona horaria lo cambie
    const d = new Date(v.getTime() + 12 * 3600 * 1000);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  }
  const s = limpio(v);
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${pad(+m[2])}-${pad(+m[3])}`;
  m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (m) return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${pad(+m[2])}-${pad(+m[1])}`;
  return null;
}

/** Fecha y hora de una celda («AAAA-MM-DD hh:mm:ss», en hora local), para ordenar */
function marcaDeTiempo(v: Celda): string | null {
  const dia = fecha(v);
  if (!dia) return null;
  if (v instanceof Date) return `${dia} ${pad(v.getHours())}:${pad(v.getMinutes())}:${pad(v.getSeconds())}`;
  const m = limpio(v).match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  return m ? `${dia} ${pad(+m[1])}:${m[2]}:${m[3] ?? '00'}` : dia;
}

/** Importe de una celda: número, «1.234,56», «-1234.56», «1 234,56 €» */
function importe(v: Celda): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  let s = limpio(v).replace(/[€\s]/g, '');
  if (!s) return null;
  // Con coma decimal (formato español), los puntos son de miles
  if (/,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Busca la fila de cabecera: la primera que contiene todas las columnas pedidas */
function cabecera(filas: Celda[][], requeridas: string[]): { fila: number; col: (nombre: string) => number } | null {
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const nombres = filas[i].map(c => sinTildes(limpio(c)));
    if (requeridas.every(r => nombres.includes(r))) {
      return { fila: i, col: (nombre: string) => nombres.indexOf(sinTildes(nombre)) };
    }
  }
  return null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Saldo al acabar cada día, a partir de filas con su saldo en el orden del fichero (que puede ir del más
 * antiguo al más reciente o al revés): el de la última operación de cada día.
 */
export function saldosFinDeDia(filas: { fecha: string; saldo: number | null }[]): SaldoDia[] {
  const con = filas.filter((f): f is { fecha: string; saldo: number } => f.saldo != null);
  if (!con.length) return [];
  const cronologico = con[0].fecha <= con[con.length - 1].fecha ? con : [...con].reverse();
  const porDia = new Map<string, number>();
  for (const f of cronologico) porDia.set(f.fecha, r2(f.saldo));
  return [...porDia].map(([fecha, saldo]) => ({ fecha, saldo })).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/**
 * Revolut: el saldo de cada fila es el de después de completarse, y una compra con tarjeta se completa a veces
 * al día siguiente. Solo vale el saldo de un día en el que todo lo empezado ese día o antes ya se había completado:
 * así coincide con la suma de los movimientos con fecha (la de inicio) hasta ese día.
 */
export function saldosRevolut(filas: { inicio: string; fin: string; saldo: number | null }[]): SaldoDia[] {
  const con = filas.filter((f): f is { inicio: string; fin: string; saldo: number } => f.saldo != null)
    .map((f, i) => ({ ...f, i })).sort((a, b) => a.fin.localeCompare(b.fin) || a.i - b.i);
  const porDia = new Map<string, number>();
  for (const f of con) porDia.set(f.fin.slice(0, 10), r2(f.saldo));
  return [...porDia]
    .filter(([dia]) => !con.some(f => f.inicio.slice(0, 10) <= dia && f.fin.slice(0, 10) > dia))
    .map(([fecha, saldo]) => ({ fecha, saldo })).sort((a, b) => a.fecha.localeCompare(b.fecha));
}

function revolut(filas: Celda[][]): Lectura | null {
  const h = cabecera(filas, ['tipo', 'producto', 'fecha de inicio', 'descripcion', 'importe']);
  if (!h) return null;
  const [cProd, cFecha, cDesc, cImp, cCom, cEstado, cTipo, cFin, cSaldo] =
    ['producto', 'fecha de inicio', 'descripcion', 'importe', 'comision', 'state', 'tipo', 'fecha de finalizacion', 'saldo'].map(h.col);
  const leer = (producto: string) => {
    const out: MovimientoExtracto[] = [];
    const saldos: { inicio: string; fin: string; saldo: number | null }[] = [];
    for (const f of filas.slice(h.fila + 1)) {
      // Cada producto es un saldo aparte: «Actual» (la cuenta) y «Ahorros» (los pockets); «Depósito» no se lee
      if (sinTildes(limpio(f[cProd])) !== producto) continue;
      // Se omiten los pendientes y los devueltos
      if (cEstado >= 0 && !['completado', 'completed'].includes(sinTildes(limpio(f[cEstado])))) continue;
      const d = fecha(f[cFecha]); const imp = importe(f[cImp]);
      if (!d || imp == null) continue;
      const comision = cCom >= 0 ? importe(f[cCom]) ?? 0 : 0;
      out.push({ fecha: d, concepto: limpio(f[cDesc]), detalle: cTipo >= 0 ? limpio(f[cTipo]) : '', importe: Math.round((imp - comision) * 100) / 100 });
      if (cSaldo >= 0) {
        const inicio = marcaDeTiempo(f[cFecha]) ?? d;
        saldos.push({ inicio, fin: (cFin >= 0 ? marcaDeTiempo(f[cFin]) : null) ?? inicio, saldo: importe(f[cSaldo]) });
      }
    }
    return { movimientos: out, saldos: saldosRevolut(saldos) };
  };
  const pockets = leer('ahorros');
  return { ...leer('actual'), ...(pockets.movimientos.length ? { pockets } : {}) };
}

function bbva(filas: Celda[][]): Lectura | null {
  const h = cabecera(filas, ['fecha valor', 'fecha', 'concepto', 'movimiento', 'importe']);
  if (!h) return null;
  const [cFecha, cConc, cMov, cImp, cObs, cSaldo] = ['fecha', 'concepto', 'movimiento', 'importe', 'observaciones', 'disponible'].map(h.col);
  const out: MovimientoExtracto[] = [];
  const saldos: { fecha: string; saldo: number | null }[] = [];
  for (const f of filas.slice(h.fila + 1)) {
    const d = fecha(f[cFecha]); const imp = importe(f[cImp]);
    if (!d || imp == null) continue;
    const detalle = [limpio(f[cMov]), cObs >= 0 ? limpio(f[cObs]) : ''].filter(Boolean).join(' · ');
    out.push({ fecha: d, concepto: limpio(f[cConc]), detalle, importe: imp });
    if (cSaldo >= 0) saldos.push({ fecha: d, saldo: importe(f[cSaldo]) });
  }
  return { movimientos: out, saldos: saldosFinDeDia(saldos) };
}

function cajamar(filas: Celda[][]): Lectura | null {
  const h = cabecera(filas, ['fecha', 'f. valor', 'concepto', 'importe', 'saldo']);
  if (!h) return null;
  const [cFecha, cConc, cImp, cSaldo] = ['fecha', 'concepto', 'importe', 'saldo'].map(h.col);
  const out: MovimientoExtracto[] = [];
  const saldos: { fecha: string; saldo: number | null }[] = [];
  for (const f of filas.slice(h.fila + 1)) {
    const d = fecha(f[cFecha]); const imp = importe(f[cImp]);
    if (!d || imp == null) continue;
    // El concepto trae el tipo de operación en la primera línea y el detalle en las siguientes
    const [primera, ...resto] = String(f[cConc] ?? '').split(/\r?\n/);
    out.push({ fecha: d, concepto: limpio(primera), detalle: limpio(resto.join(' ')), importe: imp });
    saldos.push({ fecha: d, saldo: importe(f[cSaldo]) });
  }
  return { movimientos: out, saldos: saldosFinDeDia(saldos) };
}

/** Cualquier tabla con columnas de fecha, concepto e importe */
function generico(filas: Celda[][]): Lectura {
  for (let i = 0; i < Math.min(filas.length, 30); i++) {
    const nombres = filas[i].map(c => sinTildes(limpio(c)));
    const busca = (...claves: string[]) => nombres.findIndex(n => claves.some(k => n.includes(k)));
    const cFecha = busca('fecha', 'date');
    const cImp = busca('importe', 'cantidad', 'amount');
    const cConc = busca('concepto', 'descripcion', 'description', 'detalle');
    if (cFecha < 0 || cImp < 0 || cConc < 0) continue;
    const cSaldo = busca('saldo', 'balance');
    const out: MovimientoExtracto[] = [];
    const saldos: { fecha: string; saldo: number | null }[] = [];
    for (const f of filas.slice(i + 1)) {
      const d = fecha(f[cFecha]); const imp = importe(f[cImp]);
      if (!d || imp == null) continue;
      out.push({ fecha: d, concepto: limpio(f[cConc]), detalle: '', importe: imp });
      if (cSaldo >= 0) saldos.push({ fecha: d, saldo: importe(f[cSaldo]) });
    }
    return { movimientos: out, saldos: saldosFinDeDia(saldos) };
  }
  return { movimientos: [], saldos: [] };
}

/** Lee un extracto (CSV, XLS o XLSX) y reconoce el banco por sus columnas */
export async function leerExtracto(datos: ArrayBuffer): Promise<Extracto> {
  // SheetJS se carga solo al leer un fichero
  const XLSX = await import('xlsx');
  // Excel (XLSX es un zip «PK», XLS un fichero OLE «D0 CF») se lee tal cual; el resto es texto
  // y se decodifica como UTF-8 para conservar las tildes de las cabeceras («Descripción»)
  const b = new Uint8Array(datos.slice(0, 4));
  const esExcel = (b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf);
  const wb = esExcel
    ? XLSX.read(datos, { type: 'array', cellDates: true })
    : XLSX.read(new TextDecoder('utf-8').decode(datos).replace(/^\uFEFF/, ''), { type: 'string', cellDates: true });
  const hoja = wb.Sheets[wb.SheetNames[0]];
  const filas = XLSX.utils.sheet_to_json<Celda[]>(hoja, { header: 1, raw: true, blankrows: false, defval: null });
  const lectores: [FormatoExtracto, (f: Celda[][]) => Lectura | null][] = [['revolut', revolut], ['bbva', bbva], ['cajamar', cajamar]];
  for (const [formato, leer] of lectores) {
    const l = leer(filas);
    if (l) return { formato, ...l };
  }
  return { formato: 'generico', ...generico(filas) };
}

/**
 * Clave para recordar cómo se clasificó un movimiento: el texto sin números, tildes ni
 * signos, para que «Consum» o «AXA AURORA VIDA» coincidan aunque cambien las referencias.
 */
export function claveMovimiento(m: Pick<MovimientoExtracto, 'concepto' | 'detalle'>): string {
  return sinTildes(`${m.concepto} ${m.detalle}`)
    .replace(/[0-9*]+/g, ' ').replace(/[^a-z]+/g, ' ')
    .split(' ').filter(w => w.length > 1).join(' ').slice(0, 120);
}

/** Concepto con el que se apunta en el Mes si no hay nada recordado */
export function conceptoSugerido(m: MovimientoExtracto): string {
  const generico = /^(pago de adeudo directo sepa|transferencia (recibida|realizada)|traspaso|s\/ord\.?transferencia.*|op\.?tarj.*|recibo.*)$/i;
  if (generico.test(m.concepto) && m.detalle && !/^[\d*\s]+$/.test(m.detalle)) {
    // Del detalle se quitan referencias y CIF: «N 2026… AXA AURORA VIDA S.A. CIF A-…» → «AXA AURORA VIDA S.A.»
    const d = m.detalle.replace(/\bCIF\b.*$/i, '').replace(/\b[A-Z]?\d[\d*]{5,}\b/g, '').replace(/^\s*N\s+/, '').replace(/\s+/g, ' ').trim();
    if (d) return d.slice(0, 80);
  }
  return m.concepto.slice(0, 80);
}

/** Texto del banco normalizado para la huella: sin tildes ni signos, en minúsculas y con los números */
export function textoHuella(m: Pick<MovimientoExtracto, 'concepto' | 'detalle'>): string {
  return sinTildes(`${m.concepto} ${m.detalle}`).replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 200);
}
