'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { LinkIcon, ModulesIcon } from '@/components/icons';
import Button from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import SettingsCard, { FormError } from '@/components/ui/SettingsCard';
import { useToast } from '@/components/ui/Feedback';
import type { ClaveIntegracion } from '@/lib/integraciones';
import type { ConexionOAuth } from '@/lib/oauth';
import { PERMISO_LABEL, type Permiso } from '@/lib/permisos';

const OPCIONES_PERMISO: { valor: Permiso; texto: string }[] = [
  { valor: 0, texto: 'Lee meses, gastos, huchas y estadísticas. No puede cambiar nada.' },
  { valor: 1, texto: 'Además apunta gastos, ingresos, transferencias y movimientos de huchas, e importa extractos. No cambia ni borra lo que ya hay.' },
  { valor: 2, texto: 'Además cambia y borra gastos, ingresos y movimientos de huchas de los meses abiertos (concepto, cuenta, fecha o mes), divide ingresos entre cuentas, bloquea y desbloquea meses con tu permiso, y cambia las reglas de importación.' },
];

function PermisoBadge({ permiso }: { permiso: Permiso }) {
  return <span className={`fm-integ-permiso${permiso ? ' fm-integ-permiso-w' : ''}`}>{PERMISO_LABEL[permiso]}</span>;
}

type Cliente = 'web' | 'code' | 'desktop' | 'otra';

const CLIENTES: { id: Cliente; label: string }[] = [
  { id: 'web', label: 'claude.ai y ChatGPT' },
  { id: 'code', label: 'Claude Code' },
  { id: 'desktop', label: 'Claude Desktop' },
  { id: 'otra', label: 'Otra aplicación' },
];

const fecha = (s: string | null) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : 'Nunca');

/** Configuración lista para copiar en cada aplicación de IA */
function configuracion(cliente: Cliente, url: string, clave: string): string {
  if (cliente === 'web') return url;
  if (cliente === 'code') return `claude mcp add --transport http financeme ${url} --header "Authorization: Bearer ${clave}"`;
  if (cliente === 'desktop') {
    const local = /^https:|^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url);
    return JSON.stringify({
      mcpServers: {
        financeme: {
          command: 'npx',
          args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${FINANCEME_AUTH}', ...(local ? [] : ['--allow-http'])],
          env: { FINANCEME_AUTH: `Bearer ${clave}` },
        },
      },
    }, null, 2);
  }
  return `URL del servidor MCP:  ${url}\nTransporte:            HTTP (streamable)\nCabecera:              Authorization: Bearer ${clave}`;
}

function Instrucciones({ url, clave, conWeb = true }: { url: string; clave: string; conWeb?: boolean }) {
  const toast = useToast();
  const [cliente, setCliente] = useState<Cliente>(conWeb ? 'web' : 'code');
  const texto = configuracion(cliente, url, clave);

  async function copiar() {
    try { await navigator.clipboard.writeText(texto); toast('Copiado'); } catch { toast('No se pudo copiar'); }
  }

  return (
    <div className="space-y-3">
      <div className="fm-config-tabs !mb-0" role="tablist" aria-label="Aplicación de IA">
        {CLIENTES.filter(c => conWeb || c.id !== 'web').map(c => (
          <button key={c.id} type="button" role="tab" aria-selected={cliente === c.id} aria-current={cliente === c.id ? 'page' : undefined}
            className="fm-config-tab" onClick={() => setCliente(c.id)}>{c.label}</button>
        ))}
      </div>
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
        {cliente === 'web' && <>Sin clave: en claude.ai, ve a Plugins › Añadir › Añadir conector personalizado y pega esta URL (en ChatGPT, Ajustes › Aplicaciones y conectores › Crear, con el modo desarrollador). Te llevará aquí para iniciar sesión y elegir qué puede hacer. {!url.startsWith('https:') && <strong>Necesita que la app se abra por HTTPS desde internet; ahora mismo usas HTTP.</strong>}</>}
        {cliente === 'code' && 'Ejecuta este comando en una terminal. Luego, en Claude Code, /mcp muestra si está conectado.'}
        {cliente === 'desktop' && <>En Claude Desktop, ve a Ajustes › Desarrollador › Editar configuración y añade esto a <code>claude_desktop_config.json</code>. Necesita Node.js instalado. Reinicia Claude Desktop al guardar.</>}
        {cliente === 'otra' && 'Cualquier aplicación compatible con servidores MCP remotos por HTTP (Cursor, VS Code, LM Studio…) se conecta con estos datos.'}
      </p>
      <div className="fm-integ-codigo">
        <pre>{texto}</pre>
        <Button size="sm" className="fm-integ-copiar" onClick={copiar}>Copiar</Button>
      </div>
    </div>
  );
}

/** `url`: dirección del servidor MCP tal como la ve el navegador */
export default function Integraciones({ url }: { url: string }) {
  const toast = useToast();
  const [claves, setClaves] = useState<ClaveIntegracion[] | null>(null);
  const [conexiones, setConexiones] = useState<ConexionOAuth[]>([]);
  const [desconectar, setDesconectar] = useState<ConexionOAuth | null>(null);
  const [creando, setCreando] = useState(false);
  const [nueva, setNueva] = useState<{ clave: string; info: ClaveIntegracion } | null>(null);
  const [nombre, setNombre] = useState('');
  const [permiso, setPermiso] = useState<Permiso>(0);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [revocar, setRevocar] = useState<ClaveIntegracion | null>(null);

  useEffect(() => {
    fetch('/api/integraciones').then(r => r.json())
      .then((d: { claves: ClaveIntegracion[]; conexiones: ConexionOAuth[] }) => { setClaves(d.claves); setConexiones(d.conexiones); })
      .catch(() => setClaves([]));
  }, []);

  function abrir() {
    setNombre(''); setPermiso(0); setError(''); setNueva(null); setCreando(true);
  }

  async function crear(e: FormEvent) {
    e.preventDefault();
    setError(''); setEnviando(true);
    const res = await fetch('/api/integraciones', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nombre, permiso }) });
    const data = await res.json();
    setEnviando(false);
    if (!res.ok) { setError(data.error ?? 'No se pudo crear la clave'); return; }
    setNueva(data);
    setClaves(c => [data.info, ...(c ?? [])]);
  }

  async function confirmarRevocar() {
    if (!revocar) return;
    const res = await fetch(`/api/integraciones/${revocar.id}`, { method: 'DELETE' });
    if (res.ok) {
      setClaves(c => (c ?? []).filter(x => x.id !== revocar.id));
      toast('Clave revocada');
    } else toast('No se pudo revocar');
    setRevocar(null);
  }

  async function confirmarDesconectar() {
    if (!desconectar) return;
    const res = await fetch(`/api/integraciones/conexiones/${desconectar.id}`, { method: 'DELETE' });
    if (res.ok) {
      setConexiones(c => c.filter(x => x.id !== desconectar.id));
      toast('Aplicación desconectada');
    } else toast('No se pudo desconectar');
    setDesconectar(null);
  }

  async function copiarClave() {
    if (!nueva) return;
    try { await navigator.clipboard.writeText(nueva.clave); toast('Clave copiada'); } catch { toast('No se pudo copiar'); }
  }

  const esHttp = url.startsWith('http:') && !/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url);

  return (
    <>
      <SettingsCard
        title="Aplicaciones de IA"
        description="Conecta Claude u otra IA compatible con MCP para que consulte tus meses, gastos, cuentas, huchas y presupuesto, o apunte, cambie y borre movimientos por ti si le das permiso."
        icon={<ModulesIcon />}
        actions={<Button size="sm" variant="primary" onClick={abrir}>Nueva clave</Button>}
      >
        {conexiones.length > 0 && (
          <>
            <h3 className="fm-integ-sub">Conectadas con inicio de sesión</h3>
            <ul className="fm-integ-lista mb-5">
              {conexiones.map(c => (
                <li key={c.id}>
                  <div className="min-w-0">
                    <p className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                      {c.nombre}
                      <PermisoBadge permiso={c.permiso} />
                    </p>
                    <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Conectada {fecha(c.created_at)} · Último uso: {fecha(c.last_used_at)}</p>
                  </div>
                  <Button size="sm" variant="danger" onClick={() => setDesconectar(c)}>Desconectar</Button>
                </li>
              ))}
            </ul>
            <h3 className="fm-integ-sub">Claves</h3>
          </>
        )}
        {claves === null ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Cargando…</p>
        ) : claves.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>Todavía no hay ninguna clave. Las claves sirven para Claude Code, Claude Desktop y otras aplicaciones; crea una por aplicación y revócala cuando quieras. claude.ai y ChatGPT no necesitan clave.</p>
        ) : (
          <ul className="fm-integ-lista">
            {claves.map(c => (
              <li key={c.id}>
                <div className="min-w-0">
                  <p className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                    {c.nombre}
                    <PermisoBadge permiso={c.permiso} />
                  </p>
                  <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
                    <code>{c.prefijo}…</code> · Creada {fecha(c.created_at)} · Último uso: {fecha(c.last_used_at)}
                  </p>
                </div>
                <Button size="sm" variant="danger" onClick={() => setRevocar(c)}>Revocar</Button>
              </li>
            ))}
          </ul>
        )}
      </SettingsCard>

      <SettingsCard title="Cómo conectarla" description="Elige tu aplicación de IA. En las que usan clave, sustituye fm_TU_CLAVE por la que hayas creado." icon={<LinkIcon />}>
        {url && <Instrucciones url={url} clave="fm_TU_CLAVE" />}
        <div className="fm-integ-nota">
          <p><strong>Desde tu red o con HTTPS.</strong> La IA tiene que poder llegar a esta dirección. Si solo la usas en casa, funciona desde un ordenador de la misma red.{esHttp && ' Como la app va por HTTP sin cifrar, la clave viaja en claro: úsala solo en tu red de confianza o pon delante un proxy con HTTPS.'}</p>
          <p><strong>claude.ai y ChatGPT</strong> se conectan desde sus servidores, así que la app tiene que estar publicada en internet con HTTPS (un proxy inverso, Cloudflare Tunnel, Tailscale Funnel…). Si la dirección que se ve aquí no es la pública, define <code>APP_URL</code> en el <code>.env</code>.</p>
        </div>
      </SettingsCard>

      {creando && (
        <Modal title={nueva ? 'Clave creada' : 'Nueva clave de integración'} onClose={() => setCreando(false)} width="620px"
          footer={nueva
            ? <Button variant="primary" onClick={() => setCreando(false)}>Hecho</Button>
            : <>
                <Button variant="ghost" onClick={() => setCreando(false)}>Cancelar</Button>
                <Button variant="primary" type="submit" form="form-integ" disabled={enviando}>{enviando ? 'Creando…' : 'Crear clave'}</Button>
              </>}
        >
          {nueva ? (
            <div className="space-y-4">
              <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
                Cópiala ahora: <strong>no se volverá a mostrar</strong>. Quien la tenga puede {['ver', 'ver y añadir', 'ver, añadir, cambiar y borrar'][nueva.info.permiso]} tus datos, así que trátala como una contraseña.
              </p>
              <div className="fm-integ-codigo">
                <pre>{nueva.clave}</pre>
                <Button size="sm" className="fm-integ-copiar" onClick={copiarClave}>Copiar</Button>
              </div>
              <Instrucciones url={url} clave={nueva.clave} conWeb={false} />
            </div>
          ) : (
            <form id="form-integ" onSubmit={crear} className="space-y-4">
              <div>
                <label htmlFor="integ-nombre" className="fm-label">Nombre</label>
                <input id="integ-nombre" className="fm-input" required maxLength={60} placeholder="Claude Desktop del portátil" value={nombre} onChange={e => setNombre(e.target.value)} />
              </div>
              <fieldset>
                <legend className="fm-label">Qué puede hacer</legend>
                <div className="space-y-2">
                  {OPCIONES_PERMISO.map(o => (
                    <label key={o.valor} className="fm-integ-opcion">
                      <input type="radio" name="permiso" checked={permiso === o.valor} onChange={() => setPermiso(o.valor)} />
                      <span><strong>{PERMISO_LABEL[o.valor]}</strong><br /><span style={{ color: 'var(--text-muted)' }}>{o.texto}</span></span>
                    </label>
                  ))}
                </div>
              </fieldset>
              <p className="text-sm" style={{ color: 'var(--text-muted)' }}>La clave da acceso a tu parte Personal y al Hogar si lo tienes. En el Hogar solo podrá añadir, cambiar o borrar si tu usuario es editor o administrador.</p>
              <FormError>{error}</FormError>
            </form>
          )}
        </Modal>
      )}

      {desconectar && (
        <Modal title="Desconectar aplicación" onClose={() => setDesconectar(null)}
          footer={<>
            <Button variant="ghost" onClick={() => setDesconectar(null)}>Cancelar</Button>
            <Button variant="danger" onClick={confirmarDesconectar}>Desconectar</Button>
          </>}>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            «{desconectar.nombre}» perderá el acceso al momento. Para volver a usarla tendrás que conectarla otra vez desde la aplicación.
          </p>
        </Modal>
      )}

      {revocar && (
        <Modal title="Revocar clave" onClose={() => setRevocar(null)}
          footer={<>
            <Button variant="ghost" onClick={() => setRevocar(null)}>Cancelar</Button>
            <Button variant="danger" onClick={confirmarRevocar}>Revocar</Button>
          </>}>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            «{revocar.nombre}» dejará de funcionar al momento y la aplicación que la use perderá el acceso. No se puede deshacer.
          </p>
        </Modal>
      )}
    </>
  );
}
