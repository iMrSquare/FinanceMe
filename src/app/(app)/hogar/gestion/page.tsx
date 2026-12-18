import { redirect } from 'next/navigation';
import { getSession, canEdit } from '@/lib/auth';
import { PestanasCategorias } from '@/components/ui/Pestanas';
import GestionView from '@/components/gestion/GestionView';

export const metadata = { title: 'Hogar · Categorías' };

export default async function GestionHogarPage() {
  const session = await getSession();
  if (!canEdit(session?.role ?? 'visor')) redirect('/hogar/plan?ver=previsto');
  return <><PestanasCategorias scope="hogar" activa="categorias" /><GestionView scope="hogar" /></>;
}
