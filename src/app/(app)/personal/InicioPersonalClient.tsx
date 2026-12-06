'use client';
import { useEffect, useState } from 'react';
import { billingDayInMonth } from '@/lib/billing';
import { importeVirtualRecurrentes, totalMensualRecurrentes, type RecurrentesConfig } from '@/lib/recurrentes';
import InfoExpand from '@/components/InfoExpand';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import Summary from '@/components/ui/Summary';
import { CalendarioPagos, ProximosPagos, RecurrentesResumen, TopCategorias, EvolucionChart, MESES, IngresosGastos, type Pago } from '@/components/resumen/ResumenParts';
import { formatEUR } from '@/lib/format';
import type {
  PersonalGastoFijo, PersonalGastoMes, PersonalSuscripcion, PersonalAhorro, Hucha, HuchaMesTotal,
  PersonalMesEvolucion, PresupuestoAutoConfig, EstadisticasData, PersonalCategoria,
} from '@/lib/db';

const EstadisticasIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
  </svg>
);

export default function InicioPersonalClient() {
  const [gastos, setGastos] = useState<PersonalGastoFijo[]>([]);
  const [suscs, setSuscs] = useState<PersonalSuscripcion[]>([]);
  const [autoConfigs, setAutoConfigs] = useState<PresupuestoAutoConfig[]>([]);
  const [ahorro, setAhorro] = useState<PersonalAhorro | null>(null);
  const [huchas, setHuchas] = useState<Hucha[]>([]);
  const [historial, setHistorial] = useState<HuchaMesTotal[]>([]);
  const [mesGastos, setMesGastos] = useState<PersonalGastoMes[]>([]);
  const [categorias, setCategorias] = useState<PersonalCategoria[]>([]);
  const [estadisticas, setEstadisticas] = useState<EstadisticasData | null>(null);
  const [evolucion, setEvolucion] = useState<PersonalMesEvolucion[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const now = new Date();
    const anio = now.getFullYear();
    const mes = now.getMonth() + 1;
    const json = (url: string) => fetch(url).then(r => r.json()).catch(() => null);
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    Promise.all([
      json('/api/personal/gastos'),
      json('/api/personal/suscripciones'),
      json(`/api/personal/ahorro?year=${anio}`),
      json(`/api/personal/mes/gastos?anio=${anio}&mes=${mes}`),
      json('/api/personal/evolucion'),
      json('/api/personal/presupuesto/auto'),
      json('/api/personal/estadisticas'),
      json('/api/personal/huchas'),
      json('/api/personal/categorias'),
      json('/api/personal/huchas/historial'),
    ]).then(([g, s, a, mg, ev, ac, est, hu, cat, hist]) => {
      setGastos(arr(g)); setSuscs(arr(s)); setAutoConfigs(arr(ac)); setEvolucion(arr(ev)); setHuchas(arr(hu)); setCategorias(arr(cat));
      setHistorial(arr(hist?.movimientos));
      setAhorro(a && typeof a === 'object' && !Array.isArray(a) && 'meses' in a ? a : null);
      setMesGastos(arr(mg?.gastos));
      setEstadisticas(est && typeof est === 'object' && !Array.isArray(est) && 'categorias' in est ? est : null);
      setLoading(false);
    });
  }, []);

  const hoy = new Date();
  const mesNombre = MESES[hoy.getMonth()];

  // Mes en curso (último punto de la evolución)
  const actual = evolucion.find(e => e.anio === hoy.getFullYear() && e.mes === hoy.getMonth() + 1);
  const ingresosMes = actual?.totalIngresos ?? 0;
  const gastosMes = actual?.totalGastos ?? 0;
  // Lo que queda en cuenta: el ahorro neto del mes sale de la cuenta, pero no es un gasto
  // (más lo que se dejó en cuenta al cerrar el mes anterior)
  const balance = (actual?.saldoAnterior ?? 0) + ingresosMes - gastosMes - (actual?.ahorroNeto ?? 0);
  const hayMovimientos = ingresosMes > 0 || gastosMes > 0 || !!actual?.ahorroNeto;

  // Presupuesto mensual: fijos + recurrentes (el ahorro no es un gasto)
  const suscCfg: RecurrentesConfig = autoConfigs.find(c => c.tipo === 'suscripciones') ?? { banco: null, categoria: null };
  const suscVirtual = importeVirtualRecurrentes(suscs, suscCfg);
  const presupuestoTotal = gastos.reduce((s, g) => s + g.importe, 0) + suscVirtual;
  const presupuestoConceptos = gastos.length + (suscVirtual > 0 ? (suscCfg.desglose ? suscs.filter(r => r.importe > 0).length : 1) : 0);

  // Huchas: lo apartado este mes y el total ahorrado
  const anioActual = hoy.getFullYear();
  const totalHuchas = huchas.reduce((s, h) => s + h.saldo, 0);
  const ahorroAnio = historial.filter(m => m.anio === anioActual).reduce((s, m) => s + m.aportado - m.retirado, 0);
  const metaAnual = ahorro?.objetivo_anual ?? 0;

  // Pagos del mes: gastos con fecha + recurrentes que se cobran este mes (sin repetir los ya anotados)
  const pagos: Pago[] = [
    ...mesGastos.filter(g => g.fecha).map(g => ({ day: Number(g.fecha!.split('-')[2]), nombre: g.concepto, importe: g.importe, tipo: 'gasto' as const })),
    ...suscs.flatMap(s => {
      const day = billingDayInMonth(s, hoy.getFullYear(), hoy.getMonth());
      if (day === null || mesGastos.some(g => g.concepto === s.nombre && g.fecha && Number(g.fecha.split('-')[2]) === day)) return [];
      return [{ day, nombre: s.nombre, importe: s.importe, tipo: 'recurrente' as const }];
    }),
  ];

  const v = (x: string) => (loading ? '—' : x);

  return (
    <div className="flex flex-col gap-6 [&_section]:mb-0">
      <PageHeader
        title="Resumen"
        subtitle="Tus finanzas personales de un vistazo"
        info={<InfoExpand title="¿Qué es Resumen?"><p>Tu mes de un vistazo: balance, presupuesto, ahorro y próximos pagos. Toca una cifra para ir a su sección.</p></InfoExpand>}
        actions={<Button href="/personal/estadisticas" icon={<EstadisticasIcon />} compactOnMobile>Estadísticas</Button>}
      />

      <Summary
        label={`Queda en cuenta en ${mesNombre.toLowerCase()}`}
        value={loading ? '—' : formatEUR(balance, { signo: balance !== 0 })}
        tone={!hayMovimientos || loading ? 'neutral' : balance < 0 ? 'out' : 'in'}
        note={loading ? 'Cargando…' : hayMovimientos ? <IngresosGastos ingresos={ingresosMes} gastos={gastosMes} /> : 'Aún no hay movimientos este mes'}
        href="/personal/mes"
        stats={[
          { label: 'Presupuesto', value: v(formatEUR(presupuestoTotal)), tone: 'out', sub: `${presupuestoConceptos} conceptos al mes`, href: '/personal/presupuesto' },
          { label: 'Recurrentes', value: v(formatEUR(totalMensualRecurrentes(suscs))), sub: `${suscs.length} activos · al mes`, href: '/personal/modulos/recurrentes' },
          { label: `Ahorro de ${mesNombre.toLowerCase()}`, value: v(formatEUR(actual?.aportado ?? 0)), tone: 'saving',
            sub: [(actual?.pendiente ?? 0) > 0 ? `${formatEUR(actual!.pendiente)} pendiente` : 'Aportado a huchas', (actual?.retirado ?? 0) > 0 ? `${formatEUR(actual!.retirado)} retirado` : ''].filter(Boolean).join(' · '), href: '/personal/mes' },
          { label: 'Total ahorrado', value: v(formatEUR(totalHuchas)), tone: 'saving',
            sub: `${huchas.length ? `${huchas.length} hucha${huchas.length !== 1 ? 's' : ''}` : 'Sin huchas'} · ${metaAnual > 0 ? `${Math.round((ahorroAnio / metaAnual) * 100)} % de la meta ${anioActual}` : `${formatEUR(ahorroAnio)} en ${anioActual}`}`,
            href: '/personal/modulos/huchas' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 lg:[&>div>section]:h-full lg:[&>section]:h-full">
        <div className="lg:col-span-2 lg:order-last"><ProximosPagos pagos={pagos} scope="personal" /></div>
        <div className="lg:col-span-3"><CalendarioPagos pagos={pagos} /></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:[&>div>section]:h-full lg:[&>section]:h-full">
        <RecurrentesResumen items={suscs} categorias={categorias} scope="personal" />
        <TopCategorias categorias={estadisticas?.categorias ?? []} scope="personal" cargando={loading} />
      </div>

      {evolucion.length > 0 && (
        <EvolucionChart labels={evolucion.map(e => e.nombre)} ingresos={evolucion.map(e => e.totalIngresos)} gastos={evolucion.map(e => e.totalGastos)} ahorro={evolucion.map(e => e.saldoHuchas)} />
      )}
    </div>
  );
}
