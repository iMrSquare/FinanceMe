import { NextResponse } from 'next/server';
import { requireEditor, requireHogar, requireSession, type SessionUser } from './auth';
import { createCuenta, deleteCuenta, getCuentas, getMeses, getPersonalMeses, updateCuenta } from './db';
import {
  asignarSinCuenta, createTransferencia, deleteTransferencia, getCuentaDetalle, getResumenCuentas, getSinCuenta, getTransferencia,
  updateTransferencia, validarTransferencia, type AmbitoCuentas,
} from './cuentas';
import { leerCuenta, leerTransferencia } from './cuentasApi';

/**
 * Rutas de Cuentas y Transferencias, iguales en Personal y en Hogar.
 * En Hogar las ve quien ve el Hogar y las cambian editores y administradores.
 */
type Scope = 'personal' | 'hogar';
type Ctx = { params: Promise<{ id: string }> };

async function sesion(scope: Scope, escribir: boolean): Promise<{ a: AmbitoCuentas } | NextResponse> {
  const s: SessionUser | NextResponse = scope === 'personal' ? await requireSession() : escribir ? await requireEditor() : await requireHogar();
  if (s instanceof NextResponse) return s;
  return { a: scope === 'personal' ? { userId: s.id } : null };
}
const json = (r: Request) => r.json().catch(() => ({})) as Promise<Record<string, unknown>>;
const noEncontrada = () => NextResponse.json({ error: 'No encontrada' }, { status: 404 });

export function rutasCuentas(scope: Scope) {
  return {
    /** Cuentas con su saldo actual y proyectado, y lo que aún no está en ninguna cuenta */
    async listar() {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      return NextResponse.json({ cuentas: getResumenCuentas(s.a), sinCuenta: getSinCuenta(s.a) });
    },
    /** { asignar: 'gastos' | 'ingresos', cuenta_id }: pone en esa cuenta lo que no tiene */
    async asignar(req: Request) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const b = await json(req);
      if (b.asignar !== 'gastos' && b.asignar !== 'ingresos') return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
      return NextResponse.json({ ok: true, cambiados: asignarSinCuenta(s.a, Number(b.cuenta_id), b.asignar) });
    },
    async detalle(_req: Request, { params }: Ctx) {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      const detalle = getCuentaDetalle(s.a, Number((await params).id));
      if (!detalle) return noEncontrada();
      // Los meses creados: para apuntar desde la cuenta hace falta que exista el mes y no esté bloqueado
      const meses = (s.a ? getPersonalMeses(s.a.userId) : getMeses()).map(m => ({ anio: m.anio, mes: m.mes, bloqueado: m.bloqueado }));
      return NextResponse.json({ ...detalle, meses });
    },
    /** Las cuentas sin saldo (para los selectores) */
    async opciones() {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      return NextResponse.json(getCuentas(s.a));
    },
    async crear(req: Request) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const d = leerCuenta(await json(req));
      if (typeof d === 'string') return NextResponse.json({ error: d }, { status: 400 });
      if (getCuentas(s.a).some(b => b.nombre.toLowerCase() === d.nombre.toLowerCase())) {
        return NextResponse.json({ error: 'Ya existe una cuenta con ese nombre' }, { status: 409 });
      }
      return NextResponse.json({ ok: true, id: createCuenta(s.a, d) });
    },
    async editar(req: Request, { params }: Ctx) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const id = Number((await params).id);
      const d = leerCuenta(await json(req));
      if (typeof d === 'string') return NextResponse.json({ error: d }, { status: 400 });
      const cuentas = getCuentas(s.a);
      if (!cuentas.some(b => b.id === id)) return noEncontrada();
      if (cuentas.some(b => b.id !== id && b.nombre.toLowerCase() === d.nombre.toLowerCase())) {
        return NextResponse.json({ error: 'Ya existe una cuenta con ese nombre' }, { status: 409 });
      }
      updateCuenta(id, s.a, d);
      return NextResponse.json({ ok: true });
    },
    async borrar(_req: Request, { params }: Ctx) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      deleteCuenta(Number((await params).id), s.a);
      return NextResponse.json({ ok: true });
    },
  };
}

export function rutasTransferencias(scope: Scope) {
  return {
    async crear(req: Request) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const d = leerTransferencia(await json(req));
      const error = validarTransferencia(s.a, d);
      if (error) return NextResponse.json({ error }, { status: 400 });
      return NextResponse.json({ ok: true, id: createTransferencia(s.a, d) }, { status: 201 });
    },
    async leer(_req: Request, { params }: Ctx) {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      const t = getTransferencia(Number((await params).id), s.a);
      return t ? NextResponse.json(t) : noEncontrada();
    },
    async editar(req: Request, { params }: Ctx) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const d = leerTransferencia(await json(req));
      const error = validarTransferencia(s.a, d);
      if (error) return NextResponse.json({ error }, { status: 400 });
      if (!updateTransferencia(Number((await params).id), s.a, d)) return noEncontrada();
      return NextResponse.json({ ok: true });
    },
    async borrar(_req: Request, { params }: Ctx) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      if (!deleteTransferencia(Number((await params).id), s.a)) return noEncontrada();
      return NextResponse.json({ ok: true });
    },
  };
}
