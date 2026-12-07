'use client';

import { useMemo, useState } from 'react';
import { buscarIconos, esEmoji } from '@/lib/categoryIcons';

const EMOJIS = [
  '🛒', '🍽️', '☕', '🍺', '🍕', '🥦', '🏠', '🛋️', '🔧', '🧹', '💡', '💧', '🔥', '📶', '📱', '💻',
  '🚗', '⛽', '🅿️', '🚌', '🚆', '✈️', '🏖️', '🧳', '🏥', '💊', '🦷', '👓', '💇', '🧴', '👕', '👟',
  '🎁', '🎉', '🎬', '🎮', '📚', '🎵', '🏋️', '⚽', '🐶', '🐱', '👶', '🎓', '🏦', '💳', '💰', '💶',
  '📈', '🧾', '🛡️', '⚖️', '🏛️', '❤️', '🤝', '🔁', '📦', '🧸', '🌱', '⭐', '❓', '🚫',
];

/** Galería de iconos de categoría con buscador, o un emoji; el seleccionado toma `color` */
export default function IconPicker({ value, color, onChange }: { value: string | null; color: string; onChange: (id: string) => void }) {
  const [modo, setModo] = useState<'icono' | 'emoji'>(esEmoji(value) ? 'emoji' : 'icono');
  const [q, setQ] = useState('');
  const grupos = useMemo(() => buscarIconos(q), [q]);
  const caja = { maxHeight: 'min(40dvh, 320px)', borderColor: 'var(--btn-border)', ['--fm-c' as string]: color };
  const activoStyle = { borderColor: 'var(--fm-c)', color: 'var(--fm-c)', background: 'color-mix(in srgb, var(--fm-c) 12%, transparent)' };
  return (
    <div style={{ ['--fm-c' as string]: color }}>
      <div className="fm-tabs mb-3 max-w-[220px]" role="group" aria-label="Tipo de icono">
        {(['icono', 'emoji'] as const).map(m => (
          <button key={m} type="button" className="fm-tab" aria-pressed={modo === m} onClick={() => setModo(m)}
            style={modo === m ? { background: 'var(--fm-c)' } : undefined}>
            {m === 'icono' ? 'Icono' : 'Emoji'}
          </button>
        ))}
      </div>
      {modo === 'icono' ? (
        <>
          <input className="fm-input mb-3" placeholder="Buscar: luz, coche, mascota, seguro…" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar icono" />
          <div className="overflow-y-auto rounded-[var(--radius-control)] border px-2.5 pb-2.5" style={caja}>
            {grupos.length === 0 && <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Ningún icono coincide con «{q}».</p>}
            {grupos.map(g => (
              <div key={g.grupo}>
                <p className="sticky top-0 z-[1] pt-2.5 pb-1.5 text-[12.5px] font-semibold" style={{ color: 'var(--text-muted)', background: 'var(--bg-card)' }}>{g.grupo}</p>
                <div className="grid gap-1" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(44px, 1fr))' }}>
                  {g.iconos.map(ic => {
                    const activo = value === ic.id;
                    return (
                      <button key={g.grupo + ic.label} type="button" aria-pressed={activo} aria-label={ic.label} title={ic.label}
                        onClick={() => onChange(ic.id)}
                        className={`fm-icon-option h-11 grid place-items-center rounded-[10px] border cursor-pointer transition-colors [&_svg]:w-5 [&_svg]:h-5 ${activo ? '' : 'border-transparent hover:bg-[var(--btn-hover)]'}`}
                        style={activo ? activoStyle : { color: 'var(--text-secondary)' }}>
                        <ic.icon aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        <>
          <label className="fm-label" htmlFor="emoji-propio">Escribe o pega un emoji</label>
          <input id="emoji-propio" className="fm-input mb-3 text-lg" maxLength={16} placeholder="🙂"
            value={esEmoji(value) ? value : ''}
            onChange={e => { const v = e.target.value.trim(); if (esEmoji(v)) onChange(v); }} />
          <div className="overflow-y-auto rounded-[var(--radius-control)] border p-2.5 grid gap-1" style={{ ...caja, gridTemplateColumns: 'repeat(auto-fill, minmax(44px, 1fr))' }}>
            {EMOJIS.map(e => {
              const activo = value === e;
              return (
                <button key={e} type="button" aria-pressed={activo} aria-label={`Emoji ${e}`} onClick={() => onChange(e)}
                  className={`h-11 grid place-items-center rounded-[10px] border cursor-pointer text-[22px] leading-none ${activo ? '' : 'border-transparent hover:bg-[var(--btn-hover)]'}`}
                  style={activo ? activoStyle : undefined}>
                  {e}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
