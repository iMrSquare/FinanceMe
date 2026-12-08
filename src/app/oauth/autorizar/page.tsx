import Image from 'next/image';
import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { validarAutorizacion } from '@/lib/oauth';
import { buttonClasses } from '@/components/ui/Button';

export const metadata = { title: 'Conectar una aplicación' };

type Params = Record<string, string | string[] | undefined>;
const uno = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Pantalla de consentimiento OAuth: quien ha iniciado sesión decide si conecta la aplicación y con qué permiso */
export default async function AutorizarPage({ searchParams }: { searchParams: Promise<Params> }) {
  const sp = await searchParams;
  const p = Object.fromEntries(Object.entries(sp).map(([k, v]) => [k, uno(v)]));
  const session = await getSession();
  if (!session) {
    const qs = new URLSearchParams(Object.entries(p).filter((e): e is [string, string] => e[1] != null)).toString();
    redirect(`/login?volver=${encodeURIComponent(`/oauth/autorizar?${qs}`)}`);
  }

  const v = validarAutorizacion(p);
  if (!v.ok && 'redirigir' in v) redirect(v.redirigir);

  return (
    <main className="fm-login relative min-h-screen min-h-[100dvh] flex flex-col items-center justify-center px-4 py-10 overflow-hidden">
      <div className="fm-login-grid" aria-hidden="true" />
      <div className="fm-login-glow" aria-hidden="true" />
      <div className="relative w-full max-w-[440px]">
        <header className="flex flex-col items-center text-center mb-6">
          <Image src="/logo-financeme.png" alt="" width={56} height={56} priority className="w-14 h-14" />
          <h1 className="mt-3 text-[22px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--text-primary)' }}>
            {v.ok ? `Conectar «${v.peticion.cliente.nombre}»` : 'No se puede conectar'}
          </h1>
        </header>

        <div className="fm-login-card">
          {!v.ok ? (
            <p className="text-[15px]" style={{ color: 'var(--text-secondary)' }}>{'fatal' in v ? v.fatal : ''}</p>
          ) : (
            <form method="post" action="/api/oauth/autorizar" className="space-y-4">
              {Object.entries(p).map(([k, val]) => val != null && <input key={k} type="hidden" name={k} value={val} />)}
              <p className="text-[15px]" style={{ color: 'var(--text-secondary)' }}>
                <strong style={{ color: 'var(--text-primary)' }}>{v.peticion.cliente.nombre}</strong> quiere acceder a FinanceMe como <strong style={{ color: 'var(--text-primary)' }}>{session.nombre}</strong> (@{session.username}).
                Volverás a <span className="break-all">{new URL(v.peticion.redirect_uri).host}</span>.
              </p>
              <fieldset className="space-y-2">
                <legend className="fm-label">Qué podrá hacer</legend>
                <label className="fm-integ-opcion">
                  <input type="radio" name="permiso" value="leer" defaultChecked={!v.peticion.pideEscritura && !v.peticion.pideEdicion} />
                  <span><strong>Solo consultar</strong><br /><span style={{ color: 'var(--text-muted)' }}>Lee meses, gastos, huchas y estadísticas.</span></span>
                </label>
                <label className="fm-integ-opcion">
                  <input type="radio" name="permiso" value="anadir" defaultChecked={v.peticion.pideEscritura && !v.peticion.pideEdicion} />
                  <span><strong>Consultar y añadir</strong><br /><span style={{ color: 'var(--text-muted)' }}>Además apunta gastos, ingresos, transferencias y movimientos de huchas, e importa extractos.</span></span>
                </label>
                <label className="fm-integ-opcion">
                  <input type="radio" name="permiso" value="editar" defaultChecked={v.peticion.pideEdicion} />
                  <span><strong>Añadir, editar y eliminar</strong><br /><span style={{ color: 'var(--text-muted)' }}>Además cambia y borra gastos, ingresos y movimientos de huchas de los meses abiertos (concepto, cuenta, fecha o mes), divide ingresos entre cuentas, bloquea y desbloquea meses con tu permiso, y cambia las reglas de importación.</span></span>
                </label>
              </fieldset>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                Incluye tu parte Personal y el Hogar si tienes acceso. Puedes desconectarla cuando quieras en Configuración › Integraciones.
              </p>
              <div className="flex gap-2 pt-1 [&>*]:flex-1">
                <button type="submit" name="decision" value="denegar" className={buttonClasses('secondary')}>Cancelar</button>
                <button type="submit" name="decision" value="permitir" className={buttonClasses('primary')}>Permitir</button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
