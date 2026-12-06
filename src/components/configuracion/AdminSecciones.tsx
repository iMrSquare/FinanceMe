'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { PublicUser } from '@/lib/db';
import { validateUsername, validatePassword } from '@/lib/validation';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import Image from 'next/image';
import { PasswordChecklist, borde } from '@/components/PasswordForm';
import Button, { IconButton } from '@/components/ui/Button';
import Modal from '@/components/ui/Modal';
import SettingsCard, { FormError } from '@/components/ui/SettingsCard';
import { useToast } from '@/components/ui/Feedback';
import { ShieldIcon, TrashIcon } from '@/components/icons';
import Switch from '@/components/ui/Switch';
import UpdatesCard from '@/components/UpdatesCard';
import type { UpdateInfo } from '@/lib/updates';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  editor: 'Editor',
  visor: 'Visor',
};

const Ico = ({ d }: { d: React.ReactNode }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);

const ROLE_DESC: Record<string, { resumen: string; puede: string[]; icono: React.ReactNode }> = {
  admin: {
    resumen: 'Control total de la aplicación.',
    puede: ['Todo lo que hace un editor', 'Crear y eliminar usuarios, cambiar roles y contraseñas', 'Activar Hogar y hacer o restaurar sus copias de seguridad'],
    icono: <Ico d={<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>} />,
  },
  editor: {
    resumen: 'Lleva las cuentas de Hogar.',
    puede: ['Ver y modificar todo Hogar: meses, presupuesto, módulos y categorías', 'No entra en Configuración'],
    icono: <Ico d={<><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></>} />,
  },
  visor: {
    resumen: 'Consulta Hogar sin cambiar nada.',
    puede: ['Ver meses, presupuesto, módulos y estadísticas de Hogar', 'No puede crear, editar ni borrar datos de Hogar'],
    icono: <Ico d={<><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></>} />,
  },
};

const UsersIcon = () => <Ico d={<><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></>} />;
const KeyIcon = () => <Ico d={<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/>} />;
const PlusIcon = () => <Ico d={<><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></>} />;

interface Props {
  users: PublicUser[];
  currentUserId: number;
  updates: UpdateInfo;
  seccion: 'usuarios' | 'actualizaciones';
}

/** Pestañas de Configuración solo para administradores: usuarios y actualizaciones */
export default function AdminSecciones({ users: initialUsers, currentUserId, updates, seccion }: Props) {
  const router = useRouter();
  const toast = useToast();
  const [users, setUsers] = useState(initialUsers);
  const [showForm, setShowForm] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [confirmState, setConfirmState] = useState<{ msg: string; detail?: string; label?: string; fn: () => Promise<void> } | null>(null);
  const [changingRole, setChangingRole] = useState<number | null>(null);
  const [resetTarget, setResetTarget] = useState<PublicUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetErr, setResetErr] = useState('');
  const [dosPasosId, setDosPasosId] = useState<number | null>(null);
  const [guardandoDosPasos, setGuardandoDosPasos] = useState(false);
  const dosPasosTarget = users.find(u => u.id === dosPasosId) ?? null;

  const [nombre, setNombre] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'editor' | 'visor'>('visor');
  const [creating, setCreating] = useState(false);
  const [createErr, setCreateErr] = useState('');

  const usernameErr = username ? validateUsername(username) : null;
  const passwordErr = password ? validatePassword(password) : null;

  const resetPasswordErr = resetPassword ? validatePassword(resetPassword) : null;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setCreateErr('');
    if (usernameErr || passwordErr) return;
    setCreating(true);
    try {
      const res = await fetch('/api/users', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre, username, password, role }),
      });
      const data = await res.json();
      if (!res.ok) { setCreateErr(data.error); return; }
      toast(`Usuario ${username} creado`);
      setShowForm(false);
      setNombre(''); setUsername(''); setPassword(''); setRole('visor');
      router.refresh();
      const usersRes = await fetch('/api/users');
      setUsers(await usersRes.json());
    } finally {
      setCreating(false);
    }
  }

  async function handleDelete(id: number) {
    setError('');
    setDeleting(id);
    try {
      const res = await fetch('/api/users', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error); return; }
      setUsers(u => u.filter(u => u.id !== id));
      toast('Usuario eliminado');
    } finally {
      setDeleting(null);
    }
  }

  async function handleRoleChange(id: number, role: 'admin' | 'editor' | 'visor') {
    setError('');
    setChangingRole(id);
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, role }),
      });
      const data = await res.json();
      if (!res.ok) { setError(data.error); return; }
      setUsers(u => u.map(x => x.id === id ? { ...x, role } : x));
      toast(`Rol cambiado a ${ROLE_LABELS[role]}`);
    } finally {
      setChangingRole(null);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetErr('');
    const err = validatePassword(resetPassword);
    if (err) { setResetErr(err); return; }
    setResetting(true);
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: resetTarget.id, password: resetPassword }),
      });
      const data = await res.json();
      if (!res.ok) { setResetErr(data.error); return; }
      toast(`Contraseña de ${resetTarget.nombre} restablecida`);
      setResetTarget(null);
      setResetPassword('');
    } finally {
      setResetting(false);
    }
  }

  /** Obliga o deja opcional el 2FA de un usuario, o se lo quita */
  async function cambiarDosPasos(u: PublicUser, cambio: { totpRequired?: boolean; quitarTotp?: true }) {
    setGuardandoDosPasos(true);
    try {
      const res = await fetch('/api/users', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: u.id, ...cambio }),
      });
      const data = await res.json();
      if (!res.ok) { toast(data.error ?? 'No se pudo guardar', 'error'); return; }
      setUsers(list => list.map(x => x.id !== u.id ? x : {
        ...x,
        ...(cambio.totpRequired !== undefined ? { totp_required: cambio.totpRequired ? 1 : 0 } : {}),
        ...(cambio.quitarTotp ? { totp_enabled: 0 } : {}),
      }));
      toast(cambio.quitarTotp ? `Verificación en dos pasos quitada a ${u.nombre}`
        : cambio.totpRequired ? `${u.nombre} tendrá que usar la verificación en dos pasos` : `La verificación en dos pasos es opcional para ${u.nombre}`);
    } finally {
      setGuardandoDosPasos(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-5">
      {seccion === 'usuarios' && (
      <SettingsCard title="Usuarios" icon={<UsersIcon />} description={`${users.length} ${users.length === 1 ? 'usuario' : 'usuarios'} con acceso a la aplicación.`}
        actions={<Button variant="primary" size="sm" icon={<PlusIcon />} compactOnMobile onClick={() => { setShowForm(true); setCreateErr(''); }}>Nuevo usuario</Button>}>
        {error && <div className="mb-3"><FormError>{error}</FormError></div>}
        <ul className="fm-card overflow-hidden">
          {users.map(u => (
            <li key={u.id} className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2.5 px-3 sm:px-4 py-3 border-b last:border-b-0" style={{ borderColor: 'var(--divider)' }}>
              {u.avatar_url ? (
                <Image src={u.avatar_url} alt="" width={40} height={40} className="w-10 h-10 rounded-full object-cover shrink-0" />
              ) : (
                <div className="w-10 h-10 rounded-full bg-accent-mode text-on-accent grid place-items-center font-semibold text-sm shrink-0" aria-hidden="true">
                  {u.nombre.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate" style={{ color: 'var(--text-primary)' }}>
                  {u.nombre}{u.id === currentUserId && <span className="font-normal" style={{ color: 'var(--text-muted)' }}> (tú)</span>}
                </p>
                <p className="text-[13px] truncate" style={{ color: 'var(--text-muted)' }}>
                  @{u.username}
                  {u.totp_enabled ? <span className="fm-2fa-estado fm-2fa-on ml-2 !min-h-[18px] !text-[11px]">2FA</span>
                    : u.totp_required ? <span className="fm-2fa-estado ml-2 !min-h-[18px] !text-[11px]">2FA pendiente</span> : null}
                </p>
              </div>
              {/* En móvil el rol baja a su propia línea, a todo el ancho */}
              <div className="order-last sm:order-none basis-full sm:basis-auto flex items-center gap-2 sm:block pl-[52px] sm:pl-0">
                <span className="text-[13px] sm:hidden" style={{ color: 'var(--text-muted)' }} aria-hidden="true">Rol</span>
                <select
                  aria-label={`Rol de ${u.nombre}`}
                  value={u.role}
                  onChange={e => {
                    const newRole = e.target.value as 'admin' | 'editor' | 'visor';
                    if (u.id === currentUserId && newRole !== 'admin') {
                      setConfirmState({ msg: '¿Quitarte el rol de administrador?', detail: 'Perderás el acceso a Configuración hasta que otro administrador te lo devuelva.', label: 'Quitar rol', fn: async () => handleRoleChange(u.id, newRole) });
                    } else {
                      handleRoleChange(u.id, newRole);
                    }
                  }}
                  disabled={changingRole === u.id}
                  className="fm-input flex-1 sm:!w-auto !min-h-10 !py-1 !text-sm cursor-pointer disabled:opacity-50"
                >
                  <option value="admin">{ROLE_LABELS.admin}</option>
                  <option value="editor">{ROLE_LABELS.editor}</option>
                  <option value="visor">{ROLE_LABELS.visor}</option>
                </select>
              </div>
              <div className="flex shrink-0">
                <IconButton label={`Verificación en dos pasos de ${u.nombre}`} onClick={() => setDosPasosId(u.id)}>
                  <ShieldIcon />
                </IconButton>
                <IconButton label={`Restablecer contraseña de ${u.nombre}`} onClick={() => { setResetTarget(u); setResetPassword(''); setResetErr(''); }}>
                  <KeyIcon />
                </IconButton>
                {u.id !== currentUserId && (
                  <IconButton label={`Eliminar a ${u.nombre}`} disabled={deleting === u.id} className="hover:!text-money-out"
                    onClick={() => setConfirmState({ msg: `¿Eliminar a ${u.nombre}?`, fn: async () => handleDelete(u.id) })}>
                    <TrashIcon />
                  </IconButton>
                )}
              </div>
            </li>
          ))}
        </ul>

        <h3 className="text-[15px] font-semibold mt-6 mb-1" style={{ color: 'var(--text-primary)' }}>Qué puede hacer cada rol</h3>
        <p className="text-[13px] mb-3" style={{ color: 'var(--text-muted)' }}>
          Los roles solo afectan a Hogar. Cada usuario tiene su propio espacio Personal, privado y editable, sea cual sea su rol.
        </p>
        <ul className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {(['admin', 'editor', 'visor'] as const).map(r => (
            <li key={r} className="rounded-[var(--radius-control)] border p-3.5" style={{ borderColor: 'var(--btn-border)' }}>
              <div className="flex items-center gap-2.5 mb-2">
                <span className="fm-caticon" style={{ ['--fm-c' as string]: 'var(--accent-mode)' }} aria-hidden="true">{ROLE_DESC[r].icono}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{ROLE_LABELS[r]}</span>
                  <span className="block text-[13px]" style={{ color: 'var(--text-secondary)' }}>{ROLE_DESC[r].resumen}</span>
                </span>
              </div>
              <ul className="space-y-1 text-[13px]" style={{ color: 'var(--text-muted)' }}>
                {ROLE_DESC[r].puede.map(t => (
                  <li key={t} className="flex gap-2"><span aria-hidden="true" className="mt-[7px] w-1 h-1 rounded-full shrink-0" style={{ background: 'currentColor' }} />{t}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </SettingsCard>
      )}

      {seccion === 'actualizaciones' && <UpdatesCard initial={updates} />}

      {showForm && (
        <Modal title="Nuevo usuario" onClose={() => setShowForm(false)}>
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <label htmlFor="nu-nombre" className="fm-label">Nombre completo</label>
              <input id="nu-nombre" value={nombre} onChange={e => setNombre(e.target.value)} required className="fm-input" />
            </div>
            <div>
              <label htmlFor="nu-usuario" className="fm-label">Usuario</label>
              <input id="nu-usuario" value={username} autoCapitalize="none" autoComplete="off" aria-describedby="nu-usuario-help"
                onChange={e => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
                required className="fm-input" style={borde(username ? (usernameErr ? 'error' : 'ok') : null)} />
              <p id="nu-usuario-help" className="text-[13px] mt-1" style={{ color: usernameErr ? 'var(--money-out)' : 'var(--text-muted)' }}>
                {usernameErr ?? 'Solo minúsculas, números y guion bajo.'}
              </p>
            </div>
            <div>
              <label htmlFor="nu-pwd" className="fm-label">Contraseña</label>
              <input id="nu-pwd" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} required
                aria-describedby="nu-pwd-reqs" className="fm-input" style={borde(password ? (passwordErr ? 'error' : 'ok') : null)} />
              <PasswordChecklist id="nu-pwd-reqs" value={password} />
            </div>
            <div>
              <label htmlFor="nu-rol" className="fm-label">Rol</label>
              <select id="nu-rol" value={role} onChange={e => setRole(e.target.value as 'admin' | 'editor' | 'visor')} className="fm-input">
                <option value="admin">Administrador</option>
                <option value="editor">Editor</option>
                <option value="visor">Visor</option>
              </select>
              <p className="text-[13px] mt-1" style={{ color: 'var(--text-muted)' }}>{ROLE_DESC[role].resumen} {ROLE_DESC[role].puede.join('. ')}.</p>
            </div>
            <FormError>{createErr}</FormError>
            <div className="flex gap-2 pt-1 [&>*]:flex-1 sm:justify-end sm:[&>*]:flex-none">
              <Button onClick={() => setShowForm(false)}>Cancelar</Button>
              <Button type="submit" variant="primary" disabled={creating || !!usernameErr || !!passwordErr || !nombre || !username || !password}>
                {creating ? 'Creando…' : 'Crear usuario'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {resetTarget && (
        <Modal title="Restablecer contraseña" onClose={() => setResetTarget(null)}>
          <p className="text-sm mb-4" style={{ color: 'var(--text-secondary)' }}>
            Nueva contraseña para <strong className="font-semibold">{resetTarget.nombre}</strong>. Se le pedirá cambiarla al iniciar sesión.
          </p>
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div>
              <label htmlFor="rs-pwd" className="fm-label">Nueva contraseña</label>
              <input id="rs-pwd" type="password" autoComplete="new-password" value={resetPassword} onChange={e => setResetPassword(e.target.value)} required
                aria-describedby="rs-pwd-reqs" className="fm-input" style={borde(resetPassword ? (resetPasswordErr ? 'error' : 'ok') : null)} />
              <PasswordChecklist id="rs-pwd-reqs" value={resetPassword} />
            </div>
            <FormError>{resetErr}</FormError>
            <div className="flex gap-2 pt-1 [&>*]:flex-1 sm:justify-end sm:[&>*]:flex-none">
              <Button onClick={() => setResetTarget(null)}>Cancelar</Button>
              <Button type="submit" variant="primary" disabled={resetting || !!resetPasswordErr || !resetPassword}>
                {resetting ? 'Guardando…' : 'Restablecer'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {dosPasosTarget && (
        <Modal title="Verificación en dos pasos" onClose={() => setDosPasosId(null)} width="480px"
          footer={<Button onClick={() => setDosPasosId(null)}>Cerrar</Button>}>
          <div className="space-y-5">
            <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
              <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>{dosPasosTarget.nombre}</strong>{' '}
              {dosPasosTarget.totp_enabled ? 'la tiene activada.' : 'no la tiene activada.'}
            </p>
            <Switch checked={!!dosPasosTarget.totp_required} disabled={guardandoDosPasos}
              onChange={v => cambiarDosPasos(dosPasosTarget, { totpRequired: v })}
              label="Obligar a usarla"
              description={dosPasosTarget.totp_enabled
                ? 'No podrá desactivarla desde su cuenta.'
                : 'La próxima vez que entre tendrá que configurarla antes de seguir.'} />
            {!!dosPasosTarget.totp_enabled && (
              <div className="pt-4 border-t" style={{ borderColor: 'var(--divider)' }}>
                <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>¿Ha perdido el móvil y sus códigos?</p>
                <p className="text-[13px] mt-0.5 mb-3" style={{ color: 'var(--text-muted)' }}>
                  Quítale la verificación para que pueda entrar solo con su contraseña{dosPasosTarget.totp_required ? ' y vuelva a configurarla' : ''}.
                </p>
                <Button size="sm" variant="danger" disabled={guardandoDosPasos}
                  onClick={() => setConfirmState({
                    msg: `¿Quitar la verificación en dos pasos a ${dosPasosTarget.nombre}?`,
                    detail: 'Su aplicación de autenticación y sus códigos de recuperación dejarán de valer.',
                    label: 'Quitar',
                    fn: async () => cambiarDosPasos(dosPasosTarget, { quitarTotp: true }),
                  })}>
                  Quitar la verificación
                </Button>
              </div>
            )}
          </div>
        </Modal>
      )}

      {confirmState && (
        <ConfirmDialog
          message={confirmState.msg}
          detail={confirmState.detail}
          confirmLabel={confirmState.label}
          onConfirm={async () => { await confirmState.fn(); setConfirmState(null); }}
          onCancel={() => setConfirmState(null)}
        />
      )}
    </div>
  );
}
