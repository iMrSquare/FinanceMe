import { NextResponse } from 'next/server';
import { getSession } from '@/lib/auth';
import { exportarAmbito } from '@/lib/copias';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  // La copia del Hogar es solo para administradores, igual que en Configuración
  if (session.role !== 'admin') return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });

  const payload = exportarAmbito(null);
  const date = new Date().toISOString().split('T')[0];
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="hogar-backup-${date}.json"`,
    },
  });
}
