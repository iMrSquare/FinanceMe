'use client';

import { useCallback, useEffect, useState } from 'react';
import { TrashIcon } from '@/components/icons';
import Modal from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { formatEUR } from '@/lib/format';
import { enviar, hoyIso, type Ambito } from './comunes';

interface SaldoBanco { fecha: string; saldo: number; origen: 'extracto' | 'manual' }
interface Cuadre { fecha: string; banco: number; app: number; diferencia: number; cuadrabaEl: string | null; saldos: SaldoBanco[] }

const fechaLarga = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * «Cuadrar» la cuenta (o escribir su saldo del banco desde la conciliación): el saldo real de un día frente al de la
 * app, la diferencia y desde cuándo. Guardarlo lo deja como saldo del banco, el que usa la conciliación.
 */
export default function Cuadrar({ scope, cuenta, fechaInicial, onClose, onGuardado }: {
  scope: Ambito; cuenta: { id: number; nombre: string };
  /** Por defecto, hoy */
  fechaInicial?: string;
  onClose: () => void;
  onGuardado?: () => void;
}) {
  const url = `/api/${scope}/cuentas/${cuenta.id}/cuadrar`;
  const [fecha, setFecha] = useState(fechaInicial ?? hoyIso());
  const [saldo, setSaldo] = useState('');
  const [cuadre, setCuadre] = useState<Cuadre | null>(null);
  const [saldos, setSaldos] = useState<SaldoBanco[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(() => fetch(url).then(r => r.json()).then(d => setSaldos(d?.saldos ?? [])).catch(() => {}), [url]);
  useEffect(() => { cargar(); }, [cargar]);

  async function pedir(guardar: boolean) {
    setOcupado(true); setError(null);
    const res = await enviar(url, 'POST', { fecha, saldo: saldo === '' ? null : Number(saldo), guardar }).catch(() => null);
    const d = await res?.json().catch(() => null);
    setOcupado(false);
    if (!res?.ok || !d) { setError(d?.error ?? 'No se pudo comprobar'); return; }
    setCuadre(d); setSaldos(d.saldos ?? []);
    if (guardar) onGuardado?.();
  }
  async function borrar(f: string) {
    await enviar(url, 'POST', { borrar: f }).catch(() => null);
    cargar(); onGuardado?.();
  }

  const valido = /^\d{4}-\d{2}-\d{2}$/.test(fecha) && saldo !== '' && Number.isFinite(Number(saldo));
  const cuadra = cuadre && Math.abs(cuadre.diferencia) < 0.005;

  return (
    <Modal title={`Cuadrar ${cuenta.nombre}`} onClose={onClose} width="520px"
      footer={<>
        <Button onClick={onClose}>Cerrar</Button>
        <Button onClick={() => pedir(false)} disabled={ocupado || !valido}>Comprobar</Button>
        <Button variant="primary" onClick={() => pedir(true)} disabled={ocupado || !valido}>Guardar saldo del banco</Button>
      </>}>
      <form onSubmit={e => { e.preventDefault(); if (valido) pedir(false); }}>
        <p className="mb-4 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Escribe el saldo que dice el banco al acabar un día y compáralo con el de la app.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4">
          <div className="mb-4">
            <label htmlFor="cq-saldo" className="fm-label">Saldo en el banco (€)</label>
            <input id="cq-saldo" className="fm-input" type="number" step="0.01" inputMode="decimal" value={saldo} onChange={e => { setSaldo(e.target.value); setCuadre(null); }} placeholder="0,00" />
          </div>
          <div className="mb-4">
            <label htmlFor="cq-fecha" className="fm-label">Al acabar el día</label>
            <input id="cq-fecha" className="fm-input" type="date" value={fecha} onChange={e => { setFecha(e.target.value); setCuadre(null); }} />
          </div>
        </div>
        <button type="submit" hidden />
      </form>

      {error && <p role="alert" className="mb-4 text-sm text-money-out">{error}</p>}
      {cuadre && (
        <div className="mb-4 p-3 rounded-[var(--radius-control)]" style={{ background: 'var(--row-hover)' }} role="status">
          <p className="text-sm">La app dice <strong>{formatEUR(cuadre.app)}</strong> el {fechaLarga(cuadre.fecha)}.</p>
          {cuadra ? <p className="text-sm font-medium text-money-in">Cuadra.</p> : (
            <>
              <p className="text-sm font-medium text-money-out">
                {cuadre.diferencia > 0 ? `En el banco hay ${formatEUR(cuadre.diferencia)} más.` : `En el banco hay ${formatEUR(-cuadre.diferencia)} menos.`}
              </p>
              <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>
                {cuadre.cuadrabaEl ? `Cuadraba el ${fechaLarga(cuadre.cuadrabaEl)}: busca entre esa fecha y esta.` : 'No hay ningún saldo del banco anterior que cuadre: revisa desde el saldo inicial.'}
              </p>
            </>
          )}
        </div>
      )}

      {saldos.length > 0 && (
        <>
          <h3 className="fm-label mt-2">Saldos del banco guardados</h3>
          <ul className="text-sm">
            {saldos.map(s => (
              <li key={s.fecha} className="flex items-center gap-2 py-1.5 border-b" style={{ borderColor: 'var(--divider)' }}>
                <span className="flex-1">{fechaLarga(s.fecha)} <span style={{ color: 'var(--text-muted)' }}>· {s.origen === 'extracto' ? 'del extracto' : 'a mano'}</span></span>
                <span className="tabular-nums">{formatEUR(s.saldo)}</span>
                <Button size="sm" variant="ghost" aria-label={`Quitar el saldo del ${fechaLarga(s.fecha)}`} onClick={() => borrar(s.fecha)} icon={<TrashIcon />} />
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}
