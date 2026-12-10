import { PestanasCategorias } from '@/components/ui/Pestanas';
import GestionView from '@/components/gestion/GestionView';

export const metadata = { title: 'Personal · Categorías' };

export default function GestionPage() {
  return <><PestanasCategorias scope="personal" activa="categorias" /><GestionView scope="personal" /></>;
}
