import { rutasCuentas } from '@/lib/cuentasRutas';

const r = rutasCuentas('hogar');
export const PUT = r.editar;
export const DELETE = r.borrar;
