import { NextRequest, NextResponse } from 'next/server';
import { verificarClave } from '@/lib/integraciones';
import { atenderMcp } from '@/lib/mcp';

/**
 * Servidor MCP de FinanceMe (transporte HTTP «streamable», sin estado y sin SSE).
 * Se autentica con una clave de Configuración › Integraciones en `Authorization: Bearer …`.
 */

function noAutorizado() {
  return NextResponse.json(
    { jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Falta una clave de integración válida (Authorization: Bearer fm_…)' } },
    { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="FinanceMe"' } },
  );
}

export async function POST(req: NextRequest) {
  const auth = req.headers.get('authorization') ?? '';
  const acceso = verificarClave(auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : null);
  if (!acceso) return noAutorizado();

  let cuerpo: unknown;
  try { cuerpo = await req.json(); } catch {
    return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON no válido' } }, { status: 400 });
  }

  if (Array.isArray(cuerpo)) {
    const respuestas = cuerpo.map(m => atenderMcp(m, acceso)).filter(r => r !== null);
    return respuestas.length ? NextResponse.json(respuestas) : new NextResponse(null, { status: 202 });
  }
  const r = atenderMcp(cuerpo as Parameters<typeof atenderMcp>[0], acceso);
  return r ? NextResponse.json(r) : new NextResponse(null, { status: 202 });
}

// Sin stream de eventos del servidor ni sesiones que cerrar
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } });
}
