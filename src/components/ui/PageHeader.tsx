import type { ReactNode } from 'react';

interface Props {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Ayuda desplegable (InfoExpand) junto al título */
  info?: ReactNode;
  actions?: ReactNode;
  /** En móvil, las acciones pasan a una fila propia bajo el título */
  stackOnMobile?: boolean;
}

export default function PageHeader({ title, subtitle, info, actions, stackOnMobile }: Props) {
  return (
    <div className={`flex justify-between gap-3 mb-6 lg:mb-7 ${stackOnMobile ? 'flex-col sm:flex-row sm:items-end' : 'items-end'}`}>
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl sm:text-[28px] lg:text-[40px] leading-tight lg:leading-[1.1] font-semibold lg:font-medium tracking-[-0.015em] lg:tracking-[-0.025em] truncate" style={{ color: 'var(--text-primary)' }}>{title}</h1>
          {info}
        </div>
        {subtitle && <p className="text-sm lg:text-[15px] mt-1 lg:mt-2" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
      </div>
      {actions && <div className={`flex items-center gap-2 shrink-0 ${stackOnMobile ? 'max-sm:[&>select]:flex-1 max-sm:[&>select]:max-w-none' : ''}`}>{actions}</div>}
    </div>
  );
}
