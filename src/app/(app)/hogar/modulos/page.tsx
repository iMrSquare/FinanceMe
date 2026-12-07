import { getHuchas, getHogarRecurrentes, getRegistroAgua, getRegistroLuz } from '@/lib/db';
import { totalMensualRecurrentes, vigentes } from '@/lib/recurrentes';
import ModulosHub, { type Modulo } from '@/components/modulos/ModulosHub';
import { ClipboardIcon, PiggyIcon, RepeatIcon } from '@/components/icons';

export const metadata = { title: 'Hogar · Módulos' };

const fmt = (n: number) => n.toLocaleString('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export default async function HogarModulosPage() {
  const anio = new Date().getFullYear();
  const recurrentes = vigentes(getHogarRecurrentes());
  const huchas = getHuchas();
  const nRegistros = getRegistroLuz().filter(r => r.anio === anio).length + getRegistroAgua().filter(r => r.anio === anio).length;

  const modulos: Modulo[] = [
    {
      href: '/hogar/modulos/registros',
      titulo: 'Suministros',
      descripcion: 'Facturas y lecturas de luz y agua.',
      dato: nRegistros ? `${nRegistros} registro${nRegistros !== 1 ? 's' : ''} en ${anio}` : `Sin registros en ${anio}`,
      icon: <ClipboardIcon className="w-5 h-5" />,
      color: 'var(--accent-hogar)',
    },
    {
      href: '/hogar/modulos/recurrentes',
      titulo: 'Recurrentes',
      descripcion: 'Seguros, comunidad, impuestos y otros pagos periódicos.',
      dato: recurrentes.length ? `${recurrentes.length} recurrente${recurrentes.length !== 1 ? 's' : ''} · ${fmt(totalMensualRecurrentes(recurrentes))}/mes` : 'Sin recurrentes',
      icon: <RepeatIcon className="w-5 h-5" />,
      color: 'var(--accent-mode)',
    },
    {
      href: '/hogar/modulos/huchas',
      titulo: 'Huchas',
      descripcion: 'El dinero apartado de la casa: saldos, objetivos y meta anual.',
      dato: huchas.length
        ? `${huchas.length} hucha${huchas.length !== 1 ? 's' : ''} · ${fmt(huchas.reduce((s, h) => s + h.saldo, 0))}`
        : 'Sin huchas',
      icon: <PiggyIcon className="w-5 h-5" />,
      color: 'var(--saving)',
    },
  ];

  return <ModulosHub modulos={modulos} accent="var(--accent-hogar)" subtitulo="Herramientas adicionales de la casa" />;
}
