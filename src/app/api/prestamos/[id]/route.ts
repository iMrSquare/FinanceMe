import { NextResponse } from 'next/server';

// Los préstamos de los meses antiguos se migraron como gastos del Mes
export async function PUT() {
  return NextResponse.json({ error: 'Los préstamos se apuntan como gastos del Mes' }, { status: 410 });
}

export async function DELETE() {
  return NextResponse.json({ error: 'Los préstamos se apuntan como gastos del Mes' }, { status: 410 });
}
