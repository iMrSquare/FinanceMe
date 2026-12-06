import { NextResponse } from 'next/server';
import { CORS, canjearCodigo, leerCuerpo, refrescar } from '@/lib/oauth';

const SIN_CACHE = { ...CORS, 'Cache-Control': 'no-store', Pragma: 'no-cache' };

export async function POST(req: Request) {
  const p = await leerCuerpo(req);
  const r = p.grant_type === 'authorization_code' ? canjearCodigo(p)
    : p.grant_type === 'refresh_token' ? refrescar(p)
    : { error: 'unsupported_grant_type', error_description: 'Usa authorization_code o refresh_token' };
  return NextResponse.json(r, { status: 'error' in r ? 400 : 200, headers: SIN_CACHE });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
