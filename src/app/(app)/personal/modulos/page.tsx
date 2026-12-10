import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { getHuchas, getPersonalSuscripciones } from '@/lib/db';
import { getResumenCuentas } from '@/lib/cuentas';
import { totalMensualRecurrentes, vigentes } from '@/lib/recurrentes';
import { getPresupuestoMes } from '@/lib/presupuestoCategorias';
import ModulosHub, { type Modulo } from '@/components/modulos/ModulosHub';
import { BankIcon, PiggyIcon, PieIcon, RepeatIcon } from '@/components/icons';

export const metadata = { title: 'Personal · Módulos' };

const fmt = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export default async function PersonalModulosPage() {
  const session = await getSession();
  if (!session) redirect('/login');

  const recurrentes = vigentes(getPersonalSuscripciones(session.id));
  const huchas = getHuchas({ userId: session.id });

  const cuentas = getResumenCuentas({ userId: session.id });
  const hoy = new Date();
  const pres = getPresupuestoMes({ userId: session.id }, hoy.getFullYear(), hoy.getMonth() + 1).categorias.filter(c => c.importe != null);
  const quedaPres = pres.reduce((s, c) => s + (c.importe ?? 0) - c.gastado, 0);
  const modulos: Modulo[] = [
    {
      href: '/personal/plan?ver=limites',
      titulo: 'Presupuesto',
      descripcion: 'Cuánto gastar como máximo en cada categoría, mes a mes.',
      dato: pres.length ? `${pres.length} categoría${pres.length !== 1 ? 's' : ''} · quedan ${fmt(quedaPres)} este mes` : 'Sin presupuesto este mes',
      icon: <PieIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/personal/cuentas',
      titulo: 'Cuentas',
      descripcion: 'El saldo de cada cuenta, sus movimientos y transferencias.',
      dato: cuentas.length ? `${cuentas.length} cuenta${cuentas.length !== 1 ? 's' : ''} · ${fmt(cuentas.reduce((s, c) => s + c.saldo_actual, 0))}` : 'Sin cuentas',
      icon: <BankIcon className="w-5 h-5" />,
      color: 'var(--accent-personal)',
    },
    {
      href: '/personal/plan?ver=recurrentes',
      titulo: 'Recurrentes',
      descripcion: 'Suscripciones y pagos que se repiten.',
      dato: recurrentes.length ? `${recurrentes.length} recurrente${recurrentes.length !== 1 ? 's' : ''} · ${fmt(totalMensualRecurrentes(recurrentes))}/mes` : 'Sin recurrentes',
      icon: <RepeatIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/personal/modulos/huchas',
      titulo: 'Huchas',
      descripcion: 'Tu dinero apartado: saldos, objetivos y meta anual.',
      dato: huchas.length
        ? `${huchas.length} hucha${huchas.length !== 1 ? 's' : ''} · ${fmt(huchas.reduce((s, h) => s + h.saldo, 0))}`
        : 'Sin huchas',
      icon: <PiggyIcon className="w-5 h-5" />,
      color: 'var(--saving)',
    },
  ];

  return <ModulosHub modulos={modulos} accent="var(--accent-personal)" subtitulo="Herramientas adicionales de tus finanzas personales" />;
}
