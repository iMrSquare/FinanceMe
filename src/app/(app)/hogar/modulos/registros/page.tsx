import { BackToModulos } from '@/components/modulos/ModulosHub';
import InfoExpand from '@/components/InfoExpand';
import PageHeader from '@/components/ui/PageHeader';
import RegistroServicioView from '@/components/registros/RegistroServicioView';
import { getRegistroLuz, getRegistroAgua, getCategorias } from '@/lib/db';
import { seedDatabase } from '@/lib/seed';
import { getSession, canEdit } from '@/lib/auth';

export const metadata = { title: 'Hogar · Registros' };

export default async function HogarRegistrosPage() {
  seedDatabase();
  const session = await getSession();
  const editable = canEdit(session?.role ?? 'visor');

  return (
    <div>
      <div className="mb-3 lg:hidden"><BackToModulos href="/hogar/modulos" /></div>
      <PageHeader
        title="Registros"
        subtitle="Facturas y consumos de luz y agua"
        info={
          <InfoExpand title="¿Qué son los Registros?">
            <p>Apunta las facturas o lecturas de luz y agua para ver cómo evolucionan.</p>
            <p className="mt-2">Con fecha de cobro, el importe pasa solo al Mes de esa fecha: si en el Presupuesto o en Recurrentes marcaste un gasto como «Se completa con el registro de luz/agua», su previsión se cambia por el importe real; si no, se añade como gasto. Así no lo apuntas dos veces.</p>
          </InfoExpand>
        }
      />
      <RegistroServicioView tipo="luz" registros={getRegistroLuz()} companias={getCategorias('luz')} canEdit={editable} />
      <RegistroServicioView tipo="agua" registros={getRegistroAgua()} companias={getCategorias('agua')} canEdit={editable} />
    </div>
  );
}
