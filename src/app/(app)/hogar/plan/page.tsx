import { getSession, canEdit } from '@/lib/auth';
import PageHeader from '@/components/ui/PageHeader';
import PlanTabs, { verPlan } from '@/components/plan/PlanTabs';
import RepartoView from '@/components/plan/RepartoView';
import PrevistoHogar from '@/components/plan/PrevistoHogar';
import RecurrentesClient from '@/components/recurrentes/RecurrentesClient';
import PresupuestoMesView from '@/components/presupuestoMes/PresupuestoMesView';

export const metadata = { title: 'Hogar · Plan' };

export default async function PlanHogarPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const [{ ver: v }, session] = await Promise.all([searchParams, getSession()]);
  const ver = verPlan(v);
  const editable = canEdit(session?.role ?? 'visor');
  return (
    <div>
      <PlanTabs scope="hogar" ver={ver} />
      {ver === 'reparto' && <PageHeader title="Reparto por cuenta" subtitle="Lo que se aparta cada mes, por cuenta" />}
      {ver === 'reparto' && <RepartoView scope="hogar" canEdit={editable} />}
      {ver === 'previsto' && <PrevistoHogar />}
      {ver === 'recurrentes' && <RecurrentesClient scope="hogar" canEdit={editable} />}
      {ver === 'limites' && <PresupuestoMesView scope="hogar" canEdit={editable} />}
    </div>
  );
}
