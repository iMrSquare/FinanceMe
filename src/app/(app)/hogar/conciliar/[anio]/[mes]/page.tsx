import { getSession, canEdit } from '@/lib/auth';
import ConciliacionView from '@/components/conciliacion/ConciliacionView';

export const metadata = { title: 'Hogar · Conciliar' };

export default async function ConciliarMesHogarPage({ params }: { params: Promise<{ anio: string; mes: string }> }) {
  const [{ anio, mes }, session] = await Promise.all([params, getSession()]);
  return <ConciliacionView key={`${anio}-${mes}`} scope="hogar" anio={Number(anio)} mes={Number(mes)} canEdit={canEdit(session?.role ?? 'visor')} />;
}
