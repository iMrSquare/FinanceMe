'use client';
import { nombreMesAnterior, notaArrastre } from '@/lib/arrastre';
import { useEffect, useState } from 'react';
import { billingDayInMonth } from '@/lib/billing';
import { importeVirtualRecurrentes, totalMensualRecurrentes, vigenteEn, vigentes, type RecurrentesConfig } from '@/lib/recurrentes';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import { CalendarioPagos, ProximosPagos, RecurrentesResumen, TopCategorias, EvolucionChart, MESES, IngresosGastos, type Pago } from '@/components/resumen/ResumenParts';
import { formatEUR } from '@/lib/format';
import SelectorMes, { BotonEstadisticas } from '@/components/resumen/SelectorMes';
import { mesParam, mismoMes, type MesRef } from '@/lib/mesesResumen';
import type {
  PersonalGastoFijo, PersonalGastoMes, PersonalSuscripcion, PersonalAhorro, Hucha, HuchaMesTotal,
  PersonalMesEvolucion, PresupuestoAutoConfig, EstadisticasData, PersonalCategoria,
} from '@/lib/db';


export default function InicioPersonalClient({ elegido, actual: mesHoy, opciones }: { elegido: MesRef; actual: MesRef; opciones: MesRef[] }) {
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
  /** El mes elegido y el anterior, para las cifras y la comparación */
  const [dosMeses, setDosMeses] = useState<PersonalMesEvolucion[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { anio, mes } = elegido;
    const anioHoy = new Date().getFullYear();
    const json = (url: string) => fetch(url).then(r => r.json()).catch(() => null);
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    Promise.all([
      json('/api/personal/gastos'),
      json('/api/personal/suscripciones'),
      json(`/api/personal/ahorro?year=${anioHoy}`),
      json(`/api/personal/mes/gastos?anio=${anio}&mes=${mes}`),
      json('/api/personal/evolucion'),
      json('/api/personal/presupuesto/auto'),
      json('/api/personal/estadisticas'),
      json('/api/personal/huchas'),
      json('/api/personal/categorias'),
      json('/api/personal/huchas/historial'),
      json(`/api/personal/evolucion?hasta=${mesParam(elegido)}&n=2`),
    ]).then(([g, s, a, mg, ev, ac, est, hu, cat, hist, dos]) => {
      setGastos(arr(g)); setSuscs(arr(s)); setAutoConfigs(arr(ac)); setEvolucion(arr(ev)); setHuchas(arr(hu)); setCategorias(arr(cat)); setDosMeses(arr(dos));
      setHistorial(arr(hist?.movimientos));
      setAhorro(a && typeof a === 'object' && !Array.isArray(a) && 'meses' in a ? a : null);
      setMesGastos(arr(mg?.gastos));
      setEstadisticas(est && typeof est === 'object' && !Array.isArray(est) && 'categorias' in est ? est : null);
      setLoading(false);
    });
  }, [elegido]);

  const hoy = new Date();
  const mesNombre = MESES[elegido.mes - 1];
  const enCurso = mismoMes(elegido, mesHoy);

  // Mes elegido y el anterior (para comparar)
  const actual = dosMeses.find(e => mismoMes(e, elegido));
  const anterior = dosMeses.find(e => !mismoMes(e, elegido));
  const previo = anterior && (anterior.totalIngresos > 0 || anterior.totalGastos > 0) ? { ingresos: anterior.totalIngresos, gastos: anterior.totalGastos } : null;
  const ingresosMes = actual?.totalIngresos ?? 0;
  const gastosMes = actual?.totalGastos ?? 0;
  // Lo que queda en cuenta: el ahorro neto del mes sale de la cuenta, pero no es un gasto
  // (más lo que se dejó en cuenta al cerrar el mes anterior)
  const balance = (actual?.saldoAnterior ?? 0) + ingresosMes - gastosMes - (actual?.ahorroNeto ?? 0);
  // Con saldo arrastrado del mes anterior, se explica por qué no coincide con ingresos − gastos
  const saldoAnterior = actual?.saldoAnterior ?? 0;
  const arrastre = Math.abs(saldoAnterior) >= 0.005 ? notaArrastre(balance - saldoAnterior, saldoAnterior, nombreMesAnterior(elegido.mes)) : null;
  const hayMovimientos = ingresosMes > 0 || gastosMes > 0 || !!actual?.ahorroNeto;

  // Previsto mensual: fijos + recurrentes (el ahorro no es un gasto)
  const suscCfg: RecurrentesConfig = autoConfigs.find(c => c.tipo === 'suscripciones') ?? { banco: null, categoria: null };
  const suscVirtual = importeVirtualRecurrentes(suscs, suscCfg);
  const presupuestoTotal = gastos.reduce((s, g) => s + g.importe, 0) + suscVirtual;
  const presupuestoConceptos = gastos.length + (suscVirtual > 0 ? (suscCfg.desglose ? vigentes(suscs).filter(r => r.importe > 0).length : 1) : 0);

  // Huchas: lo apartado este mes y el total ahorrado
  const anioActual = hoy.getFullYear();
  const totalHuchas = huchas.reduce((s, h) => s + h.saldo, 0);
  const ahorroAnio = historial.filter(m => m.anio === anioActual).reduce((s, m) => s + m.aportado - m.retirado, 0);
  const metaAnual = ahorro?.objetivo_anual ?? 0;

  // Pagos del mes: gastos con fecha + recurrentes que se cobran este mes (sin repetir los ya anotados)
  const pagos: Pago[] = [
    ...mesGastos.filter(g => g.fecha).map(g => ({ day: Number(g.fecha!.split('-')[2]), nombre: g.concepto, importe: g.importe, tipo: 'gasto' as const })),
    ...suscs.flatMap(s => {
      if (!vigenteEn(s, elegido.anio, elegido.mes)) return [];
      const day = billingDayInMonth(s, elegido.anio, elegido.mes - 1);
      if (day === null || mesGastos.some(g => g.concepto === s.nombre && g.fecha && Number(g.fecha.split('-')[2]) === day)) return [];
      return [{ day, nombre: s.nombre, importe: s.importe, tipo: 'recurrente' as const }];
    }),
  ];

  const v = (x: string) => (loading ? '—' : x);

  return (
    <div className="flex flex-col gap-6 [&_section]:mb-0">
      <PageHeader
        title="Resumen"
        compacto
        subtitle="Tus finanzas personales de un vistazo"
        stackOnMobile
        actions={<>
          <SelectorMes base="/personal" opciones={opciones} elegido={elegido} actual={mesHoy} />
          <BotonEstadisticas href="/personal/estadisticas" />
        </>}
      />

      <Summary
        label={`Queda en cuenta en ${mesNombre.toLowerCase()}`}
        value={loading ? '—' : formatEUR(balance, { signo: balance !== 0 })}
        tone={!hayMovimientos || loading ? 'neutral' : balance < 0 ? 'out' : 'in'}
        note={loading ? 'Cargando…' : hayMovimientos ? <><IngresosGastos ingresos={ingresosMes} gastos={gastosMes} previo={previo} />{arrastre && <span className="block mt-1">{arrastre}</span>}</> : enCurso ? 'Aún no hay movimientos este mes' : `Sin movimientos en ${mesNombre.toLowerCase()}`}
        href={`/personal/mes/${elegido.anio}/${elegido.mes}`}
        stats={[
          { label: 'Previsto', value: v(formatEUR(presupuestoTotal)), tone: 'out', sub: `${presupuestoConceptos} conceptos al mes`, href: '/personal/previsto' },
          { label: 'Recurrentes', value: v(formatEUR(totalMensualRecurrentes(suscs))), sub: `${vigentes(suscs).length} activos · al mes`, href: '/personal/modulos/recurrentes' },
          { label: `Ahorro de ${mesNombre.toLowerCase()}`, value: v(formatEUR(actual?.aportado ?? 0)), tone: 'saving',
            sub: [(actual?.pendiente ?? 0) > 0 ? `${formatEUR(actual!.pendiente)} pendiente` : 'Aportado a huchas', (actual?.retirado ?? 0) > 0 ? `${formatEUR(actual!.retirado)} retirado` : ''].filter(Boolean).join(' · '), href: `/personal/mes/${elegido.anio}/${elegido.mes}` },
          { label: 'Total ahorrado', value: v(formatEUR(totalHuchas)), tone: 'saving',
            sub: `${huchas.length ? `${huchas.length} hucha${huchas.length !== 1 ? 's' : ''}` : 'Sin huchas'} · ${metaAnual > 0 ? `${Math.round((ahorroAnio / metaAnual) * 100)} % de la meta ${anioActual}` : `${formatEUR(ahorroAnio)} en ${anioActual}`}`,
            href: '/personal/modulos/huchas' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 lg:[&>div>section]:h-full lg:[&>section]:h-full">
        <div className="lg:col-span-2 lg:order-last"><ProximosPagos pagos={pagos} scope="personal" anio={elegido.anio} mes={elegido.mes} /></div>
        <div className="lg:col-span-3"><CalendarioPagos pagos={pagos} anio={elegido.anio} mes={elegido.mes} /></div>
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
