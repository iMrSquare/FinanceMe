import { rutasCuentas } from '@/lib/cuentasRutas';

const r = rutasCuentas('personal');
export const GET = r.listar;
export const POST = r.asignar;
