import { NextResponse } from 'next/server';
import { CORS, metadatosRecurso, origenPublico } from '@/lib/oauth';

// Servido en /.well-known/oauth-protected-resource (RFC 9728) mediante un rewrite de next.config
export function GET(req: Request) {
  return NextResponse.json(metadatosRecurso(origenPublico(req.headers)), { headers: CORS });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
