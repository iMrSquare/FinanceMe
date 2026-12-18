import { getSession, canEdit } from '@/lib/auth';
import ImportarView from '@/components/importar/ImportarView';

export const metadata = { title: 'Hogar · Importar' };

export default async function ImportarHogarPage() {
  const session = await getSession();
  return <ImportarView scope="hogar" canEdit={canEdit(session?.role ?? 'visor')} />;
}
