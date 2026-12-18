import { rutasCuentas } from '@/lib/cuentasRutas';

const r = rutasCuentas('personal');
export const GET = r.saldosBanco;
export const POST = r.cuadrar;
