'use client';

import HuchaIcono from '@/components/ahorro/HuchaIcono';
import { useState } from 'react';
import Link from 'next/link';
import { PencilIcon, PiggyIcon, TrashIcon } from '@/components/icons';
import Button, { IconButton } from '@/components/ui/Button';
import Section from '@/components/ui/Section';
import Modal from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { EmptyState, useToast } from '@/components/ui/Feedback';
import { formatEUR } from '@/lib/format';
import { mensualHucha } from '@/lib/huchas';
import { fmtMesAnio } from '@/lib/ahorroObjetivos';
import type { AhorroPrevisto, Hucha } from '@/lib/db';

interface Form { id?: number; hucha_id: string; concepto: string; importe: string }

const nombreHucha = (h: { nombre: string }) => h.nombre;
const redondo = (n: number) => Math.round(n * 100) / 100;

function PlusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}

function PrevistoModal({ form, setForm, huchas, onClose, onSave, saving }: {
  form: Form; setForm: (f: Form) => void; huchas: Hucha[]; onClose: () => void; onSave: () => void; saving: boolean;
}) {
  const valido = form.hucha_id && parseFloat(form.importe) > 0;
  const hucha = huchas.find(h => String(h.id) === form.hucha_id);
  const sugerido = hucha ? mensualHucha(hucha) : null;
  return (
    <Modal title={form.id ? 'Editar ahorro previsto' : 'Nuevo ahorro previsto'} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !valido}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) onSave(); }}>
        <div className="mb-3.5">
          <label htmlFor="ap-hucha" className="fm-label">Hucha</label>
          <select id="ap-hucha" className="fm-input" value={form.hucha_id} onChange={e => setForm({ ...form, hucha_id: e.target.value })}>
            <option value="" disabled>Elige una cuenta de ahorro</option>
            {huchas.map(h => <option key={h.id} value={h.id}>{nombreHucha(h)}</option>)}
          </select>
        </div>
        <div className="mb-3.5">
          <label htmlFor="ap-importe" className="fm-label">Importe al mes (€)</label>
          <input id="ap-importe" className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={form.importe}
            onChange={e => setForm({ ...form, importe: e.target.value })} placeholder="0,00" />
          {sugerido != null && sugerido > 0 && (
            <p className="text-xs mt-1.5 flex items-center gap-2 flex-wrap" style={{ color: 'var(--text-muted)' }}>
              Para llegar a tiempo a su objetivo: {formatEUR(sugerido)} al mes.
              <button type="button" className="underline font-medium cursor-pointer" style={{ color: 'var(--accent-mode)' }}
                onClick={() => setForm({ ...form, importe: String(redondo(sugerido)) })}>Usar este importe</button>
            </p>
          )}
        </div>
        <div>
          <label htmlFor="ap-concepto" className="fm-label">Concepto (opcional)</label>
          <input id="ap-concepto" className="fm-input" value={form.concepto} onChange={e => setForm({ ...form, concepto: e.target.value })} placeholder="Ej: Transferencia de la nómina" />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Sección «Ahorro previsto» del Previsto de Hogar: lo que va a cada hucha al mes */
export default function AhorroPrevistoSection({ lineas, huchas, canEdit, onChanged, scope = 'hogar' }: {
  lineas: AhorroPrevisto[]; huchas: Hucha[]; canEdit: boolean; onChanged: () => void;
  /** Hogar: huchas de la casa; Personal: las propias */
  scope?: 'hogar' | 'personal';
}) {
  const api = scope === 'personal' ? '/api/personal/huchas/previsto' : '/api/huchas/previsto';
  const toast = useToast();
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);
  const [borrar, setBorrar] = useState<AhorroPrevisto | null>(null);
  const total = lineas.reduce((s, l) => s + l.importe, 0);

  async function enviar(id: number | undefined, body: { hucha_id: number; concepto: string | null; importe: number }) {
    const res = await fetch(id ? `${api}/${id}` : api, {
      method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar', 'error'); return false; }
    onChanged();
    return true;
  }
  async function guardar() {
    if (!form) return;
    setSaving(true);
    const ok = await enviar(form.id, { hucha_id: Number(form.hucha_id), concepto: form.concepto.trim() || null, importe: Number(form.importe) });
    setSaving(false);
    if (ok) { setForm(null); toast('Ahorro previsto guardado'); }
  }
  async function eliminar(l: AhorroPrevisto) {
    const res = await fetch(`${api}/${l.id}`, { method: 'DELETE' });
    setBorrar(null);
    if (!res.ok) { toast('No se pudo eliminar', 'error'); return; }
    toast('Línea eliminada'); onChanged();
  }

  // Huchas con objetivo y fecha cuyo previsto no llega (o se pasa) de lo que hace falta
  const sugerencias = huchas.flatMap(h => {
    const sugerido = mensualHucha(h);
    if (sugerido == null || sugerido <= 0) return [];
    const propias = lineas.filter(l => l.hucha_id === h.id);
    const previsto = propias.reduce((s, l) => s + l.importe, 0);
    if (Math.abs(previsto - sugerido) < 0.01) return [];
    return [{ h, sugerido: redondo(sugerido), previsto, propias }];
  });
  async function usarSugerencia(s: (typeof sugerencias)[number]) {
    const ok = s.propias.length === 1
      ? await enviar(s.propias[0].id, { hucha_id: s.h.id, concepto: s.propias[0].concepto, importe: s.sugerido })
      : await enviar(undefined, { hucha_id: s.h.id, concepto: null, importe: s.sugerido });
    if (ok) toast(`${s.h.nombre}: ${formatEUR(s.sugerido)} al mes`);
  }

  const nueva = () => setForm({ hucha_id: huchas.length === 1 ? String(huchas[0].id) : '', concepto: '', importe: '' });

  return (
    <>
      <Section id="sec-ahorro-previsto" title="Ahorro previsto" count={lineas.length} total={formatEUR(total)} tone="saving" toneTotal
        actions={canEdit && huchas.length > 0 ? <Button size="sm" variant="add" icon={<PlusIcon />} onClick={nueva} compactOnMobile>Añadir</Button> : undefined}>
        {huchas.length === 0 ? (
          <EmptyState icon={<PiggyIcon />} title="Aún no tienes cuentas de ahorro"
            text={<>Crea tus cuentas de ahorro en <Link href={`/${scope}/modulos/huchas`} className="underline font-medium" style={{ color: 'var(--accent-mode)' }}>Módulos › Huchas</Link> y aquí indicas cuánto va a cada una al mes.</>} />
        ) : (
          <>
            {lineas.length === 0 ? (
              <EmptyState icon={<PiggyIcon />} title="Sin ahorro previsto"
                text="Indica cuánto quieres apartar en cada cuenta de ahorro al mes. Al crear un Mes entrará como aportación pendiente, que marcas cuando la hagas."
                action={canEdit ? <Button variant="primary" icon={<PlusIcon />} onClick={nueva}>Añadir ahorro previsto</Button> : undefined} />
            ) : (
              <>
                <table className="fm-table">
                  <thead>
                    <tr>
                      <th>Cuenta de ahorro</th>
                      <th>Concepto</th>
                      <th className="fm-num" style={{ textAlign: 'right' }}>Al mes</th>
                      {canEdit && <th style={{ width: 96 }} aria-label="Acciones" />}
                    </tr>
                  </thead>
                  <tbody>
                    {lineas.map(l => (
                      <tr key={l.id}>
                        <td className="font-medium"><span className="inline-flex items-center gap-1.5"><HuchaIcono icono={l.hucha_icono} />{l.hucha_nombre}</span></td>
                        <td style={{ color: l.concepto ? 'var(--text-secondary)' : 'var(--text-muted)' }}>{l.concepto ?? '—'}</td>
                        <td className="fm-num text-saving">{formatEUR(l.importe)}</td>
                        {canEdit && (
                          <td>
                            <div className="fm-row-actions">
                              <IconButton label={`Editar ahorro previsto de ${l.hucha_nombre}`} onClick={() => setForm({ id: l.id, hucha_id: String(l.hucha_id), concepto: l.concepto ?? '', importe: String(l.importe) })}><PencilIcon /></IconButton>
                              <IconButton label={`Eliminar ahorro previsto de ${l.hucha_nombre}`} onClick={() => setBorrar(l)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <ul className="fm-list">
                  {lineas.map(l => {
                    const contenido = (
                      <>
                        <span className="fm-list-body">
                          <span className="fm-list-title inline-flex items-center gap-1.5"><HuchaIcono icono={l.hucha_icono} />{l.hucha_nombre}</span>
                          {l.concepto && <span className="fm-list-meta">{l.concepto}</span>}
                        </span>
                        <span className="fm-list-amount text-saving">{formatEUR(l.importe)}</span>
                      </>
                    );
                    return (
                      <li key={l.id}>
                        {canEdit
                          ? <button type="button" className="fm-list-item" onClick={() => setForm({ id: l.id, hucha_id: String(l.hucha_id), concepto: l.concepto ?? '', importe: String(l.importe) })}
                              aria-label={`${l.hucha_nombre}, ${formatEUR(l.importe)} al mes. Editar`}>{contenido}</button>
                          : <div className="fm-list-item">{contenido}</div>}
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
            {sugerencias.length > 0 && (
              <ul className="px-4 sm:px-5 py-3 flex flex-col gap-2" style={{ borderTop: '1px solid var(--border-card)' }} aria-label="Sugerencias para los objetivos">
                {sugerencias.map(s => (
                  <li key={s.h.id} className="flex items-center justify-between gap-3 flex-wrap text-sm">
                    <span style={{ color: 'var(--text-secondary)' }}>
                      <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>{nombreHucha(s.h)}</strong>: para llegar a {fmtMesAnio(s.h.fecha_objetivo!)} hacen falta{' '}
                      <strong className="font-medium text-saving">{formatEUR(s.sugerido)}</strong> al mes{s.previsto > 0 ? ` (tienes ${formatEUR(s.previsto)})` : ''}.
                    </span>
                    {canEdit && s.propias.length <= 1 && (
                      <Button size="sm" variant="ghost" onClick={() => usarSugerencia(s)}>{s.propias.length ? 'Ajustar' : 'Añadir'} {formatEUR(s.sugerido)}</Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </Section>
      {form && <PrevistoModal form={form} setForm={setForm} huchas={huchas} onClose={() => setForm(null)} onSave={guardar} saving={saving} />}
      {borrar && <ConfirmDialog message={`¿Eliminar el ahorro previsto de «${borrar.hucha_nombre}» (${formatEUR(borrar.importe)} al mes)?`}
        detail="Los meses ya creados no cambian." onConfirm={() => eliminar(borrar)} onCancel={() => setBorrar(null)} />}
    </>
  );
}
