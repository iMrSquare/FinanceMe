import Pestanas from '@/components/ui/Pestanas';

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
  return <Pestanas etiqueta="Plan" items={PESTANAS.map(p => ({ href: `/${scope}/plan${p.id === 'reparto' ? '' : `?ver=${p.id}`}`, label: p.label, activa: p.id === ver }))} />;
}
