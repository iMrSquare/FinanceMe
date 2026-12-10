import Link from 'next/link';

export type VerPlan = 'reparto' | 'previsto' | 'recurrentes' | 'limites';
export const PESTANAS: { id: VerPlan; label: string }[] = [
  { id: 'reparto', label: 'Reparto por cuenta' },
  { id: 'previsto', label: 'Previsto' },
  { id: 'recurrentes', label: 'Recurrentes' },
  { id: 'limites', label: 'Límites por categoría' },
];
export const verPlan = (v: string | string[] | undefined): VerPlan => (PESTANAS.some(p => p.id === v) ? v as VerPlan : 'reparto');

/** Pestañas del Plan: el reparto, las líneas (Previsto y Recurrentes) y los límites */
export default function PlanTabs({ scope, ver }: { scope: 'personal' | 'hogar'; ver: VerPlan }) {
  return (
    <nav aria-label="Plan" className="flex gap-1 mb-5 overflow-x-auto border-b" style={{ borderColor: 'var(--divider)' }}>
      {PESTANAS.map(p => (
        <Link key={p.id} href={`/${scope}/plan${p.id === 'reparto' ? '' : `?ver=${p.id}`}`} aria-current={p.id === ver ? 'page' : undefined}
          className="px-3 min-h-11 inline-flex items-center whitespace-nowrap text-sm font-medium border-b-2 -mb-px"
          style={p.id === ver ? { borderColor: 'var(--accent-primary)', color: 'var(--text-primary)' } : { borderColor: 'transparent', color: 'var(--text-muted)' }}>
          {p.label}
        </Link>
      ))}
    </nav>
  );
}
