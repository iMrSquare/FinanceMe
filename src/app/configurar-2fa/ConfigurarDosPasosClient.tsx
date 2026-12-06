'use client';
import { useState } from 'react';
import Image from 'next/image';
import { ShieldIcon } from '@/components/icons';
import { ToastProvider } from '@/components/ui/Feedback';
import { ActivarDosPasos, CodigosRecuperacion } from '@/components/configuracion/DosPasosCard';

export default function ConfigurarDosPasosClient({ nombre, inicio }: { nombre: string; inicio: string }) {
  const [codigos, setCodigos] = useState<string[] | null>(null);

  async function salir() {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.replace('/login');
  }

  return (
    <ToastProvider>
      <main className="min-h-screen min-h-[100dvh] flex flex-col items-center justify-center px-4 py-10" style={{ background: 'var(--bg-page)' }}>
        <div className="w-full max-w-[520px]">
          <header className="flex flex-col items-center text-center mb-6">
            <Image src="/logo-financeme.png" alt="" width={56} height={56} priority className="w-14 h-14" />
            <h1 className="mt-3 text-[22px] font-semibold tracking-[-0.01em]" style={{ color: 'var(--text-primary)' }}>Configura la verificación en dos pasos</h1>
            <p className="mt-1 text-[15px]" style={{ color: 'var(--text-muted)' }}>
              Hola, {nombre}. Un administrador la ha hecho obligatoria en tu cuenta. Solo te llevará un minuto.
            </p>
          </header>

          <section className="fm-card p-5 sm:p-6">
            <div className="flex items-center gap-3 mb-5">
              <span className="fm-caticon" style={{ ['--fm-c' as string]: 'var(--accent-mode)' }} aria-hidden="true"><ShieldIcon /></span>
              <h2 className="text-base font-semibold" style={{ color: 'var(--text-primary)' }}>{codigos ? 'Tus códigos de recuperación' : 'Vincula tu móvil'}</h2>
            </div>
            {codigos
              ? <CodigosRecuperacion codigos={codigos} textoListo="Continuar" onListo={() => { window.location.href = inicio; }} />
              : <ActivarDosPasos onActivado={setCodigos} />}
          </section>

          <p className="mt-6 text-center text-[13px]">
            <button type="button" onClick={salir} className="fm-login-link">Cerrar sesión</button>
          </p>
        </div>
      </main>
    </ToastProvider>
  );
}
