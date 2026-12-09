import { getSession, canEdit } from '@/lib/auth';
import ReglasView from '@/components/reglas/ReglasView';

export const metadata = { title: 'Hogar · Reglas' };

export default async function ReglasHogarPage() {
  const session = await getSession();
  return <ReglasView scope="hogar" canEdit={canEdit(session?.role ?? 'visor')} />;
}
