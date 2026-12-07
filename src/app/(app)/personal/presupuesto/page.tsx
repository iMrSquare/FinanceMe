import { redirect } from 'next/navigation';

// El Presupuesto pasó a llamarse Previsto (v0.2.0): los enlaces antiguos llevan allí
export default function Page() {
  redirect('/personal/previsto');
}
