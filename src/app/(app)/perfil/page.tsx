import { redirect } from 'next/navigation';

// Mi perfil ahora es una pestaña de Configuración
export default function PerfilPage() {
  redirect('/ajustes?seccion=perfil');
}
