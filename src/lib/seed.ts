import { getDb, getOrCreateMes, idAmbito, HOGAR, createGasto, createIngreso, createCuenta, createCategoria } from './db';

export function seedDatabase() {
  const db = getDb();
  const hogar = idAmbito(HOGAR);

  const hasData = db.prepare('SELECT COUNT(*) as count FROM meses WHERE ambito_id = ?').get(hogar) as { count: number };
  if (hasData.count > 0) return;

  // Categorías por defecto (always needed)
  seedCategorias(db, hogar);

  // Skip sample data in production
  if (process.env.NODE_ENV === 'production') return;

  // Abril 2026
  const abril = getOrCreateMes(4, 2026);
  createIngreso(abril.id, { inquilino: 'Titular', aportacion: 0, comentario: null, fecha: null, banco: null });
  createIngreso(abril.id, { inquilino: 'Socio', aportacion: 0, comentario: null, fecha: null, banco: null });

  const gasto = (concepto: string, categoria: string | null, banco: string | null, importe: number, comentario: string | null) =>
    createGasto(abril.id, { gasto: concepto, fecha: null, categoria, banco, importe, comentario });
  gasto('Streaming', 'Otros', null, 6.00, '13/mes');
  gasto('Comunidad', 'Consumo', null, 45.00, '10/mes');
  gasto('Música', 'Otros', null, 7.00, '23/mes (plan familiar)');
  gasto('Internet', 'Consumo', null, 35.00, '27/mes');
  gasto('Agua', 'Consumo', null, 0, null);
  gasto('Luz', 'Consumo', null, 0, null);
  gasto('Préstamo personal', null, 'BBVA', 120.00, '2/mes');
  gasto('Seguro Hogar', null, 'Cajamar', 24.00, '25/mes');
  gasto('Seguro Vida', null, 'Cajamar', 50.00, '25/mes');
  gasto('Hipoteca', null, 'Cajamar', 500.00, '29/mes');

  // Mayo 2026 (mes actual)
  getOrCreateMes(5, 2026);
}

function seedCategorias(db: ReturnType<typeof getDb>, hogar: number) {
  const hay = (tabla: string, nombre: string) => !!db.prepare(`SELECT 1 FROM ${tabla} WHERE ambito_id = ? AND nombre = ?`).get(hogar, nombre);
  for (const [nombre, color] of [['Salida', '#e5e7eb'], ['Otros', '#bbf7d0'], ['Consumo', '#e9d5ff'], ['Comida', '#fed7aa']]) {
    if (!hay('categorias', nombre)) createCategoria(HOGAR, nombre, color);
  }
  for (const [nombre, color] of [['BBVA', '#bfdbfe'], ['Cajamar', '#fbcfe8']]) {
    if (!hay('cuentas', nombre)) createCuenta(HOGAR, { nombre, color });
  }
  // Compañías de luz y agua: siguen en la tabla antigua (no son categorías de gasto)
  const compania = db.prepare('INSERT OR IGNORE INTO hogar_categorias_v1 (tipo, nombre, color) VALUES (?, ?, ?)');
  for (const [tipo, nombre, color] of [['luz', 'Endesa', '#fbbf24'], ['luz', 'Iberdrola', '#34d399'], ['luz', 'Naturgy', '#f97316'], ['luz', 'Repsol', '#a78bfa'],
    ['agua', 'Hidrogea', '#38bdf8'], ['agua', 'Aqualia', '#06b6d4'], ['agua', 'Aguas', '#0ea5e9']]) compania.run(tipo, nombre, color);
}
