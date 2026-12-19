'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { PildoraMes } from '@/components/resumen/SelectorMes';
import { SortableTh, useTableSort, type SortAccessor } from '@/components/SortableTable';
import { CalendarIcon, LockIcon, PencilIcon, ReceiptIcon, TrashIcon, UnlockIcon, BanknoteIcon } from '@/components/icons';
import Button, { IconButton } from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import Section from '@/components/ui/Section';
import SortSelect from '@/components/ui/SortSelect';
import Modal from '@/components/ui/Modal';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { BankChip, CategoryBadge } from '@/components/ui/Chips';
import { EmptyState } from '@/components/ui/Feedback';
import { notaArrastre } from '@/lib/arrastre';
import { formatEUR, formatFechaCorta } from '@/lib/format';
import Link from 'next/link';
import RegistroBadge from '@/components/registros/RegistroBadge';
import { REGISTRO_LABEL, type RegistroTipo } from '@/lib/recurrentes';
import { HuchasMesSection, totalesAhorro, type MesMovimientoRow } from '@/components/mes/HuchasMes';
import OpcionesCategoria from '@/components/ui/OpcionesCategoria';

export const MESES_NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

export interface MesGastoRow { id: number; concepto: string; comentario: string | null; fecha: string | null; importe: number; categoria: string | null; banco: string | null; cobrado?: number | boolean;
  /** Hogar: línea que completa un Registro de luz o agua */
  registro_tipo?: RegistroTipo | null;
  /** true si ya tiene el importe real del registro; false si aún es la previsión */
  registro_vinculado?: boolean;
  importe_previsto?: number | null;
  /** Personal: enlazado con el Hogar */
  enlace_tipo?: string | null;
}
/** banco: la cuenta donde se cobra (Personal); undefined donde no hay cuentas */
export interface MesIngresoRow { id: number; concepto: string; comentario: string | null; fecha?: string | null; importe: number; banco?: string | null }

/** Distintivo de la línea vinculada a un Registro y, si cambió, el importe previsto */
function RegistroInfo({ g }: { g: MesGastoRow }) {
  if (!g.registro_tipo) return null;
  const previsto = g.registro_vinculado && g.importe_previsto != null && Math.abs(g.importe_previsto - g.importe) >= 0.005
    ? g.importe_previsto : null;
  return (
    <>
      <RegistroBadge tipo={g.registro_tipo} pendiente={!g.registro_vinculado} />
      {previsto != null && <span className="text-[12px] whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>previsto {formatEUR(previsto)}</span>}
    </>
  );
}
export interface Opcion { nombre: string; color: string; icono?: string | null }

type GastoKey = 'concepto' | 'fecha' | 'importe' | 'categoria' | 'banco';
const SORT_GASTOS: Record<GastoKey, SortAccessor<MesGastoRow>> = {
  concepto: { get: g => g.concepto, type: 'text' },
  fecha: { get: g => g.fecha, type: 'date' },
  importe: { get: g => g.importe, type: 'number' },
  categoria: { get: g => g.categoria, type: 'text' },
  banco: { get: g => g.banco, type: 'text' },
};
type IngresoKey = 'concepto' | 'fecha' | 'importe';
const SORT_INGRESOS: Record<IngresoKey, SortAccessor<MesIngresoRow>> = {
  concepto: { get: i => i.concepto, type: 'text' },
  fecha: { get: i => i.fecha ?? null, type: 'date' },
  importe: { get: i => i.importe, type: 'number' },
};
const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;

const ORDEN_GASTOS = [
  { key: 'fecha', asc: true, label: 'Fecha (antiguos primero)' },
  { key: 'fecha', asc: false, label: 'Fecha (recientes primero)' },
  { key: 'importe', asc: false, label: 'Importe (mayor primero)' },
  { key: 'importe', asc: true, label: 'Importe (menor primero)' },
  { key: 'concepto', asc: true, label: 'Concepto (A–Z)' },
  { key: 'categoria', asc: true, label: 'Categoría (A–Z)' },
  { key: 'banco', asc: true, label: 'Banco (A–Z)' },
];

export function CheckMark() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12" /></svg>;
}

// Check de «ya ha venido» junto al nombre del concepto. Sin onToggle (mes bloqueado o sin
// permisos) solo muestra el estado
function CobradoCheck({ concepto, cobrado, onToggle }: { concepto: string; cobrado: boolean; onToggle?: () => void }) {
  const marca = (
    <span className="fm-check-box" data-on={cobrado || undefined} aria-hidden="true">
      {cobrado && <CheckMark />}
    </span>
  );
  if (!onToggle) {
    return cobrado ? <span className="fm-check" role="img" aria-label="Ya ha venido" title="Ya ha venido">{marca}</span> : null;
  }
  return (
    <button type="button" role="checkbox" aria-checked={cobrado} className="fm-check" onClick={onToggle}
      aria-label={`${concepto}: ${cobrado ? 'ya ha venido' : 'pendiente'}`} title={cobrado ? 'Ya ha venido' : 'Pendiente: marcar como venido'}>
      {marca}
    </button>
  );
}

function PlusIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>;
}

interface Props {
  scope: 'personal' | 'hogar';
  titulo: string;
  bloqueado: boolean;
  /** Puede bloquear/desbloquear y crear meses */
  canEdit: boolean;
  togglingBloqueo: boolean;
  onToggleBloqueo: () => void;
  meses: { value: string; label: string }[];
  mesActual: string;
  onSelectMes: (value: string) => void;
  onNuevoMes: () => void;
  /** Elimina el mes tras la doble confirmación; devuelve el error o null */
  onEliminarMes: (password: string) => Promise<string | null>;
  gastos: MesGastoRow[];
  ingresos: MesIngresoRow[];
  categorias: Opcion[];
  bancos: Opcion[];
  onAddGasto: () => void;
  onEditGasto: (g: MesGastoRow) => void;
  onToggleCobrado: (g: MesGastoRow) => void;
  onDeleteGasto: (g: MesGastoRow) => void;
  onAddIngreso: () => void;
  onEditIngreso: (i: MesIngresoRow) => void;
  onDeleteIngreso: (i: MesIngresoRow) => void;
  /** Hogar: aportaciones y retiradas de huchas del mes. El ahorro no cuenta como gasto. */
  huchas?: {
    movimientos: MesMovimientoRow[];
    hayHuchas: boolean;
    onAportar: () => void;
    onRetirar: () => void;
    onEdit: (m: MesMovimientoRow) => void;
    onDelete: (m: MesMovimientoRow) => void;
    onToggleHecho: (m: MesMovimientoRow) => void;
    /** Lo que se dejó en cuenta al cerrar el mes anterior (con signo) */
    saldoAnterior?: number;
    /** Página de las huchas (por defecto, las de Hogar) */
    huchasHref?: string;
  };
  /** Aviso sobre el resumen (p. ej. el cierre pendiente del mes anterior) */
  aviso?: ReactNode;
}

/** Frase bajo «Queda en cuenta»: qué ha pasado con el dinero del mes */
const MESES_ARR = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** «noviembre» a partir del título del mes («Diciembre 2026») */
function mesAnteriorDe(titulo: string): string {
  const i = MESES_ARR.indexOf(titulo.split(' ')[0]?.toLowerCase() ?? '');
  return i < 0 ? 'el mes anterior' : MESES_ARR[(i + 11) % 12];
}

function notaAhorro(balance: number, aportado: number, retirado: number, queda: number): string {
  const partes: string[] = [];
  if (balance < 0) {
    const deficit = -balance;
    if (retirado >= deficit - 0.005) partes.push(`Déficit de ${formatEUR(deficit)} cubierto con tus huchas`);
    else if (retirado > 0) partes.push(`Déficit de ${formatEUR(deficit)}: ${formatEUR(retirado)} sale de tus huchas y faltan ${formatEUR(deficit - retirado)}`);
    else partes.push(`Déficit: has gastado ${formatEUR(deficit)} más de lo que ha entrado`);
  } else if (retirado > 0) {
    partes.push(`Has sacado ${formatEUR(retirado)} de tus huchas`);
  }
  if (aportado > 0) partes.push(`has apartado ${formatEUR(aportado)} en huchas`);
  if (balance >= 0 && queda > 0.005) partes.push(`te sobran ${formatEUR(queda)}`);
  if (balance >= 0 && queda < -0.005) partes.push(`apartas ${formatEUR(-queda)} más de lo que sobra`);
  if (!partes.length) return 'Ingresos y gastos igualados';
  const t = partes.join('; ');
  return t[0].toUpperCase() + t.slice(1);
}

export default function MesView(p: Props) {
  const puedeEditar = p.canEdit && !p.bloqueado;
  const [soloPendientes, setSoloPendientes] = useState(false);
  const [eliminar, setEliminar] = useState<'aviso' | 'password' | null>(null);
  const sortGas = useTableSort(p.gastos, SORT_GASTOS, { defaultKey: 'fecha', storageKey: `sort:${p.scope}-mes-gastos`, tieBreak: byId });
  const sortIng = useTableSort(p.ingresos, SORT_INGRESOS, { defaultKey: 'concepto', storageKey: `sort:${p.scope}-mes-ingresos`, tieBreak: byId });
  const conFecha = p.ingresos.some(i => i.fecha !== undefined);
  const conCuenta = p.ingresos.some(i => i.banco !== undefined);

  const cat = (n: string | null) => p.categorias.find(c => c.nombre === n);
  const banco = (n: string | null) => p.bancos.find(b => b.nombre === n);

  const totalIngresos = p.ingresos.reduce((s, i) => s + (i.importe || 0), 0);
  const totalGastos = p.gastos.reduce((s, g) => s + (g.importe || 0), 0);
  const cobrados = p.gastos.filter(g => g.cobrado).length;
  const toggleCobrado = (g: MesGastoRow) => (puedeEditar ? () => p.onToggleCobrado(g) : undefined);
  const gastosVisibles = soloPendientes ? sortGas.sorted.filter(g => !g.cobrado) : sortGas.sorted;
  // En escritorio va en la cabecera de Gastos; en móvil, en la barra de «Ordenar por»
  const filtroPendientes = (
    <button type="button" className="fm-check-filter" aria-pressed={soloPendientes} onClick={() => setSoloPendientes(v => !v)}
      title={soloPendientes ? 'Mostrar todos los conceptos' : 'Mostrar solo los que faltan por venir'}>
      <span className="fm-check-box" data-on={soloPendientes || undefined} aria-hidden="true">{soloPendientes && <CheckMark />}</span>
      Solo pendientes
    </button>
  );
  const balance = totalIngresos - totalGastos;
  const margen = totalIngresos > 0 ? Math.round((balance / totalIngresos) * 100) : null;
  const ahorro = p.huchas ? totalesAhorro(p.huchas.movimientos) : null;
  const saldoAnterior = p.huchas?.saldoAnterior ?? 0;
  const quedaMes = balance - (ahorro?.neto ?? 0);
  const queda = saldoAnterior + quedaMes;
  const conAnterior = Math.abs(saldoAnterior) >= 0.005;
  const mesAnt = mesAnteriorDe(p.titulo);
  const nota = ahorro ? notaAhorro(balance, ahorro.aportado, ahorro.retirado, quedaMes) : '';

  return (
    <div>
      <PageHeader
        title={<span className="inline-flex items-center gap-2">{p.titulo}{p.bloqueado && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium align-middle" style={{ background: 'color-mix(in srgb, var(--money-out) 12%, transparent)', color: 'var(--money-out)' }}>
            <LockIcon className="w-3 h-3" /><span className="hidden sm:inline">Bloqueado</span>
          </span>
        )}</span>}
        stackOnMobile
        actions={<div className="fm-mes-acciones flex flex-wrap items-center justify-end gap-2 w-full sm:w-auto">
          {/* Eliminar, lejos de «Nuevo mes» para evitar toques accidentales */}
          {p.canEdit && (
            <button type="button" className="fm-res-btn fm-res-btn-peligro !w-10 !px-0" onClick={() => setEliminar('aviso')} disabled={p.bloqueado}
              aria-label={p.bloqueado ? 'Desbloquea el mes para eliminarlo' : 'Eliminar mes'} title={p.bloqueado ? 'Desbloquea el mes para eliminarlo' : 'Eliminar mes'}>
              <TrashIcon />
            </button>
          )}
          <PildoraMes id="selector-mes" className="fm-mes-sel-fila max-sm:order-first" opciones={p.meses} valor={p.mesActual} onCambiar={p.onSelectMes} />
          {p.canEdit && (
            <button type="button" className="fm-res-btn fm-res-btn-icono-tablet" onClick={p.onToggleBloqueo} disabled={p.togglingBloqueo}
              aria-label={p.bloqueado ? 'Desbloquear mes' : 'Bloquear mes'} title={p.bloqueado ? 'Desbloquear mes' : 'Bloquear mes'} style={p.bloqueado ? { color: 'var(--money-out)' } : undefined}>
              {p.bloqueado ? <LockIcon /> : <UnlockIcon />}<span>{p.bloqueado ? 'Desbloquear' : 'Bloquear'}</span>
            </button>
          )}
          {p.canEdit && (
            <Button variant="add" onClick={p.onNuevoMes} icon={<PlusIcon />} className="max-sm:ml-auto">Nuevo mes</Button>
          )}
        </div>}
      />

      {p.aviso}
      {ahorro ? (
        <Summary
          label="Queda en cuenta"
          value={formatEUR(queda, { signo: true })}
          tone={queda > 0.005 ? 'in' : queda < -0.005 ? 'out' : 'neutral'}
          note={conAnterior ? notaArrastre(quedaMes, saldoAnterior, mesAnt) : nota}
          stats={[
            { label: 'Ingresos', value: formatEUR(totalIngresos), tone: 'in', sub: `${p.ingresos.length} entrada${p.ingresos.length !== 1 ? 's' : ''}` },
            { label: 'Gastos', value: formatEUR(totalGastos), tone: 'out', sub: `${p.gastos.length} concepto${p.gastos.length !== 1 ? 's' : ''}${p.gastos.length ? ` · ${cobrados} ya ${cobrados !== 1 ? 'han' : 'ha'} venido` : ''}` },
            { label: 'Ahorro neto', value: formatEUR(ahorro.neto, { signo: ahorro.neto !== 0 }), tone: ahorro.neto < 0 ? 'out' : 'saving',
              sub: !(ahorro.aportado || ahorro.retirado) ? 'Sin movimientos de ahorro'
                : `${formatEUR(ahorro.aportado)} aportado · ${formatEUR(ahorro.retirado)} retirado${ahorro.nPendientes ? ` · ${formatEUR(ahorro.pendiente)} pendiente` : ''}` },
            // Con saldo arrastrado, el resultado de este mes y lo que viene del anterior van por separado
            ...(conAnterior ? [
              { label: 'Resultado del mes', value: formatEUR(quedaMes, { signo: true }), tone: (quedaMes < -0.005 ? 'out' : quedaMes > 0.005 ? 'in' : 'neutral') as 'out' | 'in' | 'neutral',
                sub: 'Solo este mes: ingresos − gastos − ahorro' },
              { label: `De ${mesAnt}`, value: formatEUR(saldoAnterior, { signo: true }), tone: (saldoAnterior < 0 ? 'out' : 'in') as 'out' | 'in',
                sub: saldoAnterior > 0 ? 'Lo que dejaste en cuenta' : 'Déficit sin cubrir' },
            ] : []),
          ]}
        />
      ) : (
        <Summary
          label="Balance del mes"
          value={formatEUR(balance, { signo: true })}
          tone={balance > 0 ? 'in' : balance < 0 ? 'out' : 'neutral'}
          note={balance > 0 ? `Superávit: te sobran ${formatEUR(balance)} este mes` : balance < 0 ? `Déficit: has gastado ${formatEUR(-balance)} más de lo que ha entrado` : 'Ingresos y gastos igualados'}
          stats={[
            { label: 'Ingresos', value: formatEUR(totalIngresos), tone: 'in', sub: `${p.ingresos.length} entrada${p.ingresos.length !== 1 ? 's' : ''}` },
            { label: 'Gastos', value: formatEUR(totalGastos), tone: 'out', sub: `${p.gastos.length} concepto${p.gastos.length !== 1 ? 's' : ''}${p.gastos.length ? ` · ${cobrados} ya ${cobrados !== 1 ? 'han' : 'ha'} venido` : ''}` },
            { label: 'Margen', value: margen === null ? '—' : `${margen} %`, tone: margen !== null && margen < 0 ? 'out' : 'neutral', sub: 'de los ingresos sin gastar' },
          ]}
        />
      )}

      <Section id="sec-gastos" title="Gastos" count={p.gastos.length} total={formatEUR(totalGastos)} tone="out" toneTotal
        beforeTotal={p.gastos.length > 0 ? <div className="max-sm:hidden">{filtroPendientes}</div> : undefined}
        actions={puedeEditar ? <Button size="sm" variant="add" icon={<PlusIcon />} onClick={p.onAddGasto} compactOnMobile className="shrink-0">Añadir</Button> : undefined}>
        {p.gastos.length === 0 ? (
          <EmptyState icon={<ReceiptIcon />} title="Aún no hay gastos este mes"
            text={puedeEditar ? 'Importa el extracto de una cuenta o añade el primero a mano.' : undefined}
            action={puedeEditar ? <Button variant="primary" icon={<PlusIcon />} onClick={p.onAddGasto}>Añadir gasto</Button> : undefined} />
        ) : gastosVisibles.length === 0 ? (
          <EmptyState title="Ya ha venido todo" text="No queda ningún concepto pendiente este mes."
            action={<Button onClick={() => setSoloPendientes(false)}>Mostrar todos</Button>} />
        ) : (
          <>
            <SortSelect opciones={ORDEN_GASTOS} sortKey={sortGas.sortKey} sortAsc={sortGas.sortAsc} onChange={(k, asc) => sortGas.setSort(k as GastoKey, asc)} extra={filtroPendientes} />
            <table className="fm-table">
              <thead>
                <tr>
                  <SortableTh label="Concepto" sortKey="concepto" activeKey={sortGas.sortKey} asc={sortGas.sortAsc} onSort={sortGas.toggleSort} />
                  <SortableTh label="Fecha" sortKey="fecha" activeKey={sortGas.sortKey} asc={sortGas.sortAsc} onSort={sortGas.toggleSort} />
                  <SortableTh label="Categoría" sortKey="categoria" activeKey={sortGas.sortKey} asc={sortGas.sortAsc} onSort={sortGas.toggleSort} />
                  <SortableTh label="Cuenta" sortKey="banco" activeKey={sortGas.sortKey} asc={sortGas.sortAsc} onSort={sortGas.toggleSort} />
                  <SortableTh label="Importe" sortKey="importe" activeKey={sortGas.sortKey} asc={sortGas.sortAsc} onSort={sortGas.toggleSort} align="right" className="fm-num" />
                  {puedeEditar && <th style={{ width: 96 }} aria-label="Acciones" />}
                </tr>
              </thead>
              <tbody>
                {gastosVisibles.map(g => (
                  <tr key={g.id}>
                    <td>
                      <span className="flex items-center gap-3">
                        <CategoryBadge color={cat(g.categoria)?.color} icono={cat(g.categoria)?.icono} />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5 font-medium flex-wrap">{g.concepto}<CobradoCheck concepto={g.concepto} cobrado={!!g.cobrado} onToggle={toggleCobrado(g)} /><RegistroInfo g={g} /></span>
                          {g.comentario && <span className="block text-[13px] truncate max-w-xs" style={{ color: 'var(--text-muted)' }}>{g.comentario}</span>}
                        </span>
                      </span>
                    </td>
                    <td className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{formatFechaCorta(g.fecha)}</td>
                    <td style={{ color: g.categoria ? 'var(--text-secondary)' : 'var(--text-muted)' }}>{g.categoria ?? '—'}</td>
                    <td><BankChip nombre={g.banco} color={banco(g.banco)?.color} /></td>
                    <td className="fm-num text-money-out">{formatEUR(g.importe)}</td>
                    {puedeEditar && (
                      <td>
                        <div className="fm-row-actions">
                          <IconButton label={`Editar ${g.concepto}`} onClick={() => p.onEditGasto(g)}><PencilIcon /></IconButton>
                          <IconButton label={`Eliminar ${g.concepto}`} onClick={() => p.onDeleteGasto(g)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="fm-list">
              {gastosVisibles.map(g => {
                const c = cat(g.categoria);
                const contenido = (
                  <>
                    <CategoryBadge color={c?.color} icono={c?.icono} />
                    <span className="fm-list-body">
                      <span className="fm-list-title-row">
                        <span className="fm-list-title">{g.concepto}</span>
                        <CobradoCheck concepto={g.concepto} cobrado={!!g.cobrado} onToggle={toggleCobrado(g)} />
                      </span>
                      <span className="fm-list-meta">
                        {g.registro_tipo && <RegistroInfo g={g} />}
                        <span>{formatFechaCorta(g.fecha)}</span>
                        {g.categoria && <span>{g.categoria}</span>}
                        {g.banco && <BankChip nombre={g.banco} color={banco(g.banco)?.color} />}
                      </span>
                    </span>
                    <span className="fm-list-amount text-money-out">{formatEUR(g.importe)}</span>
                  </>
                );
                // El check va dentro de la fila: la edición es un botón que cubre la fila por detrás
                // (no se puede anidar un botón dentro de otro)
                return (
                  <li key={g.id}>
                    <div className="fm-list-item relative">
                      {puedeEditar && <button type="button" className="fm-list-hit" onClick={() => p.onEditGasto(g)} aria-label={`${g.concepto}, ${formatEUR(g.importe)}. Editar`} />}
                      {contenido}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Section>

      {/* Ingresos y Huchas lado a lado solo cuando cada mitad tiene sitio para su tabla (si no, uno debajo del otro) */}
      <div className={p.huchas ? 'fm-par' : undefined}><div className="fm-par-in">
      <Section id="sec-ingresos" title="Ingresos" count={p.ingresos.length} total={formatEUR(totalIngresos)} tone="in" toneTotal className={p.huchas ? 'fm-cq' : ''}
        actions={puedeEditar ? <Button size="sm" variant="add" icon={<PlusIcon />} onClick={p.onAddIngreso} compactOnMobile>Añadir</Button> : undefined}>
        {p.ingresos.length === 0 ? (
          <EmptyState icon={<BanknoteIcon />} title="Aún no hay ingresos este mes"
            action={puedeEditar ? <Button variant="primary" icon={<PlusIcon />} onClick={p.onAddIngreso}>Añadir ingreso</Button> : undefined} />
        ) : (
          <>
            <table className="fm-table">
              <thead>
                <tr>
                  <SortableTh label="Concepto" sortKey="concepto" activeKey={sortIng.sortKey} asc={sortIng.sortAsc} onSort={sortIng.toggleSort} />
                  {conFecha && <SortableTh label="Fecha" sortKey="fecha" activeKey={sortIng.sortKey} asc={sortIng.sortAsc} onSort={sortIng.toggleSort} />}
                  {conCuenta && <th>Cuenta</th>}
                  <SortableTh label="Importe" sortKey="importe" activeKey={sortIng.sortKey} asc={sortIng.sortAsc} onSort={sortIng.toggleSort} align="right" className="fm-num" />
                  {puedeEditar && <th style={{ width: 96 }} aria-label="Acciones" />}
                </tr>
              </thead>
              <tbody>
                {sortIng.sorted.map(i => (
                  <tr key={i.id}>
                    <td>
                      <span className="font-medium">{i.concepto}</span>
                      {i.comentario && <span className="block text-[13px] truncate max-w-xs" style={{ color: 'var(--text-muted)' }}>{i.comentario}</span>}
                    </td>
                    {conFecha && <td className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{formatFechaCorta(i.fecha)}</td>}
                    {conCuenta && <td><BankChip nombre={i.banco ?? null} color={p.bancos.find(b => b.nombre === i.banco)?.color} /></td>}
                    <td className="fm-num text-money-in">{formatEUR(i.importe)}</td>
                    {puedeEditar && (
                      <td>
                        <div className="fm-row-actions">
                          <IconButton label={`Editar ${i.concepto}`} onClick={() => p.onEditIngreso(i)}><PencilIcon /></IconButton>
                          <IconButton label={`Eliminar ${i.concepto}`} onClick={() => p.onDeleteIngreso(i)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="fm-list">
              {sortIng.sorted.map(i => {
                const contenido = (
                  <>
                    <span className="fm-list-body">
                      <span className="fm-list-title">{i.concepto}</span>
                      {(conFecha || conCuenta || i.comentario) && (
                        <span className="fm-list-meta">
                          {conFecha && <span>{formatFechaCorta(i.fecha)}</span>}
                          {i.banco && <BankChip nombre={i.banco} color={p.bancos.find(b => b.nombre === i.banco)?.color} />}
                          {i.comentario && <span className="truncate">{i.comentario}</span>}
                        </span>
                      )}
                    </span>
                    <span className="fm-list-amount text-money-in">{formatEUR(i.importe)}</span>
                  </>
                );
                return (
                  <li key={i.id}>
                    {puedeEditar
                      ? <button type="button" className="fm-list-item" onClick={() => p.onEditIngreso(i)} aria-label={`${i.concepto}, ${formatEUR(i.importe)}. Editar`}>{contenido}</button>
                      : <div className="fm-list-item">{contenido}</div>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Section>

      {p.huchas && (
        <HuchasMesSection movimientos={p.huchas.movimientos} hayHuchas={p.huchas.hayHuchas} puedeEditar={puedeEditar}
          onAportar={p.huchas.onAportar} onRetirar={p.huchas.onRetirar} onEdit={p.huchas.onEdit} onDelete={p.huchas.onDelete} onToggleHecho={p.huchas.onToggleHecho} huchasHref={p.huchas.huchasHref} />
      )}
      </div></div>

      {eliminar === 'aviso' && (
        <ConfirmDialog message={`¿Eliminar ${p.titulo}?`} confirmLabel="Continuar"
          detail={`Se borrará el mes con sus ${p.gastos.length} gasto${p.gastos.length !== 1 ? 's' : ''} y ${p.ingresos.length} ingreso${p.ingresos.length !== 1 ? 's' : ''}${p.huchas?.movimientos.length ? `, y sus ${p.huchas.movimientos.length} movimiento${p.huchas.movimientos.length !== 1 ? 's' : ''} de huchas (el saldo de las huchas cambiará)` : ''}. El Previsto y los módulos no se tocan.`}
          onConfirm={() => setEliminar('password')} onCancel={() => setEliminar(null)} />
      )}
      {eliminar === 'password' && <EliminarMesModal titulo={p.titulo} onClose={() => setEliminar(null)} onConfirm={p.onEliminarMes} />}
    </div>
  );
}

// Segundo aviso: hay que escribir la contraseña para eliminar el mes
function EliminarMesModal({ titulo, onClose, onConfirm }: { titulo: string; onClose: () => void; onConfirm: (password: string) => Promise<string | null> }) {
  const [password, setPassword] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState('');
  async function confirmar() {
    if (!password) return;
    setEnviando(true); setError('');
    const err = await onConfirm(password);
    if (err) { setError(err); setEnviando(false); }
  }
  return (
    <Modal title={`Eliminar ${titulo} definitivamente`} onClose={onClose} width="420px"
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="danger" onClick={confirmar} disabled={enviando || !password}
          className="!bg-money-out !text-[var(--on-accent)] !border-transparent hover:!brightness-95">{enviando ? 'Eliminando…' : 'Eliminar mes'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); confirmar(); }}>
        <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
          Esta acción no se puede deshacer. Escribe tu contraseña para confirmar que quieres eliminar {titulo}.
        </p>
        <label htmlFor="em-password" className="fm-label">Contraseña</label>
        <input id="em-password" className="fm-input" type="password" autoComplete="current-password" autoFocus
          value={password} onChange={e => setPassword(e.target.value)} aria-invalid={!!error} aria-describedby={error ? 'em-error' : undefined} />
        {error && <p id="em-error" className="mt-2 text-sm font-medium text-money-out" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ── Primer arranque ─────────────────────────────────────────────────────────
export function SinMeses({ canEdit, texto, onCrear, children }: { canEdit: boolean; texto: string; onCrear: () => void; children?: ReactNode }) {
  return (
    <div>
      <PageHeader title="Mes" />
      <div className="fm-card">
        <EmptyState icon={<CalendarIcon />} title="Aún no has creado ningún mes" text={texto}
          action={canEdit ? <Button variant="primary" icon={<PlusIcon />} onClick={onCrear}>Crear el primer mes</Button> : undefined} />
      </div>
      {children}
    </div>
  );
}

// ── Formularios ─────────────────────────────────────────────────────────────
export interface GastoForm { id?: number; concepto: string; importe: string; fecha: string; categoria: string; banco: string; comentario: string;
  /** Personal: enlace con el Hogar ('' = ninguno) */
  enlace?: '' | 'aportacion' | 'pagado_por_mi';
  /** Pagado por mí: categoría del gasto en el Hogar ('' = la del mismo nombre) */
  categoria_hogar?: string;
  /** El importe lo pone un Registro: no se edita aquí */
  registro?: { tipo: RegistroTipo; href: string } | null }
export interface IngresoForm { id?: number; concepto: string; importe: string; fecha: string; comentario: string; banco?: string }

const hoyISO = () => new Date().toISOString().split('T')[0];
export const gastoVacio = (): GastoForm => ({ concepto: '', importe: '', fecha: hoyISO(), categoria: '', banco: '', comentario: '' });
export const gastoAForm = (g: MesGastoRow): GastoForm => ({ id: g.id, concepto: g.concepto, importe: String(g.importe), fecha: g.fecha?.split('T')[0] ?? '', categoria: g.categoria ?? '', banco: g.banco ?? '', comentario: g.comentario ?? '',
  enlace: g.enlace_tipo === 'aportacion' || g.enlace_tipo === 'pagado_por_mi' ? g.enlace_tipo : '',
  registro: g.registro_tipo && g.registro_vinculado ? { tipo: g.registro_tipo, href: `/hogar/modulos/registros#sec-${g.registro_tipo}` } : null });
export const ingresoVacio = (banco = ''): IngresoForm => ({ concepto: '', importe: '', fecha: '', comentario: '', banco });
export const ingresoAForm = (i: MesIngresoRow): IngresoForm => ({ id: i.id, concepto: i.concepto, importe: String(i.importe), fecha: i.fecha?.split('T')[0] ?? '', comentario: i.comentario ?? '', banco: i.banco ?? '' });

function Campo({ id, label, ayuda, children }: { id: string; label: string; ayuda?: string; children: ReactNode }) {
  return (
    <div className="mb-3.5">
      <label htmlFor={id} className="fm-label">{label}</label>{children}
      {ayuda && <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>{ayuda}</p>}
    </div>
  );
}
/** El mes no se elige: sale de la fecha */
const AYUDA_FECHA = 'Va al mes que le toca por la fecha, según el inicio de mes de Configuración.';

export function GastoFormModal({ form, setForm, categorias, bancos, onClose, onSave, saving, enlaceHogar = false }: {
  form: GastoForm; setForm: (f: GastoForm) => void; categorias: Opcion[]; bancos: Opcion[]; onClose: () => void; onSave: () => void; saving: boolean;
  /** Personal: se puede enlazar con el Hogar (miembro con permiso de editar) */
  enlaceHogar?: boolean;
}) {
  const set = (k: keyof GastoForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const valido = form.concepto.trim() && form.importe !== '';
  // Pagado por mí: las categorías del Hogar, por si allí no está la misma
  const [catsHogar, setCatsHogar] = useState<string[] | null>(null);
  const pagadoPorMi = enlaceHogar && form.enlace === 'pagado_por_mi';
  useEffect(() => {
    if (!pagadoPorMi || catsHogar) return;
    fetch('/api/categorias?tipo=gasto').then(r => (r.ok ? r.json() : [])).catch(() => [])
      .then((cs: { nombre: string; oculta?: number }[]) => setCatsHogar(Array.isArray(cs) ? cs.filter(c => !c.oculta).map(c => c.nombre) : []));
  }, [pagadoPorMi, catsHogar]);
  const faltaEnHogar = !!(pagadoPorMi && catsHogar && form.categoria && !catsHogar.some(c => c.toLowerCase() === form.categoria.toLowerCase()));
  return (
    <Modal title={form.id ? 'Editar gasto' : 'Nuevo gasto'} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !valido}>{saving ? 'Guardando…' : 'Guardar gasto'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) onSave(); }}>
        <Campo id="g-concepto" label="Concepto"><input id="g-concepto" className="fm-input" value={form.concepto} onChange={set('concepto')} placeholder="Ej: Supermercado" /></Campo>
        <div className="grid grid-cols-2 gap-3">
          <Campo id="g-importe" label="Importe (€)"><input id="g-importe" className={`fm-input${form.registro ? ' opacity-60 cursor-not-allowed' : ''}`} type="number" step="0.01" min="0" inputMode="decimal" value={form.importe} onChange={set('importe')} placeholder="0,00"
            readOnly={!!form.registro} aria-describedby={form.registro ? 'g-importe-registro' : undefined} /></Campo>
          <Campo id="g-fecha" label="Fecha" ayuda={AYUDA_FECHA}><input id="g-fecha" className="fm-input" type="date" value={form.fecha} onChange={set('fecha')} /></Campo>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Campo id="g-cat" label="Categoría">
            <select id="g-cat" className="fm-input" value={form.categoria} onChange={set('categoria')}>
              <option value="">Sin categoría</option>
              <OpcionesCategoria categorias={categorias} valor={form.categoria} />
            </select>
          </Campo>
          <Campo id="g-banco" label="Cuenta">
            <select id="g-banco" className="fm-input" value={form.banco} onChange={set('banco')}>
              <option value="">Sin cuenta</option>
              {bancos.map(b => <option key={b.nombre} value={b.nombre}>{b.nombre}</option>)}
            </select>
          </Campo>
        </div>
        <Campo id="g-coment" label="Comentario"><input id="g-coment" className="fm-input" value={form.comentario} onChange={set('comentario')} placeholder="Opcional" /></Campo>
        {enlaceHogar && (
          <Campo id="g-enlace" label="Hogar">
            <select id="g-enlace" className="fm-input" value={form.enlace ?? ''} onChange={set('enlace')} aria-describedby="g-enlace-ayuda">
              <option value="">No es del Hogar</option>
              <option value="aportacion">Aportación al Hogar</option>
              <option value="pagado_por_mi">Pagado por mí para el Hogar</option>
            </select>
            <p id="g-enlace-ayuda" className="text-[12px] mt-1" style={{ color: 'var(--text-muted)' }}>
              {form.enlace === 'aportacion' ? 'Aparece en el Hogar como tu aportación. Si lo cambias o lo borras, cambia allí también.'
                : form.enlace === 'pagado_por_mi' ? 'Aparece en el Hogar como gasto y como tu aportación, sin tocar sus cuentas.'
                : 'Si es dinero para la casa, apúntalo aquí una vez y aparece solo en el Hogar.'}
            </p>
          </Campo>
        )}
        {pagadoPorMi && catsHogar && (
          <Campo id="g-cat-hogar" label="Categoría en el Hogar"
            ayuda={faltaEnHogar ? `El Hogar no tiene «${form.categoria}»: elige una del Hogar.` : undefined}>
            <select id="g-cat-hogar" className="fm-input" value={form.categoria_hogar ?? ''} onChange={set('categoria_hogar')} aria-invalid={faltaEnHogar && !form.categoria_hogar}>
              <option value="">{form.categoria && !faltaEnHogar ? `La misma (${form.categoria})` : 'Sin categoría'}</option>
              {catsHogar.map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </Campo>
        )}
        {form.registro && (
          <p id="g-importe-registro" className="text-[13px] flex items-center gap-2 flex-wrap" style={{ color: 'var(--text-muted)' }}>
            <RegistroBadge tipo={form.registro.tipo} />
            <span>El importe viene del registro de {REGISTRO_LABEL[form.registro.tipo].toLowerCase()}; cámbialo en{' '}
              <Link href={form.registro.href} className="font-medium underline" style={{ color: 'var(--accent-mode)' }}>Suministros</Link>.</span>
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function IngresoFormModal({ form, setForm, conFecha, cuentas, onClose, onSave, saving, children, conDia }: {
  form: IngresoForm; setForm: (f: IngresoForm) => void; conFecha: boolean;
  /** La cuenta donde se cobra */
  cuentas?: Opcion[];
  onClose: () => void; onSave: () => void; saving: boolean;
  /** Campos extra al final (p. ej. marcar la nómina desde la cuenta) */
  children?: ReactNode;
  /** Previsto: en vez de la fecha, el día del mes en que se cobra (se guarda en `fecha`) */
  conDia?: boolean;
}) {
  const set = (k: keyof IngresoForm) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const valido = form.concepto.trim() && form.importe !== '';
  return (
    <Modal title={form.id ? 'Editar ingreso' : 'Nuevo ingreso'} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={onSave} disabled={saving || !valido}>{saving ? 'Guardando…' : 'Guardar ingreso'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) onSave(); }}>
        <Campo id="i-concepto" label="Concepto"><input id="i-concepto" className="fm-input" value={form.concepto} onChange={set('concepto')} placeholder="Ej: Nómina" /></Campo>
        <div className={conFecha || conDia ? 'grid grid-cols-2 gap-3' : ''}>
          <Campo id="i-importe" label="Importe (€)"><input id="i-importe" className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={form.importe} onChange={set('importe')} placeholder="0,00" /></Campo>
          {conFecha && <Campo id="i-fecha" label="Fecha" ayuda={AYUDA_FECHA}><input id="i-fecha" className="fm-input" type="date" value={form.fecha} onChange={set('fecha')} /></Campo>}
          {conDia && <Campo id="i-dia" label="Fecha (día del mes)"><input id="i-dia" className="fm-input" type="number" min="1" max="31" inputMode="numeric" value={form.fecha} onChange={set('fecha')} placeholder="Ej: 28" /></Campo>}
        </div>
        {cuentas && (
          <Campo id="i-cuenta" label="Cuenta">
            <select id="i-cuenta" className="fm-input" value={form.banco ?? ''} onChange={set('banco')}>
              <option value="">Sin cuenta</option>
              {cuentas.map(c => <option key={c.nombre} value={c.nombre}>{c.nombre}</option>)}
            </select>
          </Campo>
        )}
        <Campo id="i-coment" label="Comentario"><input id="i-coment" className="fm-input" value={form.comentario} onChange={set('comentario')} placeholder="Opcional" /></Campo>
        {children}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// ── Crear mes ───────────────────────────────────────────────────────────────
/** El mes nace vacío, o con lo del Plan como pendiente; se llena importando los extractos o apuntando a mano */
export function NuevoMesModal({ meses, onClose, onSubmit }: {
  meses: { anio: number; mes: number }[];
  onClose: () => void;
  onSubmit: (d: { mes: number; anio: number; previsto: boolean }) => Promise<string | null>;
}) {
  const now = new Date();
  const anioActual = now.getFullYear();
  const mesActual = now.getMonth() + 1;

  const [anio, setAnio] = useState(anioActual);
  const [mes, setMes] = useState(mesActual);
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState('');
  const [previsto, setPrevisto] = useState(false);

  const existe = meses.some(m => m.anio === anio && m.mes === mes);
  // Cualquier mes: diez años atrás y cinco adelante, más los años que ya tengan meses
  const rango = Array.from({ length: 16 }, (_, i) => anioActual - 10 + i);
  const anios = [...new Set([...meses.map(m => m.anio), ...rango])].sort((a, b) => b - a);

  async function enviar() {
    setCreando(true); setError('');
    const err = await onSubmit({ mes, anio, previsto });
    if (err) { setError(err); setCreando(false); }
  }

  return (
    <Modal title="Nuevo mes" onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={enviar} disabled={creando || existe}>{creando ? 'Creando…' : 'Crear mes'}</Button>
      </>}>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label htmlFor="nm-mes" className="fm-label">Mes</label>
          <select id="nm-mes" className="fm-input" value={mes} onChange={e => setMes(Number(e.target.value))}>
            {MESES_NOMBRES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="nm-anio" className="fm-label">Año</label>
          <select id="nm-anio" className="fm-input" value={anio} onChange={e => setAnio(Number(e.target.value))}>
            {anios.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
      </div>
      {existe ? (
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Este mes ya está creado.</p>
      ) : (
        <>
          <label className="flex items-start gap-2.5 text-sm cursor-pointer mb-2">
            <input type="checkbox" className="mt-0.5" checked={previsto} onChange={e => setPrevisto(e.target.checked)} />
            <span>
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Rellenar con el Previsto</span>
              <span className="block" style={{ color: 'var(--text-muted)' }}>
                Lo que toca este mes en el Plan entra como pendiente. Al importar el extracto, cada movimiento del banco completa su línea.
              </span>
            </span>
          </label>
          {!previsto && (
            <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
              El mes empieza vacío. Llénalo importando los extractos de tus cuentas o apuntando a mano.
            </p>
          )}
        </>
      )}
      {error && <p className="mt-3 text-sm font-medium text-money-out" role="alert">{error}</p>}
    </Modal>
  );
}
