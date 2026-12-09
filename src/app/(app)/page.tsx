import { redirect } from 'next/navigation';
import { getSession, puedeVerHogar } from '@/lib/auth';
import { tienePersonal } from '@/lib/db';

// Quien aún no usa Personal empieza en el Hogar
export default async function Home() {
  const session = await getSession();
  if (!session) redirect('/login');
  redirect(!tienePersonal(session.id) && puedeVerHogar(session.role) ? '/hogar' : '/personal');
}
