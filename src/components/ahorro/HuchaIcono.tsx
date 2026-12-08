import CategoryIconGlyph from '@/components/CategoryIconGlyph';

/** Icono de una hucha: el elegido de la biblioteca de categorías o, si no tiene, el de hucha */
export const iconoHucha = (icono: string | null | undefined) => icono || 'PiggyBank';

export default function HuchaIcono({ icono, className = 'w-4 h-4' }: { icono: string | null | undefined; className?: string }) {
  return <CategoryIconGlyph iconId={iconoHucha(icono)} className={`shrink-0 ${className}`} style={{ color: 'var(--saving)' }} />;
}
