import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { mesParaConciliar } from '@/lib/conciliacion';

/** «Conciliar» abre el último mes sin cerrar */
export default async function ConciliarPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  const { anio, mes } = mesParaConciliar({ userId: session.id });
  redirect(`/personal/conciliar/${anio}/${mes}`);
}
