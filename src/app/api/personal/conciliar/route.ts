import { rutasConciliar } from '@/lib/conciliacionRutas';

const r = rutasConciliar('personal');
export const GET = r.GET;
export const POST = r.POST;
