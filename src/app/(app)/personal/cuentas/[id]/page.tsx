import CuentaDetalle from '@/components/cuentas/CuentaDetalle';

export const metadata = { title: 'Personal · Cuenta' };

export default async function CuentaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CuentaDetalle id={Number(id)} />;
}
