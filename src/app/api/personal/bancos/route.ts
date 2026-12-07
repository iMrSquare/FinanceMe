import { rutasCuentas } from '@/lib/cuentasRutas';

// Las cuentas, sin saldo, para los selectores; y alta de una cuenta
const r = rutasCuentas('personal');
export const GET = r.opciones;
export const POST = r.crear;
