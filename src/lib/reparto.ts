import { getDb, idAmbito, getCuentas, type Ambito } from './db';
import { monthlyEquivalent } from './billing';

/**
 * El Plan como reparto de la nómina: lo que hay que apartar cada mes, agrupado por dónde se aparta. El Plan no escribe
 * nada en el mes; solo lo leen la conciliación (lo esperado frente a lo llegado) y los avisos de límite.
 *
 * Dónde se aparta cada línea («Se aparta en»): lo escrito en `plan.apartado`; si no hay nada,
 * - un traspaso, en su cuenta de destino (PIA Intensa, PIA Axa…);
 * - un gasto que se paga como aportación al Hogar, en «Hogar»;
 * - un gasto de una cuenta que no es la principal, en esa cuenta (BBVA);
 * - lo demás se queda en la principal.
 * Importe mensual: el anual entre 12, el trimestral entre 3, el bimensual entre 2 (con los meses excluidos).
 * Con `estimado = 'media'`, la media de lo gastado en su categoría los últimos `estimado_meses` meses ya pasados.
 */

export interface LineaReparto {
  id: number; tipo: 'gasto' | 'traspaso'; concepto: string; clase: string;
  /** Importe del plan (por cobro) y su periodicidad */
  importe: number; periodicidad: string;
  /** Lo que toca apartar al mes */
  mensual: number;
  /** El mensual es una media (sale con «~») */
  estimado: boolean;
  /** Meses de la media (si es estimado) */
  estimado_meses: number | null;
  /** Tiene categoría: se puede estimar con la media de lo gastado */
  con_categoria: boolean;
  /** Escrito a mano en «Se aparta en» */
  apartado: string | null;
  /** Dónde se aparta, escrito o deducido */
  grupo: string;
  /** Traspaso que sale de otra cuenta que no es la principal: adónde va (se aparta en la de origen) */
  destino: string | null;
}

export interface GrupoReparto {
  nombre: string;
  /** Se queda en la cuenta principal: no hay que pasarlo a ningún sitio */
  queda: boolean;
  /** Qué es el destino, para pintar su cabecera: una cuenta (con su color), el Hogar u otro sitio */
  clase: 'cuenta' | 'ahorro' | 'hogar' | 'otro';
  color: string | null;
  total: number;
  estimado: boolean;
  lineas: LineaReparto[];
}

export interface Reparto {
  grupos: GrupoReparto[];
  /** Ingresos del plan al mes (la nómina; en el Hogar, las aportaciones) */
  ingresos: { concepto: string; mensual: number }[];
  totalIngresos: number;
  totalFijo: number;
  libre: number;
  estimado: boolean;
  principal: string | null;
  /** Nombres usados en «Se aparta en», para sugerirlos */
  sugerencias: string[];
}

interface FilaPlan {
  id: number; tipo: 'gasto' | 'ingreso' | 'traspaso'; concepto: string; importe: number; periodicidad: string; meses: string | null; dia_cobro: string | null;
  cuenta_id: number | null; contracuenta_id: number | null; categoria_id: number | null; fin: string | null; clase: string;
  apartado: string | null; estimado: string | null; estimado_meses: number | null;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');

/** Media al mes de lo gastado en una categoría (y cuenta) los últimos `n` meses anteriores al actual */
export function mediaGastada(a: Ambito, categoriaId: number, cuentaId: number | null, n: number, hoy = new Date()): number {
  const actual = hoy.getFullYear() * 12 + hoy.getMonth();
  const desde = actual - n;
  const r = getDb().prepare(`SELECT COALESCE(SUM(mv.importe), 0) AS total FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
    WHERE mv.ambito_id = ? AND mv.tipo = 'gasto' AND mv.categoria_id = ? AND (? IS NULL OR mv.cuenta_id = ?)
      AND (m.anio * 12 + m.mes - 1) >= ? AND (m.anio * 12 + m.mes - 1) < ?`)
    .get(idAmbito(a), categoriaId, cuentaId, cuentaId, desde, actual) as { total: number };
  return r2(r.total / n);
}

export function getReparto(a: Ambito, hoy = new Date()): Reparto {
  const db = getDb();
  const amb = idAmbito(a);
  const cuentas = getCuentas(a);
  const nombre = new Map(cuentas.map(c => [c.id, c.nombre]));
  const principal = cuentas.find(c => c.principal) ?? null;
  const mesActual = `${hoy.getFullYear()}-${pad(hoy.getMonth() + 1)}`;
  const filas = (db.prepare(`SELECT id, tipo, concepto, importe, periodicidad, meses, dia_cobro, cuenta_id, contracuenta_id, categoria_id, fin, clase,
      apartado, estimado, estimado_meses FROM plan WHERE ambito_id = ? ORDER BY orden, id`).all(amb) as FilaPlan[])
    .filter(p => !p.fin || p.fin.slice(0, 7) >= mesActual);
  // Gastos del plan que se pagan como aportación al Hogar (su última línea en el mes está enlazada así)
  const alHogar = new Set((db.prepare(`SELECT DISTINCT lower(concepto) AS c FROM movimientos WHERE ambito_id = ? AND tipo = 'gasto' AND enlace_tipo = 'aportacion'`)
    .all(amb) as { c: string }[]).map(r => r.c));

  const mensual = (p: FilaPlan) => r2(monthlyEquivalent({ cobro: p.dia_cobro, periodicidad: p.periodicidad, meses: p.meses, importe: p.importe }));
  const grupoDe = (p: FilaPlan): string => {
    if (p.apartado?.trim()) return p.apartado.trim();
    // Un traspaso se aparta en la cuenta de la que sale; si sale de la principal, en la de destino
    if (p.tipo === 'traspaso' && p.cuenta_id != null && p.cuenta_id !== principal?.id) return nombre.get(p.cuenta_id) ?? 'Otra cuenta';
    if (p.tipo === 'traspaso' && p.contracuenta_id != null) return nombre.get(p.contracuenta_id) ?? 'Otra cuenta';
    if (a && alHogar.has(p.concepto.toLowerCase())) return 'Hogar';
    if (p.cuenta_id != null && p.cuenta_id !== principal?.id) return nombre.get(p.cuenta_id) ?? 'Otra cuenta';
    return principal ? `Se queda en ${principal.nombre}` : 'Sin cuenta';
  };

  const lineas: LineaReparto[] = filas.filter(p => p.tipo !== 'ingreso').map(p => {
    const n = p.estimado_meses && p.estimado_meses > 0 ? p.estimado_meses : 3;
    const estimado = p.estimado === 'media' && p.categoria_id != null;
    return {
      id: p.id, tipo: p.tipo as 'gasto' | 'traspaso', concepto: p.concepto, clase: p.clase, importe: p.importe, periodicidad: p.periodicidad,
      mensual: estimado ? mediaGastada(a, p.categoria_id!, p.cuenta_id, n, hoy) : mensual(p),
      estimado, estimado_meses: estimado ? n : null, con_categoria: p.categoria_id != null, apartado: p.apartado?.trim() || null, grupo: grupoDe(p),
      destino: p.tipo === 'traspaso' && p.contracuenta_id != null && p.cuenta_id != null && p.cuenta_id !== principal?.id ? nombre.get(p.contracuenta_id) ?? null : null,
    };
  }).filter(l => Math.abs(l.mensual) >= 0.005 || l.estimado);

  const porGrupo = new Map<string, LineaReparto[]>();
  for (const l of lineas) porGrupo.set(l.grupo, [...(porGrupo.get(l.grupo) ?? []), l]);
  const cuentaDe = (g: string) => {
    const n = g.toLowerCase();
    return cuentas.find(c => c.nombre.toLowerCase() === n) ?? (principal && g === `Se queda en ${principal.nombre}` ? principal : null);
  };
  const grupos: GrupoReparto[] = [...porGrupo].map(([nombreGrupo, ls]) => {
    const c = cuentaDe(nombreGrupo);
    return {
    nombre: nombreGrupo, queda: !!principal && nombreGrupo === `Se queda en ${principal.nombre}`,
    clase: c ? (c.tipo === 'ahorro' ? 'ahorro' : 'cuenta') : nombreGrupo.toLowerCase() === 'hogar' ? 'hogar' : 'otro',
    color: c?.color ?? null,
    total: r2(ls.reduce((t, l) => t + l.mensual, 0)), estimado: ls.some(l => l.estimado), lineas: ls,
  } satisfies GrupoReparto;
  }).sort((x, y) => Number(x.queda) - Number(y.queda) || y.total - x.total);

  const ingresos = filas.filter(p => p.tipo === 'ingreso').map(p => ({ concepto: p.concepto, mensual: mensual(p) })).filter(i => i.mensual > 0);
  const totalIngresos = r2(ingresos.reduce((t, i) => t + i.mensual, 0));
  const totalFijo = r2(grupos.reduce((t, g) => t + g.total, 0));
  const sugerencias = [...new Set([...cuentas.map(c => c.nombre), ...(a ? ['Hogar'] : []),
    ...(db.prepare("SELECT DISTINCT apartado FROM plan WHERE ambito_id = ? AND apartado IS NOT NULL AND apartado <> ''").all(amb) as { apartado: string }[]).map(r => r.apartado)])];
  return {
    grupos, ingresos, totalIngresos, totalFijo, libre: r2(totalIngresos - totalFijo), estimado: grupos.some(g => g.estimado),
    principal: principal?.nombre ?? null, sugerencias,
  };
}

/** Cambia «Se aparta en» y el importe estimado de una línea del plan */
export function guardarReparto(a: Ambito, planId: number, d: { apartado: string | null; estimado: boolean; estimado_meses: number | null }): boolean {
  const meses = d.estimado ? Math.min(24, Math.max(1, Math.round(d.estimado_meses ?? 3))) : null;
  return getDb().prepare('UPDATE plan SET apartado = ?, estimado = ?, estimado_meses = ? WHERE id = ? AND ambito_id = ?')
    .run(d.apartado?.trim().slice(0, 60) || null, d.estimado ? 'media' : null, meses, planId, idAmbito(a)).changes > 0;
}
