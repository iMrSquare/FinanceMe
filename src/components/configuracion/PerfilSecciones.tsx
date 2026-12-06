'use client';
import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type { SessionUser } from '@/lib/auth';
import { useTutorial } from '@/components/TutorialProvider';
import { HelpIcon, LockIcon } from '@/components/icons';
import AppearanceCard from '@/components/AppearanceCard';
import PasswordForm from '@/components/PasswordForm';
import Button from '@/components/ui/Button';
import SettingsCard, { FormError } from '@/components/ui/SettingsCard';
import { useToast } from '@/components/ui/Feedback';
import CopiaDatos from './CopiaDatos';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrador',
  editor: 'Editor',
  visor: 'Visor',
};

interface Props {
  session: SessionUser;
  hogarDisponible: boolean;
  /** En Importar y exportar, también la copia de Hogar (solo administradores) */
  copiaHogar: boolean;
  seccion: 'perfil' | 'cuenta' | 'apariencia' | 'datos';
}

/** Pestañas de Configuración que son de cada usuario: perfil, cuenta, apariencia e importar/exportar */
export default function PerfilSecciones({ session, hogarDisponible, copiaHogar, seccion }: Props) {
  const router = useRouter();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const tutorial = useTutorial();

  const [nombre, setNombre] = useState(session.nombre);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(session.avatarUrl);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);

  const [profileErr, setProfileErr] = useState('');
  const [saving, setSaving] = useState(false);

  function handleAvatarChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  }

  async function handleDeleteAvatar() {
    setProfileErr('');
    const res = await fetch('/api/auth/upload-avatar', { method: 'DELETE' });
    if (!res.ok) { setProfileErr((await res.json()).error); return; }
    setAvatarPreview(null);
    setAvatarFile(null);
    toast('Foto de perfil eliminada');
    router.refresh();
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileErr('');
    setSaving(true);
    try {
      if (avatarFile) {
        const fd = new FormData();
        fd.append('avatar', avatarFile);
        const res = await fetch('/api/auth/upload-avatar', { method: 'POST', body: fd });
        if (!res.ok) { setProfileErr((await res.json()).error); return; }
      }
      const res = await fetch('/api/auth/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre }),
      });
      if (!res.ok) { setProfileErr((await res.json()).error); return; }
      toast('Perfil guardado');
      setAvatarFile(null);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  const iniciales = nombre.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className="max-w-3xl space-y-5">
      {seccion === 'perfil' && (
          <SettingsCard title="Datos personales">
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <div className="flex items-center gap-4">
                {avatarPreview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={avatarPreview} alt="" width={72} height={72} className="w-[72px] h-[72px] rounded-full object-cover shrink-0" />
                ) : (
                  <div className="w-[72px] h-[72px] rounded-full bg-accent-mode text-on-accent grid place-items-center text-2xl font-semibold shrink-0" aria-hidden="true">
                    {iniciales}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="font-semibold truncate" style={{ color: 'var(--text-primary)' }}>{session.nombre}</p>
                  <p className="text-sm truncate" style={{ color: 'var(--text-muted)' }}>@{session.username} · {ROLE_LABELS[session.role]}</p>
                  <div className="flex flex-wrap gap-1 mt-2">
                    <Button size="sm" onClick={() => fileRef.current?.click()}>{avatarPreview ? 'Cambiar foto' : 'Subir foto'}</Button>
                    {avatarPreview && !avatarFile && <Button size="sm" variant="ghost" onClick={handleDeleteAvatar}>Quitar</Button>}
                  </div>
                  <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} aria-label="Foto de perfil" />
                </div>
              </div>

              <div>
                <label htmlFor="perfil-nombre" className="fm-label">Nombre completo</label>
                <input id="perfil-nombre" value={nombre} onChange={e => setNombre(e.target.value)} required autoComplete="name" className="fm-input" />
              </div>
              <div>
                <label htmlFor="perfil-usuario" className="fm-label">Usuario</label>
                <input id="perfil-usuario" value={session.username} disabled className="fm-input opacity-60 cursor-not-allowed" />
              </div>

              <FormError>{profileErr}</FormError>

              <Button type="submit" variant="primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar cambios'}</Button>
            </form>
          </SettingsCard>
      )}

      {seccion === 'cuenta' && (
        <>
          <SettingsCard title="Contraseña" description="Usa al menos 8 caracteres con mayúsculas, minúsculas, números y un símbolo." icon={<LockIcon />}>
            <PasswordForm onSuccess={() => toast('Contraseña cambiada')} />
          </SettingsCard>
          <SettingsCard title="Tutorial" description="Vuelve a ver la guía de bienvenida con el flujo de trabajo recomendado."
            icon={<HelpIcon />} actions={<Button size="sm" onClick={() => tutorial.open()}>Ver tutorial</Button>} />
        </>
      )}

      {seccion === 'apariencia' && <AppearanceCard session={session} hogarDisponible={hogarDisponible} />}

      {seccion === 'datos' && (
        <>
          <CopiaDatos ambito="personal" />
          {copiaHogar && <CopiaDatos ambito="hogar" />}
        </>
      )}
    </div>
  );
}
