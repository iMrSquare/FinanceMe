import { NextResponse } from 'next/server';
import { requireEditor, requireHogar, requireSession, type SessionUser } from './auth';
import { createCuenta, deleteCuenta, fechaSaldoPorDefecto, getCuenta, getCuentas, getCategorias, getHuchas, getMeses, getPersonalCategorias, getPersonalMeses, updateCuenta } from './db';
import { aplicarPorCuenta, proponerPorCuenta, type AccionImport, type LineaImport, type TipoExistente } from './importacion';
import type { MovimientoExtracto, SaldoDia } from './extractos';
import { getCortes, getInicioMes, describirInicioMes } from './inicioMes';
import { desmarcarInicioMes, marcarInicioMes, planInicioMes } from './nomina';
import {
  asignarSinCuenta, cuadrarCuenta, createTransferencia, deleteTransferencia, getCuentaDetalle, getResumenCuentas, getSinCuenta, getTransferencia,
  updateTransferencia, validarTransferencia, type AmbitoCuentas,
} from './cuentas';
import { leerCuenta, leerTransferencia } from './cuentasApi';
import { borrarSaldoBanco, guardarSaldoManual, saldosBanco } from './saldosBanco';
import { conBloqueoTodas } from './conBloqueo';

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
  return conBloqueoTodas({
    /** Cuentas con su saldo actual y proyectado, y lo que aún no está en ninguna cuenta */
    async listar() {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      return NextResponse.json({ cuentas: getResumenCuentas(s.a), sinCuenta: getSinCuenta(s.a), fechaPorDefecto: fechaSaldoPorDefecto(s.a) });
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
      const meses = (s.a ? getPersonalMeses(s.a.userId) : getMeses()).map(m => ({ id: m.id, anio: m.anio, mes: m.mes, bloqueado: m.bloqueado }));
      // Los cobros de nómina que marcan el inicio de cada mes (mes natural → fecha)
      return NextResponse.json({ ...detalle, meses, cortes: getCortes(s.a) });
    },
    /**
     * Asistente para importar el extracto de esta cuenta: { paso: 'proponer', movimientos } devuelve qué hacer
     * con cada uno (en el Mes de su fecha); { paso: 'aplicar', lineas } lo guarda, creando los meses que falten.
     */
    async importar(req: Request, { params }: Ctx) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const cuenta = getCuenta(Number((await params).id), s.a);
      if (!cuenta) return noEncontrada();
      const body = await json(req);
      const texto = (v: unknown, max = 300) => (typeof v === 'string' ? v : '').slice(0, max);
      const fechaOk = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

      if (body.paso === 'aplicar') {
        if (!Array.isArray(body.lineas)) return NextResponse.json({ error: 'Faltan los movimientos' }, { status: 400 });
        const lineas: LineaImport[] = (body.lineas as Record<string, unknown>[]).slice(0, 3000).map(l => {
          const ex = l.existente as { tipo?: unknown; id?: unknown } | null;
          return {
            fecha: fechaOk(l.fecha) ? String(l.fecha) : '', importe: Number(l.importe),
            concepto: texto(l.concepto, 120), concepto_banco: texto(l.concepto_banco), detalle: texto(l.detalle),
            accion: (['gasto', 'ingreso', 'hucha', 'transferencia', 'existente', 'ignorar'].includes(String(l.accion)) ? l.accion : 'ignorar') as AccionImport,
            categoria: texto(l.categoria, 80) || null,
            hucha_id: l.hucha_id != null ? Number(l.hucha_id) : null,
            cuenta_id: l.cuenta_id != null ? Number(l.cuenta_id) : null,
            existente: ex && ['gasto', 'ingreso', 'movimiento', 'transferencia'].includes(String(ex.tipo)) ? { tipo: ex.tipo as TipoExistente, id: Number(ex.id) } : null,
            recordar: l.recordar === true,
            mes: typeof l.mes === 'string' && /^\d{4}-\d{2}$/.test(l.mes) ? l.mes : undefined,
            huella: typeof l.huella === 'string' && /^[0-9a-f]{24}$/.test(l.huella) ? l.huella : undefined,
          };
        });
        const saldos: SaldoDia[] = (Array.isArray(body.saldos) ? body.saldos as Record<string, unknown>[] : []).slice(0, 3000)
          .filter(x => fechaOk(x?.fecha) && Number.isFinite(Number(x?.saldo))).map(x => ({ fecha: String(x.fecha), saldo: Number(x.saldo) }));
        const r = aplicarPorCuenta(s.a, cuenta.nombre, lineas, saldos);
        if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
        return NextResponse.json(r);
      }

      if (!Array.isArray(body.movimientos)) return NextResponse.json({ error: 'Faltan los movimientos' }, { status: 400 });
      const movs: MovimientoExtracto[] = (body.movimientos as Record<string, unknown>[]).slice(0, 3000)
        .filter(m => fechaOk(m.fecha) && Number.isFinite(Number(m.importe)))
        .map(m => ({ fecha: String(m.fecha), importe: Number(m.importe), concepto: texto(m.concepto), detalle: texto(m.detalle) }));
      const { propuestas, meses, claves } = proponerPorCuenta(s.a, cuenta.nombre, movs);
      return NextResponse.json({
        movimientos: movs, propuestas, meses, claves,
        inicio: describirInicioMes(getInicioMes(s.a)),
        huchas: getHuchas(s.a).map(h => ({ id: h.id, nombre: h.nombre, icono: h.icono })),
        categorias: (s.a ? getPersonalCategorias(s.a.userId) : getCategorias('gasto')).filter(c => !c.oculta).map(c => c.nombre),
        cuentas: getCuentas(s.a).map(c => ({ id: c.id, nombre: c.nombre })),
      });
    },
    /**
     * «Cuadrar»: { fecha, saldo } compara el saldo real con el de la app ese día; con { guardar: true } lo guarda
     * como saldo del banco. { borrar: fecha } quita un saldo del banco.
     */
    async cuadrar(req: Request, { params }: Ctx) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const cuenta = getCuenta(Number((await params).id), s.a);
      if (!cuenta) return noEncontrada();
      const b = await json(req);
      if (typeof b.borrar === 'string') return NextResponse.json({ ok: borrarSaldoBanco(cuenta.id, b.borrar) });
      const fecha = typeof b.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.fecha) ? b.fecha : '';
      const saldo = b.saldo === '' || b.saldo == null ? NaN : Number(b.saldo);
      if (!fecha) return NextResponse.json({ error: 'Pon la fecha' }, { status: 400 });
      if (!Number.isFinite(saldo)) return NextResponse.json({ error: 'Escribe el saldo que dice el banco' }, { status: 400 });
      if (b.guardar === true) guardarSaldoManual(cuenta.id, fecha, saldo);
      return NextResponse.json({ ...cuadrarCuenta(s.a, cuenta.id, fecha, saldo), saldos: saldosBanco(cuenta.id).slice(-12).reverse() });
    },
    /** Los saldos del banco guardados de la cuenta (los últimos primero) */
    async saldosBanco(_req: Request, { params }: Ctx) {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      const cuenta = getCuenta(Number((await params).id), s.a);
      if (!cuenta) return noEncontrada();
      return NextResponse.json({ saldos: saldosBanco(cuenta.id).slice(-12).reverse() });
    },
    /** Las cuentas sin saldo (para los selectores) */
    async opciones() {
      const s = await sesion(scope, false); if (s instanceof NextResponse) return s;
      return NextResponse.json(getCuentas(s.a));
    },
    async crear(req: Request) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      const d = leerCuenta(await json(req), true);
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
      const prev = cuentas.find(b => b.id === id)!;
      if (d.suma_en_total === false && (prev.principal || d.principal)) {
        return NextResponse.json({ error: 'La cuenta principal siempre suma en «Dinero en cuentas»' }, { status: 400 });
      }
      updateCuenta(id, s.a, d);
      return NextResponse.json({ ok: true });
    },
    async borrar(_req: Request, { params }: Ctx) {
      const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
      deleteCuenta(Number((await params).id), s.a);
      return NextResponse.json({ ok: true });
    },
  });
}

export function rutasTransferencias(scope: Scope) {
  return conBloqueoTodas({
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
  });
}

/**
 * /personal/nomina: { ingreso_id, paso: 'plan' | 'marcar' | 'quitar' }. Marcar un ingreso como la nómina hace
 * que desde ese día empiece el mes siguiente. Solo en Personal: en Hogar los ingresos no llevan fecha.
 */
/** El ingreso de la cuenta principal que inicia el mes siguiente: { ingreso_id, paso: 'plan' | 'marcar' | 'quitar' } */
export function rutaInicioMes(scope: Scope) {
  return async (req: Request) => {
    const s = await sesion(scope, true); if (s instanceof NextResponse) return s;
    const b = await json(req);
    const id = Number(b.ingreso_id);
    if (!Number.isInteger(id)) return NextResponse.json({ error: 'Petición no válida' }, { status: 400 });
    if (b.paso === 'quitar') return desmarcarInicioMes(s.a, id) ? NextResponse.json({ ok: true }) : noEncontrada();
    const r = b.paso === 'marcar' ? marcarInicioMes(s.a, id) : planInicioMes(s.a, id);
    if ('error' in r) return NextResponse.json({ error: r.error }, { status: 400 });
    return NextResponse.json(r);
  };
}
