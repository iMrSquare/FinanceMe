import { NextResponse } from 'next/server';
import { getDb, HOGAR } from '@/lib/db';
import { exportarPresupuesto } from '@/lib/presupuestoCategorias';
import { getSession } from '@/lib/auth';
import { APP_VERSION } from '@/lib/constants';

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });
  // La copia del Hogar es solo para administradores, igual que en Configuración
  if (session.role !== 'admin') return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });

  const db = getDb();

  const payload = {
    version: APP_VERSION,
    type: 'hogar',
    exportedAt: new Date().toISOString(),
    data: {
      meses:        db.prepare('SELECT * FROM meses ORDER BY anio, mes').all(),
      ingresos:     db.prepare('SELECT * FROM ingresos ORDER BY id').all(),
      gastos:       db.prepare('SELECT * FROM gastos ORDER BY id').all(),
      prestamos:    db.prepare('SELECT * FROM prestamos ORDER BY id').all(),
      categorias:   db.prepare('SELECT * FROM categorias ORDER BY id').all(),
      categoria_grupos: db.prepare('SELECT * FROM categoria_grupos ORDER BY orden, id').all(),
      fijos:        db.prepare('SELECT * FROM fijos ORDER BY id').all(),
      registro_luz: db.prepare('SELECT * FROM registro_luz ORDER BY anio, id').all(),
      registro_agua:db.prepare('SELECT * FROM registro_agua ORDER BY anio, id').all(),
      ahorro:       db.prepare('SELECT * FROM ahorro ORDER BY anio').all(),
      ahorro_mes:   db.prepare('SELECT * FROM ahorro_mes ORDER BY ahorro_id, mes').all(),
      huchas:       db.prepare('SELECT * FROM huchas ORDER BY orden, id').all(),
      hucha_movimientos: db.prepare('SELECT * FROM hucha_movimientos ORDER BY id').all(),
      ahorro_previsto: db.prepare('SELECT * FROM ahorro_previsto ORDER BY orden, id').all(),
      presupuesto_auto: db.prepare('SELECT * FROM presupuesto_auto ORDER BY id').all(),
      hogar_recurrentes: db.prepare('SELECT * FROM hogar_recurrentes ORDER BY id').all(),
      presupuesto_categorias: exportarPresupuesto(HOGAR),
      transferencias: db.prepare('SELECT * FROM transferencias ORDER BY fecha, id').all(),
    },
  };

  const date = new Date().toISOString().split('T')[0];
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="hogar-backup-${date}.json"`,
    },
  });
}
