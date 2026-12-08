import type { ReactNode } from 'react';
import Link from 'next/link';

export type Tone = 'in' | 'out' | 'saving' | 'neutral';
export const TONE_CLASS: Record<Tone, string> = { in: 'text-money-in', out: 'text-money-out', saving: 'text-saving', neutral: '' };

interface Stat {
  label: string; value: ReactNode; tone?: Tone; sub?: ReactNode; href?: string;
  /** Barra de progreso bajo la cifra: parte hecha de 0 a 1 (más de 1 se pinta llena y en rojo) */
  barra?: number;
  /** Junto al título (p. ej. la variación frente al mes anterior) */
  extra?: ReactNode;
}

const BARRA_COLOR: Record<Tone, string> = { in: 'var(--money-in)', out: 'var(--money-out)', saving: 'var(--saving)', neutral: 'var(--text-secondary)' };
/** Barra fina de progreso (presupuesto gastado, ahorro aportado…) */
function Barra({ valor, tone }: { valor: number; tone?: Tone }) {
  const pasa = valor > 1.0001;
  return (
    <span className="fm-kpi-barra" aria-hidden="true">
      <span style={{ width: `${Math.max(0, Math.min(valor, 1)) * 100}%`, background: pasa ? 'var(--money-out)' : BARRA_COLOR[tone ?? 'neutral'] }} />
    </span>
  );
}

interface Props {
  label: string;
  value: ReactNode;
  tone?: Tone;
  note?: ReactNode;
  stats?: Stat[];
  ariaLabel?: string;
  /** Hace navegable la cifra principal (p. ej. el Resumen lleva al Mes) */
  href?: string;
  /** «strip» (por defecto): en escritorio, todas las cifras en una franja sin caja (la principal, al final); en móvil sigue la tarjeta */
  variant?: 'card' | 'strip';
  /** En la franja de escritorio, la cifra principal va la primera en vez de la última */
  principalPrimero?: boolean;
}

const Flecha = () => (
  <svg className="fm-summary-go" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

/** Cifra protagonista del periodo con cifras secundarias al lado (debajo en móvil) */
export default function Summary({ label, value, tone = 'neutral', note, stats = [], ariaLabel, href, variant = 'strip', principalPrimero }: Props) {
  const principal = (
    <>
      <p className="fm-label-sm">{label}</p>
      <p className={`fm-big ${TONE_CLASS[tone]}`} style={tone === 'neutral' ? { color: 'var(--text-primary)' } : undefined}>{value}</p>
      {note && <p className="fm-note">{note}</p>}
      {href && <Flecha />}
    </>
  );
  const color = (t?: Tone) => (!t || t === 'neutral' ? { color: 'var(--text-primary)' } : undefined);
  const kpi = (k: Stat & { principal?: boolean }) => {
    const contenido = (
      <>
        <p className="fm-kpi-label">{k.label}{k.extra}</p>
        <p className={`fm-kpi-value ${TONE_CLASS[k.tone ?? 'neutral']}`} style={color(k.tone)}>{k.value}</p>
        {k.barra != null && <Barra valor={k.barra} tone={k.tone} />}
        {k.sub && (k.principal ? <p className="fm-kpi-note">{k.sub}</p> : <span className="fm-kpi-sub">{k.sub}</span>)}
      </>
    );
    return k.href
      ? <Link key={k.label} href={k.href} className="fm-kpi fm-summary-link">{contenido}<Flecha /></Link>
      : <div key={k.label} className="fm-kpi">{contenido}</div>;
  };
  const franja = variant === 'strip' && (
    <section className="fm-kpis" aria-label={ariaLabel ?? label} data-n={stats.length + 1} style={{ ['--fm-kpis' as string]: stats.length + 1 }}>
      {principalPrimero && kpi({ label, value, tone, sub: note, href, principal: true })}
      {stats.map(s => kpi(s))}
      {!principalPrimero && kpi({ label, value, tone, sub: note, href, principal: true })}
    </section>
  );

  return (
    <>
    {franja}
    <section className="fm-card fm-summary mb-7" aria-label={ariaLabel ?? label} style={{ ['--fm-stats' as string]: stats.length || 1 }}>
      {href
        ? <Link href={href} className="fm-summary-main fm-summary-link">{principal}</Link>
        : <div className="fm-summary-main">{principal}</div>}
      {stats.length > 0 && (
        <div className="fm-summary-stats" data-n={stats.length}>
          {stats.map(s => {
            const contenido = (
              <>
                <p className="fm-label-sm">{s.label}{s.extra && <> {s.extra}</>}</p>
                <p className={`fm-stat-value ${TONE_CLASS[s.tone ?? 'neutral']}`} style={!s.tone || s.tone === 'neutral' ? { color: 'var(--text-primary)' } : undefined}>{s.value}</p>
                {s.barra != null && <Barra valor={s.barra} tone={s.tone} />}
                {s.sub && <p className="fm-stat-sub">{s.sub}</p>}
                {s.href && <Flecha />}
              </>
            );
            return s.href
              ? <Link key={s.label} href={s.href} className="fm-stat fm-summary-link">{contenido}</Link>
              : <div key={s.label} className="fm-stat">{contenido}</div>;
          })}
        </div>
      )}
    </section>
    </>
  );
}
