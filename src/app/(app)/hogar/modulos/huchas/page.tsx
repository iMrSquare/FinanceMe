import { getSession, canEdit } from '@/lib/auth';
import HuchasView from '@/components/ahorro/HuchasView';

export const metadata = { title: 'Hogar · Huchas' };

export default async function HogarHuchasPage() {
  const session = await getSession();
  return <HuchasView canEdit={canEdit(session?.role ?? 'visor')} />;
}
