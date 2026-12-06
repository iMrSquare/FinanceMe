'use client';
import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import type { Mes, Gasto, Ingreso, Categoria, HuchaMovimiento } from '@/lib/db';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { useToast } from '@/components/ui/Feedback';
import MesView, {
  SinMeses, GastoFormModal, IngresoFormModal, NuevoMesModal,
  gastoVacio, gastoAForm, ingresoVacio, ingresoAForm,
  type GastoForm, type IngresoForm, type MesGastoRow, type MesIngresoRow,
} from '@/components/mes/MesView';
import {
  MovimientoFormModal, movimientoVacio, movimientoAForm, totalesAhorro,
  type HuchaOpcion, type MesMovimientoRow, type MovimientoForm,
} from '@/components/mes/HuchasMes';
import { CierreAviso, CierreModal, useCierreDesdeMenu, esCierreDelMenu, type CierreInfo } from '@/components/mes/CierreMes';
import ImportarExtracto from '@/components/mes/ImportarExtracto';
import { formatEUR } from '@/lib/format';

interface Props {
  mesObj: Mes | null;
  mesExists: boolean;
  gastos: Gasto[];
  ingresos: Ingreso[];
  movimientos: HuchaMovimiento[];
  huchas: HuchaOpcion[];
  categoriasGasto: Categoria[];
  categoriasBanco: Categoria[];
  meses: Mes[];
  nombre: string;
  canEdit?: boolean;
  /** Lo que se dejó en cuenta al cerrar el mes anterior */
  saldoAnterior: number;
  /** Al bloquear este mes se pregunta qué hacer con lo que queda */
  cierreAplica: boolean;
  /** Mes anterior bloqueado sin decidir qué hacer con lo que quedó */
  cierrePendiente: CierreInfo | null;
}

const INFO = 'Aquí se apuntan los gastos e ingresos de la casa en el mes, y lo que apartas en tus huchas o sacas de ellas: el ahorro no cuenta como gasto. Al crearlo se puede importar el Presupuesto. Marca el check de cada gasto cuando ya haya venido. El candado bloquea el mes; los meses pasados se bloquean solos. Para eliminar un mes, desbloquéalo antes: se pide tu contraseña.';
const plural = (n: number, s: string) => `${n} ${s}${n !== 1 ? 's' : ''}`;

const aGastoRow = (g: Gasto): MesGastoRow => ({ id: g.id, concepto: g.gasto, comentario: g.comentario, fecha: g.fecha, importe: g.importe, categoria: g.categoria, banco: g.banco, cobrado: g.cobrado,
  registro_tipo: g.registro_tipo, registro_vinculado: g.registro_id != null, importe_previsto: g.importe_previsto });
const aIngresoRow = (i: Ingreso): MesIngresoRow => ({ id: i.id, concepto: i.inquilino, comentario: i.comentario, importe: i.aportacion });

export default function HogarMesPageClient({
  mesObj, mesExists, gastos: initGastos, ingresos: initIngresos, movimientos: initMovs, huchas: initHuchas, categoriasGasto, categoriasBanco, meses, nombre, canEdit = true,
  saldoAnterior, cierreAplica, cierrePendiente,
}: Props) {
  const router = useRouter();
  const toast = useToast();
  const [gastos, setGastos] = useState<Gasto[]>(initGastos);
  const [ingresos, setIngresos] = useState<Ingreso[]>(initIngresos);
  const [bloqueado, setBloqueado] = useState(!!mesObj?.bloqueado);
  const [togglingBloqueo, setTogglingBloqueo] = useState(false);
  const [gastoForm, setGastoForm] = useState<GastoForm | null>(null);
  const [ingresoForm, setIngresoForm] = useState<IngresoForm | null>(null);
  const [movimientos, setMovimientos] = useState<HuchaMovimiento[]>(initMovs);
  const [huchas, setHuchas] = useState<HuchaOpcion[]>(initHuchas);
  const [movForm, setMovForm] = useState<MovimientoForm | null>(null);
  const [nuevoMes, setNuevoMes] = useState(false);
  const [resumenFijos, setResumenFijos] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<{ msg: string; fn: () => Promise<void> } | null>(null);
  const [cierre, setCierre] = useState<CierreInfo | null>(null);
  useCierreDesdeMenu('hogar', canEdit ? cierrePendiente : null, setCierre);
  const [importar, setImportar] = useState(false);

  /* eslint-disable react-hooks/set-state-in-effect -- sincroniza con los datos del servidor tras router.refresh() */
  useEffect(() => { setGastos(initGastos); }, [initGastos]);
  useEffect(() => { setIngresos(initIngresos); }, [initIngresos]);
  useEffect(() => { setMovimientos(initMovs); }, [initMovs]);
  useEffect(() => { setHuchas(initHuchas); }, [initHuchas]);
  useEffect(() => { setBloqueado(!!mesObj?.bloqueado); }, [mesObj?.bloqueado]);
  /* eslint-enable react-hooks/set-state-in-effect */

  function abrirNuevoMes() {
    setNuevoMes(true);
    Promise.all([
      fetch('/api/fijos?tipo=gasto').then(r => r.json()),
      fetch('/api/fijos?tipo=ingreso').then(r => r.json()),
    ]).then(([g, i]) => {
      const ng = Array.isArray(g) ? g.length : 0;
      const ni = Array.isArray(i) ? i.length : 0;
      setResumenFijos(ng || ni ? `${plural(ng, 'gasto fijo')} · ${plural(ni, 'ingreso fijo')}` : '');
    }).catch(() => setResumenFijos(''));
  }

  async function crearMes(d: { mes: number; anio: number; importarFijos: boolean; sobrescribir: boolean }) {
    const res = await fetch('/api/meses', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return data.error ?? 'No se pudo crear el mes';
    setNuevoMes(false);
    toast(d.sobrescribir ? 'Mes sobrescrito con el Presupuesto' : 'Mes creado');
    router.push(`/hogar/mes/${data.anio}/${data.mes}`);
    router.refresh();
    return null;
  }

  const modalNuevoMes = nuevoMes && (
    <NuevoMesModal meses={meses} resumenFijos={resumenFijos} presupuestoHref="/hogar/presupuesto" onClose={() => setNuevoMes(false)} onSubmit={crearMes} />
  );

  if (!mesExists || !mesObj) {
    return (
      <SinMeses canEdit={canEdit} texto="Crea el primer mes para empezar a registrar los gastos e ingresos de la casa." onCrear={abrirNuevoMes}>
        {modalNuevoMes}
      </SinMeses>
    );
  }
  const mesId = mesObj.id;

  // Lo que queda en cuenta este mes, contando lo que vino del anterior
  const quedaMes = () => saldoAnterior + ingresos.reduce((s, i) => s + (i.aportacion || 0), 0)
    - gastos.reduce((s, g) => s + (g.importe || 0), 0) - totalesAhorro(movimientos).neto;

  async function toggleBloqueo() {
    const next = !bloqueado;
    // Al bloquear, si queda algo en cuenta, se decide antes qué hacer con ello
    const queda = Math.round(quedaMes() * 100) / 100;
    if (next && cierreAplica && Math.abs(queda) >= 0.005) {
      setCierre({ mes_id: mesId, mes: mesObj!.mes, anio: mesObj!.anio, queda });
      return;
    }
    setTogglingBloqueo(true);
    await fetch(`/api/meses/${mesId}/bloqueo`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ bloqueado: next }) });
    setBloqueado(next);
    setTogglingBloqueo(false);
    toast(next ? 'Mes bloqueado' : 'Mes desbloqueado');
    router.refresh();
  }

  async function guardarGasto() {
    if (!gastoForm) return;
    setSaving(true);
    const body = {
      mes_id: mesId, gasto: gastoForm.concepto.trim(), fecha: gastoForm.fecha || null, categoria: gastoForm.categoria || null,
      banco: gastoForm.banco || null, importe: Number(gastoForm.importe) || 0, comentario: gastoForm.comentario || null,
    };
    const res = await fetch(gastoForm.id ? `/api/gastos/${gastoForm.id}` : '/api/gastos', {
      method: gastoForm.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    setSaving(false);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar el gasto', 'error'); return; }
    if (gastoForm.id) setGastos(prev => prev.map(g => g.id === gastoForm.id ? { ...g, ...body } : g));
    else { const { id } = await res.json(); setGastos(prev => [...prev, { id, ...body } as Gasto]); }
    setGastoForm(null);
    toast('Gasto guardado');
    router.refresh();
  }

  async function guardarIngreso() {
    if (!ingresoForm) return;
    setSaving(true);
    const body = { mes_id: mesId, inquilino: ingresoForm.concepto.trim(), aportacion: Number(ingresoForm.importe) || 0, comentario: ingresoForm.comentario || null };
    const res = await fetch(ingresoForm.id ? `/api/ingresos/${ingresoForm.id}` : '/api/ingresos', {
      method: ingresoForm.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    setSaving(false);
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar el ingreso', 'error'); return; }
    if (ingresoForm.id) setIngresos(prev => prev.map(i => i.id === ingresoForm.id ? { ...i, ...body } : i));
    else { const { id } = await res.json(); setIngresos(prev => [...prev, { id, ...body } as Ingreso]); }
    setIngresoForm(null);
    toast('Ingreso guardado');
    router.refresh();
  }

  // Check «ya ha venido»: se marca al instante y se revierte si el servidor lo rechaza
  async function toggleCobrado(g: MesGastoRow) {
    const cobrado = g.cobrado ? 0 : 1;
    setGastos(prev => prev.map(x => x.id === g.id ? { ...x, cobrado } : x));
    const res = await fetch(`/api/gastos/${g.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cobrado: !!cobrado }) }).catch(() => null);
    if (!res?.ok) {
      setGastos(prev => prev.map(x => x.id === g.id ? { ...x, cobrado: cobrado ? 0 : 1 } : x));
      toast((await res?.json().catch(() => ({})))?.error ?? 'No se pudo guardar', 'error');
    }
  }

  // Segundo paso del borrado del mes (tras el aviso): el servidor valida la contraseña
  async function eliminarMes(password: string): Promise<string | null> {
    const res = await fetch(`/api/meses/${mesObj?.id}`, { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) }).catch(() => null);
    if (!res?.ok) return (await res?.json().catch(() => ({})))?.error ?? 'No se pudo eliminar el mes';
    toast('Mes eliminado');
    router.replace('/hogar/mes');
    router.refresh();
    return null;
  }

  // ── Huchas: aportaciones y retiradas ─────────────────────────────────────
  const recargarHuchas = () => fetch('/api/huchas').then(r => r.json())
    .then((d: HuchaOpcion[]) => Array.isArray(d) && setHuchas(d.map(h => ({ id: h.id, nombre: h.nombre, emoji: h.emoji, saldo: h.saldo })))).catch(() => {});

  function abrirMovimiento(tipo: 'aportar' | 'retirar') {
    // Retirar con déficit: propone justo lo que falta para cubrirlo
    const queda = quedaMes();
    setMovForm(movimientoVacio(tipo, huchas, { mes: mesObj!.mes, anio: mesObj!.anio }, tipo === 'retirar' && queda < 0 ? -queda : undefined));
  }

  async function guardarMovimiento() {
    if (!movForm) return;
    setSaving(true);
    const body = { mes_id: mesId, hucha_id: Number(movForm.hucha_id), tipo: movForm.tipo, importe: Number(movForm.importe),
      fecha: movForm.fecha || null, comentario: movForm.comentario || null };
    const res = await fetch(movForm.id ? `/api/huchas/movimientos/${movForm.id}` : '/api/huchas/movimientos', {
      method: movForm.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    setSaving(false);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(data.error ?? 'No se pudo guardar', 'error'); return; }
    setMovimientos(prev => movForm.id ? prev.map(m => m.id === movForm.id ? data : m) : [...prev, data]);
    setMovForm(null);
    toast(movForm.tipo === 'retirar' ? `Retirada de ${formatEUR(Number(movForm.importe))} guardada` : `Aportación de ${formatEUR(Number(movForm.importe))} guardada`);
    recargarHuchas();
    router.refresh();
  }

  // Check «hecha»: se marca al instante y se revierte si el servidor lo rechaza
  async function toggleHecho(m: MesMovimientoRow) {
    const hecho = m.hecho ? 0 : 1;
    setMovimientos(prev => prev.map(x => x.id === m.id ? { ...x, hecho } : x));
    const res = await fetch(`/api/huchas/movimientos/${m.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hecho: !!hecho }) }).catch(() => null);
    if (!res?.ok) {
      setMovimientos(prev => prev.map(x => x.id === m.id ? { ...x, hecho: m.hecho } : x));
      toast((await res?.json().catch(() => ({})))?.error ?? 'No se pudo guardar', 'error');
      return;
    }
    recargarHuchas();
    router.refresh();
  }

  const borrarMovimiento = (m: MesMovimientoRow) => setConfirm({
    msg: `¿Eliminar la ${m.importe < 0 ? 'retirada' : 'aportación'} de ${formatEUR(Math.abs(m.importe))} ${m.importe < 0 ? 'de' : 'a'} «${m.hucha_nombre}»?`,
    fn: async () => {
      const res = await fetch(`/api/huchas/movimientos/${m.id}`, { method: 'DELETE' });
      if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo eliminar', 'error'); return; }
      setMovimientos(prev => prev.filter(x => x.id !== m.id));
      toast('Movimiento eliminado');
      recargarHuchas();
      router.refresh();
    },
  });

  const borrarGasto = (g: MesGastoRow) => setConfirm({ msg: `¿Eliminar «${g.concepto}»?`, fn: async () => {
    await fetch(`/api/gastos/${g.id}`, { method: 'DELETE' });
    setGastos(prev => prev.filter(x => x.id !== g.id));
    toast('Gasto eliminado');
  }});
  const borrarIngreso = (i: MesIngresoRow) => setConfirm({ msg: `¿Eliminar «${i.concepto}»?`, fn: async () => {
    await fetch(`/api/ingresos/${i.id}`, { method: 'DELETE' });
    setIngresos(prev => prev.filter(x => x.id !== i.id));
    toast('Ingreso eliminado');
  }});

  return (
    <>
      <MesView
        scope="hogar"
        titulo={nombre}
        info={INFO}
        bloqueado={bloqueado}
        canEdit={canEdit}
        togglingBloqueo={togglingBloqueo}
        onToggleBloqueo={toggleBloqueo}
        meses={meses.map(m => ({ value: `${m.anio}/${m.mes}`, label: m.nombre }))}
        mesActual={`${mesObj.anio}/${mesObj.mes}`}
        onSelectMes={v => router.push(`/hogar/mes/${v}`)}
        onNuevoMes={abrirNuevoMes}
        gastos={gastos.map(aGastoRow)}
        ingresos={ingresos.map(aIngresoRow)}
        categorias={categoriasGasto}
        bancos={categoriasBanco}
        onAddGasto={() => setGastoForm(gastoVacio())}
        onEditGasto={g => setGastoForm(gastoAForm(g))}
        onToggleCobrado={toggleCobrado}
        onEliminarMes={eliminarMes}
        onDeleteGasto={borrarGasto}
        onAddIngreso={() => setIngresoForm(ingresoVacio())}
        onEditIngreso={i => setIngresoForm(ingresoAForm(i))}
        onDeleteIngreso={borrarIngreso}
        huchas={{
          movimientos, hayHuchas: huchas.length > 0,
          onAportar: () => abrirMovimiento('aportar'), onRetirar: () => abrirMovimiento('retirar'),
          onEdit: m => setMovForm(movimientoAForm(m)), onDelete: borrarMovimiento, onToggleHecho: toggleHecho,
          saldoAnterior,
        }}
        onImportar={() => setImportar(true)}
        aviso={canEdit && cierrePendiente ? (
          // En escritorio ya lo avisa la tarjeta del menú lateral
          <div className={esCierreDelMenu(cierrePendiente) ? 'lg:hidden' : undefined}><CierreAviso cierre={cierrePendiente} onDecidir={() => setCierre(cierrePendiente)} /></div>
        ) : undefined}
      />
      {cierre && <CierreModal cierre={cierre} huchas={huchas} onClose={() => setCierre(null)}
        onDone={msg => { setCierre(null); if (cierre.mes_id === mesId) setBloqueado(true); toast(msg); recargarHuchas(); router.refresh(); }} />}
      {importar && <ImportarExtracto url={`/api/meses/${mesId}/importar`} mes={mesObj.mes} anio={mesObj.anio} onClose={() => setImportar(false)}
        onDone={msg => { setImportar(false); toast(msg); recargarHuchas(); router.refresh(); }} />}
      {movForm && <MovimientoFormModal form={movForm} setForm={setMovForm} huchas={huchas} onClose={() => setMovForm(null)} onSave={guardarMovimiento} saving={saving} />}
      {gastoForm && <GastoFormModal form={gastoForm} setForm={setGastoForm} categorias={categoriasGasto} bancos={categoriasBanco} onClose={() => setGastoForm(null)} onSave={guardarGasto} saving={saving} />}
      {ingresoForm && <IngresoFormModal form={ingresoForm} setForm={setIngresoForm} conFecha={false} onClose={() => setIngresoForm(null)} onSave={guardarIngreso} saving={saving} />}
      {modalNuevoMes}
      {confirm && <ConfirmDialog message={confirm.msg} onConfirm={async () => { await confirm.fn(); setConfirm(null); }} onCancel={() => setConfirm(null)} />}
    </>
  );
}
