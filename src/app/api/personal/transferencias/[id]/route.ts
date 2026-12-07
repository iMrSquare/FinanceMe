import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { getTransferencia, updateTransferencia, deleteTransferencia, validarTransferencia } from '@/lib/cuentas';
import { leerTransferencia } from '@/lib/cuentasApi';

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const t = getTransferencia(Number((await params).id), session.id);
  return t ? NextResponse.json(t) : NextResponse.json({ error: 'No encontrada' }, { status: 404 });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  const d = leerTransferencia(await request.json().catch(() => ({})));
  const error = validarTransferencia(session.id, d);
  if (error) return NextResponse.json({ error }, { status: 400 });
  if (!updateTransferencia(Number((await params).id), session.id, d)) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  return NextResponse.json({ ok: true });
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  if (!deleteTransferencia(Number((await params).id), session.id)) return NextResponse.json({ error: 'No encontrada' }, { status: 404 });
  return NextResponse.json({ ok: true });
}
