import { getSession, canEdit } from '@/lib/auth';
import CuentasView from '@/components/cuentas/CuentasView';

export const metadata = { title: 'Hogar · Cuentas' };

export default async function CuentasHogarPage() {
  const session = await getSession();
  return <CuentasView scope="hogar" canEdit={canEdit(session?.role ?? 'visor')} />;
}
