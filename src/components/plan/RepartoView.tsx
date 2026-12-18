'use client';

import { useEffect, useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { SkeletonRows, useToast } from '@/components/ui/Feedback';
import { formatEUR } from '@/lib/format';
import { BankIcon, HomeIcon, PiggyIcon } from '@/components/icons';
import type { LineaReparto, Reparto } from '@/lib/reparto';

const PERIODO: Record<string, string> = { mensual: '', bimensual: 'cada 2 meses', trimestral: 'cada 3 meses', semestral: 'cada 6 meses', anual: 'al año' };
const euros = (n: number, estimado: boolean) => `${estimado ? '~' : ''}${formatEUR(n)}`;

/** El Plan como reparto: cuánto apartar cada mes y dónde, con lo que queda libre */
export default function RepartoView({ scope, canEdit = true }: { scope: 'personal' | 'hogar'; canEdit?: boolean }) {
  const toast = useToast();
  const url = `/api/${scope}/plan/reparto`;
  const [datos, setDatos] = useState<Reparto | null>(null);
  const [editar, setEditar] = useState<LineaReparto | null>(null);
  useEffect(() => { fetch(url).then(r => r.json()).then(d => { if (d?.grupos) setDatos(d); }).catch(() => {}); }, [url]);

  async function guardar(l: LineaReparto, d: { apartado: string; estimado: boolean; estimado_meses: number }) {
    const res = await fetch(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: l.id, ...d }) }).catch(() => null);
    const r = await res?.json().catch(() => null);
    if (!res?.ok || !r?.grupos) { toast(r?.error ?? 'No se pudo guardar', 'error'); return; }
    setDatos(r); setEditar(null); toast('Guardado');
  }

  if (!datos) return <SkeletonRows rows={8} />;
  const ingresoLabel = scope === 'hogar' ? 'Aportaciones al mes' : 'Ingresos al mes';
  return (
    <div>
      <section className="fm-card p-4 mb-5 grid grid-cols-3 gap-3 text-center" aria-label="Totales del mes">
        <div><p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>{ingresoLabel}</p><p className="text-lg font-semibold tabular-nums text-money-in">{formatEUR(datos.totalIngresos)}</p></div>
        <div><p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>Fijo</p><p className="text-lg font-semibold tabular-nums">{euros(datos.totalFijo, datos.estimado)}</p></div>
        <div><p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>Libre</p><p className={`text-lg font-semibold tabular-nums ${datos.libre < 0 ? 'text-money-out' : ''}`}>{euros(datos.libre, datos.estimado)}</p></div>
      </section>

      {datos.grupos.map(g => (
        <section key={g.nombre} className="fm-card mb-4" aria-label={g.nombre}>
          <div className="flex items-center gap-3 px-4 py-3 border-b rounded-t-[inherit]"
            style={{ borderColor: 'var(--divider)', background: `color-mix(in srgb, ${g.color ?? 'var(--accent-mode)'} 9%, transparent)`, boxShadow: `inset 3px 0 0 ${g.color ?? 'var(--accent-mode)'}` }}>
            <span className="fm-caticon" style={{ ['--fm-c' as string]: g.color ?? 'var(--accent-mode)' }} aria-hidden="true">
              {g.clase === 'hogar' ? <HomeIcon /> : g.clase === 'ahorro' ? <PiggyIcon /> : <BankIcon />}
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[12px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>{g.queda ? 'Se queda en' : 'Mover a'}</span>
              <h2 className="font-semibold text-[15px] truncate">{g.queda ? g.nombre.replace(/^Se queda en /, '') : g.nombre}</h2>
            </span>
            <span className="text-right">
              <span className="block text-[12px]" style={{ color: 'var(--text-muted)' }}>{g.lineas.length} {g.lineas.length === 1 ? 'línea' : 'líneas'}</span>
              <span className="font-semibold tabular-nums text-[15px]">{euros(g.total, g.estimado)}</span>
            </span>
          </div>
          <ul>
            {g.lineas.map(l => (
              <li key={l.id} className="flex items-center gap-3 px-4 min-h-11 border-b last:border-b-0" style={{ borderColor: 'var(--divider)' }}>
                <span className="flex-1 min-w-0">
                  <span className="block truncate text-sm">{l.concepto}</span>
                  <span className="block text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {l.estimado ? `Media de ${l.estimado_meses} meses` : PERIODO[l.periodicidad] ? `${formatEUR(l.importe)} ${PERIODO[l.periodicidad]}` : l.tipo === 'traspaso' ? 'Traspaso' : 'Cada mes'}
                    {l.apartado ? ' · se aparta a mano' : ''}
                  </span>
                </span>
                <span className="tabular-nums text-sm">{euros(l.mensual, l.estimado)}</span>
                {canEdit && <Button size="sm" variant="ghost" onClick={() => setEditar(l)} aria-label={`Editar ${l.concepto}`}>Editar</Button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {datos.grupos.length === 0 && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>No hay nada en el Plan todavía.</p>}

      {editar && <EditarLinea l={editar} sugerencias={datos.sugerencias} principal={datos.principal} onClose={() => setEditar(null)} onGuardar={d => guardar(editar, d)} />}
    </div>
  );
}

function EditarLinea({ l, sugerencias, principal, onClose, onGuardar }: {
  l: LineaReparto; sugerencias: string[]; principal: string | null; onClose: () => void;
  onGuardar: (d: { apartado: string; estimado: boolean; estimado_meses: number }) => void;
}) {
  const [apartado, setApartado] = useState(l.apartado ?? '');
  const [estimado, setEstimado] = useState(l.estimado);
  const [meses, setMeses] = useState(String(l.estimado_meses ?? 3));
  return (
    <Modal title={l.concepto} onClose={onClose} width="28rem"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={() => onGuardar({ apartado, estimado, estimado_meses: Number(meses) || 3 })}>Guardar</Button></>}>
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor="rp-apartado" className="fm-label">Se aparta en</label>
          <input id="rp-apartado" className="fm-input" list="rp-sugerencias" value={apartado} onChange={e => setApartado(e.target.value)}
            placeholder={`Automático: ${l.grupo}`} maxLength={60} />
          <datalist id="rp-sugerencias">{sugerencias.map(s => <option key={s} value={s} />)}</datalist>
          <p className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>
            Vacío: se deduce (traspaso a su cuenta, pago al Hogar, cuenta del gasto{principal ? ` o se queda en ${principal}` : ''}).
          </p>
        </div>
        {l.con_categoria && (
          <div>
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input type="checkbox" className="w-4 h-4" checked={estimado} onChange={e => setEstimado(e.target.checked)} />
              Importe estimado: la media de lo gastado
            </label>
            {estimado && (
              <div className="mt-2 flex items-center gap-2 text-sm">
                <label htmlFor="rp-meses">De los últimos</label>
                <input id="rp-meses" className="fm-input !w-20" type="number" min={1} max={24} value={meses} onChange={e => setMeses(e.target.value)} />
                <span>meses</span>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
