import { getDb } from './db';
import type { SaldoDia } from './extractos';

/**
 * Saldos que dice el banco al acabar un día: los guarda la importación (si el extracto los trae) o se escriben
 * a mano («Saldo del banco», «Cuadrar»). La conciliación compara con ellos el saldo de la app en esa fecha.
 */

export interface SaldoBanco { id: number; cuenta_id: number; fecha: string; saldo: number; origen: 'extracto' | 'manual' }

const FECHA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Guarda los saldos del extracto de una cuenta. Uno por día: el del extracto sustituye al de otro extracto,
 * pero no a uno escrito a mano. Devuelve cuántos ha guardado.
 */
export function guardarSaldosExtracto(cuentaId: number, saldos: SaldoDia[]): number {
  const st = getDb().prepare(`INSERT INTO saldos_banco (cuenta_id, fecha, saldo, origen) VALUES (?, ?, ?, 'extracto')
    ON CONFLICT (cuenta_id, fecha) DO UPDATE SET saldo = excluded.saldo WHERE saldos_banco.origen = 'extracto'`);
  let n = 0;
  for (const s of saldos) {
    if (!FECHA.test(s.fecha) || !Number.isFinite(s.saldo)) continue;
    n += st.run(cuentaId, s.fecha, Math.round(s.saldo * 100) / 100).changes;
  }
  return n;
}

/** Guarda (o cambia) el saldo escrito a mano de un día */
export function guardarSaldoManual(cuentaId: number, fecha: string, saldo: number): void {
  if (!FECHA.test(fecha)) throw new Error('Fecha no válida');
  if (!Number.isFinite(saldo)) throw new Error('Saldo no válido');
  getDb().prepare(`INSERT INTO saldos_banco (cuenta_id, fecha, saldo, origen) VALUES (?, ?, ?, 'manual')
    ON CONFLICT (cuenta_id, fecha) DO UPDATE SET saldo = excluded.saldo, origen = 'manual'`).run(cuentaId, fecha, Math.round(saldo * 100) / 100);
}

export function borrarSaldoBanco(cuentaId: number, fecha: string): boolean {
  return getDb().prepare('DELETE FROM saldos_banco WHERE cuenta_id = ? AND fecha = ?').run(cuentaId, fecha).changes > 0;
}

/** Saldos del banco de una cuenta, del más antiguo al más reciente (opcionalmente entre dos fechas, incluidas) */
export function saldosBanco(cuentaId: number, desde?: string, hasta?: string): SaldoBanco[] {
  return getDb().prepare(`SELECT id, cuenta_id, fecha, saldo, origen FROM saldos_banco WHERE cuenta_id = ?
    AND fecha >= ? AND fecha <= ? ORDER BY fecha`).all(cuentaId, desde ?? '0000-00-00', hasta ?? '9999-99-99') as SaldoBanco[];
}
