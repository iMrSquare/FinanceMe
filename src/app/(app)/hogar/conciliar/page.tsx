import { redirect } from 'next/navigation';
import { mesParaConciliar } from '@/lib/conciliacion';

/** «Conciliar» abre el último mes sin cerrar */
export default function ConciliarHogarPage() {
  const { anio, mes } = mesParaConciliar(null);
  redirect(`/hogar/conciliar/${anio}/${mes}`);
}
