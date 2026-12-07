import { NextResponse } from 'next/server';
import { requireEditor, requireHogar, requireSession } from '@/lib/auth';
import {
  createHucha, getHucha, getHuchas, updateHucha, deleteHucha,
  createMovimiento, getMovimiento, getMovimientosMes, getMovimientosHucha, updateMovimiento, deleteMovimiento, setMovimientoHecho,
  getAhorroPrevisto, getAhorroPrevistoLinea, createAhorroPrevisto, updateAhorroPrevisto, deleteAhorroPrevisto,
  getHuchasPorMes, getMeses, getPersonalMeses, isMesBloqueado, mesDelAmbito, cerrarMes,
  getCategorias, getPersonalCategorias, getPersonalBancos,
  type Ambito,
} from '@/lib/db';
import { proponerImportacion, aplicarImportacion, type AccionImport, type LineaImport, type TipoExistente } from '@/lib/importacion';
import type { MovimientoExtracto } from '@/lib/extractos';
import { parseHuchaBody, parseMovimientoBody, parsePrevistoBody } from '@/lib/huchas';
import { formatEUR } from '@/lib/format';

/**
 * Rutas de huchas compartidas por Hogar y Personal. En Hogar las huchas son de la casa
 * (los visores solo leen); en Personal, de quien ha iniciado sesión.
 */
export type Lugar = 'hogar' | 'personal';
type Ctx = { params: Promise<{ id: string }> };

async function ambito(lugar: Lugar, editar: boolean): Promise<Ambito | NextResponse> {
  const auth = lugar === 'hogar' ? await (editar ? requireEditor() : requireHogar()) : await requireSession();
  if (auth instanceof NextResponse) return auth;
  return lugar === 'hogar' ? null : { userId: auth.id };
}
const error = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status });

// ── /huchas ────────────────────────────────────────────────────────────────
export function rutasHuchas(lugar: Lugar) {
  return {
    async GET() {
      const a = await ambito(lugar, false);
      if (a instanceof NextResponse) return a;
      return NextResponse.json(getHuchas(a));
    },
    async POST(request: Request) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const parsed = parseHuchaBody(await request.json().catch(() => ({})));
      if (!parsed.ok) return error(parsed.error);
      return NextResponse.json(getHucha(createHucha(parsed.data, a), a), { status: 201 });
    },
  };
}

// ── /huchas/[id] ───────────────────────────────────────────────────────────
export function rutasHucha(lugar: Lugar) {
  return {
    async PUT(request: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const id = Number((await params).id);
      const parsed = parseHuchaBody(await request.json().catch(() => ({})));
      if (!parsed.ok) return error(parsed.error);
      if (!updateHucha(id, parsed.data, a)) return error('Hucha no encontrada', 404);
      return NextResponse.json(getHucha(id, a));
    },
    async DELETE(_request: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      if (!deleteHucha(Number((await params).id), a)) return error('Hucha no encontrada', 404);
      return NextResponse.json({ ok: true });
    },
  };
}

// ── /huchas/historial ──────────────────────────────────────────────────────
/** Aportado/retirado por hucha y mes, y los meses creados, para la gráfica de Huchas */
export function rutasHistorial(lugar: Lugar) {
  return {
    async GET() {
      const a = await ambito(lugar, false);
      if (a instanceof NextResponse) return a;
      const meses = a ? getPersonalMeses(a.userId) : getMeses();
      return NextResponse.json({ movimientos: getHuchasPorMes(a), meses: meses.map(m => ({ anio: m.anio, mes: m.mes })) });
    },
  };
}

// ── /huchas/movimientos ────────────────────────────────────────────────────
export function rutasMovimientos(lugar: Lugar) {
  return {
    async GET(request: Request) {
      const a = await ambito(lugar, false);
      if (a instanceof NextResponse) return a;
      const q = new URL(request.url).searchParams;
      // ?hucha_id=: todos los movimientos de una hucha y los meses donde se puede apuntar (página de Huchas)
      const huchaId = Number(q.get('hucha_id'));
      if (huchaId) {
        if (!getHucha(huchaId, a)) return error('Hucha no encontrada', 404);
        const meses = a ? getPersonalMeses(a.userId) : getMeses();
        return NextResponse.json({
          movimientos: getMovimientosHucha(huchaId, a),
          meses: meses.map(m => ({ id: m.id, anio: m.anio, mes: m.mes, bloqueado: !!m.bloqueado })),
        });
      }
      const mesId = Number(q.get('mes_id'));
      if (!mesId) return error('mes_id requerido');
      return NextResponse.json(getMovimientosMes(mesId, a));
    },
    async POST(request: Request) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const body = await request.json().catch(() => ({}));
      const mesId = Number(body.mes_id);
      if (!mesId || !mesDelAmbito(mesId, a)) return error('Mes no encontrado', 404);
      // forzar: desde la página de la hucha, tras avisar, se puede apuntar en un mes bloqueado
      if (body.forzar !== true && isMesBloqueado(mesId, a)) return error('Este mes está bloqueado', 403);
      const parsed = parseMovimientoBody(body);
      if (!parsed.ok) return error(parsed.error);
      const hucha = getHucha(parsed.data.hucha_id, a);
      if (!hucha) return error('Hucha no encontrada', 404);
      if (hucha.saldo + parsed.data.importe < -0.005) return error(`En «${hucha.nombre}» solo hay ${formatEUR(hucha.saldo)}`);
      const id = createMovimiento(mesId, parsed.data, a);
      return NextResponse.json(getMovimiento(id, a), { status: 201 });
    },
  };
}

// ── /huchas/movimientos/[id] ───────────────────────────────────────────────
export function rutasMovimiento(lugar: Lugar) {
  /** forzar: desde la página de la hucha, tras avisar, se cambian también los de meses bloqueados */
  async function cargar(params: Ctx['params'], a: Ambito, forzar = false) {
    const mov = getMovimiento(Number((await params).id), a);
    if (!mov) return error('Movimiento no encontrado', 404);
    if (!forzar && isMesBloqueado(mov.mes_id, a)) return error('Este mes está bloqueado', 403);
    return mov;
  }
  return {
    async PUT(request: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const body = await request.json().catch(() => ({}));
      const forzar = body.forzar === true;
      const mov = await cargar(params, a, forzar);
      if (mov instanceof NextResponse) return mov;
      const parsed = parseMovimientoBody(body);
      if (!parsed.ok) return error(parsed.error);
      const hucha = getHucha(parsed.data.hucha_id, a);
      if (!hucha) return error('Hucha no encontrada', 404);
      // Cambiar de mes (desde la página de la hucha): el nuevo tiene que ser del ámbito y estar abierto
      const nuevoMes = body.mes_id != null && Number(body.mes_id) !== mov.mes_id ? Number(body.mes_id) : undefined;
      if (nuevoMes != null) {
        if (!mesDelAmbito(nuevoMes, a)) return error('Mes no encontrado', 404);
        if (!forzar && isMesBloqueado(nuevoMes, a)) return error('Ese mes está bloqueado', 403);
      }
      // Una aportación prevista aún sin hacer no toca el saldo: se puede cambiar libremente
      const cuenta = mov.hecho === 1;
      // Saldo de la hucha sin este movimiento, si ya era suyo y contaba
      const disponible = hucha.saldo - (cuenta && mov.hucha_id === hucha.id ? mov.importe : 0);
      if (cuenta && disponible + parsed.data.importe < -0.005) return error(`En «${hucha.nombre}» solo hay ${formatEUR(disponible)}`);
      // Cambiar la hucha de origen no puede dejar en negativo la anterior
      if (cuenta && mov.hucha_id !== hucha.id) {
        const anterior = getHucha(mov.hucha_id, a);
        if (anterior && anterior.saldo - mov.importe < -0.005) return error(`«${anterior.nombre}» se quedaría en negativo`);
      }
      updateMovimiento(mov.id, parsed.data, a, nuevoMes);
      return NextResponse.json(getMovimiento(mov.id, a));
    },
    async DELETE(request: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const mov = await cargar(params, a, new URL(request.url).searchParams.get('forzar') === '1');
      if (mov instanceof NextResponse) return mov;
      const hucha = getHucha(mov.hucha_id, a);
      // Borrar una aportación ya gastada dejaría la hucha en negativo
      if (hucha && mov.hecho === 1 && hucha.saldo - mov.importe < -0.005) {
        return error(`«${hucha.nombre}» se quedaría en negativo: borra antes la retirada`);
      }
      deleteMovimiento(mov.id, a);
      return NextResponse.json({ ok: true });
    },
    /** Marca una aportación como hecha (cuenta en el saldo) o pendiente */
    async PATCH(request: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const mov = await cargar(params, a);
      if (mov instanceof NextResponse) return mov;
      const { hecho } = await request.json().catch(() => ({}));
      if (typeof hecho !== 'boolean') return error('hecho requerido');
      if (hecho !== (mov.hecho === 1)) {
        const hucha = getHucha(mov.hucha_id, a);
        // Quitar una aportación hecha (o añadir una retirada) no puede dejar la hucha en negativo
        const cambio = hecho ? mov.importe : -mov.importe;
        if (hucha && hucha.saldo + cambio < -0.005) return error(`«${hucha.nombre}» se quedaría en negativo`);
        setMovimientoHecho(mov.id, hecho, a);
      }
      return NextResponse.json(getMovimiento(mov.id, a));
    },
  };
}

// ── /huchas/previsto ───────────────────────────────────────────────────────
export function rutasPrevistos(lugar: Lugar) {
  return {
    async GET() {
      const a = await ambito(lugar, false);
      if (a instanceof NextResponse) return a;
      return NextResponse.json(getAhorroPrevisto(a));
    },
    async POST(request: Request) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const parsed = parsePrevistoBody(await request.json().catch(() => ({})));
      if (!parsed.ok) return error(parsed.error);
      if (!getHucha(parsed.data.hucha_id, a)) return error('Hucha no encontrada', 404);
      return NextResponse.json(getAhorroPrevistoLinea(createAhorroPrevisto(parsed.data, a), a), { status: 201 });
    },
  };
}

// ── /huchas/previsto/[id] ──────────────────────────────────────────────────
export function rutasPrevisto(lugar: Lugar) {
  return {
    async PUT(request: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const id = Number((await params).id);
      const parsed = parsePrevistoBody(await request.json().catch(() => ({})));
      if (!parsed.ok) return error(parsed.error);
      if (!getHucha(parsed.data.hucha_id, a)) return error('Hucha no encontrada', 404);
      if (!updateAhorroPrevisto(id, parsed.data, a)) return error('Línea no encontrada', 404);
      return NextResponse.json(getAhorroPrevistoLinea(id, a));
    },
    async DELETE(_request: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      if (!deleteAhorroPrevisto(Number((await params).id), a)) return error('Línea no encontrada', 404);
      return NextResponse.json({ ok: true });
    },
  };
}

// ── cierre del mes ─────────────────────────────────────────────────────────
/**
 * Cierra el mes (y lo bloquea). Body: { hucha_id?, importe? }: con hucha, manda esa parte
 * del sobrante a la hucha (o la retira de ella si el mes cierra en negativo); lo que quede
 * en cuenta pasa al mes siguiente como «Saldo del mes anterior».
 */
export function rutaCierre(lugar: Lugar) {
  return {
    async POST(req: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const mesId = Number((await params).id);
      if (!mesDelAmbito(mesId, a)) return error('Mes no encontrado', 404);
      const body = await req.json().catch(() => ({}));
      const hucha = body?.hucha_id != null ? { hucha_id: Number(body.hucha_id), importe: Number(body.importe) } : null;
      const r = cerrarMes(mesId, hucha, a);
      if ('error' in r) return error(r.error);
      return NextResponse.json({ ok: true });
    },
  };
}

// ── /mes/[id]/importar (asistente de importación de extractos) ─────────────
const texto = (v: unknown, max = 300) => (typeof v === 'string' ? v : '').slice(0, max);
const fechaOk = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export function rutaImportar(lugar: Lugar) {
  return {
    async POST(req: Request, { params }: Ctx) {
      const a = await ambito(lugar, true);
      if (a instanceof NextResponse) return a;
      const mesId = Number((await params).id);
      if (!mesDelAmbito(mesId, a)) return error('Mes no encontrado', 404);
      if (isMesBloqueado(mesId, a)) return error('El mes está bloqueado');
      const body = await req.json().catch(() => ({}));
      if (!Array.isArray(body?.movimientos) && !Array.isArray(body?.lineas)) return error('Faltan los movimientos');

      if (body.paso === 'aplicar') {
        const lineas: LineaImport[] = (body.lineas as Record<string, unknown>[]).slice(0, 2000).map(l => {
          const ex = l.existente as { tipo?: unknown; id?: unknown } | null;
          return {
            fecha: fechaOk(l.fecha) ? String(l.fecha) : '', importe: Number(l.importe),
            concepto: texto(l.concepto, 120), concepto_banco: texto(l.concepto_banco), detalle: texto(l.detalle),
            accion: (['gasto', 'ingreso', 'hucha', 'transferencia', 'existente', 'ignorar'].includes(String(l.accion)) ? l.accion : 'ignorar') as AccionImport,
            categoria: texto(l.categoria, 80) || null,
            hucha_id: l.hucha_id != null ? Number(l.hucha_id) : null,
            cuenta_id: l.cuenta_id != null ? Number(l.cuenta_id) : null,
            existente: ex && ['gasto', 'prestamo', 'ingreso', 'movimiento', 'transferencia'].includes(String(ex.tipo)) ? { tipo: ex.tipo as TipoExistente, id: Number(ex.id) } : null,
            recordar: l.recordar === true,
          };
        });
        const r = aplicarImportacion(mesId, a, texto(body.banco, 80) || null, lineas);
        if ('error' in r) return error(r.error);
        return NextResponse.json(r);
      }

      const movs: MovimientoExtracto[] = (body.movimientos as Record<string, unknown>[]).slice(0, 2000)
        .filter(m => fechaOk(m.fecha) && Number.isFinite(Number(m.importe)))
        .map(m => ({ fecha: String(m.fecha), importe: Number(m.importe), concepto: texto(m.concepto), detalle: texto(m.detalle) }));
      const userId = a?.userId;
      const bancos = userId != null ? getPersonalBancos(userId).map(b => ({ id: b.id, nombre: b.nombre })) : getCategorias('prestamo').map(b => ({ id: b.id, nombre: b.nombre }));
      // El banco del extracto: el que se haya elegido o, si no, el que encaje con el formato reconocido
      const formato = texto(body.formato, 40).toLowerCase();
      const banco = texto(body.banco, 80) || (formato && formato !== 'generico' ? bancos.find(b => b.nombre.toLowerCase().includes(formato))?.nombre : '') || null;
      return NextResponse.json({
        propuestas: proponerImportacion(mesId, a, movs, banco),
        huchas: getHuchas(a).map(h => ({ id: h.id, nombre: h.nombre, emoji: h.emoji })),
        categorias: (userId != null ? getPersonalCategorias(userId) : getCategorias('gasto')).filter(c => !c.oculta).map(c => c.nombre),
        bancos: bancos.map(b => b.nombre),
        banco,
        // En Personal las cuentas sirven para las transferencias entre ellas
        cuentas: userId != null ? bancos : [],
      });
    },
  };
}
