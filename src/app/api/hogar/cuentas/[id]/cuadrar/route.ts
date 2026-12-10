import { rutasCuentas } from '@/lib/cuentasRutas';

const r = rutasCuentas('hogar');
export const GET = r.saldosBanco;
export const POST = r.cuadrar;
