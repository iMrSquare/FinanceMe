'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight, Minus, Plus } from 'lucide-react';
import { Chart, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Filler } from 'chart.js';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PencilIcon, UploadIcon } from '@/components/icons';
import ImportarExtracto from './ImportarExtracto';
import Button from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import Section from '@/components/ui/Section';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import { GastoFormModal, IngresoFormModal, gastoVacio, ingresoVacio, type GastoForm, type IngresoForm, type Opcion } from '@/components/mes/MesView';
import { formatEUR, formatFechaCorta } from '@/lib/format';
import {
  ModalCuenta, ModalTransferencia, TIPO_LABEL, cuentaAForm, guardarCuenta, guardarTransferencia, transfVacia, enviar, hoyIso, useGuardando,
  type Ambito, type Cuenta, type FormCuenta, type FormTransf,
} from './comunes';

Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Filler);

type TipoMov = 'gasto' | 'ingreso' | 'transferencia' | 'hucha';
interface Mov {
  clave: string; tipo: TipoMov; id: number; fecha: string; conFecha: boolean; anio: number; mes: number;
  concepto: string; categoria: string | null; contraparte: string | null; importe: number; realizado: boolean; saldo: number; comentario: string | null;
}
interface Detalle {
  cuenta: Cuenta; movimientos: Mov[]; meses: { anio: number; mes: number; bloqueado: number }[];
  /** Cobros de nómina que marcan el inicio de mes: mes natural (YYYY-MM) → fecha */
  cortes?: Record<string, string>;
}
type Periodo = 'mes' | '3m' | '12m' | 'todo';
const PERIODOS: { id: Periodo; label: string }[] = [
  { id: 'mes', label: 'Este mes' }, { id: '3m', label: 'Últimos 3 meses' }, { id: '12m', label: 'Últimos 12 meses' }, { id: 'todo', label: 'Todo' },
];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const TIPO_MOV: Record<TipoMov, string> = { gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transferencia', hucha: 'Hucha' };

/** Primer día del periodo (YYYY-MM-DD) o null para todo */
function inicioPeriodo(p: Periodo): string | null {
  if (p === 'todo') return null;
  const d = new Date();
  const atras = p === 'mes' ? 0 : p === '3m' ? 2 : 11;
  const ini = new Date(d.getFullYear(), d.getMonth() - atras, 1);
  return `${ini.getFullYear()}-${String(ini.getMonth() + 1).padStart(2, '0')}-01`;
}

function GraficaSaldo({ puntos, color }: { puntos: { fecha: string; saldo: number }[]; color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const chart = useRef<Chart | null>(null);
  useEffect(() => {
    if (puntos.length < 2) return;
    const hoy = hoyIso();
    function build() {
      const cs = getComputedStyle(document.documentElement);
      const v = (k: string) => cs.getPropertyValue(k).trim();
      const [grid, tick] = [v('--divider'), v('--text-muted')];
      chart.current?.destroy();
      if (!ref.current) return;
      chart.current = new Chart(ref.current, {
        type: 'line',
        data: {
          labels: puntos.map(p => formatFechaCorta(p.fecha)),
          datasets: [{
            label: 'Saldo', data: puntos.map(p => p.saldo), borderColor: color, backgroundColor: `${color}22`, fill: true,
            tension: 0.25, pointRadius: 0, pointHoverRadius: 4, borderWidth: 2, stepped: false,
            // Lo que aún está pendiente, en discontinua
            segment: { borderDash: ctx => (puntos[ctx.p1DataIndex]?.fecha > hoy ? [5, 4] : undefined) },
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => ` Saldo: ${formatEUR(ctx.parsed.y as number)}` } } },
          scales: {
            x: { grid: { display: false }, ticks: { color: tick, maxTicksLimit: 8, autoSkip: true } },
            y: { grid: { color: grid }, border: { display: false }, ticks: { color: tick, callback: val => `${Number(val).toLocaleString('es-ES', { maximumFractionDigits: 0 })} €` } },
          },
        },
      });
    }
    build();
    const obs = new MutationObserver(build);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    return () => { obs.disconnect(); chart.current?.destroy(); };
  }, [puntos, color]);
  if (puntos.length < 2) return <p className="px-5 py-8 text-center text-sm" style={{ color: 'var(--text-muted)' }}>La gráfica aparece cuando hay movimientos en el periodo.</p>;
  const ultimo = puntos[puntos.length - 1];
  return (
    <div className="px-3 sm:px-5 py-4" style={{ height: 260 }}>
      <canvas ref={ref} role="img" aria-label={`Evolución del saldo del ${formatFechaCorta(puntos[0].fecha)} al ${formatFechaCorta(ultimo.fecha)}: de ${formatEUR(puntos[0].saldo)} a ${formatEUR(ultimo.saldo)}`} />
    </div>
  );
}

export default function CuentaDetalle({ id, scope = 'personal', canEdit = true }: { id: number; scope?: Ambito; canEdit?: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const [datos, setDatos] = useState<Detalle | null>(null);
  const [noExiste, setNoExiste] = useState(false);
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [categorias, setCategorias] = useState<Opcion[]>([]);
  const [periodo, setPeriodo] = useState<Periodo>('3m');
  const [formCuenta, setFormCuenta] = useState<FormCuenta | null>(null);
  const [formTransf, setFormTransf] = useState<FormTransf | null>(null);
  const [formGasto, setFormGasto] = useState<GastoForm | null>(null);
  const [formIngreso, setFormIngreso] = useState<IngresoForm | null>(null);
  const [importar, setImportar] = useState(false);
  const [confirm, setConfirm] = useState<{ msg: string; detail?: string; label?: string; fn: () => void } | null>(null);
  const { saving, conGuardando } = useGuardando();

  const cargar = useCallback(() => Promise.all([
    fetch(`/api/${scope}/cuentas/${id}`).then(async r => { if (r.status === 404) { setNoExiste(true); return; } const d = await r.json(); if (d?.cuenta) setDatos(d); }),
    fetch(`/api/${scope}/bancos`).then(r => r.json()).then(d => Array.isArray(d) && setCuentas(d)),
    // Apuntar gastos e ingresos desde la cuenta solo en Personal (en Hogar se apuntan en el Mes)
    scope === 'personal' ? fetch('/api/personal/categorias').then(r => r.json()).then(d => Array.isArray(d) && setCategorias(d)) : null,
  ]).catch(() => {}), [id, scope]);
  useEffect(() => { cargar(); }, [cargar]);

  const desde = inicioPeriodo(periodo);
  const enPeriodo = useMemo(() => (datos?.movimientos ?? []).filter(m => !desde || m.fecha >= desde), [datos, desde]);
  const puntos = useMemo(() => {
    if (!datos) return [];
    // Saldo al empezar el periodo y, después, el de cada día con movimientos
    const antes = (datos.movimientos ?? []).filter(m => desde && m.fecha < desde);
    const inicial = antes.length ? antes[antes.length - 1].saldo : datos.cuenta.saldo_inicial;
    const porDia = new Map<string, number>();
    for (const m of enPeriodo) porDia.set(m.fecha, m.saldo);
    const ini = desde && (!datos.cuenta.fecha_saldo || desde > datos.cuenta.fecha_saldo) ? desde : datos.cuenta.fecha_saldo ?? enPeriodo[0]?.fecha;
    const lista = [...porDia.entries()].map(([fecha, saldo]) => ({ fecha, saldo }));
    return ini && (!lista.length || lista[0].fecha > ini) ? [{ fecha: ini, saldo: inicial }, ...lista] : lista;
  }, [datos, enPeriodo, desde]);

  if (noExiste) {
    return (
      <div>
        <PageHeader title="Cuenta no encontrada" />
        <section className="fm-card"><EmptyState title="Esta cuenta no existe" action={<Button href={`/${scope}/cuentas`}>Ver tus cuentas</Button>} /></section>
      </div>
    );
  }
  if (!datos) return <SkeletonRows rows={6} />;
  const { cuenta } = datos;
  const entradas = enPeriodo.filter(m => m.importe > 0).reduce((s, m) => s + m.importe, 0);
  const salidas = enPeriodo.filter(m => m.importe < 0).reduce((s, m) => s - m.importe, 0);
  const pendiente = (cuenta.saldo_proyectado ?? 0) - (cuenta.saldo_actual ?? 0);

  /** El mes de la fecha tiene que existir y estar abierto */
  function mesPara(fecha: string): { anio: number; mes: number } | string {
    const [anio, mes] = fecha.split('-').map(Number);
    const m = datos!.meses.find(x => x.anio === anio && x.mes === mes);
    if (!m) return `Aún no has creado el mes de ${MESES[mes - 1]} de ${anio}: créalo en el Mes.`;
    if (m.bloqueado) return `${MESES[mes - 1][0].toUpperCase()}${MESES[mes - 1].slice(1)} de ${anio} está bloqueado.`;
    return { anio, mes };
  }
  async function onGuardarGasto() {
    if (!formGasto) return;
    if (!formGasto.fecha) { toast('Pon la fecha del gasto', 'error'); return; }
    const m = mesPara(formGasto.fecha);
    if (typeof m === 'string') { toast(m, 'error'); return; }
    const res = await conGuardando(() => enviar('/api/personal/mes/gastos', 'POST', {
      ...m, concepto: formGasto.concepto.trim(), importe: Number(formGasto.importe) || 0, categoria: formGasto.categoria || null,
      banco: formGasto.banco || null, fecha: formGasto.fecha, comentario: formGasto.comentario || null,
    }));
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar el gasto', 'error'); return; }
    toast('Gasto guardado'); setFormGasto(null); cargar();
  }
  async function onGuardarIngreso() {
    if (!formIngreso) return;
    if (!formIngreso.fecha) { toast('Pon la fecha del ingreso', 'error'); return; }
    const m = mesPara(formIngreso.fecha);
    if (typeof m === 'string') { toast(m, 'error'); return; }
    const res = await conGuardando(() => enviar('/api/personal/mes/ingresos', 'POST', {
      ...m, concepto: formIngreso.concepto.trim(), importe: Number(formIngreso.importe) || 0, fecha: formIngreso.fecha,
      comentario: formIngreso.comentario || null, banco: formIngreso.banco || null,
    }));
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar el ingreso', 'error'); return; }
    toast('Ingreso guardado'); setFormIngreso(null); cargar();
  }
  async function onGuardarTransf() {
    if (!formTransf) return;
    const err = await conGuardando(() => guardarTransferencia(formTransf, scope));
    if (err) { toast(err, 'error'); return; }
    toast('Transferencia guardada'); setFormTransf(null); cargar();
  }
  async function editarTransf(tid: number) {
    const t = await fetch(`/api/${scope}/transferencias/${tid}`).then(r => r.json()).catch(() => null);
    if (!t?.id) { toast('No se encontró la transferencia', 'error'); return; }
    setFormTransf({ id: t.id, fecha: t.fecha, origen_id: String(t.origen_id), destino_id: String(t.destino_id), importe: String(t.importe), concepto: t.concepto ?? '', comentario: t.comentario ?? '' });
  }
  function borrarTransf(tid: number) {
    setConfirm({ msg: '¿Eliminar esta transferencia?', detail: 'Cambia el saldo de las dos cuentas.', fn: async () => {
      setConfirm(null);
      const res = await enviar(`/api/${scope}/transferencias/${tid}`, 'DELETE');
      if (!res.ok) { toast('No se pudo eliminar', 'error'); return; }
      toast('Transferencia eliminada'); setFormTransf(null); cargar();
    } });
  }
  async function onGuardarCuenta() {
    if (!formCuenta) return;
    const err = await conGuardando(() => guardarCuenta(formCuenta, scope));
    if (err) { toast(err, 'error'); return; }
    toast('Cuenta guardada'); setFormCuenta(null); cargar();
  }
  function borrarCuenta() {
    setConfirm({
      msg: `¿Eliminar la cuenta «${cuenta.nombre}»?`,
      detail: 'Se borran sus transferencias. Los gastos e ingresos se quedan en el Mes con su nombre, pero dejan de estar en una cuenta.',
      fn: async () => {
        setConfirm(null);
        const res = await enviar(`/api/${scope}/bancos/${cuenta.id}`, 'DELETE');
        if (!res.ok) { toast('No se pudo eliminar', 'error'); return; }
        toast('Cuenta eliminada'); router.push(`/${scope}/cuentas`);
      },
    });
  }

  const enlace = (m: Mov) => (m.tipo === 'hucha' ? `/${scope}/modulos/huchas` : `/${scope}/mes/${m.anio}/${m.mes}`);
  /** La nómina marca el inicio del mes siguiente (solo Personal: en Hogar los ingresos no llevan fecha) */
  const esNomina = (m: Mov) => m.tipo === 'ingreso' && m.conFecha && datos?.cortes?.[m.fecha.slice(0, 7)] === m.fecha.slice(0, 10);
  const puedeNomina = (m: Mov) => scope === 'personal' && canEdit && m.tipo === 'ingreso' && m.conFecha && m.importe > 0;
  const mesSiguiente = (f: string) => { const mm = Number(f.slice(5, 7)); return MESES[mm % 12]; };

  async function nomina(m: Mov) {
    const enviarNomina = (paso: string) => fetch('/api/personal/nomina', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ingreso_id: m.id, paso }) })
      .then(async r => ({ ok: r.ok, d: await r.json().catch(() => ({})) }));
    if (esNomina(m)) {
      setConfirm({
        msg: `¿Dejar de usar «${m.concepto}» como inicio de mes?`,
        detail: `${mesSiguiente(m.fecha).replace(/^./, c => c.toUpperCase())} volverá a empezar el día 1 al importar extractos. Lo que ya pasó a ${mesSiguiente(m.fecha)} se queda allí.`,
        label: 'Quitar', fn: async () => {
          setConfirm(null);
          const r = await enviarNomina('quitar');
          if (!r.ok) { toast(r.d.error ?? 'No se pudo quitar', 'error'); return; }
          toast('Ya no es la nómina'); cargar();
        },
      });
      return;
    }
    const r = await enviarNomina('plan');
    if (!r.ok) { toast(r.d.error ?? 'No se pudo preparar', 'error'); return; }
    const p = r.d as { fecha: string; origen: { nombre: string }; destino: { nombre: string }; crearDestino: boolean; mover: number; bloqueado: string | null };
    if (p.bloqueado) { toast(`${p.bloqueado} está bloqueado: desbloquéalo para marcar la nómina`, 'error'); return; }
    const dia = formatFechaCorta(p.fecha);
    setConfirm({
      msg: `¿Es tu nómina? ${p.destino.nombre} empezará el ${dia}`,
      detail: [
        p.mover ? `Pasan de ${p.origen.nombre} a ${p.destino.nombre} ${p.mover} movimiento${p.mover !== 1 ? 's' : ''} del ${dia} en adelante, de todas tus cuentas (la nómina incluida). Si en ${p.destino.nombre} hay una línea del Previsto que los esperaba, se completa con ellos.` : `No hay movimientos que pasar a ${p.destino.nombre}.`,
        p.crearDestino ? `${p.destino.nombre} se creará con su Previsto.` : '',
        'Al importar extractos, el mes también empezará ese día.',
      ].filter(Boolean).join(' '),
      label: 'Es la nómina', fn: async () => {
        setConfirm(null);
        const res = await enviarNomina('marcar');
        if (!res.ok) { toast(res.d.error ?? 'No se pudo marcar', 'error'); return; }
        toast(`${p.destino.nombre} empieza el ${dia}${res.d.movidos ? ` · ${res.d.movidos} movimiento${res.d.movidos !== 1 ? 's' : ''} pasado${res.d.movidos !== 1 ? 's' : ''}` : ''}`);
        cargar();
      },
    });
  }

  const accion = (m: Mov) => (canEdit && m.tipo === 'transferencia' ? () => editarTransf(m.id) : undefined);
  const lista = [...enPeriodo].reverse();

  return (
    <div>
      <Link href={`/${scope}/cuentas`} className="inline-flex items-center gap-1.5 mb-3 text-sm font-medium min-h-11 hover:underline" style={{ color: 'var(--text-secondary)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
        Cuentas
      </Link>
      <PageHeader title={cuenta.nombre} subtitle={`${TIPO_LABEL[cuenta.tipo] ?? 'Cuenta'}${cuenta.principal ? ' · principal' : ''}`} stackOnMobile
        actions={canEdit && <>
          <Button size="sm" icon={<UploadIcon />} onClick={() => setImportar(true)}>Importar extracto</Button>
          {scope === 'personal' && <Button size="sm" icon={<Minus aria-hidden="true" />} onClick={() => setFormGasto({ ...gastoVacio(), banco: cuenta.nombre })}>Gasto</Button>}
          {scope === 'personal' && <Button size="sm" icon={<Plus aria-hidden="true" />} onClick={() => setFormIngreso({ ...ingresoVacio(cuenta.nombre), fecha: hoyIso() })}>Ingreso</Button>}
          {cuentas.length > 1 && <Button size="sm" icon={<ArrowLeftRight aria-hidden="true" />} onClick={() => setFormTransf(transfVacia(cuenta.id, cuentas))}>Transferencia</Button>}
          <Button size="sm" icon={<PencilIcon />} onClick={() => setFormCuenta(cuentaAForm(cuenta))}>Editar</Button>
        </>} />

      <Summary label="Saldo actual" value={formatEUR(cuenta.saldo_actual ?? 0)} tone={(cuenta.saldo_actual ?? 0) < 0 ? 'out' : 'neutral'}
        note={Math.abs(pendiente) >= 0.005 ? `${pendiente > 0 ? 'Quedan por entrar' : 'Quedan por salir'} ${formatEUR(Math.abs(pendiente))}` : 'Sin nada pendiente'}
        stats={[
          { label: 'Proyectado', value: formatEUR(cuenta.saldo_proyectado ?? 0), tone: (cuenta.saldo_proyectado ?? 0) < 0 ? 'out' : 'neutral', sub: 'con lo pendiente' },
          { label: 'Entradas', value: formatEUR(entradas), tone: 'in', sub: PERIODOS.find(p => p.id === periodo)!.label.toLowerCase() },
          { label: 'Salidas', value: formatEUR(salidas), tone: 'out', sub: PERIODOS.find(p => p.id === periodo)!.label.toLowerCase() },
        ]} />

      <Section id="cuenta-evolucion" title="Evolución del saldo" color={cuenta.color}
        actions={<>
          <label htmlFor="cuenta-periodo" className="sr-only">Periodo</label>
          <select id="cuenta-periodo" className="fm-input !w-auto !min-h-9 !py-1.5 text-sm" value={periodo} onChange={e => setPeriodo(e.target.value as Periodo)}>
            {PERIODOS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </>}>
        <GraficaSaldo puntos={puntos} color={/^#[0-9a-f]{6}$/i.test(cuenta.color) ? cuenta.color : '#2d5b88'} />
      </Section>

      <Section id="cuenta-movimientos" title="Movimientos" count={lista.length} color={cuenta.color}>
        {lista.length === 0 ? (
          <EmptyState title="Sin movimientos en este periodo"
            text={`Los gastos e ingresos del Mes con la cuenta «${cuenta.nombre}», las transferencias y las huchas en otra cuenta aparecen aquí.`} />
        ) : (
          <>
            <table className="fm-table">
              <thead>
                <tr>
                  <th>Fecha</th><th>Concepto</th><th>Tipo</th>
                  <th className="fm-num">Importe</th><th className="fm-num">Saldo</th>
                  {scope === 'personal' && canEdit && <th><span className="sr-only">Nómina</span></th>}
                </tr>
              </thead>
              <tbody>
                {lista.map(m => {
                  const act = accion(m);
                  return (
                    <tr key={m.clave} style={m.realizado ? undefined : { opacity: 0.65 }}>
                      <td className="whitespace-nowrap" style={{ color: 'var(--text-muted)' }}>{m.conFecha ? formatFechaCorta(m.fecha) : `${MESES[m.mes - 1].slice(0, 3)} ${m.anio}`}</td>
                      <td>
                        {act
                          ? <button type="button" className="font-medium text-left hover:underline cursor-pointer" onClick={act}>{m.concepto}</button>
                          : <Link href={enlace(m)} className="font-medium hover:underline">{m.concepto}</Link>}
                        {(m.categoria || m.comentario) && <span className="block text-[13px] truncate max-w-xs" style={{ color: 'var(--text-muted)' }}>{[m.categoria, m.comentario].filter(Boolean).join(' · ')}</span>}
                      </td>
                      <td style={{ color: 'var(--text-secondary)' }}>
                        {TIPO_MOV[m.tipo]}{!m.realizado && <span className="ml-1.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>· pendiente</span>}
                        {esNomina(m) && scope === 'personal' && !canEdit && <span className="fm-nomina is-marcada ml-1.5">Nómina</span>}
                      </td>
                      <td className={`fm-num ${m.importe >= 0 ? 'text-money-in' : 'text-money-out'}`}>{formatEUR(m.importe, { signo: true })}</td>
                      <td className="fm-num">{formatEUR(m.saldo)}</td>
                      {scope === 'personal' && canEdit && (
                        <td className="w-px whitespace-nowrap">
                          {puedeNomina(m) && <BotonNomina marcada={esNomina(m)} mes={mesSiguiente(m.fecha)} onClick={() => nomina(m)} />}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <ul className="fm-list">
              {lista.map(m => {
                const act = accion(m);
                const contenido = (
                  <>
                    <span className="fm-list-body">
                      <span className="fm-list-title">{m.concepto}</span>
                      <span className="fm-list-meta">
                        {m.conFecha ? formatFechaCorta(m.fecha) : `${MESES[m.mes - 1].slice(0, 3)} ${m.anio}`} · {TIPO_MOV[m.tipo]}{m.realizado ? '' : ' · pendiente'}
                        {esNomina(m) && !puedeNomina(m) && ` · Nómina, empieza ${mesSiguiente(m.fecha)}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className={`fm-list-amount block ${m.importe >= 0 ? 'text-money-in' : 'text-money-out'}`}>{formatEUR(m.importe, { signo: true })}</span>
                      <span className="block text-[12px]" style={{ color: 'var(--text-muted)' }}>{formatEUR(m.saldo)}</span>
                    </span>
                  </>
                );
                return (
                  <li key={m.clave} style={m.realizado ? undefined : { opacity: 0.65 }} className={puedeNomina(m) ? 'fm-list-con-nomina' : undefined}>
                    {act
                      ? <button type="button" className="fm-list-item" onClick={act}>{contenido}</button>
                      : <Link href={enlace(m)} className="fm-list-item">{contenido}</Link>}
                    {puedeNomina(m) && <BotonNomina marcada={esNomina(m)} mes={mesSiguiente(m.fecha)} onClick={() => nomina(m)} />}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Section>

      {importar && <ImportarExtracto scope={scope} cuenta={{ id: cuenta.id, nombre: cuenta.nombre }} onClose={() => setImportar(false)}
        onDone={msg => { setImportar(false); toast(msg); cargar(); }} />}
      {formCuenta && <ModalCuenta scope={scope} form={formCuenta} setForm={setFormCuenta} onClose={() => setFormCuenta(null)} onSave={onGuardarCuenta} onDelete={borrarCuenta} saving={saving} esPrincipal={!!cuenta.principal} />}
      {formTransf && <ModalTransferencia form={formTransf} setForm={setFormTransf} cuentas={cuentas} onClose={() => setFormTransf(null)} onSave={onGuardarTransf}
        onDelete={formTransf.id ? () => borrarTransf(formTransf.id!) : undefined} saving={saving} />}
      {formGasto && <GastoFormModal form={formGasto} setForm={setFormGasto} categorias={categorias} bancos={cuentas} onClose={() => setFormGasto(null)} onSave={onGuardarGasto} saving={saving} />}
      {formIngreso && <IngresoFormModal form={formIngreso} setForm={setFormIngreso} conFecha cuentas={cuentas} onClose={() => setFormIngreso(null)} onSave={onGuardarIngreso} saving={saving} />}
      {confirm && <ConfirmDialog message={confirm.msg} detail={confirm.detail} confirmLabel={confirm.label} danger={!confirm.label || confirm.label === 'Quitar'} onConfirm={confirm.fn} onCancel={() => setConfirm(null)} />}
    </div>
  );
}

/** «Nómina»: marcada, el mes siguiente empieza en ese cobro; sin marcar, la opción de marcarla */
function BotonNomina({ marcada, mes, onClick }: { marcada: boolean; mes: string; onClick: () => void }) {
  return (
    <button type="button" className={`fm-nomina${marcada ? ' is-marcada' : ''}`} onClick={onClick}
      title={marcada ? `Nómina: ${mes} empieza aquí. Pulsa para quitarla` : `Marcar como nómina: ${mes} empezaría aquí`}
      aria-label={marcada ? `Nómina, ${mes} empieza aquí. Quitar` : 'Es la nómina'}>
      {marcada ? `Nómina · empieza ${mes}` : 'Es la nómina'}
    </button>
  );
}
