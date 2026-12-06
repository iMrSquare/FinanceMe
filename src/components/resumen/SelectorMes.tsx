'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { claveMes, mesAnterior, mesParam, mismoMes, type MesRef } from '@/lib/mesesResumen';
import { MESES } from './ResumenParts';

const Calendario = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />
  </svg>
);
const Abajo = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
);
const Flecha = ({ izq }: { izq?: boolean }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <polyline points={izq ? '15 18 9 12 15 6' : '9 18 15 12 9 6'} />
  </svg>
);

export interface OpcionMes { value: string; label: string }

/**
 * Píldora «‹ Diciembre 2026 ›» para cambiar de mes. `opciones` va del mes más reciente al más antiguo.
 * El desplegable nativo va encima, invisible: se ve la píldora y se abre el menú del sistema.
 */
export function PildoraMes({ id, opciones, valor, onCambiar, vs, className = '' }: {
  id: string; opciones: OpcionMes[]; valor: string; onCambiar: (value: string) => void; vs?: string; className?: string;
}) {
  const i = opciones.findIndex(o => o.value === valor);
  const anterior = i >= 0 && i < opciones.length - 1 ? opciones[i + 1] : null;
  const siguiente = i > 0 ? opciones[i - 1] : null;

  const flecha = (o: OpcionMes | null, izq: boolean) => {
    const label = o ? `Ver ${o.label.toLowerCase()}` : izq ? 'No hay meses anteriores' : 'No hay meses posteriores';
    return (
      <button type="button" className="fm-mes-flecha" onClick={() => o && onCambiar(o.value)} disabled={!o} aria-label={label} title={label}>
        <Flecha izq={izq} />
      </button>
    );
  };

  return (
    <div className={`fm-mes-sel ${className}`} role="group" aria-label="Mes">
      {flecha(anterior, true)}
      <span className="fm-mes-cur">
        <Calendario /><span>{opciones[i]?.label ?? '—'}</span><Abajo />
        <label className="sr-only" htmlFor={id}>Cambiar de mes</label>
        <select id={id} value={valor} onChange={e => onCambiar(e.target.value)}>
          {opciones.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </span>
      {flecha(siguiente, false)}
      {vs && <span className="fm-mes-vs">{vs}</span>}
    </div>
  );
}

/** Selector de mes del Resumen, con «vs <mes anterior>» */
export default function SelectorMes({ base, opciones, elegido, actual }: { base: string; opciones: MesRef[]; elegido: MesRef; actual: MesRef }) {
  const router = useRouter();
  const href = (m: MesRef) => (mismoMes(m, actual) ? base : `${base}?mes=${mesParam(m)}`);
  return (
    <PildoraMes id="resumen-mes"
      opciones={[...opciones].reverse().map(o => ({ value: String(claveMes(o)), label: `${MESES[o.mes - 1]} ${o.anio}` }))}
      valor={String(claveMes(elegido))}
      onCambiar={v => { const m = opciones.find(o => String(claveMes(o)) === v); if (m) router.push(href(m), { scroll: false }); }}
      vs={`vs ${MESES[mesAnterior(elegido).mes - 1].toLowerCase()}`} />
  );
}

const IconoEstadisticas = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="20" x2="18" y2="10" /><line x1="12" y1="20" x2="12" y2="4" /><line x1="6" y1="20" x2="6" y2="14" />
  </svg>
);

/** Botón «Estadísticas» de la cabecera del Resumen, con el mismo estilo que el selector */
export function BotonEstadisticas({ href }: { href: string }) {
  return (
    <Link href={href} className="fm-res-btn" aria-label="Estadísticas"><IconoEstadisticas /><span>Estadísticas</span></Link>
  );
}
