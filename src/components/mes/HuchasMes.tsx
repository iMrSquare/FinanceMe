'use client';

import HuchaIcono from '@/components/ahorro/HuchaIcono';
import Link from 'next/link';
import { PencilIcon, PiggyIcon, TrashIcon } from '@/components/icons';
import Button, { IconButton } from '@/components/ui/Button';
import Section from '@/components/ui/Section';
import Modal from '@/components/ui/Modal';
import Segmented from '@/components/ui/Segmented';
import { EmptyState } from '@/components/ui/Feedback';
import { formatEUR, formatFechaCorta } from '@/lib/format';
import type { TipoMovimiento } from '@/lib/huchas';

export interface MesMovimientoRow {
  id: number; hucha_id: number; hucha_nombre: string; hucha_icono: string | null;
  fecha: string | null; importe: number; comentario: string | null;
  /** 0: prevista desde el Previsto y aún sin hacer */
  hecho: number;
  /** Personal: cuenta de donde sale el dinero (null: la principal) */
  cuenta_id?: number | null;
}
/** cuenta_id (Personal): cuenta donde está el dinero de la hucha */
export interface HuchaOpcion { id: number; nombre: string; icono?: string | null; saldo: number; cuenta_id?: number | null }
/** Cuenta de Personal para elegir de dónde sale una aportación */
export interface CuentaOpcion { id: number; nombre: string; principal: number }

export interface MovimientoForm {
  id?: number; tipo: TipoMovimiento; hucha_id: string; importe: string; fecha: string; comentario: string;
  /** Mes donde va (solo desde la página de una hucha; en el Mes es el abierto) */
  mes_id?: string;
  /** Importe original del movimiento que se edita (con signo), para calcular lo disponible */
  original?: { hucha_id: number; importe: number };
  /** Personal: cuenta de donde sale (o a la que vuelve) el dinero; '' = la principal */
  cuenta_id?: string;
}

/** Campo cuenta_id para guardar un movimiento (solo si el formulario lo lleva) */
export const cuentaDelMovimiento = (f: MovimientoForm) => (f.cuenta_id === undefined ? {} : { cuenta_id: f.cuenta_id ? Number(f.cuenta_id) : null });

/** Hoy si el Mes abierto es el actual; si no, sin fecha (para no apuntarla fuera de su mes) */
function fechaPorDefecto(mes: number, anio: number): string {
  const hoy = new Date();
  if (hoy.getMonth() + 1 !== mes || hoy.getFullYear() !== anio) return '';
  return `${anio}-${String(mes).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
}
export const movimientoVacio = (tipo: TipoMovimiento, huchas: HuchaOpcion[], mes: { mes: number; anio: number }, importe?: number): MovimientoForm => ({
  tipo, hucha_id: huchas.length === 1 ? String(huchas[0].id) : '', importe: importe ? String(Math.round(importe * 100) / 100) : '',
  fecha: fechaPorDefecto(mes.mes, mes.anio), comentario: '',
});
export const movimientoAForm = (m: MesMovimientoRow): MovimientoForm => ({
  id: m.id, tipo: m.importe < 0 ? 'retirar' : 'aportar', hucha_id: String(m.hucha_id), importe: String(Math.abs(m.importe)),
  fecha: m.fecha?.split('T')[0] ?? '', comentario: m.comentario ?? '',
  // Solo una hecha cuenta ya en el saldo de la hucha
  original: m.hecho ? { hucha_id: m.hucha_id, importe: m.importe } : undefined,
  ...(m.cuenta_id !== undefined ? { cuenta_id: m.cuenta_id ? String(m.cuenta_id) : '' } : {}),
});

/** Resumen del ahorro del mes: aportado, retirado y neto (con lo previsto) y lo que falta por hacer */
export function totalesAhorro(movs: MesMovimientoRow[]) {
  const aportado = movs.filter(m => m.importe > 0).reduce((s, m) => s + m.importe, 0);
  const retirado = movs.filter(m => m.importe < 0).reduce((s, m) => s - m.importe, 0);
  const pendientes = movs.filter(m => !m.hecho);
  return { aportado, retirado, neto: aportado - retirado, pendiente: pendientes.reduce((s, m) => s + m.importe, 0), nPendientes: pendientes.length };
}

function CheckMark() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>;
}

/** Check «hecha»: una aportación prevista solo cuenta en el saldo de la hucha al marcarla */
function HechoCheck({ m, onToggle }: { m: MesMovimientoRow; onToggle?: () => void }) {
  const hecho = !!m.hecho;
  const marca = <span className="fm-check-box" data-on={hecho || undefined} aria-hidden="true">{hecho && <CheckMark />}</span>;
  const tipo = m.importe < 0 ? 'Retirada' : 'Aportación';
  if (!onToggle) return hecho ? null : <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>pendiente</span>;
  return (
    <button type="button" role="checkbox" aria-checked={hecho} className="fm-check relative z-[1]" onClick={onToggle}
      aria-label={`${tipo} de ${m.hucha_nombre}: ${hecho ? 'hecha' : 'pendiente'}`} title={hecho ? 'Hecha: cuenta en el saldo de la hucha' : 'Pendiente: marcar cuando la hagas'}>
      {marca}
    </button>
  );
}

const nombreHucha = (h: { nombre: string }) => h.nombre;

export function MovimientoFormModal({ form, setForm, huchas, cuentas, onClose, onSave, onDelete, saving, conMes }: {
  form: MovimientoForm; setForm: (f: MovimientoForm) => void; huchas: HuchaOpcion[];
  /** Personal: si la hucha está en una cuenta, se elige de cuál sale el dinero (la principal por defecto) */
  cuentas?: CuentaOpcion[];
  onClose: () => void; onSave: () => void; saving: boolean;
  /** Al editar: borra el movimiento (en móvil y en columnas estrechas no hay botón en la fila) */
  onDelete?: () => void;
  /** Meses donde se puede apuntar (desde la página de una hucha); sin esto va al Mes abierto */
  conMes?: { opciones: { id: number; label: string; bloqueado?: boolean }[]; permitirBloqueados?: boolean };
}) {
  const hucha = huchas.find(h => String(h.id) === form.hucha_id);
  // Lo que hay en la hucha sin contar este movimiento (si se está editando)
  const disponible = hucha ? hucha.saldo - (form.original?.hucha_id === hucha.id ? form.original.importe : 0) : 0;
  const importe = parseFloat(form.importe);
  const excede = form.tipo === 'retirar' && hucha != null && importe > disponible + 0.005;
  const valido = hucha && importe > 0 && !excede;
  const retirar = form.tipo === 'retirar';
  const cuentaHucha = hucha?.cuenta_id ? cuentas?.find(c => c.id === hucha.cuenta_id) : undefined;
  const principal = cuentas?.find(c => c.principal);
  return (
    <Modal title={form.id ? 'Editar movimiento' : retirar ? 'Retirar de una hucha' : 'Aportar a una hucha'} onClose={onClose}
      footer={<>
        {form.id && onDelete && <Button variant="danger" onClick={onDelete} disabled={saving} className="mr-auto">Eliminar</Button>}
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !valido || (conMes != null && !form.mes_id)}>{saving ? 'Guardando…' : retirar ? 'Guardar retirada' : 'Guardar aportación'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) onSave(); }}>
        <div className="mb-3.5">
          <Segmented<TipoMovimiento> value={form.tipo} onChange={tipo => setForm({ ...form, tipo })}
            options={[{ id: 'aportar', label: 'Aportar' }, { id: 'retirar', label: 'Retirar' }]} />
        </div>
        {conMes && (
          <div className="mb-3.5">
            <label htmlFor="mv-mes" className="fm-label">Mes</label>
            <select id="mv-mes" className="fm-input" value={form.mes_id ?? ''} onChange={e => setForm({ ...form, mes_id: e.target.value })}>
              <option value="" disabled>Elige un mes</option>
              {conMes.opciones.map(m => <option key={m.id} value={m.id} disabled={m.bloqueado && !conMes.permitirBloqueados}>{m.label}{m.bloqueado ? ' · bloqueado' : ''}</option>)}
            </select>
            {conMes.opciones.find(m => String(m.id) === form.mes_id)?.bloqueado && <p className="text-xs mt-1.5" style={{ color: 'var(--text-muted)' }}>Este mes está bloqueado: al guardar te pediremos confirmación.</p>}
          </div>
        )}
        <div className="mb-3.5">
          <label htmlFor="mv-hucha" className="fm-label">Hucha</label>
          <select id="mv-hucha" className="fm-input" value={form.hucha_id} onChange={e => setForm({ ...form, hucha_id: e.target.value })}>
            <option value="" disabled>Elige una hucha</option>
            {huchas.map(h => <option key={h.id} value={h.id}>{nombreHucha(h)} · {formatEUR(h.saldo)}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="mb-3.5">
            <label htmlFor="mv-importe" className="fm-label">Importe (€)</label>
            <input id="mv-importe" className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={form.importe}
              onChange={e => setForm({ ...form, importe: e.target.value })} placeholder="0,00" aria-invalid={excede} aria-describedby="mv-ayuda" />
          </div>
          <div className="mb-3.5">
            <label htmlFor="mv-fecha" className="fm-label">Fecha</label>
            <input id="mv-fecha" className="fm-input" type="date" value={form.fecha} onChange={e => setForm({ ...form, fecha: e.target.value })} />
          </div>
        </div>
        <p id="mv-ayuda" className={`text-xs -mt-2 mb-3.5 ${excede ? 'font-medium text-money-out' : ''}`} style={excede ? undefined : { color: 'var(--text-muted)' }}>
          {!hucha ? (retirar ? 'El dinero sale de la hucha y vuelve a la cuenta.' : 'El dinero sale de la cuenta y entra en la hucha.')
            : excede ? `En ${hucha.nombre} solo hay ${formatEUR(disponible)}.`
            : retirar ? `En ${hucha.nombre} hay ${formatEUR(disponible)}; el dinero vuelve a la cuenta.`
            : `${hucha.nombre} tiene ${formatEUR(disponible)}.`}
        </p>
        {cuentaHucha && (
          <div className="mb-3.5">
            <label htmlFor="mv-cuenta" className="fm-label">{retirar ? 'Vuelve a la cuenta' : 'Sale de la cuenta'}</label>
            <select id="mv-cuenta" className="fm-input" value={form.cuenta_id ?? ''} onChange={e => setForm({ ...form, cuenta_id: e.target.value })}>
              <option value="">{principal ? `${principal.nombre} (principal)` : 'La principal'}</option>
              {cuentas!.filter(c => !c.principal).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
            <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
              {hucha!.nombre} está en {cuentaHucha.nombre}: el dinero pasa de una cuenta a la otra. Si es la misma cuenta, no cambia su saldo.
            </p>
          </div>
        )}
        <div>
          <label htmlFor="mv-coment" className="fm-label">Comentario</label>
          <input id="mv-coment" className="fm-input" value={form.comentario} onChange={e => setForm({ ...form, comentario: e.target.value })}
            placeholder={retirar ? 'Ej: Para cubrir la reparación del coche' : 'Opcional'} />
        </div>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function PlusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}
function MinusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>;
}

const tono = (n: number) => (n < 0 ? 'text-money-out' : 'text-saving');
const signo = (n: number) => `${n < 0 ? '−' : '+'}${formatEUR(Math.abs(n))}`;

/** Sección «Huchas» del Mes: aportaciones y retiradas */
export function HuchasMesSection({ movimientos, hayHuchas, puedeEditar, onAportar, onRetirar, onEdit, onDelete, onToggleHecho, huchasHref = '/hogar/modulos/huchas' }: {
  movimientos: MesMovimientoRow[]; hayHuchas: boolean; puedeEditar: boolean;
  onAportar: () => void; onRetirar: () => void; onEdit: (m: MesMovimientoRow) => void; onDelete: (m: MesMovimientoRow) => void;
  onToggleHecho: (m: MesMovimientoRow) => void;
  /** Página de las huchas de este ámbito */
  huchasHref?: string;
}) {
  const toggle = (m: MesMovimientoRow) => (puedeEditar ? () => onToggleHecho(m) : undefined);
  const { neto } = totalesAhorro(movimientos);
  return (
    <Section id="sec-huchas" className="fm-cq" title="Huchas" count={movimientos.length} total={movimientos.length ? signo(neto) : formatEUR(0)} tone="saving" toneTotal
      actions={puedeEditar && hayHuchas ? (
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" icon={<MinusIcon />} onClick={onRetirar} compactOnMobile>Retirar</Button>
          <Button size="sm" variant="add" icon={<PlusIcon />} onClick={onAportar} compactOnMobile>Aportar</Button>
        </div>
      ) : undefined}>
      {movimientos.length === 0 ? (
        <EmptyState icon={<PiggyIcon />} title={hayHuchas ? 'Este mes no has movido dinero de tus huchas' : 'Aún no tienes huchas'}
          text={hayHuchas
            ? (puedeEditar ? 'Apunta lo que apartas en una hucha o lo que sacas de ella para cubrir un gasto.' : undefined)
            : <>Crea tus huchas en <Link href={huchasHref} className="underline font-medium" style={{ color: 'var(--accent-mode)' }}>Módulos › Huchas</Link> para apuntar aquí lo que ahorras y lo que retiras.</>} />
      ) : (
        <>
          <table className="fm-table">
            <thead>
              <tr>
                <th>Hucha</th>
                <th>Fecha</th>
                <th>Movimiento</th>
                <th className="fm-num" style={{ textAlign: 'right' }}>Importe</th>
                {puedeEditar && <th style={{ width: 96 }} aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {movimientos.map(m => (
                <tr key={m.id}>
                  <td>
                    <span className="flex items-center gap-1.5 font-medium"><HuchaIcono icono={m.hucha_icono} />{m.hucha_nombre}<HechoCheck m={m} onToggle={toggle(m)} /></span>
                    {m.comentario && <span className="block text-[13px] truncate max-w-xs" style={{ color: 'var(--text-muted)' }}>{m.comentario}</span>}
                  </td>
                  <td className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{formatFechaCorta(m.fecha)}</td>
                  <td style={{ color: 'var(--text-secondary)' }}>{m.importe < 0 ? 'Retirada' : 'Aportación'}{!m.hecho && <span style={{ color: 'var(--text-muted)' }}> prevista</span>}</td>
                  <td className={`fm-num ${tono(m.importe)}`} style={m.hecho ? undefined : { opacity: 0.6 }}>{signo(m.importe)}</td>
                  {puedeEditar && (
                    <td>
                      <div className="fm-row-actions">
                        <IconButton label={`Editar movimiento de ${m.hucha_nombre}`} onClick={() => onEdit(m)}><PencilIcon /></IconButton>
                        <IconButton label={`Eliminar movimiento de ${m.hucha_nombre}`} onClick={() => onDelete(m)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="fm-list">
            {movimientos.map(m => {
              const contenido = (
                <>
                  <span className="fm-list-body">
                    <span className="fm-list-title-row">
                      <span className="fm-list-title fm-list-title-icono"><HuchaIcono icono={m.hucha_icono} /><span className="truncate">{m.hucha_nombre}</span></span>
                      <HechoCheck m={m} onToggle={toggle(m)} />
                    </span>
                    <span className="fm-list-meta">
                      <span>{m.importe < 0 ? 'Retirada' : 'Aportación'}{m.hecho ? '' : ' prevista'}</span>
                      <span>{formatFechaCorta(m.fecha)}</span>
                      {m.comentario && <span className="truncate">{m.comentario}</span>}
                    </span>
                  </span>
                  <span className={`fm-list-amount ${tono(m.importe)}`} style={m.hecho ? undefined : { opacity: 0.6 }}>{signo(m.importe)}</span>
                </>
              );
              // El check va dentro de la fila: la edición es un botón que la cubre por detrás
              return (
                <li key={m.id}>
                  <div className="fm-list-item relative">
                    {puedeEditar && <button type="button" className="fm-list-hit" onClick={() => onEdit(m)} aria-label={`${m.hucha_nombre}, ${signo(m.importe)}. Editar`} />}
                    {contenido}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </Section>
  );
}
