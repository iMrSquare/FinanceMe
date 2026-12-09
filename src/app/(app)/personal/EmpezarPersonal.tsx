'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import Button, { buttonClasses } from '@/components/ui/Button';

/** Lo que ve en Personal quien aún no lo usa */
export default function EmpezarPersonal({ conHogar }: { conHogar: boolean }) {
  const router = useRouter();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function empezar() {
    setEnviando(true);
    setError(null);
    const res = await fetch('/api/personal/empezar', { method: 'POST' }).catch(() => null);
    setEnviando(false);
    if (!res?.ok) { setError('No se pudo activar. Inténtalo de nuevo.'); return; }
    router.refresh();
  }

  return (
    <div className="max-w-lg mx-auto mt-10 fm-card p-6 text-center">
      <h1 className="text-xl font-semibold mb-2" style={{ color: 'var(--text-primary)' }}>Todavía no usas Personal</h1>
      <p className="text-sm mb-5" style={{ color: 'var(--text-secondary)' }}>
        Personal son tus cuentas, gastos e ingresos, que solo ves tú. No hace falta para usar el Hogar.
      </p>
      <div className="flex flex-col sm:flex-row gap-2 justify-center">
        <Button variant="primary" onClick={empezar} disabled={enviando}>{enviando ? 'Activando…' : 'Empezar a usar Personal'}</Button>
        {conHogar && <Link href="/hogar" className={buttonClasses()}>Ir al Hogar</Link>}
      </div>
      {error && <p role="alert" className="text-sm mt-3" style={{ color: 'var(--danger, #b91c1c)' }}>{error}</p>}
    </div>
  );
}
