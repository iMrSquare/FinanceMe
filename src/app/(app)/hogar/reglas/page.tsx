import { getSession, canEdit } from '@/lib/auth';
import { PestanasCategorias } from '@/components/ui/Pestanas';
import ReglasView from '@/components/reglas/ReglasView';

export const metadata = { title: 'Hogar · Reglas' };

export default async function ReglasHogarPage() {
  const session = await getSession();
  return <><PestanasCategorias scope="hogar" activa="reglas" /><ReglasView scope="hogar" canEdit={canEdit(session?.role ?? 'visor')} /></>;
}
