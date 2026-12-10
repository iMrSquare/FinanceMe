'use client';

import { mensualHucha } from '@/lib/huchas';
import { formatEUR } from '@/lib/format';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { CategoryBadge } from '@/components/ui/Chips';
import { PALETA } from '@/components/gestion/GestionView';

/** Cuentas de Personal o de Hogar */
export type Ambito = 'personal' | 'hogar';

export type TipoCuenta = 'corriente' | 'ahorro' | 'tarjeta' | 'inversion' | 'efectivo' | 'otra';
export const TIPO_LABEL: Record<TipoCuenta, string> = {
  corriente: 'Cuenta corriente', ahorro: 'Cuenta de ahorro', tarjeta: 'Tarjeta', inversion: 'Inversión', efectivo: 'Efectivo', otra: 'Otra',
};

export interface Cuenta {
  id: number; nombre: string; color: string; tipo: TipoCuenta;
  saldo_inicial: number; fecha_saldo: string | null; principal: number; alias?: string | null; suma_en_total?: number;
  saldo_actual?: number; saldo_proyectado?: number; movimientos?: number;
  /** Cuenta de ahorro: lo que quieres juntar y para cuándo (AAAA-MM) */
  objetivo?: number | null; fecha_objetivo?: string | null;
}

export const hoyIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const enviar = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

// ── Alta y edición de una cuenta ─────────────────────────────────────────

export interface FormCuenta {
  id?: number; nombre: string; color: string; tipo: TipoCuenta; saldo_inicial: string; fecha_saldo: string; principal: boolean; alias: string; suma_en_total: boolean;
}
/** `fecha`: la del saldo inicial por defecto (la da el servidor; nunca hoy, para no dejar fuera lo anterior) */
export const cuentaVacia = (fecha: string): FormCuenta => ({ nombre: '', color: PALETA[0], tipo: 'corriente', saldo_inicial: '', fecha_saldo: fecha, principal: false, alias: '', suma_en_total: true });
export const cuentaAForm = (c: Cuenta): FormCuenta => ({
  id: c.id, nombre: c.nombre, color: c.color, tipo: c.tipo, saldo_inicial: String(c.saldo_inicial), fecha_saldo: c.fecha_saldo ?? hoyIso(), principal: !!c.principal, alias: c.alias ?? '',
  suma_en_total: c.suma_en_total !== 0,
});

export function ModalCuenta({ form, setForm, onClose, onSave, onDelete, saving, esPrincipal, scope = 'personal' }: {
  form: FormCuenta; setForm: (f: FormCuenta) => void; onClose: () => void; onSave: () => void; onDelete?: () => void; saving: boolean;
  /** Ya es la principal: no se puede desmarcar (siempre hay una) */
  esPrincipal?: boolean;
  scope?: Ambito;
}) {
  // Al crearla, el saldo inicial es obligatorio (0 vale)
  const saldoOk = form.saldo_inicial === '' ? !!form.id : Number.isFinite(Number(form.saldo_inicial));
  const valido = form.nombre.trim() && saldoOk && /^\d{4}-\d{2}-\d{2}$/.test(form.fecha_saldo);
  const principal = form.principal || !!esPrincipal;
  const set = (k: keyof FormCuenta) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  return (
    <Modal title={form.id ? 'Editar cuenta' : 'Nueva cuenta'} onClose={onClose} width="520px"
      footer={<>
        {onDelete && <Button variant="danger" onClick={onDelete} disabled={saving} className="mr-auto">Eliminar</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !valido}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) onSave(); }}>
        <div className="flex items-center gap-3 p-3 mb-4 rounded-[var(--radius-control)]" style={{ background: 'var(--row-hover)' }} aria-live="polite">
          <CategoryBadge color={form.color} bank />
          <span className="font-medium truncate">{form.nombre || 'Sin nombre'}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          <div className="mb-4">
            <label htmlFor="cu-nombre" className="fm-label">Nombre</label>
            <input id="cu-nombre" className="fm-input" value={form.nombre} onChange={set('nombre')} placeholder="Ej: BBVA" maxLength={60} />
          </div>
          <div className="mb-4">
            <label htmlFor="cu-tipo" className="fm-label">Tipo</label>
            <select id="cu-tipo" className="fm-input" value={form.tipo} onChange={set('tipo')}>
              {(Object.keys(TIPO_LABEL) as TipoCuenta[]).map(t => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
            </select>
          </div>
          <div className="mb-4">
            <label htmlFor="cu-saldo" className="fm-label">Saldo inicial (€)</label>
            <input id="cu-saldo" className="fm-input" type="number" step="0.01" inputMode="decimal" value={form.saldo_inicial} onChange={set('saldo_inicial')} placeholder="0,00" aria-invalid={form.saldo_inicial !== '' && !saldoOk} required={!form.id} />
          </div>
          <div className="mb-4">
            <label htmlFor="cu-fecha" className="fm-label">Al empezar el día</label>
            <input id="cu-fecha" className="fm-input" type="date" value={form.fecha_saldo} onChange={set('fecha_saldo')} />
          </div>
        </div>
        <p className="-mt-2 mb-4 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Lo que había en la cuenta al empezar ese día (escribe 0 si estaba vacía). Lo anterior a esa fecha no cuenta en el saldo.
        </p>
        <div className="mb-4">
          <label htmlFor="cu-alias" className="fm-label">Otros nombres en el banco</label>
          <input id="cu-alias" className="fm-input" value={form.alias} onChange={set('alias')} placeholder="Ej: Revolut Ltd, R. Conjunta" maxLength={200} />
          <p className="mt-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>Separados por comas. Si un movimiento de otra cuenta los nombra, se propone como traspaso.</p>
        </div>
        <fieldset className="mb-4">
          <legend className="fm-label">Color</legend>
          <div className="flex flex-wrap items-center gap-2">
            {PALETA.map(c => (
              <button key={c} type="button" aria-pressed={form.color.toLowerCase() === c} aria-label={`Color ${c}`} onClick={() => setForm({ ...form, color: c })}
                className="w-8 h-8 rounded-full cursor-pointer"
                style={{ background: c, border: '2px solid var(--bg-card)', boxShadow: form.color.toLowerCase() === c ? '0 0 0 2px var(--text-primary)' : '0 0 0 1px var(--btn-border)' }} />
            ))}
          </div>
        </fieldset>
        <label className="flex items-start gap-3 cursor-pointer mb-4">
          <input type="checkbox" className="mt-1 w-4 h-4" checked={principal || form.suma_en_total} disabled={principal}
            onChange={e => setForm({ ...form, suma_en_total: e.target.checked })} />
          <span>
            <span className="block text-sm font-medium">Suma en Dinero en cuentas</span>
            <span className="block text-[13px]" style={{ color: 'var(--text-muted)' }}>{principal
              ? 'La cuenta principal siempre suma.'
              : 'Desmárcala para dinero que no tocas, como un plan de pensiones: sigue con su saldo, pero no entra en el total del Resumen.'}</span>
          </span>
        </label>
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-1 w-4 h-4" checked={principal} disabled={esPrincipal}
            onChange={e => setForm({ ...form, principal: e.target.checked })} />
          <span>
            <span className="block text-sm font-medium">Cuenta principal</span>
            <span className="block text-[13px]" style={{ color: 'var(--text-muted)' }}>{scope === 'hogar'
              ? 'Aquí entran las aportaciones de cada persona y de aquí salen por defecto las aportaciones a cuentas de ahorro.'
              : 'De aquí salen por defecto las aportaciones a cuentas de ahorro, y es la cuenta por defecto de los ingresos nuevos.'}</span>
          </span>
        </label>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ── Transferencia entre cuentas propias ──────────────────────────────────

export interface FormTransf { id?: number; fecha: string; origen_id: string; destino_id: string; importe: string; concepto: string; comentario: string }
export const transfVacia = (origen?: number, cuentas: Cuenta[] = []): FormTransf => {
  const o = origen ?? cuentas.find(c => c.principal)?.id ?? cuentas[0]?.id;
  const d = cuentas.find(c => c.id !== o)?.id;
  return { fecha: hoyIso(), origen_id: o ? String(o) : '', destino_id: d ? String(d) : '', importe: '', concepto: '', comentario: '' };
};

export function ModalTransferencia({ form, setForm, cuentas, onClose, onSave, onDelete, saving }: {
  form: FormTransf; setForm: (f: FormTransf) => void; cuentas: Cuenta[]; onClose: () => void; onSave: () => void; onDelete?: () => void; saving: boolean;
}) {
  const importe = Number(form.importe);
  const mismas = form.origen_id !== '' && form.origen_id === form.destino_id;
  const valido = form.origen_id && form.destino_id && !mismas && importe > 0 && /^\d{4}-\d{2}-\d{2}$/.test(form.fecha);
  const set = (k: keyof FormTransf) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const select = (id: string, label: string, k: 'origen_id' | 'destino_id') => (
    <div className="mb-4">
      <label htmlFor={id} className="fm-label">{label}</label>
      <select id={id} className="fm-input" value={form[k]} onChange={set(k)} aria-invalid={mismas}>
        <option value="" disabled>Elige una cuenta</option>
        {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
      </select>
    </div>
  );
  return (
    <Modal title={form.id ? 'Editar transferencia' : 'Nueva transferencia'} onClose={onClose} width="480px"
      footer={<>
        {onDelete && <Button variant="danger" onClick={onDelete} disabled={saving} className="mr-auto">Eliminar</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !valido}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) onSave(); }}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          {select('tr-origen', 'Desde', 'origen_id')}
          {select('tr-destino', 'Hacia', 'destino_id')}
          <div className="mb-4">
            <label htmlFor="tr-importe" className="fm-label">Importe (€)</label>
            <input id="tr-importe" className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={form.importe} onChange={set('importe')} placeholder="0,00" />
          </div>
          <div className="mb-4">
            <label htmlFor="tr-fecha" className="fm-label">Fecha</label>
            <input id="tr-fecha" className="fm-input" type="date" value={form.fecha} onChange={set('fecha')} />
          </div>
        </div>
        {mismas && <p className="-mt-2 mb-4 text-[13px] font-medium text-money-out">Elige dos cuentas distintas.</p>}
        <div className="mb-4">
          <label htmlFor="tr-concepto" className="fm-label">Concepto</label>
          <input id="tr-concepto" className="fm-input" value={form.concepto} onChange={set('concepto')} placeholder="Opcional" maxLength={200} />
        </div>
        <div>
          <label htmlFor="tr-coment" className="fm-label">Comentario</label>
          <input id="tr-coment" className="fm-input" value={form.comentario} onChange={set('comentario')} placeholder="Opcional" maxLength={200} />
        </div>
        <p className="mt-4 text-[13px]" style={{ color: 'var(--text-muted)' }}>
          Una transferencia entre tus cuentas no es un gasto ni un ingreso: solo cambia el saldo de las dos cuentas. Si el dinero va a otra persona, apúntalo como gasto.
        </p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** Guardar una transferencia (alta o edición); devuelve el error o null */
export async function guardarTransferencia(f: FormTransf, scope: Ambito = 'personal'): Promise<string | null> {
  const body = { fecha: f.fecha, origen_id: Number(f.origen_id), destino_id: Number(f.destino_id), importe: Number(f.importe), concepto: f.concepto, comentario: f.comentario };
  const res = await enviar(f.id ? `/api/${scope}/transferencias/${f.id}` : `/api/${scope}/transferencias`, f.id ? 'PUT' : 'POST', body);
  if (res.ok) return null;
  return (await res.json().catch(() => ({}))).error ?? 'No se pudo guardar la transferencia';
}

/** Guardar una cuenta (alta o edición); devuelve el error o null */
export async function guardarCuenta(f: FormCuenta, scope: Ambito = 'personal'): Promise<string | null> {
  const body = { nombre: f.nombre.trim(), color: f.color, tipo: f.tipo, saldo_inicial: f.saldo_inicial === '' ? null : Number(f.saldo_inicial), fecha_saldo: f.fecha_saldo, principal: f.principal, alias: f.alias,
    suma_en_total: f.principal || f.suma_en_total };
  const res = await enviar(f.id ? `/api/${scope}/bancos/${f.id}` : `/api/${scope}/bancos`, f.id ? 'PUT' : 'POST', body);
  if (res.ok) return null;
  return (await res.json().catch(() => ({}))).error ?? 'No se pudo guardar la cuenta';
}

export function useGuardando() {
  const [saving, setSaving] = useState(false);
  const conGuardando = async <T,>(fn: () => Promise<T>) => { setSaving(true); try { return await fn(); } finally { setSaving(false); } };
  return { saving, conGuardando };
}

// ── Objetivo de una cuenta de ahorro ─────────────────────────────────────

/** Barra de lo que se lleva juntado y cuánto aportar al mes para llegar a la fecha */
export function ObjetivoCuenta({ c }: { c: Cuenta }) {
  if (!c.objetivo || c.objetivo <= 0) return null;
  const saldo = c.saldo_actual ?? 0;
  const pct = Math.max(0, Math.min(100, (saldo / c.objetivo) * 100));
  const mensual = mensualHucha({ saldo, objetivo: c.objetivo, fecha_objetivo: c.fecha_objetivo ?? null });
  const fecha = c.fecha_objetivo ? new Date(`${c.fecha_objetivo.slice(0, 7)}-01T00:00:00`).toLocaleDateString('es-ES', { month: 'short', year: 'numeric' }) : null;
  return (
    <span className="block mt-1.5">
      <span className="block h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--row-hover)' }} role="progressbar"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label={`Objetivo: ${Math.round(pct)} %`}>
        <span className="block h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--saving)' }} />
      </span>
      <span className="block text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>
        {Math.round(pct)} % de {formatEUR(c.objetivo)}{fecha ? ` para ${fecha}` : ''}{saldo >= c.objetivo ? ' · conseguido' : mensual ? ` · aporta ${formatEUR(mensual)} al mes` : ''}
      </span>
    </span>
  );
}
