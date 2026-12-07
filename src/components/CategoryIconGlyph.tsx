import { createElement, type SVGProps } from 'react';
import { esEmoji, getCategoryIcon } from '@/lib/categoryIcons';

/** Icono de categoría por su id guardado (etiqueta genérica si no existe); también puede ser un emoji */
export default function CategoryIconGlyph({ iconId, ...props }: { iconId: string | null | undefined } & SVGProps<SVGSVGElement>) {
  if (esEmoji(iconId)) return <i className={`fm-emoji ${props.className ?? ''}`} aria-hidden="true">{iconId}</i>;
  return createElement(getCategoryIcon(iconId), { 'aria-hidden': true, ...props });
}
