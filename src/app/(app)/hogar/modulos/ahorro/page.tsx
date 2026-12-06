import { redirect } from 'next/navigation';

// El Ahorro anual de Hogar ahora es la meta anual de Huchas
export default function HogarAhorroPage() {
  redirect('/hogar/modulos/huchas');
}
