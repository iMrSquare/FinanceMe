import { getDb, getCuentas, idAmbito, insertarMovimiento, miembroDeConcepto, type Ambito } from './db';
import { billingDayInMonth } from './billing';
import { esperadaEnMes, fechasDelMes, type FilaPlan } from './conciliacion';

/**
 * «Rellenar con el Previsto» al crear un mes a mano: cada línea del Plan que toca ese mes entra como pendiente
 * (realizado = 0, origen 'previsto'), en su cuenta (o la principal) y con la fecha de su día de cobro dentro del mes.
 * Al importar el extracto, el movimiento del banco que le corresponde la completa en vez de crear otra línea
 * (ver `previstoPendiente` en importacion.ts). Lo pendiente no cuenta en los saldos ni en la conciliación.
 */

/** Fecha del día de cobro dentro del mes (que puede empezar otro día que el 1); null si ese día no cae en él */
function fechaEnMes(desde: string, hasta: string, dia: number): string | null {
  const d = new Date(`${desde}T12:00:00Z`);
  const fin = new Date(`${hasta}T12:00:00Z`);
  for (; d <= fin; d.setUTCDate(d.getUTCDate() + 1)) {
    const ultimo = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
    if (d.getUTCDate() === Math.min(dia, ultimo)) return d.toISOString().slice(0, 10);
  }
  return null;
}

/** Mete en el mes, como pendientes, las líneas del Plan que tocan en él. Devuelve cuántas */
export function llenarMesConPrevisto(a: Ambito, anio: number, mes: number): number {
  const db = getDb();
  const amb = idAmbito(a);
  const m = db.prepare('SELECT id FROM meses WHERE ambito_id = ? AND anio = ? AND mes = ?').get(amb, anio, mes) as { id: number } | undefined;
  if (!m) return 0;
  const principal = getCuentas(a).find(c => c.principal)?.id ?? null;
  const { desde, hasta } = fechasDelMes(a, anio, mes);
  const plan = (db.prepare(`SELECT id, tipo, concepto, importe, periodicidad, meses, dia_cobro, cuenta_id, contracuenta_id, categoria_id, fin, aparte,
      registro_tipo, clase, comentario FROM plan WHERE ambito_id = ? ORDER BY orden, id`).all(amb) as (FilaPlan & { comentario: string | null })[])
    .filter(p => esperadaEnMes(p, anio, mes));
  // Luz y agua que ya trajo su Registro al crear el mes no se repiten
  const conRegistro = new Set((db.prepare('SELECT DISTINCT registro_tipo FROM movimientos WHERE mes_id = ? AND registro_tipo IS NOT NULL')
    .all(m.id) as { registro_tipo: string }[]).map(r => r.registro_tipo));

  let n = 0;
  db.transaction(() => {
    for (const p of plan) {
      if (p.registro_tipo && conRegistro.has(p.registro_tipo)) continue;
      if (p.tipo === 'traspaso' && p.contracuenta_id == null) continue;
      const dia = p.dia_cobro ? billingDayInMonth({ cobro: p.dia_cobro, periodicidad: p.periodicidad, meses: p.meses }, anio, mes - 1) : null;
      const fecha = dia != null ? fechaEnMes(desde, hasta, dia) : null;
      const cuenta = p.cuenta_id ?? principal;
      insertarMovimiento(amb, {
        mes_id: m.id, fecha, tipo: p.tipo, concepto: p.concepto, importe: Math.abs(p.importe),
        cuenta_id: p.tipo === 'traspaso' ? p.cuenta_id ?? principal : cuenta,
        contracuenta_id: p.tipo === 'traspaso' ? p.contracuenta_id : null,
        categoria_id: p.tipo === 'gasto' ? p.categoria_id : null,
        miembro_id: !a && p.tipo === 'ingreso' ? miembroDeConcepto(amb, p.concepto) : null,
        registro_tipo: p.registro_tipo, importe_previsto: p.registro_tipo ? Math.abs(p.importe) : null,
        comentario: p.comentario, realizado: false, origen: 'previsto',
      });
      n++;
    }
  })();
  return n;
}
