import { getAhorroPrevisto, getHuchas, getFijos, getCategorias, getPresupuestoAutoConfigsHogar, getHogarRecurrentes } from '@/lib/db';
import { getSession, canEdit } from '@/lib/auth';
import PresupuestoHogarClient from './PresupuestoHogarClient';

export const metadata = { title: 'Hogar · Presupuesto' };

export default async function HogarPresupuestoPage() {
  const session = await getSession();
  const editable = canEdit(session?.role ?? 'visor');

  const gastosFijos = getFijos('gasto');
  const ingresosFijos = getFijos('ingreso');
  const catGasto = getCategorias('gasto');
  const catPrestamo = getCategorias('prestamo');
  const autoConfigs = getPresupuestoAutoConfigsHogar();
  const recurrentes = getHogarRecurrentes();

  return (
    <PresupuestoHogarClient
      gastosFijos={gastosFijos}
      ingresosFijos={ingresosFijos}
      catGasto={catGasto}
      catPrestamo={catPrestamo}
      autoConfigs={autoConfigs}
      recurrentes={recurrentes}
      huchas={getHuchas()}
      ahorroPrevisto={getAhorroPrevisto()}
      canEdit={editable}
    />
  );
}
