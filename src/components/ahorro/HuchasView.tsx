'use client';

import { useCallback, useEffect, useState } from 'react';
import { BackToModulos } from '@/components/modulos/ModulosHub';
import InfoExpand from '@/components/InfoExpand';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MonthYearInput } from '@/components/MonthYearInput';
import { PencilIcon, PiggyIcon, TrashIcon } from '@/components/icons';
import Button, { IconButton } from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import Modal from '@/components/ui/Modal';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import { Barra, EMOJI_PRESETS, Estado, PlusIcon } from '@/components/ahorro/AhorroView';
import { fmtMesAnio, type EstadoObjetivo } from '@/lib/ahorroObjetivos';
import { estadoHucha, mensualHucha, mensualHuchas } from '@/lib/huchas';
import { formatEUR } from '@/lib/format';
import type { Hucha } from '@/lib/db';

const ESTADO: Record<EstadoObjetivo, { t: string; tone: 'ok' | 'mal' | 'neutro' }> = {
  completado: { t: 'Conseguido', tone: 'ok' }, vencido: { t: 'Fuera de plazo', tone: 'mal' }, en_progreso: { t: 'En curso', tone: 'neutro' },
};

interface HuchaForm {
  id?: number; nombre: string; emoji: string; saldo_inicial: string;
  conObjetivo: boolean; objetivo: string; fecha_objetivo: string;
}
const vacia: HuchaForm = { nombre: '', emoji: '', saldo_inicial: '', conObjetivo: false, objetivo: '', fecha_objetivo: '' };
const aForm = (h: Hucha): HuchaForm => ({
  id: h.id, nombre: h.nombre, emoji: h.emoji ?? '', saldo_inicial: String(h.saldo_inicial),
  conObjetivo: h.objetivo != null, objetivo: h.objetivo != null ? String(h.objetivo) : '', fecha_objetivo: h.fecha_objetivo ?? '',
});

function HuchaModal({ form, setForm, onClose, onSave, saving }: {
  form: HuchaForm; setForm: (f: HuchaForm) => void; onClose: () => void; onSave: () => void; saving: boolean;
}) {
  const saldoOk = form.saldo_inicial === '' || !isNaN(parseFloat(form.saldo_inicial));
  const objetivoOk = !form.conObjetivo || parseFloat(form.objetivo) > 0;
  const valido = form.nombre.trim() && saldoOk && objetivoOk;
  // Años del selector: desde el de la fecha guardada (si es pasada) hasta 15 años vista
  const hoy = new Date().getFullYear();
  const desde = Math.min(hoy, Number(form.fecha_objetivo.slice(0, 4)) || hoy);
  const years = Array.from({ length: hoy + 16 - desde }, (_, i) => desde + i);
  return (
    <Modal title={form.id ? 'Editar hucha' : 'Nueva hucha'} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !valido}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) onSave(); }}>
        <fieldset className="mb-3.5">
          <legend className="fm-label">Emoji (opcional)</legend>
          <div className="flex flex-wrap gap-1">
            {EMOJI_PRESETS.map(e => (
              <button key={e} type="button" onClick={() => setForm({ ...form, emoji: form.emoji === e ? '' : e })} aria-pressed={form.emoji === e} aria-label={`Emoji ${e}`}
                className="w-10 h-10 rounded-[var(--radius-control)] text-xl grid place-items-center cursor-pointer transition-colors"
                style={{ background: form.emoji === e ? 'color-mix(in srgb, var(--accent-mode) 14%, transparent)' : 'transparent', outline: form.emoji === e ? '2px solid var(--accent-mode)' : undefined }}>
                {e}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="mb-3.5">
          <label htmlFor="hucha-nombre" className="fm-label">Nombre</label>
          <input id="hucha-nombre" className="fm-input" value={form.nombre} onChange={e => setForm({ ...form, nombre: e.target.value })} placeholder="Ej: Fondo de emergencia" />
        </div>
        <div className="mb-3.5">
          <label htmlFor="hucha-saldo" className="fm-label">Saldo inicial (€)</label>
          <input id="hucha-saldo" className="fm-input" type="number" step="0.01" inputMode="decimal" value={form.saldo_inicial} onChange={e => setForm({ ...form, saldo_inicial: e.target.value })} placeholder="0,00" />
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Lo que ya hay hoy en esta hucha. A partir de aquí, las aportaciones y retiradas se apuntarán desde el Mes.</p>
        </div>
        <label className="flex items-center gap-2 mb-3.5 text-sm cursor-pointer" style={{ color: 'var(--text-primary)' }}>
          <input type="checkbox" checked={form.conObjetivo} onChange={e => setForm({ ...form, conObjetivo: e.target.checked })} />
          Tiene un objetivo de ahorro
        </label>
        {form.conObjetivo && <>
          <div className="mb-3.5">
            <label htmlFor="hucha-objetivo" className="fm-label">Importe objetivo (€)</label>
            <input id="hucha-objetivo" className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={form.objetivo} onChange={e => setForm({ ...form, objetivo: e.target.value })} placeholder="0,00" />
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <span className="fm-label">Fecha objetivo (opcional)</span>
              {form.fecha_objetivo && <button type="button" className="text-xs underline cursor-pointer" style={{ color: 'var(--text-muted)' }} onClick={() => setForm({ ...form, fecha_objetivo: '' })}>Quitar fecha</button>}
            </div>
            <MonthYearInput value={form.fecha_objetivo} onChange={v => setForm({ ...form, fecha_objetivo: v })} className="fm-input" ariaLabel="Fecha objetivo" years={years} />
            <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Con fecha, la app calcula cuánto aportar al mes y lo lleva al Presupuesto.</p>
          </div>
        </>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export default function HuchasView({ canEdit = true }: { canEdit?: boolean }) {
  const toast = useToast();
  const [items, setItems] = useState<Hucha[] | null>(null);
  const [form, setForm] = useState<HuchaForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [borrar, setBorrar] = useState<Hucha | null>(null);

  const cargar = useCallback(() => fetch('/api/huchas').then(r => r.json()).then(d => setItems(Array.isArray(d) ? d : [])).catch(() => setItems([])), []);
  useEffect(() => { cargar(); }, [cargar]);

  async function guardar() {
    if (!form) return;
    setSaving(true);
    const body = {
      nombre: form.nombre.trim(), emoji: form.emoji || null, saldo_inicial: form.saldo_inicial === '' ? 0 : Number(form.saldo_inicial),
      objetivo: form.conObjetivo ? Number(form.objetivo) : null, fecha_objetivo: form.conObjetivo && form.fecha_objetivo ? form.fecha_objetivo : null,
    };
    const res = await fetch(form.id ? `/api/huchas/${form.id}` : '/api/huchas', { method: form.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    setSaving(false);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar la hucha', 'error'); return; }
    setForm(null); toast('Hucha guardada'); cargar();
  }
  async function eliminar(h: Hucha) {
    const res = await fetch(`/api/huchas/${h.id}`, { method: 'DELETE' });
    setBorrar(null);
    if (!res.ok) { toast('No se pudo eliminar la hucha', 'error'); return; }
    toast('Hucha eliminada'); cargar();
  }

  const lista = items ?? [];
  const total = lista.reduce((s, h) => s + h.saldo, 0);
  const conObjetivo = lista.filter(h => h.objetivo != null);
  const mensualTotal = mensualHuchas(lista);
  const nueva = () => setForm({ ...vacia });

  return (
    <div>
      <div className="mb-3"><BackToModulos href="/hogar/modulos" /></div>
      <PageHeader title="Huchas" subtitle="El dinero apartado de la casa, separado por huchas"
        actions={canEdit ? <Button size="sm" variant="primary" icon={<PlusIcon />} onClick={nueva}>Nueva hucha</Button> : undefined}
        info={
          <InfoExpand title="¿Qué son las Huchas?">
            <p>Cada hucha es un dinero apartado (fondo de emergencia, vacaciones, coche…). Puede tener un objetivo con importe y, si quieres, fecha; con fecha, lo que toca aportar al mes aparece como fila Modular en el Presupuesto.</p>
            <p className="mt-2">Al crear una hucha indica cuánto hay hoy en ella. Las aportaciones y las retiradas se apuntarán desde el Mes, para que quede claro cuándo ahorras y cuándo tiras de ahorros.</p>
          </InfoExpand>
        } />

      {lista.length > 0 && (
        <Summary label="Total en huchas" value={formatEUR(total)} tone="saving"
          stats={[
            { label: 'Huchas', value: String(lista.length), sub: conObjetivo.length ? `${conObjetivo.length} con objetivo` : 'Ninguna con objetivo' },
            { label: 'Aportación mensual', value: formatEUR(mensualTotal), tone: 'saving', sub: 'para cumplir los objetivos a tiempo' },
          ]} />
      )}

      {items === null ? <div className="fm-card"><SkeletonRows rows={3} /></div> : lista.length === 0 ? (
        <div className="fm-card">
          <EmptyState icon={<PiggyIcon />} title="Aún no hay huchas"
            text="Crea una hucha por cada dinero que tengas apartado e indica cuánto hay hoy en ella."
            action={canEdit ? <Button variant="primary" icon={<PlusIcon />} onClick={nueva}>Nueva hucha</Button> : undefined} />
        </div>
      ) : (
        <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {lista.map(h => {
            const est = estadoHucha(h);
            const pct = h.objetivo ? (h.saldo / h.objetivo) * 100 : 0;
            const mensual = mensualHucha(h);
            return (
              <li key={h.id} className="fm-card p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-semibold text-base flex items-center gap-2 truncate" style={{ color: 'var(--text-primary)' }}>
                      {h.emoji && <span className="text-xl leading-none" aria-hidden="true">{h.emoji}</span>}{h.nombre}
                    </h3>
                    <p className="text-[13px] mt-0.5 first-letter:uppercase" style={{ color: 'var(--text-muted)' }}>
                      {h.objetivo == null ? 'Sin objetivo' : h.fecha_objetivo ? `Objetivo para ${fmtMesAnio(h.fecha_objetivo)}` : 'Objetivo sin fecha'}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {est && <Estado texto={ESTADO[est].t} tone={ESTADO[est].tone} />}
                    {canEdit && <>
                      <IconButton label={`Editar ${h.nombre}`} onClick={() => setForm(aForm(h))}><PencilIcon /></IconButton>
                      <IconButton label={`Eliminar ${h.nombre}`} onClick={() => setBorrar(h)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                    </>}
                  </div>
                </div>
                {h.objetivo == null ? (
                  <p className="text-2xl font-semibold tabular-nums" style={{ color: 'var(--saving)' }}>{formatEUR(h.saldo)}</p>
                ) : <>
                  <div>
                    <div className="flex items-baseline justify-between mb-1.5 text-sm">
                      <span><strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>{formatEUR(h.saldo)}</strong> <span style={{ color: 'var(--text-muted)' }}>de {formatEUR(h.objetivo)}</span></span>
                      <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{Math.min(Math.max(pct, 0), 100).toFixed(0)} %</span>
                    </div>
                    <Barra pct={pct} />
                  </div>
                  <p className="text-sm" style={{ color: est === 'vencido' ? 'var(--money-out)' : 'var(--text-secondary)' }}>
                    {est === 'completado' ? 'Objetivo conseguido'
                      : est === 'vencido' ? `Fecha superada; faltan ${formatEUR(h.objetivo - h.saldo)}`
                      : mensual != null ? <>Aporta <strong style={{ color: 'var(--text-primary)' }}>{formatEUR(mensual)}</strong> al mes para llegar a tiempo</>
                      : `Faltan ${formatEUR(h.objetivo - h.saldo)}`}
                  </p>
                </>}
              </li>
            );
          })}
        </ul>
      )}

      {form && <HuchaModal form={form} setForm={setForm} onClose={() => setForm(null)} onSave={guardar} saving={saving} />}
      {borrar && <ConfirmDialog message={`¿Eliminar la hucha «${borrar.nombre}»? Se perderá su saldo (${formatEUR(borrar.saldo)}).`} onConfirm={() => eliminar(borrar)} onCancel={() => setBorrar(null)} />}
    </div>
  );
}
