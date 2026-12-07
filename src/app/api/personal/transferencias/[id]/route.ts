import { rutasTransferencias } from '@/lib/cuentasRutas';

const r = rutasTransferencias('personal');
export const GET = r.leer;
export const PUT = r.editar;
export const DELETE = r.borrar;
