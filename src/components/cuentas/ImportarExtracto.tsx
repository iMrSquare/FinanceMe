'use client';

import { Fragment, useMemo, useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import { UploadIcon } from '@/components/icons';
import { formatEUR, formatFechaCorta } from '@/lib/format';
import { leerExtracto, NOMBRE_FORMATO, type FormatoExtracto, type MovimientoExtracto } from '@/lib/extractos';
import type { AccionImport, LineaExistente, Propuesta } from '@/lib/importacion';

const NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

interface HuchaOpc { id: number; nombre: string; emoji: string | null }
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
}

const nombreHucha = (h: HuchaOpc) => `${h.emoji ? `${h.emoji} ` : ''}${h.nombre}`;
const ETIQUETA_TIPO: Record<LineaExistente['tipo'], string> = { gasto: 'gasto', prestamo: 'préstamo', ingreso: 'ingreso', movimiento: 'hucha', transferencia: 'transferencia' };

interface MesImp { clave: string; anio: number; mes: number; estado: 'abierto' | 'nuevo' | 'bloqueado'; movimientos: number; desde: string | null }
interface InicioMes { modo: 'natural' | 'ingreso'; ingreso: string | null; respaldo: number }

/**
 * Asistente para importar el extracto de una cuenta: lee el fichero en el navegador, el servidor
 * propone qué hacer con cada movimiento (cruzándolo con el Mes de su fecha) y aquí se revisa antes de aplicarlo.
 * Los meses que no existen se crean con su Previsto; los bloqueados se saltan.
 */
export default function ImportarExtracto({ scope, cuenta, onClose, onDone }: {
  scope: 'personal' | 'hogar';
  cuenta: { id: number; nombre: string };
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const url = `/api/${scope}/cuentas/${cuenta.id}/importar`;
  const [fichero, setFichero] = useState<{ nombre: string; formato: FormatoExtracto; total: number } | null>(null);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [meses, setMeses] = useState<MesImp[]>([]);
  /** Meses (YYYY-MM) que se dejan fuera de esta importación */
  const [fuera, setFuera] = useState<string[]>([]);
  const [huchas, setHuchas] = useState<HuchaOpc[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [cuentas, setCuentas] = useState<CuentaOpc[]>([]);
  /** Movimientos leídos del fichero, para volver a proponer si cambia el inicio del mes */
  const [leidos, setLeidos] = useState<MovimientoExtracto[]>([]);
  const [inicio, setInicio] = useState<InicioMes | null>(null);
  const [ingresosFijos, setIngresosFijos] = useState<{ concepto: string; importe: number }[]>([]);
  const [leyendo, setLeyendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function elegirFichero(f: File | undefined) {
    if (!f) return;
    setLeyendo(true); setError(null); setFilas(null); setMeses([]); setFuera([]);
    try {
      const ext = await leerExtracto(await f.arrayBuffer());
      const movs = [...ext.movimientos].sort((a, b) => a.fecha.localeCompare(b.fecha));
      setFichero({ nombre: f.name, formato: ext.formato, total: movs.length });
      if (!movs.length) { setError('No se han encontrado movimientos en el fichero. ¿Es un extracto en CSV o Excel?'); return; }

      setLeidos(movs);
      await proponer(movs);
    } catch {
      setError('No se pudo leer el fichero. Sirven los extractos en CSV, XLS o XLSX.');
    } finally {
      setLeyendo(false);
    }
  }

  /** Pide al servidor qué hacer con cada movimiento, ya repartidos por meses */
  async function proponer(movs: MovimientoExtracto[]) {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paso: 'proponer', movimientos: movs }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok || !data) { setError(data?.error ?? 'No se pudo preparar la importación'); return; }
    setHuchas(data.huchas); setCategorias(data.categorias); setCuentas(data.cuentas ?? []); setMeses(data.meses ?? []);
    setInicio(data.inicio ?? null); setIngresosFijos(data.ingresosFijos ?? []);
    const lista: Fila[] = [];
    (data.movimientos as MovimientoExtracto[]).forEach((mov, i) => {
      const p: Propuesta | null = data.propuestas[i];
      // Los de meses bloqueados no se importan
      if (!p) return;
      lista.push({
        mov, accion: p.accion, concepto: p.concepto, categoria: p.categoria ?? '',
        huchaId: p.hucha_id != null ? String(p.hucha_id) : '',
        cuentaId: p.cuenta_id != null ? String(p.cuenta_id) : '',
        existente: p.existente, recordar: true, recordado: p.recordado,
        mes: data.claves?.[i] ?? mov.fecha.slice(0, 7),
      });
    });
    lista.sort((x, y) => x.mes.localeCompare(y.mes) || x.mov.fecha.localeCompare(y.mov.fecha));
    setFilas(lista);
  }

  /** Guarda cuándo empieza el mes y vuelve a repartir el extracto (se pierden los cambios hechos en la lista) */
  async function cambiarInicio(v: InicioMes) {
    setInicio(v); setLeyendo(true); setError(null);
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paso: 'ajuste', inicio: v }) }).catch(() => null);
    if (!res?.ok) { setError('No se pudo guardar cuándo empieza el mes'); setLeyendo(false); return; }
    setFuera([]);
    if (leidos.length) await proponer(leidos);
    setLeyendo(false);
  }

  const cambiar = (i: number, cambios: Partial<Fila>) => setFilas(fs => fs && fs.map((f, j) => (j === i ? { ...f, ...cambios } : f)));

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
      recordar: f.recordar, mes: f.mes,
    }));
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paso: 'aplicar', lineas }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setAplicando(false);
    if (!res?.ok || !data) { setError(data?.error ?? 'No se pudo importar'); return; }
    const partes = [
      data.creados && `${data.creados} nuevo${data.creados !== 1 ? 's' : ''}`,
      data.actualizados && `${data.actualizados} ya estaba${data.actualizados !== 1 ? 'n' : ''} en el Mes`,
      data.mesesCreados?.length && `${data.mesesCreados.length} mes${data.mesesCreados.length !== 1 ? 'es' : ''} creado${data.mesesCreados.length !== 1 ? 's' : ''}`,
    ].filter(Boolean);
    onDone(partes.length ? `Extracto importado: ${partes.join(', ')}` : 'No había nada que importar');
  }

  return (
    <Modal title={`Importar extracto · ${cuenta.nombre}`} onClose={onClose} width={filas?.length ? '980px' : '560px'}
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        {!!filas?.length && (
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

      {!fichero && !error && (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Descarga los movimientos de {cuenta.nombre} desde la web o la app de tu banco (CSV o Excel) y elígelos aquí. Se reconocen los de Revolut, BBVA y Cajamar,
          y de otros bancos se intentan leer las columnas de fecha, concepto e importe. Cada movimiento va al Mes de su fecha: si el mes no existe se crea con su Previsto,
          y los meses bloqueados no se tocan. Lo que ya esté apuntado se marca como venido en vez de duplicarse, y lo que decidas se recuerda para la próxima vez.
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
            {resumen.nuevos} nuevo{resumen.nuevos !== 1 ? 's' : ''} · {resumen.existentes} ya en el Mes · {resumen.ignorados} sin importar
          </p>
          {inicio && (
            <div className="fm-import-inicio">
              <label htmlFor="imp-inicio" className="text-sm" style={{ color: 'var(--text-secondary)' }}>El mes empieza</label>
              <select id="imp-inicio" className="fm-input !min-h-9 !py-1" disabled={leyendo}
                value={inicio.modo === 'ingreso' && inicio.ingreso ? `i:${inicio.ingreso}` : 'natural'}
                onChange={e => cambiarInicio(e.target.value === 'natural'
                  ? { ...inicio, modo: 'natural', ingreso: null }
                  : { ...inicio, modo: 'ingreso', ingreso: e.target.value.slice(2) })}>
                <option value="natural">el día 1</option>
                {ingresosFijos.map(i => <option key={i.concepto} value={`i:${i.concepto}`}>al cobrar «{i.concepto}»</option>)}
              </select>
              {inicio.modo === 'ingreso' && (
                <>
                  <label htmlFor="imp-respaldo" className="text-sm" style={{ color: 'var(--text-secondary)' }}>y, si no aparece, el día</label>
                  <select id="imp-respaldo" className="fm-input !min-h-9 !py-1 !w-auto" disabled={leyendo} value={inicio.respaldo}
                    onChange={e => cambiarInicio({ ...inicio, respaldo: Number(e.target.value) })}>
                    {Array.from({ length: 12 }, (_, k) => 20 + k).map(d => <option key={d} value={d}>{d}</option>)}
                  </select>
                </>
              )}
              {ingresosFijos.length === 0 && (
                <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Añade tu nómina en los ingresos del Previsto para que el mes empiece al cobrarla.</span>
              )}
            </div>
          )}
          {nuevos.length > 0 && (
            <p className="text-xs mb-2" role="status" style={{ color: 'var(--text-secondary)' }}>
              Se crea{nuevos.length !== 1 ? 'n' : ''} {nuevos.map(nombreMes).join(', ')} con su Previsto, y lo que ya esté previsto se marca como venido.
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
          <ul className="fm-import-lista mt-2" aria-label="Movimientos del extracto">
            {filas.map((f, i) => {
              const clave = f.mes;
              const cabecera = i === 0 || filas[i - 1].mes !== clave;
              const m = meses.find(x => x.clave === clave);
              const excluido = fuera.includes(clave);
              return (
                <Fragment key={i}>
                  {cabecera && m && (
                    <li className="fm-import-mes">
                      <span className="fm-import-mes-nombre">{nombreMes(m)}</span>
                      {m.desde && <span className="fm-import-mes-desde">desde el {formatFechaCorta(m.desde)}</span>}
                      {excluido ? <span> · no se importa</span> : m.estado === 'nuevo' && <span> · se creará</span>}
                      <button type="button" onClick={() => alternarMes(clave)} aria-pressed={!excluido}>
                        {excluido ? 'Importar este mes' : 'No importar este mes'}
                      </button>
                    </li>
                  )}
                  {!excluido && <FilaImport f={f} huchas={huchas} categorias={categorias} cuentas={cuentas} origenId={cuenta.id} onChange={c => cambiar(i, c)} />}
                </Fragment>
              );
            })}
          </ul>
        </>
      )}
      {error && <p className="text-sm mt-3 font-medium text-money-out" role="alert">{error}</p>}
    </Modal>
  );
}

function FilaImport({ f, huchas, categorias, cuentas, origenId, onChange }: {
  f: Fila; huchas: HuchaOpc[]; categorias: string[];
  /** Cuentas del ámbito y la del extracto */
  cuentas: CuentaOpc[]; origenId: number | null;
  onChange: (c: Partial<Fila>) => void;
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
            {' '}<span className="text-xs">({ETIQUETA_TIPO[f.existente.tipo]} de {formatEUR(Math.abs(f.existente.importe))}
              {Math.round(f.existente.importe * 100) !== Math.round(f.mov.importe * 100) ? `, pasa a ${formatEUR(Math.abs(f.mov.importe))}` : ''}
              {f.existente.hecho && f.existente.tipo !== 'ingreso' && f.existente.tipo !== 'prestamo' && f.existente.tipo !== 'transferencia' ? ', ya venido' : ''})</span>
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
        <label className="fm-import-recordar" title={f.recordado ? 'Ya se recordaba; se actualiza con lo que elijas' : 'La próxima vez se propone lo mismo para este concepto'}>
          <input type="checkbox" checked={f.recordar} onChange={e => onChange({ recordar: e.target.checked })} />
          {f.recordado ? 'Recordado' : 'Recordar'}
        </label>
      </div>
    </li>
  );
}
