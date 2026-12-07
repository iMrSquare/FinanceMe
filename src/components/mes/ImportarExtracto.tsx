'use client';

import { useMemo, useState } from 'react';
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
}

const nombreHucha = (h: HuchaOpc) => `${h.emoji ? `${h.emoji} ` : ''}${h.nombre}`;
const ETIQUETA_TIPO: Record<LineaExistente['tipo'], string> = { gasto: 'gasto', prestamo: 'préstamo', ingreso: 'ingreso', movimiento: 'hucha', transferencia: 'transferencia' };

/**
 * Asistente para importar un extracto del banco al Mes: lee el fichero en el navegador,
 * el servidor propone qué hacer con cada movimiento y aquí se revisa antes de aplicarlo.
 */
export default function ImportarExtracto({ url, mes, anio, onClose, onDone }: {
  /** Ruta de importación del Mes (Hogar o Personal) */
  url: string;
  mes: number; anio: number;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const [fichero, setFichero] = useState<{ nombre: string; formato: FormatoExtracto; total: number; otros: Record<string, number> } | null>(null);
  const [filas, setFilas] = useState<Fila[] | null>(null);
  const [huchas, setHuchas] = useState<HuchaOpc[]>([]);
  const [categorias, setCategorias] = useState<string[]>([]);
  const [bancos, setBancos] = useState<string[]>([]);
  const [cuentas, setCuentas] = useState<CuentaOpc[]>([]);
  const [banco, setBanco] = useState('');
  const [leyendo, setLeyendo] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prefijo = `${anio}-${String(mes).padStart(2, '0')}`;

  async function elegirFichero(f: File | undefined) {
    if (!f) return;
    setLeyendo(true); setError(null); setFilas(null);
    try {
      const ext = await leerExtracto(await f.arrayBuffer());
      const delMes = ext.movimientos.filter(m => m.fecha.startsWith(prefijo)).sort((a, b) => a.fecha.localeCompare(b.fecha));
      const otros: Record<string, number> = {};
      for (const m of ext.movimientos) if (!m.fecha.startsWith(prefijo)) otros[m.fecha.slice(0, 7)] = (otros[m.fecha.slice(0, 7)] ?? 0) + 1;
      setFichero({ nombre: f.name, formato: ext.formato, total: ext.movimientos.length, otros });
      if (!ext.movimientos.length) { setError('No se han encontrado movimientos en el fichero. ¿Es un extracto en CSV o Excel?'); return; }
      if (!delMes.length) { setFilas([]); return; }

      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paso: 'proponer', movimientos: delMes, formato: ext.formato, banco: banco || null }) }).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (!res?.ok || !data) { setError(data?.error ?? 'No se pudo preparar la importación'); return; }
      setHuchas(data.huchas); setCategorias(data.categorias); setBancos(data.bancos); setCuentas(data.cuentas ?? []);
      setBanco(data.banco ?? '');
      setFilas(delMes.map((mov, i) => {
        const p: Propuesta = data.propuestas[i];
        return {
          mov, accion: p.accion, concepto: p.concepto, categoria: p.categoria ?? '',
          huchaId: p.hucha_id != null ? String(p.hucha_id) : '',
          cuentaId: p.cuenta_id != null ? String(p.cuenta_id) : '',
          existente: p.existente, recordar: true, recordado: p.recordado,
        };
      }));
    } catch {
      setError('No se pudo leer el fichero. Sirven los extractos en CSV, XLS o XLSX.');
    } finally {
      setLeyendo(false);
    }
  }

  const cambiar = (i: number, cambios: Partial<Fila>) => setFilas(fs => fs && fs.map((f, j) => (j === i ? { ...f, ...cambios } : f)));

  /** La cuenta del extracto (solo Personal): las transferencias van de ella a otra */
  const origen = cuentas.find(c => c.nombre === banco) ?? null;
  const resumen = useMemo(() => {
    const r = { nuevos: 0, existentes: 0, ignorados: 0, sinHucha: 0, sinCuenta: 0 };
    for (const f of filas ?? []) {
      if (f.accion === 'ignorar') r.ignorados++;
      else if (f.accion === 'existente') r.existentes++;
      else r.nuevos++;
      if (f.accion === 'hucha' && !f.huchaId) r.sinHucha++;
      if (f.accion === 'transferencia' && (!origen || !f.cuentaId || Number(f.cuentaId) === origen.id)) r.sinCuenta++;
    }
    return r;
  }, [filas, origen]);

  async function aplicar() {
    if (!filas) return;
    setAplicando(true); setError(null);
    const lineas = filas.map(f => ({
      fecha: f.mov.fecha, importe: f.mov.importe, concepto: f.concepto, concepto_banco: f.mov.concepto, detalle: f.mov.detalle,
      accion: f.accion, categoria: f.accion === 'gasto' ? f.categoria || null : null,
      hucha_id: f.accion === 'hucha' && f.huchaId ? Number(f.huchaId) : null,
      cuenta_id: f.accion === 'transferencia' && f.cuentaId ? Number(f.cuentaId) : null,
      existente: f.accion === 'existente' && f.existente ? { tipo: f.existente.tipo, id: f.existente.id } : null,
      recordar: f.recordar,
    }));
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paso: 'aplicar', banco: banco || null, lineas }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setAplicando(false);
    if (!res?.ok || !data) { setError(data?.error ?? 'No se pudo importar'); return; }
    const partes = [
      data.creados && `${data.creados} nuevo${data.creados !== 1 ? 's' : ''}`,
      data.actualizados && `${data.actualizados} ya estaba${data.actualizados !== 1 ? 'n' : ''} en el Mes`,
    ].filter(Boolean);
    onDone(partes.length ? `Extracto importado: ${partes.join(', ')}` : 'No había nada que importar');
  }

  const otrosMeses = fichero ? Object.entries(fichero.otros).sort(([a], [b]) => a.localeCompare(b)) : [];
  const nombreClave = (k: string) => `${NOMBRES[Number(k.slice(5)) - 1]} ${k.slice(0, 4)}`;

  return (
    <Modal title={`Importar extracto · ${NOMBRES[mes - 1]} ${anio}`} onClose={onClose} width={filas?.length ? '980px' : '560px'}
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
        {!!filas?.length && bancos.length > 0 && (
          <div>
            <label htmlFor="imp-banco" className="fm-label">{cuentas.length ? 'Cuenta del extracto' : 'Banco de los gastos nuevos'}</label>
            <select id="imp-banco" className="fm-input !min-h-10 !py-1.5" value={banco} onChange={e => setBanco(e.target.value)}>
              <option value="">{cuentas.length ? 'Sin cuenta' : 'Sin banco'}</option>
              {bancos.map(b => <option key={b} value={b}>{b}</option>)}
            </select>
          </div>
        )}
      </div>

      {!fichero && !error && (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Descarga los movimientos desde la web o la app de tu banco (CSV o Excel) y elígelos aquí. Se reconocen los de Revolut, BBVA y Cajamar,
          y de otros bancos se intentan leer las columnas de fecha, concepto e importe. Solo se importa lo de {NOMBRES[mes - 1]}.
          Lo que ya esté apuntado en el Mes se marca como venido en vez de duplicarse, y lo que decidas se recuerda para la próxima vez.
        </p>
      )}

      {filas && filas.length === 0 && (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          El extracto no tiene movimientos de {NOMBRES[mes - 1]} {anio}.
          {otrosMeses.length > 0 && <> Trae {otrosMeses.map(([k, n]) => `${nombreClave(k)} (${n})`).join(', ')}: ábrelo desde ese mes.</>}
        </p>
      )}

      {!!filas?.length && (
        <>
          <p className="text-xs mb-3" style={{ color: 'var(--text-muted)' }}>
            {resumen.nuevos} nuevo{resumen.nuevos !== 1 ? 's' : ''} · {resumen.existentes} ya en el Mes · {resumen.ignorados} sin importar
            {otrosMeses.length > 0 && <> · Se omiten {otrosMeses.reduce((s, [, n]) => s + n, 0)} de otros meses</>}
          </p>
          {resumen.sinCuenta > 0 && (
            <p className="text-xs mb-3 font-medium text-money-out" role="status">
              {origen ? 'Elige la otra cuenta de cada transferencia (distinta de la del extracto).' : 'Elige arriba la cuenta del extracto para importar transferencias.'}
            </p>
          )}
          <ul className="fm-import-lista" aria-label="Movimientos del extracto">
            {filas.map((f, i) => (
              <FilaImport key={i} f={f} huchas={huchas} categorias={categorias} cuentas={cuentas} origenId={origen?.id ?? null} onChange={c => cambiar(i, c)} />
            ))}
          </ul>
        </>
      )}
      {error && <p className="text-sm mt-3 font-medium text-money-out" role="alert">{error}</p>}
    </Modal>
  );
}

function FilaImport({ f, huchas, categorias, cuentas, origenId, onChange }: {
  f: Fila; huchas: HuchaOpc[]; categorias: string[];
  /** Cuentas de Personal (vacío en Hogar) y la del extracto */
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
