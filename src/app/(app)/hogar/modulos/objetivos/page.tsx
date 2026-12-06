import { redirect } from 'next/navigation';

// Los Objetivos de Hogar ahora son Huchas
export default function HogarObjetivosPage() {
  redirect('/hogar/modulos/huchas');
}
