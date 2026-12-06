import { redirect } from 'next/navigation';

// El Ahorro anual y los Objetivos de Personal ahora son las Huchas (con su meta anual)
export default function PersonalAhorroAntiguoPage() {
  redirect('/personal/modulos/huchas');
}
