import { seedDatabase } from '@/lib/seed';
import {
  getMeses, getGastos, getFijos, getAhorro, getHuchas, getAhorroNetoAnio, getMovimientosMes,
  getEstadisticasGastos, getRegistroLuz, getRegistroAgua, getBalanceHistory, getMesActual, getHogarRecurrentes,
  getPresupuestoAutoConfigsHogar, getCategorias,
} from '@/lib/db';
import HogarResumenClient from './HogarResumenClient';

export const metadata = { title: 'Hogar · Resumen' };

export default function HogarPage() {
  seedDatabase();

  const { mes: mesNum, anio: anioNum } = getMesActual();
  const meses = getMeses();
  const mesActual = meses.find(m => m.mes === mesNum && m.anio === anioNum) ?? null;
  const mesGastos = mesActual ? getGastos(mesActual.id) : [];

  const fijosGasto = getFijos('gasto');
  const huchas = getHuchas();
  const ahorro = getAhorro(anioNum);
  const estadisticas = getEstadisticasGastos(6);
  const registrosLuz = getRegistroLuz();
  const registrosAgua = getRegistroAgua();
  const historial = getBalanceHistory(6);
  const recurrentes = getHogarRecurrentes();

  return (
    <HogarResumenClient
      anioActual={anioNum}
      mesActual={mesActual}
      mesGastos={mesGastos}
      fijosGasto={fijosGasto}
      huchas={huchas}
      ahorro={ahorro}
      estadisticas={estadisticas}
      registrosLuz={registrosLuz}
      registrosAgua={registrosAgua}
      historial={historial}
      ahorroAnio={getAhorroNetoAnio(anioNum)}
      movimientosMes={mesActual ? getMovimientosMes(mesActual.id) : []}
      recurrentes={recurrentes}
      autoConfigs={getPresupuestoAutoConfigsHogar()}
      categorias={getCategorias('gasto')}
    />
  );
}
