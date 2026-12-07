import { getSession, canEdit } from '@/lib/auth';
import PresupuestoMesView from '@/components/presupuestoMes/PresupuestoMesView';

export const metadata = { title: 'Hogar · Presupuesto' };

export default async function PresupuestoHogarPage() {
  const session = await getSession();
  return <PresupuestoMesView scope="hogar" canEdit={canEdit(session?.role ?? 'visor')} />;
}
