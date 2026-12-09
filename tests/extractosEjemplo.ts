/** Extractos inventados con el formato de cada banco */

export const REVOLUT_CSV = [
  'Tipo,Producto,Fecha de inicio,Fecha de finalización,Descripción,Importe,Comisión,Divisa,State,Saldo',
  'Pago con tarjeta,Actual,2026-05-03 10:12:00,2026-05-04 09:00:00,Mercadona,-45.30,0.00,EUR,COMPLETADO,954.70',
  'Pago con tarjeta,Actual,2026-05-05 08:00:00,2026-05-05 09:00:00,Netflix,-12.99,0.00,EUR,COMPLETADO,941.71',
  // Pendiente: no se importa
  'Pago con tarjeta,Actual,2026-05-06 08:00:00,,Amazon,-20.00,0.00,EUR,PENDIENTE,941.71',
  // Fila del ahorro: repite desde el otro lado el paso a un depósito; no se importa
  'Transferencia,Depósito,2026-05-07 08:00:00,2026-05-07 08:00:00,Al ahorro,50.00,0.00,EUR,COMPLETADO,50.00',
  'Transferencia,Actual,2026-05-28 08:00:00,2026-05-28 09:00:00,Nómina Empresa SL,1700.00,0.00,EUR,COMPLETADO,2641.71',
  'Retirada de efectivo,Actual,2026-05-29 08:00:00,2026-05-29 09:00:00,Cajero,-50.00,1.50,EUR,COMPLETADO,2590.21',
].join('\n');

/** BBVA se descarga en Excel: fechas como fecha e importes como número */
export async function bbvaXlsx(): Promise<ArrayBuffer> {
  const XLSX = await import('xlsx');
  const hoja = XLSX.utils.aoa_to_sheet([
    ['Últimos movimientos'],
    [null, 'Fecha valor', 'Fecha', 'Concepto', 'Movimiento', 'Importe', 'Divisa', 'Disponible', 'Divisa', 'Observaciones'],
    [null, new Date(2026, 4, 2), new Date(2026, 4, 2), 'Recibo préstamo', 'Adeudo', -120.72, 'EUR', 1000, 'EUR', 'Préstamo 1234'],
    [null, new Date(2026, 4, 10), new Date(2026, 4, 10), 'Transferencia recibida', 'Transferencia', 1234.56, 'EUR', 2234.56, 'EUR', 'MARIA GEMA'],
  ], { cellDates: true });
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Movimientos');
  return XLSX.write(libro, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
}

export const aBuffer = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
