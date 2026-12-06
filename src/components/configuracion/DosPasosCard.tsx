'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { ShieldIcon } from '@/components/icons';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import SettingsCard, { FormError } from '@/components/ui/SettingsCard';
import { useToast } from '@/components/ui/Feedback';

export interface EstadoDosPasos {
  activado: boolean;
  /** Un administrador la ha hecho obligatoria para este usuario */
  obligatorio: boolean;
  /** Códigos de recuperación que quedan sin usar */
  recuperacion: number;
}

interface Configuracion { qr: string; clave: string }

async function post(url: string, body?: unknown) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let data: Record<string, unknown> = {};
  try { data = await res.json(); } catch { /* sin cuerpo */ }
  return { ok: res.ok, data };
}

/** Lista de códigos de recuperación con copiar y descargar */
export function CodigosRecuperacion({ codigos, onListo, textoListo = 'Ya los he guardado' }: { codigos: string[]; onListo: () => void; textoListo?: string }) {
  const toast = useToast();
  const texto = `Códigos de recuperación de FinanceMe\nCada código solo sirve una vez.\n\n${codigos.join('\n')}\n`;

  async function copiar() {
    try { await navigator.clipboard.writeText(texto); toast('Códigos copiados'); } catch { toast('No se pudieron copiar'); }
  }
  function descargar() {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'financeme-codigos-recuperacion.txt' });
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-4">
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        Guárdalos en un sitio seguro, como tu gestor de contraseñas. Si pierdes el móvil, podrás entrar con uno de ellos. <strong>No se volverán a mostrar.</strong>
      </p>
      <ol className="fm-2fa-codigos" aria-label="Códigos de recuperación">
        {codigos.map(c => <li key={c}>{c}</li>)}
      </ol>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={copiar}>Copiar</Button>
        <Button size="sm" onClick={descargar}>Descargar .txt</Button>
        <Button size="sm" variant="primary" className="ml-auto" onClick={onListo}>{textoListo}</Button>
      </div>
    </div>
  );
}

/** Pasos para activar: QR o clave y confirmación con un código. Al acabar, `onActivado` recibe los códigos */
export function ActivarDosPasos({ onActivado, onCancelar }: { onActivado: (codigos: string[]) => void; onCancelar?: () => void }) {
  const [config, setConfig] = useState<Configuracion | null>(null);
  const [cargando, setCargando] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [error, setError] = useState('');

  async function empezar() {
    setError('');
    setCargando(true);
    const { ok, data } = await post('/api/auth/2fa/setup');
    setCargando(false);
    if (!ok) { setError((data.error as string) ?? 'No se pudo preparar la verificación'); return; }
    setConfig({ qr: data.qr as string, clave: data.clave as string });
  }

  async function confirmar(e: FormEvent) {
    e.preventDefault();
    setError('');
    setCargando(true);
    const { ok, data } = await post('/api/auth/2fa/enable', { code: codigo });
    setCargando(false);
    if (!ok) { setError((data.error as string) ?? 'No se pudo activar'); return; }
    onActivado(data.codigos as string[]);
  }

  if (!config) {
    return (
      <div className="space-y-3">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
          Necesitas una aplicación de autenticación en el móvil, como Google Authenticator, Microsoft Authenticator, 1Password o Authy.
        </p>
        <FormError>{error}</FormError>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={empezar} disabled={cargando}>{cargando ? 'Preparando…' : 'Empezar'}</Button>
          {onCancelar && <Button variant="ghost" onClick={onCancelar}>Cancelar</Button>}
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={confirmar} className="space-y-5">
      <ol className="fm-2fa-pasos">
        <li>
          <span className="font-medium" style={{ color: 'var(--text-primary)' }}>Escanea este código QR</span> con tu aplicación de autenticación.
          <div className="fm-2fa-qr" role="img" aria-label="Código QR para la aplicación de autenticación" dangerouslySetInnerHTML={{ __html: config.qr }} />
          <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>¿No puedes escanearlo? Escribe esta clave en la aplicación:</p>
          <code className="fm-2fa-clave">{config.clave}</code>
        </li>
        <li>
          <label htmlFor="codigo-2fa" className="font-medium" style={{ color: 'var(--text-primary)' }}>Escribe el código de 6 cifras</label> que te muestra la aplicación.
          <input id="codigo-2fa" className="fm-input mt-2 max-w-[200px] tabular-nums tracking-[0.2em]" inputMode="numeric" autoComplete="one-time-code"
            maxLength={6} pattern="[0-9]{6}" placeholder="123456" required value={codigo} onChange={e => setCodigo(e.target.value.replace(/\D/g, ''))} />
        </li>
      </ol>
      <FormError>{error}</FormError>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" disabled={cargando || codigo.length !== 6}>{cargando ? 'Comprobando…' : 'Activar'}</Button>
        {onCancelar && <Button variant="ghost" onClick={onCancelar}>Cancelar</Button>}
      </div>
    </form>
  );
}

/** Diálogo que pide la contraseña antes de desactivar o de generar códigos nuevos */
function PedirPassword({ titulo, texto, boton, peligro, onConfirmar, onClose }: {
  titulo: string; texto: string; boton: string; peligro?: boolean;
  onConfirmar: (password: string) => Promise<string | null>; onClose: () => void;
}) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);

  async function enviar(e: FormEvent) {
    e.preventDefault();
    setCargando(true);
    const err = await onConfirmar(password);
    setCargando(false);
    if (err) setError(err);
  }

  return (
    <Modal title={titulo} onClose={onClose} width="440px">
      <form onSubmit={enviar} className="space-y-4">
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>{texto}</p>
        <div>
          <label htmlFor="password-2fa" className="fm-label">Tu contraseña</label>
          <input id="password-2fa" type="password" autoComplete="current-password" className="fm-input" required value={password} onChange={e => setPassword(e.target.value)} />
        </div>
        <FormError>{error}</FormError>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button type="submit" variant={peligro ? 'danger' : 'primary'} disabled={cargando || !password}>{cargando ? 'Un momento…' : boton}</Button>
        </div>
      </form>
    </Modal>
  );
}

/** Tarjeta de Configuración › Cuenta */
export default function DosPasosCard({ estado }: { estado: EstadoDosPasos }) {
  const router = useRouter();
  const toast = useToast();
  const [activando, setActivando] = useState(false);
  const [codigos, setCodigos] = useState<string[] | null>(null);
  const [dialogo, setDialogo] = useState<'desactivar' | 'codigos' | null>(null);

  const estadoTexto = estado.activado
    ? <span className="fm-2fa-estado fm-2fa-on">Activada</span>
    : <span className="fm-2fa-estado">Desactivada</span>;

  function listo() {
    setCodigos(null);
    setActivando(false);
    router.refresh();
  }

  return (
    <SettingsCard title={<span className="inline-flex items-center gap-2 flex-wrap">Verificación en dos pasos {estadoTexto}</span>}
      description="Además de tu contraseña, al iniciar sesión te pediremos un código de tu móvil."
      icon={<ShieldIcon />}
      actions={!estado.activado && !activando && !codigos ? <Button size="sm" variant="primary" onClick={() => setActivando(true)}>Activar</Button> : undefined}>
      {codigos ? (
        <CodigosRecuperacion codigos={codigos} onListo={listo} />
      ) : activando ? (
        <ActivarDosPasos onActivado={c => { setCodigos(c); toast('Verificación en dos pasos activada'); }} onCancelar={() => setActivando(false)} />
      ) : estado.activado ? (
        <div className="space-y-4">
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Te quedan <strong style={{ color: estado.recuperacion <= 2 ? 'var(--money-out)' : 'var(--text-primary)' }}>{estado.recuperacion} {estado.recuperacion === 1 ? 'código' : 'códigos'} de recuperación</strong>.
            {estado.recuperacion <= 2 && ' Genera códigos nuevos para no quedarte sin acceso.'}
          </p>
          {estado.obligatorio && (
            <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>Un administrador la ha hecho obligatoria en tu cuenta, así que no puedes desactivarla.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => setDialogo('codigos')}>Generar códigos nuevos</Button>
            {!estado.obligatorio && <Button size="sm" variant="danger" onClick={() => setDialogo('desactivar')}>Desactivar</Button>}
          </div>
        </div>
      ) : estado.obligatorio ? (
        <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Un administrador la ha hecho obligatoria en tu cuenta.</p>
      ) : null}

      {dialogo === 'desactivar' && (
        <PedirPassword titulo="Desactivar la verificación en dos pasos" peligro boton="Desactivar"
          texto="Tu cuenta quedará protegida solo con la contraseña. Los códigos de recuperación dejarán de valer."
          onClose={() => setDialogo(null)}
          onConfirmar={async password => {
            const { ok, data } = await post('/api/auth/2fa/disable', { password });
            if (!ok) return (data.error as string) ?? 'No se pudo desactivar';
            setDialogo(null);
            toast('Verificación en dos pasos desactivada');
            router.refresh();
            return null;
          }} />
      )}
      {dialogo === 'codigos' && (
        <PedirPassword titulo="Generar códigos nuevos" boton="Generar"
          texto="Se crearán 10 códigos de recuperación nuevos y los anteriores dejarán de valer."
          onClose={() => setDialogo(null)}
          onConfirmar={async password => {
            const { ok, data } = await post('/api/auth/2fa/recovery', { password });
            if (!ok) return (data.error as string) ?? 'No se pudieron generar';
            setDialogo(null);
            setCodigos(data.codigos as string[]);
            return null;
          }} />
      )}
    </SettingsCard>
  );
}
