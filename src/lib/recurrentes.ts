import { billingDayInMonth, mesesMarcados, monthlyEquivalent, tieneFechaReferencia } from './billing';

export interface RecurrenteLike {
  id: number;
  nombre: string;
  importe: number;
  cobro: string | null;
  periodicidad: string;
  /** Meses (1-12) en que se cobra, separados por comas; null = todos */
  meses?: string | null;
  comentario?: string | null;
  categoria?: string | null;
  banco?: string | null;
  /** 'luz' o 'agua' si el importe real lo pone un Registro (solo Hogar) */
  registro_tipo?: RegistroTipo | null;
  /** Fecha de fin (AAAA-MM-DD): se cobra hasta su mes incluido; después queda «Terminado» */
  fin?: string | null;
  /** 1 = va al Mes en su propia línea, con su categoría y cuenta, aunque el resto vaya sumado */
  aparte?: number | null;
}

/** ¿Sigue cobrándose en ese mes (1-12)? Vale todo el mes de su fecha de fin */
export function vigenteEn(r: Pick<RecurrenteLike, 'fin'>, anio: number, mes: number): boolean {
  if (!r.fin) return true;
  const [fa, fm] = r.fin.split('T')[0].split('-').map(Number);
  return anio * 12 + mes <= fa * 12 + fm;
}

/** Ya pasó el mes de su fecha de fin: no va al Mes, al Previsto ni a los avisos */
export function terminado(r: Pick<RecurrenteLike, 'fin'>, hoy = new Date()): boolean {
  return !vigenteEn(r, hoy.getFullYear(), hoy.getMonth() + 1);
}

/** Los que siguen activos este mes */
export const vigentes = <T extends Pick<RecurrenteLike, 'fin'>>(items: T[], hoy = new Date()): T[] => items.filter(r => !terminado(r, hoy));

export interface RecurrentesConfig {
  banco: string | null;
  categoria: string | null;
  redondeo?: number;
  desglose?: number;
}

export interface LineaMes {
  concepto: string;
  importe: number;
  fecha: string | null;
  categoria: string | null;
  banco: string | null;
  comentario: string | null;
  /** 'luz' o 'agua': la línea queda a la espera del importe real del Registro */
  registro_tipo?: RegistroTipo | null;
}

export const PERIODICIDAD_LABEL: Record<string, string> = { mensual: 'Mensual', bimensual: 'Bimensual', trimestral: 'Trimestral', anual: 'Anual' };

/** Periodicidades en las que se pueden excluir meses (en trimestral y anual los marca la fecha) */
export const admiteExclusionMeses = (periodicidad: string) => periodicidad === 'mensual' || periodicidad === 'bimensual';

export function roundUp5(n: number): number {
  return Math.ceil(n / 5) * 5;
}

/** Lo que cuestan al mes los recurrentes activos (los terminados no cuentan) */
export function totalMensualRecurrentes(items: RecurrenteLike[]): number {
  return vigentes(items).reduce((s, r) => s + monthlyEquivalent(r), 0);
}

/** Los que se completan con un Registro o marcados «en su propia línea»: nunca van dentro del total */
export const vaAparte = (r: RecurrenteLike) => !!r.registro_tipo || !!r.aparte;

/** Importe que los recurrentes aportan al Previsto mensual según la configuración */
export function importeVirtualRecurrentes(items: RecurrenteLike[], cfg: RecurrentesConfig): number {
  const real = totalMensualRecurrentes(items);
  if (real <= 0) return 0;
  if (cfg.desglose) return real;
  const resto = totalMensualRecurrentes(items.filter(r => !vaAparte(r)));
  const aparte = real - resto;
  return ((cfg.redondeo ?? 1) && resto > 0 ? roundUp5(resto) : resto) + aparte;
}

/** Una línea por recurrente para el mes indicado (mes 1-12) */
function lineasDesglosadas(items: RecurrenteLike[], cfg: RecurrentesConfig, anio: number, mes: number): LineaMes[] {
  const lineas: LineaMes[] = [];
  for (const r of items) {
    if (r.importe <= 0) continue;
    // Desglosado: cada recurrente usa su categoría y banco; si no tiene, los de la fila automática
    const base = { categoria: r.categoria || cfg.categoria || null, banco: r.banco || cfg.banco || null, registro_tipo: r.registro_tipo ?? null };
    const mensual = r.periodicidad === 'mensual';
    // Meses excluidos: no se añade en los que no están marcados
    const marcados = mesesMarcados(r.meses);
    if (marcados && !marcados.has(mes - 1)) continue;
    // Sin fecha de referencia no se sabe en qué mes cae un cobro bimensual/trimestral/anual: se prorratea
    if (!mensual && !tieneFechaReferencia(r)) {
      lineas.push({ ...base, concepto: r.nombre, importe: monthlyEquivalent(r), fecha: null,
        comentario: `${PERIODICIDAD_LABEL[r.periodicidad] ?? r.periodicidad} prorrateado (${r.importe.toFixed(2)} €)` });
      continue;
    }
    let fecha: string | null = null;
    if (r.cobro) {
      const dia = billingDayInMonth(r, anio, mes - 1);
      if (dia === null) continue;
      fecha = `${anio}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`;
    }
    lineas.push({ ...base, concepto: r.nombre, importe: r.importe, fecha, comentario: r.comentario ?? null });
  }
  return lineas;
}

/** Líneas que se crean en un Mes (mes 1-12) a partir de los recurrentes */
export function lineasRecurrentesMes(todos: RecurrenteLike[], cfg: RecurrentesConfig, anio: number, mes: number, conceptoTotal = 'Recurrentes'): LineaMes[] {
  // Los que ya terminaron antes de ese mes no se cobran
  const items = todos.filter(r => vigenteEn(r, anio, mes));
  if (cfg.desglose) return lineasDesglosadas(items, cfg, anio, mes);

  // Modo total: una sola línea con el resto; los que completa un Registro o van en su línea, aparte
  const lineas: LineaMes[] = [];
  const resto = items.filter(r => !vaAparte(r));
  const real = resto.reduce((s, r) => s + monthlyEquivalent(r), 0);
  if (real > 0) {
    const redondea = (cfg.redondeo ?? 1) === 1;
    lineas.push({
      categoria: cfg.categoria ?? null, banco: cfg.banco ?? null,
      concepto: conceptoTotal,
      importe: redondea ? roundUp5(real) : real,
      fecha: null,
      comentario: redondea ? `Total recurrentes redondeado (real: ${real.toFixed(2)} €)` : 'Total recurrentes (sin redondeo)',
    });
  }
  return [...lineas, ...lineasDesglosadas(items.filter(vaAparte), cfg, anio, mes)];
}

const PERIODICIDADES = ['mensual', 'bimensual', 'trimestral', 'anual'] as const;

/** Normaliza la lista de meses marcados (1-12); null si son todos o no aplica */
export function normalizarMeses(v: unknown): string | null | undefined {
  const lista = Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : null;
  if (!lista) return null;
  const meses = [...new Set(lista.map(Number).filter(n => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b);
  if (meses.length === 0) return undefined; // ninguno marcado: inválido
  return meses.length === 12 ? null : meses.join(',');
}

/** Valida el cuerpo de un POST/PUT de recurrente; null si falta algún campo obligatorio */
export function parseRecurrenteBody(body: Record<string, unknown>) {
  const nombre = typeof body.nombre === 'string' ? body.nombre.trim() : '';
  const importe = Number(body.importe);
  if (!nombre || body.importe == null || !Number.isFinite(importe)) return null;
  const periodicidad = PERIODICIDADES.find(p => p === body.periodicidad) ?? 'mensual';
  const meses = admiteExclusionMeses(periodicidad) ? normalizarMeses(body.meses) : null;
  if (meses === undefined) return null;
  return {
    nombre,
    importe,
    cobro: typeof body.cobro === 'string' && body.cobro ? body.cobro : null,
    periodicidad,
    meses,
    comentario: typeof body.comentario === 'string' && body.comentario ? body.comentario : null,
    categoria: typeof body.categoria === 'string' && body.categoria ? body.categoria : null,
    banco: typeof body.banco === 'string' && body.banco ? body.banco : null,
    registro_tipo: parseRegistroTipo(body.registro_tipo),
    fin: parseFin(body.fin),
    aparte: body.aparte === true || body.aparte === 1 ? 1 : 0,
  };
}

/** Fecha de fin: AAAA-MM-DD (o AAAA-MM, que es el último día de ese mes); null si no hay */
function parseFin(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const m = /^(\d{4})-(\d{2})$/.exec(v);
  if (!m) return null;
  const ultimo = new Date(Number(m[1]), Number(m[2]), 0).getDate();
  return `${v}-${String(ultimo).padStart(2, '0')}`;
}

export const REGISTRO_TIPOS = ['luz', 'agua'] as const;
export type RegistroTipo = typeof REGISTRO_TIPOS[number];
export const REGISTRO_LABEL: Record<RegistroTipo, string> = { luz: 'Luz', agua: 'Agua' };

/** 'luz' | 'agua' | null a partir de un valor recibido */
export function parseRegistroTipo(v: unknown): RegistroTipo | null {
  return REGISTRO_TIPOS.find(t => t === v) ?? null;
}
