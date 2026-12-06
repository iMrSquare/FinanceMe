import { NextResponse } from 'next/server';
import { CORS, leerCuerpo, revocarToken } from '@/lib/oauth';

/** RFC 7009: responde 200 aunque el token no exista */
export async function POST(req: Request) {
  const { token } = await leerCuerpo(req);
  if (token) revocarToken(token);
  return new NextResponse(null, { status: 200, headers: CORS });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}
