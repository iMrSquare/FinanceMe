'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, Plus } from 'lucide-react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PencilIcon, TrashIcon } from '@/components/icons';
import Button, { IconButton } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import { CategoryBadge } from '@/components/ui/Chips';
import IconPicker from '@/components/ui/IconPicker';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import { sugerirIcono } from '@/lib/categoryIcons';

type Scope = 'personal' | 'hogar';

interface Banco { id: number; nombre: string; color: string }
interface Cat {
  id: number; nombre: string; color: string; icono?: string | null;
  grupo_id?: number | null; oculta?: number; transferencia?: number; ignorar?: number; sistema?: string | null;
}
interface Grupo { id: number; nombre: string; color: string; icono: string | null; orden: number }

export const PALETA = ['#2d5b88', '#1d6f68', '#1e7a55', '#3f8f8b', '#6b8e23', '#9a6212', '#c2410c', '#b3412e', '#a23b72', '#8a4f9e', '#5b6b8c', '#44607a'];

function rutas(scope: Scope) {
  return scope === 'personal'
    ? { cats: '/api/personal/categorias', cat: (id: number) => `/api/personal/categorias/${id}`, grupos: '/api/personal/categorias/grupos', grupo: (id: number) => `/api/personal/categorias/grupos/${id}`, bancos: '/api/personal/bancos', banco: (id: number) => `/api/personal/bancos/${id}`, tipo: undefined }
    : { cats: '/api/categorias?tipo=gasto', cat: (id: number) => `/api/categorias/${id}`, grupos: '/api/categorias/grupos', grupo: (id: number) => `/api/categorias/grupos/${id}`, bancos: '/api/categorias?tipo=prestamo', banco: (id: number) => `/api/categorias/${id}`, tipo: 'gasto' as const };
}

const json = (r: Response) => r.json().catch(() => []);
const enviar = (url: string, method: string, body?: unknown) =>
  fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

// ── Color ─────────────────────────────────────────────────────────────────

function SelectorColor({ color, onChange }: { color: string; onChange: (c: string) => void }) {
  return (
    <fieldset className="mb-4">
      <legend className="fm-label">Color</legend>
      <div className="flex flex-wrap items-center gap-2">
        {PALETA.map(c => (
          <button key={c} type="button" aria-pressed={color.toLowerCase() === c} aria-label={`Color ${c}`}
            onClick={() => onChange(c)}
            className="w-8 h-8 rounded-full cursor-pointer"
            style={{ background: c, border: '2px solid var(--bg-card)', boxShadow: color.toLowerCase() === c ? '0 0 0 2px var(--text-primary)' : '0 0 0 1px var(--btn-border)' }} />
        ))}
        <label className="relative w-8 h-8 rounded-full cursor-pointer grid place-items-center text-xs overflow-hidden"
          title="Color personalizado" style={{ border: '1px dashed var(--btn-border)', color: 'var(--text-muted)' }}>
          <span aria-hidden="true">+</span>
          <input type="color" value={/^#[0-9a-f]{6}$/i.test(color) ? color : '#2d5b88'} onChange={e => onChange(e.target.value)}
            className="absolute inset-0 opacity-0 cursor-pointer" aria-label="Color personalizado" />
        </label>
      </div>
    </fieldset>
  );
}

function Vista({ color, icono, nombre, bank }: { color: string; icono: string | null; nombre: string; bank?: boolean }) {
  return (
    <div className="flex items-center gap-3 p-3 mb-4 rounded-[var(--radius-control)]" style={{ background: 'var(--row-hover)' }} aria-live="polite">
      <CategoryBadge color={color} icono={icono} bank={bank} />
      <span className="font-medium truncate">{nombre || 'Sin nombre'}</span>
    </div>
  );
}

function Casilla({ id, checked, onChange, titulo, texto }: { id: string; checked: boolean; onChange: (v: boolean) => void; titulo: string; texto: string }) {
  return (
    <label htmlFor={id} className="flex items-start gap-3 py-2 cursor-pointer">
      <input id={id} type="checkbox" className="mt-1 w-4 h-4 shrink-0 cursor-pointer" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>
        <span className="block text-sm font-medium">{titulo}</span>
        <span className="block text-[13px]" style={{ color: 'var(--text-muted)' }}>{texto}</span>
      </span>
    </label>
  );
}

// ── Categorías agrupadas ─────────────────────────────────────────────────

interface FormCat {
  id?: number; nombre: string; color: string; icono: string | null; iconoTocado: boolean;
  grupo_id: number | null; oculta: boolean; transferencia: boolean; ignorar: boolean; sistema?: string | null;
}
interface FormGrupo { id?: number; nombre: string; color: string; icono: string | null }

function ModalCategoria({ form, setForm, grupos, onClose, onSave, saving }: {
  form: FormCat; setForm: (f: FormCat) => void; grupos: Grupo[]; onClose: () => void; onSave: () => void; saving: boolean;
}) {
  const sistema = !!form.sistema;
  return (
    <Modal title={form.id ? 'Editar categoría' : 'Nueva categoría'} onClose={onClose} width="560px"
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !form.nombre.trim()}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); onSave(); }}>
        <Vista color={form.color} icono={form.icono} nombre={form.nombre} />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          <div className="mb-4">
            <label htmlFor="c-nombre" className="fm-label">Nombre</label>
            <input id="c-nombre" className="fm-input" value={form.nombre} placeholder="Ej: Mascotas" disabled={sistema}
              onChange={e => {
                const nombre = e.target.value;
                // Mientras no se elija un icono a mano, se sugiere según el nombre
                setForm({ ...form, nombre, icono: !form.iconoTocado ? sugerirIcono(nombre) : form.icono });
              }} />
          </div>
          <div className="mb-4">
            <label htmlFor="c-grupo" className="fm-label">Grupo</label>
            <select id="c-grupo" className="fm-input" value={form.grupo_id ?? ''} onChange={e => setForm({ ...form, grupo_id: e.target.value ? Number(e.target.value) : null })}>
              <option value="">Sin grupo</option>
              {grupos.map(g => <option key={g.id} value={g.id}>{g.nombre}</option>)}
            </select>
          </div>
        </div>
        {sistema && (
          <p className="mb-4 text-[13px] p-3 rounded-[var(--radius-control)]" style={{ background: 'var(--row-hover)', color: 'var(--text-secondary)' }}>
            Categoría del sistema: la completan las facturas de {form.nombre} del módulo Suministros. Puedes cambiar su grupo, color e icono, pero no su nombre.
          </p>
        )}
        <SelectorColor color={form.color} onChange={color => setForm({ ...form, color })} />
        <div className="mb-4">
          <span className="fm-label">Icono</span>
          <IconPicker value={form.icono} color={form.color} onChange={icono => setForm({ ...form, icono, iconoTocado: true })} />
        </div>
        {!sistema && (
          <fieldset>
            <legend className="fm-label">Opciones</legend>
            <Casilla id="c-transf" checked={form.transferencia} onChange={transferencia => setForm({ ...form, transferencia })}
              titulo="Tratar como transferencia" texto="Movimientos entre tus propias cuentas: no cuentan como gasto ni ingreso en las Estadísticas." />
            <Casilla id="c-ignorar" checked={form.ignorar} onChange={ignorar => setForm({ ...form, ignorar })}
              titulo="Ignorar en los informes" texto="Lo apuntado se queda en el Mes, pero no sale en las Estadísticas ni en el Resumen." />
            <Casilla id="c-oculta" checked={form.oculta} onChange={oculta => setForm({ ...form, oculta })}
              titulo="Ocultar" texto="No sale al elegir categoría; lo ya apuntado la conserva." />
          </fieldset>
        )}
      </form>
    </Modal>
  );
}

function ModalGrupo({ form, setForm, onClose, onSave, saving }: {
  form: FormGrupo; setForm: (f: FormGrupo) => void; onClose: () => void; onSave: () => void; saving: boolean;
}) {
  return (
    <Modal title={form.id ? 'Editar grupo' : 'Nuevo grupo'} onClose={onClose} width="560px"
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !form.nombre.trim()}>{saving ? 'Guardando…' : 'Guardar'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); onSave(); }}>
        <Vista color={form.color} icono={form.icono} nombre={form.nombre} />
        <div className="mb-4">
          <label htmlFor="gr-nombre" className="fm-label">Nombre</label>
          <input id="gr-nombre" className="fm-input" value={form.nombre} placeholder="Ej: Vivienda" maxLength={60}
            onChange={e => setForm({ ...form, nombre: e.target.value })} />
        </div>
        <SelectorColor color={form.color} onChange={color => setForm({ ...form, color })} />
        <div>
          <span className="fm-label">Icono</span>
          <IconPicker value={form.icono} color={form.color} onChange={icono => setForm({ ...form, icono })} />
        </div>
      </form>
    </Modal>
  );
}

function Etiqueta({ children, color }: { children: React.ReactNode; color?: string }) {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11.5px] font-medium whitespace-nowrap"
      style={{ background: color ? `color-mix(in srgb, ${color} 14%, transparent)` : 'var(--row-hover)', color: color ?? 'var(--text-muted)' }}>
      {children}
    </span>
  );
}

function Categorias({ scope, canEdit }: { scope: Scope; canEdit: boolean }) {
  const r = rutas(scope);
  const toast = useToast();
  const [cats, setCats] = useState<Cat[] | null>(null);
  const [grupos, setGrupos] = useState<Grupo[]>([]);
  const [plegados, setPlegados] = useState<Set<number | 'sin'>>(new Set());
  const [formCat, setFormCat] = useState<FormCat | null>(null);
  const [formGrupo, setFormGrupo] = useState<FormGrupo | null>(null);
  const [saving, setSaving] = useState(false);
  const [borrarCat, setBorrarCat] = useState<Cat | null>(null);
  const [borrarGrupo, setBorrarGrupo] = useState<Grupo | null>(null);

  const cargar = useCallback(() => Promise.all([fetch(r.cats).then(json), fetch(r.grupos).then(json)]).then(([c, g]) => {
    setCats(Array.isArray(c) ? c : []);
    setGrupos(Array.isArray(g) ? g : []);
  }), [r.cats, r.grupos]);
  useEffect(() => { cargar(); }, [cargar]);

  const cuerpoCat = (f: FormCat) => ({
    nombre: f.nombre.trim(), color: f.color, icono: f.icono, grupo_id: f.grupo_id,
    oculta: f.oculta, transferencia: f.transferencia, ignorar: f.ignorar, ...(r.tipo ? { tipo: r.tipo } : {}),
  });
  const aForm = (c: Cat): FormCat => ({
    id: c.id, nombre: c.nombre, color: c.color, icono: c.icono ?? sugerirIcono(c.nombre), iconoTocado: true,
    grupo_id: c.grupo_id ?? null, oculta: !!c.oculta, transferencia: !!c.transferencia, ignorar: !!c.ignorar, sistema: c.sistema,
  });

  async function resultado(res: Response, ok: string) {
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast(err.error ?? 'No se pudo guardar', 'error');
      return false;
    }
    toast(ok);
    cargar();
    return true;
  }

  async function guardarCat() {
    if (!formCat) return;
    setSaving(true);
    const res = await enviar(formCat.id ? r.cat(formCat.id) : (scope === 'personal' ? r.cats : '/api/categorias'), formCat.id ? 'PUT' : 'POST', cuerpoCat(formCat));
    setSaving(false);
    if (await resultado(res, 'Categoría guardada')) setFormCat(null);
  }
  async function alternarOculta(c: Cat) {
    const f = aForm(c);
    await resultado(await enviar(r.cat(c.id), 'PUT', cuerpoCat({ ...f, oculta: !f.oculta })), f.oculta ? `«${c.nombre}» vuelve a mostrarse` : `«${c.nombre}» oculta`);
  }
  async function eliminarCat(c: Cat) {
    setBorrarCat(null);
    await resultado(await enviar(r.cat(c.id), 'DELETE'), 'Categoría eliminada');
  }

  async function guardarGrupo() {
    if (!formGrupo) return;
    setSaving(true);
    const body = { nombre: formGrupo.nombre.trim(), color: formGrupo.color, icono: formGrupo.icono };
    const res = await enviar(formGrupo.id ? r.grupo(formGrupo.id) : r.grupos, formGrupo.id ? 'PUT' : 'POST', body);
    setSaving(false);
    if (await resultado(res, 'Grupo guardado')) setFormGrupo(null);
  }
  async function moverGrupo(g: Grupo, mover: -1 | 1) {
    await enviar(r.grupo(g.id), 'PUT', { mover });
    cargar();
  }
  async function eliminarGrupo(g: Grupo) {
    setBorrarGrupo(null);
    await resultado(await enviar(r.grupo(g.id), 'DELETE'), 'Grupo eliminado');
  }

  const nuevaCat = (grupo_id: number | null = null) => setFormCat({
    nombre: '', color: grupos.find(g => g.id === grupo_id)?.color ?? PALETA[0], icono: 'Tag', iconoTocado: false,
    grupo_id, oculta: false, transferencia: false, ignorar: false,
  });
  const nuevoGrupo = () => setFormGrupo({ nombre: '', color: PALETA[0], icono: 'Tag' });
  const plegar = (k: number | 'sin') => setPlegados(p => { const n = new Set(p); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const bloques: { key: number | 'sin'; grupo: Grupo | null; items: Cat[] }[] = [
    ...grupos.map(g => ({ key: g.id, grupo: g, items: (cats ?? []).filter(c => c.grupo_id === g.id) })),
  ];
  const sinGrupo = (cats ?? []).filter(c => !grupos.some(g => g.id === c.grupo_id));
  if (sinGrupo.length) bloques.push({ key: 'sin', grupo: null, items: sinGrupo });

  return (
    <section className="fm-card fm-section" aria-labelledby="gestion-categorias">
      <div className="fm-section-head flex-wrap gap-2">
        <h2 id="gestion-categorias" className="fm-section-title">
          Categorías
          {cats && <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>{cats.length}</span>}
        </h2>
        {canEdit && (
          <span className="flex gap-2">
            <Button size="sm" icon={<Plus aria-hidden="true" />} onClick={nuevoGrupo}>Grupo</Button>
            <Button size="sm" variant="add" icon={<Plus aria-hidden="true" />} onClick={() => nuevaCat(null)}>Categoría</Button>
          </span>
        )}
      </div>
      {cats === null ? <SkeletonRows rows={5} /> : cats.length === 0 && grupos.length === 0 ? (
        <EmptyState title="Sin categorías" text="Crea categorías para clasificar tus gastos; los filtros y las estadísticas se basan en ellas."
          action={canEdit ? <Button variant="primary" icon={<Plus aria-hidden="true" />} onClick={() => nuevaCat(null)}>Nueva categoría</Button> : undefined} />
      ) : (
        <div className="flex flex-col gap-3">
          {bloques.map(({ key, grupo, items }, idx) => {
            const abierto = !plegados.has(key);
            const nombre = grupo?.nombre ?? 'Sin grupo';
            return (
              <div key={key} className="rounded-[var(--radius-control)] border" style={{ borderColor: 'var(--border-subtle, var(--btn-border))' }}>
                <div className="flex items-center gap-2 pl-1.5 pr-1 py-1 rounded-t-[var(--radius-control)]" style={{ background: 'var(--row-hover)' }}>
                  <button type="button" onClick={() => plegar(key)} aria-expanded={abierto}
                    className="flex items-center gap-2.5 flex-1 min-w-0 min-h-11 px-1.5 rounded-[var(--radius-control)] text-left cursor-pointer hover:bg-[var(--btn-hover)]">
                    <ChevronDown aria-hidden="true" className="w-4 h-4 shrink-0 transition-transform" style={{ transform: abierto ? undefined : 'rotate(-90deg)', color: 'var(--text-muted)' }} />
                    {grupo && <CategoryBadge color={grupo.color} icono={grupo.icono} />}
                    <span className="font-semibold truncate">{nombre}</span>
                    <span className="text-sm" style={{ color: 'var(--text-muted)' }}>{items.length}</span>
                  </button>
                  {canEdit && grupo && (
                    <span className="flex gap-0.5 shrink-0">
                      <IconButton label={`Añadir categoría a ${nombre}`} onClick={() => nuevaCat(grupo.id)}><Plus /></IconButton>
                      <span className="hidden sm:contents">
                        <IconButton label={`Subir ${nombre}`} disabled={idx === 0} onClick={() => moverGrupo(grupo, -1)}><ArrowUp /></IconButton>
                        <IconButton label={`Bajar ${nombre}`} disabled={idx >= grupos.length - 1} onClick={() => moverGrupo(grupo, 1)}><ArrowDown /></IconButton>
                      </span>
                      <IconButton label={`Editar grupo ${nombre}`} onClick={() => setFormGrupo({ id: grupo.id, nombre: grupo.nombre, color: grupo.color, icono: grupo.icono })}><PencilIcon /></IconButton>
                      <IconButton label={`Eliminar grupo ${nombre}`} onClick={() => setBorrarGrupo(grupo)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                    </span>
                  )}
                </div>
                {abierto && (
                  items.length === 0 ? (
                    <p className="px-4 pb-3 text-sm" style={{ color: 'var(--text-muted)' }}>Sin categorías en este grupo.</p>
                  ) : (
                    <ul className="fm-list fm-list-always border-t" style={{ borderColor: 'var(--border-subtle, var(--btn-border))' }}>
                      {items.map(c => (
                        <li key={c.id} style={c.oculta ? { opacity: 0.6 } : undefined}>
                          <div className="fm-list-item">
                            <CategoryBadge color={c.color} icono={c.icono} />
                            <span className="fm-list-body">
                              <span className="fm-list-title flex items-center gap-2 flex-wrap">
                                <span className="truncate">{c.nombre}</span>
                                {c.sistema && <Etiqueta>Sistema</Etiqueta>}
                                {!!c.transferencia && <Etiqueta color="#2d5b88">Transferencia</Etiqueta>}
                                {!!c.ignorar && <Etiqueta color="#9a6212">Ignorada</Etiqueta>}
                                {!!c.oculta && <Etiqueta>Oculta</Etiqueta>}
                              </span>
                            </span>
                            {canEdit && (
                              <span className="flex gap-0.5">
                                {!c.sistema && (
                                  <IconButton label={c.oculta ? `Mostrar ${c.nombre}` : `Ocultar ${c.nombre}`} onClick={() => alternarOculta(c)}>
                                    {c.oculta ? <Eye /> : <EyeOff />}
                                  </IconButton>
                                )}
                                <IconButton label={`Editar ${c.nombre}`} onClick={() => setFormCat(aForm(c))}><PencilIcon /></IconButton>
                                {!c.sistema && <IconButton label={`Eliminar ${c.nombre}`} onClick={() => setBorrarCat(c)} className="hover:!text-money-out"><TrashIcon /></IconButton>}
                              </span>
                            )}
                          </div>
                        </li>
                      ))}
                    </ul>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
      {formCat && <ModalCategoria form={formCat} setForm={setFormCat} grupos={grupos} onClose={() => setFormCat(null)} onSave={guardarCat} saving={saving} />}
      {formGrupo && <ModalGrupo form={formGrupo} setForm={setFormGrupo} onClose={() => setFormGrupo(null)} onSave={guardarGrupo} saving={saving} />}
      {borrarCat && <ConfirmDialog message={`¿Eliminar «${borrarCat.nombre}»? Lo ya apuntado conserva el nombre.`} onConfirm={() => eliminarCat(borrarCat)} onCancel={() => setBorrarCat(null)} />}
      {borrarGrupo && <ConfirmDialog message={`¿Eliminar el grupo «${borrarGrupo.nombre}»? Sus categorías quedan sin grupo.`} onConfirm={() => eliminarGrupo(borrarGrupo)} onCancel={() => setBorrarGrupo(null)} />}
    </section>
  );
}

// ── Bancos ────────────────────────────────────────────────────────────────

function Bancos({ scope, canEdit }: { scope: Scope; canEdit: boolean }) {
  const r = rutas(scope);
  const toast = useToast();
  const [items, setItems] = useState<Banco[] | null>(null);
  const [form, setForm] = useState<{ id?: number; nombre: string; color: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [borrar, setBorrar] = useState<Banco | null>(null);

  const cargar = useCallback(() => fetch(r.bancos).then(json).then(data => setItems(Array.isArray(data) ? data : [])), [r.bancos]);
  useEffect(() => { cargar(); }, [cargar]);

  async function guardar() {
    if (!form) return;
    setSaving(true);
    const body = { nombre: form.nombre.trim(), color: form.color, ...(scope === 'hogar' ? { tipo: 'prestamo' } : {}) };
    const crear = scope === 'personal' ? r.bancos : '/api/categorias';
    const res = await enviar(form.id ? r.banco(form.id) : crear, form.id ? 'PUT' : 'POST', body);
    setSaving(false);
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      toast(err.error ?? 'No se pudo guardar', 'error');
      return;
    }
    toast('Banco guardado');
    setForm(null);
    cargar();
  }

  async function eliminar(item: Banco) {
    await enviar(r.banco(item.id), 'DELETE');
    setBorrar(null);
    toast('Banco eliminado');
    cargar();
  }

  const nuevo = () => setForm({ nombre: '', color: PALETA[0] });

  return (
    <section className="fm-card fm-section" aria-labelledby="gestion-bancos">
      <div className="fm-section-head">
        <h2 id="gestion-bancos" className="fm-section-title">
          Bancos
          {items && <span className="text-sm font-normal" style={{ color: 'var(--text-muted)' }}>{items.length}</span>}
        </h2>
        {canEdit && <Button size="sm" variant="add" icon={<Plus aria-hidden="true" />} onClick={nuevo}>Nuevo</Button>}
      </div>
      {items === null ? <SkeletonRows rows={4} /> : items.length === 0 ? (
        <EmptyState title="Sin bancos" text="Añade los bancos o tarjetas con los que pagas."
          action={canEdit ? <Button variant="primary" icon={<Plus aria-hidden="true" />} onClick={nuevo}>Nuevo banco</Button> : undefined} />
      ) : (
        <ul className="fm-list fm-list-always">
          {items.map(i => (
            <li key={i.id}>
              <div className="fm-list-item">
                <CategoryBadge color={i.color} bank />
                <span className="fm-list-body"><span className="fm-list-title">{i.nombre}</span></span>
                {canEdit && (
                  <span className="flex gap-0.5">
                    <IconButton label={`Editar ${i.nombre}`} onClick={() => setForm({ id: i.id, nombre: i.nombre, color: i.color })}><PencilIcon /></IconButton>
                    <IconButton label={`Eliminar ${i.nombre}`} onClick={() => setBorrar(i)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                  </span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {form && (
        <Modal title={form.id ? 'Editar banco' : 'Nuevo banco'} onClose={() => setForm(null)} width="440px"
          footer={<>
            <Button onClick={() => setForm(null)}>Cancelar</Button>
            <Button variant="primary" onClick={guardar} disabled={saving || !form.nombre.trim()}>{saving ? 'Guardando…' : 'Guardar'}</Button>
          </>}>
          <form onSubmit={e => { e.preventDefault(); guardar(); }}>
            <Vista color={form.color} icono={null} nombre={form.nombre} bank />
            <div className="mb-4">
              <label htmlFor="b-nombre" className="fm-label">Nombre</label>
              <input id="b-nombre" className="fm-input" value={form.nombre} placeholder="Ej: BBVA" onChange={e => setForm({ ...form, nombre: e.target.value })} />
            </div>
            <SelectorColor color={form.color} onChange={color => setForm({ ...form, color })} />
          </form>
        </Modal>
      )}
      {borrar && <ConfirmDialog message={`¿Eliminar «${borrar.nombre}»?`} onConfirm={() => eliminar(borrar)} onCancel={() => setBorrar(null)} />}
    </section>
  );
}

export default function GestionView({ scope, canEdit = true }: { scope: Scope; canEdit?: boolean }) {
  return (
    <div>
      <Link href={`/${scope}/presupuesto`} className="inline-flex lg:hidden items-center gap-1.5 mb-3 text-sm font-medium min-h-11 hover:underline" style={{ color: 'var(--text-secondary)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
        Volver a Presupuesto
      </Link>
      {scope === 'personal' ? (
        <>
          {/* En Personal los bancos son Cuentas, con su propia página */}
          <PageHeader title="Categorías" subtitle="Agrupa tus categorías; las usan el Presupuesto, el Mes y las Estadísticas"
            actions={<Button href="/personal/cuentas">Cuentas</Button>} />
          <div className="max-w-4xl"><Categorias scope={scope} canEdit={canEdit} /></div>
        </>
      ) : (
        <>
          <PageHeader title="Categorías y Bancos" subtitle="Agrupa tus categorías; las usan el Presupuesto, el Mes y las Estadísticas" />
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
            <div className="xl:col-span-2"><Categorias scope={scope} canEdit={canEdit} /></div>
            <Bancos scope={scope} canEdit={canEdit} />
          </div>
        </>
      )}
    </div>
  );
}
