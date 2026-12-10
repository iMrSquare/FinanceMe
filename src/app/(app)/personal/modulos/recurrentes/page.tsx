import { redirect } from 'next/navigation';

/** Ahora es una pestaña del Plan */
export default function Redirigir() {
  redirect('/personal/plan?ver=recurrentes');
}
