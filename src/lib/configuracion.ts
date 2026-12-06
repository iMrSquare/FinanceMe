/** Pestañas de Configuración (/ajustes?seccion=…). Las de administrador solo las ve quien lo es */
export const SECCIONES_CONFIG = [
  { id: 'perfil', label: 'Mi perfil', admin: false },
  { id: 'cuenta', label: 'Mi cuenta', admin: false },
  { id: 'apariencia', label: 'Apariencia', admin: false },
  { id: 'datos', label: 'Importar y exportar', admin: false },
  { id: 'usuarios', label: 'Usuarios', admin: true },
  { id: 'copias', label: 'Copias', admin: true },
  { id: 'actualizaciones', label: 'Actualizaciones', admin: true },
] as const;

export type SeccionConfig = (typeof SECCIONES_CONFIG)[number]['id'];
