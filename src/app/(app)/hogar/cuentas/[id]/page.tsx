import { getSession, canEdit } from '@/lib/auth';
import CuentaDetalle from '@/components/cuentas/CuentaDetalle';

export const metadata = { title: 'Hogar · Cuenta' };

export default async function CuentaHogarPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  return <CuentaDetalle id={Number(id)} scope="hogar" canEdit={canEdit(session?.role ?? 'visor')} />;
}
