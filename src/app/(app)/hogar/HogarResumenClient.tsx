'use client';
import { nombreMesAnterior, notaArrastre } from '@/lib/arrastre';
import PageHeader from '@/components/ui/PageHeader';
import Summary from '@/components/ui/Summary';
import {
  CalendarioPagos, ProximosPagos, RecurrentesResumen, TopCategorias, RegistrosResumen, EvolucionChart, MESES, IngresosGastos, type Pago,
} from '@/components/resumen/ResumenParts';
import { formatEUR } from '@/lib/format';
import { importeVirtualRecurrentes, totalMensualRecurrentes, vigenteEn, vigentes } from '@/lib/recurrentes';
import { billingDayInMonth } from '@/lib/billing';
import SelectorMes, { BotonEstadisticas } from '@/components/resumen/SelectorMes';
import type { MesRef } from '@/lib/mesesResumen';
import type {
  Fijo, Hucha, HuchaMovimiento, Ahorro, Mes, Gasto, EstadisticasData, RegistroLuz, RegistroAgua, MesBalance, HogarRecurrente,
  PresupuestoAutoConfig, Categoria,
} from '@/lib/db';

const fmtNum = (n: number) => n.toLocaleString('es-ES', { maximumFractionDigits: 2 });
const fmtFecha = (iso: string | null) => (iso ? new Date(iso.split('T')[0] + 'T00:00:00').toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }) : null);

function recencyKey(r: { anio: number; fecha_lectura_fin: string | null; fecha_cobro: string | null; id: number }) {
  return `${r.fecha_lectura_fin ?? r.fecha_cobro ?? `${r.anio}-01-01`}#${String(r.id).padStart(8, '0')}`;
}
const ultimo = <T extends { anio: number; fecha_lectura_fin: string | null; fecha_cobro: string | null; id: number }>(l: T[]) =>
  l.length ? [...l].sort((a, b) => recencyKey(b).localeCompare(recencyKey(a)))[0] : null;


interface Props {
  /** Mes que enseña el Resumen y el mes en curso */
  elegido: MesRef;
  actual: MesRef;
  opciones: MesRef[];
  /** Totales del mes elegido y del anterior (null si no existen) */
  balanceMes: MesBalance | null;
  balancePrevio: MesBalance | null;
  anioActual: number;
  mesActual: Mes | null;
  mesGastos: Gasto[];
  fijosGasto: Fijo[];
  huchas: Hucha[];
  ahorro: Ahorro;
  estadisticas: EstadisticasData;
  registrosLuz: RegistroLuz[];
  registrosAgua: RegistroAgua[];
  historial: MesBalance[];
  /** Aportado − retirado de las huchas en el año */
  ahorroAnio: number;
  /** Aportaciones y retiradas del mes en curso */
  movimientosMes: HuchaMovimiento[];
  recurrentes: HogarRecurrente[];
  autoConfigs: PresupuestoAutoConfig[];
  categorias: Categoria[];
}

export default function HogarResumenClient({
  elegido, actual: mesHoy, opciones, balanceMes, balancePrevio, anioActual, mesActual, mesGastos, fijosGasto, huchas, ahorro,
  estadisticas, registrosLuz, registrosAgua, historial, ahorroAnio, movimientosMes, recurrentes, autoConfigs, categorias,
}: Props) {
  const mesNombre = MESES[elegido.mes - 1];

  // Mes elegido y el anterior (para comparar)
  const actual = balanceMes ?? undefined;
  const previo = balancePrevio && (balancePrevio.totalIngresos > 0 || balancePrevio.totalGastos + balancePrevio.totalPrestamos > 0)
    ? { ingresos: balancePrevio.totalIngresos, gastos: balancePrevio.totalGastos + balancePrevio.totalPrestamos } : null;
  const ingresosMes = actual?.totalIngresos ?? 0;
  const gastosMes = (actual?.totalGastos ?? 0) + (actual?.totalPrestamos ?? 0);
  // Lo que queda en cuenta: el ahorro neto del mes sale de la cuenta, pero no es un gasto
  // (más lo que se dejó en cuenta al cerrar el mes anterior)
  const balance = (actual?.saldoAnterior ?? 0) + ingresosMes - gastosMes - (actual?.ahorroNeto ?? 0);
  // Con saldo arrastrado del mes anterior, se explica por qué no coincide con ingresos − gastos
  const saldoAnterior = actual?.saldoAnterior ?? 0;
  const arrastre = Math.abs(saldoAnterior) >= 0.005 ? notaArrastre(balance - saldoAnterior, saldoAnterior, nombreMesAnterior(elegido.mes)) : null;

  // Previsto mensual: fijos + recurrentes (el ahorro no es un gasto)
  const recCfg = autoConfigs.find(c => c.tipo === 'recurrentes') ?? { banco: null, categoria: null, redondeo: 1, desglose: 0 };
  const recVirtual = importeVirtualRecurrentes(recurrentes, recCfg);
  const presupuestoTotal = fijosGasto.reduce((s, f) => s + f.importe, 0) + recVirtual;
  const presupuestoConceptos = fijosGasto.length + (recVirtual > 0 ? (recCfg.desglose ? vigentes(recurrentes).filter(r => r.importe > 0).length : 1) : 0);

  const totalHuchas = huchas.reduce((s, h) => s + h.saldo, 0);
  const aportadoMes = movimientosMes.filter(m => m.importe > 0).reduce((s, m) => s + m.importe, 0);
  const retiradoMes = movimientosMes.filter(m => m.importe < 0).reduce((s, m) => s - m.importe, 0);
  const pendienteMes = movimientosMes.filter(m => !m.hecho && m.importe > 0).reduce((s, m) => s + m.importe, 0);

  // Pagos del mes: gastos con fecha + recurrentes que se cobran este mes (sin repetir los ya anotados)
  const gastoPagos: Pago[] = mesGastos.filter(g => g.fecha)
    .map(g => ({ day: Number(g.fecha!.split('T')[0].split('-')[2]), nombre: g.gasto, importe: g.importe, tipo: 'gasto' as const }));
  const pagos: Pago[] = [
    ...gastoPagos,
    ...recurrentes.flatMap(r => {
      if (!vigenteEn(r, elegido.anio, elegido.mes)) return [];
      const day = billingDayInMonth(r, elegido.anio, elegido.mes - 1);
      if (day === null || gastoPagos.some(g => g.nombre === r.nombre && g.day === day)) return [];
      return [{ day, nombre: r.nombre, importe: r.importe, tipo: 'recurrente' as const }];
    }),
  ];

  const luz = ultimo(registrosLuz);
  const agua = ultimo(registrosAgua);

  return (
    <div className="flex flex-col gap-6 [&_section]:mb-0">
      <PageHeader
        title="Resumen"
        compacto
        subtitle="Las finanzas de la casa de un vistazo"
        stackOnMobile
        actions={<>
          <SelectorMes base="/hogar" opciones={opciones} elegido={elegido} actual={mesHoy} />
          <BotonEstadisticas href="/hogar/estadisticas" />
        </>}
      />

      <Summary
        label={`Queda en cuenta en ${mesNombre.toLowerCase()}`}
        value={mesActual ? formatEUR(balance, { signo: balance !== 0 }) : '—'}
        tone={!mesActual || (ingresosMes === 0 && gastosMes === 0) ? 'neutral' : balance < 0 ? 'out' : 'in'}
        note={mesActual ? <><IngresosGastos ingresos={ingresosMes} gastos={gastosMes} previo={previo} />{arrastre && <span className="block mt-1">{arrastre}</span>}</> : `${mesNombre} aún no está creado`}
        href={`/hogar/mes/${elegido.anio}/${elegido.mes}`}
        stats={[
          { label: 'Previsto', value: formatEUR(presupuestoTotal), tone: 'out', sub: `${presupuestoConceptos} conceptos al mes`, href: '/hogar/previsto' },
          { label: 'Recurrentes', value: formatEUR(totalMensualRecurrentes(recurrentes)), sub: `${vigentes(recurrentes).length} activos · al mes`, href: '/hogar/modulos/recurrentes' },
          { label: `Ahorro de ${mesNombre.toLowerCase()}`, value: mesActual ? formatEUR(aportadoMes) : '—', tone: 'saving',
            sub: !mesActual ? 'Mes sin crear' : [pendienteMes > 0 ? `${formatEUR(pendienteMes)} pendiente` : 'Aportado a huchas', retiradoMes > 0 ? `${formatEUR(retiradoMes)} retirado` : ''].filter(Boolean).join(' · '), href: `/hogar/mes/${elegido.anio}/${elegido.mes}` },
          { label: 'Total ahorrado', value: formatEUR(totalHuchas), tone: 'saving',
            sub: `${huchas.length ? `${huchas.length} hucha${huchas.length !== 1 ? 's' : ''}` : 'Sin huchas'} · ${ahorro.objetivo_anual > 0 ? `${Math.round((ahorroAnio / ahorro.objetivo_anual) * 100)} % de la meta ${anioActual}` : `${formatEUR(ahorroAnio)} en ${anioActual}`}`,
            href: '/hogar/modulos/huchas' },
        ]}
      />

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 lg:[&>div>section]:h-full lg:[&>section]:h-full">
        <div className="lg:col-span-2 lg:order-last"><ProximosPagos pagos={pagos} scope="hogar" anio={elegido.anio} mes={elegido.mes} /></div>
        <div className="lg:col-span-3"><CalendarioPagos pagos={pagos} anio={elegido.anio} mes={elegido.mes} /></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:[&>div>section]:h-full lg:[&>section]:h-full">
        <RecurrentesResumen items={recurrentes} categorias={categorias} scope="hogar" />
        <TopCategorias categorias={estadisticas.categorias} scope="hogar" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6 lg:[&>div>section]:h-full lg:[&>section]:h-full">
        <div className="lg:col-span-2">
          <RegistrosResumen
            luz={luz && { nombre: luz.nombre, importe: luz.importe, fecha: fmtFecha(luz.fecha_cobro ?? luz.fecha_lectura_fin), consumo: luz.kwh != null ? `${fmtNum(luz.kwh)} kWh` : null }}
            agua={agua && { nombre: agua.nombre, importe: agua.importe, fecha: fmtFecha(agua.fecha_cobro ?? agua.fecha_lectura_fin), consumo: agua.m3 != null ? `${fmtNum(agua.m3)} m³` : null }}
          />
        </div>
        <div className="lg:col-span-3">
          <EvolucionChart
            labels={historial.map(h => `${MESES[h.mes - 1].slice(0, 3)} ${h.anio}`)}
            ingresos={historial.map(h => h.totalIngresos)}
            gastos={historial.map(h => h.totalGastos + h.totalPrestamos)}
            ahorro={historial.map(h => h.saldoHuchas)}
          />
        </div>
      </div>
    </div>
  );
}
