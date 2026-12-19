'use client';

import { Fragment, useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import { ModalRegla, type FormRegla } from '@/components/reglas/ReglasView';
import Modal from '@/components/ui/Modal';
import { UploadIcon } from '@/components/icons';
import { formatEUR, formatFechaCorta } from '@/lib/format';
import { claveMovimiento, leerExtracto, NOMBRE_FORMATO, type FormatoExtracto, type MovimientoExtracto, type SaldoDia } from '@/lib/extractos';
import type { AccionImport, LineaExistente, Propuesta } from '@/lib/importacion';

const NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

interface HuchaOpc { id: number; nombre: string }
interface CuentaOpc { id: number; nombre: string }
interface Fila {
  mov: MovimientoExtracto;
  accion: AccionImport;
  concepto: string;
  categoria: string;
  huchaId: string;
  /** Transferencia: la otra cuenta */
  cuentaId: string;
  /** Línea del Mes con la que se cruzó (se conserva aunque se cambie la acción) */
  existente: LineaExistente | null;
  recordar: boolean;
  recordado: boolean;
  /** Mes (YYYY-MM) al que va */
  mes: string;
  huella: string;
  /** Por qué se propone así */
  motivo: string;
  dudosa: boolean;
  /** Bloque en el que se enseña (fijo desde la propuesta, para que no salte al cambiarla) */
  grupo: Grupo;
  /** Lo que propuso el servidor, para «Aceptar todas» */
  propuesta: Pick<Fila, 'accion' | 'concepto' | 'categoria' | 'huchaId' | 'cuentaId'>;
}

/** Arriba lo que hay que mirar; plegado lo que dice una regla y lo que ya estaba */
type Grupo = 'revisar' | 'regla' | 'ya';
const GRUPOS: { id: Grupo; titulo: string }[] = [
  { id: 'revisar', titulo: 'Para revisar' },
  { id: 'regla', titulo: 'Con regla' },
  { id: 'ya', titulo: 'Ya estaban' },
];

/** Regla rellenada con lo de la línea: texto, importe exacto, día ±2 y sentido (se quita lo que sobre) */
function reglaDeFila(f: Fila): FormRegla {
  const dia = Number(f.mov.fecha.slice(8, 10));
  const desde = dia - 2 < 1 ? dia - 2 + 31 : dia - 2;
  const hasta = dia + 2 > 31 ? dia + 2 - 31 : dia + 2;
  const imp = Math.abs(f.mov.importe).toFixed(2).replace('.', ',');
  const accion = f.accion === 'hucha' || f.accion === 'transferencia' ? 'traspaso' : f.accion === 'gasto' || f.accion === 'ingreso' || f.accion === 'ignorar' ? f.accion : f.mov.importe < 0 ? 'gasto' : 'ingreso';
  return {
    texto: claveMovimiento(f.mov), accion, concepto: f.accion === 'ignorar' ? '' : f.concepto,
    categoria_id: '', cuenta_id: f.accion === 'hucha' ? f.huchaId : f.accion === 'transferencia' ? f.cuentaId : '',
    importe_min: imp, importe_max: imp, dia_min: String(desde), dia_max: String(hasta), sentido: f.mov.importe < 0 ? 'cargo' : 'abono',
  };
}

const nombreHucha = (h: HuchaOpc) => h.nombre;
const ETIQUETA_TIPO: Record<LineaExistente['tipo'], string> = { gasto: 'gasto', ingreso: 'ingreso', movimiento: 'hucha', transferencia: 'transferencia' };

interface MesImp { clave: string; anio: number; mes: number; estado: 'abierto' | 'nuevo' | 'bloqueado'; movimientos: number; desde: string | null }

/**
 * Asistente para importar el extracto de una cuenta: lee el fichero en el navegador, el servidor
 * propone qué hacer con cada movimiento (cruzándolo con el Mes de su fecha) y aquí se revisa antes de aplicarlo.
 * Los meses que no existen se crean con su Previsto; los bloqueados se saltan.
 */
export default function ImportarExtracto({ scope, cuenta: cuentaInicial, onClose, onDone }: {
  scope: 'personal' | 'hogar';
  cuenta: { id: number; nombre: string };
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  /** La cuenta que se importa: la elegida y, después, la de los pockets si el extracto los trae */
  const [cuenta, setCuenta] = useState(cuentaInicial);
  const url = `/api/${scope}/cuentas/${cuenta.id}/importar`;
  /** Revolut: los movimientos de los pockets, que se importan después en otra cuenta */
  const [pockets, setPockets] = useState<{ movimientos: MovimientoExtracto[]; saldos: SaldoDia[] } | null>(null);
  /** Ya importada la cuenta principal: se pregunta a qué cuenta van los pockets */
  const [preguntaPockets, setPreguntaPockets] = useState<{ hecho: string; cuentaId: string } | null>(null);
  /** Lo importado en la cuenta principal, para el mensaje final */
  const [hechoAntes, setHechoAntes] = useState<string | null>(null);
  const [fichero, setFichero] = useState<{ nombre: string; formato: FormatoExtracto; total: number } | null>(null);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [meses, setMeses] = useState<MesImp[]>([]);
  /** Meses (YYYY-MM) que se dejan fuera de esta importación */
  const [fuera, setFuera] = useState<string[]>([]);
  const [huchas, setHuchas] = useState<HuchaOpc[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [cuentas, setCuentas] = useState<CuentaOpc[]>([]);
  /** Cuándo empieza el mes en este ámbito (se cambia en Configuración) */
  const [inicio, setInicio] = useState<string | null>(null);
  /** Bloques desplegados (el de revisar siempre lo está) */
  const [abiertos, setAbiertos] = useState<Grupo[]>([]);
  /** «Recordar así»: la regla que se está creando y la fila de la que sale */
  const [regla, setRegla] = useState<{ fila: number; form: FormRegla; opciones: { categorias: { id: number; nombre: string }[]; cuentas: { id: number; nombre: string; tipo: string }[] } } | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [leyendo, setLeyendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Saldo del banco al acabar cada día, si el extracto lo trae */
  const [saldos, setSaldos] = useState<SaldoDia[]>([]);

  async function elegirFichero(f: File | undefined) {
    if (!f) return;
    setLeyendo(true); setError(null); setFilas(null); setMeses([]); setFuera([]);
    try {
      const ext = await leerExtracto(await f.arrayBuffer());
      const movs = [...ext.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
      setFichero({ nombre: f.name, formato: ext.formato, total: movs.length });
      setSaldos(ext.saldos);
      setPockets(ext.pockets ?? null);
      if (!movs.length) { setError('No se han encontrado movimientos en el fichero. ¿Es un extracto en CSV o Excel?'); return; }

      await proponer(movs);
    } catch {
      setError('No se pudo leer el fichero. Sirven los extractos en CSV, XLS o XLSX.');
    } finally {
      setLeyendo(false);
    }
  }

  /** Pide al servidor qué hacer con cada movimiento, ya repartidos por meses */
  async function proponer(movs: MovimientoExtracto[], cuentaId = cuenta.id) {
    const res = await fetch(`/api/${scope}/cuentas/${cuentaId}/importar`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paso: 'proponer', movimientos: movs }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok || !data) { setError(data?.error ?? 'No se pudo preparar la importación'); return; }
    setHuchas(data.huchas); setCategorias(data.categorias); setCuentas(data.cuentas ?? []); setMeses(data.meses ?? []);
    setInicio(data.inicio ?? null);
    const lista: Fila[] = [];
    (data.movimientos as MovimientoExtracto[]).forEach((mov, i) => {
      const p: Propuesta | null = data.propuestas[i];
      // Los de meses bloqueados no se importan
      if (!p) return;
      const propuesta = {
        accion: p.accion, concepto: p.concepto, categoria: p.categoria ?? '',
        huchaId: p.hucha_id != null ? String(p.hucha_id) : '', cuentaId: p.cuenta_id != null ? String(p.cuenta_id) : '',
      };
      const grupo: Grupo = p.accion === 'existente' ? 'ya' : p.recordado && !p.dudosa ? 'regla' : 'revisar';
      lista.push({
        mov, ...propuesta, existente: p.existente,
        // Lo que ya dice una regla no se vuelve a recordar
        recordar: grupo === 'revisar', recordado: p.recordado,
        mes: data.claves?.[i] ?? mov.fecha.slice(0, 7), huella: p.huella, motivo: p.motivo, dudosa: p.dudosa, grupo, propuesta,
      });
    });
    lista.sort((x, y) => x.mov.fecha.localeCompare(y.mov.fecha));
    setFilas(lista);
  }

  const cambiar = (i: number, cambios: Partial<Fila>) => setFilas(fs => fs && fs.map((f, j) => (j === i ? { ...f, ...cambios } : f)));
  const alternarGrupo = (g: Grupo) => setAbiertos(xs => (xs.includes(g) ? xs.filter(x => x !== g) : [...xs, g]));
  /** «Aceptar todas»: lo que dicen las reglas, sin los cambios hechos a mano, y se pliega */
  const aceptarReglas = () => {
    setFilas(fs => fs && fs.map(f => (f.grupo === 'regla' ? { ...f, ...f.propuesta, recordar: false } : f)));
    setAbiertos(xs => xs.filter(x => x !== 'regla'));
  };

  async function recordarAsi(i: number) {
    const f = filas?.[i];
    if (!f) return;
    const res = await fetch(`/api/reglas?ambito=${scope}`).catch(() => null);
    const data = res?.ok ? await res.json() : null;
    if (!data) { setError('No se pudieron cargar las categorías'); return; }
    const form = reglaDeFila(f);
    const cat = (data.categorias as { id: number; nombre: string }[]).find(c => c.nombre.toLowerCase() === f.categoria.toLowerCase());
    setRegla({ fila: i, form: { ...form, categoria_id: cat ? String(cat.id) : '' }, opciones: { categorias: data.categorias, cuentas: data.cuentas } });
  }

  const resumen = useMemo(() => {
    const r = { nuevos: 0, existentes: 0, ignorados: 0, sinHucha: 0, sinCuenta: 0 };
    for (const f of filas ?? []) {
      if (fuera.includes(f.mes)) { r.ignorados++; continue; }
      if (f.accion === 'ignorar') r.ignorados++;
      else if (f.accion === 'existente') r.existentes++;
      else r.nuevos++;
      if (f.accion === 'hucha' && !f.huchaId) r.sinHucha++;
      if (f.accion === 'transferencia' && (!f.cuentaId || Number(f.cuentaId) === cuenta.id)) r.sinCuenta++;
    }
    return r;
  }, [filas, cuenta.id, fuera]);

  const nombreMes = (m: { anio: number; mes: number }) => `${NOMBRES[m.mes - 1]} ${m.anio}`;
  const bloqueados = meses.filter(m => m.estado === 'bloqueado');
  const nuevos = meses.filter(m => m.estado === 'nuevo' && !fuera.includes(m.clave));
  const alternarMes = (clave: string) => setFuera(fs => (fs.includes(clave) ? fs.filter(x => x !== clave) : [...fs, clave]));

  async function aplicar() {
    if (!filas) return;
    setAplicando(true); setError(null);
    const lineas = filas.filter(f => !fuera.includes(f.mes)).map(f => ({
      fecha: f.mov.fecha, importe: f.mov.importe, concepto: f.concepto, concepto_banco: f.mov.concepto, detalle: f.mov.detalle,
      accion: f.accion, categoria: f.accion === 'gasto' ? f.categoria || null : null,
      hucha_id: f.accion === 'hucha' && f.huchaId ? Number(f.huchaId) : null,
      cuenta_id: f.accion === 'transferencia' && f.cuentaId ? Number(f.cuentaId) : null,
      existente: f.accion === 'existente' && f.existente ? { tipo: f.existente.tipo, id: f.existente.id } : null,
      recordar: f.recordar, mes: f.mes, huella: f.huella,
    }));
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paso: 'aplicar', lineas, saldos }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setAplicando(false);
    if (!res?.ok || !data) { setError(data?.error ?? 'No se pudo importar'); return; }
    const partes = [
      data.creados && `${data.creados} nuevo${data.creados !== 1 ? 's' : ''}`,
      data.yaEstaban && `${data.yaEstaban} ya estaba${data.yaEstaban !== 1 ? 'n' : ''}`,
      data.completados && `${data.completados} del Previsto completado${data.completados !== 1 ? 's' : ''}`,
      data.juntados && `${data.juntados} traspaso${data.juntados !== 1 ? 's' : ''} juntado${data.juntados !== 1 ? 's' : ''} con la otra cuenta`,
      data.mesesCreados?.length && `${data.mesesCreados.length} mes${data.mesesCreados.length !== 1 ? 'es' : ''} creado${data.mesesCreados.length !== 1 ? 's' : ''}`,
      data.saldos && `saldo del banco de ${data.saldos} día${data.saldos !== 1 ? 's' : ''}`,
    ].filter(Boolean);
    const hecho = partes.length ? `${cuenta.nombre}: ${partes.join(', ')}` : `${cuenta.nombre}: nada que importar`;
    if (pockets?.movimientos.length) {
      // Se propone la cuenta que se llame «…pocket…»
      const sugerida = cuentas.find(c => c.id !== cuenta.id && /pocket/i.test(c.nombre));
      setPreguntaPockets({ hecho, cuentaId: sugerida ? String(sugerida.id) : '' });
      setFilas(null);
      return;
    }
    onDone(`Extracto importado. ${[hechoAntes, hecho].filter(Boolean).join('. ')}`);
  }

  /** Pasa a importar los pockets en la cuenta elegida, con el mismo asistente */
  async function importarPockets() {
    if (!preguntaPockets || !pockets) return;
    const destino = cuentas.find(c => String(c.id) === preguntaPockets.cuentaId);
    if (!destino) return;
    const movs = [...pockets.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
    setHechoAntes(preguntaPockets.hecho); setPreguntaPockets(null);
    setCuenta({ id: destino.id, nombre: destino.nombre });
    setFichero(f => f && { ...f, total: movs.length });
    setSaldos(pockets.saldos); setPockets(null); setFuera([]); setMeses([]);
    setLeyendo(true);
    await proponer(movs, destino.id);
    setLeyendo(false);
  }

  return (
    <>
    <Modal title={`Importar extracto · ${cuenta.nombre}`} onClose={onClose} width={filas?.length ? '980px' : '560px'}
      footer={<>
        {preguntaPockets ? <>
          <Button onClick={() => onDone(`Extracto importado. ${preguntaPockets.hecho}`)}>Terminar sin los pockets</Button>
          <Button variant="primary" onClick={importarPockets} disabled={!preguntaPockets.cuentaId || leyendo}>Revisar los pockets</Button>
        </> : <Button onClick={onClose}>Cancelar</Button>}
        {!preguntaPockets && !!filas?.length && (
          <Button variant="primary" onClick={aplicar} disabled={aplicando || resumen.sinHucha > 0 || resumen.sinCuenta > 0}>
            {aplicando ? 'Importando…' : `Importar ${filas.length - resumen.ignorados} movimiento${filas.length - resumen.ignorados !== 1 ? 's' : ''}`}
          </Button>
        )}
      </>}>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <label className={`fm-import-drop ${leyendo ? 'opacity-60' : ''}`}>
          <input type="file" accept=".csv,.xls,.xlsx,text/csv" className="sr-only" disabled={leyendo}
            onChange={e => { elegirFichero(e.target.files?.[0]); e.target.value = ''; }} />
          <UploadIcon />
          <span>{leyendo ? 'Leyendo…' : fichero ? 'Cambiar fichero' : 'Elegir el extracto'}</span>
        </label>
        {fichero && (
          <p className="text-sm flex-1 min-w-[200px]" style={{ color: 'var(--text-secondary)' }}>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{fichero.nombre}</span>
            {' · '}{NOMBRE_FORMATO[fichero.formato]}{' · '}{fichero.total} movimiento{fichero.total !== 1 ? 's' : ''}
          </p>
        )}
      </div>

      {preguntaPockets && pockets && (
        <div className="flex flex-col gap-3 text-sm" role="status">
          <p><strong>{preguntaPockets.hecho}.</strong></p>
          <p style={{ color: 'var(--text-secondary)' }}>
            El extracto también trae {pockets.movimientos.length} movimiento{pockets.movimientos.length !== 1 ? 's' : ''} de los pockets
            {pockets.saldos.length ? ` (saldo de los pockets el ${pockets.saldos[pockets.saldos.length - 1].fecha.split('-').reverse().join('/')}: ${formatEUR(pockets.saldos[pockets.saldos.length - 1].saldo)})` : ''}.
            Se importan en otra cuenta, que tiene su propio saldo.
          </p>
          {cuentas.some(c => c.id !== cuenta.id) ? (
            <div>
              <label htmlFor="imp-pockets" className="fm-label">Los pockets van a</label>
              <select id="imp-pockets" className="fm-input" value={preguntaPockets.cuentaId} onChange={e => setPreguntaPockets({ ...preguntaPockets, cuentaId: e.target.value })}>
                <option value="" disabled>Elige una cuenta</option>
                {cuentas.filter(c => c.id !== cuenta.id).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </div>
          ) : <p>Crea antes en Cuentas una cuenta para los pockets (por ejemplo «Revolut Pockets»).</p>}
        </div>
      )}

      {!fichero && !error && (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Descarga los movimientos de {cuenta.nombre} desde la web o la app de tu banco (CSV o Excel) y elígelos aquí. Se reconocen los de Revolut, BBVA y Cajamar,
          y de otros bancos se intentan leer las columnas de fecha, concepto e importe. Cada movimiento va al Mes de su fecha: si el mes no existe se crea vacío,
          y los meses bloqueados no se tocan. Lo que ya esté apuntado no se duplica, y lo que decidas se recuerda para la próxima vez.
        </p>
      )}

      {filas && filas.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          {bloqueados.length ? `Todos los movimientos son de meses bloqueados (${bloqueados.map(nombreMes).join(', ')}). Desbloquéalos en el Mes para importarlos.` : 'No hay movimientos que importar.'}
        </p>
      )}

      {!!filas?.length && (
        <>
          <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
            {resumen.nuevos} nuevo{resumen.nuevos !== 1 ? 's' : ''} · {resumen.existentes} ya estaba{resumen.existentes !== 1 ? 'n' : ''} · {resumen.ignorados} sin importar
          </p>
          {inicio && (
            <p className="text-xs mb-2" style={{ color: 'var(--text-muted)' }}>
              {inicio}. <a href="/ajustes?seccion=mes" className="underline">Cambiar</a>
            </p>
          )}
          {nuevos.length > 0 && (
            <p className="text-xs mb-2" role="status" style={{ color: 'var(--text-secondary)' }}>
              Se crea{nuevos.length !== 1 ? 'n' : ''} {nuevos.map(nombreMes).join(', ')}, vacío{nuevos.length !== 1 ? 's' : ''}.
            </p>
          )}
          {bloqueados.length > 0 && (
            <p className="text-xs mb-2 font-medium" role="status" style={{ color: 'var(--color-warning)' }}>
              Se omiten {bloqueados.reduce((s, m) => s + m.movimientos, 0)} movimientos de {bloqueados.map(nombreMes).join(', ')}: {bloqueados.length !== 1 ? 'están bloqueados' : 'está bloqueado'}.
            </p>
          )}
          {resumen.sinCuenta > 0 && (
            <p className="text-xs mb-2 font-medium text-money-out" role="status">Elige la otra cuenta de cada transferencia.</p>
          )}
          {meses.length > 1 && (
            <p className="text-xs mb-2 flex flex-wrap items-center gap-x-3 gap-y-1" style={{ color: 'var(--text-muted)' }}>
              {meses.filter(m => m.estado !== 'bloqueado').map(m => {
                const excluido = fuera.includes(m.clave);
                return (
                  <button key={m.clave} type="button" onClick={() => alternarMes(m.clave)} aria-pressed={!excluido}
                    className="underline-offset-2 hover:underline cursor-pointer" style={{ textDecoration: excluido ? 'line-through' : undefined }}
                    title={excluido ? 'Importar este mes' : 'No importar este mes'}>
                    {nombreMes(m)}{m.desde ? ` (desde el ${formatFechaCorta(m.desde)})` : ''}{m.estado === 'nuevo' && !excluido ? ' · se creará' : ''}
                  </button>
                );
              })}
            </p>
          )}
          <ul className="fm-import-lista mt-2" aria-label="Movimientos del extracto">
            {GRUPOS.map(g => {
              const delGrupo = filas.map((f, i) => ({ f, i })).filter(x => x.f.grupo === g.id && !fuera.includes(x.f.mes));
              if (!delGrupo.length) return null;
              const abierto = g.id === 'revisar' || abiertos.includes(g.id);
              return (
                <Fragment key={g.id}>
                  <li className="fm-import-mes">
                    <span className="fm-import-mes-nombre">{g.titulo} · {delGrupo.length}</span>
                    {g.id === 'regla' && <span>se importan como dice su regla</span>}
                    {g.id === 'ya' && <span>no se duplican</span>}
                    {g.id === 'regla' && abierto && <button type="button" onClick={aceptarReglas}>Aceptar todas</button>}
                    {g.id !== 'revisar' && (
                      <button type="button" onClick={() => alternarGrupo(g.id)} aria-expanded={abierto}>{abierto ? 'Plegar' : 'Ver'}</button>
                    )}
                  </li>
                  {abierto && delGrupo.map(({ f, i }) => (
                    <FilaImport key={i} f={f} huchas={huchas} categorias={categorias} cuentas={cuentas} origenId={cuenta.id}
                      onChange={c => cambiar(i, c)} onRecordarAsi={() => recordarAsi(i)} />
                  ))}
                </Fragment>
              );
            })}
          </ul>
        </>
      )}
      {aviso && <p className="text-sm mt-3" role="status" style={{ color: 'var(--text-secondary)' }}>{aviso}</p>}
      {error && <p className="text-sm mt-3 font-medium text-money-out" role="alert">{error}</p>}
    </Modal>
    {/* Fuera del asistente, para que quede encima */}
    {regla && (
      <ModalRegla scope={scope} inicial={regla.form} categorias={regla.opciones.categorias} cuentas={regla.opciones.cuentas}
        onClose={() => setRegla(null)}
        onSaved={() => {
          // La regla ya está guardada: esta línea no hace falta recordarla otra vez
          cambiar(regla.fila, { recordar: false, recordado: true });
          setRegla(null);
          setAviso('Regla guardada. Se aplicará en los próximos extractos.');
        }} />
    )}
    </>
  );
}

function FilaImport({ f, huchas, categorias, cuentas, origenId, onChange, onRecordarAsi }: {
  f: Fila; huchas: HuchaOpc[]; categorias: string[];
  /** Cuentas del ámbito y la del extracto */
  cuentas: CuentaOpc[]; origenId: number | null;
  onChange: (c: Partial<Fila>) => void;
  onRecordarAsi: () => void;
}) {
  const otras = cuentas.filter(c => c.id !== origenId);
  const sale = f.mov.importe < 0;
  const id = `imp-${f.mov.fecha}-${f.mov.importe}-${f.mov.concepto}`.replace(/[^\w-]/g, '');
  const inactiva = f.accion === 'ignorar';
  return (
    <li className="fm-import-fila" data-accion={f.accion}>
      <div className="fm-import-mov">
        <span className="text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>{formatFechaCorta(f.mov.fecha)}</span>
        <span className={`text-sm font-medium tabular-nums ${sale ? 'text-money-out' : 'text-money-in'}`}>{formatEUR(f.mov.importe, { signo: true })}</span>
        <span className="text-xs truncate" style={{ color: 'var(--text-secondary)' }} title={`${f.mov.concepto} ${f.mov.detalle}`.trim()}>
          {f.mov.concepto}{f.mov.detalle && <> · {f.mov.detalle}</>}
        </span>
      </div>
      <p className="fm-import-motivo text-xs" style={{ color: f.dudosa ? 'var(--color-warning)' : 'var(--text-muted)' }}>{f.motivo}</p>
      <div className="fm-import-decision">
        <label className="sr-only" htmlFor={`${id}-acc`}>Qué hacer</label>
        <select id={`${id}-acc`} className="fm-input !min-h-10 !py-1.5" value={f.accion}
          onChange={e => {
            const accion = e.target.value as AccionImport;
            onChange({
              accion,
              huchaId: accion === 'hucha' && !f.huchaId && huchas.length === 1 ? String(huchas[0].id) : f.huchaId,
              cuentaId: accion === 'transferencia' && !f.cuentaId && otras.length === 1 ? String(otras[0].id) : f.cuentaId,
            });
          }}>
          {f.existente && <option value="existente">{f.existente.tipo === 'transferencia' ? 'Ya registrada' : 'Ya en el Mes'}</option>}
          {sale ? <option value="gasto">Gasto nuevo</option> : <option value="ingreso">Ingreso nuevo</option>}
          {huchas.length > 0 && <option value="hucha">{sale ? 'Aportación a hucha' : 'Retirada de hucha'}</option>}
          {cuentas.length > 1 && <option value="transferencia">{sale ? 'Transferencia a otra cuenta' : 'Transferencia desde otra cuenta'}</option>}
          {sale ? <option value="ingreso">Ingreso (negativo)</option> : <option value="gasto">Gasto (devolución)</option>}
          <option value="ignorar">No importar</option>
        </select>

        {f.accion === 'existente' && f.existente ? (
          <p className="text-sm min-w-0" style={{ color: 'var(--text-secondary)' }}>
            <span className="font-medium" style={{ color: 'var(--text-primary)' }}>{f.existente.concepto}</span>
            {' '}<span className="text-xs">(ya está: {ETIQUETA_TIPO[f.existente.tipo]} de {formatEUR(Math.abs(f.existente.importe))})</span>
          </p>
        ) : (
          <>
            <label className="sr-only" htmlFor={`${id}-con`}>Concepto</label>
            <input id={`${id}-con`} className="fm-input !min-h-10 !py-1.5" value={f.concepto} disabled={inactiva}
              onChange={e => onChange({ concepto: e.target.value })} placeholder="Concepto" />
            {f.accion === 'gasto' && (
              <>
                <label className="sr-only" htmlFor={`${id}-cat`}>Categoría</label>
                <select id={`${id}-cat`} className="fm-input !min-h-10 !py-1.5" value={f.categoria} onChange={e => onChange({ categoria: e.target.value })}>
                  <option value="">Sin categoría</option>
                  {categorias.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </>
            )}
            {f.accion === 'transferencia' && (
              <>
                <label className="sr-only" htmlFor={`${id}-cta`}>{sale ? 'Cuenta a la que va' : 'Cuenta de la que viene'}</label>
                <select id={`${id}-cta`} className="fm-input !min-h-10 !py-1.5" value={f.cuentaId} onChange={e => onChange({ cuentaId: e.target.value })}
                  aria-invalid={!f.cuentaId || Number(f.cuentaId) === origenId}>
                  <option value="" disabled>{sale ? 'A la cuenta…' : 'Desde la cuenta…'}</option>
                  {cuentas.map(c => <option key={c.id} value={c.id} disabled={c.id === origenId}>{sale ? `A ${c.nombre}` : `Desde ${c.nombre}`}</option>)}
                </select>
              </>
            )}
            {f.accion === 'hucha' && (
              <>
                <label className="sr-only" htmlFor={`${id}-huc`}>Hucha</label>
                <select id={`${id}-huc`} className="fm-input !min-h-10 !py-1.5" value={f.huchaId} onChange={e => onChange({ huchaId: e.target.value })}
                  aria-invalid={!f.huchaId}>
                  <option value="" disabled>Elige la hucha</option>
                  {huchas.map(h => <option key={h.id} value={h.id}>{nombreHucha(h)}</option>)}
                </select>
              </>
            )}
          </>
        )}
        {f.accion !== 'existente' && (
          <span className="fm-import-recordar">
            <label className="inline-flex items-center gap-1.5 cursor-pointer" title="La próxima vez se propone lo mismo para este texto del banco">
              <input type="checkbox" checked={f.recordar} onChange={e => onChange({ recordar: e.target.checked })} />
              Recordar
            </label>
            <button type="button" onClick={onRecordarAsi} className="underline-offset-2 hover:underline cursor-pointer" style={{ color: 'var(--accent-mode)' }}
              title="Crear una regla con este importe, estos días y este sentido">
              Así…
            </button>
          </span>
        )}
      </div>
    </li>
  );
}
