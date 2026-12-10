import { PestanasCategorias } from '@/components/ui/Pestanas';
import ReglasView from '@/components/reglas/ReglasView';

export const metadata = { title: 'Personal · Reglas' };

export default function ReglasPage() {
  return <><PestanasCategorias scope="personal" activa="reglas" /><ReglasView scope="personal" /></>;
}
