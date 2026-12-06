import type { ReactNode } from 'react';

interface Props {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  /** En móvil, las acciones pasan a una fila propia bajo el título */
  stackOnMobile?: boolean;
  /** Acciones centradas con el bloque de título y sin margen inferior (la página ya separa con gap) */
  compacto?: boolean;
}

export default function PageHeader({ title, subtitle, actions, stackOnMobile, compacto }: Props) {
  // Clases literales para que Tailwind las genere
  const alinear = stackOnMobile
    ? `flex-col ${compacto ? 'sm:flex-row sm:items-center' : 'sm:flex-row sm:items-end'}`
    : compacto ? 'items-center' : 'items-end';
  return (
    <div className={`flex flex-wrap justify-between gap-3 ${compacto ? '' : 'mb-6 lg:mb-7'} ${alinear}`}>
      {/* El título no se recorta: si no caben las acciones al lado, bajan a otra fila */}
      <div className={`min-w-0 max-w-full sm:flex-[1_0_auto] ${stackOnMobile ? '' : 'max-sm:flex-1'}`}>
        <h1 className="text-2xl sm:text-[28px] lg:text-[40px] leading-tight lg:leading-[1.1] font-semibold lg:font-medium tracking-[-0.015em] lg:tracking-[-0.025em] truncate" style={{ color: 'var(--text-primary)' }}>{title}</h1>
        {/* El subtítulo no ensancha el bloque (contain: inline-size), así las acciones siguen a la derecha del título;
            en tablet, si hay acciones al lado, se oculta para que no quede en tres líneas */}
        {subtitle && <p className={`text-sm lg:text-[15px] mt-1 lg:mt-2 sm:[contain:inline-size] ${actions ? 'sm:max-lg:hidden' : ''}`} style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
      </div>
      {actions && <div className={`flex items-center gap-2 shrink-0 sm:ml-auto ${stackOnMobile ? 'max-sm:[&>select]:flex-1 max-sm:[&>select]:max-w-none' : ''}`}>{actions}</div>}
    </div>
  );
}
