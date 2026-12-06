import { NextResponse } from 'next/server';
import { CORS, metadatosServidor, origenPublico } from '@/lib/oauth';

// Servido en /.well-known/oauth-authorization-server (RFC 8414) mediante un rewrite de next.config
export function GET(req: Request) {
  return NextResponse.json(metadatosServidor(origenPublico(req.headers)), { headers: CORS });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
