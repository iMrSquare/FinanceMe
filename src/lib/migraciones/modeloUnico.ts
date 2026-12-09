import type Database from 'better-sqlite3';
import { crearEsquemaModeloUnico, MARCA_MODELO_UNICO, modeloUnicoMigrado } from '../modelo/esquema';
import { saldosDeAmbito, totalesPorMes } from '../modelo/saldos';
import { fotoLegado, usuariosConPersonal, type FotoLegado } from './legado';

/**
 * Migración al modelo único (Fase 0): copia Personal y Hogar de las tablas antiguas a las nuevas, en una sola
 * transacción, y comprueba que los saldos de cada cuenta y hucha y los totales de cada mes son los mismos antes
 * y después (al céntimo). Si algo no cuadra, o falta una decisión, se revierte todo y el informe dice por qué.
 *
 * - Idempotente: con la marca `modelo_unico_v1` en app_settings no hace nada.
 * - Las tablas antiguas no se tocan, salvo `meses` y `categorias`, que se renombran a `hogar_meses_v1` y
 *   `hogar_categorias_v1` para dejar sitio a las nuevas.
 * - Lo que necesita una decisión (nombres de cuenta que no existen, fundir huchas con cuentas del mismo nombre,
 *   enlazar movimientos entre Personal y Hogar) va en un archivo de decisiones; ver `Decisiones`.
 */

// ── Decisiones ──────────────────────────────────────────────────────────

export interface Decisiones {
  /**
   * Nombres de cuenta escritos en una línea que no corresponden a ninguna cuenta del ámbito.
   * ámbito ('hogar' | 'personal:<userId>') → nombre → cuenta a la que va ('' = sin cuenta; null = sin decidir).
   */
  cuentas_desconocidas: Record<string, Record<string, string | null>>;
  /** Huchas sin cuenta que se llaman como una cuenta: ámbito → nombre → fundirlas en una sola cuenta */
  fundir_huchas: Record<string, Record<string, boolean>>;
  /** Pares candidatos Personal ↔ Hogar: solo se enlazan los que tengan `enlazar: true` */
  enlazar: { personal: string; hogar: string; tipo: 'aportacion' | 'pagado_por_mi'; descripcion: string; enlazar: boolean }[];
}

export const DECISIONES_VACIAS: Decisiones = { cuentas_desconocidas: {}, fundir_huchas: {}, enlazar: [] };

export interface Informe {
  ok: boolean;
  dryRun: boolean;
  /** Ya estaba migrada: no se ha hecho nada */
  yaMigrada: boolean;
  /** Motivo por el que no se ha migrado (decisiones pendientes o diferencias) */
  errores: string[];
  avisos: string[];
  resumen: string[];
  /** Cuentas del Hogar que parecen una copia de una cuenta personal (solo se listan) */
  replicas: string[];
  diferencias: string[];
  /** Las decisiones con lo que falta por decidir ya añadido (para guardar en el archivo) */
  decisiones: Decisiones;
}

class Parada extends Error {}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, '0');
const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

type Db = Database.Database;

// ── Ámbitos de origen ───────────────────────────────────────────────────

/** Un ámbito antiguo: dónde están sus cosas */
interface Origen {
  clave: string;
  userId: number | null;
  ambitoId: number;
  /** cuenta antigua id → nueva id; nombre → nueva id */
  cuentaPorIdViejo: Map<number, number>;
  cuentaPorNombre: Map<string, number>;
  principal: number | null;
  /** hucha antigua id → cuenta nueva id */
  huchaCuenta: Map<number, number>;
  /** hucha antigua id → cuenta_id antiguo de la hucha (null si no tenía) */
  huchaCuentaVieja: Map<number, number | null>;
  categoriaPorNombre: Map<string, number>;
  /** 'AAAA-MM' → mes nuevo */
  mesPorClave: Map<string, number>;
  /** mes antiguo id → clave */
  claveMesViejo: Map<number, string>;
}

function nuevoOrigen(clave: string, userId: number | null, ambitoId: number): Origen {
  return {
    clave, userId, ambitoId, cuentaPorIdViejo: new Map(), cuentaPorNombre: new Map(), principal: null,
    huchaCuenta: new Map(), huchaCuentaVieja: new Map(), categoriaPorNombre: new Map(), mesPorClave: new Map(), claveMesViejo: new Map(),
  };
}

// ── Utilidades de copia ─────────────────────────────────────────────────

function nombreVisible(nombre: string): string {
  return (nombre.trim().split(/\s+/)[0] || nombre).slice(0, 40);
}

function ajustesDe(db: Db, userId: number | null): Record<string, unknown> {
  const get = (k: string) => (db.prepare('SELECT value FROM app_settings WHERE key = ?').get(k) as { value: string } | undefined)?.value;
  const base = userId != null ? `inicio_mes:user:${userId}` : 'inicio_mes:hogar';
  const out: Record<string, unknown> = {};
  const leer = (v: string | undefined) => { try { return v ? JSON.parse(v) : undefined; } catch { return undefined; } };
  const inicio = leer(get(base));
  const cortes = leer(get(`${base}:cortes`));
  const cierre = get('cierre_desde');
  if (inicio) out.inicio_mes = inicio;
  if (cortes) out.cortes = cortes;
  if (cierre != null) out.cierre_desde = Number(cierre);
  // Objetivo de ahorro de cada año y lo apuntado a mano por mes (pantalla Ahorro)
  const t = userId != null ? { a: 'personal_ahorro', m: 'personal_ahorro_mes', w: ' WHERE user_id = ?' } : { a: 'ahorro', m: 'ahorro_mes', w: '' };
  if (tablaExiste(db, t.a) && tablaExiste(db, t.m)) {
    const cols = columnas(db, t.a);
    const ahorro: Record<string, { objetivo_anual: number; modo: string; meses: Record<string, number> }> = {};
    for (const r of db.prepare(`SELECT * FROM ${t.a}${t.w}`).all(...(userId != null ? [userId] : [])) as { id: number; anio: number; objetivo_anual: number; modo?: string }[]) {
      const meses = Object.fromEntries((db.prepare(`SELECT mes, aportado FROM ${t.m} WHERE ahorro_id = ? AND aportado != 0`).all(r.id) as { mes: number; aportado: number }[])
        .map(m => [String(m.mes), m.aportado]));
      if (!r.objetivo_anual && !Object.keys(meses).length) continue;
      ahorro[String(r.anio)] = { objetivo_anual: r.objetivo_anual ?? 0, modo: cols.has('modo') ? r.modo ?? 'anual' : 'anual', meses };
    }
    if (Object.keys(ahorro).length) out.ahorro = ahorro;
  }
  return out;
}

function tablaExiste(db: Db, nombre: string): boolean {
  return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(nombre);
}

function columnas(db: Db, tabla: string): Set<string> {
  return new Set((db.prepare(`PRAGMA table_info(${tabla})`).all() as { name: string }[]).map(c => c.name));
}

// ── La migración ────────────────────────────────────────────────────────

export interface OpcionesMigracion {
  dryRun?: boolean;
  decisiones?: Partial<Decisiones>;
  /** Fecha de hoy para decidir qué está realizado (los tests la fijan) */
  hoy?: Date;
}

export function migrarModeloUnico(db: Db, op: OpcionesMigracion = {}): Informe {
  const dec: Decisiones = {
    cuentas_desconocidas: structuredClone(op.decisiones?.cuentas_desconocidas ?? {}),
    fundir_huchas: structuredClone(op.decisiones?.fundir_huchas ?? {}),
    enlazar: structuredClone(op.decisiones?.enlazar ?? []),
  };
  const inf: Informe = { ok: false, dryRun: !!op.dryRun, yaMigrada: false, errores: [], avisos: [], resumen: [], replicas: [], diferencias: [], decisiones: dec };
  if (modeloUnicoMigrado(db)) {
    inf.ok = true; inf.yaMigrada = true;
    inf.resumen.push('La base de datos ya está en el modelo único: no se ha hecho nada.');
    return inf;
  }
  const hoy = op.hoy ?? new Date();

  try {
    db.transaction(() => {
      const antes = fotoLegado(db, hoy);
      const ctx = copiar(db, dec, inf);
      verificar(db, antes, ctx, inf, hoy);
      if (inf.errores.length) throw new Parada('decisiones');
      if (inf.diferencias.length) throw new Parada('diferencias');
      db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(MARCA_MODELO_UNICO, new Date().toISOString());
      if (op.dryRun) throw new Parada('dry-run');
    })();
    inf.ok = true;
  } catch (e) {
    if (e instanceof Parada) {
      inf.ok = e.message === 'dry-run';
    } else {
      inf.ok = false;
      inf.errores.push(`Error inesperado: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return inf;
}

interface Contexto {
  origenes: Origen[];
  /** Movimientos (legado) que van a una cuenta por una decisión de cuentas_desconocidas: antes no estaban en ninguna */
  reasignados: Set<string>;
  /** Esperado para cada cuenta nueva: id → saldos (cuentas fundidas = suma de las partes) */
  esperado: Map<number, { actual: number; proyectado: number; de: string }>;
}

function copiar(db: Db, dec: Decisiones, inf: Informe): Contexto {
  const usuarios = usuariosConPersonal(db);
  const todosUsuarios = db.prepare('SELECT id, nombre, role FROM users ORDER BY id').all() as { id: number; nombre: string; role: string }[];

  // Las tablas antiguas con nombre de las nuevas se apartan (con sus datos intactos)
  for (const [viejo, nuevo] of [['meses', 'hogar_meses_v1'], ['categorias', 'hogar_categorias_v1']]) {
    if (tablaExiste(db, viejo) && !tablaExiste(db, nuevo)) db.exec(`ALTER TABLE ${viejo} RENAME TO ${nuevo}`);
  }
  crearEsquemaModeloUnico(db);

  // Ámbitos y miembros
  const hogarId = Number(db.prepare("INSERT INTO ambitos (tipo, nombre, ajustes) VALUES ('hogar', 'Hogar', ?)").run(JSON.stringify(ajustesDe(db, null))).lastInsertRowid);
  const miembroHogar = new Map<number, { id: number; nombre: string }>();
  for (const u of todosUsuarios) {
    const nombre = nombreVisible(u.nombre);
    const id = Number(db.prepare('INSERT INTO miembros (ambito_id, user_id, rol, nombre_visible) VALUES (?, ?, ?, ?)')
      .run(hogarId, u.id, u.role === 'visor' ? 'ver' : 'editar', nombre).lastInsertRowid);
    miembroHogar.set(u.id, { id, nombre });
  }
  const hogar = nuevoOrigen('hogar', null, hogarId);
  const origenes: Origen[] = [hogar];
  for (const uid of usuarios) {
    const u = todosUsuarios.find(x => x.id === uid)!;
    const id = Number(db.prepare("INSERT INTO ambitos (tipo, nombre, user_id, ajustes) VALUES ('personal', 'Personal', ?, ?)").run(uid, JSON.stringify(ajustesDe(db, uid))).lastInsertRowid);
    db.prepare("INSERT INTO miembros (ambito_id, user_id, rol, nombre_visible) VALUES (?, ?, 'editar', ?)").run(id, uid, nombreVisible(u.nombre));
    origenes.push(nuevoOrigen(`personal:${uid}`, uid, id));
  }
  const P = (o: Origen) => o.userId != null;
  const esperado: Contexto['esperado'] = new Map();

  // ── Cuentas ──
  for (const o of origenes) {
    const filas = (P(o)
      ? db.prepare('SELECT id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal FROM personal_bancos WHERE user_id = ? ORDER BY id').all(o.userId)
      : db.prepare("SELECT id, nombre, color, tipo_cuenta AS tipo, saldo_inicial, fecha_saldo, principal FROM hogar_categorias_v1 WHERE tipo = 'prestamo' ORDER BY id").all()
    ) as { id: number; nombre: string; color: string; tipo: string | null; saldo_inicial: number | null; fecha_saldo: string | null; principal: number }[];
    filas.forEach((c, i) => {
      const id = Number(db.prepare('INSERT INTO cuentas (ambito_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal, orden) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(o.ambitoId, c.nombre, c.color, c.tipo || 'corriente', c.saldo_inicial ?? 0, c.fecha_saldo, c.principal ? 1 : 0, i).lastInsertRowid);
      o.cuentaPorIdViejo.set(c.id, id);
      o.cuentaPorNombre.set(c.nombre, id);
      if (c.principal) o.principal = id;
    });
  }

  // ── Huchas → cuentas de ahorro ──
  for (const o of origenes) {
    const huchas = (P(o)
      ? db.prepare('SELECT * FROM personal_huchas WHERE user_id = ? ORDER BY orden, id').all(o.userId)
      : db.prepare('SELECT * FROM huchas ORDER BY orden, id').all()
    ) as { id: number; nombre: string; icono: string | null; saldo_inicial: number; objetivo: number | null; fecha_objetivo: string | null; orden: number; cuenta_id: number | null }[];
    for (const h of huchas) {
      o.huchaCuentaVieja.set(h.id, h.cuenta_id ?? null);
      const conCuenta = h.cuenta_id != null ? o.cuentaPorIdViejo.get(h.cuenta_id) : undefined;
      const mismoNombre = o.cuentaPorNombre.get(h.nombre);
      let destino: number | undefined = conCuenta;
      if (destino == null && mismoNombre != null) {
        const d = (dec.fundir_huchas[o.clave] ??= {});
        if (!(h.nombre in d)) d[h.nombre] = false;
        if (d[h.nombre]) destino = mismoNombre;
      }
      if (destino != null) {
        db.prepare("UPDATE cuentas SET tipo = 'ahorro', saldo_inicial = saldo_inicial + ?, objetivo = COALESCE(?, objetivo), fecha_objetivo = COALESCE(?, fecha_objetivo), icono = COALESCE(icono, ?) WHERE id = ?")
          .run(h.saldo_inicial ?? 0, h.objetivo, h.fecha_objetivo, h.icono, destino);
        inf.resumen.push(`${o.clave}: la hucha «${h.nombre}» se funde con la cuenta «${nombreCuenta(db, destino)}».`);
      } else {
        let nombre = h.nombre;
        if (mismoNombre != null) {
          nombre = `${h.nombre} (hucha)`;
          inf.avisos.push(`${o.clave}: la hucha «${h.nombre}» se llama como una cuenta y no se funde: pasa a llamarse «${nombre}».`);
        }
        destino = Number(db.prepare("INSERT INTO cuentas (ambito_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal, objetivo, fecha_objetivo, icono, orden) VALUES (?, ?, '#10b981', 'ahorro', ?, NULL, 0, ?, ?, ?, ?)")
          .run(o.ambitoId, nombre, h.saldo_inicial ?? 0, h.objetivo, h.fecha_objetivo, h.icono, 100 + (h.orden ?? 0)).lastInsertRowid);
        o.cuentaPorNombre.set(nombre, destino);
      }
      o.huchaCuenta.set(h.id, destino);
    }
  }

  // ── Grupos y categorías ──
  for (const o of origenes) {
    const grupos = (P(o)
      ? db.prepare('SELECT * FROM personal_categoria_grupos WHERE user_id = ? ORDER BY orden, id').all(o.userId)
      : tablaExiste(db, 'categoria_grupos') ? db.prepare('SELECT * FROM categoria_grupos ORDER BY orden, id').all() : []
    ) as { id: number; nombre: string; color: string; icono: string | null; orden: number }[];
    const grupo = new Map<number, number>();
    for (const g of grupos) {
      grupo.set(g.id, Number(db.prepare('INSERT INTO grupos (ambito_id, nombre, color, icono, orden) VALUES (?, ?, ?, ?, ?)').run(o.ambitoId, g.nombre, g.color, g.icono, g.orden).lastInsertRowid));
    }
    const cats = (P(o)
      ? db.prepare('SELECT * FROM personal_categorias WHERE user_id = ? ORDER BY id').all(o.userId)
      : db.prepare("SELECT * FROM hogar_categorias_v1 WHERE tipo = 'gasto' ORDER BY id").all()
    ) as { nombre: string; color: string; icono: string | null; grupo_id: number | null; oculta: number | null; transferencia: number | null; ignorar: number | null; sistema: string | null }[];
    for (const c of cats) {
      const id = Number(db.prepare('INSERT INTO categorias (ambito_id, nombre, color, icono, grupo_id, oculta, transferencia, ignorar, sistema) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(o.ambitoId, c.nombre, c.color, c.icono, c.grupo_id != null ? grupo.get(c.grupo_id) ?? null : null, c.oculta ?? 0, c.transferencia ?? 0, c.ignorar ?? 0, c.sistema).lastInsertRowid);
      o.categoriaPorNombre.set(c.nombre, id);
    }
  }

  /** Categoría por nombre; si no existe (texto suelto de una línea antigua), se crea y se avisa */
  const categoria = (o: Origen, nombre: string | null | undefined): number | null => {
    if (!nombre?.trim()) return null;
    const id = o.categoriaPorNombre.get(nombre);
    if (id != null) return id;
    const nuevo = Number(db.prepare('INSERT INTO categorias (ambito_id, nombre) VALUES (?, ?)').run(o.ambitoId, nombre).lastInsertRowid);
    o.categoriaPorNombre.set(nombre, nuevo);
    inf.avisos.push(`${o.clave}: la categoría «${nombre}» no existía y se ha creado.`);
    return nuevo;
  };

  /** Cuenta por nombre; un nombre que no existe necesita decisión */
  const pendientes = new Set<string>();
  const reasignados = new Set<string>();
  let reasignada = false;
  const cuenta = (o: Origen, nombre: string | null | undefined): number | null => {
    if (!nombre?.trim()) return null;
    const id = o.cuentaPorNombre.get(nombre);
    if (id != null) return id;
    const d = (dec.cuentas_desconocidas[o.clave] ??= {});
    if (!(nombre in d)) d[nombre] = null;
    const v = d[nombre];
    if (v == null) { pendientes.add(`${o.clave}: «${nombre}»`); return null; }
    if (v === '') return null;
    const otra = o.cuentaPorNombre.get(v);
    if (otra == null) { inf.errores.push(`${o.clave}: la decisión para «${nombre}» apunta a «${v}», que no es una cuenta del ámbito.`); return null; }
    reasignada = true;
    return otra;
  };

  // ── Meses ──
  const crearMes = (o: Origen, anio: number, mes: number, bloqueado = 0, autobloqueado = 1, cierre = 0): number => {
    const k = `${anio}-${pad(mes)}`;
    const ya = o.mesPorClave.get(k);
    if (ya != null) return ya;
    const id = Number(db.prepare('INSERT INTO meses (ambito_id, anio, mes, bloqueado, autobloqueado, cierre) VALUES (?, ?, ?, ?, ?, ?)')
      .run(o.ambitoId, anio, mes, bloqueado, autobloqueado, cierre).lastInsertRowid);
    o.mesPorClave.set(k, id);
    return id;
  };
  for (const o of origenes) {
    const meses = (P(o)
      ? db.prepare('SELECT id, anio, mes, bloqueado, autobloqueado, cierre FROM personal_meses WHERE user_id = ? ORDER BY anio, mes').all(o.userId)
      : db.prepare('SELECT id, anio, mes, bloqueado, autobloqueado, cierre FROM hogar_meses_v1 ORDER BY anio, mes').all()
    ) as { id: number; anio: number; mes: number; bloqueado: number; autobloqueado: number; cierre: number }[];
    for (const m of meses) {
      crearMes(o, m.anio, m.mes, m.bloqueado ?? 0, m.autobloqueado ?? 0, m.cierre ?? 0);
      o.claveMesViejo.set(m.id, `${m.anio}-${pad(m.mes)}`);
    }
  }
  const mesDeClave = (o: Origen, k: string) => { const [y, m] = k.split('-').map(Number); return crearMes(o, y, m); };

  // ── Movimientos ──
  const insMov = db.prepare(`INSERT INTO movimientos (ambito_id, mes_id, tipo, cuenta_id, contracuenta_id, fecha, importe, concepto, categoria_id, miembro_id,
      realizado, comentario, origen, registro_tipo, registro_id, importe_previsto, legado, created_at)
    VALUES (@ambito_id, @mes_id, @tipo, @cuenta_id, @contracuenta_id, @fecha, @importe, @concepto, @categoria_id, @miembro_id,
      @realizado, @comentario, @origen, @registro_tipo, @registro_id, @importe_previsto, @legado, COALESCE(@created_at, CURRENT_TIMESTAMP))`);
  const mov = (o: Origen, m: Partial<Record<string, unknown>> & { mes_id: number; tipo: string; importe: number; legado: string }) => {
    if (reasignada) reasignados.add(m.legado);
    reasignada = false;
    return insMov.run({
      ambito_id: o.ambitoId, cuenta_id: null, contracuenta_id: null, fecha: null, concepto: '', categoria_id: null, miembro_id: null,
      realizado: 1, comentario: null, origen: 'manual', registro_tipo: null, registro_id: null, importe_previsto: null, created_at: null, ...m,
    });
  };
  const n = { gastos: 0, ingresos: 0, traspasos: 0 };

  // Hogar: gastos, préstamos y aportaciones
  {
    const o = hogar;
    const cg = columnas(db, 'gastos');
    for (const g of db.prepare('SELECT * FROM gastos ORDER BY id').all() as Record<string, unknown>[]) {
      mov(o, {
        mes_id: mesDeClave(o, o.claveMesViejo.get(g.mes_id as number)!), tipo: 'gasto', cuenta_id: cuenta(o, g.banco as string | null),
        fecha: g.fecha, importe: Number(g.importe ?? 0), concepto: g.gasto, categoria_id: categoria(o, g.categoria as string | null),
        realizado: g.cobrado ? 1 : 0, comentario: g.comentario,
        registro_tipo: cg.has('registro_tipo') ? g.registro_tipo : null, registro_id: cg.has('registro_id') ? g.registro_id : null,
        importe_previsto: cg.has('importe_previsto') ? g.importe_previsto : null, legado: `gastos:${g.id}`,
      });
      n.gastos++;
    }
    if (tablaExiste(db, 'prestamos')) {
      for (const p of db.prepare('SELECT * FROM prestamos ORDER BY id').all() as Record<string, unknown>[]) {
        mov(o, {
          mes_id: mesDeClave(o, o.claveMesViejo.get(p.mes_id as number)!), tipo: 'gasto', cuenta_id: cuenta(o, p.banco as string | null),
          fecha: p.fecha, importe: Number(p.importe ?? 0), concepto: p.gasto, categoria_id: categoria(o, p.categoria as string | null),
          realizado: 0, comentario: p.comentario, legado: `prestamos:${p.id}`,
        });
        n.gastos++;
      }
    }
    const miembros = [...miembroHogar.values()].sort((a, b) => b.nombre.length - a.nombre.length);
    const sinMiembro = new Set<string>();
    for (const i of db.prepare('SELECT * FROM ingresos ORDER BY id').all() as Record<string, unknown>[]) {
      const inquilino = String(i.inquilino ?? '');
      const banco = i.banco as string | null;
      // Hoy, una aportación sin cuenta (o con una que no existe) entra en la principal
      const cuentaId = (banco ? o.cuentaPorNombre.get(banco) : undefined) ?? o.principal;
      const ni = norm(inquilino);
      const m = miembros.find(x => { const nm = norm(x.nombre); return ni === nm || ni.startsWith(`${nm} `) || ni.startsWith(`${nm}-`); });
      if (!m) sinMiembro.add(inquilino);
      mov(o, {
        mes_id: mesDeClave(o, o.claveMesViejo.get(i.mes_id as number)!), tipo: 'ingreso', cuenta_id: cuentaId,
        fecha: i.fecha ?? null, importe: Number(i.aportacion ?? 0), concepto: inquilino, miembro_id: m?.id ?? null,
        realizado: 1, comentario: i.comentario ?? null, legado: `ingresos:${i.id}`,
      });
      n.ingresos++;
    }
    for (const s of sinMiembro) inf.avisos.push(`hogar: la aportación «${s}» no corresponde a ningún miembro; queda como ingreso sin miembro.`);
  }

  // Personal: gastos e ingresos
  for (const o of origenes.filter(P)) {
    for (const g of db.prepare('SELECT * FROM personal_gastos_mes WHERE user_id = ? ORDER BY id').all(o.userId) as Record<string, unknown>[]) {
      mov(o, {
        mes_id: crearMes(o, g.anio as number, g.mes as number), tipo: 'gasto', cuenta_id: cuenta(o, g.banco as string | null),
        fecha: g.fecha, importe: Number(g.importe ?? 0), concepto: g.concepto, categoria_id: categoria(o, g.categoria as string | null),
        realizado: g.cobrado ? 1 : 0, comentario: g.comentario, created_at: g.created_at, legado: `personal_gastos_mes:${g.id}`,
      });
      n.gastos++;
    }
    for (const i of db.prepare('SELECT * FROM personal_ingresos_mes WHERE user_id = ? ORDER BY id').all(o.userId) as Record<string, unknown>[]) {
      mov(o, {
        mes_id: crearMes(o, i.anio as number, i.mes as number), tipo: 'ingreso', cuenta_id: cuenta(o, i.banco as string | null),
        fecha: i.fecha, importe: Number(i.importe ?? 0), concepto: i.concepto,
        realizado: 1, comentario: i.comentario, created_at: i.created_at, legado: `personal_ingresos_mes:${i.id}`,
      });
      n.ingresos++;
    }
  }

  // Movimientos de huchas → traspasos
  for (const o of origenes) {
    const t = P(o) ? { mv: 'personal_hucha_movimientos', h: 'personal_huchas' } : { mv: 'hucha_movimientos', h: 'huchas' };
    const filas = db.prepare(`SELECT mv.* FROM ${t.mv} mv JOIN ${t.h} h ON h.id = mv.hucha_id${P(o) ? ' WHERE h.user_id = ?' : ''} ORDER BY mv.id`)
      .all(...(P(o) ? [o.userId] : [])) as { id: number; hucha_id: number; mes_id: number; fecha: string | null; importe: number; comentario: string | null; hecho: number; cuenta_id: number | null; created_at: string | null }[];
    for (const mv of filas) {
      const huchaCuenta = o.huchaCuenta.get(mv.hucha_id)!;
      const teniaCuenta = o.huchaCuentaVieja.get(mv.hucha_id) != null;
      // Hoy, solo las huchas con cuenta mueven dinero de otra cuenta (la del movimiento o la principal)
      let otra: number | null = null;
      if (teniaCuenta) {
        otra = mv.cuenta_id != null ? o.cuentaPorIdViejo.get(mv.cuenta_id) ?? null : o.principal;
        if (otra === huchaCuenta) otra = null;
      }
      const aporta = mv.importe >= 0;
      const k = o.claveMesViejo.get(mv.mes_id);
      mov(o, {
        mes_id: k ? mesDeClave(o, k) : crearMes(o, Number((mv.fecha ?? '').slice(0, 4)), Number((mv.fecha ?? '').slice(5, 7))),
        tipo: 'traspaso', cuenta_id: aporta ? otra : huchaCuenta, contracuenta_id: aporta ? huchaCuenta : otra,
        fecha: mv.fecha, importe: Math.abs(mv.importe), concepto: mv.comentario || (aporta ? 'Aportación' : 'Retirada'),
        realizado: mv.hecho ? 1 : 0, comentario: null, created_at: mv.created_at, legado: `${t.mv}:${mv.id}`,
      });
      n.traspasos++;
    }
  }

  // Transferencias entre cuentas propias → traspasos
  for (const o of origenes) {
    const filas = (P(o)
      ? db.prepare('SELECT * FROM personal_transferencias WHERE user_id = ? ORDER BY id').all(o.userId)
      : db.prepare('SELECT * FROM transferencias ORDER BY id').all()
    ) as { id: number; fecha: string; origen_id: number; destino_id: number; importe: number; concepto: string | null; comentario: string | null; created_at: string | null }[];
    for (const t of filas) {
      mov(o, {
        mes_id: mesDeClave(o, t.fecha.slice(0, 7)), tipo: 'traspaso',
        cuenta_id: o.cuentaPorIdViejo.get(t.origen_id) ?? null, contracuenta_id: o.cuentaPorIdViejo.get(t.destino_id) ?? null,
        fecha: t.fecha.slice(0, 10), importe: t.importe, concepto: t.concepto ?? '', realizado: 1, comentario: t.comentario,
        created_at: t.created_at, legado: `${P(o) ? 'personal_transferencias' : 'transferencias'}:${t.id}`,
      });
      n.traspasos++;
    }
  }

  // ── Plan (Previsto y Recurrentes) ──
  const insPlan = db.prepare(`INSERT INTO plan (ambito_id, tipo, clase, concepto, importe, periodicidad, meses, dia_cobro, cuenta_id, contracuenta_id, categoria_id,
      fin, aparte, registro_tipo, comentario, orden, legado)
    VALUES (@ambito_id, @tipo, @clase, @concepto, @importe, @periodicidad, @meses, @dia_cobro, @cuenta_id, @contracuenta_id, @categoria_id,
      @fin, @aparte, @registro_tipo, @comentario, @orden, @legado)`);
  const plan = (o: Origen, p: Partial<Record<string, unknown>> & { tipo: string; clase: string; concepto: unknown; legado: string }) => (reasignada = false, insPlan).run({
    ambito_id: o.ambitoId, importe: 0, periodicidad: 'mensual', meses: null, dia_cobro: null, cuenta_id: null, contracuenta_id: null,
    categoria_id: null, fin: null, aparte: 0, registro_tipo: null, comentario: null, orden: 0, ...p,
  });
  let nPlan = 0;
  {
    const o = hogar;
    const cf = columnas(db, 'fijos');
    for (const f of db.prepare('SELECT * FROM fijos ORDER BY id').all() as Record<string, unknown>[]) {
      plan(o, {
        tipo: f.tipo === 'ingreso' ? 'ingreso' : 'gasto', clase: 'fijo', concepto: f.gasto, importe: Number(f.importe ?? 0),
        dia_cobro: f.cobro ?? null, fin: f.vencimiento ?? null, cuenta_id: cuenta(o, f.banco as string | null),
        categoria_id: categoria(o, f.categoria as string | null), comentario: f.comentario ?? null,
        registro_tipo: cf.has('registro_tipo') ? f.registro_tipo : null, legado: `fijos:${f.id}`,
      });
      nPlan++;
    }
    for (const r of db.prepare('SELECT * FROM hogar_recurrentes ORDER BY id').all() as Record<string, unknown>[]) {
      plan(o, {
        tipo: 'gasto', clase: 'recurrente', concepto: r.nombre, importe: Number(r.importe ?? 0), periodicidad: r.periodicidad || 'mensual',
        meses: r.meses ?? null, dia_cobro: r.cobro ?? null, fin: r.fin ?? null, aparte: r.aparte ?? 0, cuenta_id: cuenta(o, r.banco as string | null),
        categoria_id: categoria(o, r.categoria as string | null), registro_tipo: r.registro_tipo ?? null, comentario: r.comentario ?? null, legado: `hogar_recurrentes:${r.id}`,
      });
      nPlan++;
    }
  }
  for (const o of origenes.filter(P)) {
    for (const f of db.prepare('SELECT * FROM personal_gastos_fijos WHERE user_id = ? ORDER BY id').all(o.userId) as Record<string, unknown>[]) {
      plan(o, {
        tipo: 'gasto', clase: 'fijo', concepto: f.gasto, importe: Number(f.importe ?? 0), dia_cobro: f.cobro ?? null, fin: f.vencimiento ?? null,
        cuenta_id: cuenta(o, f.banco as string | null), categoria_id: categoria(o, f.categoria as string | null), comentario: f.comentario ?? null,
        legado: `personal_gastos_fijos:${f.id}`,
      });
      nPlan++;
    }
    for (const f of db.prepare('SELECT * FROM personal_ingresos_fijos WHERE user_id = ? ORDER BY id').all(o.userId) as Record<string, unknown>[]) {
      plan(o, {
        tipo: 'ingreso', clase: 'fijo', concepto: f.concepto, importe: Number(f.importe ?? 0), dia_cobro: f.cobro ?? null,
        cuenta_id: cuenta(o, f.banco as string | null), comentario: f.comentario ?? null, legado: `personal_ingresos_fijos:${f.id}`,
      });
      nPlan++;
    }
    for (const r of db.prepare('SELECT * FROM personal_suscripciones WHERE user_id = ? ORDER BY id').all(o.userId) as Record<string, unknown>[]) {
      plan(o, {
        tipo: 'gasto', clase: 'recurrente', concepto: r.nombre, importe: Number(r.importe ?? 0), periodicidad: r.periodicidad || 'mensual',
        meses: r.meses ?? null, dia_cobro: r.cobro ?? null, fin: r.fin ?? null, aparte: r.aparte ?? 0, cuenta_id: cuenta(o, r.banco as string | null),
        categoria_id: categoria(o, r.categoria as string | null), comentario: r.comentario ?? null, legado: `personal_suscripciones:${r.id}`,
      });
      nPlan++;
    }
  }
  for (const o of origenes) {
    const t = P(o) ? { ap: 'personal_ahorro_previsto', h: 'personal_huchas' } : { ap: 'ahorro_previsto', h: 'huchas' };
    if (!tablaExiste(db, t.ap)) continue;
    const filas = db.prepare(`SELECT ap.* FROM ${t.ap} ap JOIN ${t.h} h ON h.id = ap.hucha_id${P(o) ? ' WHERE h.user_id = ?' : ''} ORDER BY ap.orden, ap.id`)
      .all(...(P(o) ? [o.userId] : [])) as { id: number; hucha_id: number; concepto: string | null; importe: number; orden: number }[];
    for (const ap of filas) {
      const teniaCuenta = o.huchaCuentaVieja.get(ap.hucha_id) != null;
      plan(o, {
        tipo: 'traspaso', clase: 'ahorro', concepto: ap.concepto || nombreCuenta(db, o.huchaCuenta.get(ap.hucha_id)!), importe: ap.importe,
        cuenta_id: teniaCuenta ? o.principal : null, contracuenta_id: o.huchaCuenta.get(ap.hucha_id), orden: ap.orden, legado: `${t.ap}:${ap.id}`,
      });
      nPlan++;
    }
  }

  // ── Previsto automático, presupuestos y reglas ──
  for (const o of origenes) {
    const tabla = P(o) ? 'personal_presupuesto_auto' : 'presupuesto_auto';
    if (!tablaExiste(db, tabla)) continue;
    const cols = columnas(db, tabla);
    for (const pa of (P(o) ? db.prepare(`SELECT * FROM ${tabla} WHERE user_id = ?`).all(o.userId) : db.prepare(`SELECT * FROM ${tabla}`).all()) as Record<string, unknown>[]) {
      db.prepare('INSERT OR IGNORE INTO plan_auto (ambito_id, tipo, cuenta_id, categoria_id, redondeo, desglose) VALUES (?, ?, ?, ?, ?, ?)')
        .run(o.ambitoId, pa.tipo, cuenta(o, pa.banco as string | null), categoria(o, pa.categoria as string | null),
          cols.has('redondeo') ? pa.redondeo ?? 1 : 1, cols.has('desglose') ? pa.desglose ?? 0 : 0);
    }
    const tp = P(o) ? 'personal_presupuesto_categorias' : 'presupuesto_categorias';
    if (tablaExiste(db, tp)) {
      const catTabla = P(o) ? 'personal_categorias' : 'hogar_categorias_v1';
      const filas = db.prepare(`SELECT p.anio, p.mes, p.importe, c.nombre FROM ${tp} p JOIN ${catTabla} c ON c.id = p.categoria_id${P(o) ? ' WHERE p.user_id = ?' : ''}`)
        .all(...(P(o) ? [o.userId] : [])) as { anio: number; mes: number; importe: number | null; nombre: string }[];
      for (const p of filas) {
        db.prepare('INSERT OR IGNORE INTO presupuestos (ambito_id, anio, mes, categoria_id, importe) VALUES (?, ?, ?, ?, ?)').run(o.ambitoId, p.anio, p.mes, categoria(o, p.nombre), p.importe);
      }
    }
  }
  if (tablaExiste(db, 'import_reglas')) {
    const cr = columnas(db, 'import_reglas');
    for (const r of db.prepare('SELECT * FROM import_reglas ORDER BY id').all() as Record<string, unknown>[]) {
      const o = r.user_id == null ? hogar : origenes.find(x => x.userId === r.user_id);
      if (!o) { inf.avisos.push(`La regla «${r.clave}» es de un usuario sin Personal: no se copia.`); continue; }
      let accion = String(r.accion);
      let cuentaId: number | null = cr.has('cuenta_id') && r.cuenta_id != null ? o.cuentaPorIdViejo.get(r.cuenta_id as number) ?? null : null;
      if (accion === 'hucha') { accion = 'traspaso'; cuentaId = r.hucha_id != null ? o.huchaCuenta.get(r.hucha_id as number) ?? null : null; }
      else if (accion === 'transferencia') accion = 'traspaso';
      db.prepare('INSERT OR IGNORE INTO reglas (ambito_id, clave, accion, concepto, categoria_id, cuenta_id, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(o.ambitoId, r.clave, accion, r.concepto ?? null, categoria(o, r.categoria as string | null), cuentaId, r.updated_at ?? null);
    }
  }

  for (const p of pendientes) inf.errores.push(`Falta decidir a qué cuenta va ${p} (cuentas_desconocidas: nombre de una cuenta del ámbito, o "" para dejarlo sin cuenta).`);

  // ── Pares Personal ↔ Hogar y cuentas réplica (para el informe) ──
  proponerEnlaces(db, origenes, miembroHogar, dec, inf);
  detectarReplicas(db, hogar, origenes, inf);

  inf.resumen.push(
    `Ámbitos: Hogar y ${origenes.length - 1} Personal (usuarios ${usuarios.join(', ') || 'ninguno'}).`,
    `Movimientos: ${n.gastos} gastos, ${n.ingresos} ingresos y ${n.traspasos} traspasos. Plan: ${nPlan} líneas.`,
  );

  // Esperado por cuenta nueva (se rellena en verificar)
  return { origenes, esperado, reasignados };
}

function nombreCuenta(db: Db, id: number): string {
  return (db.prepare('SELECT nombre FROM cuentas WHERE id = ?').get(id) as { nombre: string }).nombre;
}

/** Gasto en Personal ↔ aportación del mismo miembro en el Hogar, mismo importe y fechas a ±5 días */
function proponerEnlaces(db: Db, origenes: Origen[], miembros: Map<number, { id: number; nombre: string }>, dec: Decisiones, inf: Informe): void {
  const hogar = origenes[0];
  const vistos = new Set(dec.enlazar.map(e => `${e.personal}|${e.hogar}`));
  for (const o of origenes.slice(1)) {
    const m = miembros.get(o.userId!);
    if (!m) continue;
    const pares = db.prepare(`
      SELECT p.id AS pid, p.legado AS plegado, p.concepto AS pconcepto, p.importe, COALESCE(p.fecha, mp.anio || '-' || printf('%02d', mp.mes) || '-01') AS pfecha,
        h.id AS hid, h.legado AS hlegado, h.concepto AS hconcepto, COALESCE(h.fecha, mh.anio || '-' || printf('%02d', mh.mes) || '-01') AS hfecha
      FROM movimientos p JOIN meses mp ON mp.id = p.mes_id
      JOIN movimientos h ON h.ambito_id = ? AND h.tipo = 'ingreso' AND h.miembro_id = ? AND ROUND(h.importe * 100) = ROUND(p.importe * 100)
      JOIN meses mh ON mh.id = h.mes_id
      WHERE p.ambito_id = ? AND p.tipo = 'gasto'
        AND ABS(julianday(COALESCE(p.fecha, mp.anio || '-' || printf('%02d', mp.mes) || '-01')) - julianday(COALESCE(h.fecha, mh.anio || '-' || printf('%02d', mh.mes) || '-01'))) <= 5
      ORDER BY pfecha`).all(hogar.ambitoId, m.id, o.ambitoId) as
      { pid: number; plegado: string; pconcepto: string; importe: number; pfecha: string; hid: number; hlegado: string; hconcepto: string; hfecha: string }[];
    const usadosP = new Set<number>(), usadosH = new Set<number>();
    for (const p of pares) {
      if (usadosP.has(p.pid) || usadosH.has(p.hid)) continue;
      usadosP.add(p.pid); usadosH.add(p.hid);
      const k = `${p.plegado}|${p.hlegado}`;
      if (!vistos.has(k)) {
        dec.enlazar.push({ personal: p.plegado, hogar: p.hlegado, tipo: 'aportacion', enlazar: false,
          descripcion: `${o.clave} «${p.pconcepto}» ${p.pfecha} ↔ Hogar «${p.hconcepto}» ${p.hfecha}: ${p.importe.toFixed(2)} €` });
        vistos.add(k);
      }
    }
  }
  let enlazados = 0;
  for (const e of dec.enlazar.filter(x => x.enlazar)) {
    const p = db.prepare('SELECT id FROM movimientos WHERE legado = ?').get(e.personal) as { id: number } | undefined;
    const h = db.prepare('SELECT id FROM movimientos WHERE legado = ?').get(e.hogar) as { id: number } | undefined;
    if (!p || !h) { inf.errores.push(`No se encuentra el par ${e.personal} ↔ ${e.hogar} para enlazarlo.`); continue; }
    db.prepare('UPDATE movimientos SET enlace_id = ?, enlace_tipo = ? WHERE id = ?').run(h.id, e.tipo, p.id);
    db.prepare('UPDATE movimientos SET enlace_id = ?, enlace_tipo = ? WHERE id = ?').run(p.id, e.tipo, h.id);
    enlazados++;
  }
  const propuestos = dec.enlazar.filter(x => !x.enlazar).length;
  inf.resumen.push(`Enlaces Personal ↔ Hogar: ${enlazados} enlazados y ${propuestos} propuestos sin enlazar.`);
}

/**
 * Cuentas del Hogar con el nombre de una cuenta personal cuyos gastos están también en ese Personal: mismo mes,
 * importe a menos de 1 € y concepto parecido. Solo cuenta los meses en que ese Personal tiene datos, y se
 * propone si coinciden al menos la mitad.
 */
function detectarReplicas(db: Db, hogar: Origen, origenes: Origen[], inf: Informe): void {
  const palabras = (s: string) => new Set(norm(s).replace(/[^a-z]+/g, ' ').split(' ').filter(w => w.length >= 4));
  type G = { anio: number; mes: number; importe: number; concepto: string };
  const gastos = (cuentaId: number) => db.prepare(`SELECT m.anio, m.mes, mv.importe, mv.concepto FROM movimientos mv JOIN meses m ON m.id = mv.mes_id
    WHERE mv.cuenta_id = ? AND mv.tipo = 'gasto'`).all(cuentaId) as G[];
  for (const [nombre, hId] of hogar.cuentaPorNombre) {
    const deHogar = gastos(hId);
    if (!deHogar.length) continue;
    for (const o of origenes.slice(1)) {
      const pId = o.cuentaPorNombre.get(nombre);
      if (pId == null) continue;
      const mesesP = new Set((db.prepare('SELECT DISTINCT m.anio * 100 + m.mes AS k FROM movimientos mv JOIN meses m ON m.id = mv.mes_id WHERE mv.ambito_id = ?')
        .all(o.ambitoId) as { k: number }[]).map(r => r.k));
      const enMeses = deHogar.filter(g => mesesP.has(g.anio * 100 + g.mes));
      if (!enMeses.length) continue;
      const deP = gastos(pId);
      const iguales = enMeses.filter(h => deP.some(p => p.anio === h.anio && p.mes === h.mes && Math.abs(p.importe - h.importe) <= 1
        && [...palabras(p.concepto)].some(w => palabras(h.concepto).has(w))));
      if (iguales.length * 2 < enMeses.length) continue;
      inf.replicas.push(`La cuenta «${nombre}» del Hogar parece la de ${o.clave}: ${iguales.length} de sus ${enMeses.length} gastos de los meses con datos en ese Personal están también allí (${[...new Set(iguales.map(g => g.concepto))].join(', ')}). No se ha tocado.`);
    }
  }
}

// ── Verificación ───────────────────────────────────────────────────────

function verificar(db: Db, antes: FotoLegado, ctx: Contexto, inf: Informe, hoy: Date): void {
  // La regla de «realizado» depende de hoy: el cálculo nuevo se hace con la misma fecha que el antiguo
  const RealDate = Date;
  const fijo = hoy.getTime();
  class FechaFija extends RealDate {
    constructor(...args: unknown[]) { if (args.length) super(...(args as [number])); else super(fijo); }
    static now() { return fijo; }
  }
  globalThis.Date = FechaFija as DateConstructor;
  try {
    for (const o of ctx.origenes) {
      // Lo que cambia por las decisiones (líneas que antes no estaban en ninguna cuenta) se aparta para comparar y se avisa
      const conDecision = new Map(saldosDeAmbito(db, o.ambitoId).map(c => [c.id, c]));
      const apartar = (db.prepare('SELECT id, cuenta_id, legado FROM movimientos WHERE ambito_id = ?').all(o.ambitoId) as { id: number; cuenta_id: number | null; legado: string }[])
        .filter(m => ctx.reasignados.has(m.legado));
      const sinCuenta = db.prepare('UPDATE movimientos SET cuenta_id = ? WHERE id = ?');
      for (const m of apartar) sinCuenta.run(null, m.id);
      const nuevas = new Map(saldosDeAmbito(db, o.ambitoId).map(c => [c.id, c]));
      for (const m of apartar) sinCuenta.run(m.cuenta_id, m.id);
      for (const [id, c] of conDecision) {
        const d = r2(c.saldo_actual - nuevas.get(id)!.saldo_actual);
        if (Math.abs(d) >= 0.005) inf.avisos.push(`${o.clave}: «${c.nombre}» cambia ${d > 0 ? '+' : ''}${d} € por las líneas que la decisión le asigna (antes no estaban en ninguna cuenta).`);
      }
      const esperado = new Map<number, { actual: number; proyectado: number; partes: string[] }>();
      const suma = (id: number, s: { actual: number; proyectado: number }, parte: string) => {
        const e = esperado.get(id) ?? { actual: 0, proyectado: 0, partes: [] };
        e.actual += s.actual; e.proyectado += s.proyectado; e.partes.push(parte);
        esperado.set(id, e);
      };
      const viejas = antes.cuentas.get(o.clave) ?? new Map();
      for (const [nombre, s] of viejas) {
        const nuevoId = o.cuentaPorNombre.get(nombre);
        if (nuevoId == null) { inf.diferencias.push(`${o.clave}: la cuenta «${nombre}» no está en el modelo nuevo.`); continue; }
        suma(nuevoId, s, `cuenta «${nombre}»`);
      }
      // Huchas: su saldo de antes (solo lo hecho) más lo pendiente para el proyectado.
      // Si la hucha tenía cuenta, sus movimientos ya estaban en el saldo de esa cuenta: solo se suma el saldo inicial.
      const t = o.userId != null ? { h: 'personal_huchas', mv: 'personal_hucha_movimientos' } : { h: 'huchas', mv: 'hucha_movimientos' };
      const huchas = db.prepare(`SELECT h.id, h.nombre, h.saldo_inicial, h.cuenta_id,
          COALESCE((SELECT SUM(importe) FROM ${t.mv} WHERE hucha_id = h.id AND hecho = 0), 0) AS pendiente
        FROM ${t.h} h${o.userId != null ? ' WHERE h.user_id = ?' : ''}`).all(...(o.userId != null ? [o.userId] : [])) as
        { id: number; nombre: string; saldo_inicial: number; cuenta_id: number | null; pendiente: number }[];
      for (const h of huchas) {
        const destino = o.huchaCuenta.get(h.id)!;
        const saldo = antes.huchas.get(o.clave)?.get(h.nombre) ?? 0;
        if (h.cuenta_id != null) {
          // Lo que antes no pasaba por ninguna cuenta (aportado desde la propia cuenta de la hucha o sin principal)
          const principalVieja = [...o.cuentaPorIdViejo.entries()].find(([, nuevo]) => nuevo === o.principal)?.[0] ?? null;
          const fuera = db.prepare(`SELECT COALESCE(SUM(CASE WHEN hecho = 1 THEN importe END), 0) AS hecho, COALESCE(SUM(importe), 0) AS todo
            FROM ${t.mv} WHERE hucha_id = ? AND (COALESCE(cuenta_id, ?) IS NULL OR COALESCE(cuenta_id, ?) = ?)`)
            .get(h.id, principalVieja, principalVieja, h.cuenta_id) as { hecho: number; todo: number };
          suma(destino, { actual: (h.saldo_inicial ?? 0) + fuera.hecho, proyectado: (h.saldo_inicial ?? 0) + fuera.todo }, `hucha «${h.nombre}» (saldo inicial)`);
        }
        else suma(destino, { actual: saldo, proyectado: saldo + h.pendiente }, `hucha «${h.nombre}»`);
      }
      for (const [id, c] of nuevas) {
        const e = esperado.get(id) ?? { actual: 0, proyectado: 0, partes: ['nada'] };
        const da = r2(c.saldo_actual - e.actual), dp = r2(c.saldo_proyectado - e.proyectado);
        if (Math.abs(da) >= 0.005 || Math.abs(dp) >= 0.005) {
          inf.diferencias.push(`${o.clave}: «${c.nombre}» sale ${c.saldo_actual} (proyectado ${c.saldo_proyectado}) y debería ser ${r2(e.actual)} (${r2(e.proyectado)}), de ${e.partes.join(' + ')}.`);
        }
        ctx.esperado.set(id, { actual: r2(e.actual), proyectado: r2(e.proyectado), de: e.partes.join(' + ') });
      }

      // Totales por mes
      const mesesViejos = antes.meses.get(o.clave) ?? new Map();
      const mesesNuevos = new Map(totalesPorMes(db, o.ambitoId).map(m => [`${m.anio}-${pad(m.mes)}`, m]));
      // Una transferencia entre cuentas propias no era ahorro; si una de ellas pasa a ser de ahorro (al fundirla con una hucha), ahora lo es
      const ajusteAhorro = new Map((db.prepare(`SELECT m.anio || '-' || printf('%02d', m.mes) AS k, SUM(CASE
          WHEN d.tipo = 'ahorro' AND (c.id IS NULL OR c.tipo != 'ahorro') THEN mv.importe
          WHEN c.tipo = 'ahorro' AND (d.id IS NULL OR d.tipo != 'ahorro') THEN -mv.importe ELSE 0 END) AS a
        FROM movimientos mv JOIN meses m ON m.id = mv.mes_id LEFT JOIN cuentas c ON c.id = mv.cuenta_id LEFT JOIN cuentas d ON d.id = mv.contracuenta_id
        WHERE mv.ambito_id = ? AND mv.tipo = 'traspaso' AND (mv.legado LIKE 'transferencias:%' OR mv.legado LIKE 'personal_transferencias:%')
        GROUP BY k`).all(o.ambitoId) as { k: string; a: number }[]).filter(x => Math.abs(x.a) >= 0.005).map(x => [x.k, r2(x.a)]));
      for (const [k, a] of ajusteAhorro) inf.avisos.push(`${o.clave} ${k}: el ahorro cambia ${a > 0 ? '+' : ''}${a} € porque una transferencia va a (o sale de) una cuenta que ahora es de ahorro.`);
      for (const k of new Set([...mesesViejos.keys(), ...mesesNuevos.keys()])) {
        const viejo = mesesViejos.get(k) ?? { ingresos: 0, gastos: 0, ahorro: 0 };
        const v = { ...viejo, ahorro: r2(viejo.ahorro + (ajusteAhorro.get(k) ?? 0)) };
        const nn = mesesNuevos.get(k) ?? { ingresos: 0, gastos: 0, ahorro: 0 };
        for (const campo of ['ingresos', 'gastos', 'ahorro'] as const) {
          if (Math.abs(r2(v[campo] - nn[campo])) >= 0.005) inf.diferencias.push(`${o.clave} ${k}: ${campo} antes ${v[campo]}, después ${nn[campo]}.`);
        }
      }
    }
    const nCuentas = ctx.esperado.size;
    inf.resumen.push(`Verificación: ${nCuentas} cuentas y ${ctx.origenes.reduce((t, o) => t + o.mesPorClave.size, 0)} meses comparados; ${inf.diferencias.length} diferencias.`);
  } finally {
    globalThis.Date = RealDate;
  }
}

// ── Informe en texto ───────────────────────────────────────────────────

export function informeEnTexto(inf: Informe): string {
  const l: string[] = [];
  const estado = inf.yaMigrada ? 'YA MIGRADA'
    : inf.ok ? (inf.dryRun ? 'PRUEBA CORRECTA (no se ha escrito nada)' : 'MIGRADA')
    : 'NO MIGRADA';
  l.push(`Migración al modelo único: ${estado}`, '');
  const bloque = (titulo: string, xs: string[]) => { if (xs.length) l.push(`## ${titulo}`, ...xs.map(x => `- ${x}`), ''); };
  bloque('Resumen', inf.resumen);
  bloque('Falta decidir / errores', inf.errores);
  bloque('Diferencias antes ≠ después', inf.diferencias);
  bloque('Avisos', inf.avisos);
  bloque('Cuentas del Hogar que parecen una copia de una personal', inf.replicas);
  const huchas = Object.entries(inf.decisiones.fundir_huchas).flatMap(([a, xs]) => Object.entries(xs).map(([n, v]) => `${a}: «${n}» → ${v ? 'se funde' : 'no se funde'}`));
  bloque('Huchas que se llaman como una cuenta (fundir_huchas)', huchas);
  bloque('Pares Personal ↔ Hogar (enlazar)', inf.decisiones.enlazar.map(e => `${e.enlazar ? '[enlazar] ' : ''}${e.descripcion}`));
  return l.join('\n');
}
