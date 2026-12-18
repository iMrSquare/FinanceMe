'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, ChevronDown } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import { SkeletonRows, useToast } from '@/components/ui/Feedback';
import Cuadrar from '@/components/cuentas/Cuadrar';
import { formatEUR } from '@/lib/format';
import { EVENTO_ACTUALIZAR_MENU } from '@/components/menuEventos';
import type { Comprobacion, Conciliacion, Estado, Linea } from '@/lib/conciliacion';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const COLOR: Record<Estado, string> = { verde: 'var(--money-in)', ambar: 'var(--saving)', rojo: 'var(--money-out)', gris: 'var(--text-muted)' };
const ETIQUETA: Record<Estado, string> = { verde: 'Bien', ambar: 'Aviso', rojo: 'No cuadra', gris: 'Sin comprobar' };
const fechaCorta = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

function Punto({ estado }: { estado: Estado }) {
  return <span className="inline-block w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLOR[estado] }} aria-hidden="true" />;
}

/**
 * Conciliar un mes: las comprobaciones en verde, ámbar, rojo o gris; al pulsar una se ve su detalle.
 * Con nada en rojo (y el ámbar aceptado), «Cerrar mes» lo bloquea y guarda el resultado.
 */
export default function ConciliacionView({ scope, anio, mes, canEdit = true }: { scope: 'personal' | 'hogar'; anio: number; mes: number; canEdit?: boolean }) {
  const toast = useToast();
  const url = `/api/${scope}/conciliar`;
  const [datos, setDatos] = useState<Conciliacion | null>(null);
  const [abiertas, setAbiertas] = useState<string[]>([]);
  const [aceptar, setAceptar] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [saldo, setSaldo] = useState<{ cuenta: { id: number; nombre: string }; fecha: string } | null>(null);

  const cargar = useCallback(() => fetch(`${url}?anio=${anio}&mes=${mes}`).then(r => r.json()).then(d => {
    if (!d?.comprobaciones) return;
    setDatos(d);
    // Se abre lo que no está en verde
    setAbiertas(xs => (xs.length ? xs : (d as Conciliacion).comprobaciones.filter(c => c.estado === 'rojo' || c.estado === 'ambar').map(c => c.id)));
  }).catch(() => {}), [url, anio, mes]);
  useEffect(() => { cargar(); }, [cargar]);

  async function enviar(body: Record<string, unknown>) {
    setOcupado(true);
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ anio, mes, ...body }) }).catch(() => null);
    const d = await res?.json().catch(() => null);
    setOcupado(false);
    if (!res?.ok || !d?.comprobaciones) { toast(d?.error ?? 'No se pudo guardar', 'error'); return false; }
    setDatos(d);
    return true;
  }
  async function cerrar() {
    if (await enviar({ accion: 'cerrar', aceptar })) {
      toast(`${MESES[mes - 1]} cerrado`);
      window.dispatchEvent(new Event(EVENTO_ACTUALIZAR_MENU));
    }
  }

  const prev = mes === 1 ? { anio: anio - 1, mes: 12 } : { anio, mes: mes - 1 };
  const next = mes === 12 ? { anio: anio + 1, mes: 1 } : { anio, mes: mes + 1 };
  const nav = (
    <span className="flex gap-2">
      <Button size="sm" href={`/${scope}/conciliar/${prev.anio}/${prev.mes}`} icon={<ChevronLeft aria-hidden="true" />} aria-label={`${MESES[prev.mes - 1]} ${prev.anio}`}>{MESES[prev.mes - 1].slice(0, 3)}</Button>
      <Button size="sm" href={`/${scope}/conciliar/${next.anio}/${next.mes}`} aria-label={`${MESES[next.mes - 1]} ${next.anio}`}>{MESES[next.mes - 1].slice(0, 3)}<ChevronRight aria-hidden="true" /></Button>
    </span>
  );
  const alternar = (id: string) => setAbiertas(xs => (xs.includes(id) ? xs.filter(x => x !== id) : [...xs, id]));
  const hayRojo = datos?.comprobaciones.some(c => c.estado === 'rojo');
  const hayAmbar = datos?.comprobaciones.some(c => c.estado === 'ambar');

  return (
    <div>
      <PageHeader title={`Conciliar ${MESES[mes - 1].toLowerCase()} ${anio}`} stackOnMobile
        subtitle={datos ? `Del ${fechaCorta(datos.desde)} al ${fechaCorta(datos.hasta)} · ${scope === 'hogar' ? 'Hogar' : 'Personal'}` : undefined} actions={nav} />

      {datos === null ? <SkeletonRows rows={7} /> : datos.mes_id == null ? (
        <section className="fm-card p-5 text-sm" style={{ color: 'var(--text-secondary)' }}>
          {MESES[mes - 1]} de {anio} no tiene datos. <Link className="underline" href={`/${scope}/mes`}>Ir al Mes</Link>
        </section>
      ) : (
        <>
          <section className="fm-card mb-5" aria-label="Comprobaciones">
            <ul>
              {datos.comprobaciones.map(c => (
                <FilaComprobacion key={c.id} c={c} abierta={abiertas.includes(c.id)} onAlternar={() => alternar(c.id)} canEdit={canEdit && !ocupado}
                  onSaldo={(cuenta, fecha) => setSaldo({ cuenta, fecha })}
                  onPlan={(accion, planId) => enviar({ accion, plan_id: planId })} />
              ))}
            </ul>
          </section>

          {datos.cierre ? (
            <section className="fm-card p-4 flex flex-wrap items-center gap-3" role="status">
              <Punto estado={datos.cierre.estado} />
              <p className="flex-1 text-sm">Cerrado el {fechaCorta(datos.cierre.fecha)}{datos.cierre.estado === 'ambar' ? ', con avisos aceptados' : ''}. Para cambiar algo, desbloquea el mes en el Mes.</p>
              <Button size="sm" href={`/${scope}/mes/${anio}/${mes}`}>Ir al Mes</Button>
            </section>
          ) : canEdit && (
            <section className="fm-card p-4 flex flex-wrap items-center gap-3">
              {hayRojo ? (
                <p className="flex-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Corrige lo que está en rojo para poder cerrar el mes.</p>
              ) : hayAmbar ? (
                <label className="flex-1 flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" className="w-4 h-4" checked={aceptar} onChange={e => setAceptar(e.target.checked)} />
                  Acepto los avisos en ámbar
                </label>
              ) : (
                <p className="flex-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Todo cuadra.{datos.bloqueado ? ' El mes ya está bloqueado: al cerrarlo se guarda esta conciliación.' : ' Al cerrarlo, el mes se bloquea.'}</p>
              )}
              <Button variant="primary" onClick={cerrar} disabled={ocupado || !!hayRojo || (!!hayAmbar && !aceptar)}>Cerrar mes</Button>
            </section>
          )}
        </>
      )}

      {saldo && <Cuadrar scope={scope} cuenta={saldo.cuenta} fechaInicial={saldo.fecha} onClose={() => { setSaldo(null); cargar(); }} onGuardado={cargar} />}
    </div>
  );
}

function FilaComprobacion({ c, abierta, onAlternar, canEdit, onSaldo, onPlan }: {
  c: Comprobacion; abierta: boolean; onAlternar: () => void; canEdit: boolean;
  onSaldo: (cuenta: { id: number; nombre: string }, fecha: string) => void;
  onPlan: (accion: 'descartar' | 'recuperar', planId: number) => void;
}) {
  const id = `conc-${c.id}`;
  return (
    <li className="border-b last:border-b-0" style={{ borderColor: 'var(--divider)' }}>
      <button type="button" onClick={onAlternar} aria-expanded={abierta} aria-controls={id} disabled={!c.lineas.length}
        className="w-full flex items-center gap-3 px-4 min-h-14 text-left hover:bg-[var(--row-hover)] disabled:cursor-default disabled:hover:bg-transparent">
        <Punto estado={c.estado} />
        <span className="font-medium shrink-0">{c.titulo}</span>
        <span className="sr-only">: {ETIQUETA[c.estado]}</span>
        <span className="flex-1 min-w-0 text-sm text-right truncate" style={{ color: 'var(--text-muted)' }}>{c.resumen}</span>
        {c.lineas.length > 0 && <ChevronDown aria-hidden="true" className={`w-4 h-4 shrink-0 transition-transform ${abierta ? 'rotate-180' : ''}`} />}
      </button>
      {abierta && c.lineas.length > 0 && (
        <ul id={id} className="px-4 pb-3 pl-10">
          {c.lineas.map((l, i) => <FilaLinea key={i} l={l} canEdit={canEdit} onSaldo={onSaldo} onPlan={onPlan} />)}
        </ul>
      )}
    </li>
  );
}

function FilaLinea({ l, canEdit, onSaldo, onPlan }: {
  l: Linea; canEdit: boolean;
  onSaldo: (cuenta: { id: number; nombre: string }, fecha: string) => void;
  onPlan: (accion: 'descartar' | 'recuperar', planId: number) => void;
}) {
  const a = l.accion;
  return (
    <li className="py-2 border-t first:border-t-0" style={{ borderColor: 'var(--divider)' }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Punto estado={l.estado} />
        <span className="font-medium text-sm">{l.texto}</span>
        {l.nota && <span className="flex-1 min-w-[12rem] text-[13px]" style={{ color: 'var(--text-muted)' }}>{l.nota}</span>}
        {canEdit && a?.tipo === 'saldo_banco' && (
          <Button size="sm" onClick={() => onSaldo({ id: a.cuenta_id, nombre: l.texto }, a.fecha)}>{l.estado === 'gris' ? 'Escribir saldo' : 'Revisar saldo'}</Button>
        )}
        {canEdit && a?.tipo === 'descartar' && <Button size="sm" onClick={() => onPlan('descartar', a.plan_id)}>Ya no llegará</Button>}
        {canEdit && a?.tipo === 'recuperar' && <Button size="sm" variant="ghost" onClick={() => onPlan('recuperar', a.plan_id)}>Deshacer</Button>}
      </div>
      {l.movimientos && l.movimientos.length > 0 && (
        <ul className="mt-1.5 ml-5 text-[13px]">
          {l.movimientos.map(m => (
            <li key={m.id} className="flex gap-3 py-0.5">
              <span className="w-14 shrink-0 tabular-nums" style={{ color: 'var(--text-muted)' }}>{m.fecha ? fechaCorta(m.fecha.slice(0, 10)) : '—'}</span>
              <span className="flex-1 min-w-0 truncate">{m.concepto}{m.cuenta ? <span style={{ color: 'var(--text-muted)' }}> · {m.cuenta}</span> : null}</span>
              <span className="tabular-nums">{formatEUR(m.importe)}</span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
