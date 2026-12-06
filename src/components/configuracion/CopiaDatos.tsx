'use client';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { ImportOverwriteDialog } from '@/components/ImportOverwriteDialog';
import Button, { buttonClasses } from '@/components/ui/Button';
import SettingsCard, { FormError } from '@/components/ui/SettingsCard';
import { useToast } from '@/components/ui/Feedback';

const UploadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>
  </svg>
);
const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>
  </svg>
);
const DatabaseIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>
  </svg>
);

const TEXTOS = {
  personal: {
    titulo: 'Mis datos personales',
    descripcion: 'Exporta o importa tus datos personales en JSON. Si al importar hay registros que ya existen, podrás elegir si sobrescribirlos.',
    exportar: 'Exportar mis datos', importar: 'Importar mis datos', exportados: 'Datos exportados',
    confirmar: '¿Importar datos personales?',
    detalle: 'Se añadirán los datos del archivo a los que ya tienes. Si se detectan registros duplicados, se te preguntará si quieres sobrescribirlos.',
  },
  hogar: {
    titulo: 'Copia de seguridad de Hogar',
    descripcion: 'Exporta o importa los datos compartidos de Hogar en JSON. Si al importar hay registros que ya existen, podrás elegir si sobrescribirlos.',
    exportar: 'Exportar Hogar', importar: 'Importar Hogar', exportados: 'Datos de Hogar exportados',
    confirmar: '¿Importar datos de Hogar?',
    detalle: 'Se añadirán los datos del archivo a los de Hogar, que ven todos los usuarios. Si se detectan registros duplicados, se te preguntará si quieres sobrescribirlos.',
  },
} as const;

/** Tarjeta para exportar e importar en JSON los datos de un ámbito */
export default function CopiaDatos({ ambito }: { ambito: 'personal' | 'hogar' }) {
  const toast = useToast();
  const t = TEXTOS[ambito];
  const [importing, setImporting] = useState(false);
  const [ioErr, setIoErr] = useState('');
  const [pendingImport, setPendingImport] = useState<Record<string, unknown> | null>(null);
  const [dupInfo, setDupInfo] = useState<{ count: number; breakdown: Record<string, number> } | null>(null);

  async function handleExport() {
    setIoErr('');
    const res = await fetch(`/api/export/${ambito}`);
    if (!res.ok) { setIoErr('No se pudieron exportar los datos'); return; }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${ambito}-backup-${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast(t.exportados);
  }

  async function handleImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIoErr('');
    try {
      const json = JSON.parse(await file.text());
      if (json.type !== ambito) {
        setIoErr(`El fichero es de tipo «${json.type}», no de «${ambito}»`);
        return;
      }
      setPendingImport(json);
    } catch {
      setIoErr('No se pudo leer el fichero. Comprueba que es una copia JSON de FinanceMe.');
    }
  }

  async function enviar(json: Record<string, unknown>, extra: Record<string, unknown>) {
    const res = await fetch(`/api/import/${ambito}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...json, ...extra }),
    });
    return { ok: res.ok, data: await res.json() };
  }

  async function checkThenImport(json: Record<string, unknown>) {
    setImporting(true);
    setIoErr('');
    try {
      const { ok, data } = await enviar(json, { mode: 'check' });
      if (!ok) { setIoErr(data.error ?? 'No se pudieron importar los datos'); setImporting(false); return; }
      if (data.duplicates > 0) {
        setDupInfo({ count: data.duplicates, breakdown: data.breakdown });
        setImporting(false);
      } else {
        await doImport(json, true);
      }
    } catch {
      setIoErr('No se pudieron importar los datos');
      setImporting(false);
    }
  }

  async function doImport(json: Record<string, unknown>, overwrite: boolean) {
    setImporting(true);
    setIoErr('');
    try {
      const { ok, data } = await enviar(json, { mode: 'apply', overwrite });
      if (!ok) { setIoErr(data.error ?? 'No se pudieron importar los datos'); return; }
      toast(`Importación completada: ${data.importado} registros`);
    } catch {
      setIoErr('No se pudieron importar los datos');
    } finally {
      setImporting(false);
    }
  }

  return (
    <>
      <SettingsCard title={t.titulo} icon={<DatabaseIcon />} description={t.descripcion}>
        <div className="flex flex-col sm:flex-row gap-2">
          <Button icon={<DownloadIcon />} onClick={handleExport}>{t.exportar}</Button>
          <label className={buttonClasses('secondary', 'md', importing ? 'opacity-50 pointer-events-none' : '')}>
            <UploadIcon />
            {importing ? 'Importando…' : t.importar}
            <input type="file" accept=".json" className="sr-only" onChange={handleImport} disabled={importing} />
          </label>
        </div>
        {ioErr && <div className="mt-3"><FormError>{ioErr}</FormError></div>}
      </SettingsCard>
      {pendingImport && !dupInfo && (
        <ConfirmDialog message={t.confirmar} detail={t.detalle} confirmLabel="Importar" danger={false}
          onConfirm={() => checkThenImport(pendingImport)} onCancel={() => setPendingImport(null)} />
      )}
      {pendingImport && dupInfo && (
        <ImportOverwriteDialog
          count={dupInfo.count}
          breakdown={dupInfo.breakdown}
          onOverwrite={async () => { const json = pendingImport; setPendingImport(null); setDupInfo(null); await doImport(json, true); }}
          onSkip={async () => { const json = pendingImport; setPendingImport(null); setDupInfo(null); await doImport(json, false); }}
          onCancel={() => { setPendingImport(null); setDupInfo(null); }}
        />
      )}
    </>
  );
}
