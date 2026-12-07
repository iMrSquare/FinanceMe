'use client';

import { useCallback, useEffect, useState } from 'react';
import { BackToModulos } from '@/components/modulos/ModulosHub';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { MonthYearInput } from '@/components/MonthYearInput';
import { ListIcon, LockIcon, PencilIcon, PiggyIcon, TrashIcon } from '@/components/icons';
import Button, { IconButton } from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import Modal from '@/components/ui/Modal';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import { Barra, EMOJI_PRESETS, Estado, PlusIcon } from '@/components/ahorro/AhorroView';
import { fmtMesAnio, type EstadoObjetivo } from '@/lib/ahorroObjetivos';
import { estadoHucha, mensualHucha, mensualHuchas } from '@/lib/huchas';
import { formatEUR, formatFechaCorta } from '@/lib/format';
import { MESES } from '@/lib/mesesResumen';
import { MovimientoFormModal, cuentaDelMovimiento, type CuentaOpcion, type MovimientoForm } from '@/components/mes/HuchasMes';
import type { TipoMovimiento } from '@/lib/huchas';
import HuchasChart, { type HuchaMesTotal } from '@/components/ahorro/HuchasChart';
import type { Hucha } from '@/lib/db';

const ESTADO: Record<EstadoObjetivo, { t: string; tone: 'ok' | 'mal' | 'neutro' }> = {
  completado: { t: 'Conseguido', tone: 'ok' }, vencido: { t: 'Fuera de plazo', tone: 'mal' }, en_progreso: { t: 'En curso', tone: 'neutro' },
};

interface HuchaForm {
  id?: number; nombre: string; emoji: string; saldo_inicial: string;
  conObjetivo: boolean; objetivo: string; fecha_objetivo: string;
  /** Personal: cuenta donde está el dinero ('' = ninguna) */
  cuenta_id: string;
}
const vacia: HuchaForm = { nombre: '', emoji: '', saldo_inicial: '', conObjetivo: false, objetivo: '', fecha_objetivo: '', cuenta_id: '' };
const aForm = (h: Hucha): HuchaForm => ({
  id: h.id, nombre: h.nombre, emoji: h.emoji ?? '', saldo_inicial: String(h.saldo_inicial),
  conObjetivo: h.objetivo != null, objetivo: h.objetivo != null ? String(h.objetivo) : '', fecha_objetivo: h.fecha_objetivo ?? '',
  cuenta_id: h.cuenta_id ? String(h.cuenta_id) : '',
});

function HuchaModal({ form, setForm, cuentas, onClose, onSave, saving }: {
  form: HuchaForm; setForm: (f: HuchaForm) => void; cuentas?: CuentaOpcion[]; onClose: () => void; onSave: () => void; saving: boolean;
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
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Lo que había en la hucha antes de apuntar movimientos. Lo que aportes o retires después se apunta en el Mes.</p>
        </div>
        {cuentas && cuentas.length > 0 && (
          <div className="mb-3.5">
            <label htmlFor="hucha-cuenta" className="fm-label">Cuenta donde está</label>
            <select id="hucha-cuenta" className="fm-input" value={form.cuenta_id} onChange={e => setForm({ ...form, cuenta_id: e.target.value })}>
              <option value="">Ninguna</option>
              {cuentas.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              Por ejemplo, un pocket de Revolut. Aportar desde otra cuenta pasa el dinero de una a la otra; no es un gasto.
            </p>
          </div>
        )}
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

/** Meta de ahorro del año: aportado − retirado de todas las huchas */
function MetaAnual({ anio, ahorrado, meta, canEdit, onEditar }: { anio: number; ahorrado: number; meta: number; canEdit: boolean; onEditar: () => void }) {
  const pct = meta > 0 ? (ahorrado / meta) * 100 : 0;
  return (
    <div className="fm-card p-5 mb-6 flex flex-col gap-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="fm-label-sm">Ahorrado en {anio}</p>
          <p className="text-2xl font-semibold tabular-nums mt-0.5" style={{ color: ahorrado < 0 ? 'var(--money-out)' : 'var(--saving)' }}>{formatEUR(ahorrado, { signo: ahorrado < 0 })}</p>
        </div>
        {canEdit && <Button size="sm" variant="ghost" icon={<PencilIcon />} onClick={onEditar}>{meta > 0 ? 'Cambiar meta' : 'Poner meta'}</Button>}
      </div>
      {meta > 0 ? <>
        <div>
          <div className="flex items-baseline justify-between mb-1.5 text-sm">
            <span style={{ color: 'var(--text-muted)' }}>Meta del año: {formatEUR(meta)}</span>
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>{Math.max(0, Math.round(pct))} %</span>
          </div>
          <Barra pct={pct} />
        </div>
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {ahorrado >= meta ? 'Meta del año conseguida' : `Faltan ${formatEUR(meta - ahorrado)}; cuenta lo aportado menos lo retirado en los meses de ${anio}.`}
        </p>
      </> : (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Lo aportado menos lo retirado de todas las huchas en los meses de {anio}. Pon una meta para ver cuánto te falta.</p>
      )}
    </div>
  );
}

function MetaModal({ anio, inicial, onClose, onSave }: { anio: number; inicial: number; onClose: () => void; onSave: (n: number) => Promise<void> }) {
  const [valor, setValor] = useState(inicial ? String(inicial) : '');
  const [saving, setSaving] = useState(false);
  const num = valor === '' ? 0 : parseFloat(valor);
  const valido = !isNaN(num) && num >= 0;
  async function guardar() { if (!valido) return; setSaving(true); await onSave(num); }
  return (
    <Modal title={`Meta de ahorro de ${anio}`} onClose={onClose} width="400px"
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={guardar} disabled={saving || !valido}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); guardar(); }}>
        <label htmlFor="meta-valor" className="fm-label">Cuánto quieres ahorrar en {anio} (€)</label>
        <input id="meta-valor" className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="0,00" autoFocus />
        <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Déjalo en 0 para no tener meta. Cuenta lo aportado menos lo retirado de todas las huchas.</p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

interface MovHucha {
  id: number; hucha_id: number; mes_id: number; fecha: string | null; importe: number; comentario: string | null; cuenta_id?: number | null;
  hecho: number; anio: number; mes: number; bloqueado: number;
}
interface MesOpcion { id: number; anio: number; mes: number; bloqueado: boolean }
const nombreMes = (m: { anio: number; mes: number }) => `${MESES[m.mes - 1]} ${m.anio}`;
const signo = (n: number) => `${n < 0 ? '−' : '+'}${formatEUR(Math.abs(n))}`;

/** Aportaciones y retiradas de una hucha en todos los meses: se pueden añadir, cambiar y borrar desde aquí */
function MovimientosHucha({ hucha, huchas, api, canEdit, cuentas, onClose, onCambio }: {
  hucha: Hucha; huchas: Hucha[]; api: string; canEdit: boolean; cuentas?: CuentaOpcion[]; onClose: () => void; onCambio: () => void;
}) {
  const toast = useToast();
  const [datos, setDatos] = useState<{ movimientos: MovHucha[]; meses: MesOpcion[] } | null>(null);
  const [form, setForm] = useState<MovimientoForm | null>(null);
  const [borrar, setBorrar] = useState<MovHucha | null>(null);
  /** Guardar en (o desde) un mes bloqueado: se pide confirmación antes */
  const [avisoGuardar, setAvisoGuardar] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const cargar = useCallback(() => fetch(`${api}/movimientos?hucha_id=${hucha.id}`).then(r => r.json())
    .then(d => setDatos(d?.movimientos ? d : { movimientos: [], meses: [] })).catch(() => setDatos({ movimientos: [], meses: [] })), [api, hucha.id]);
  useEffect(() => { cargar(); }, [cargar]);

  const meses = datos?.meses ?? [];
  const abiertos = meses.filter(m => !m.bloqueado);
  const hoy = new Date();
  const mesPorDefecto = abiertos.find(m => m.anio === hoy.getFullYear() && m.mes === hoy.getMonth() + 1) ?? abiertos[0] ?? meses[0];
  const mesPorId = (id: number | string | undefined) => meses.find(m => m.id === Number(id));
  /** Meses bloqueados que toca un cambio (el de origen y el de destino) */
  const bloqueadosDe = (ids: (number | string | undefined)[]) => [...new Set(ids.map(mesPorId).filter((m): m is MesOpcion => !!m?.bloqueado).map(nombreMes))];
  const textoAviso = (nombres: string[]) => `${nombres.join(' y ')} ${nombres.length > 1 ? 'están bloqueados' : 'está bloqueado'}. El cambio altera su balance y, si ya estaba cerrado, lo que queda en cuenta en los meses siguientes. El mes sigue bloqueado.`;
  // Saldo que ve el formulario: el de la hucha, ya con los cambios recargados por el padre
  const opcionesHucha = huchas.map(h => ({ id: h.id, nombre: h.nombre, emoji: h.emoji, saldo: h.saldo, cuenta_id: h.cuenta_id ?? null }));

  const nuevo = (tipo: TipoMovimiento) => setForm({ tipo, hucha_id: String(hucha.id), importe: '', fecha: '', comentario: '', mes_id: mesPorDefecto ? String(mesPorDefecto.id) : '' });
  const editar = (m: MovHucha) => setForm({
    id: m.id, tipo: m.importe < 0 ? 'retirar' : 'aportar', hucha_id: String(m.hucha_id), importe: String(Math.abs(m.importe)),
    fecha: m.fecha?.split('T')[0] ?? '', comentario: m.comentario ?? '', mes_id: String(m.mes_id),
    original: m.hecho ? { hucha_id: m.hucha_id, importe: m.importe } : undefined,
    ...(cuentas ? { cuenta_id: m.cuenta_id ? String(m.cuenta_id) : '' } : {}),
  });

  /** Antes de guardar: si toca un mes bloqueado, avisa primero */
  function pedirGuardar() {
    if (!form) return;
    const original = form.id ? movs.find(x => x.id === form.id)?.mes_id : undefined;
    const nombres = bloqueadosDe([form.mes_id, original]);
    if (nombres.length) setAvisoGuardar(textoAviso(nombres)); else guardar(false);
  }
  async function guardar(forzar: boolean) {
    if (!form) return;
    setAvisoGuardar(null);
    setSaving(true);
    const body = { mes_id: Number(form.mes_id), hucha_id: Number(form.hucha_id), tipo: form.tipo, importe: Number(form.importe), fecha: form.fecha || null, comentario: form.comentario || null, forzar, ...cuentaDelMovimiento(form) };
    const res = await fetch(form.id ? `${api}/movimientos/${form.id}` : `${api}/movimientos`, {
      method: form.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    setSaving(false);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar', 'error'); return; }
    toast(form.tipo === 'retirar' ? 'Retirada guardada' : 'Aportación guardada');
    setForm(null); cargar(); onCambio();
  }
  async function eliminar(m: MovHucha) {
    setBorrar(null);
    const res = await fetch(`${api}/movimientos/${m.id}${m.bloqueado ? '?forzar=1' : ''}`, { method: 'DELETE' });
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo eliminar', 'error'); return; }
    toast(m.importe < 0 ? 'Retirada eliminada' : 'Aportación eliminada');
    setForm(null); cargar(); onCambio();
  }

  const movs = datos?.movimientos ?? [];
  // Agrupados por mes, en el orden en que llegan (del más reciente al más antiguo)
  const grupos: { clave: string; mes: MovHucha; items: MovHucha[] }[] = [];
  for (const m of movs) {
    const clave = `${m.anio}-${m.mes}`;
    const g = grupos.find(x => x.clave === clave);
    if (g) g.items.push(m); else grupos.push({ clave, mes: m, items: [m] });
  }

  return (
    <>
      <Modal title={<>{hucha.emoji && <span aria-hidden="true">{hucha.emoji} </span>}{hucha.nombre}</>} onClose={onClose} width="640px"
        footer={<Button onClick={onClose}>Cerrar</Button>}>
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Saldo: <strong style={{ color: 'var(--saving)' }}>{formatEUR(hucha.saldo)}</strong>
            {hucha.saldo_inicial !== 0 && <span style={{ color: 'var(--text-muted)' }}> · inicial {formatEUR(hucha.saldo_inicial)}</span>}
          </p>
          {canEdit && (
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => nuevo('retirar')} disabled={!meses.length || hucha.saldo <= 0}>Retirar</Button>
              <Button size="sm" variant="add" icon={<PlusIcon />} onClick={() => nuevo('aportar')} disabled={!meses.length}>Aportar</Button>
            </div>
          )}
        </div>
        {canEdit && datos && !meses.length && (
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>Aún no hay ningún mes creado. Crea uno en el Mes para apuntar movimientos.</p>
        )}
        {datos === null ? <SkeletonRows rows={3} /> : movs.length === 0 ? (
          <EmptyState icon={<PiggyIcon />} title="Esta hucha aún no tiene movimientos" text={canEdit ? 'Aporta o retira dinero en el mes que quieras.' : undefined} />
        ) : (
          <div className="flex flex-col gap-4">
            {grupos.map(g => {
              const neto = g.items.reduce((s, m) => s + m.importe, 0);
              return (
                <section key={g.clave} aria-label={nombreMes(g.mes)}>
                  <h3 className="flex items-center justify-between text-[13px] font-semibold mb-1" style={{ color: 'var(--text-muted)' }}>
                    <span className="flex items-center gap-1.5">{nombreMes(g.mes)}{!!g.mes.bloqueado && <span title="Mes bloqueado: puedes cambiarlo desde aquí, con aviso" className="inline-flex w-3.5 h-3.5"><LockIcon /></span>}</span>
                    <span className={neto < 0 ? 'text-money-out' : 'text-saving'}>{signo(neto)}</span>
                  </h3>
                  <ul className="fm-list fm-list-always">
                    {g.items.map(m => {
                      const editable = canEdit;
                      const contenido = (
                        <>
                          <span className="fm-list-body">
                            <span className="fm-list-title">{m.importe < 0 ? 'Retirada' : 'Aportación'}{!m.hecho && <span style={{ color: 'var(--text-muted)' }}> prevista</span>}</span>
                            <span className="fm-list-meta">
                              <span>{formatFechaCorta(m.fecha)}</span>
                              {m.comentario && <span className="truncate">{m.comentario}</span>}
                            </span>
                          </span>
                          <span className={`fm-list-amount ${m.importe < 0 ? 'text-money-out' : 'text-saving'}`} style={m.hecho ? undefined : { opacity: 0.6 }}>{signo(m.importe)}</span>
                        </>
                      );
                      return (
                        <li key={m.id}>
                          <div className="fm-list-item relative">
                            {editable && <button type="button" className="fm-list-hit" onClick={() => editar(m)} aria-label={`${nombreMes(m)}, ${signo(m.importe)}. Editar`} />}
                            {contenido}
                            {editable && (
                              <span className="fm-list-acciones flex shrink-0 -my-1 -mr-2 ml-1">
                                <IconButton label={`Editar movimiento de ${nombreMes(m)}`} onClick={() => editar(m)}><PencilIcon /></IconButton>
                                <IconButton label={`Eliminar movimiento de ${nombreMes(m)}`} onClick={() => setBorrar(m)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                              </span>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        )}
      </Modal>
      {form && <MovimientoFormModal form={form} setForm={setForm} huchas={opcionesHucha} cuentas={cuentas} onClose={() => setForm(null)} onSave={pedirGuardar} saving={saving}
        onDelete={form.id ? () => { const m = movs.find(x => x.id === form.id); if (m) setBorrar(m); } : undefined}
        conMes={{ opciones: meses.map(m => ({ id: m.id, label: nombreMes(m), bloqueado: m.bloqueado })), permitirBloqueados: true }} />}
      {avisoGuardar && <ConfirmDialog message="¿Cambiar un mes bloqueado?" detail={avisoGuardar} confirmLabel="Guardar igualmente"
        onConfirm={() => guardar(true)} onCancel={() => setAvisoGuardar(null)} />}
      {borrar && <ConfirmDialog message={`¿Eliminar esta ${borrar.importe < 0 ? 'retirada' : 'aportación'} de ${formatEUR(Math.abs(borrar.importe))}?`}
        detail={borrar.bloqueado ? textoAviso([nombreMes(borrar)]) : `Es de ${nombreMes(borrar)}; el saldo de la hucha y el resumen de ese mes cambiarán.`}
        onConfirm={() => eliminar(borrar)} onCancel={() => setBorrar(null)} />}
    </>
  );
}

/** Hogar: huchas de la casa; Personal: las de quien ha iniciado sesión */
export default function HuchasView({ canEdit = true, scope = 'hogar' }: { canEdit?: boolean; scope?: 'hogar' | 'personal' }) {
  const api = scope === 'personal' ? '/api/personal/huchas' : '/api/huchas';
  const apiMeta = scope === 'personal' ? '/api/personal/ahorro' : '/api/ahorro';
  const toast = useToast();
  const anio = new Date().getFullYear();
  const [items, setItems] = useState<Hucha[] | null>(null);
  const [historial, setHistorial] = useState<{ movimientos: HuchaMesTotal[]; meses: { anio: number; mes: number }[] }>({ movimientos: [], meses: [] });
  const [meta, setMeta] = useState(0);
  const [editMeta, setEditMeta] = useState(false);
  const [form, setForm] = useState<HuchaForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [borrar, setBorrar] = useState<Hucha | null>(null);
  const [verMovs, setVerMovs] = useState<number | null>(null);
  /** Personal: las cuentas, para elegir dónde está cada hucha */
  const [cuentas, setCuentas] = useState<CuentaOpcion[] | undefined>(undefined);
  useEffect(() => {
    if (scope !== 'personal') return;
    fetch('/api/personal/bancos').then(r => r.json()).then(d => Array.isArray(d) && setCuentas(d)).catch(() => {});
  }, [scope]);

  const cargar = useCallback(() => Promise.all([
    fetch(api).then(r => r.json()).then(d => setItems(Array.isArray(d) ? d : [])).catch(() => setItems([])),
    fetch(`${api}/historial`).then(r => r.json()).then(d => d?.movimientos && setHistorial(d)).catch(() => {}),
    fetch(`${apiMeta}?year=${anio}`).then(r => r.json()).then(d => setMeta(Number(d?.objetivo_anual) || 0)).catch(() => {}),
  ]), [anio, api, apiMeta]);
  useEffect(() => { cargar(); }, [cargar]);

  async function guardarMeta(n: number) {
    const res = await fetch(apiMeta, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ year: anio, objetivoAnual: n, modo: 'anual' }) });
    setEditMeta(false);
    if (!res.ok) { toast('No se pudo guardar la meta', 'error'); return; }
    setMeta(n); toast(n > 0 ? 'Meta guardada' : 'Meta quitada');
  }

  async function guardar() {
    if (!form) return;
    setSaving(true);
    const body = {
      nombre: form.nombre.trim(), emoji: form.emoji || null, saldo_inicial: form.saldo_inicial === '' ? 0 : Number(form.saldo_inicial),
      objetivo: form.conObjetivo ? Number(form.objetivo) : null, fecha_objetivo: form.conObjetivo && form.fecha_objetivo ? form.fecha_objetivo : null,
      ...(cuentas ? { cuenta_id: form.cuenta_id ? Number(form.cuenta_id) : null } : {}),
    };
    const res = await fetch(form.id ? `${api}/${form.id}` : api, { method: form.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    setSaving(false);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar la hucha', 'error'); return; }
    setForm(null); toast('Hucha guardada'); cargar();
  }
  async function eliminar(h: Hucha) {
    const res = await fetch(`${api}/${h.id}`, { method: 'DELETE' });
    setBorrar(null);
    if (!res.ok) { toast('No se pudo eliminar la hucha', 'error'); return; }
    toast('Hucha eliminada'); cargar();
  }

  const lista = items ?? [];
  const total = lista.reduce((s, h) => s + h.saldo, 0);
  const conObjetivo = lista.filter(h => h.objetivo != null);
  const mensualTotal = mensualHuchas(lista);
  const ahorradoAnio = historial.movimientos.filter(m => m.anio === anio).reduce((s, m) => s + m.aportado - m.retirado, 0);
  const nueva = () => setForm({ ...vacia });

  return (
    <div>
      <div className="mb-3 lg:hidden"><BackToModulos href={`/${scope}/modulos`} /></div>
      <PageHeader title="Huchas" subtitle={scope === 'personal' ? 'Tu dinero apartado, separado por huchas' : 'El dinero apartado de la casa, separado por huchas'}
        actions={canEdit ? <Button variant="add" icon={<PlusIcon />} onClick={nueva} compactOnMobile>Nueva hucha</Button> : undefined} />

      {lista.length > 0 && (
        <Summary label="Total en huchas" value={formatEUR(total)} tone="saving"
          stats={[
            { label: 'Huchas', value: String(lista.length), sub: conObjetivo.length ? `${conObjetivo.length} con objetivo` : 'Ninguna con objetivo' },
            { label: 'Aportación mensual', value: formatEUR(mensualTotal), tone: 'saving', sub: 'para cumplir los objetivos a tiempo' },
          ]} />
      )}

      {lista.length > 0 && <MetaAnual anio={anio} ahorrado={ahorradoAnio} meta={meta} canEdit={canEdit} onEditar={() => setEditMeta(true)} />}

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
                      {h.movimientos > 0 && ` · ${h.movimientos} movimiento${h.movimientos !== 1 ? 's' : ''}`}
                      {h.cuenta_id != null && cuentas?.some(c => c.id === h.cuenta_id) && ` · en ${cuentas.find(c => c.id === h.cuenta_id)!.nombre}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {est && <Estado texto={ESTADO[est].t} tone={ESTADO[est].tone} />}
                    <IconButton label={`Movimientos de ${h.nombre}`} onClick={() => setVerMovs(h.id)}><ListIcon /></IconButton>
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

      {lista.length > 0 && <div className="mt-6"><HuchasChart huchas={lista} movimientos={historial.movimientos} meses={historial.meses} /></div>}

      {verMovs != null && lista.some(h => h.id === verMovs) && (
        <MovimientosHucha hucha={lista.find(h => h.id === verMovs)!} huchas={lista} api={api} canEdit={canEdit} cuentas={cuentas} onClose={() => setVerMovs(null)} onCambio={cargar} />
      )}
      {editMeta && <MetaModal anio={anio} inicial={meta} onClose={() => setEditMeta(false)} onSave={guardarMeta} />}
      {form && <HuchaModal form={form} setForm={setForm} cuentas={cuentas} onClose={() => setForm(null)} onSave={guardar} saving={saving} />}
      {borrar && <ConfirmDialog message={`¿Eliminar la hucha «${borrar.nombre}»?`}
        detail={`Se perderá su saldo (${formatEUR(borrar.saldo)})${borrar.movimientos ? ` y se borrarán sus ${borrar.movimientos} aportaciones y retiradas de los meses, que cambiarán sus resúmenes` : ''}.`} onConfirm={() => eliminar(borrar)} onCancel={() => setBorrar(null)} />}
    </div>
  );
}
