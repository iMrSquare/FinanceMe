import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { getAllUsers, getUserById, isHogarActivated } from '@/lib/db';
import { recuperacionRestante } from '@/lib/totp';
import { getUpdateInfo } from '@/lib/updates';
import { SECCIONES_CONFIG, type SeccionConfig } from '@/lib/configuracion';
import PageHeader from '@/components/ui/PageHeader';
import PerfilSecciones from '@/components/configuracion/PerfilSecciones';
import AdminSecciones from '@/components/configuracion/AdminSecciones';

export const metadata = { title: 'Configuración' };

export default async function ConfiguracionPage({ searchParams }: { searchParams: Promise<{ seccion?: string | string[] }> }) {
  const session = await getSession();
  if (!session) redirect('/login');
  const esAdmin = session.role === 'admin';

  const secciones = SECCIONES_CONFIG.filter(s => !s.admin || esAdmin);
  const dbUser = getUserById(session.id);
  const dosPasos = {
    activado: !!dbUser?.totp_enabled,
    obligatorio: !!dbUser?.totp_required,
    recuperacion: dbUser ? recuperacionRestante(dbUser).length : 0,
  };
  const pedida = (await searchParams).seccion;
  const seccion: SeccionConfig = secciones.find(s => s.id === pedida)?.id ?? 'perfil';

  return (
    <div className="max-w-5xl fm-neutro">
      <PageHeader title="Configuración" subtitle={esAdmin ? 'Tu cuenta y la administración de la aplicación' : 'Tu perfil, tu cuenta y cómo se ve la aplicación'} />

      <nav className="fm-config-tabs" aria-label="Secciones de Configuración">
        {secciones.map(s => (
          <Link key={s.id} href={`/ajustes?seccion=${s.id}`} scroll={false} replace aria-current={s.id === seccion ? 'page' : undefined}
            className={s.admin && !secciones[secciones.indexOf(s) - 1]?.admin ? 'fm-config-tab fm-config-tab-admin' : 'fm-config-tab'}>
            {s.label}
          </Link>
        ))}
      </nav>

      {seccion === 'perfil' || seccion === 'cuenta' || seccion === 'apariencia' || seccion === 'datos'
        ? <PerfilSecciones key={seccion} session={session} hogarDisponible={esAdmin || isHogarActivated()} copiaHogar={esAdmin} seccion={seccion} dosPasos={dosPasos} />
        : <AdminSecciones key={seccion} users={getAllUsers()} currentUserId={session.id} updates={getUpdateInfo()} seccion={seccion} />}

    </div>
  );
}
