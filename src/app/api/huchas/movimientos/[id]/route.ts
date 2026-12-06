import { NextResponse } from 'next/server';
import { requireEditor } from '@/lib/auth';
import { deleteMovimiento, getHucha, getMovimiento, isMesBloqueado, setMovimientoHecho, updateMovimiento } from '@/lib/db';
import { parseMovimientoBody } from '@/lib/huchas';
import { formatEUR } from '@/lib/format';

async function cargar(params: Promise<{ id: string }>) {
  const mov = getMovimiento(Number((await params).id));
  if (!mov) return NextResponse.json({ error: 'Movimiento no encontrado' }, { status: 404 });
  if (isMesBloqueado(mov.mes_id)) return NextResponse.json({ error: 'Este mes está bloqueado' }, { status: 403 });
  return mov;
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const mov = await cargar(params);
  if (mov instanceof NextResponse) return mov;
  const parsed = parseMovimientoBody(await request.json().catch(() => ({})));
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const hucha = getHucha(parsed.data.hucha_id);
  if (!hucha) return NextResponse.json({ error: 'Hucha no encontrada' }, { status: 404 });
  // Una aportación prevista aún sin hacer no toca el saldo: se puede cambiar libremente
  const cuenta = mov.hecho === 1;
  // Saldo de la hucha sin este movimiento, si ya era suyo y contaba
  const disponible = hucha.saldo - (cuenta && mov.hucha_id === hucha.id ? mov.importe : 0);
  if (cuenta && disponible + parsed.data.importe < -0.005) {
    return NextResponse.json({ error: `En «${hucha.nombre}» solo hay ${formatEUR(disponible)}` }, { status: 400 });
  }
  // Cambiar la hucha de origen no puede dejar en negativo la anterior
  if (cuenta && mov.hucha_id !== hucha.id) {
    const anterior = getHucha(mov.hucha_id);
    if (anterior && anterior.saldo - mov.importe < -0.005) {
      return NextResponse.json({ error: `«${anterior.nombre}» se quedaría en negativo` }, { status: 400 });
    }
  }
  updateMovimiento(mov.id, parsed.data);
  return NextResponse.json(getMovimiento(mov.id));
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const mov = await cargar(params);
  if (mov instanceof NextResponse) return mov;
  const hucha = getHucha(mov.hucha_id);
  // Borrar una aportación ya gastada dejaría la hucha en negativo
  if (hucha && mov.hecho === 1 && hucha.saldo - mov.importe < -0.005) {
    return NextResponse.json({ error: `«${hucha.nombre}» se quedaría en negativo: borra antes la retirada` }, { status: 400 });
  }
  deleteMovimiento(mov.id);
  return NextResponse.json({ ok: true });
}

/** Marca una aportación como hecha (cuenta en el saldo) o pendiente */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireEditor();
  if (auth instanceof NextResponse) return auth;
  const mov = await cargar(params);
  if (mov instanceof NextResponse) return mov;
  const { hecho } = await request.json().catch(() => ({}));
  if (typeof hecho !== 'boolean') return NextResponse.json({ error: 'hecho requerido' }, { status: 400 });
  if (hecho !== (mov.hecho === 1)) {
    const hucha = getHucha(mov.hucha_id);
    // Quitar una aportación hecha (o añadir una retirada) no puede dejar la hucha en negativo
    const cambio = hecho ? mov.importe : -mov.importe;
    if (hucha && hucha.saldo + cambio < -0.005) {
      return NextResponse.json({ error: `«${hucha.nombre}» se quedaría en negativo` }, { status: 400 });
    }
    setMovimientoHecho(mov.id, hecho);
  }
  return NextResponse.json(getMovimiento(mov.id));
}
