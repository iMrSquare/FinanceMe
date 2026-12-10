import ConciliacionView from '@/components/conciliacion/ConciliacionView';

export const metadata = { title: 'Personal · Conciliar' };

export default async function ConciliarMesPage({ params }: { params: Promise<{ anio: string; mes: string }> }) {
  const { anio, mes } = await params;
  return <ConciliacionView key={`${anio}-${mes}`} scope="personal" anio={Number(anio)} mes={Number(mes)} />;
}
