import Link from 'next/link';

/** Pestañas que son enlaces (cada una, una página) */
export default function Pestanas({ etiqueta, items }: { etiqueta: string; items: { href: string; label: string; activa: boolean }[] }) {
  return (
    <nav aria-label={etiqueta} className="flex gap-1 mb-5 overflow-x-auto overflow-y-hidden border-b" style={{ borderColor: 'var(--divider)' }}>
      {items.map(p => (
        <Link key={p.href} href={p.href} aria-current={p.activa ? 'page' : undefined}
          className="px-3 min-h-11 inline-flex items-center whitespace-nowrap text-sm font-medium border-b-2 -mb-px"
          style={p.activa ? { borderColor: 'var(--accent-primary)', color: 'var(--text-primary)' } : { borderColor: 'transparent', color: 'var(--text-muted)' }}>
          {p.label}
        </Link>
      ))}
    </nav>
  );
}

/** Categorías y Reglas: dos pestañas de la misma sección */
export function PestanasCategorias({ scope, activa }: { scope: 'personal' | 'hogar'; activa: 'categorias' | 'reglas' }) {
  return <Pestanas etiqueta="Categorías y reglas" items={[
    { href: `/${scope}/gestion`, label: 'Categorías', activa: activa === 'categorias' },
    { href: `/${scope}/reglas`, label: 'Reglas', activa: activa === 'reglas' },
  ]} />;
}
