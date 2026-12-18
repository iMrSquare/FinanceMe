import PageHeader from '@/components/ui/PageHeader';
import PlanTabs, { verPlan } from '@/components/plan/PlanTabs';
import RepartoView from '@/components/plan/RepartoView';
import PresupuestoClient from '@/app/(app)/personal/previsto/PresupuestoClient';
import RecurrentesClient from '@/components/recurrentes/RecurrentesClient';
import PresupuestoMesView from '@/components/presupuestoMes/PresupuestoMesView';

export const metadata = { title: 'Personal · Plan' };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ ver?: string }> }) {
  const ver = verPlan((await searchParams).ver);
  return (
    <div>
      <PlanTabs scope="personal" ver={ver} />
      {ver === 'reparto' && <PageHeader title="Reparto por cuenta" subtitle="Lo que apartas cada mes al cobrar, y dónde" />}
      {ver === 'reparto' && <RepartoView scope="personal" />}
      {ver === 'previsto' && <PresupuestoClient />}
      {ver === 'recurrentes' && <RecurrentesClient scope="personal" />}
      {ver === 'limites' && <PresupuestoMesView scope="personal" />}
    </div>
  );
}
