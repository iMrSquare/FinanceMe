/** Pestañas de Configuración (/ajustes?seccion=…). Las de administrador solo las ve quien lo es */
export const SECCIONES_CONFIG = [
  { id: 'perfil', label: 'Perfil', admin: false },
  { id: 'cuenta', label: 'Cuenta', admin: false },
  { id: 'apariencia', label: 'Tema', admin: false },
  { id: 'mes', label: 'Inicio de mes', admin: false },
  { id: 'datos', label: 'Importar y exportar', admin: false },
  { id: 'integraciones', label: 'Integraciones', admin: false },
  { id: 'usuarios', label: 'Usuarios', admin: true },
  { id: 'actualizaciones', label: 'Actualizaciones', admin: true },
] as const;

export type SeccionConfig = (typeof SECCIONES_CONFIG)[number]['id'];
