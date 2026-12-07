import { rutasCuentas } from '@/lib/cuentasRutas';

const r = rutasCuentas('personal');
export const PUT = r.editar;
export const DELETE = r.borrar;
