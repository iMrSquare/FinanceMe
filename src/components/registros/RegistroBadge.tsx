import { BoltIcon, DropletIcon } from '@/components/icons';
import { REGISTRO_LABEL, type RegistroTipo } from '@/lib/recurrentes';

const COLOR: Record<RegistroTipo, string> = { luz: 'var(--color-warning)', agua: 'var(--color-info)' };

/**
 * Marca una línea que completa un Registro de luz o agua.
 * pendiente: aún espera el importe real (el importe es la previsión del Presupuesto).
 */
export default function RegistroBadge({ tipo, pendiente = false, title }: { tipo: RegistroTipo; pendiente?: boolean; title?: string }) {
  const Icon = tipo === 'luz' ? BoltIcon : DropletIcon;
  const texto = pendiente ? `${REGISTRO_LABEL[tipo]} · previsto` : REGISTRO_LABEL[tipo];
  return (
    <span className="inline-flex items-center gap-1 px-2 py-px rounded-full text-xs font-medium align-middle whitespace-nowrap"
      style={{
        background: `color-mix(in srgb, ${COLOR[tipo]} 12%, transparent)`, color: COLOR[tipo],
        ...(pendiente ? { outline: `1px dashed color-mix(in srgb, ${COLOR[tipo]} 50%, transparent)`, outlineOffset: -1 } : {}),
      }}
      title={title ?? (pendiente
        ? `Importe previsto: se sustituirá por el real al apuntar el registro de ${REGISTRO_LABEL[tipo].toLowerCase()}`
        : `Importe real del registro de ${REGISTRO_LABEL[tipo].toLowerCase()}`)}>
      <Icon className="w-3 h-3" aria-hidden="true" />{texto}
    </span>
  );
}

/** Selector «Se completa con el registro de…» para fijos y recurrentes de Hogar */
export function RegistroTipoSelect({ id, value, onChange }: { id: string; value: string; onChange: (v: '' | RegistroTipo) => void }) {
  return (
    <div className="mb-3.5">
      <label htmlFor={id} className="fm-label">Se completa con el registro de</label>
      <select id={id} className="fm-input" value={value} onChange={e => onChange(e.target.value as '' | RegistroTipo)}>
        <option value="">Ninguno</option>
        <option value="luz">Luz</option>
        <option value="agua">Agua</option>
      </select>
      <p className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>
        En el Mes, este importe es una previsión: al apuntar la factura en Registros se cambia por el real.
      </p>
    </div>
  );
}
