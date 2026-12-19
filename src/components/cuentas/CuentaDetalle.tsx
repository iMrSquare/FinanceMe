'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeftRight, Minus, Plus, Scale } from 'lucide-react';
import { Chart, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Filler } from 'chart.js';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { PencilIcon, UploadIcon } from '@/components/icons';
import ImportarExtracto from './ImportarExtracto';
import Cuadrar from './Cuadrar';
import Button from '@/components/ui/Button';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import Section from '@/components/ui/Section';
import { EmptyState, SkeletonRows, useToast } from '@/components/ui/Feedback';
import Switch from '@/components/ui/Switch';
import { CheckMark, GastoFormModal, IngresoFormModal, gastoVacio, ingresoVacio, type GastoForm, type IngresoForm, type Opcion } from '@/components/mes/MesView';
import { MonthYearInput } from '@/components/MonthYearInput';
import { formatEUR, formatFechaCorta } from '@/lib/format';
import {
  ModalCuenta, ModalTransferencia, ObjetivoCuenta, TIPO_LABEL, cuentaAForm, guardarCuenta, guardarTransferencia, transfVacia, enviar, hoyIso, useGuardando,
  type Ambito, type Cuenta, type FormCuenta, type FormTransf,
} from './comunes';

Chart.register(LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Filler);

type TipoMov = 'gasto' | 'ingreso' | 'transferencia' | 'hucha';
interface Mov {
  clave: string; tipo: TipoMov; id: number; fecha: string; conFecha: boolean; anio: number; mes: number;
  concepto: string; categoria: string | null; contraparte: string | null; importe: number; realizado: boolean; saldo: number; comentario: string | null;
  /** Concepto de la línea en el Mes cuando se muestra con otro (aportaciones de Hogar) */
  original?: string;
}
interface Detalle {
  cuenta: Cuenta; movimientos: Mov[]; meses: { id: number; anio: number; mes: number; bloqueado: number }[];
  /** Ingresos que inician el mes: mes natural (YYYY-MM) → fecha del ingreso */
  cortes?: Record<string, string>;
}
type Periodo = '1' | '3' | '6' | '12' | 'anio' | 'todo' | 'custom';
/** Los mismos periodos que en Estadísticas */
const PERIODOS: { id: Periodo; label: string }[] = [
  { id: '1', label: 'Este mes' }, { id: '3', label: '3 meses' }, { id: '6', label: '6 meses' }, { id: '12', label: '12 meses' },
  { id: 'anio', label: 'Este año' }, { id: 'todo', label: 'Todo' }, { id: 'custom', label: 'Personalizado' },
];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const TIPO_MOV: Record<TipoMov, string> = { gasto: 'Gasto', ingreso: 'Ingreso', transferencia: 'Transferencia', hucha: 'Ahorro' };

const sinSuscripcion = () => () => {};
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
/** Último día del mes YYYY-MM */
const finDeMes = (m: string) => { const [a, mm] = m.split('-').map(Number); return `${m}-${String(new Date(a, mm, 0).getDate()).padStart(2, '0')}`; };

/** Fechas del periodo (YYYY-MM-DD), null si no tiene límite por ese lado. Personalizado: de mes a mes */
function rangoPeriodo(p: Periodo, desdeMes: string, hastaMes: string): { desde: string | null; hasta: string | null } {
  const d = new Date();
  if (p === 'todo') return { desde: null, hasta: null };
  if (p === 'anio') return { desde: `${d.getFullYear()}-01-01`, hasta: `${d.getFullYear()}-12-31` };
  if (p === 'custom') {
    const [a, b] = desdeMes && hastaMes && desdeMes > hastaMes ? [hastaMes, desdeMes] : [desdeMes, hastaMes];
    return { desde: a ? `${a}-01` : null, hasta: b ? finDeMes(b) : null };
  }
  const ini = new Date(d.getFullYear(), d.getMonth() - (Number(p) - 1), 1);
  // Hasta fin del mes en curso: lo pendiente del mes también se ve
  return { desde: `${ym(ini)}-01`, hasta: finDeMes(ym(d)) };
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
  const [periodo, setPeriodo] = useState<Periodo>('3');
  const [desdeMes, setDesdeMes] = useState(() => { const d = new Date(); return ym(new Date(d.getFullYear(), d.getMonth() - 2, 1)); });
  const [hastaMes, setHastaMes] = useState(() => ym(new Date()));
  /** Ingreso abierto desde la cuenta principal: si inicia el mes (al abrir) y si se quiere que lo haga */
  const [nominaForm, setNominaForm] = useState<{ mov: Mov; era: boolean; es: boolean } | null>(null);
  const [formCuenta, setFormCuenta] = useState<FormCuenta | null>(null);
  const [formTransf, setFormTransf] = useState<FormTransf | null>(null);
  const [formGasto, setFormGasto] = useState<GastoForm | null>(null);
  const [formIngreso, setFormIngreso] = useState<IngresoForm | null>(null);
  const [importar, setImportar] = useState(false);
  const [cuadrar, setCuadrar] = useState(false);
  /** Ver o no lo pendiente en la lista de movimientos; se recuerda en este navegador */
  const guardado = useSyncExternalStore(sinSuscripcion, () => localStorage.getItem('fm-cuenta-pendientes'), () => null);
  const [elegido, setElegido] = useState<boolean | null>(null);
  const verPendientes = elegido ?? guardado !== '0';
  const cambiarPendientes = () => { localStorage.setItem('fm-cuenta-pendientes', verPendientes ? '0' : '1'); setElegido(!verPendientes); };
  const [confirm, setConfirm] = useState<{ msg: string; detail?: string; label?: string; fn: () => void } | null>(null);
  const { saving, conGuardando } = useGuardando();

  const cargar = useCallback(() => Promise.all([
    fetch(`/api/${scope}/cuentas/${id}`).then(async r => { if (r.status === 404) { setNoExiste(true); return; } const d = await r.json(); if (d?.cuenta) setDatos(d); }),
    fetch(`/api/${scope}/bancos`).then(r => r.json()).then(d => Array.isArray(d) && setCuentas(d)),
    // Las categorías, para apuntar (Personal) o cambiar desde la cuenta los gastos del Mes
    fetch(scope === 'personal' ? '/api/personal/categorias' : '/api/categorias?tipo=gasto').then(r => r.json()).then(d => Array.isArray(d) && setCategorias(d)),
  ]).catch(() => {}), [id, scope]);
  useEffect(() => { cargar(); }, [cargar]);

  const { desde, hasta } = rangoPeriodo(periodo, desdeMes, hastaMes);
  const enPeriodo = useMemo(() => (datos?.movimientos ?? []).filter(m => (!desde || m.fecha >= desde) && (!hasta || m.fecha <= hasta)), [datos, desde, hasta]);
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
  function mesPara(fecha: string): { anio: number; mes: number; mes_id: number } | string {
    const [anio, mes] = fecha.split('-').map(Number);
    const m = datos!.meses.find(x => x.anio === anio && x.mes === mes);
    if (!m) return `Aún no has creado el mes de ${MESES[mes - 1]} de ${anio}: créalo en el Mes.`;
    if (m.bloqueado) return `${MESES[mes - 1][0].toUpperCase()}${MESES[mes - 1].slice(1)} de ${anio} está bloqueado.`;
    return { anio, mes, mes_id: m.id };
  }
  /** Cambia un gasto ya apuntado (en su Mes) */
  async function editarGasto(f: GastoForm) {
    const body = scope === 'personal'
      ? { concepto: f.concepto.trim(), importe: Number(f.importe) || 0, categoria: f.categoria || null, banco: f.banco || null, fecha: f.fecha || null, comentario: f.comentario || null }
      : { gasto: f.concepto.trim(), importe: Number(f.importe) || 0, categoria: f.categoria || null, banco: f.banco || null, fecha: f.fecha || null, comentario: f.comentario || null };
    const res = await conGuardando(() => enviar(scope === 'personal' ? `/api/personal/mes/gastos/${f.id}` : `/api/gastos/${f.id}`, 'PUT', body));
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar el gasto', 'error'); return; }
    toast('Gasto guardado'); setFormGasto(null); cargar();
  }
  async function onGuardarGasto() {
    if (!formGasto) return;
    if (formGasto.id) { await editarGasto(formGasto); return; }
    if (!formGasto.fecha) { toast('Pon la fecha del gasto', 'error'); return; }
    const m = mesPara(formGasto.fecha);
    if (typeof m === 'string') { toast(m, 'error'); return; }
    const comun = { importe: Number(formGasto.importe) || 0, categoria: formGasto.categoria || null,
      banco: formGasto.banco || null, fecha: formGasto.fecha, comentario: formGasto.comentario || null };
    const res = await conGuardando(() => (scope === 'personal'
      ? enviar('/api/personal/mes/gastos', 'POST', { anio: m.anio, mes: m.mes, concepto: formGasto.concepto.trim(), ...comun })
      : enviar('/api/gastos', 'POST', { mes_id: m.mes_id, gasto: formGasto.concepto.trim(), ...comun })));
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar el gasto', 'error'); return; }
    toast('Gasto guardado'); setFormGasto(null); cargar();
  }
  /** Cambia un ingreso ya apuntado y, en la cuenta principal, lo marca o desmarca como el que inicia el mes */
  async function editarIngreso(f: IngresoForm) {
    const body = scope === 'personal'
      ? { concepto: f.concepto.trim(), importe: Number(f.importe) || 0, fecha: f.fecha || null, comentario: f.comentario || null, banco: f.banco || null }
      : { inquilino: f.concepto.trim(), aportacion: Number(f.importe) || 0, fecha: f.fecha || null, comentario: f.comentario || null, banco: f.banco || null };
    const res = await conGuardando(() => enviar(scope === 'personal' ? `/api/personal/mes/ingresos/${f.id}` : `/api/ingresos/${f.id}`, 'PUT', body));
    if (!res.ok) { toast((await res.json().catch(() => ({}))).error ?? 'No se pudo guardar el ingreso', 'error'); return; }
    const n = nominaForm;
    setFormIngreso(null); setNominaForm(null);
    if (n && n.es !== n.era) { await cargar(); await nomina(n.mov, n.es); return; }
    toast('Ingreso guardado'); cargar();
  }
  async function onGuardarIngreso() {
    if (!formIngreso) return;
    if (formIngreso.id) { await editarIngreso(formIngreso); return; }
    if (!formIngreso.fecha) { toast('Pon la fecha del ingreso', 'error'); return; }
    const m = mesPara(formIngreso.fecha);
    if (typeof m === 'string') { toast(m, 'error'); return; }
    const comun = { fecha: formIngreso.fecha, comentario: formIngreso.comentario || null, banco: formIngreso.banco || null };
    const res = await conGuardando(() => (scope === 'personal'
      ? enviar('/api/personal/mes/ingresos', 'POST', { anio: m.anio, mes: m.mes, concepto: formIngreso.concepto.trim(), importe: Number(formIngreso.importe) || 0, ...comun })
      : enviar('/api/ingresos', 'POST', { mes_id: m.mes_id, inquilino: formIngreso.concepto.trim(), aportacion: Number(formIngreso.importe) || 0, ...comun })));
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
  /** El ingreso que inicia el mes siguiente (solo en la cuenta principal) */
  const esNomina = (m: Mov) => !!cuenta.principal && m.tipo === 'ingreso' && m.conFecha && datos?.cortes?.[m.fecha.slice(0, 7)] === m.fecha.slice(0, 10);
  const mesSiguiente = (f: string) => { const mm = Number(f.slice(5, 7)); return MESES[mm % 12]; };

  /** Marca (o deja de usar) el ingreso como el que inicia el mes siguiente, con lo que eso mueve a ese mes */
  async function nomina(m: Mov, marcar: boolean) {
    const enviarNomina = (paso: string) => fetch(`/api/${scope}/nomina`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ingreso_id: m.id, paso }) })
      .then(async r => ({ ok: r.ok, d: await r.json().catch(() => ({})) }));
    if (!marcar) {
      setConfirm({
        msg: `¿Dejar de usar «${m.concepto}» como inicio de mes?`,
        detail: `${mesSiguiente(m.fecha).replace(/^./, c => c.toUpperCase())} volverá a empezar el día 1 al importar extractos. Lo que ya pasó a ${mesSiguiente(m.fecha)} se queda allí.`,
        label: 'Quitar', fn: async () => {
          setConfirm(null);
          const r = await enviarNomina('quitar');
          if (!r.ok) { toast(r.d.error ?? 'No se pudo quitar', 'error'); return; }
          toast('Ya no inicia el mes'); cargar();
        },
      });
      return;
    }
    const r = await enviarNomina('plan');
    if (!r.ok) { toast(r.d.error ?? 'No se pudo preparar', 'error'); return; }
    const p = r.d as { fecha: string; origen: { nombre: string }; destino: { nombre: string }; crearDestino: boolean; mover: number; bloqueado: string | null };
    if (p.bloqueado) { toast(`${p.bloqueado} está bloqueado: desbloquéalo para que este ingreso inicie el mes`, 'error'); return; }
    const dia = formatFechaCorta(p.fecha);
    setConfirm({
      msg: `¿Este ingreso inicia ${p.destino.nombre}? Empezará el ${dia}`,
      detail: [
        p.mover ? `Pasan de ${p.origen.nombre} a ${p.destino.nombre} ${p.mover} movimiento${p.mover !== 1 ? 's' : ''} del ${dia} en adelante, de todas las cuentas (este ingreso incluido). Si en ${p.destino.nombre} hay una línea del Previsto que los esperaba, se completa con ellos.` : `No hay movimientos que pasar a ${p.destino.nombre}.`,
        p.crearDestino ? `${p.destino.nombre} se creará con su Previsto.` : '',
        'Al importar extractos, el mes también empezará ese día.',
      ].filter(Boolean).join(' '),
      label: 'Inicia el mes', fn: async () => {
        setConfirm(null);
        const res = await enviarNomina('marcar');
        if (!res.ok) { toast(res.d.error ?? 'No se pudo marcar', 'error'); return; }
        toast(`${p.destino.nombre} empieza el ${dia}${res.d.movidos ? ` · ${res.d.movidos} movimiento${res.d.movidos !== 1 ? 's' : ''} pasado${res.d.movidos !== 1 ? 's' : ''}` : ''}`);
        cargar();
      },
    });
  }

  /** Al pulsar un concepto se abre esa línea para cambiarla (las huchas y los préstamos antiguos llevan a su sitio) */
  function abrir(m: Mov) {
    const fecha = m.conFecha ? m.fecha.slice(0, 10) : '';
    if (m.tipo === 'transferencia') { editarTransf(m.id); return; }
    if (m.tipo === 'gasto') {
      setFormGasto({ id: m.id, concepto: m.concepto, importe: String(-m.importe), fecha, categoria: m.categoria ?? '', banco: cuenta.nombre, comentario: m.comentario ?? '' });
      return;
    }
    if (m.tipo === 'ingreso') {
      setFormIngreso({ id: m.id, concepto: m.original ?? m.concepto, importe: String(m.importe), fecha, comentario: m.comentario ?? '', banco: cuenta.nombre });
      const era = esNomina(m);
      // Solo los ingresos de la cuenta principal pueden iniciar el mes
      setNominaForm(cuenta.principal ? { mov: m, era, es: era } : null);
    }
  }
  const accion = (m: Mov) => (!canEdit || m.tipo === 'hucha' || m.clave.startsWith('g-') ? undefined : () => abrir(m));
  // Una cuenta de ahorro (antes «hucha»): se aporta desde la principal y se retira a ella
  const ahorro = cuenta.tipo === 'ahorro';
  const principal = cuentas.find(c => c.principal && c.id !== cuenta.id);
  const etiquetaPeriodo = PERIODOS.find(p => p.id === periodo)!.label.toLowerCase();
  const years = [...new Set([...(datos.meses ?? []).map(x => x.anio), new Date().getFullYear()])].sort();
  const lista = [...enPeriodo].reverse().filter(m => verPendientes || m.realizado);
  const nPendientes = enPeriodo.filter(m => !m.realizado).length;

  return (
    <div>
      <Link href={`/${scope}/cuentas`} className="inline-flex items-center gap-1.5 mb-3 text-sm font-medium min-h-11 hover:underline" style={{ color: 'var(--text-secondary)' }}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
        Cuentas
      </Link>
      <PageHeader title={cuenta.nombre} subtitle={`${TIPO_LABEL[cuenta.tipo] ?? 'Cuenta'}${cuenta.principal ? ' · principal' : ''}`} stackOnMobile
        actions={canEdit && <>
          <Button size="sm" icon={<UploadIcon />} onClick={() => setImportar(true)}>Importar extracto</Button>
          <Button size="sm" icon={<Minus aria-hidden="true" />} onClick={() => setFormGasto({ ...gastoVacio(), banco: cuenta.nombre })}>Gasto</Button>
          <Button size="sm" icon={<Plus aria-hidden="true" />} onClick={() => setFormIngreso({ ...ingresoVacio(cuenta.nombre), fecha: hoyIso() })}>Ingreso</Button>
          {ahorro && principal ? <>
            <Button size="sm" icon={<Plus aria-hidden="true" />} onClick={() => setFormTransf({ ...transfVacia(principal.id, cuentas), destino_id: String(cuenta.id), concepto: `Aportar a ${cuenta.nombre}` })}>Aportar</Button>
            <Button size="sm" icon={<Minus aria-hidden="true" />} onClick={() => setFormTransf({ ...transfVacia(cuenta.id, cuentas), destino_id: String(principal.id), concepto: `Retirar de ${cuenta.nombre}` })}>Retirar</Button>
          </> : cuentas.length > 1 && <Button size="sm" icon={<ArrowLeftRight aria-hidden="true" />} onClick={() => setFormTransf(transfVacia(cuenta.id, cuentas))}>Transferencia</Button>}
          <Button size="sm" icon={<Scale aria-hidden="true" />} onClick={() => setCuadrar(true)}>Cuadrar</Button>
          <Button size="sm" icon={<PencilIcon />} onClick={() => setFormCuenta(cuentaAForm(cuenta))}>Editar</Button>
        </>} />
      {ahorro && cuenta.objetivo ? <div className="mb-5 max-w-md"><ObjetivoCuenta c={cuenta} /></div> : null}

      {/* ── Periodo de la gráfica y los movimientos, a la vista (como en Estadísticas) ── */}
      <div className="flex flex-col gap-3 mb-5">
        <div className="fm-est-periodos" role="group" aria-label="Periodo">
          {PERIODOS.map(p => (
            <button key={p.id} type="button" aria-pressed={periodo === p.id} onClick={() => setPeriodo(p.id)}>{p.label}</button>
          ))}
        </div>
        {periodo === 'custom' && (
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-56">
              <p className="fm-label">Desde</p>
              <MonthYearInput value={desdeMes} onChange={setDesdeMes} years={years} ariaLabel="Desde" className="fm-est-select" />
            </div>
            <div className="w-full sm:w-56">
              <p className="fm-label">Hasta</p>
              <MonthYearInput value={hastaMes} onChange={setHastaMes} years={years} ariaLabel="Hasta" className="fm-est-select" />
            </div>
          </div>
        )}
      </div>

      <Summary label="Saldo actual" value={formatEUR(cuenta.saldo_actual ?? 0)} tone={(cuenta.saldo_actual ?? 0) < 0 ? 'out' : 'neutral'}
        note={Math.abs(pendiente) >= 0.005 ? `${pendiente > 0 ? 'Quedan por entrar' : 'Quedan por salir'} ${formatEUR(Math.abs(pendiente))}` : 'Sin nada pendiente'}
        stats={[
          { label: 'Proyectado', value: formatEUR(cuenta.saldo_proyectado ?? 0), tone: (cuenta.saldo_proyectado ?? 0) < 0 ? 'out' : 'neutral', sub: 'con lo pendiente' },
          { label: 'Entradas', value: formatEUR(entradas), tone: 'in', sub: etiquetaPeriodo },
          { label: 'Salidas', value: formatEUR(salidas), tone: 'out', sub: etiquetaPeriodo },
        ]} />

      <Section id="cuenta-evolucion" title="Evolución del saldo" color={cuenta.color}>
        <GraficaSaldo puntos={puntos} color={/^#[0-9a-f]{6}$/i.test(cuenta.color) ? cuenta.color : '#2d5b88'} />
      </Section>

      <Section id="cuenta-movimientos" title="Movimientos" count={lista.length} color={cuenta.color}
        actions={nPendientes > 0 && (
          <button type="button" className="fm-check-filter" aria-pressed={verPendientes} onClick={cambiarPendientes}
            title={verPendientes ? 'Ocultar lo que aún no ha pasado por el banco' : 'Mostrar también lo pendiente'}>
            <span className="fm-check-box" data-on={verPendientes || undefined} aria-hidden="true">{verPendientes && <CheckMark />}</span>
            Pendientes ({nPendientes})
          </button>
        )}>
        {lista.length === 0 ? (
          <EmptyState title={enPeriodo.length ? 'Solo hay pendientes en este periodo' : 'Sin movimientos en este periodo'}
            text={`Los gastos e ingresos del Mes con la cuenta «${cuenta.nombre}», las transferencias y las huchas en otra cuenta aparecen aquí.`} />
        ) : (
          <>
            <table className="fm-table">
              <thead>
                <tr>
                  <th>Fecha</th><th>Concepto</th><th>Tipo</th>
                  <th className="fm-num">Importe</th><th className="fm-num">Saldo</th>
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
                        {esNomina(m) && <span className="fm-nomina is-marcada ml-1.5" title={`Este ingreso inicia el mes de ${mesSiguiente(m.fecha)}`}>Inicia {mesSiguiente(m.fecha)}</span>}
                      </td>
                      <td className={`fm-num ${m.importe >= 0 ? 'text-money-in' : 'text-money-out'}`}>{formatEUR(m.importe, { signo: true })}</td>
                      <td className="fm-num">{formatEUR(m.saldo)}</td>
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
                        {esNomina(m) && ` · Inicia ${mesSiguiente(m.fecha)}`}
                      </span>
                    </span>
                    <span className="text-right">
                      <span className={`fm-list-amount block ${m.importe >= 0 ? 'text-money-in' : 'text-money-out'}`}>{formatEUR(m.importe, { signo: true })}</span>
                      <span className="block text-[12px]" style={{ color: 'var(--text-muted)' }}>{formatEUR(m.saldo)}</span>
                    </span>
                  </>
                );
                return (
                  <li key={m.clave} style={m.realizado ? undefined : { opacity: 0.65 }}>
                    {act
                      ? <button type="button" className="fm-list-item" onClick={act}>{contenido}</button>
                      : <Link href={enlace(m)} className="fm-list-item">{contenido}</Link>}
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </Section>

      {cuadrar && <Cuadrar scope={scope} cuenta={{ id: cuenta.id, nombre: cuenta.nombre }} onClose={() => setCuadrar(false)} />}
      {importar && <ImportarExtracto scope={scope} cuenta={{ id: cuenta.id, nombre: cuenta.nombre }} onClose={() => setImportar(false)}
        onDone={msg => { setImportar(false); toast(msg); cargar(); }} />}
      {formCuenta && <ModalCuenta scope={scope} form={formCuenta} setForm={setFormCuenta} onClose={() => setFormCuenta(null)} onSave={onGuardarCuenta} onDelete={borrarCuenta} saving={saving} esPrincipal={!!cuenta.principal} />}
      {formTransf && <ModalTransferencia form={formTransf} setForm={setFormTransf} cuentas={cuentas} onClose={() => setFormTransf(null)} onSave={onGuardarTransf}
        onDelete={formTransf.id ? () => borrarTransf(formTransf.id!) : undefined} saving={saving} />}
      {formGasto && <GastoFormModal form={formGasto} setForm={setFormGasto} categorias={categorias} bancos={cuentas} onClose={() => setFormGasto(null)} onSave={onGuardarGasto} saving={saving} />}
      {formIngreso && (
        <IngresoFormModal form={formIngreso} setForm={setFormIngreso} conFecha cuentas={cuentas} onClose={() => { setFormIngreso(null); setNominaForm(null); }} onSave={onGuardarIngreso} saving={saving}>
          {nominaForm && Number(formIngreso.importe) > 0 && formIngreso.banco === cuenta.nombre && (
            formIngreso.fecha ? (() => {
              const mes = mesSiguiente(formIngreso.fecha);
              const Mes = mes.replace(/^./, c => c.toUpperCase());
              return (
                <div className="mt-1 pt-3.5 border-t" style={{ borderColor: 'var(--divider)' }}>
                  <Switch checked={nominaForm.es} onChange={v => setNominaForm({ ...nominaForm, es: v })} label={`Ingreso que inicia el mes de ${mes}`}
                    description={nominaForm.es
                      ? `${Mes} empieza a contar desde este ingreso: lo que pase desde ese día va a ${mes}, también al importar extractos.`
                      : `Si lo marcas, ${mes} empezará a contar desde este ingreso en vez del día 1.`} />
                </div>
              );
            })() : <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>Pon la fecha del ingreso para que pueda iniciar el mes.</p>
          )}
        </IngresoFormModal>
      )}
      {confirm && <ConfirmDialog message={confirm.msg} detail={confirm.detail} confirmLabel={confirm.label} danger={!confirm.label || confirm.label === 'Quitar'} onConfirm={confirm.fn} onCancel={() => setConfirm(null)} />}
    </div>
  );
}
