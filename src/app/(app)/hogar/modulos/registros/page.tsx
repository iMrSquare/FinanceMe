import { BackToModulos } from '@/components/modulos/ModulosHub';
import PageHeader from '@/components/ui/PageHeader';
import RegistroServicioView from '@/components/registros/RegistroServicioView';
import { getRegistroLuz, getRegistroAgua, getCategorias } from '@/lib/db';
import { seedDatabase } from '@/lib/seed';
import { getSession, canEdit } from '@/lib/auth';

export const metadata = { title: 'Hogar · Suministros' };

export default async function HogarRegistrosPage() {
  seedDatabase();
  const session = await getSession();
  const editable = canEdit(session?.role ?? 'visor');

  return (
    <div>
      <div className="mb-3 lg:hidden"><BackToModulos href="/hogar/modulos" /></div>
      <PageHeader
        title="Suministros"
        subtitle="Facturas y consumos de luz y agua"
      />
      <RegistroServicioView tipo="luz" registros={getRegistroLuz()} companias={getCategorias('luz')} canEdit={editable} />
      <RegistroServicioView tipo="agua" registros={getRegistroAgua()} companias={getCategorias('agua')} canEdit={editable} />
    </div>
  );
}
