'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Copy } from 'lucide-react';
import Button from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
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
}

const clave = (anio: number, mes: number) => anio * 12 + (mes - 1);
const deClave = (k: number) => ({ anio: Math.floor(k / 12), mes: (k % 12) + 1 });
const nombreMes = (anio: number, mes: number) => `${MESES[mes - 1]} ${anio}`;
const enviar = (url: string, method: string, body: unknown) =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/** Color de la barra: verde hasta el 85 %, ámbar hasta el 100 % y rojo al pasarse */
function colorBarra(gastado: number, importe: number) {
  if (importe <= 0) return gastado > 0.005 ? 'var(--money-out)' : 'var(--money-in)';
  const r = gastado / importe;
  return r > 1.0001 ? 'var(--money-out)' : r >= 0.85 ? '#c27c0e' : 'var(--money-in)';
}

function Barra({ gastado, importe, etiqueta }: { gastado: number; importe: number; etiqueta: string }) {
  const pct = importe > 0 ? Math.min(100, Math.max(0, (gastado / importe) * 100)) : gastado > 0 ? 100 : 0;
  return (
    <span className="block h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--row-hover)' }}
      role="progressbar" aria-label={etiqueta} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
      <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: colorBarra(gastado, importe) }} />
    </span>
  );
}

/** «Quedan 40 €» o «Te pasas 12 €» */
function Queda({ gastado, importe }: { gastado: number; importe: number }) {
  const q = importe - gastado;
  return q >= -0.005
    ? <span style={{ color: 'var(--text-muted)' }}>Quedan {formatEUR(q)}</span>
    : <span className="text-money-out font-medium">Te pasas {formatEUR(-q)}</span>;
}

/** Importe editable: se guarda al salir del campo o con Intro; vacío quita el presupuesto */
function CampoImporte({ cat, disabled, onGuardar }: { cat: Cat; disabled: boolean; onGuardar: (cat: Cat, valor: string) => Promise<boolean> }) {
  const inicial = cat.importe == null ? '' : String(cat.importe);
  // El padre le da una key con el importe guardado: al cambiar, el campo se reinicia
  const [valor, setValor] = useState(inicial);
  const guardar = async () => {
    if (valor.trim() === inicial) return;
    if (!(await onGuardar(cat, valor.trim()))) setValor(inicial);
  };
  return (
    <span className="relative inline-flex items-center">
      <input className="fm-input !w-28 text-right !pr-7" type="number" inputMode="decimal" min="0" step="1" placeholder="—"
        aria-label={`Presupuesto de ${cat.nombre}`} value={valor} disabled={disabled}
        onChange={e => setValor(e.target.value)} onBlur={guardar}
        onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') { setValor(inicial); } }} />
      <span className="absolute right-2.5 text-sm pointer-events-none" style={{ color: 'var(--text-muted)' }} aria-hidden="true">€</span>
    </span>
  );
}

export default function PresupuestoMesView({ scope, canEdit = true }: { scope: Scope; canEdit?: boolean }) {
  const toast = useToast();
  const api = scope === 'personal' ? '/api/personal/presupuesto-mes' : '/api/hogar/presupuesto-mes';
  const hoy = new Date();
  const kHoy = clave(hoy.getFullYear(), hoy.getMonth() + 1);
  const [k, setK] = useState(kHoy);
  const { anio, mes } = deClave(k);
  const [datos, setDatos] = useState<Datos | null>(null);
  const [plegados, setPlegados] = useState<Set<string>>(new Set());
  const [confirmarCopia, setConfirmarCopia] = useState(false);
  const [copiando, setCopiando] = useState(false);

  const cargar = useCallback(() => fetch(`${api}?anio=${anio}&mes=${mes}`)
    .then(res => res.json().then(d => (res.ok && d?.categorias ? d : null)).catch(() => null))
    .then((d: Datos | null) => setDatos(d ?? { anio, mes, grupos: [], categorias: [], sinCategoria: 0, anterior: null })), [api, anio, mes]);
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

  async function guardarImporte(cat: Cat, valor: string): Promise<boolean> {
    const importe = valor === '' ? null : Number(valor);
    if (importe !== null && !(Number.isFinite(importe) && importe >= 0)) { toast('Escribe un importe válido', 'error'); return false; }
    const res = await enviar(api, 'PUT', { anio, mes, categoria_id: cat.id, importe });
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar', 'error'); return false; }
    // Se actualiza en el sitio para no perder el foco al pasar al siguiente campo
    setDatos(d => d && { ...d, categorias: d.categorias.map(c => c.id === cat.id ? { ...c, importe: importe === null ? null : Math.round(importe * 100) / 100 } : c) });
    return true;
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
  const conPresupuesto = cats.filter(c => c.importe != null);
  const presupuestado = conPresupuesto.reduce((s, c) => s + (c.importe ?? 0), 0);
  const gastadoCon = conPresupuesto.reduce((s, c) => s + c.gastado, 0);
  const fuera = cats.filter(c => c.importe == null).reduce((s, c) => s + c.gastado, 0) + (datos?.sinCategoria ?? 0);
  const queda = presupuestado - gastadoCon;
  const pasadas = conPresupuesto.filter(c => c.gastado - (c.importe ?? 0) > 0.005).length;

  // Bloques por grupo, en el orden de Categorías; las categorías sin grupo, al final
  const bloques = useMemo(() => {
    if (!datos) return [];
    const out = datos.grupos.map(g => ({ key: `g${g.id}`, grupo: g as Grupo | null, items: datos.categorias.filter(c => c.grupo_id === g.id) }));
    const ids = new Set(datos.grupos.map(g => g.id));
    out.push({ key: 'sin', grupo: null, items: datos.categorias.filter(c => c.grupo_id == null || !ids.has(c.grupo_id)) });
    return out.filter(b => b.items.length > 0);
  }, [datos]);

  const plegar = (key: string) => setPlegados(p => { const n = new Set(p); if (n.has(key)) n.delete(key); else n.add(key); return n; });
  const anterior = datos?.anterior;
  const botonCopiar = canEdit && (
    <Button icon={<Copy aria-hidden="true" />} disabled={!anterior || copiando}
      title={anterior ? `Copiar el presupuesto de ${nombreMes(anterior.anio, anterior.mes).toLowerCase()}` : 'No hay ningún mes anterior con presupuesto'}
      onClick={() => (conPresupuesto.length ? setConfirmarCopia(true) : copiar())} compactOnMobile>
      Copiar mes anterior
    </Button>
  );

  return (
    <div>
      <PageHeader title="Presupuesto" subtitle="Cuánto quieres gastar como máximo en cada categoría, mes a mes" actions={botonCopiar || undefined} />

      <div className="flex flex-wrap items-center gap-3 mb-5">
        <PildoraMes id="presupuesto-mes" opciones={opciones} valor={String(k)} onCambiar={v => setK(Number(v))} />
        {k !== kHoy && <Button size="sm" onClick={() => setK(kHoy)}>Este mes</Button>}
      </div>

      {cargando || !datos ? <SkeletonRows rows={6} /> : cats.length === 0 ? (
        <section className="fm-card">
          <EmptyState title="Sin categorías" text="El presupuesto se pone por categoría. Crea primero tus categorías de gasto."
            action={canEdit ? <Button variant="primary" href={`/${scope}/gestion`}>Ir a Categorías</Button> : undefined} />
        </section>
      ) : (
        <>
          <Summary label="Queda" value={formatEUR(queda)} tone={queda < -0.005 ? 'out' : 'neutral'}
            note={conPresupuesto.length ? (pasadas ? `Te pasas en ${pasadas} categoría${pasadas !== 1 ? 's' : ''}` : 'Dentro del presupuesto') : undefined}
            stats={[
              { label: 'Presupuestado', value: formatEUR(presupuestado), sub: `${conPresupuesto.length} categoría${conPresupuesto.length !== 1 ? 's' : ''}` },
              { label: 'Gastado', value: formatEUR(gastadoCon), tone: 'out', sub: 'en esas categorías' },
              { label: 'Fuera del presupuesto', value: formatEUR(fuera), sub: 'otras categorías y sin categoría' },
            ]} />

          {conPresupuesto.length === 0 && (
            <div className="fm-card p-4 mb-6 text-sm max-w-4xl" role="status" style={{ color: 'var(--text-secondary)' }}>
              Aún no hay presupuesto para {MESES[mes - 1].toLowerCase()}. Escribe un importe en las categorías que quieras controlar
              {anterior ? <> o usa «Copiar mes anterior» para traer el de {nombreMes(anterior.anio, anterior.mes).toLowerCase()}</> : null}.
              {' '}Los gastos fijos e ingresos previstos siguen en <Link href={`/${scope}/previsto`} className="underline">Previsto</Link>.
            </div>
          )}

          <div className="flex flex-col gap-3 max-w-4xl">
            {bloques.map(({ key, grupo, items }) => {
              const abierto = !plegados.has(key);
              const nombre = grupo?.nombre ?? 'Sin grupo';
              const gPres = items.reduce((s, c) => s + (c.importe ?? 0), 0);
              const gGast = items.reduce((s, c) => s + c.gastado, 0);
              const gConPres = items.some(c => c.importe != null);
              return (
                <section key={key} className="fm-card overflow-hidden" aria-label={nombre}>
                  <button type="button" onClick={() => plegar(key)} aria-expanded={abierto}
                    className="w-full flex items-center gap-2.5 px-3 py-2 min-h-12 text-left cursor-pointer hover:bg-[var(--btn-hover)]" style={{ background: 'var(--row-hover)' }}>
                    <ChevronDown aria-hidden="true" className="w-4 h-4 shrink-0 transition-transform" style={{ transform: abierto ? undefined : 'rotate(-90deg)', color: 'var(--text-muted)' }} />
                    {grupo && <CategoryBadge color={grupo.color} icono={grupo.icono} />}
                    <span className="font-semibold truncate flex-1">{nombre}</span>
                    <span className="text-sm tabular-nums text-right">
                      {formatEUR(gGast)}
                      {gConPres && <span style={{ color: 'var(--text-muted)' }}> de {formatEUR(gPres)}</span>}
                    </span>
                  </button>
                  {abierto && (
                    <ul>
                      {items.map(c => (
                        <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 border-t" style={{ borderColor: 'var(--divider)', opacity: c.oculta ? 0.7 : undefined }}>
                          <CategoryBadge color={c.color} icono={c.icono} />
                          <span className="flex-1 min-w-[9rem]">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="font-medium truncate">{c.nombre}</span>
                              <span className="text-sm tabular-nums whitespace-nowrap">{formatEUR(c.gastado)}</span>
                            </span>
                            {c.importe != null ? (
                              <>
                                <span className="block mt-1.5"><Barra gastado={c.gastado} importe={c.importe} etiqueta={`${c.nombre}: gastado sobre presupuesto`} /></span>
                                <span className="block mt-1 text-[13px] tabular-nums"><Queda gastado={c.gastado} importe={c.importe} /></span>
                              </>
                            ) : (
                              <span className="block mt-0.5 text-[13px]" style={{ color: 'var(--text-muted)' }}>Sin presupuesto</span>
                            )}
                          </span>
                          <CampoImporte key={`${k}-${c.id}-${c.importe}`} cat={c} disabled={!canEdit} onGuardar={guardarImporte} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            {(datos.sinCategoria ?? 0) !== 0 && (
              <p className="text-sm px-1" style={{ color: 'var(--text-muted)' }}>
                Además hay {formatEUR(datos.sinCategoria)} en gastos sin categoría este mes.
              </p>
            )}
          </div>
        </>
      )}

      {confirmarCopia && anterior && (
        <ConfirmDialog
          message={`¿Sustituir el presupuesto de ${nombreMes(anio, mes).toLowerCase()} por el de ${nombreMes(anterior.anio, anterior.mes).toLowerCase()}?`}
          detail="Los importes que has puesto en este mes se cambian por los de ese mes."
          confirmLabel="Copiar" danger={false} onConfirm={copiar} onCancel={() => setConfirmarCopia(false)} />
      )}
    </div>
  );
}
