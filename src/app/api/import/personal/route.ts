import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { FORMATO_COPIA, importarAmbito } from '@/lib/copias';

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'JSON inválido' }, { status: 400 }); }
  if (body.type !== 'personal') return NextResponse.json({ error: 'El fichero no es de tipo personal' }, { status: 400 });
  // Las copias de antes del modelo único (v0.2.x) tienen otras tablas: se recuperan restaurando la copia de la base de datos
  if (body.formato !== FORMATO_COPIA) {
    return NextResponse.json({ error: 'Esta copia es de una versión anterior. Para recuperarla, restaura la copia de seguridad de la base de datos.' }, { status: 400 });
  }

  const data = (body.data ?? {}) as Record<string, unknown>;
  try {
    if (body.mode === 'check') {
      const { duplicates, breakdown } = importarAmbito({ userId: session.id }, data, { commit: false, overwrite: true });
      return NextResponse.json({ ok: true, duplicates, breakdown });
    }
    const { importado } = importarAmbito({ userId: session.id }, data, { commit: true, overwrite: body.overwrite === true });
    return NextResponse.json({ ok: true, importado });
  } catch (err) {
    console.error('[import/personal]', err);
    return NextResponse.json({ error: 'Error al importar los datos' }, { status: 500 });
  }
}
