'use client';

import { useRef, useState, type CSSProperties } from 'react';
import Link from 'next/link';
import type { EstadisticasData } from '@/lib/db';
import { autoText } from '@/components/ColorDots';
import { MonthYearInput } from '@/components/MonthYearInput';
import PageHeader from '@/components/ui/PageHeader';
import { CategoryBadge } from '@/components/ui/Chips';
import CategoryIconGlyph from '@/components/CategoryIconGlyph';
import { formatEUR } from '@/lib/format';

type Scope = 'hogar' | 'personal';
type Periodo = '1' | '3' | '6' | '12' | 'anio' | 'todo' | 'custom';

const PERIODOS: { value: Periodo; label: string }[] = [
  { value: '1', label: '1 mes' },
  { value: '3', label: '3 meses' },
  { value: '6', label: '6 meses' },
  { value: '12', label: '12 meses' },
  { value: 'anio', label: 'Este año' },
  { value: 'todo', label: 'Todo' },
  { value: 'custom', label: 'Personalizado' },
];

const fmt = (n: number) => formatEUR(n);
const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const pct = (parte: number, total: number) => (total > 0 ? Math.round((parte / total) * 100) : 0);

function rango(p: Periodo, disponibles: string[], desde: string, hasta: string): URLSearchParams {
  const q = new URLSearchParams();
  if (p === 'todo') q.set('todo', '1');
  else if (p === 'anio') { const y = new Date().getFullYear(); q.set('desde', `${y}-01`); q.set('hasta', `${y}-12`); }
  else if (p === 'custom') {
    const [a, b] = desde && hasta && desde > hasta ? [hasta, desde] : [desde, hasta];
    if (a) q.set('desde', a);
    if (b) q.set('hasta', b);
  } else if (disponibles.length) {
    const n = Number(p);
    q.set('desde', disponibles[Math.max(0, disponibles.length - n)]);
    q.set('hasta', disponibles[disponibles.length - 1]);
  }
  return q;
}

const FiltroIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M3 5h18l-7 8.5V19l-4 2v-7.5L3 5Z" />
  </svg>
);

/** Píldora «▲ 12 %» del último mes frente a la media de la categoría (gastar más es malo) */
function VsMedia({ ultimo, media }: { ultimo: number; media: number }) {
  if (media <= 0) return null;
  const p = Math.round(((ultimo - media) / media) * 100);
  if (p === 0) return <span className="fm-var" title="Igual que la media">= media</span>;
  const sube = p > 0;
  const texto = `${Math.abs(p)} %`;
  return (
    <span className={`fm-var ${sube ? 'fm-var-mal' : 'fm-var-bien'}`} title={`${texto} ${sube ? 'por encima' : 'por debajo'} de la media`}>
      <span aria-hidden="true">{sube ? '▲' : '▼'}</span>
      <span className="sr-only">{sube ? 'por encima de la media' : 'por debajo de la media'}</span> {texto}
    </span>
  );
}

interface Props {
  scope: Scope;
  initial: EstadisticasData;
}

export default function EstadisticasView({ scope, initial }: Props) {
  const apiUrl = scope === 'hogar' ? '/api/estadisticas' : '/api/personal/estadisticas';
  const disponibles = initial.disponibles ?? [];
  const categoriasDisponibles = initial.categoriasDisponibles ?? [];
  const periodoInicial: Periodo = disponibles.length > 6 ? '6' : 'todo';

  const [data, setData] = useState(initial);
  const [periodo, setPeriodo] = useState<Periodo>(periodoInicial);
  const [desde, setDesde] = useState(disponibles[0] ?? '');
  const [hasta, setHasta] = useState(disponibles[disponibles.length - 1] ?? '');
  const [seleccion, setSeleccion] = useState<string[]>([]);
  const [verCategorias, setVerCategorias] = useState(false);
  /** Ver el reparto y el detalle por categoría o por grupo de categorías */
  const [vista, setVista] = useState<'categoria' | 'grupo'>('categoria');
  const [cargando, setCargando] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const years = [...new Set([...disponibles.map(d => Number(d.slice(0, 4))), new Date().getFullYear()])].sort();

  async function cargar(next: { periodo?: Periodo; desde?: string; hasta?: string; seleccion?: string[] }) {
    const p = next.periodo ?? periodo;
    const d = next.desde ?? desde;
    const h = next.hasta ?? hasta;
    const s = next.seleccion ?? seleccion;
    if (next.periodo !== undefined) setPeriodo(p);
    if (next.desde !== undefined) setDesde(d);
    if (next.hasta !== undefined) setHasta(h);
    if (next.seleccion !== undefined) setSeleccion(s);

    const q = rango(p, disponibles, d, h);
    s.forEach(c => q.append('cat', c));
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setCargando(true);
    try {
      const res = await fetch(`${apiUrl}?${q}`, { signal: ctrl.signal });
      if (res.ok) setData(await res.json());
    } catch (err) {
      if ((err as Error).name !== 'AbortError') console.error(err);
    } finally {
      if (abortRef.current === ctrl) setCargando(false);
    }
  }

  function toggleCategoria(nombre: string) {
    cargar({ seleccion: seleccion.includes(nombre) ? seleccion.filter(c => c !== nombre) : [...seleccion, nombre] });
  }

  const labels = data.mesesLabels;
  const claves = data.mesesKeys ?? [];
  const cats = data.categorias;
  const n = labels.length;
  const totalPeriodo = cats.reduce((s, c) => s + c.total, 0);
  const porMes = labels.map((_, i) => cats.reduce((s, c) => s + (c.totalesPorMes[i] ?? 0), 0));
  const mediaMes = n > 0 ? totalPeriodo / n : 0;
  const maxMes = Math.max(...porMes, 1);
  const iMax = porMes.indexOf(Math.max(...porMes));
  const principal = cats.reduce<typeof cats[number] | null>((m, c) => (!m || c.total > m.total ? c : m), null);
  const grupos = data.grupos ?? [];
  const hayGrupos = grupos.length > 0;
  const porGrupo = vista === 'grupo' && hayGrupos;
  // Por grupo: se suman sus categorías; las que no tienen grupo van juntas en «Sin grupo»
  const agrupadas = porGrupo
    ? [...grupos, { id: null, nombre: 'Sin grupo', color: '#94a3b8', icono: null }].map(g => {
      const suyas = cats.filter(c => (grupos.some(x => x.id === c.grupo_id) ? c.grupo_id : null) === g.id);
      const totalesPorMes = labels.map((_, i) => suyas.reduce((s, c) => s + (c.totalesPorMes[i] ?? 0), 0));
      const total = suyas.reduce((s, c) => s + c.total, 0);
      return { categoria: g.nombre, color: g.color, icono: g.icono, totalesPorMes, total, promedio: n > 0 ? total / n : 0, nCats: suyas.length };
    }).filter(g => g.total > 0)
    : null;
  const ordenadas = [...(agrupadas ?? cats)].sort((a, b) => b.total - a.total);
  const maxCat = ordenadas[0]?.total || 1;
  const nombreVista = porGrupo ? 'grupo' : 'categoría';
  const variosAnios = new Set(claves.map(k => k.slice(0, 4))).size > 1;
  const corto = (i: number) => {
    const k = claves[i];
    if (!k) return labels[i];
    const m = MESES_CORTOS[Number(k.slice(5, 7)) - 1];
    return variosAnios && (i === 0 || k.endsWith('-01')) ? `${m} ${k.slice(2, 4)}` : m;
  };
  // Con muchos meses no caben todas las etiquetas: se enseña una de cada `paso`
  const paso = Math.ceil(n / 12);

  const hayFiltros = seleccion.length > 0 || periodo !== periodoInicial;
  const textoCategorias = seleccion.length === 0 ? 'Todas las categorías' : seleccion.length === 1 ? seleccion[0] : `${seleccion.length} categorías`;

  const kpis = cats.length === 0 ? [] : [
    { label: 'Gastado en el periodo', valor: fmt(totalPeriodo), nota: `${n} mes${n !== 1 ? 'es' : ''} · ${cats.length} categoría${cats.length !== 1 ? 's' : ''}` },
    { label: 'Media al mes', valor: fmt(mediaMes), nota: 'Suma de todas las categorías' },
    { label: 'Mes más caro', valor: n > 0 ? labels[iMax] : '—', nota: n > 0 ? fmt(porMes[iMax]) : '' },
    { label: 'Se lleva más', valor: principal?.categoria ?? '—', nota: principal ? `${fmt(principal.total)} · ${pct(principal.total, totalPeriodo)} % del total` : '' },
  ];

  return (
    <div>
      <Link href={`/${scope}`} className="inline-flex lg:hidden items-center gap-1.5 mb-3 text-sm font-medium min-h-11 hover:underline" style={{ color: 'var(--text-secondary)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>
        Volver a Resumen
      </Link>
      <PageHeader title="Estadísticas" subtitle="En qué se va el dinero, mes a mes y por categoría" />

      {disponibles.length === 0 ? (
        <div className="flex items-center justify-center h-64">
          <p className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>Sin datos — añade meses para ver estadísticas</p>
        </div>
      ) : (
        <div className="flex flex-col gap-6 [&_section]:mb-0">
          {/* ── Filtros a la vista ── */}
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="fm-est-periodos" role="group" aria-label="Periodo">
                {PERIODOS.map(p => (
                  <button key={p.value} type="button" aria-pressed={periodo === p.value} onClick={() => cargar({ periodo: p.value })}>
                    {p.label}
                  </button>
                ))}
              </div>
              <span className="hidden sm:block flex-1" />
              {hayFiltros && (
                <button type="button" className="fm-est-limpiar" onClick={() => cargar({ periodo: periodoInicial, seleccion: [] })}>Limpiar filtros</button>
              )}
              {categoriasDisponibles.length > 0 && (
                <button type="button" className="fm-res-btn fm-est-catbtn" aria-expanded={verCategorias} aria-controls="est-categorias"
                  onClick={() => setVerCategorias(v => !v)}>
                  <FiltroIcon /><span>{textoCategorias}</span>
                  {seleccion.length > 0 && <b className="fm-est-cuenta" aria-hidden="true">{seleccion.length}</b>}
                </button>
              )}
            </div>
            <p className="sr-only" aria-live="polite">{cargando ? 'Actualizando…' : ''}</p>

            {periodo === 'custom' && (
              <div className="flex flex-wrap items-end gap-3">
                <div className="w-full sm:w-56">
                  <p className="fm-label">Desde</p>
                  <MonthYearInput value={desde} onChange={v => cargar({ desde: v })} years={years} ariaLabel="Desde" className="fm-est-select" />
                </div>
                <div className="w-full sm:w-56">
                  <p className="fm-label">Hasta</p>
                  <MonthYearInput value={hasta} onChange={v => cargar({ hasta: v })} years={years} ariaLabel="Hasta" className="fm-est-select" />
                </div>
              </div>
            )}

            {verCategorias && categoriasDisponibles.length > 0 && (
              <div id="est-categorias" className="fm-card px-4 sm:px-5 py-4">
                <div className="flex items-center justify-between gap-3 mb-3">
                  <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Elige qué categorías ver. Sin elegir ninguna se ven todas.</p>
                  {seleccion.length > 0 && (
                    <button type="button" onClick={() => cargar({ seleccion: [] })} className="fm-est-limpiar shrink-0">Todas</button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Categorías">
                  {categoriasDisponibles.map(c => {
                    const activa = seleccion.includes(c.nombre);
                    return (
                      <button key={c.nombre} type="button" aria-pressed={activa} onClick={() => toggleCategoria(c.nombre)}
                        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold border transition-colors cursor-pointer min-h-[32px]"
                        style={activa
                          ? { background: c.color, color: autoText(c.color), borderColor: c.color }
                          : { background: 'transparent', color: 'var(--text-secondary)', borderColor: 'var(--btn-border)' }}>
                        {!activa && <CategoryIconGlyph iconId={c.icono} className="w-3.5 h-3.5" style={{ color: c.color }} />}
                        {c.nombre}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          <div className={`flex flex-col gap-6 transition-opacity ${cargando ? 'opacity-60' : ''}`}>
            {cats.length === 0 ? (
              <div className="fm-card p-10 text-center">
                <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>Sin gastos para estos filtros</p>
                <p className="text-sm mt-1" style={{ color: 'var(--text-secondary)' }}>Prueba con otro periodo u otras categorías.</p>
              </div>
            ) : (
              <>
                {/* ── Cifras del periodo: franja en escritorio, tarjetas en el móvil ── */}
                <section className="fm-kpis fm-kpis-est !mb-0" aria-label="Cifras del periodo">
                  {kpis.map(k => (
                    <div key={k.label} className="fm-kpi">
                      <p className="fm-kpi-label">{k.label}</p>
                      <p className="fm-kpi-value tabular-nums" style={{ color: 'var(--text-primary)' }}>{k.valor}</p>
                      <p className="fm-kpi-note tabular-nums">{k.nota}</p>
                    </div>
                  ))}
                </section>
                <div className="grid grid-cols-2 gap-3 lg:hidden">
                  {kpis.map(k => (
                    <div key={k.label} className="fm-card p-4 min-w-0">
                      <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>{k.label}</p>
                      <p className="text-xl font-semibold tabular-nums truncate mt-1" style={{ color: 'var(--text-primary)' }}>{k.valor}</p>
                      <p className="text-xs tabular-nums mt-0.5 truncate" style={{ color: 'var(--text-muted)' }}>{k.nota}</p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-6">
                  {/* ── Gasto por mes: columnas rayadas, la última en color ── */}
                  <section className="fm-card p-5 sm:p-6 flex flex-col" aria-labelledby="est-meses">
                    <div className="flex items-baseline justify-between gap-3 mb-6">
                      <h2 id="est-meses" className="font-semibold text-lg" style={{ color: 'var(--text-primary)' }}>Gasto por mes</h2>
                      <span className="text-[13px] tabular-nums" style={{ color: 'var(--text-muted)' }}>Media {fmt(mediaMes)}</span>
                    </div>
                    <div className="fm-est-cols-wrap">
                      <ul className="fm-est-cols" style={{ '--gap': n > 12 ? '4px' : '10px' } as CSSProperties}>
                        {porMes.map((v, i) => {
                          const ultimo = i === n - 1;
                          return (
                            <li key={labels[i]} className={ultimo ? 'is-ultimo' : undefined} style={{ '--h': `${(v / maxMes) * 88}%` } as CSSProperties}
                              title={`${labels[i]}: ${fmt(v)}`}>
                              {(ultimo || (i === iMax && n <= 12)) && <span className="fm-est-col-v tabular-nums" aria-hidden="true">{fmt(v)}</span>}
                              <span className="sr-only">{labels[i]}: {fmt(v)}</span>
                            </li>
                          );
                        })}
                      </ul>
                      {mediaMes > 0 && <span className="fm-est-media" style={{ '--h': `${(mediaMes / maxMes) * 88}%` } as CSSProperties} aria-hidden="true" />}
                    </div>
                    <div className="fm-est-eje" style={{ '--gap': n > 12 ? '4px' : '10px' } as CSSProperties} aria-hidden="true">
                      {labels.map((l, i) => <span key={l}>{i % paso === 0 || i === n - 1 ? corto(i) : ''}</span>)}
                    </div>
                  </section>

                  {/* ── Reparto por categoría ── */}
                  <section className="fm-card p-5 sm:p-6" aria-labelledby="est-reparto">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                      <h2 id="est-reparto" className="font-semibold text-lg" style={{ color: 'var(--text-primary)' }}>Reparto por {nombreVista}</h2>
                      {hayGrupos ? (
                        <div className="fm-est-periodos" role="group" aria-label="Ver por">
                          <button type="button" aria-pressed={!porGrupo} onClick={() => setVista('categoria')}>Categorías</button>
                          <button type="button" aria-pressed={porGrupo} onClick={() => setVista('grupo')}>Grupos</button>
                        </div>
                      ) : (
                        <span className="text-[13px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{fmt(totalPeriodo)}</span>
                      )}
                    </div>
                    <div className="fm-est-reparto" aria-hidden="true">
                      {ordenadas.map(c => <i key={c.categoria} style={{ flexGrow: c.total, background: c.color }} title={`${c.categoria}: ${pct(c.total, totalPeriodo)} %`} />)}
                    </div>
                    <ul className="mt-5 space-y-3.5">
                      {ordenadas.map(c => (
                        <li key={c.categoria} className="flex items-center gap-3">
                          <CategoryBadge color={c.color} icono={c.icono} />
                          <span className="flex-1 min-w-0">
                            <span className="flex items-baseline justify-between gap-3">
                              <span className="text-[15px] font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                                {c.categoria}
                                {'nCats' in c && <span className="text-[13px] font-normal ml-1.5" style={{ color: 'var(--text-muted)' }}>{c.nCats as number} categoría{c.nCats !== 1 ? 's' : ''}</span>}
                              </span>
                              <span className="text-[15px] font-semibold tabular-nums shrink-0" style={{ color: 'var(--text-primary)' }}>{fmt(c.total)}</span>
                            </span>
                            <span className="flex items-center gap-2 mt-1.5">
                              <span className="fm-hatch flex-1"><span style={{ width: `${(c.total / maxCat) * 100}%`, '--c': c.color } as CSSProperties} /></span>
                              <span className="text-[12px] tabular-nums w-9 text-right" style={{ color: 'var(--text-muted)' }}>{pct(c.total, totalPeriodo)} %</span>
                            </span>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>

                {/* ── Detalle por categoría: minicolumnas rayadas ── */}
                <section aria-labelledby="est-detalle">
                  <h2 id="est-detalle" className="font-semibold text-lg mb-4" style={{ color: 'var(--text-primary)' }}>Detalle por {nombreVista}</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-4 lg:gap-6">
                    {ordenadas.map(c => {
                      const max = Math.max(...c.totalesPorMes, 1);
                      const ultimo = c.totalesPorMes[n - 1] ?? 0;
                      return (
                        <article key={c.categoria} className="fm-card p-5" style={{ '--c': c.color } as CSSProperties} aria-label={c.categoria}>
                          <div className="flex items-start justify-between gap-3">
                            <span className="flex items-center gap-2 font-semibold min-w-0" style={{ color: 'var(--text-primary)' }}>
                              <CategoryBadge color={c.color} icono={c.icono} /><span className="truncate">{c.categoria}</span>
                            </span>
                            <span className="text-lg font-semibold tabular-nums shrink-0" style={{ color: 'var(--text-primary)' }}>{fmt(c.total)}</span>
                          </div>
                          <p className="text-[13px] tabular-nums mt-1.5" style={{ color: 'var(--text-muted)' }}>
                            Media {fmt(c.promedio)}/mes · {pct(c.total, totalPeriodo)} % del total
                          </p>
                          <ul className="fm-est-mini mt-4" style={{ '--gap': n > 12 ? '2px' : '4px' } as CSSProperties}>
                            {c.totalesPorMes.map((v, i) => (
                              <li key={labels[i]} className={i === n - 1 ? 'is-ultimo' : undefined} style={{ '--h': `${(v / max) * 100}%` } as CSSProperties} title={`${labels[i]}: ${fmt(v)}`}>
                                <span className="sr-only">{labels[i]}: {v > 0 ? fmt(v) : 'sin gasto'}</span>
                              </li>
                            ))}
                          </ul>
                          <div className="fm-est-eje fm-est-eje-mini" style={{ '--gap': n > 12 ? '2px' : '4px' } as CSSProperties} aria-hidden="true">
                            {labels.map((l, i) => <span key={l}>{i === 0 || i === n - 1 ? corto(i) : ''}</span>)}
                          </div>
                          {n > 1 && (
                            <p className="flex flex-wrap items-center gap-x-1 text-[13px] tabular-nums mt-3 pt-3" style={{ color: 'var(--text-secondary)', borderTop: '1px solid var(--divider)' }}>
                              {labels[n - 1]}: <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>{fmt(ultimo)}</strong>
                              <VsMedia ultimo={ultimo} media={c.promedio} />
                            </p>
                          )}
                        </article>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
