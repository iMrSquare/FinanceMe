import { NextRequest, NextResponse } from 'next/server';
import { sugerirIcono } from '@/lib/categoryIcons';
import { convertirGastosAhorro, getDb, pasarFijosConVencimientoARecurrentes } from '@/lib/db';
import { modoAhorro } from '@/lib/ahorro';
import { parseRegistroTipo } from '@/lib/recurrentes';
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
  opts: { commit: boolean; overwrite: boolean },
): ImportResult {
  const {
    meses = [], ingresos = [], gastos = [], prestamos = [], categorias = [], categoria_grupos = [], fijos = [],
    registro_luz = [], registro_agua = [], ahorro = [], ahorro_mes = [],
    ahorro_objetivos = [], huchas = [], hucha_movimientos = [], ahorro_previsto = [], presupuesto_auto = [], hogar_recurrentes = [], presupuesto_categorias = [], transferencias = [],
  } = data;

  const db = getDb();
  let importado = 0;
  let duplicates = 0;
  const breakdown: Record<string, number> = {};
  const bump = (key: string) => { duplicates++; breakdown[key] = (breakdown[key] ?? 0) + 1; };

  const txn = db.transaction(() => {
    // ── Grupos de categorías (dedup por nombre) ──────────────────────────
    const grupoNuevo = new Map<number, number>();
    for (const g of categoria_grupos as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM categoria_grupos WHERE nombre = ?').get(g.nombre) as { id: number } | undefined;
      if (existing) {
        bump('categoria_grupos');
        if (opts.overwrite) { db.prepare('UPDATE categoria_grupos SET color = ?, icono = ? WHERE id = ?').run(g.color ?? '#64748b', g.icono ?? null, existing.id); importado++; }
        grupoNuevo.set(Number(g.id), existing.id);
      } else {
        const { m } = db.prepare('SELECT COALESCE(MAX(orden), -1) AS m FROM categoria_grupos').get() as { m: number };
        grupoNuevo.set(Number(g.id), Number(db.prepare('INSERT INTO categoria_grupos (nombre, color, icono, orden) VALUES (?, ?, ?, ?)').run(g.nombre, g.color ?? '#64748b', g.icono ?? null, m + 1).lastInsertRowid));
        importado++;
      }
    }
    const opcionesCat = (c: Record<string, unknown>) => [c.grupo_id != null ? grupoNuevo.get(Number(c.grupo_id)) ?? null : null, c.oculta ? 1 : 0, c.transferencia ? 1 : 0, c.ignorar ? 1 : 0];

    // ── Categorías + compañías luz/agua + cuentas (dedup por tipo+nombre) ──
    // Las cuentas (tipo 'prestamo') guardan además su tipo y saldo inicial; sus ids se mapean para huchas y transferencias
    const cuentaIdMap = new Map<number, number>();
    const datosCuenta = (c: Record<string, unknown>) => [
      typeof c.tipo_cuenta === 'string' ? c.tipo_cuenta : 'corriente', Number(c.saldo_inicial) || 0,
      typeof c.fecha_saldo === 'string' ? c.fecha_saldo : null, c.principal ? 1 : 0,
    ] as const;
    for (const c of categorias as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM categorias WHERE tipo = ? AND nombre = ?').get(c.tipo, c.nombre) as { id: number } | undefined;
      if (c.tipo === 'prestamo' && 'saldo_inicial' in c && (!existing || opts.overwrite)) {
        // Solo una principal: la de la copia sustituye a la que hubiera
        if (c.principal) db.prepare("UPDATE categorias SET principal = 0 WHERE tipo = 'prestamo'").run();
      }
      if (existing) {
        if (c.tipo === 'prestamo' && c.id != null) cuentaIdMap.set(Number(c.id), existing.id);
        if (opts.overwrite && c.tipo === 'prestamo' && 'saldo_inicial' in c) {
          db.prepare('UPDATE categorias SET tipo_cuenta = ?, saldo_inicial = ?, fecha_saldo = ?, principal = ? WHERE id = ?').run(...datosCuenta(c), existing.id);
        }
        bump('categorias');
        if (opts.overwrite) {
          db.prepare('UPDATE categorias SET color = ?, icono = COALESCE(?, icono) WHERE id = ?').run(c.color, c.icono ?? null, existing.id);
          if (c.tipo === 'gasto' && 'grupo_id' in c) db.prepare('UPDATE categorias SET grupo_id = COALESCE(?, grupo_id), oculta = ?, transferencia = ?, ignorar = ? WHERE id = ? AND sistema IS NULL').run(...opcionesCat(c), existing.id);
          importado++;
        }
      } else {
        const res = db.prepare('INSERT INTO categorias (tipo, nombre, color, icono, grupo_id, oculta, transferencia, ignorar) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(c.tipo, c.nombre, c.color, c.icono ?? (c.tipo === 'gasto' ? sugerirIcono(String(c.nombre)) : null), ...(c.tipo === 'gasto' ? opcionesCat(c) : [null, 0, 0, 0]));
        if (c.tipo === 'prestamo') {
          const nuevo = Number(res.lastInsertRowid);
          if (c.id != null) cuentaIdMap.set(Number(c.id), nuevo);
          if ('saldo_inicial' in c) db.prepare('UPDATE categorias SET tipo_cuenta = ?, saldo_inicial = ?, fecha_saldo = ?, principal = ? WHERE id = ?').run(...datosCuenta(c), nuevo);
        }
        importado++;
      }
    }

    // ── Fijos (dedup por tipo+gasto) ──────────────────────────────────────
    for (const f of fijos as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM fijos WHERE tipo = ? AND gasto = ?').get(f.tipo, f.gasto) as { id: number } | undefined;
      if (existing) {
        bump('fijos');
        if (opts.overwrite) {
          db.prepare('UPDATE fijos SET categoria = ?, banco = ?, importe = ?, comentario = ?, cobro = ?, vencimiento = ?, registro_tipo = ? WHERE id = ?')
            .run(f.categoria ?? null, f.banco ?? null, f.importe, f.comentario ?? null, f.cobro ?? null, f.vencimiento ?? null, parseRegistroTipo(f.registro_tipo), existing.id);
          importado++;
        }
      } else {
        db.prepare('INSERT INTO fijos (tipo, gasto, categoria, banco, importe, comentario, cobro, vencimiento, registro_tipo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(f.tipo, f.gasto, f.categoria ?? null, f.banco ?? null, f.importe, f.comentario ?? null, f.cobro ?? null, f.vencimiento ?? null, parseRegistroTipo(f.registro_tipo));
        importado++;
      }
    }

    // ── Meses: dedup por mes+anio. Si existe y no se sobrescribe, se deja
    // intacto (no se tocan sus ingresos/gastos/prestamos) ────────────────
    const mesIdMap: Record<number, number> = {};
    const vinculosPendientes: { gastoId: number; tipo: 'luz' | 'agua'; registroId: number }[] = [];
    const registroIdMap: Record<'luz' | 'agua', Record<number, number>> = { luz: {}, agua: {} };
    const duplicateMonthIds = new Set<number>();
    for (const m of meses as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM meses WHERE mes = ? AND anio = ?').get(m.mes, m.anio) as { id: number } | undefined;
      if (existing) {
        bump('meses');
        mesIdMap[m.id as number] = existing.id;
        if (opts.overwrite) {
          db.prepare('DELETE FROM ingresos WHERE mes_id = ?').run(existing.id);
          db.prepare('DELETE FROM gastos WHERE mes_id = ?').run(existing.id);
          db.prepare('DELETE FROM prestamos WHERE mes_id = ?').run(existing.id);
          db.prepare('DELETE FROM hucha_movimientos WHERE mes_id = ?').run(existing.id);
          if (m.bloqueado != null) db.prepare('UPDATE meses SET bloqueado = ? WHERE id = ?').run(m.bloqueado, existing.id);
          if (m.cierre != null) db.prepare('UPDATE meses SET cierre = ? WHERE id = ?').run(m.cierre ? 1 : 0, existing.id);
          importado++;
        } else {
          duplicateMonthIds.add(m.id as number);
        }
      } else {
        const res = db.prepare('INSERT INTO meses (nombre, mes, anio, bloqueado, cierre) VALUES (?, ?, ?, ?, ?)').run(m.nombre, m.mes, m.anio, m.bloqueado ?? 0, m.cierre ? 1 : 0);
        mesIdMap[m.id as number] = Number(res.lastInsertRowid);
        importado++;
      }
    }

    // ── Ingresos / Gastos / Préstamos: se omiten si su mes es un duplicado
    // y no se ha pedido sobrescribir ──────────────────────────────────────
    for (const i of ingresos as Array<Record<string, unknown>>) {
      if (duplicateMonthIds.has(i.mes_id as number)) continue;
      const newMesId = mesIdMap[i.mes_id as number];
      if (!newMesId) continue;
      db.prepare('INSERT INTO ingresos (mes_id, inquilino, aportacion, comentario, fecha, banco) VALUES (?, ?, ?, ?, ?, ?)').run(newMesId, i.inquilino, i.aportacion, i.comentario ?? null, i.fecha ?? null, i.banco ?? null);
      importado++;
    }
    for (const g of gastos as Array<Record<string, unknown>>) {
      if (duplicateMonthIds.has(g.mes_id as number)) continue;
      const newMesId = mesIdMap[g.mes_id as number];
      if (!newMesId) continue;
      const registroTipo = parseRegistroTipo(g.registro_tipo);
      const res = db.prepare('INSERT INTO gastos (mes_id, gasto, fecha, categoria, banco, importe, comentario, cobrado, registro_tipo, importe_previsto) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(newMesId, g.gasto, g.fecha ?? null, g.categoria ?? null, g.banco ?? null, g.importe, g.comentario ?? null, g.cobrado ? 1 : 0, registroTipo, g.importe_previsto ?? null);
      // El id del registro cambia al importarlo: se enlaza al final
      if (registroTipo && g.registro_id != null) vinculosPendientes.push({ gastoId: Number(res.lastInsertRowid), tipo: registroTipo, registroId: Number(g.registro_id) });
      importado++;
    }
    for (const p of prestamos as Array<Record<string, unknown>>) {
      if (duplicateMonthIds.has(p.mes_id as number)) continue;
      const newMesId = mesIdMap[p.mes_id as number];
      if (!newMesId) continue;
      db.prepare('INSERT INTO prestamos (mes_id, gasto, fecha, categoria, banco, importe, comentario) VALUES (?, ?, ?, ?, ?, ?, ?)').run(newMesId, p.gasto, p.fecha ?? null, p.categoria ?? null, p.banco ?? null, p.importe, p.comentario ?? null);
      importado++;
    }

    // ── Registro Luz / Agua (dedup por anio+nombre) ──────────────────────
    for (const r of registro_luz as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM registro_luz WHERE anio = ? AND nombre = ?').get(r.anio, r.nombre) as { id: number } | undefined;
      if (existing) {
        registroIdMap.luz[r.id as number] = existing.id;
        bump('registro_luz');
        if (opts.overwrite) {
          db.prepare('UPDATE registro_luz SET importe = ?, kwh = ?, fecha_lectura_inicio = ?, fecha_lectura_fin = ?, fecha_cobro = ?, precio_kwh = ?, compania = ? WHERE id = ?')
            .run(r.importe, r.kwh ?? null, r.fecha_lectura_inicio ?? null, r.fecha_lectura_fin ?? null, r.fecha_cobro ?? null, r.precio_kwh ?? null, r.compania ?? null, existing.id);
          importado++;
        }
      } else {
        registroIdMap.luz[r.id as number] = Number(db.prepare('INSERT INTO registro_luz (anio, nombre, importe, kwh, fecha_lectura_inicio, fecha_lectura_fin, fecha_cobro, precio_kwh, compania) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(r.anio, r.nombre, r.importe, r.kwh ?? null, r.fecha_lectura_inicio ?? null, r.fecha_lectura_fin ?? null, r.fecha_cobro ?? null, r.precio_kwh ?? null, r.compania ?? null).lastInsertRowid);
        importado++;
      }
    }
    for (const r of registro_agua as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM registro_agua WHERE anio = ? AND nombre = ?').get(r.anio, r.nombre) as { id: number } | undefined;
      if (existing) {
        registroIdMap.agua[r.id as number] = existing.id;
        bump('registro_agua');
        if (opts.overwrite) {
          db.prepare('UPDATE registro_agua SET importe = ?, m3 = ?, fecha_lectura_inicio = ?, fecha_lectura_fin = ?, fecha_cobro = ?, compania = ? WHERE id = ?')
            .run(r.importe, r.m3 ?? null, r.fecha_lectura_inicio ?? null, r.fecha_lectura_fin ?? null, r.fecha_cobro ?? null, r.compania ?? null, existing.id);
          importado++;
        }
      } else {
        registroIdMap.agua[r.id as number] = Number(db.prepare('INSERT INTO registro_agua (anio, nombre, importe, m3, fecha_lectura_inicio, fecha_lectura_fin, fecha_cobro, compania) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(r.anio, r.nombre, r.importe, r.m3 ?? null, r.fecha_lectura_inicio ?? null, r.fecha_lectura_fin ?? null, r.fecha_cobro ?? null, r.compania ?? null).lastInsertRowid);
        importado++;
      }
    }

    // ── Vínculos gasto ↔ registro, con los ids ya importados. Un registro
    // solo lleva una línea: si ya tiene otra, la importada queda como previsión
    for (const v of vinculosPendientes) {
      const nuevoId = registroIdMap[v.tipo][v.registroId];
      const ocupado = nuevoId != null && db.prepare('SELECT 1 FROM gastos WHERE registro_tipo = ? AND registro_id = ?').get(v.tipo, nuevoId);
      if (nuevoId != null && !ocupado) db.prepare('UPDATE gastos SET registro_id = ? WHERE id = ?').run(nuevoId, v.gastoId);
    }

    // ── Ahorro (dedup por anio) + mapeo de ids para ahorro_mes ───────────
    const ahorroIdMap: Record<number, number> = {};
    for (const a of ahorro as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM ahorro WHERE anio = ?').get(a.anio) as { id: number } | undefined;
      if (existing) {
        bump('ahorro');
        if (opts.overwrite) { db.prepare('UPDATE ahorro SET objetivo_anual = ?, modo = ? WHERE id = ?').run(a.objetivo_anual, modoAhorro(a.modo), existing.id); importado++; }
        ahorroIdMap[a.id as number] = existing.id;
      } else {
        const res = db.prepare('INSERT INTO ahorro (anio, objetivo_anual, modo) VALUES (?, ?, ?)').run(a.anio, a.objetivo_anual, modoAhorro(a.modo));
        ahorroIdMap[a.id as number] = Number(res.lastInsertRowid);
        importado++;
      }
    }
    for (const am of ahorro_mes as Array<Record<string, unknown>>) {
      const newId = ahorroIdMap[am.ahorro_id as number];
      if (!newId) continue;
      const existing = db.prepare('SELECT id FROM ahorro_mes WHERE ahorro_id = ? AND mes = ?').get(newId, am.mes) as { id: number } | undefined;
      if (existing) {
        bump('ahorro_mes');
        if (opts.overwrite) { db.prepare('UPDATE ahorro_mes SET aportado = ? WHERE id = ?').run(am.aportado, existing.id); importado++; }
      } else {
        db.prepare('INSERT INTO ahorro_mes (ahorro_id, mes, aportado) VALUES (?, ?, ?)').run(newId, am.mes, am.aportado);
        importado++;
      }
    }

    // ── Huchas (dedup por nombre). Las copias anteriores traen Objetivos: cada uno pasa a ser
    //    una hucha con lo aportado como saldo inicial, igual que en la migración de la base de datos.
    const huchasEntrada = (huchas.length ? huchas : (ahorro_objetivos as Array<Record<string, unknown>>).map(o => ({
      nombre: o.nombre, emoji: o.emoji, saldo_inicial: o.aportado,
      objetivo: Number(o.objetivo) > 0 ? o.objetivo : null,
      fecha_objetivo: typeof o.fecha_objetivo === 'string' ? o.fecha_objetivo.slice(0, 7) : null,
    }))) as Array<Record<string, unknown>>;
    const huchaIdMap: Record<number, number> = {};
    const cuentaDe = (id: unknown) => (id != null ? cuentaIdMap.get(Number(id)) ?? null : null);
    for (const h of huchasEntrada) {
      const datos = [h.emoji ?? null, Number(h.saldo_inicial) || 0, h.objetivo ?? null, h.objetivo ? (h.fecha_objetivo ?? null) : null] as const;
      const existing = db.prepare('SELECT id FROM huchas WHERE nombre = ?').get(h.nombre) as { id: number } | undefined;
      if (existing) {
        bump('huchas');
        if (opts.overwrite) {
          db.prepare('UPDATE huchas SET emoji = ?, saldo_inicial = ?, objetivo = ?, fecha_objetivo = ?, cuenta_id = ? WHERE id = ?').run(...datos, cuentaDe(h.cuenta_id), existing.id);
          importado++;
        }
        if (h.id != null) huchaIdMap[Number(h.id)] = existing.id;
      } else {
        const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM huchas').get() as { m: number };
        const res = db.prepare('INSERT INTO huchas (nombre, emoji, saldo_inicial, objetivo, fecha_objetivo, orden, cuenta_id) VALUES (?, ?, ?, ?, ?, ?, ?)').run(h.nombre, ...datos, m + 1, cuentaDe(h.cuenta_id));
        if (h.id != null) huchaIdMap[Number(h.id)] = Number(res.lastInsertRowid);
        importado++;
      }
      // El icono de la hucha (las copias antiguas no lo traen)
      const idHucha = h.id != null ? huchaIdMap[Number(h.id)] : undefined;
      if (idHucha != null && (!existing || opts.overwrite) && typeof h.icono === 'string' && h.icono) db.prepare('UPDATE huchas SET icono = ? WHERE id = ?').run(h.icono, idHucha);
    }

    // ── Aportaciones y retiradas: se omiten si su mes es un duplicado sin sobrescribir ──
    for (const mv of hucha_movimientos as Array<Record<string, unknown>>) {
      if (duplicateMonthIds.has(mv.mes_id as number)) continue;
      const mesId = mesIdMap[mv.mes_id as number];
      const huchaId = huchaIdMap[mv.hucha_id as number];
      if (!mesId || !huchaId || !Number.isFinite(Number(mv.importe))) continue;
      db.prepare('INSERT INTO hucha_movimientos (hucha_id, mes_id, fecha, importe, comentario, hecho, cuenta_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(huchaId, mesId, mv.fecha ?? null, Number(mv.importe), mv.comentario ?? null, mv.hecho === 0 ? 0 : 1, cuentaDe(mv.cuenta_id));
      importado++;
    }

    // ── Ahorro previsto del Previsto (dedup por hucha + concepto) ─────────
    for (const ap of ahorro_previsto as Array<Record<string, unknown>>) {
      const huchaId = huchaIdMap[ap.hucha_id as number];
      const importe = Number(ap.importe);
      if (!huchaId || !(importe > 0)) continue;
      const concepto = typeof ap.concepto === 'string' && ap.concepto.trim() ? ap.concepto.trim() : null;
      const existing = db.prepare('SELECT id FROM ahorro_previsto WHERE hucha_id = ? AND concepto IS ?').get(huchaId, concepto) as { id: number } | undefined;
      if (existing) {
        bump('ahorro_previsto');
        if (opts.overwrite) { db.prepare('UPDATE ahorro_previsto SET importe = ? WHERE id = ?').run(importe, existing.id); importado++; }
      } else {
        const { m } = db.prepare('SELECT COALESCE(MAX(orden), 0) AS m FROM ahorro_previsto').get() as { m: number };
        db.prepare('INSERT INTO ahorro_previsto (hucha_id, concepto, importe, orden) VALUES (?, ?, ?, ?)').run(huchaId, concepto, importe, m + 1);
        importado++;
      }
    }

    // ── Previsto auto (dedup por tipo) ─────────────────────────────────
    for (const p of presupuesto_auto as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM presupuesto_auto WHERE tipo = ?').get(p.tipo) as { id: number } | undefined;
      if (existing) {
        bump('presupuesto_auto');
        if (opts.overwrite) { db.prepare('UPDATE presupuesto_auto SET banco = ?, categoria = ?, redondeo = ?, desglose = ? WHERE id = ?').run(p.banco ?? null, p.categoria ?? null, p.redondeo ?? 1, p.desglose ?? 0, existing.id); importado++; }
      } else {
        db.prepare('INSERT INTO presupuesto_auto (tipo, banco, categoria, redondeo, desglose) VALUES (?, ?, ?, ?, ?)').run(p.tipo, p.banco ?? null, p.categoria ?? null, p.redondeo ?? 1, p.desglose ?? 0);
        importado++;
      }
    }

    // ── Recurrentes (dedup por nombre) ────────────────────────────────────
    for (const r of hogar_recurrentes as Array<Record<string, unknown>>) {
      const existing = db.prepare('SELECT id FROM hogar_recurrentes WHERE nombre = ?').get(r.nombre) as { id: number } | undefined;
      if (existing) {
        bump('hogar_recurrentes');
        if (opts.overwrite) {
          db.prepare('UPDATE hogar_recurrentes SET importe = ?, cobro = ?, periodicidad = ?, meses = ?, comentario = ?, categoria = ?, banco = ?, registro_tipo = ?, fin = ?, aparte = ? WHERE id = ?')
            .run(r.importe ?? 0, r.cobro ?? null, r.periodicidad ?? 'mensual', r.meses ?? null, r.comentario ?? null, r.categoria ?? null, r.banco ?? null, parseRegistroTipo(r.registro_tipo), r.fin ?? null, r.aparte ? 1 : 0, existing.id);
          importado++;
        }
      } else {
        db.prepare('INSERT INTO hogar_recurrentes (nombre, importe, cobro, periodicidad, meses, comentario, categoria, banco, registro_tipo, fin, aparte) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(r.nombre, r.importe ?? 0, r.cobro ?? null, r.periodicidad ?? 'mensual', r.meses ?? null, r.comentario ?? null, r.categoria ?? null, r.banco ?? null, parseRegistroTipo(r.registro_tipo), r.fin ?? null, r.aparte ? 1 : 0);
        importado++;
      }
    }

    // ── Transferencias entre cuentas (dedup por fecha, cuentas e importe) ──
    for (const t of transferencias as Array<Record<string, unknown>>) {
      const origen = cuentaDe(t.origen_id), destino = cuentaDe(t.destino_id), importe = Number(t.importe);
      if (!origen || !destino || origen === destino || !(importe > 0) || typeof t.fecha !== 'string') continue;
      const existing = db.prepare('SELECT id FROM transferencias WHERE fecha = ? AND origen_id = ? AND destino_id = ? AND abs(importe - ?) < 0.005').get(t.fecha, origen, destino, importe);
      if (existing) { bump('transferencias'); continue; }
      db.prepare('INSERT INTO transferencias (fecha, origen_id, destino_id, importe, concepto, comentario) VALUES (?, ?, ?, ?, ?, ?)')
        .run(t.fecha, origen, destino, importe, t.concepto ?? null, t.comentario ?? null);
      importado++;
    }

    // Copias anteriores: el ahorro apuntado como gasto pasa a ser aportación a una hucha
    convertirGastosAhorro(db);

    // Copias anteriores: los fijos con vencimiento pasan a Recurrentes con fecha de fin
    pasarFijosConVencimientoARecurrentes(db);

    // ── Presupuesto por categoría y mes (por nombre de categoría) ─────────
    const [presImp, presDup] = importarPresupuesto(null, presupuesto_categorias, opts.overwrite);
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
  // Restaurar la copia del Hogar es solo para administradores, igual que en Configuración
  if (session.role !== 'admin') return NextResponse.json({ error: 'Sin permisos' }, { status: 403 });

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'JSON inválido' }, { status: 400 }); }
  if (body.type !== 'hogar') return NextResponse.json({ error: 'El fichero no es de tipo hogar' }, { status: 400 });

  const data = (body.data ?? {}) as Record<string, unknown[]>;
  const mode = body.mode === 'check' ? 'check' : 'apply';
  const overwrite = body.overwrite === true;

  try {
    if (mode === 'check') {
      const { duplicates, breakdown } = runImport(data, { commit: false, overwrite: true });
      return NextResponse.json({ ok: true, duplicates, breakdown });
    }
    const { importado } = runImport(data, { commit: true, overwrite });
    return NextResponse.json({ ok: true, importado });
  } catch (err) {
    console.error('[import/hogar]', err);
    return NextResponse.json({ error: 'Error al importar los datos' }, { status: 500 });
  }
}
