import { formatEUR } from './format';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/** Nombre en minúscula del mes anterior a «mes» (1-12) */
export const nombreMesAnterior = (mes: number) => MESES[(mes + 10) % 12];

/**
 * Cómo encaja lo arrastrado del mes anterior («Saldo del mes anterior») con el resultado
 * de este mes, para que se vea por qué «Queda en cuenta» no coincide con ingresos − gastos.
 */
export function notaArrastre(quedaMes: number, saldoAnterior: number, mesAnt: string): string {
  const s = formatEUR(Math.abs(saldoAnterior));
  const este = `Este mes ${formatEUR(quedaMes, { signo: Math.abs(quedaMes) >= 0.005 })}`;
  if (saldoAnterior < 0) return `${este}, menos ${s} de déficit que arrastras de ${mesAnt}`;
  if (quedaMes >= -0.005) return `${este}, más ${s} que dejaste en cuenta en ${mesAnt}`;
  return quedaMes + saldoAnterior >= -0.005
    ? `${este}: lo cubres con los ${s} que dejaste en cuenta en ${mesAnt}`
    : `${este}: los ${s} que dejaste en cuenta en ${mesAnt} no llegan a cubrirlo`;
}
