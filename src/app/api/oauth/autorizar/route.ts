import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { permisoDe } from '@/lib/permisos';
import { crearCodigo, leerCuerpo, origenPublico, urlVuelta, validarAutorizacion } from '@/lib/oauth';

/** Respuesta del formulario de consentimiento: crea el código y vuelve a la aplicación */
export async function POST(req: Request) {
  const origen = origenPublico(req.headers);
  // Solo desde nuestra propia pantalla (además de la cookie SameSite=Lax)
  const desde = req.headers.get('origin');
  if (desde && desde !== origen && desde !== new URL(req.url).origin) {
    return NextResponse.json({ error: 'Origen no permitido' }, { status: 403 });
  }

  const p = await leerCuerpo(req);
  const session = await getSession();
  if (!session) return NextResponse.redirect(new URL('/login', origen), 303);

  const v = validarAutorizacion(p);
  if (!v.ok) {
    if ('redirigir' in v) return NextResponse.redirect(v.redirigir, 303);
    return NextResponse.json({ error: v.fatal }, { status: 400 });
  }
  const { peticion } = v;
  if (p.decision !== 'permitir') {
    return NextResponse.redirect(urlVuelta(peticion.redirect_uri, { error: 'access_denied', error_description: 'El usuario no ha permitido el acceso', state: peticion.state }), 303);
  }
  const codigo = crearCodigo(session.id, peticion, permisoDe(p.permiso));
  return NextResponse.redirect(urlVuelta(peticion.redirect_uri, { code: codigo, state: peticion.state, iss: origen }), 303);
}
