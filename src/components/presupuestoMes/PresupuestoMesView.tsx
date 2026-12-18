'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Copy, Pencil, Plus, Sigma } from 'lucide-react';
import Button, { IconButton } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import Section from '@/components/ui/Section';
import { CategoryBadge } from '@/components/ui/Chips';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PildoraMes } from '@/components/resumen/SelectorMes';
import { formatEUR } from '@/lib/format';
import { MESES } from '@/lib/mesesResumen';

type Scope = 'personal' | 'hogar';

interface Cat {
  id: number; nombre: string; color: string; icono: string | null;
  grupo_id: number | null; oculta: number; importe: number | null; gastado: number;
}
interface Grupo { id: number; nombre: string; color: string; icono: string | null; orden: number }
interface Datos {
  anio: number; mes: number; grupos: Grupo[]; categorias: Cat[]; sinCategoria: number;
  anterior: { anio: number; mes: number } | null;
  medias: Medias;
}
interface Medias { meses: number; desde: { anio: number; mes: number } | null; hasta: { anio: number; mes: number } | null; porCategoria: Record<number, number> }
const SIN_MEDIAS: Medias = { meses: 0, desde: null, hasta: null, porCategoria: {} };
/** «la media de los últimos 6 meses» */
const textoMedias = (m: Medias) => m.meses === 1 ? 'el gasto del mes anterior' : `la media de los últimos ${m.meses} meses`;
/** Lo que se propone a partir de la media: redondeado hacia arriba al euro */
const deMedia = (v: number) => String(Math.ceil(v - 0.005));

const clave = (anio: number, mes: number) => anio * 12 + (mes - 1);
const deClave = (k: number) => ({ anio: Math.floor(k / 12), mes: (k % 12) + 1 });
const nombreMes = (anio: number, mes: number) => `${MESES[mes - 1]} ${anio}`;
const enviar = (url: string, method: string, body: unknown) =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Las categorías agrupadas en el orden de Categorías; las que no tienen grupo, al final */
function agrupar(grupos: Grupo[], cats: Cat[]) {
  const ids = new Set(grupos.map(g => g.id));
  return [
    ...grupos.map(g => ({ key: `g${g.id}`, grupo: g as Grupo | null, items: cats.filter(c => c.grupo_id === g.id) })),
    { key: 'sin', grupo: null as Grupo | null, items: cats.filter(c => c.grupo_id == null || !ids.has(c.grupo_id)) },
  ].filter(b => b.items.length > 0);
}

/** Color de la barra: verde hasta el 85 %, ámbar hasta el 100 % y rojo al pasarse */
function colorBarra(gastado: number, importe: number) {
  if (importe <= 0) return gastado > 0.005 ? 'var(--money-out)' : 'var(--money-in)';
  const r = gastado / importe;
  return r > 1.0001 ? 'var(--money-out)' : r >= 0.85 ? '#c27c0e' : 'var(--money-in)';
}

function Barra({ gastado, importe, etiqueta }: { gastado: number; importe: number; etiqueta: string }) {
  const pct = importe > 0 ? Math.min(100, Math.max(0, (gastado / importe) * 100)) : gastado > 0 ? 100 : 0;
  return (
    <span className="block h-2 rounded-full overflow-hidden" style={{ background: 'var(--row-hover)' }}
      role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: colorBarra(gastado, importe) }} />
    </span>
  );
}

/** «Quedan 40 €» o «Te pasas 12 €» */
function Queda({ gastado, importe }: { gastado: number; importe: number }) {
  const q = importe - gastado;
  return q >= -0.005
    ? <span className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>Quedan {formatEUR(q)}</span>
    : <span className="whitespace-nowrap text-money-out font-medium">Te pasas {formatEUR(-q)}</span>;
}

// ── Crear o editar el presupuesto del mes: qué categorías entran y con qué importe ──

function ModalPresupuesto({ titulo, grupos, categorias, enfoque, medias, conMedias, onClose, onGuardar }: {
  titulo: string; grupos: Grupo[]; categorias: Cat[];
  /** Gasto medio de los meses anteriores por categoría */
  medias: Medias;
  /** Abrir ya relleno con las medias (crear el presupuesto con los valores medios) */
  conMedias?: boolean;
  /** Categoría a la que se lleva el foco al abrir (al editar una fila o añadir una de «Fuera del presupuesto») */
  enfoque?: number;
  onClose: () => void; onGuardar: (items: { categoria_id: number; importe: number }[]) => Promise<void>;
}) {
  // Las ocultas solo se ofrecen si ya estaban en el presupuesto
  const elegibles = useMemo(() => categorias.filter(c => !c.oculta || c.importe != null), [categorias]);
  const conMediaDe = (lista: Cat[]) => Object.fromEntries(lista.filter(c => medias.porCategoria[c.id] != null).map(c => [c.id, deMedia(medias.porCategoria[c.id])]));
  const [valores, setValores] = useState<Record<number, string | undefined>>(() => conMedias ? conMediaDe(elegibles) :
    Object.fromEntries(elegibles
      .filter(c => c.importe != null || c.id === enfoque)
      // La que se añade desde «Fuera del presupuesto» viene marcada con lo gastado (redondeado)
      .map(c => [c.id, c.importe != null ? String(c.importe) : String(Math.ceil(c.gastado))])));
  const [guardando, setGuardando] = useState(false);
  // Al editar una fila o añadir una categoría, el cursor va a su importe (después de que el Modal ponga su foco)
  useEffect(() => {
    if (enfoque == null) return;
    const t = setTimeout(() => {
      const el = document.getElementById(`pm-imp-${enfoque}`) as HTMLInputElement | null;
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
      el?.select();
    }, 60);
    return () => clearTimeout(t);
  }, [enfoque]);

  const elegidas = elegibles.filter(c => valores[c.id] !== undefined);
  const importeDe = (id: number) => Number(valores[id]);
  const malos = elegidas.filter(c => valores[c.id] === '' || !(Number.isFinite(importeDe(c.id)) && importeDe(c.id) >= 0));
  const total = elegidas.reduce((s, c) => s + (Number.isFinite(importeDe(c.id)) ? importeDe(c.id) : 0), 0);

  const marcar = (c: Cat, si: boolean) => setValores(v => {
    const n = { ...v };
    // Al añadir una categoría se propone lo gastado este mes (redondeado), si hay gasto
    if (si) n[c.id] = c.gastado > 0.005 ? String(Math.ceil(c.gastado)) : '';
    else delete n[c.id];
    return n;
  });

  async function guardar() {
    if (malos.length) return;
    setGuardando(true);
    await onGuardar(elegidas.map(c => ({ categoria_id: c.id, importe: importeDe(c.id) })));
    setGuardando(false);
  }

  return (
    <Modal title={titulo} onClose={onClose} width="600px"
      footer={<>
        <span className="mr-auto text-sm">
          <span style={{ color: 'var(--text-muted)' }}>Total previsto </span>
          <strong className="tabular-nums">{formatEUR(total)}</strong>
        </span>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={guardar} disabled={guardando || malos.length > 0}>{guardando ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); guardar(); }}>
        <p className="mb-4 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Marca las categorías que quieres controlar este mes y escribe cuánto prevés gastar como máximo en cada una.
        </p>
        {medias.meses > 0 && Object.keys(medias.porCategoria).length > 0 && (
          <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[var(--radius-control)] border px-3 py-2.5" style={{ borderColor: 'var(--divider)' }}>
            <span className="flex-1 min-w-48 text-[13px]" style={{ color: 'var(--text-secondary)' }}>
              Usa {textoMedias(medias)} ({rangoMedias(medias)}) en todas las categorías con gasto.
            </span>
            <Button size="sm" icon={<Sigma aria-hidden="true" />} onClick={() => setValores(conMediaDe(elegibles))}>Rellenar con la media</Button>
          </div>
        )}
        <div className="flex flex-col gap-4">
          {agrupar(grupos, elegibles).map(({ key, grupo, items }) => (
            <fieldset key={key}>
              <legend className="flex items-center gap-2 mb-1.5 text-sm font-semibold">
                {grupo && <CategoryBadge color={grupo.color} icono={grupo.icono} />}
                {grupo?.nombre ?? 'Sin grupo'}
              </legend>
              <ul className="rounded-[var(--radius-control)] border" style={{ borderColor: 'var(--divider)' }}>
                {items.map((c, i) => {
                  const dentro = valores[c.id] !== undefined;
                  const malo = malos.includes(c);
                  return (
                    <li key={c.id} className={`flex items-center gap-3 px-3 py-2 min-h-12 ${i ? 'border-t' : ''}`} style={{ borderColor: 'var(--divider)' }}>
                      <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                        <input type="checkbox" className="w-4 h-4 shrink-0 cursor-pointer" aria-label={`Incluir ${c.nombre}`} checked={dentro} onChange={e => marcar(c, e.target.checked)} />
                        <CategoryBadge color={c.color} icono={c.icono} />
                        <span className="min-w-0">
                          <span className="block truncate text-sm font-medium">{c.nombre}</span>
                          {(c.gastado > 0.005 || medias.porCategoria[c.id] != null) && (
                            <span className="block text-[12px]" style={{ color: 'var(--text-muted)' }}>
                              {[
                                c.gastado > 0.005 ? `Gastado este mes: ${formatEUR(c.gastado)}` : '',
                                medias.porCategoria[c.id] != null ? `Media ${medias.meses === 1 ? 'del mes anterior' : `${medias.meses} meses`}: ${formatEUR(medias.porCategoria[c.id])}` : '',
                              ].filter(Boolean).join(' · ')}
                            </span>
                          )}
                        </span>
                      </label>
                      {dentro && (
                        <span className="relative inline-flex items-center shrink-0">
                          <input className="fm-input !w-28 text-right !pr-7" type="number" inputMode="decimal" min="0" step="1" placeholder="0"
                            aria-label={`Importe previsto para ${c.nombre}`} aria-invalid={malo} value={valores[c.id]}
                            id={`pm-imp-${c.id}`}
                            onChange={e => setValores(v => ({ ...v, [c.id]: e.target.value }))} />
                          <span className="absolute right-2.5 text-sm pointer-events-none" style={{ color: 'var(--text-muted)' }} aria-hidden="true">€</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            </fieldset>
          ))}
        </div>
        {malos.length > 0 && <p className="mt-3 text-[13px] font-medium text-money-out" role="alert">Escribe el importe de {malos.map(c => c.nombre).join(', ')}.</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** «jun – nov 2026» */
function rangoMedias(m: Medias) {
  if (!m.desde || !m.hasta) return '';
  const corto = (x: { anio: number; mes: number }, conAnio: boolean) => `${MESES[x.mes - 1].slice(0, 3).toLowerCase()}${conAnio ? ` ${x.anio}` : ''}`;
  if (m.meses === 1) return corto(m.hasta, true);
  return `${corto(m.desde, m.desde.anio !== m.hasta.anio)} – ${corto(m.hasta, true)}`;
}

// ── Página ────────────────────────────────────────────────────────────────

export default function PresupuestoMesView({ scope, canEdit = true }: { scope: Scope; canEdit?: boolean }) {
  const toast = useToast();
  const api = scope === 'personal' ? '/api/personal/presupuesto-mes' : '/api/hogar/presupuesto-mes';
  const hoy = new Date();
  const kHoy = clave(hoy.getFullYear(), hoy.getMonth() + 1);
  const [k, setK] = useState(kHoy);
  const { anio, mes } = deClave(k);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [editar, setEditar] = useState<{ enfoque?: number; conMedias?: boolean } | null>(null);
  const [confirmarCopia, setConfirmarCopia] = useState(false);
  const [copiando, setCopiando] = useState(false);

  const cargar = useCallback(() => fetch(`${api}?anio=${anio}&mes=${mes}`)
    .then(res => res.json().then(d => (res.ok && d?.categorias ? d : null)).catch(() => null))
    .then((d: Datos | null) => setDatos(d ? { ...d, medias: d.medias ?? SIN_MEDIAS } : { anio, mes, grupos: [], categorias: [], sinCategoria: 0, anterior: null, medias: SIN_MEDIAS })), [api, anio, mes]);
  useEffect(() => { cargar(); }, [cargar]);
  // Mientras llegan los datos del mes elegido se muestra el esqueleto
  const cargando = !datos || datos.anio !== anio || datos.mes !== mes;

  // Del mes de hace dos años al de dentro de un año (el desplegable va del más reciente al más antiguo)
  const opciones = useMemo(() => {
    const desde = Math.min(kHoy - 24, k), hasta = Math.max(kHoy + 12, k);
    const out = [];
    for (let i = hasta; i >= desde; i--) { const m = deClave(i); out.push({ value: String(i), label: nombreMes(m.anio, m.mes) }); }
    return out;
  }, [kHoy, k]);

  async function guardar(items: { categoria_id: number; importe: number }[]) {
    const res = await enviar(api, 'POST', { anio, mes, accion: 'guardar', items });
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar', 'error'); return; }
    toast(items.length ? `Presupuesto de ${MESES[mes - 1].toLowerCase()} guardado` : `Presupuesto de ${MESES[mes - 1].toLowerCase()} vaciado`);
    setEditar(null);
    cargar();
  }

  async function copiar() {
    setConfirmarCopia(false);
    setCopiando(true);
    const res = await enviar(api, 'POST', { anio, mes, accion: 'copiar' });
    const d = await res.json().catch(() => ({}));
    setCopiando(false);
    if (!res.ok) { toast(d.error ?? 'No se pudo copiar', 'error'); return; }
    toast(`Copiado el presupuesto de ${nombreMes(d.anio, d.mes).toLowerCase()}`);
    cargar();
  }

  const cats = datos?.categorias ?? [];
  const enPresupuesto = cats.filter(c => c.importe != null);
  const fueraCats = cats.filter(c => c.importe == null && Math.abs(c.gastado) >= 0.005);
  const previsto = enPresupuesto.reduce((s, c) => s + (c.importe ?? 0), 0);
  const gastado = enPresupuesto.reduce((s, c) => s + c.gastado, 0);
  const fuera = fueraCats.reduce((s, c) => s + c.gastado, 0) + (datos?.sinCategoria ?? 0);
  const queda = previsto - gastado;
  const pasadas = enPresupuesto.filter(c => c.gastado - (c.importe ?? 0) > 0.005).length;
  const hayPresupuesto = enPresupuesto.length > 0;
  const nombreMesMin = MESES[mes - 1].toLowerCase();
  const anterior = datos?.anterior;
  const medias = datos?.medias ?? SIN_MEDIAS;
  const hayMedias = medias.meses > 0 && Object.keys(medias.porCategoria).length > 0;

  const pildora = <PildoraMes id="presupuesto-mes" opciones={opciones} valor={String(k)} onCambiar={v => setK(Number(v))} />;
  const editable = canEdit && !cargando && cats.length > 0;
  // Como en el Previsto: el selector de mes, un botón secundario y el botón de añadir
  const acciones = (
    <>
      {pildora}
      {editable && (
        <button type="button" className="fm-res-btn" disabled={!anterior || copiando}
          title={anterior ? `Copiar el presupuesto de ${nombreMes(anterior.anio, anterior.mes).toLowerCase()}` : 'No hay ningún mes anterior con presupuesto'}
          aria-label="Copiar mes anterior" onClick={() => (hayPresupuesto ? setConfirmarCopia(true) : copiar())}>
          <Copy aria-hidden="true" /><span>Copiar mes anterior</span>
        </button>
      )}
      {editable && (
        <Button variant="add" icon={hayPresupuesto ? <Pencil aria-hidden="true" /> : <Plus aria-hidden="true" />} onClick={() => setEditar({})} compactOnMobile>
          {hayPresupuesto ? 'Editar presupuesto' : 'Crear presupuesto'}
        </Button>
      )}
    </>
  );

  return (
    <div>
      <PageHeader title="Presupuesto" subtitle="Cuánto prevés gastar como máximo en cada categoría, mes a mes" actions={acciones} stackOnMobile />

      {cargando || !datos ? <SkeletonRows rows={6} /> : cats.length === 0 ? (
        <section className="fm-card">
          <EmptyState title="Sin categorías" text="El presupuesto se hace por categorías. Crea primero tus categorías de gasto."
            action={canEdit ? <Button variant="primary" href={`/${scope}/gestion`}>Ir a Categorías</Button> : undefined} />
        </section>
      ) : !hayPresupuesto ? (
        <section className="fm-card">
          <EmptyState title={`Sin presupuesto para ${nombreMesMin}`}
            text={`Elige las categorías que quieres controlar en ${nombreMesMin} y cuánto prevés gastar en cada una${anterior ? `, copia el de ${nombreMes(anterior.anio, anterior.mes).toLowerCase()}` : ''}${hayMedias ? `${anterior ? ',' : ''} o empieza con ${textoMedias(medias)}` : ''}.`}
            action={canEdit ? (
              <span className="flex flex-wrap justify-center gap-2">
                {/* Los mismos botones que la cabecera */}
                {anterior && (
                  <button type="button" className="fm-res-btn fm-res-btn-texto" onClick={copiar} disabled={copiando}>
                    <Copy aria-hidden="true" /><span>Copiar {nombreMes(anterior.anio, anterior.mes).toLowerCase()}</span>
                  </button>
                )}
                {hayMedias && (
                  <button type="button" className="fm-res-btn fm-res-btn-texto" onClick={() => setEditar({ conMedias: true })}
                    title={`Con ${textoMedias(medias)} (${rangoMedias(medias)})`}>
                    <Sigma aria-hidden="true" /><span>{medias.meses === 1 ? 'Con el mes anterior' : `Con la media de ${medias.meses} meses`}</span>
                  </button>
                )}
                <Button variant="add" icon={<Plus aria-hidden="true" />} onClick={() => setEditar({})}>Crear presupuesto</Button>
              </span>
            ) : undefined} />
          <p className="px-4 pb-4 text-center text-[13px]" style={{ color: 'var(--text-muted)' }}>
            Los gastos fijos e ingresos de cada mes están en <Link href={`/${scope}/plan?ver=previsto`} className="underline">Previsto</Link>.
          </p>
        </section>
      ) : (
        <>
          <Summary label={`Presupuesto de ${nombreMesMin}`} value={formatEUR(previsto)}
            note={`${enPresupuesto.length} categoría${enPresupuesto.length !== 1 ? 's' : ''}`}
            stats={[
              { label: 'Gastado', value: formatEUR(gastado), tone: 'out', sub: `${previsto > 0 ? Math.round((gastado / previsto) * 100) : 0} % del presupuesto` },
              queda >= -0.005
                ? { label: 'Queda', value: formatEUR(queda), tone: 'in', sub: pasadas ? `Te pasas en ${pasadas} categoría${pasadas !== 1 ? 's' : ''}` : 'Dentro del presupuesto' }
                : { label: 'Te pasas', value: formatEUR(-queda), tone: 'out', sub: `En ${pasadas} categoría${pasadas !== 1 ? 's' : ''}` },
              { label: 'Fuera del presupuesto', value: formatEUR(fuera), sub: 'en otras categorías' },
            ]} />

          {agrupar(datos.grupos, enPresupuesto).map(({ key, grupo, items }) => {
            const gPrev = items.reduce((s, c) => s + (c.importe ?? 0), 0);
            const gGast = items.reduce((s, c) => s + c.gastado, 0);
            return (
              <Section key={key} id={`pres-${key}`} title={grupo?.nombre ?? 'Sin grupo'} count={items.length} color={grupo?.color}
                total={<>{formatEUR(gGast)}<span style={{ color: 'var(--text-muted)' }}> de {formatEUR(gPrev)}</span></>}>
                <ul>
                  {items.map((c, i) => (
                    <li key={c.id} className={`flex items-center gap-3 px-4 sm:px-5 py-3 ${i ? 'border-t' : ''}`} style={{ borderColor: 'var(--divider)' }}>
                      <CategoryBadge color={c.color} icono={c.icono} />
                      <span className="flex-1 min-w-0">
                        <span className="flex items-baseline justify-between gap-3">
                          <span className="font-medium truncate">{c.nombre}</span>
                          <span className="text-sm tabular-nums whitespace-nowrap">
                            {formatEUR(c.gastado)}<span style={{ color: 'var(--text-muted)' }}> de </span><strong>{formatEUR(c.importe ?? 0)}</strong>
                          </span>
                        </span>
                        <span className="block mt-1.5"><Barra gastado={c.gastado} importe={c.importe ?? 0} etiqueta={`${c.nombre}: gastado sobre lo previsto`} /></span>
                        <span className="flex justify-between gap-3 mt-1 text-[13px] tabular-nums">
                          <span className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>Previsto {formatEUR(c.importe ?? 0)}</span>
                          <Queda gastado={c.gastado} importe={c.importe ?? 0} />
                        </span>
                      </span>
                      {canEdit && <IconButton label={`Cambiar lo previsto para ${c.nombre}`} onClick={() => setEditar({ enfoque: c.id })}><Pencil /></IconButton>}
                    </li>
                  ))}
                </ul>
              </Section>
            );
          })}

          {(fueraCats.length > 0 || datos.sinCategoria !== 0) && (
            <Section id="pres-fuera" title="Fuera del presupuesto" count={fueraCats.length} total={formatEUR(fuera)} tone="neutral">
              <ul>
                {fueraCats.map((c, i) => (
                  <li key={c.id} className={`flex items-center gap-3 px-4 sm:px-5 py-2 min-h-14 ${i ? 'border-t' : ''}`} style={{ borderColor: 'var(--divider)' }}>
                    <CategoryBadge color={c.color} icono={c.icono} />
                    <span className="flex-1 truncate">{c.nombre}</span>
                    <span className="text-sm tabular-nums">{formatEUR(c.gastado)}</span>
                    {canEdit && <Button size="sm" variant="add" icon={<Plus aria-hidden="true" />} onClick={() => setEditar({ enfoque: c.id })} aria-label={`Añadir ${c.nombre} al presupuesto`}>Añadir</Button>}
                  </li>
                ))}
                {datos.sinCategoria !== 0 && (
                  <li className={`flex items-center gap-3 px-4 sm:px-5 py-2 min-h-14 ${fueraCats.length ? 'border-t' : ''}`} style={{ borderColor: 'var(--divider)', color: 'var(--text-muted)' }}>
                    <span className="flex-1">Sin categoría</span>
                    <span className="text-sm tabular-nums">{formatEUR(datos.sinCategoria)}</span>
                  </li>
                )}
              </ul>
            </Section>
          )}
        </>
      )}

      {editar && datos && (
        <ModalPresupuesto titulo={`Presupuesto de ${nombreMes(anio, mes).toLowerCase()}`} grupos={datos.grupos} categorias={datos.categorias}
          enfoque={editar.enfoque} medias={medias} conMedias={editar.conMedias} onClose={() => setEditar(null)} onGuardar={guardar} />
      )}
      {confirmarCopia && anterior && (
        <ConfirmDialog
          message={`¿Sustituir el presupuesto de ${nombreMes(anio, mes).toLowerCase()} por el de ${nombreMes(anterior.anio, anterior.mes).toLowerCase()}?`}
          detail="Las categorías e importes de este mes se cambian por los de ese mes."
          confirmLabel="Copiar" danger={false} onConfirm={copiar} onCancel={() => setConfirmarCopia(false)} />
      )}
    </div>
  );
}
