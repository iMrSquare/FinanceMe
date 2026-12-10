import Link from 'next/link';
import { CheckCircle2 } from 'lucide-react';

/** Enlace del Mes a su conciliación: comprobar los saldos con el banco y cerrar el mes */
export default function AvisoConciliar({ scope, anio, mes }: { scope: 'personal' | 'hogar'; anio: number; mes: number }) {
  return (
    <Link href={`/${scope}/conciliar/${anio}/${mes}`}
      className="flex items-center gap-2 mb-4 px-3 min-h-11 rounded-[var(--radius-control)] text-sm font-medium hover:bg-[var(--row-hover)]"
      style={{ color: 'var(--text-secondary)', border: '1px solid var(--divider)' }}>
      <CheckCircle2 aria-hidden="true" className="w-4 h-4 shrink-0" />
      <span className="flex-1">Conciliar el mes: comprueba los saldos con el banco y ciérralo</span>
      <span aria-hidden="true">›</span>
    </Link>
  );
}
