'use client';
import { useEffect, useState } from 'react';
import { billingDayInMonth } from '@/lib/billing';
import { vigenteEn } from '@/lib/recurrentes';
import PageHeader from '@/components/ui/PageHeader';
import TarjetasResumen from '@/components/resumen/TarjetasResumen';
import type { TarjetasResumen as DatosTarjetas } from '@/lib/resumenTarjetas';
import { CalendarioPagos, ProximosPagos, RecurrentesResumen, TopCategorias, EvolucionChart, MESES, type Pago } from '@/components/resumen/ResumenParts';
import SelectorMes, { BotonEstadisticas } from '@/components/resumen/SelectorMes';
import { mesParam, mismoMes, type MesRef } from '@/lib/mesesResumen';
import type {
  PersonalGastoMes, PersonalSuscripcion, PersonalAhorro, Hucha, HuchaMesTotal,
  PersonalMesEvolucion, EstadisticasData, PersonalCategoria,
} from '@/lib/db';


export default function InicioPersonalClient({ elegido, actual: mesHoy, opciones }: { elegido: MesRef; actual: MesRef; opciones: MesRef[] }) {
  const [suscs, setSuscs] = useState<PersonalSuscripcion[]>([]);
  const [ahorro, setAhorro] = useState<PersonalAhorro | null>(null);
  const [huchas, setHuchas] = useState<Hucha[]>([]);
  const [historial, setHistorial] = useState<HuchaMesTotal[]>([]);
  const [mesGastos, setMesGastos] = useState<PersonalGastoMes[]>([]);
  const [categorias, setCategorias] = useState<PersonalCategoria[]>([]);
  const [estadisticas, setEstadisticas] = useState<EstadisticasData | null>(null);
  const [evolucion, setEvolucion] = useState<PersonalMesEvolucion[]>([]);
  /** El mes elegido y el anterior, para las cifras y la comparación */
  const [dosMeses, setDosMeses] = useState<PersonalMesEvolucion[]>([]);
  const [tarjetas, setTarjetas] = useState<DatosTarjetas | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const { anio, mes } = elegido;
    const anioHoy = new Date().getFullYear();
    const json = (url: string) => fetch(url).then(r => r.json()).catch(() => null);
    const arr = <T,>(x: unknown) => (Array.isArray(x) ? x : []) as T[];
    Promise.all([
      json('/api/personal/suscripciones'),
      json(`/api/personal/ahorro?year=${anioHoy}`),
      json(`/api/personal/mes/gastos?anio=${anio}&mes=${mes}`),
      json('/api/personal/evolucion'),
      json('/api/personal/estadisticas'),
      json('/api/personal/huchas'),
      json('/api/personal/categorias'),
      json('/api/personal/huchas/historial'),
      json(`/api/personal/evolucion?hasta=${mesParam(elegido)}&n=2`),
      json(`/api/personal/resumen?mes=${mesParam(elegido)}`),
    ]).then(([s, a, mg, ev, est, hu, cat, hist, dos, tj]) => {
      setTarjetas(tj && typeof tj === 'object' && 'cuentas' in tj ? tj : null);
      setSuscs(arr(s)); setEvolucion(arr(ev)); setHuchas(arr(hu)); setCategorias(arr(cat)); setDosMeses(arr(dos));
      setHistorial(arr(hist?.movimientos));
      setAhorro(a && typeof a === 'object' && !Array.isArray(a) && 'meses' in a ? a : null);
      setMesGastos(arr(mg?.gastos));
      setEstadisticas(est && typeof est === 'object' && !Array.isArray(est) && 'categorias' in est ? est : null);
      setLoading(false);
    });
  }, [elegido]);

  const hoy = new Date();
  const mesNombre = MESES[elegido.mes - 1];

  // Mes elegido y el anterior (para comparar)
  const actual = dosMeses.find(e => mismoMes(e, elegido));
  const anterior = dosMeses.find(e => !mismoMes(e, elegido));
  const previo = anterior && (anterior.totalIngresos > 0 || anterior.totalGastos > 0) ? { ingresos: anterior.totalIngresos, gastos: anterior.totalGastos } : null;
  const ingresosMes = actual?.totalIngresos ?? 0;
  const gastosMes = actual?.totalGastos ?? 0;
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

      <TarjetasResumen scope="personal" anio={elegido.anio} mes={elegido.mes} mesNombre={mesNombre.toLowerCase()} hayMes={!!actual} cargando={loading}
        datos={tarjetas} ingresos={ingresosMes} gastos={gastosMes} previo={previo}
        porVenir={mesGastos.filter(g => !g.cobrado).reduce((t, g) => t + g.importe, 0)}
        ahorro={{ aportado: actual?.aportado ?? 0, pendiente: actual?.pendiente ?? 0, retirado: actual?.retirado ?? 0 }}
        total={{ saldo: totalHuchas, huchas: huchas.length, anio: anioActual, enElAnio: ahorroAnio, meta: metaAnual }} />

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
