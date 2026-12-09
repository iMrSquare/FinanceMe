import { redirect } from 'next/navigation';
import { getSession, puedeVerHogar } from '@/lib/auth';
import { tienePersonal } from '@/lib/db';
import EmpezarPersonal from './EmpezarPersonal';

// Quien no usa Personal ve aquí cómo empezar; el Hogar funciona entero sin él
export default async function PersonalLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  if (!session) redirect('/login');
  if (!tienePersonal(session.id)) return <EmpezarPersonal conHogar={puedeVerHogar(session.role)} />;
  return children;
}
