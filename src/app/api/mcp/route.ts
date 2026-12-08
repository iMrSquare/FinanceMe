import { NextRequest, NextResponse } from 'next/server';
import { verificarClave } from '@/lib/integraciones';
import { CORS, origenPublico, PREFIJO_ACCESS, verificarAccessToken } from '@/lib/oauth';
import { atenderMcp } from '@/lib/mcp';

/**
 * Servidor MCP de FinanceMe (transporte HTTP «streamable», sin estado y sin SSE).
 * Se autentica con una clave de Configuración › Integraciones o con un token OAuth,
 * siempre en `Authorization: Bearer …`.
 */

function noAutorizado(req: NextRequest) {
  const metadatos = `${origenPublico(req.headers)}/.well-known/oauth-protected-resource/api/mcp`;
  return NextResponse.json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Falta una clave de integración o un token válido' } },
    { status: 401, headers: { ...CORS, 'WWW-Authenticate': `Bearer realm="FinanceMe", resource_metadata="${metadatos}"` } },
  );
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  const acceso = token.startsWith(PREFIJO_ACCESS) ? verificarAccessToken(token) : verificarClave(token);
  if (!acceso) return noAutorizado(req);

  let cuerpo: unknown;
  try { cuerpo = await req.json(); } catch {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON no válido' } }, { status: 400, headers: CORS });
  }

  if (Array.isArray(cuerpo)) {
    const respuestas = (await Promise.all(cuerpo.map(m => atenderMcp(m, acceso)))).filter(r => r !== null);
    return respuestas.length ? NextResponse.json(respuestas, { headers: CORS }) : new NextResponse(null, { status: 202, headers: CORS });
  }
  const r = await atenderMcp(cuerpo as Parameters<typeof atenderMcp>[0], acceso);
  return r ? NextResponse.json(r, { headers: CORS }) : new NextResponse(null, { status: 202, headers: CORS });
}

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
// Sin stream de eventos del servidor ni sesiones que cerrar
export function GET() {
  return new NextResponse(null, { status: 405, headers: { ...CORS, Allow: 'POST' } });
}
export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { ...CORS, Allow: 'POST' } });
}
