import { NextResponse } from 'next/server';
import { CORS, redirectValida, registrarCliente } from '@/lib/oauth';

/** Registro dinámico de clientes (RFC 7591). Solo clientes públicos con PKCE */
export async function POST(req: Request) {
  const b = await req.json().catch(() => null) as Record<string, unknown> | null;
  const error = (desc: string, code = 'invalid_client_metadata') =>
    NextResponse.json({ error: code, error_description: desc }, { status: 400, headers: CORS });
  if (!b) return error('El cuerpo debe ser JSON');

  const uris = Array.isArray(b.redirect_uris) ? b.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
  if (!uris.length || uris.length > 10) return error('Indica entre 1 y 10 redirect_uris', 'invalid_redirect_uri');
  const mala = uris.find(u => !redirectValida(u));
  if (mala) return error(`redirect_uri no permitida: ${mala}. Usa https o http://localhost`, 'invalid_redirect_uri');
  const metodo = b.token_endpoint_auth_method ?? 'none';
  if (metodo !== 'none') return error('Solo se admiten clientes públicos (token_endpoint_auth_method=none) con PKCE');

  const nombre = typeof b.client_name === 'string' && b.client_name.trim() ? b.client_name.trim().slice(0, 80) : 'Aplicación de IA';
  const c = registrarCliente(nombre, uris);
  if (!c) return NextResponse.json({ error: 'temporarily_unavailable', error_description: 'Demasiados registros pendientes; inténtalo más tarde' }, { status: 429, headers: CORS });
  return NextResponse.json({
    client_id: c.client_id,
    client_id_issued_at: Math.floor(Date.now() / 1000),
    client_name: c.nombre,
    redirect_uris: c.redirect_uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }, { status: 201, headers: CORS });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
