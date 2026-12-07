import { rutasCuentas } from '@/lib/cuentasRutas';

const r = rutasCuentas('hogar');
export const GET = r.listar;
export const POST = r.asignar;
