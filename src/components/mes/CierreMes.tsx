'use client';

import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import Segmented from '@/components/ui/Segmented';
import { formatEUR } from '@/lib/format';
import type { HuchaOpcion } from './HuchasMes';

const NOMBRES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const nombreHucha = (h: { emoji: string | null; nombre: string }) => `${h.emoji ? `${h.emoji} ` : ''}${h.nombre}`;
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
        {sobra ? '¿Lo mandas a una hucha o lo dejas en cuenta?' : '¿Lo cubres con una hucha o lo pasas a este mes?'}
      </p>
      <Button size="sm" variant="primary" onClick={onDecidir}>Decidir</Button>
    </div>
  );
}

type Opcion = 'hucha' | 'cuenta';

/** Cierre del mes: parte (o todo) a una hucha y el resto pasa al mes siguiente */
export function CierreModal({ cierre, huchas, onClose, onDone, url }: {
  cierre: CierreInfo; huchas: HuchaOpcion[]; onClose: () => void; onDone: (msg: string) => void;
  /** Ruta del cierre (por defecto, la del Mes de Hogar) */
  url?: string;
}) {
  const sobra = cierre.queda > 0;
  const total = Math.abs(cierre.queda);
  // Con déficit solo sirven las huchas con dinero
  const opciones = sobra ? huchas : huchas.filter(h => h.saldo > 0.005);
  const inicial = opciones.length === 1 ? opciones[0] : null;
  const [opcion, setOpcion] = useState<Opcion>(opciones.length ? 'hucha' : 'cuenta');
  const [huchaId, setHuchaId] = useState(inicial ? String(inicial.id) : '');
  const [importe, setImporte] = useState(inicial ? String(redondo(sobra ? total : Math.min(total, inicial.saldo))) : String(redondo(total)));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hucha = opciones.find(h => String(h.id) === huchaId);
  const n = parseFloat(importe);
  const tope = sobra ? total : Math.min(total, hucha?.saldo ?? total);
  const excede = opcion === 'hucha' && n > tope + 0.005;
  const aHucha = opcion === 'hucha' && n > 0 && !excede ? n : 0;
  const resto = redondo(total - aHucha);
  const valido = opcion === 'cuenta' || (hucha != null && n > 0 && !excede);

  function elegirHucha(id: string) {
    setHuchaId(id);
    const h = opciones.find(x => String(x.id) === id);
    if (h && !sobra) setImporte(String(redondo(Math.min(total, h.saldo))));
  }

  async function guardar() {
    setSaving(true);
    setError(null);
    const body = opcion === 'hucha' ? { hucha_id: Number(huchaId), importe: n } : {};
    const res = await fetch(url ?? `/api/meses/${cierre.mes_id}/cierre`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    setSaving(false);
    if (!res?.ok) { setError((await res?.json().catch(() => ({})))?.error ?? 'No se pudo cerrar el mes'); return; }
    window.dispatchEvent(new Event(EVENTO_ACTUALIZAR_MENU));
    onDone(`${nombreMes(cierre.mes)} cerrado`);
  }

  const restoTexto = resto < 0.005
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
            <Segmented<Opcion> value={opcion} onChange={setOpcion}
              options={sobra
                ? [{ id: 'hucha', label: 'A una hucha' }, { id: 'cuenta', label: 'Dejar en cuenta' }]
                : [{ id: 'hucha', label: 'Con una hucha' }, { id: 'cuenta', label: `Pasarlo a ${siguiente(cierre)}` }]} />
          </div>
        )}
        {opcion === 'hucha' && (
          <div className="grid grid-cols-2 gap-3">
            <div className="mb-3.5">
              <label htmlFor="ci-hucha" className="fm-label">Hucha</label>
              <select id="ci-hucha" className="fm-input" value={huchaId} onChange={e => elegirHucha(e.target.value)}>
                <option value="" disabled>Elige una hucha</option>
                {opciones.map(h => <option key={h.id} value={h.id}>{nombreHucha(h)} · {formatEUR(h.saldo)}</option>)}
              </select>
            </div>
            <div className="mb-3.5">
              <label htmlFor="ci-importe" className="fm-label">{sobra ? 'Importe a la hucha (€)' : 'Importe a retirar (€)'}</label>
              <input id="ci-importe" className="fm-input" type="number" step="0.01" min="0" inputMode="decimal" value={importe}
                onChange={e => setImporte(e.target.value)} aria-invalid={excede} aria-describedby="ci-resto" />
            </div>
          </div>
        )}
        <p id="ci-resto" className={`text-xs ${excede ? 'font-medium text-money-out' : ''}`} style={excede ? undefined : { color: 'var(--text-muted)' }}>
          {excede
            ? (sobra ? `Solo te sobran ${formatEUR(total)}.` : hucha && hucha.saldo < total ? `En ${hucha.nombre} solo hay ${formatEUR(hucha.saldo)}.` : `El déficit es de ${formatEUR(total)}.`)
            : restoTexto}
          {' '}El mes queda bloqueado.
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
