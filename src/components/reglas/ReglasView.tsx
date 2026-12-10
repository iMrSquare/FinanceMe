'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PencilIcon, TrashIcon } from '@/components/icons';
import Button, { IconButton } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';

type Scope = 'personal' | 'hogar';
type Accion = 'gasto' | 'ingreso' | 'traspaso' | 'ignorar';

interface Regla {
  id: number; texto: string; accion: Accion; concepto: string | null;
  categoria_id: number | null; categoria: string | null; cuenta_id: number | null; cuenta: string | null; cuenta_tipo: string | null;
  importe_min: number | null; importe_max: number | null; dia_min: number | null; dia_max: number | null; sentido: 'cargo' | 'abono' | null;
  condiciones: string; dudosa: boolean;
}
interface Datos { reglas: Regla[]; categorias: { id: number; nombre: string }[]; cuentas: { id: number; nombre: string; tipo: string }[] }

/** Formulario: los números van como texto mientras se escriben */
export interface FormRegla {
  id?: number; texto: string; accion: Accion; concepto: string; categoria_id: string; cuenta_id: string;
  importe_min: string; importe_max: string; dia_min: string; dia_max: string; sentido: '' | 'cargo' | 'abono';
}

const VACIA: FormRegla = { texto: '', accion: 'gasto', concepto: '', categoria_id: '', cuenta_id: '', importe_min: '', importe_max: '', dia_min: '', dia_max: '', sentido: '' };
const ACCIONES: Record<Accion, string> = { gasto: 'Gasto', ingreso: 'Ingreso', traspaso: 'Traspaso', ignorar: 'No importar' };
const txt = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));
const num = (s: string) => (s.trim() === '' ? null : Number(s.replace(',', '.')));

const aForm = (r: Regla): FormRegla => ({
  id: r.id, texto: r.texto, accion: r.accion, concepto: r.concepto ?? '', categoria_id: r.categoria_id ? String(r.categoria_id) : '',
  cuenta_id: r.cuenta_id ? String(r.cuenta_id) : '', importe_min: txt(r.importe_min), importe_max: txt(r.importe_max),
  dia_min: r.dia_min ? String(r.dia_min) : '', dia_max: r.dia_max ? String(r.dia_max) : '', sentido: r.sentido ?? '',
});

function Etiqueta({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11.5px] font-medium whitespace-nowrap"
      style={{ background: color ? `color-mix(in srgb, ${color} 14%, transparent)` : 'var(--row-hover)', color: color ?? 'var(--text-muted)' }}>
      {children}
    </span>
  );
}

/** Crear o cambiar una regla. También lo usa el asistente de importación («Recordar así») */
export function ModalRegla({ scope, inicial, categorias, cuentas, onClose, onSaved }: {
  scope: Scope; inicial: FormRegla; categorias: Datos['categorias']; cuentas: Datos['cuentas'];
  onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [f, setF] = useState(inicial);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (p: Partial<FormRegla>) => setF(x => ({ ...x, ...p }));
  // Importe exacto: los dos iguales
  const exacto = f.importe_min !== '' && f.importe_min === f.importe_max;

  async function guardar() {
    setSaving(true); setError(null);
    const body = {
      texto: f.texto, accion: f.accion, concepto: f.concepto || null,
      categoria_id: f.accion === 'gasto' && f.categoria_id ? Number(f.categoria_id) : null,
      cuenta_id: f.accion === 'traspaso' && f.cuenta_id ? Number(f.cuenta_id) : null,
      importe_min: num(f.importe_min), importe_max: num(f.importe_max),
      dia_min: num(f.dia_min), dia_max: num(f.dia_max), sentido: f.sentido || null,
    };
    const url = f.id ? `/api/reglas/${f.id}?ambito=${scope}` : `/api/reglas?ambito=${scope}`;
    const res = await fetch(url, { method: f.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setSaving(false);
    if (!res?.ok) { setError(data?.error ?? 'No se pudo guardar'); return; }
    onSaved(f.id ? 'Regla cambiada' : 'Regla guardada');
  }

  return (
    <Modal title={f.id ? 'Editar regla' : 'Nueva regla'} onClose={onClose} width="560px"
      footer={<><Button onClick={onClose}>Cancelar</Button><Button variant="primary" onClick={guardar} disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</Button></>}>
      <div className="flex flex-col gap-4">
        <div>
          <label htmlFor="r-texto" className="fm-label">Texto del banco</label>
          <input id="r-texto" className="fm-input" value={f.texto} onChange={e => set({ texto: e.target.value })} placeholder="Ej: maria gema" />
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Tiene que aparecer en el concepto o el detalle. Sin números ni tildes.</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor="r-accion" className="fm-label">Qué es</label>
            <select id="r-accion" className="fm-input" value={f.accion} onChange={e => set({ accion: e.target.value as Accion })}>
              {Object.entries(ACCIONES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          {f.accion === 'gasto' && (
            <div>
              <label htmlFor="r-cat" className="fm-label">Categoría</label>
              <select id="r-cat" className="fm-input" value={f.categoria_id} onChange={e => set({ categoria_id: e.target.value })}>
                <option value="">Elige una</option>
                {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </div>
          )}
          {f.accion === 'traspaso' && (
            <div>
              <label htmlFor="r-cuenta" className="fm-label">Otra cuenta o hucha</label>
              <select id="r-cuenta" className="fm-input" value={f.cuenta_id} onChange={e => set({ cuenta_id: e.target.value })}>
                <option value="">Elige una</option>
                {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}{c.tipo === 'ahorro' ? ' (ahorro)' : ''}</option>)}
              </select>
            </div>
          )}
        </div>
        {f.accion !== 'ignorar' && (
          <div>
            <label htmlFor="r-concepto" className="fm-label">Concepto</label>
            <input id="r-concepto" className="fm-input" value={f.concepto} onChange={e => set({ concepto: e.target.value })} placeholder="Opcional: el del banco si se deja vacío" />
          </div>
        )}
        <fieldset>
          <legend className="fm-label">Solo si… (opcional)</legend>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label htmlFor="r-imin" className="text-xs" style={{ color: 'var(--text-muted)' }}>{exacto ? 'Importe' : 'Importe desde'}</label>
              <input id="r-imin" className="fm-input" inputMode="decimal" value={f.importe_min} onChange={e => set({ importe_min: e.target.value })} placeholder="€" />
            </div>
            <div>
              <label htmlFor="r-imax" className="text-xs" style={{ color: 'var(--text-muted)' }}>Importe hasta</label>
              <input id="r-imax" className="fm-input" inputMode="decimal" value={f.importe_max} onChange={e => set({ importe_max: e.target.value })} placeholder="€" />
            </div>
            <div>
              <label htmlFor="r-dmin" className="text-xs" style={{ color: 'var(--text-muted)' }}>Día desde</label>
              <input id="r-dmin" className="fm-input" inputMode="numeric" value={f.dia_min} onChange={e => set({ dia_min: e.target.value })} placeholder="1–31" />
            </div>
            <div>
              <label htmlFor="r-dmax" className="text-xs" style={{ color: 'var(--text-muted)' }}>Día hasta</label>
              <input id="r-dmax" className="fm-input" inputMode="numeric" value={f.dia_max} onChange={e => set({ dia_max: e.target.value })} placeholder="1–31" />
            </div>
          </div>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>Para un importe exacto, pon el mismo en los dos. Del 28 al 3 da la vuelta al mes.</p>
          <div className="mt-3">
            <label htmlFor="r-sentido" className="text-xs" style={{ color: 'var(--text-muted)' }}>Sentido</label>
            <select id="r-sentido" className="fm-input" value={f.sentido} onChange={e => set({ sentido: e.target.value as FormRegla['sentido'] })}>
              <option value="">Cargos y abonos</option>
              <option value="cargo">Solo cargos (sale dinero)</option>
              <option value="abono">Solo abonos (entra dinero)</option>
            </select>
          </div>
        </fieldset>
        {error && <p role="alert" className="text-sm text-money-out">{error}</p>}
      </div>
    </Modal>
  );
}

export default function ReglasView({ scope, canEdit = true }: { scope: Scope; canEdit?: boolean }) {
  const toast = useToast();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [form, setForm] = useState<FormRegla | null>(null);
  const [borrar, setBorrar] = useState<Regla | null>(null);
  const [filtro, setFiltro] = useState('');

  const cargar = useCallback(() => fetch(`/api/reglas?ambito=${scope}`)
    .then(r => (r.ok ? r.json() : null)).catch(() => null)
    .then((d: Datos | null) => setDatos(d ?? { reglas: [], categorias: [], cuentas: [] })), [scope]);
  useEffect(() => { cargar(); }, [cargar]);

  const visibles = useMemo(() => {
    const t = filtro.trim().toLowerCase();
    const rs = (datos?.reglas ?? []).filter(r => !t || r.texto.includes(t) || (r.concepto ?? '').toLowerCase().includes(t));
    // Primero las dudosas, que hay que revisar
    return [...rs].sort((a, b) => Number(b.dudosa) - Number(a.dudosa) || a.texto.localeCompare(b.texto));
  }, [datos, filtro]);
  const dudosas = datos?.reglas.filter(r => r.dudosa).length ?? 0;

  async function eliminar(r: Regla) {
    setBorrar(null);
    const res = await fetch(`/api/reglas/${r.id}?ambito=${scope}`, { method: 'DELETE' }).catch(() => null);
    toast(res?.ok ? 'Regla borrada' : 'No se pudo borrar', res?.ok ? 'ok' : 'error');
    void cargar();
  }

  const destino = (r: Regla) => r.accion === 'gasto' ? r.categoria ?? 'sin categoría'
    : r.accion === 'traspaso' ? `${r.cuenta_tipo === 'ahorro' ? 'Cuenta de ahorro' : 'Cuenta'} ${r.cuenta ?? '?'}` : ACCIONES[r.accion];

  return (
    <div>
      <PageHeader title="Reglas" subtitle="Cómo se clasifican las líneas al importar un extracto. Si varias encajan, gana la que tiene más condiciones."
        actions={canEdit ? <Button variant="primary" icon={<Plus aria-hidden="true" />} onClick={() => setForm(VACIA)}>Nueva regla</Button> : undefined} />
      {!datos ? <SkeletonRows /> : datos.reglas.length === 0 ? (
        <EmptyState title="Sin reglas" text="Se crean al importar con «Recordar», o aquí." />
      ) : (
        <section className="flex flex-col gap-3">
          {dudosas > 0 && (
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              {dudosas} regla{dudosas !== 1 ? 's' : ''} de gasto sin categoría: se aplica{dudosas !== 1 ? 'n' : ''}, pero la línea queda para revisar. Ponles categoría o bórralas.
            </p>
          )}
          <label className="sr-only" htmlFor="r-filtro">Buscar</label>
          <input id="r-filtro" className="fm-input max-w-sm" value={filtro} onChange={e => setFiltro(e.target.value)} placeholder="Buscar por texto o concepto" />
          <ul className="fm-list fm-list-always rounded-[var(--radius-control)] border" style={{ borderColor: 'var(--border-subtle, var(--btn-border))' }}>
            {visibles.map(r => (
              <li key={r.id}>
                <div className="fm-list-item">
                  <span className="fm-list-body">
                    <span className="fm-list-title flex items-center gap-2 flex-wrap">
                      <span className="truncate">«{r.texto}»</span>
                      {r.condiciones && <Etiqueta>{r.condiciones}</Etiqueta>}
                      {r.dudosa && <Etiqueta color="#9a6212">Sin categoría</Etiqueta>}
                    </span>
                    <span className="text-sm" style={{ color: 'var(--text-muted)' }}>
                      {ACCIONES[r.accion]} · {destino(r)}{r.concepto ? ` · «${r.concepto}»` : ''}
                    </span>
                  </span>
                  {canEdit && (
                    <span className="flex gap-0.5">
                      <IconButton label={`Editar regla ${r.texto}`} onClick={() => setForm(aForm(r))}><PencilIcon /></IconButton>
                      <IconButton label={`Borrar regla ${r.texto}`} onClick={() => setBorrar(r)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {form && datos && (
        <ModalRegla scope={scope} inicial={form} categorias={datos.categorias} cuentas={datos.cuentas}
          onClose={() => setForm(null)} onSaved={msg => { setForm(null); toast(msg); void cargar(); }} />
      )}
      {borrar && <ConfirmDialog message={`¿Borrar la regla «${borrar.texto}»?`} detail="Lo ya importado no cambia." onConfirm={() => eliminar(borrar)} onCancel={() => setBorrar(null)} />}
    </div>
  );
}
