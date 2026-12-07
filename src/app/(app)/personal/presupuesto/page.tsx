import PresupuestoMesView from '@/components/presupuestoMes/PresupuestoMesView';

export const metadata = { title: 'Personal · Presupuesto' };

export default function PresupuestoPage() {
  return <PresupuestoMesView scope="personal" />;
}
