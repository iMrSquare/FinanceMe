import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { getUserById, rutaInicio } from '@/lib/db';
import ConfigurarDosPasosClient from './ConfigurarDosPasosClient';

export const metadata = { title: 'Verificación en dos pasos' };

/** Configuración obligatoria del 2FA: un administrador la ha exigido y el usuario aún no la tiene */
export default async function ConfigurarDosPasosPage() {
  const session = await getSession();
  if (!session) redirect('/login');
  const user = getUserById(session.id);
  if (!user) redirect('/login');
  if (user.must_change_password) redirect('/cambiar-password');
  if (!user.totp_required || user.totp_enabled) redirect(rutaInicio(user));
  return <ConfigurarDosPasosClient nombre={user.nombre} inicio={rutaInicio(user)} />;
}
