import { NextRequest, NextResponse } from 'next/server';
import { sugerirIcono } from '@/lib/categoryIcons';
import { getDb, convertirGastosAhorroPersonal, pasarFijosConVencimientoARecurrentes } from '@/lib/db';
import { modoAhorro } from '@/lib/ahorro';
import { importarPresupuesto } from '@/lib/presupuestoCategorias';
import { getSession } from '@/lib/auth';

// Lanzada al final de una pasada en modo "check" para forzar que better-sqlite3
// revierta la transacción sin persistir nada — así la detección de duplicados
// reutiliza exactamente la misma lógica que la importación real.
class RollbackCheck extends Error {}

interface ImportResult {
  importado: number;
  duplicates: number;
  breakdown: Record<string, number>;
}

function runImport(
  data: Record<string, unknown[]>,
  userId: number,
  opts: { commit: boolean; overwrite: boolean },
): ImportResult {
  const {
    categorias = [], categoria_grupos = [], bancos = [], gastos_fijos = [], ingresos_fijos = [], suscripciones = [],
    ahorro = [], ahorro_mes = [], ahorro_objetivos = [],
    meses = [], gastos_mes = [], ingresos_mes = [], presupuesto_auto = [],
    huchas = [], hucha_movimientos = [], ahorro_previsto = [], transferencias = [], presupuesto_categorias = [],
  } = data;

  const db = getDb();
  let importado = 0;
  let duplicates = 0;
  const breakdown: Record<string, number> = {};
  const bump = (key: string) => { duplicates++; breakdown[key] = (breakdown[key] ?? 0) + 1; };

  const txn = db.transaction(() => {
    // ── Grupos de categorías (dedup por user_id+nombre) ─────────────────
    const grupoNuevo = new Map<number, number>();
    for (const g of categoria_grupos as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_categoria_grupos WHERE user_id = ? AND nombre = ?').get(userId, g.nombre) as { id: number } | undefined;
      if (existing) {
        bump('categoria_grupos');
        if (opts.overwrite) { db.prepare('UPDATE personal_categoria_grupos SET color = ?, icono = ? WHERE id = ?').run(g.color ?? '#64748b', g.icono ?? null, existing.id); importado++; }
        grupoNuevo.set(Number(g.id), existing.id);
      } else {
        const { m } = db.prepare('SELECT COALESCE(MAX(orden), -1) AS m FROM personal_categoria_grupos WHERE user_id = ?').get(userId) as { m: number };
        grupoNuevo.set(Number(g.id), Number(db.prepare('INSERT INTO personal_categoria_grupos (user_id, nombre, color, icono, orden) VALUES (?, ?, ?, ?, ?)').run(userId, g.nombre, g.color ?? '#64748b', g.icono ?? null, m + 1).lastInsertRowid));
        importado++;
      }
    }
    const opcionesCat = (c: Record<string, unknown>) => [c.grupo_id != null ? grupoNuevo.get(Number(c.grupo_id)) ?? null : null, c.oculta ? 1 : 0, c.transferencia ? 1 : 0, c.ignorar ? 1 : 0];

    // ── Categorías (dedup por user_id+nombre) ───────────────────────────
    for (const c of categorias as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_categorias WHERE user_id = ? AND nombre = ?').get(userId, c.nombre) as { id: number } | undefined;
      if (existing) {
        bump('categorias');
        if (opts.overwrite) {
          db.prepare('UPDATE personal_categorias SET color = ?, icono = COALESCE(?, icono) WHERE id = ?').run(c.color, c.icono ?? null, existing.id);
          if ('grupo_id' in c) db.prepare('UPDATE personal_categorias SET grupo_id = COALESCE(?, grupo_id), oculta = ?, transferencia = ?, ignorar = ? WHERE id = ?').run(...opcionesCat(c), existing.id);
          importado++;
        }
      } else {
        db.prepare('INSERT INTO personal_categorias (user_id, nombre, color, icono, grupo_id, oculta, transferencia, ignorar) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(userId, c.nombre, c.color, c.icono ?? sugerirIcono(String(c.nombre)), ...opcionesCat(c));
        importado++;
      }
    }

    // ── Cuentas (bancos; dedup por user_id+nombre) + mapeo de ids para huchas y transferencias ──
    const cuentaIdMap: Record<number, number> = {};
    const TIPOS = ['corriente', 'ahorro', 'tarjeta', 'inversion', 'efectivo', 'otra'];
    let principalImportada: number | null = null;
    for (const b of bancos as Array<Record<string, unknown>>) {
      const datos = [
        TIPOS.includes(String(b.tipo)) ? String(b.tipo) : 'corriente',
        Number(b.saldo_inicial) || 0,
        typeof b.fecha_saldo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.fecha_saldo) ? b.fecha_saldo : null,
      ] as const;
      const existing = db.prepare('SELECT id FROM personal_bancos WHERE user_id = ? AND nombre = ?').get(userId, b.nombre) as { id: number } | undefined;
      let id: number;
      if (existing) {
        bump('bancos');
        id = existing.id;
        if (opts.overwrite) {
          db.prepare('UPDATE personal_bancos SET color = ?, tipo = ?, saldo_inicial = ?, fecha_saldo = ? WHERE id = ?').run(b.color, ...datos, id);
          if (b.principal) principalImportada = id;
          importado++;
        }
      } else {
        id = Number(db.prepare('INSERT INTO personal_bancos (user_id, nombre, color, tipo, saldo_inicial, fecha_saldo) VALUES (?, ?, ?, ?, ?, ?)').run(userId, b.nombre, b.color, ...datos).lastInsertRowid);
        if (b.principal) principalImportada = id;
        importado++;
      }
      if (b.id != null) cuentaIdMap[Number(b.id)] = id;
    }
    // Siempre una sola cuenta principal: la de la copia si se importó, o la que ya hubiera, o la primera
    const hayPrincipal = db.prepare('SELECT 1 FROM personal_bancos WHERE user_id = ? AND principal = 1').get(userId);
    if (principalImportada != null && (opts.overwrite || !hayPrincipal)) {
      db.prepare('UPDATE personal_bancos SET principal = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE user_id = ?').run(principalImportada, userId);
    } else if (!hayPrincipal) {
      db.prepare('UPDATE personal_bancos SET principal = 1 WHERE id = (SELECT id FROM personal_bancos WHERE user_id = ? ORDER BY id LIMIT 1)').run(userId);
    }
    const cuentaDe = (v: unknown) => (v != null ? cuentaIdMap[Number(v)] ?? null : null);

    // ── Gastos fijos (dedup por user_id+gasto) ───────────────────────────
    for (const g of gastos_fijos as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_gastos_fijos WHERE user_id = ? AND gasto = ?').get(userId, g.gasto) as { id: number } | undefined;
      if (existing) {
        bump('gastos_fijos');
        if (opts.overwrite) {
          db.prepare('UPDATE personal_gastos_fijos SET importe = ?, categoria = ?, banco = ?, cobro = ?, vencimiento = ?, comentario = ? WHERE id = ?')
            .run(g.importe, g.categoria ?? null, g.banco ?? null, g.cobro ?? null, g.vencimiento ?? null, g.comentario ?? null, existing.id);
          importado++;
        }
      } else {
        db.prepare('INSERT INTO personal_gastos_fijos (user_id, gasto, importe, categoria, banco, cobro, vencimiento, comentario) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(userId, g.gasto, g.importe, g.categoria ?? null, g.banco ?? null, g.cobro ?? null, g.vencimiento ?? null, g.comentario ?? null);
        importado++;
      }
    }

    // ── Ingresos fijos (dedup por user_id+concepto) ──────────────────────
    for (const i of ingresos_fijos as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_ingresos_fijos WHERE user_id = ? AND concepto = ?').get(userId, i.concepto) as { id: number } | undefined;
      if (existing) {
        bump('ingresos_fijos');
        if (opts.overwrite) { db.prepare('UPDATE personal_ingresos_fijos SET importe = ?, comentario = ?, banco = ?, cobro = ? WHERE id = ?').run(i.importe, i.comentario ?? null, i.banco ?? null, i.cobro ?? null, existing.id); importado++; }
      } else {
        db.prepare('INSERT INTO personal_ingresos_fijos (user_id, concepto, importe, comentario, banco, cobro) VALUES (?, ?, ?, ?, ?, ?)').run(userId, i.concepto, i.importe, i.comentario ?? null, i.banco ?? null, i.cobro ?? null);
        importado++;
      }
    }

    // ── Suscripciones (dedup por user_id+nombre) ─────────────────────────
    for (const s of suscripciones as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_suscripciones WHERE user_id = ? AND nombre = ?').get(userId, s.nombre) as { id: number } | undefined;
      if (existing) {
        bump('suscripciones');
        if (opts.overwrite) {
          db.prepare('UPDATE personal_suscripciones SET importe = ?, cobro = ?, periodicidad = ?, meses = ?, comentario = ?, categoria = ?, banco = ?, fin = ?, aparte = ? WHERE id = ?')
            .run(s.importe, s.cobro ?? null, s.periodicidad, s.meses ?? null, s.comentario ?? null, s.categoria ?? null, s.banco ?? null, s.fin ?? null, s.aparte ? 1 : 0, existing.id);
          importado++;
        }
      } else {
        db.prepare('INSERT INTO personal_suscripciones (user_id, nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, fin, aparte) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(userId, s.nombre, s.importe, s.cobro ?? null, s.periodicidad, s.meses ?? null, s.comentario ?? null, s.categoria ?? null, s.banco ?? null, s.fin ?? null, s.aparte ? 1 : 0);
        importado++;
      }
    }

    // ── Ahorro (dedup por user_id+anio) + mapeo de ids para ahorro_mes ──
    const ahorroIdMap: Record<number, number> = {};
    for (const a of ahorro as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_ahorro WHERE user_id = ? AND anio = ?').get(userId, a.anio) as { id: number } | undefined;
      if (existing) {
        bump('ahorro');
        if (opts.overwrite) { db.prepare('UPDATE personal_ahorro SET objetivo_anual = ?, modo = ? WHERE id = ?').run(a.objetivo_anual, modoAhorro(a.modo), existing.id); importado++; }
        ahorroIdMap[a.id as number] = existing.id;
      } else {
        const res = db.prepare('INSERT INTO personal_ahorro (user_id, anio, objetivo_anual, modo) VALUES (?, ?, ?, ?)').run(userId, a.anio, a.objetivo_anual, modoAhorro(a.modo));
        ahorroIdMap[a.id as number] = Number(res.lastInsertRowid);
        importado++;
      }
    }
    for (const am of ahorro_mes as Array<Record<string, unknown>>) {
      const newId = ahorroIdMap[am.ahorro_id as number];
      if (!newId) continue; // el año correspondiente no venía en este archivo
      const existing = db.prepare('SELECT id FROM personal_ahorro_mes WHERE ahorro_id = ? AND mes = ?').get(newId, am.mes) as { id: number } | undefined;
      if (existing) {
        bump('ahorro_mes');
        if (opts.overwrite) { db.prepare('UPDATE personal_ahorro_mes SET aportado = ? WHERE id = ?').run(am.aportado, existing.id); importado++; }
      } else {
        db.prepare('INSERT INTO personal_ahorro_mes (ahorro_id, mes, aportado) VALUES (?, ?, ?)').run(newId, am.mes, am.aportado);
        importado++;
      }
    }

    // ── Objetivos de ahorro (dedup por user_id+nombre) ───────────────────
    for (const o of ahorro_objetivos as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_ahorro_objetivos WHERE user_id = ? AND nombre = ?').get(userId, o.nombre) as { id: number } | undefined;
      if (existing) {
        bump('ahorro_objetivos');
        if (opts.overwrite) {
          db.prepare('UPDATE personal_ahorro_objetivos SET objetivo = ?, fecha_objetivo = ?, aportado = ?, emoji = ? WHERE id = ?')
            .run(o.objetivo, o.fecha_objetivo, o.aportado ?? 0, o.emoji ?? null, existing.id);
          importado++;
        }
      } else {
        db.prepare('INSERT INTO personal_ahorro_objetivos (user_id, nombre, objetivo, fecha_objetivo, aportado, emoji) VALUES (?, ?, ?, ?, ?, ?)')
          .run(userId, o.nombre, o.objetivo, o.fecha_objetivo, o.aportado ?? 0, o.emoji ?? null);
        importado++;
      }
    }

    // ── Meses (dedup por user_id+mes+anio) ───────────────────────────────
    // Los meses ya existentes antes de esta importación determinan qué grupos
    // de gastos_mes/ingresos_mes se tratan como "duplicados" más abajo.
    const existingMonthKeys = new Set(
      (db.prepare('SELECT anio, mes FROM personal_meses WHERE user_id = ?').all(userId) as { anio: number; mes: number }[])
        .map(r => `${r.anio}-${r.mes}`)
    );
    for (const m of meses as Array<Record<string, unknown>>) {
      const key = `${m.anio}-${m.mes}`;
      if (existingMonthKeys.has(key)) {
        bump('meses');
        if (opts.overwrite && m.bloqueado != null) {
          db.prepare('UPDATE personal_meses SET bloqueado = ?, cierre = ? WHERE user_id = ? AND mes = ? AND anio = ?').run(m.bloqueado, m.cierre ? 1 : 0, userId, m.mes, m.anio);
          importado++;
        }
      } else {
        db.prepare('INSERT INTO personal_meses (user_id, mes, anio, bloqueado, cierre) VALUES (?, ?, ?, ?, ?)').run(userId, m.mes, m.anio, m.bloqueado ?? 0, m.cierre ? 1 : 0);
        importado++;
      }
    }

    // ── Gastos/ingresos del mes: se tratan como duplicado a nivel de mes ──
    const gastosDupMonths = new Set<string>();
    for (const g of gastos_mes as Array<Record<string, unknown>>) {
      const key = `${g.anio}-${g.mes}`;
      const isDuplicateMonth = existingMonthKeys.has(key);
      if (isDuplicateMonth) {
        if (!gastosDupMonths.has(key)) { bump('gastos_mes'); gastosDupMonths.add(key); }
        if (!opts.overwrite) continue;
        if (!gastosDupMonths.has(`cleared:${key}`)) {
          db.prepare('DELETE FROM personal_gastos_mes WHERE user_id = ? AND anio = ? AND mes = ?').run(userId, g.anio, g.mes);
          gastosDupMonths.add(`cleared:${key}`);
        }
      }
      db.prepare('INSERT INTO personal_gastos_mes (user_id, anio, mes, concepto, importe, categoria, banco, fecha, comentario, cobrado) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(userId, g.anio, g.mes, g.concepto, g.importe, g.categoria ?? null, g.banco ?? null, g.fecha ?? null, g.comentario ?? null, g.cobrado ? 1 : 0);
      importado++;
    }

    const ingresosDupMonths = new Set<string>();
    for (const i of ingresos_mes as Array<Record<string, unknown>>) {
      const key = `${i.anio}-${i.mes}`;
      const isDuplicateMonth = existingMonthKeys.has(key);
      if (isDuplicateMonth) {
        if (!ingresosDupMonths.has(key)) { bump('ingresos_mes'); ingresosDupMonths.add(key); }
        if (!opts.overwrite) continue;
        if (!ingresosDupMonths.has(`cleared:${key}`)) {
          db.prepare('DELETE FROM personal_ingresos_mes WHERE user_id = ? AND anio = ? AND mes = ?').run(userId, i.anio, i.mes);
          ingresosDupMonths.add(`cleared:${key}`);
        }
      }
      db.prepare('INSERT INTO personal_ingresos_mes (user_id, anio, mes, concepto, importe, fecha, comentario, banco) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(userId, i.anio, i.mes, i.concepto, i.importe, i.fecha ?? null, i.comentario ?? null, i.banco ?? null);
      importado++;
    }

    // ── Huchas (dedup por nombre). Las copias anteriores traen Objetivos: cada uno pasa a ser
    //    una hucha con lo aportado como saldo inicial, igual que en la migración de la base de datos.
    const huchasEntrada = (huchas.length ? huchas : (ahorro_objetivos as Array<Record<string, unknown>>).map(o => ({
      nombre: o.nombre, emoji: o.emoji, saldo_inicial: o.aportado,
      objetivo: Number(o.objetivo) > 0 ? o.objetivo : null,
      fecha_objetivo: typeof o.fecha_objetivo === 'string' ? o.fecha_objetivo.slice(0, 7) : null,
    }))) as Array<Record<string, unknown>>;
    const huchaIdMap: Record<number, number> = {};
    for (const h of huchasEntrada) {
      const datos = [h.emoji ?? null, Number(h.saldo_inicial) || 0, h.objetivo ?? null, h.objetivo ? (h.fecha_objetivo ?? null) : null] as const;
      const existing = db.prepare('SELECT id FROM personal_huchas WHERE user_id = ? AND nombre = ?').get(userId, h.nombre) as { id: number } | undefined;
      if (existing) {
        bump('huchas');
        if (opts.overwrite) {
          db.prepare('UPDATE personal_huchas SET emoji = ?, saldo_inicial = ?, objetivo = ?, fecha_objetivo = ?, cuenta_id = ? WHERE id = ?').run(...datos, cuentaDe(h.cuenta_id), existing.id);
          importado++;
        }
        if (h.id != null) huchaIdMap[Number(h.id)] = existing.id;
      } else {
        const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM personal_huchas WHERE user_id = ?').get(userId) as { m: number };
        const res = db.prepare('INSERT INTO personal_huchas (user_id, nombre, emoji, saldo_inicial, objetivo, fecha_objetivo, orden, cuenta_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(userId, h.nombre, ...datos, m + 1, cuentaDe(h.cuenta_id));
        if (h.id != null) huchaIdMap[Number(h.id)] = Number(res.lastInsertRowid);
        importado++;
      }
      // El icono de la hucha (las copias antiguas no lo traen)
      const idHucha = h.id != null ? huchaIdMap[Number(h.id)] : undefined;
      if (idHucha != null && (!existing || opts.overwrite) && typeof h.icono === 'string' && h.icono) db.prepare('UPDATE personal_huchas SET icono = ? WHERE id = ?').run(h.icono, idHucha);
    }

    // ── Aportaciones y retiradas: se omiten si su mes ya existía y no se sobrescribe ──
    const mesPorId = new Map((meses as Array<Record<string, unknown>>).map(m => [Number(m.id), { anio: Number(m.anio), mes: Number(m.mes) }]));
    const movsLimpios = new Set<number>();
    for (const mv of hucha_movimientos as Array<Record<string, unknown>>) {
      const ref = mesPorId.get(Number(mv.mes_id));
      const huchaId = huchaIdMap[mv.hucha_id as number];
      if (!ref || !huchaId || !Number.isFinite(Number(mv.importe))) continue;
      const duplicado = existingMonthKeys.has(`${ref.anio}-${ref.mes}`);
      if (duplicado && !opts.overwrite) continue;
      const destino = db.prepare('SELECT id FROM personal_meses WHERE user_id = ? AND anio = ? AND mes = ?').get(userId, ref.anio, ref.mes) as { id: number } | undefined;
      if (!destino) continue;
      if (duplicado && !movsLimpios.has(destino.id)) {
        db.prepare('DELETE FROM personal_hucha_movimientos WHERE mes_id = ?').run(destino.id);
        movsLimpios.add(destino.id);
      }
      db.prepare('INSERT INTO personal_hucha_movimientos (hucha_id, mes_id, fecha, importe, comentario, hecho, cuenta_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(huchaId, destino.id, mv.fecha ?? null, Number(mv.importe), mv.comentario ?? null, mv.hecho === 0 ? 0 : 1, cuentaDe(mv.cuenta_id));
      importado++;
    }

    // ── Transferencias entre cuentas (dedup por fecha, cuentas e importe) ──
    for (const t of transferencias as Array<Record<string, unknown>>) {
      const origen = cuentaDe(t.origen_id), destino = cuentaDe(t.destino_id), importe = Number(t.importe);
      if (!origen || !destino || origen === destino || !(importe > 0) || typeof t.fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(t.fecha)) continue;
      const existing = db.prepare('SELECT id FROM personal_transferencias WHERE user_id = ? AND fecha = ? AND origen_id = ? AND destino_id = ? AND abs(importe - ?) < 0.005').get(userId, t.fecha, origen, destino, importe);
      if (existing) { bump('transferencias'); continue; }
      db.prepare('INSERT INTO personal_transferencias (user_id, fecha, origen_id, destino_id, importe, concepto, comentario) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(userId, t.fecha, origen, destino, importe, t.concepto ?? null, t.comentario ?? null);
      importado++;
    }

    // ── Ahorro previsto del Previsto (dedup por hucha + concepto) ─────────
    for (const ap of ahorro_previsto as Array<Record<string, unknown>>) {
      const huchaId = huchaIdMap[ap.hucha_id as number];
      const importe = Number(ap.importe);
      if (!huchaId || !(importe > 0)) continue;
      const concepto = typeof ap.concepto === 'string' && ap.concepto.trim() ? ap.concepto.trim() : null;
      const existing = db.prepare('SELECT id FROM personal_ahorro_previsto WHERE hucha_id = ? AND concepto IS ?').get(huchaId, concepto) as { id: number } | undefined;
      if (existing) {
        bump('ahorro_previsto');
        if (opts.overwrite) { db.prepare('UPDATE personal_ahorro_previsto SET importe = ? WHERE id = ?').run(importe, existing.id); importado++; }
      } else {
        const { m } = db.prepare('SELECT COALESCE(MAX(ap.orden), 0) AS m FROM personal_ahorro_previsto ap JOIN personal_huchas h ON h.id = ap.hucha_id WHERE h.user_id = ?').get(userId) as { m: number };
        db.prepare('INSERT INTO personal_ahorro_previsto (hucha_id, concepto, importe, orden) VALUES (?, ?, ?, ?)').run(huchaId, concepto, importe, m + 1);
        importado++;
      }
    }

    // ── Previsto auto (dedup por user_id+tipo) ────────────────────────
    for (const p of presupuesto_auto as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM personal_presupuesto_auto WHERE user_id = ? AND tipo = ?').get(userId, p.tipo) as { id: number } | undefined;
      if (existing) {
        bump('presupuesto_auto');
        if (opts.overwrite) { db.prepare('UPDATE personal_presupuesto_auto SET banco = ?, categoria = ?, redondeo = ?, desglose = ? WHERE id = ?').run(p.banco ?? null, p.categoria ?? null, p.redondeo ?? 1, p.desglose ?? 0, existing.id); importado++; }
      } else {
        db.prepare('INSERT INTO personal_presupuesto_auto (user_id, tipo, banco, categoria, redondeo, desglose) VALUES (?, ?, ?, ?, ?, ?)').run(userId, p.tipo, p.banco ?? null, p.categoria ?? null, p.redondeo ?? 1, p.desglose ?? 0);
        importado++;
      }
    }

    // Copias anteriores: el ahorro apuntado como gasto pasa a sus huchas
    convertirGastosAhorroPersonal(userId, db);

    // Copias anteriores: los fijos con vencimiento pasan a Recurrentes con fecha de fin
    pasarFijosConVencimientoARecurrentes(db);

    // ── Presupuesto por categoría y mes (por nombre de categoría) ─────────
    const [presImp, presDup] = importarPresupuesto({ userId }, presupuesto_categorias, opts.overwrite);
    importado += presImp;
    for (let i = 0; i < presDup; i++) bump('presupuesto_categorias');
    if (!opts.commit) throw new RollbackCheck();
  });

  try {
    txn();
  } catch (err) {
    if (!(err instanceof RollbackCheck)) throw err;
  }

  return { importado, duplicates, breakdown };
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: 'No autenticado' }, { status: 401 });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'JSON inválido' }, { status: 400 }); }
  if (body.type !== 'personal') return NextResponse.json({ error: 'El fichero no es de tipo personal' }, { status: 400 });

  const data = (body.data ?? {}) as Record<string, unknown[]>;
  const mode = body.mode === 'check' ? 'check' : 'apply';
  const overwrite = body.overwrite === true;

  try {
    if (mode === 'check') {
      const { duplicates, breakdown } = runImport(data, session.id, { commit: false, overwrite: true });
      return NextResponse.json({ ok: true, duplicates, breakdown });
    }
    const { importado } = runImport(data, session.id, { commit: true, overwrite });
    return NextResponse.json({ ok: true, importado });
  } catch (err) {
    console.error('[import/personal]', err);
    return NextResponse.json({ error: 'Error al importar los datos' }, { status: 500 });
  }
}
