'use client';
import PageHeader from '@/components/ui/PageHeader';
import TarjetasResumen from '@/components/resumen/TarjetasResumen';
import type { TarjetasResumen as DatosTarjetas } from '@/lib/resumenTarjetas';
import {
  CalendarioPagos, ProximosPagos, RecurrentesResumen, TopCategorias, RegistrosResumen, EvolucionChart, MESES, type Pago,
} from '@/components/resumen/ResumenParts';
import { formatEUR } from '@/lib/format';
import { vigenteEn } from '@/lib/recurrentes';
import { billingDayInMonth } from '@/lib/billing';
import SelectorMes, { BotonEstadisticas } from '@/components/resumen/SelectorMes';
import type { MesRef } from '@/lib/mesesResumen';
import type {
  Fijo, Hucha, HuchaMovimiento, Ahorro, Mes, Gasto, EstadisticasData, RegistroLuz, RegistroAgua, MesBalance, HogarRecurrente,
  Categoria, Ingreso,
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
  /** Aportación prevista de cada persona (ingresos del Previsto) */
  fijosIngreso: Fijo[];
  /** Aportaciones del mes elegido */
  mesIngresos: Ingreso[];
  tarjetas: DatosTarjetas;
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
  categorias: Categoria[];
}

export default function HogarResumenClient({
  elegido, actual: mesHoy, opciones, balanceMes, balancePrevio, anioActual, mesActual, mesGastos, fijosIngreso, mesIngresos, tarjetas, huchas, ahorro,
  estadisticas, registrosLuz, registrosAgua, historial, ahorroAnio, movimientosMes, recurrentes, categorias,
}: Props) {
  const mesNombre = MESES[elegido.mes - 1];

  // Mes elegido y el anterior (para comparar)
  const actual = balanceMes ?? undefined;
  const previo = balancePrevio && (balancePrevio.totalIngresos > 0 || balancePrevio.totalGastos + balancePrevio.totalPrestamos > 0)
    ? { ingresos: balancePrevio.totalIngresos, gastos: balancePrevio.totalGastos + balancePrevio.totalPrestamos } : null;
  const ingresosMes = actual?.totalIngresos ?? 0;
  const gastosMes = (actual?.totalGastos ?? 0) + (actual?.totalPrestamos ?? 0);
  // Aportación de cada persona: sus ingresos del mes («Jose - BBVA» cuenta para «Jose») frente a lo previsto
  const deQuien = (inquilino: string, nombre: string) => {
    const a = inquilino.trim().toLowerCase(), b = nombre.trim().toLowerCase();
    return a === b || a.startsWith(`${b} `) || a.startsWith(`${b}-`);
  };
  const personas = fijosIngreso.map(f => ({ nombre: f.gasto, previsto: f.importe, llegado: mesIngresos.filter(i => deQuien(i.inquilino, f.gasto)).reduce((t, i) => t + i.aportacion, 0) }));
  const faltan = personas.filter(x => x.llegado < 0.005);
  const ingresosSub = !personas.length ? null
    : faltan.length ? `Falta${faltan.length !== 1 ? 'n' : ''} ${faltan.map(x => x.nombre).join(' y ')}`
    : personas.map(x => `${x.nombre} ${formatEUR(x.llegado)}`).join(' · ');

  const totalHuchas = huchas.reduce((s, h) => s + h.saldo, 0);
  const aportadoMes = movimientosMes.filter(m => m.importe > 0).reduce((s, m) => s + m.importe, 0);
  const porVenir = mesGastos.filter(g => !g.cobrado).reduce((t, g) => t + g.importe, 0);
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

      <TarjetasResumen scope="hogar" anio={elegido.anio} mes={elegido.mes} mesNombre={mesNombre.toLowerCase()} hayMes={!!mesActual}
        datos={tarjetas} ingresos={ingresosMes} gastos={gastosMes} previo={previo} porVenir={porVenir} ingresosSub={ingresosSub}
        ahorro={{ aportado: aportadoMes, pendiente: pendienteMes, retirado: retiradoMes }}
        total={{ saldo: totalHuchas, huchas: huchas.length, anio: anioActual, enElAnio: ahorroAnio, meta: ahorro.objetivo_anual }} />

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
