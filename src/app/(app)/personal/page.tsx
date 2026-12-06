import { redirect } from 'next/navigation';
import { getSession } from '@/lib/auth';
import { getMesActual, getPersonalMeses } from '@/lib/db';
import { mesElegido, mesParam, opcionesMes } from '@/lib/mesesResumen';
import InicioPersonalClient from './InicioPersonalClient';

export const metadata = { title: 'Personal · Resumen' };

export default async function InicioPersonalPage({ searchParams }: { searchParams: Promise<{ mes?: string | string[] }> }) {
  const session = await getSession();
  if (!session) redirect('/login');
  const actual = getMesActual();
  const opciones = opcionesMes(getPersonalMeses(session.id), actual);
  const elegido = mesElegido((await searchParams).mes, opciones, actual);
  // La key reinicia el cliente al cambiar de mes, para no mezclar datos de dos meses
  return <InicioPersonalClient key={mesParam(elegido)} elegido={elegido} actual={actual} opciones={opciones} />;
}
