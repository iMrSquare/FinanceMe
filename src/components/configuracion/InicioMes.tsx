'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button';
import SettingsCard, { FormError } from '@/components/ui/SettingsCard';
import { useToast } from '@/components/ui/Feedback';
import type { InicioMes } from '@/lib/modelo/mesDeFecha';

/** Cuándo empieza el mes en un ámbito: el día N o al cobrar la nómina */
function TarjetaInicio({ ambito, titulo, inicial, editable }: { ambito: 'personal' | 'hogar'; titulo: string; inicial: InicioMes; editable: boolean }) {
  const toast = useToast();
  const [modo, setModo] = useState<InicioMes['modo']>(inicial.modo);
  const [dia, setDia] = useState(inicial.modo === 'dia' ? inicial.dia : 1);
  const [concepto, setConcepto] = useState(inicial.modo === 'nomina' ? inicial.concepto : '');
  const [respaldo, setRespaldo] = useState(inicial.modo === 'nomina' ? inicial.respaldo : 28);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState('');
  const id = `inicio-${ambito}`;

  async function guardar() {
    setGuardando(true); setError('');
    const inicio = modo === 'dia' ? { modo, dia } : { modo, concepto: concepto.trim(), respaldo };
    const res = await fetch('/api/inicio-mes', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ambito, inicio }) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setGuardando(false);
    if (!res?.ok) { setError(data?.error ?? 'No se pudo guardar'); return; }
    toast('Inicio de mes guardado');
  }

  return (
    <SettingsCard title={titulo} description="Decide a qué mes va cada movimiento según su fecha. Vale para importar, apuntar a mano y la IA. Lo ya apuntado no cambia de mes.">
      <fieldset className="space-y-3" disabled={!editable || guardando}>
        <legend className="sr-only">Cuándo empieza el mes</legend>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" name={id} checked={modo === 'dia'} onChange={() => setModo('dia')} />
          El día
          <select aria-label="Día en que empieza el mes" className="fm-input !min-h-9 !py-1 !w-auto" value={dia} onChange={e => { setModo('dia'); setDia(Number(e.target.value)); }}>
            {Array.from({ length: 28 }, (_, k) => k + 1).map(d => <option key={d} value={d}>{d}</option>)}
          </select>
          de cada mes
        </label>
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="radio" name={id} checked={modo === 'nomina'} onChange={() => setModo('nomina')} />
            Al cobrar la nómina
          </label>
          {modo === 'nomina' && (
            <div className="grid sm:grid-cols-2 gap-3 pl-6">
              <div>
                <label htmlFor={`${id}-concepto`} className="fm-label">Texto del cobro en el banco</label>
                <input id={`${id}-concepto`} className="fm-input" value={concepto} maxLength={120} placeholder="Por ejemplo: Nomina"
                  onChange={e => setConcepto(e.target.value)} />
              </div>
              <div>
                <label htmlFor={`${id}-respaldo`} className="fm-label">Si no llega, empieza el día</label>
                <select id={`${id}-respaldo`} className="fm-input" value={respaldo} onChange={e => setRespaldo(Number(e.target.value))}>
                  {Array.from({ length: 17 }, (_, k) => 15 + k).map(d => <option key={d} value={d}>{d}</option>)}
                </select>
              </div>
              <p className="sm:col-span-2 text-xs" style={{ color: 'var(--text-muted)' }}>
                Desde el día en que entra un ingreso con ese texto (a partir del día 15), todo va al mes siguiente.
              </p>
            </div>
          )}
        </div>
      </fieldset>
      <FormError>{error}</FormError>
      {editable
        ? <div className="mt-4"><Button variant="primary" onClick={guardar} disabled={guardando || (modo === 'nomina' && !concepto.trim())}>{guardando ? 'Guardando…' : 'Guardar'}</Button></div>
        : <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>Solo quien puede editar el Hogar puede cambiarlo.</p>}
    </SettingsCard>
  );
}

export default function InicioMesConfig({ personal, hogar }: {
  personal: InicioMes | null;
  hogar: { inicio: InicioMes; editable: boolean } | null;
}) {
  return (
    <div className="max-w-3xl space-y-5">
      {personal && <TarjetaInicio ambito="personal" titulo="Inicio de mes · Personal" inicial={personal} editable />}
      {hogar && <TarjetaInicio ambito="hogar" titulo="Inicio de mes · Hogar" inicial={hogar.inicio} editable={hogar.editable} />}
      {!personal && !hogar && <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Aún no usas Personal ni el Hogar.</p>}
    </div>
  );
}
