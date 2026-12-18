'use client';

import Link from 'next/link';
import type { ProximoPago } from '@/lib/avisos';
import { BellIcon, ChevronRightIcon, ReceiptIcon, RepeatIcon } from '@/components/icons';
import { DIAS_AVISO } from '@/lib/constants';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import { formatEUR } from '@/lib/format';
import NotificacionesCard from './NotificacionesCard';

type Scope = 'hogar' | 'personal';

const MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

function parseISO(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function diasEntre(a: string, b: string) {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86_400_000);
}

function etiqueta(dias: number) {
  if (dias < 0) return 'Pasado';
  if (dias === 0) return 'Hoy';
  if (dias === 1) return 'Mañana';
  return `En ${dias} días`;
}

/**
 * Por qué sale el número junto a «Avisos» en el menú: los pagos de hoy a DIAS_AVISO días vista.
 * Solo en escritorio, que es donde se ve ese número.
 */
function PorQueContador({ pagos, hoy, accent }: { pagos: ProximoPago[]; hoy: string; accent: string }) {
  const lista = pagos.filter(p => { const d = diasEntre(hoy, p.fecha); return d >= 0 && d <= DIAS_AVISO; });
  const total = lista.reduce((s, p) => s + p.importe, 0);
  return (
    <section className="fm-card overflow-hidden" aria-labelledby="avisos-contador">
      <div className="flex items-start gap-3 px-5 pt-4 pb-3">
        <span className="relative grid place-items-center w-10 h-10 shrink-0 rounded-[var(--radius-control)]" style={{ background: `color-mix(in srgb, ${accent} 14%, transparent)`, color: accent }}>
          <BellIcon className="w-5 h-5" />
          {lista.length > 0 && <span className="fm-badge fm-badge-alerta absolute -top-1.5 -right-1.5" aria-hidden="true">{lista.length}</span>}
        </span>
        <div className="min-w-0">
          <h2 id="avisos-contador" className="font-semibold" style={{ color: 'var(--text-primary)' }}>
            {lista.length ? `${lista.length} pago${lista.length !== 1 ? 's' : ''} en los próximos ${DIAS_AVISO} días` : `Nada en los próximos ${DIAS_AVISO} días`}
          </h2>
          <p className="text-[13px] mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {lista.length
              ? `Por eso sale el ${lista.length} junto a Avisos en el menú. Suman ${formatEUR(total)}.`
              : 'Cuando haya pagos a una semana vista, saldrá su número junto a Avisos en el menú.'}
          </p>
        </div>
      </div>
      {lista.length > 0 && (
        <ul style={{ borderTop: '1px solid var(--divider)' }}>
          {lista.map(p => {
            const dias = diasEntre(hoy, p.fecha);
            return (
              <li key={p.clave} className="last:border-b-0" style={{ borderBottom: '1px solid var(--divider)' }}>
                <Link href={p.href} className="flex items-center gap-3 px-5 py-2.5 min-h-11 transition-colors hover:bg-[var(--row-hover)]">
                  <span className="flex-1 min-w-0 truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{p.concepto}</span>
                  <span className="text-right shrink-0">
                    <span className="block text-sm font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>{formatEUR(p.importe)}</span>
                    <span className="block text-xs font-semibold" style={{ color: dias <= 1 ? 'var(--color-warning)' : accent }}>{etiqueta(dias)}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ListaPagos({ pagos, hoy, accent }: { pagos: ProximoPago[]; hoy: string; accent: string }) {
  return (
    <ul>
      {pagos.map(p => {
        const dias = diasEntre(hoy, p.fecha);
        const pasado = dias < 0;
        const urgente = dias === 0 || dias === 1;
        const color = pasado ? 'var(--text-muted)' : urgente ? 'var(--color-warning)' : accent;
        const d = parseISO(p.fecha);
        return (
          <li key={p.clave} style={{ borderBottom: '1px solid var(--divider)' }} className="last:border-b-0">
            <Link href={p.href} className="flex items-center gap-4 px-5 py-3 min-h-[56px] transition-colors hover:bg-[var(--row-hover)]"
              aria-label={`${p.concepto}, ${formatEUR(p.importe)}, ${d.getDate()} de ${MESES[d.getMonth()].toLowerCase()}, ${etiqueta(dias).toLowerCase()}`}>
              <div className="w-12 shrink-0 rounded-2xl py-1.5 text-center" style={{ background: `color-mix(in srgb, ${color} ${pasado ? 8 : 14}%, transparent)`, color }}>
                <p className="text-lg font-semibold leading-none">{d.getDate()}</p>
                <p className="text-[11px] font-medium mt-0.5">{DIAS[d.getDay()]}</p>
              </div>
              <div className="flex-1 min-w-0">
                <p className={`font-medium truncate ${pasado ? 'line-through decoration-1' : ''}`} style={{ color: pasado ? 'var(--text-muted)' : 'var(--text-primary)' }}>{p.concepto}</p>
                <p className="text-xs flex items-center gap-1.5 mt-0.5" style={{ color: 'var(--text-muted)' }}>
                  {p.origen === 'recurrente' ? <RepeatIcon className="w-3.5 h-3.5" /> : <ReceiptIcon className="w-3.5 h-3.5" />}
                  {p.origen === 'recurrente' ? 'Recurrente' : 'Previsto'}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="font-semibold" style={{ color: pasado ? 'var(--text-muted)' : 'var(--text-primary)' }}>{formatEUR(p.importe)}</p>
                <p className="text-xs font-semibold" style={{ color }}>{etiqueta(dias)}</p>
              </div>
              <ChevronRightIcon className="w-4 h-4 shrink-0 hidden sm:block" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

interface Props {
  scope: Scope;
  pagos: ProximoPago[];
  hoy: string;
}

export default function AvisosClient({ scope, pagos, hoy }: Props) {
  const accent = scope === 'hogar' ? 'var(--accent-hogar)' : 'var(--accent-personal)';
  const proximos = pagos.filter(p => p.fecha >= hoy);
  const siguiente = proximos[0];
  const mesActual = hoy.slice(0, 7);
  const pendienteMes = proximos.filter(p => p.fecha.startsWith(mesActual)).reduce((s, p) => s + p.importe, 0);
  const totalMesSiguiente = pagos.filter(p => p.fecha.slice(0, 7) > mesActual).reduce((s, p) => s + p.importe, 0);

  const grupos = new Map<string, ProximoPago[]>();
  for (const p of pagos) {
    const k = p.fecha.slice(0, 7);
    grupos.set(k, [...(grupos.get(k) ?? []), p]);
  }

  return (
    <div>
      <PageHeader
        title="Avisos"
        subtitle={scope === 'hogar' ? 'Próximos pagos de la casa' : 'Tus próximos pagos'}
      />

      {pagos.length > 0 && (
        <Summary
          label="Próximo pago"
          value={siguiente ? formatEUR(siguiente.importe) : '—'}
          note={siguiente ? `${siguiente.concepto} · ${etiqueta(diasEntre(hoy, siguiente.fecha))}` : 'Nada pendiente este mes'}
          stats={[
            { label: 'Pendiente este mes', value: formatEUR(pendienteMes), sub: `${proximos.filter(p => p.fecha.startsWith(mesActual)).length} pagos` },
            { label: 'Mes siguiente', value: formatEUR(totalMesSiguiente), sub: `${pagos.filter(p => p.fecha.slice(0, 7) > mesActual).length} pagos` },
          ]}
        />
      )}

      {/* En escritorio, los pagos a la izquierda y las notificaciones en una columna fija a la derecha */}
      <div className="grid gap-4 sm:gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] lg:items-start">
      <aside className="lg:order-2 lg:sticky lg:top-0 flex flex-col gap-4 sm:gap-5 [&>section]:mb-0" aria-label="Notificaciones y avisos">
        <NotificacionesCard scope={scope} accent={accent} />
        {/* El número de Avisos solo sale en el menú de escritorio: la explicación, también */}
        <div className="hidden lg:block [&>section]:mb-0"><PorQueContador pagos={pagos} hoy={hoy} accent={accent} /></div>
      </aside>

      <div className="lg:order-1 min-w-0 flex flex-col gap-4 sm:gap-5 [&>section]:mb-0">
      {pagos.length === 0 ? (
        <div className="fm-card p-8 text-center">
          <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>No hay pagos con fecha</p>
          <p className="text-sm mt-1 max-w-md mx-auto" style={{ color: 'var(--text-secondary)' }}>
            Añade un día de cobro a los gastos del{' '}
            <Link href={`/${scope}/plan?ver=previsto`} className="font-semibold underline" style={{ color: accent }}>Previsto</Link>
            {' '}o una fecha de cobro a tus{' '}
            <Link href={`/${scope}/plan?ver=recurrentes`} className="font-semibold underline" style={{ color: accent }}>Recurrentes</Link>
            {' '}para verlos aquí.
          </p>
        </div>
      ) : (
        [...grupos.entries()].map(([mes, lista]) => {
          const [y, m] = mes.split('-').map(Number);
          const total = lista.reduce((s, p) => s + p.importe, 0);
          const titulo = <h2 id={`mes-${mes}`} className="font-bold" style={{ color: 'var(--text-primary)' }}>{MESES[m - 1]} {y}</h2>;
          const resumen = <span className="text-sm font-semibold tabular-nums" style={{ color: 'var(--text-secondary)' }}>{lista.length} pago{lista.length !== 1 ? 's' : ''} · {formatEUR(total)}</span>;

          if (mes === mesActual) {
            const pendientes = lista.filter(p => p.fecha >= hoy);
            const pasados = lista.filter(p => p.fecha < hoy).reverse();
            return (
              <section key={mes} className="fm-card overflow-hidden" aria-labelledby={`mes-${mes}`}>
                <div className="flex items-center justify-between px-5 py-3" style={{ borderBottom: '1px solid var(--divider)', background: 'var(--bg-page)' }}>
                  {titulo}
                  {resumen}
                </div>
                {pendientes.length > 0 && <ListaPagos pagos={pendientes} hoy={hoy} accent={accent} />}
                {pasados.length > 0 && (
                  <>
                    <p className="px-5 py-2 text-[13px] font-medium" style={{ color: 'var(--text-muted)', background: 'var(--bg-page)', borderTop: pendientes.length ? '1px solid var(--divider)' : undefined, borderBottom: '1px solid var(--divider)' }}>
                      Ya pasados
                    </p>
                    <ListaPagos pagos={pasados} hoy={hoy} accent={accent} />
                  </>
                )}
              </section>
            );
          }

          return (
            <details key={mes} className="fm-card overflow-hidden group">
              <summary className="flex items-center justify-between gap-3 px-5 py-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden min-h-[52px] focus-visible:outline-2 focus-visible:-outline-offset-2"
                style={{ background: 'var(--bg-page)', outlineColor: accent }}>
                <span className="flex items-center gap-2">
                  <ChevronRightIcon className="w-4 h-4 shrink-0 transition-transform group-open:rotate-90" />
                  {titulo}
                </span>
                {resumen}
              </summary>
              <div style={{ borderTop: '1px solid var(--divider)' }}>
                <ListaPagos pagos={lista} hoy={hoy} accent={accent} />
              </div>
            </details>
          );
        })
      )}
      </div>
      </div>
    </div>
  );
}
