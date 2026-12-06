'use client';
import { useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import Modal from './ui/Modal';

export interface Destino { href: string; label: string; grupo: string; icon?: ReactNode }

const normaliza = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** Buscador del menú (⌘K): salta a cualquier sección escribiendo su nombre */
export default function BuscadorNav({ destinos, onClose }: { destinos: Destino[]; onClose: () => void }) {
  const router = useRouter();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);

  const lista = useMemo(() => {
    const t = normaliza(q.trim());
    return t ? destinos.filter(d => normaliza(`${d.label} ${d.grupo}`).includes(t)) : destinos;
  }, [q, destinos]);

  function ir(d: Destino | undefined) {
    if (!d) return;
    onClose();
    router.push(d.href);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, lista.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); ir(lista[sel]); }
  }

  return (
    <Modal title="Ir a…" onClose={onClose} width="480px">
      <label className="sr-only" htmlFor="buscador-nav">Buscar una sección</label>
      <input id="buscador-nav" className="fm-input" placeholder="Escribe una sección: Mes, Huchas, Avisos…" autoComplete="off"
        value={q} onChange={e => { setQ(e.target.value); setSel(0); }} onKeyDown={onKey}
        role="combobox" aria-expanded="true" aria-controls="buscador-nav-lista" aria-activedescendant={lista[sel] ? `buscador-op-${sel}` : undefined} />
      <ul id="buscador-nav-lista" role="listbox" className="fm-buscador-lista">
        {lista.length === 0 && <li className="fm-buscador-vacio">No hay ninguna sección con ese nombre</li>}
        {lista.map((d, i) => (
          <li key={d.href} id={`buscador-op-${i}`} role="option" aria-selected={i === sel}>
            <button type="button" className="fm-buscador-op" onMouseEnter={() => setSel(i)} onClick={() => ir(d)}>
              {d.icon}<span>{d.label}</span><small>{d.grupo}</small>
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
