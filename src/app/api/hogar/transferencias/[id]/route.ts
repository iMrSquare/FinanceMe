import { rutasTransferencias } from '@/lib/cuentasRutas';

const r = rutasTransferencias('hogar');
export const GET = r.leer;
export const PUT = r.editar;
export const DELETE = r.borrar;
