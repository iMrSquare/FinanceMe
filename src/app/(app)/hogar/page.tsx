import { seedDatabase } from '@/lib/seed';
import {
  getMeses, getGastos, getFijos, getAhorro, getHuchas, getAhorroNetoAnio, getMovimientosMes,
  getEstadisticasGastos, getRegistroLuz, getRegistroAgua, getBalanceHistory, getMesActual, getHogarRecurrentes,
  getCategorias, getIngresos,
} from '@/lib/db';
import { getTarjetasResumen } from '@/lib/resumenTarjetas';
import { mesAnterior, mesElegido, mismoMes, opcionesMes } from '@/lib/mesesResumen';
import HogarResumenClient from './HogarResumenClient';

export const metadata = { title: 'Hogar · Resumen' };

export default async function HogarPage({ searchParams }: { searchParams: Promise<{ mes?: string | string[] }> }) {
  seedDatabase();

  const hoy = getMesActual();
  const anioNum = hoy.anio;
  const meses = getMeses();
  const opciones = opcionesMes(meses, hoy);
  const elegido = mesElegido((await searchParams).mes, opciones, hoy);
  const mesActual = meses.find(m => mismoMes(m, elegido)) ?? null;
  const mesPrevio = meses.find(m => mismoMes(m, mesAnterior(elegido))) ?? null;
  const mesGastos = mesActual ? getGastos(mesActual.id) : [];

  const huchas = getHuchas();
  const ahorro = getAhorro(anioNum);
  const estadisticas = getEstadisticasGastos(6);
  const registrosLuz = getRegistroLuz();
  const registrosAgua = getRegistroAgua();
  // Todos los meses: los 6 últimos para la gráfica, y el elegido y el anterior para las cifras
  const historialTodo = getBalanceHistory(Math.max(meses.length, 1));
  const historial = historialTodo.slice(-6);
  const balanceMes = mesActual ? historialTodo.find(h => h.id === mesActual.id) ?? null : null;
  const balancePrevio = mesPrevio ? historialTodo.find(h => h.id === mesPrevio.id) ?? null : null;
  const recurrentes = getHogarRecurrentes();

  return (
    <HogarResumenClient
      elegido={elegido}
      actual={hoy}
      opciones={opciones}
      balanceMes={balanceMes}
      balancePrevio={balancePrevio}
      anioActual={anioNum}
      mesActual={mesActual}
      mesGastos={mesGastos}
      fijosIngreso={getFijos('ingreso')}
      mesIngresos={mesActual ? getIngresos(mesActual.id) : []}
      tarjetas={getTarjetasResumen(null, elegido.anio, elegido.mes)}
      huchas={huchas}
      ahorro={ahorro}
      estadisticas={estadisticas}
      registrosLuz={registrosLuz}
      registrosAgua={registrosAgua}
      historial={historial}
      ahorroAnio={getAhorroNetoAnio(anioNum)}
      movimientosMes={mesActual ? getMovimientosMes(mesActual.id) : []}
      recurrentes={recurrentes}
      categorias={getCategorias('gasto')}
    />
  );
}
