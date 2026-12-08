'use client';

import { useEffect, useRef, useState } from 'react';
import Button, { IconButton } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Segmented from '@/components/ui/Segmented';
import { Plus } from 'lucide-react';
import { TrashIcon } from '@/components/icons';
import { formatEUR } from '@/lib/format';
import type { HuchaOpcion } from './HuchasMes';

const NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const nombreHucha = (h: { nombre: string }) => h.nombre;
const redondo = (n: number) => Math.round(n * 100) / 100;

/** Mes que se cierra y lo que queda en su cuenta (positivo: sobrante; negativo: déficit) */
export interface CierreInfo { mes_id: number; mes: number; anio: number; queda: number }

const nombreMes = (mes: number) => NOMBRES[mes - 1];

/** El menú lateral pide abrir el cierre: con un evento si ya se está en el Mes, o con esta marca al llegar */
export const EVENTO_CERRAR_MES = 'fm:cerrar-mes';
export const MARCA_CERRAR_MES = 'fm-cerrar-mes';
/** Pide al menú lateral que vuelva a cargar sus contadores (p. ej. tras cerrar un mes) */
export const EVENTO_ACTUALIZAR_MENU = 'fm:actualizar-menu';

export function pedirCierreMes(ambito: 'personal' | 'hogar', enElMes: boolean, irAlMes: () => void) {
  if (enElMes) { window.dispatchEvent(new CustomEvent(EVENTO_CERRAR_MES, { detail: ambito })); return; }
  sessionStorage.setItem(MARCA_CERRAR_MES, ambito);
  irAlMes();
}

/** Es el cierre del mes anterior al actual: el que avisa la tarjeta del menú lateral de escritorio */
export function esCierreDelMenu(c: CierreInfo | null): boolean {
  if (!c) return false;
  const hoy = new Date();
  const prev = new Date(hoy.getFullYear(), hoy.getMonth() - 1, 1);
  return c.mes === prev.getMonth() + 1 && c.anio === prev.getFullYear();
}

/** Abre el diálogo de cierre cuando lo pide el menú lateral */
export function useCierreDesdeMenu(ambito: 'personal' | 'hogar', pendiente: CierreInfo | null, abrir: (c: CierreInfo) => void) {
  const ref = useRef({ pendiente, abrir });
  useEffect(() => { ref.current = { pendiente, abrir }; });
  useEffect(() => {
    const intentar = () => { const { pendiente: p, abrir: a } = ref.current; if (p && esCierreDelMenu(p)) a(p); };
    // Al llegar desde otra página: la marca la deja el menú antes de navegar
    const t = setTimeout(() => {
      if (sessionStorage.getItem(MARCA_CERRAR_MES) === ambito) { sessionStorage.removeItem(MARCA_CERRAR_MES); intentar(); }
    }, 0);
    const onEvento = (e: Event) => { if ((e as CustomEvent).detail === ambito) intentar(); };
    window.addEventListener(EVENTO_CERRAR_MES, onEvento);
    return () => { clearTimeout(t); window.removeEventListener(EVENTO_CERRAR_MES, onEvento); };
  }, [ambito]);
}
const siguiente = (c: CierreInfo) => nombreMes(c.mes === 12 ? 1 : c.mes + 1);

/** Aviso en el mes nuevo: el anterior se cerró sin decidir qué hacer con lo que quedó */
export function CierreAviso({ cierre, onDecidir }: { cierre: CierreInfo; onDecidir: () => void }) {
  const sobra = cierre.queda > 0;
  return (
    <div role="status" className="fm-card mb-5 px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 flex-wrap"
      style={{ borderColor: `color-mix(in srgb, var(${sobra ? '--saving' : '--money-out'}) 45%, var(--border-card))` }}>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        <strong className="font-medium" style={{ color: 'var(--text-primary)' }}>{nombreMes(cierre.mes)} cerró con{' '}
          <span className={sobra ? 'text-money-in' : 'text-money-out'}>{formatEUR(cierre.queda, { signo: true })}</span> en cuenta.</strong>{' '}
        {sobra ? '¿Lo dejas en cuenta o lo mandas a tus huchas?' : '¿Lo pasas a este mes o lo cubres con tus huchas?'}
      </p>
      <Button size="sm" variant="primary" onClick={onDecidir}>Decidir</Button>
    </div>
  );
}

type Opcion = 'hucha' | 'cuenta';
interface Fila { key: number; huchaId: string; importe: string }

/** Cierre del mes: lo que sobra se reparte entre una o varias huchas (o se cubre el déficit con ellas) y el resto pasa al mes siguiente */
export function CierreModal({ cierre, huchas, onClose, onDone, url }: {
  cierre: CierreInfo; huchas: HuchaOpcion[]; onClose: () => void; onDone: (msg: string) => void;
  /** Ruta del cierre (por defecto, la del Mes de Hogar) */
  url?: string;
}) {
  const sobra = cierre.queda > 0;
  const total = Math.abs(cierre.queda);
  // Con déficit solo sirven las huchas con dinero
  const opciones = sobra ? huchas : huchas.filter(h => h.saldo > 0.005);
  const [opcion, setOpcion] = useState<Opcion>('cuenta');
  const sigKey = useRef(1);
  const [filas, setFilas] = useState<Fila[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const num = (f: Fila) => { const v = parseFloat(f.importe); return Number.isFinite(v) ? v : 0; };
  const huchaDe = (f: Fila) => opciones.find(h => String(h.id) === f.huchaId);
  const suma = redondo(filas.reduce((t, f) => t + num(f), 0));
  const resto = opcion === 'hucha' ? redondo(total - suma) : total;
  const pasaSaldo = (f: Fila) => !sobra && !!huchaDe(f) && num(f) > huchaDe(f)!.saldo + 0.005;
  const excede = opcion === 'hucha' && (resto < -0.005 || filas.some(pasaSaldo));
  const valido = opcion === 'cuenta' || (filas.length > 0 && filas.every(f => huchaDe(f) && num(f) > 0) && !excede);

  /** Una fila nueva con lo que falta por repartir (y, sin más huchas libres que una, ya elegida) */
  function filaNueva(actuales: Fila[]): Fila {
    const usadas = new Set(actuales.map(f => f.huchaId));
    const libres = opciones.filter(h => !usadas.has(String(h.id)));
    const falta = Math.max(0, redondo(total - actuales.reduce((t, f) => t + num(f), 0)));
    const h = libres.length === 1 ? libres[0] : null;
    const importe = h && !sobra ? Math.min(falta, h.saldo) : falta;
    return { key: sigKey.current++, huchaId: h ? String(h.id) : '', importe: importe > 0 ? String(redondo(importe)) : '' };
  }

  function elegirOpcion(o: Opcion) {
    setOpcion(o);
    if (o === 'hucha' && filas.length === 0) setFilas([filaNueva([])]);
  }
  const cambiar = (key: number, cambio: Partial<Fila>) => setFilas(fs => fs.map(f => (f.key === key ? { ...f, ...cambio } : f)));
  function elegirHucha(f: Fila, id: string) {
    const h = opciones.find(x => String(x.id) === id);
    // Al cubrir un déficit, no se puede sacar más de lo que tiene la hucha
    cambiar(f.key, h && !sobra && num(f) > h.saldo ? { huchaId: id, importe: String(redondo(h.saldo)) } : { huchaId: id });
  }
  const quitar = (key: number) => setFilas(fs => (fs.length === 1 ? fs : fs.filter(f => f.key !== key)));
  const puedeAnadir = filas.length < opciones.length;

  async function guardar() {
    setSaving(true);
    setError(null);
    const body = opcion === 'hucha' ? { huchas: filas.map(f => ({ hucha_id: Number(f.huchaId), importe: num(f) })) } : {};
    const res = await fetch(url ?? `/api/meses/${cierre.mes_id}/cierre`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    setSaving(false);
    if (!res?.ok) { setError((await res?.json().catch(() => ({})))?.error ?? 'No se pudo cerrar el mes'); return; }
    window.dispatchEvent(new Event(EVENTO_ACTUALIZAR_MENU));
    onDone(`${nombreMes(cierre.mes)} cerrado`);
  }

  const malSaldo = filas.find(pasaSaldo);
  const restoTexto = excede
    ? (malSaldo ? `En ${huchaDe(malSaldo)!.nombre} solo hay ${formatEUR(huchaDe(malSaldo)!.saldo)}.`
      : sobra ? `Te pasas en ${formatEUR(-resto)}: solo te sobran ${formatEUR(total)}.` : `Te pasas en ${formatEUR(-resto)}: el déficit es de ${formatEUR(total)}.`)
    : resto < 0.005
      ? (sobra ? 'No queda nada en cuenta.' : 'El déficit queda cubierto.')
      : `Pasan ${formatEUR(sobra ? resto : -resto, { signo: !sobra })} a ${siguiente(cierre)} como «Saldo del mes anterior».`;

  return (
    <Modal title={`Cerrar ${nombreMes(cierre.mes)} ${cierre.anio}`} onClose={onClose}
      footer={<>
        <Button onClick={onClose}>Cancelar</Button>
        <Button variant="primary" onClick={guardar} disabled={saving || !valido}>{saving ? 'Cerrando…' : 'Cerrar el mes'}</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) guardar(); }}>
        <p className="text-sm mb-3.5" style={{ color: 'var(--text-secondary)' }}>
          {sobra
            ? <>Te han sobrado <strong className="font-medium text-money-in">{formatEUR(total)}</strong>. ¿Qué haces con ellos?</>
            : <>Has gastado <strong className="font-medium text-money-out">{formatEUR(total)}</strong> más de lo que tenías. ¿Cómo lo cubres?</>}
        </p>
        {opciones.length > 0 && (
          <div className="mb-3.5">
            <Segmented<Opcion> value={opcion} onChange={elegirOpcion}
              options={sobra
                ? [{ id: 'cuenta', label: 'Dejar en cuenta' }, { id: 'hucha', label: 'A huchas' }]
                : [{ id: 'cuenta', label: `Pasarlo a ${siguiente(cierre)}` }, { id: 'hucha', label: 'Con huchas' }]} />
          </div>
        )}
        {opcion === 'hucha' && (
          <div className="mb-3.5">
            <div className="grid grid-cols-[1fr_8rem_2.5rem] gap-2 mb-1.5" aria-hidden="true">
              <span className="fm-label !mb-0">Hucha</span>
              <span className="fm-label !mb-0">{sobra ? 'Importe (€)' : 'A retirar (€)'}</span>
            </div>
            <ul className="space-y-2">
              {filas.map((f, n) => {
                const usadas = new Set(filas.filter(o => o.key !== f.key).map(o => o.huchaId));
                return (
                  <li key={f.key} className="grid grid-cols-[1fr_8rem_2.5rem] gap-2 items-center">
                    <select className="fm-input" value={f.huchaId} onChange={e => elegirHucha(f, e.target.value)} aria-label={`Hucha ${n + 1}`}>
                      <option value="" disabled>Elige una hucha</option>
                      {opciones.filter(h => !usadas.has(String(h.id))).map(h => <option key={h.id} value={h.id}>{nombreHucha(h)} · {formatEUR(h.saldo)}</option>)}
                    </select>
                    <input className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={f.importe}
                      onChange={e => cambiar(f.key, { importe: e.target.value })} aria-label={`Importe de la hucha ${n + 1}`}
                      aria-invalid={pasaSaldo(f) || (excede && !malSaldo)} aria-describedby="ci-resto" />
                    {filas.length > 1
                      ? <IconButton label={`Quitar la hucha ${n + 1}`} onClick={() => quitar(f.key)} className="hover:!text-money-out"><TrashIcon /></IconButton>
                      : <span />}
                  </li>
                );
              })}
            </ul>
            {puedeAnadir && (
              <Button size="sm" variant="ghost" icon={<Plus aria-hidden="true" />} className="mt-2" onClick={() => setFilas(fs => [...fs, filaNueva(fs)])}>Añadir otra hucha</Button>
            )}
          </div>
        )}
        <p id="ci-resto" className={`text-xs ${excede ? 'font-medium text-money-out' : ''}`} style={excede ? undefined : { color: 'var(--text-muted)' }} aria-live="polite">
          {restoTexto} El mes queda bloqueado.
        </p>
        {!sobra && opciones.length === 0 && (
          <p className="text-xs mt-2" style={{ color: 'var(--text-muted)' }}>No tienes huchas con dinero para cubrirlo.</p>
        )}
        {error && <p className="text-sm mt-3 font-medium text-money-out" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}
