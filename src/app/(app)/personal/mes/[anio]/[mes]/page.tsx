import { getSession } from '@/lib/auth';
import { redirect } from 'next/navigation';
import {
  getPersonalMeses, personalMesExists, getPersonalMes,
  getPersonalGastosMes, getPersonalIngresosMes,
  getPersonalCategorias, getPersonalBancos, getPersonalGastos, getPersonalIngresosFijos,
  getHuchas, getMovimientosMes, getCuentaMeses, getCierrePendiente, miembroQueEnlaza,
} from '@/lib/db';
import MesPersonalClient from './MesPersonalClient';

interface Props { params: Promise<{ anio: string; mes: string }> }

export async function generateMetadata({ params }: Props) {
  const { anio, mes } = await params;
  const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
  return { title: `Personal · ${MESES[Number(mes) - 1]} ${anio}` };
}

export default async function MesPersonalPage({ params }: Props) {
  const session = await getSession();
  if (!session) redirect('/login');

  const { anio: anioStr, mes: mesStr } = await params;
  const anio = Number(anioStr);
  const mes = Number(mesStr);

  const meses = getPersonalMeses(session.id);
  const mesExists = personalMesExists(session.id, mes, anio);

  // If this month doesn't exist but others do, go to the most recent one
  if (!mesExists && meses.length > 0) {
    redirect(`/personal/mes/${meses[0].anio}/${meses[0].mes}`);
  }

  const gastos    = mesExists ? getPersonalGastosMes(session.id, anio, mes)   : [];
  const ingresos  = mesExists ? getPersonalIngresosMes(session.id, anio, mes) : [];
  const categorias  = getPersonalCategorias(session.id);
  const bancos      = getPersonalBancos(session.id);
  const gastosFijos = getPersonalGastos(session.id);
  const ingresosFijos = getPersonalIngresosFijos(session.id);
  const mesObj = mesExists ? getPersonalMes(session.id, mes, anio) : undefined;
  const bloqueado = !!mesObj?.bloqueado;
  const ambito = { userId: session.id };
  const movimientos = mesObj ? getMovimientosMes(mesObj.id, ambito) : [];
  const huchas = getHuchas(ambito).map(h => ({ id: h.id, nombre: h.nombre, icono: h.icono, saldo: h.saldo, cuenta_id: h.cuenta_id ?? null }));
  const cuenta = mesObj ? getCuentaMeses(ambito).get(mesObj.id) : undefined;
  const pendiente = mesObj ? getCierrePendiente(mes, anio, ambito) : null;

  return (
    <MesPersonalClient
      enlaceHogar={typeof miembroQueEnlaza(session.id) !== 'string'}
      anio={anio}
      mes={mes}
      mesExists={mesExists}
      bloqueado={bloqueado}
      meses={meses}
      gastos={gastos}
      ingresos={ingresos}
      categorias={categorias}
      bancos={bancos}
      gastosFijos={gastosFijos}
      ingresosFijos={ingresosFijos}
      mesId={mesObj?.id ?? null}
      movimientos={movimientos}
      huchas={huchas}
      saldoAnterior={cuenta?.saldoAnterior ?? 0}
      cierreAplica={!!cuenta?.aplica}
      cierrePendiente={pendiente ? { mes_id: pendiente.mes_id, mes: pendiente.mes, anio: pendiente.anio, queda: pendiente.queda } : null}
    />
  );
}
