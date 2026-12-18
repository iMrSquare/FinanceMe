import { HOGAR, getHuchas, getHogarRecurrentes, getRegistroAgua, getRegistroLuz } from '@/lib/db';
import { getResumenCuentas } from '@/lib/cuentas';
import { totalMensualRecurrentes, vigentes } from '@/lib/recurrentes';
import { getPresupuestoMes } from '@/lib/presupuestoCategorias';
import ModulosHub, { type Modulo } from '@/components/modulos/ModulosHub';
import { BankIcon, BellIcon, ClipboardIcon, PieIcon, PiggyIcon, ReceiptIcon, RepeatIcon, TagsIcon } from '@/components/icons';

export const metadata = { title: 'Hogar · Módulos' };

const fmt = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export default async function HogarModulosPage() {
  const anio = new Date().getFullYear();
  const recurrentes = vigentes(getHogarRecurrentes());
  const huchas = getHuchas();
  const nRegistros = getRegistroLuz().filter(r => r.anio === anio).length + getRegistroAgua().filter(r => r.anio === anio).length;

  const cuentas = getResumenCuentas(HOGAR);
  const hoy = new Date();
  const pres = getPresupuestoMes(HOGAR, hoy.getFullYear(), hoy.getMonth() + 1).categorias.filter(c => c.importe != null);
  const quedaPres = pres.reduce((s, c) => s + (c.importe ?? 0) - c.gastado, 0);
  const modulos: Modulo[] = [
    {
      href: '/hogar/plan?ver=limites',
      titulo: 'Límites por categoría',
      descripcion: 'Cuánto gastar como máximo en cada categoría, mes a mes.',
      dato: pres.length ? `${pres.length} categoría${pres.length !== 1 ? 's' : ''} · quedan ${fmt(quedaPres)} este mes` : 'Sin presupuesto este mes',
      icon: <PieIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/hogar/cuentas',
      titulo: 'Cuentas',
      descripcion: 'El saldo de cada cuenta de la casa, sus movimientos y transferencias.',
      dato: cuentas.length ? `${cuentas.length} cuenta${cuentas.length !== 1 ? 's' : ''} · ${fmt(cuentas.reduce((s, c) => s + c.saldo_actual, 0))}` : 'Sin cuentas',
      icon: <BankIcon className="w-5 h-5" />,
      color: 'var(--accent-hogar)',
    },
    {
      href: '/hogar/modulos/registros',
      titulo: 'Suministros',
      descripcion: 'Facturas y lecturas de luz y agua.',
      dato: nRegistros ? `${nRegistros} registro${nRegistros !== 1 ? 's' : ''} en ${anio}` : `Sin registros en ${anio}`,
      icon: <ClipboardIcon className="w-5 h-5" />,
      color: 'var(--accent-hogar)',
    },
    {
      href: '/hogar/plan?ver=recurrentes',
      titulo: 'Recurrentes',
      descripcion: 'Seguros, comunidad, impuestos y otros pagos periódicos.',
      dato: recurrentes.length ? `${recurrentes.length} recurrente${recurrentes.length !== 1 ? 's' : ''} · ${fmt(totalMensualRecurrentes(recurrentes))}/mes` : 'Sin recurrentes',
      icon: <RepeatIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/hogar/modulos/huchas',
      titulo: 'Ahorro',
      descripcion: 'El dinero apartado de la casa: saldos, objetivos y meta anual.',
      dato: huchas.length
        ? `${huchas.length} cuenta${huchas.length !== 1 ? 's' : ''} de ahorro · ${fmt(huchas.reduce((s, h) => s + h.saldo, 0))}`
        : 'Sin cuentas de ahorro',
      icon: <PiggyIcon className="w-5 h-5" />,
      color: 'var(--saving)',
    },
    {
      href: '/hogar/plan',
      titulo: 'Plan',
      descripcion: 'Lo que se aparta cada mes y dónde: fijos, recurrentes y ahorro.',
      icon: <ReceiptIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/hogar/gestion',
      titulo: 'Categorías y reglas',
      descripcion: 'Las categorías y cómo se clasifica lo que importas.',
      icon: <TagsIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/hogar/estadisticas',
      titulo: 'Estadísticas',
      descripcion: 'En qué se va el dinero, mes a mes.',
      icon: <PieIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/hogar/avisos',
      titulo: 'Avisos',
      descripcion: 'Los próximos pagos.',
      icon: <BellIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
  ];

  return <ModulosHub modulos={modulos} accent="var(--accent-hogar)" subtitulo="Herramientas adicionales de la casa" />;
}
