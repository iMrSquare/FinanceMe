'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { SessionUser } from '@/lib/auth-edge';
import Modal from './ui/Modal';
import Button from './ui/Button';
import { CalendarIcon, GridIcon, ModulesIcon, BellIcon, BankIcon, SettingsIcon, RepeatIcon, PiggyIcon, ReceiptIcon } from './icons';
import { useAppearance, ThemePicker, ColorModePicker, ModoInicioPicker } from './AppearanceControls';

interface Props {
  session: SessionUser;
  hogarDisponible: boolean;
  onClose: () => void;
}

/* ── Pasos de configuración ─────────────────────────────────────────────── */

function PasoBienvenida({ nombre }: { nombre: string }) {
  return (
    <div className="text-center py-2">
      {/* El icono de la aplicación (el del favicon), igual en Personal y en Hogar */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icon-192.png" alt="" width={72} height={72} className="w-[72px] h-[72px] mx-auto" />
      <p className="text-[15px] mt-4 leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        Hola, {nombre.split(' ')[0]}. FinanceMe te ayuda a ver en qué se va tu dinero cada mes y cuánto ahorras.
      </p>
      <p className="text-sm mt-4 leading-relaxed" style={{ color: 'var(--text-muted)' }}>
        Tiene dos espacios: <strong className="font-semibold">Personal</strong>, solo tuyo, y <strong className="font-semibold">Hogar</strong>, compartido para los gastos de casa.
        Cambias entre ellos en el menú. Son dos minutos y puedes saltarlo cuando quieras.
      </p>
    </div>
  );
}

function PasoAvatar({ session }: { session: SessionUser }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState<string | null>(session.avatarUrl);
  const [estado, setEstado] = useState<'' | 'subiendo' | 'ok'>('');
  const [error, setError] = useState('');
  const iniciales = session.nombre.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();

  async function subir(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError('');
    setEstado('subiendo');
    setUrl(URL.createObjectURL(file));
    const fd = new FormData();
    fd.append('avatar', file);
    const res = await fetch('/api/auth/upload-avatar', { method: 'POST', body: fd }).catch(() => null);
    if (!res?.ok) {
      setError((await res?.json().catch(() => null))?.error ?? 'No se pudo subir la foto. Prueba con una imagen JPG o PNG más pequeña.');
      setUrl(session.avatarUrl);
      setEstado('');
      return;
    }
    setEstado('ok');
    router.refresh();
  }

  async function quitar() {
    setError('');
    const res = await fetch('/api/auth/upload-avatar', { method: 'DELETE' }).catch(() => null);
    if (!res?.ok) { setError('No se pudo quitar la foto'); return; }
    setUrl(null);
    setEstado('');
    router.refresh();
  }

  return (
    <div className="flex flex-col items-center text-center py-2">
      <p className="text-sm mb-5" style={{ color: 'var(--text-secondary)' }}>
        Aparece en el menú y distingue a cada persona en el Hogar.
      </p>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="Tu foto de perfil" width={112} height={112} className="w-28 h-28 rounded-full object-cover" />
      ) : (
        <div className="w-28 h-28 rounded-full bg-accent-mode text-on-accent grid place-items-center text-4xl font-semibold" aria-hidden="true">{iniciales}</div>
      )}
      <div className="flex flex-wrap justify-center gap-2 mt-5">
        <Button variant={url ? 'secondary' : 'primary'} onClick={() => fileRef.current?.click()} disabled={estado === 'subiendo'}>
          {estado === 'subiendo' ? 'Subiendo…' : url ? 'Cambiar foto' : 'Elegir foto'}
        </Button>
        {url && estado !== 'subiendo' && <Button variant="ghost" onClick={quitar}>Quitar</Button>}
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={subir} aria-label="Foto de perfil" />
      <p className="text-[13px] mt-3 min-h-5" role="status" style={{ color: error ? 'var(--money-out)' : 'var(--text-muted)' }}>
        {error || (estado === 'ok' ? 'Foto guardada.' : 'Opcional: también en Configuración › Perfil.')}
      </p>
    </div>
  );
}

function PasoApariencia({ session, hogarDisponible }: { session: SessionUser; hogarDisponible: boolean }) {
  const a = useAppearance(session);
  return (
    <div className="space-y-5">
      <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Se aplica al momento. Puedes cambiarlo en Configuración › Tema.</p>
      <div>
        <p id="tut-tema" className="fm-label">Tema</p>
        <ThemePicker a={a} labelId="tut-tema" />
      </div>
      <fieldset>
        <legend className="fm-label">Modo</legend>
        <ColorModePicker a={a} />
      </fieldset>
      <fieldset>
        <legend className="fm-label">Al iniciar sesión, abrir</legend>
        <ModoInicioPicker a={a} hogarDisponible={hogarDisponible} />
      </fieldset>
      {a.saveErr && <p role="alert" className="text-sm text-money-out font-medium">{a.saveErr}</p>}
    </div>
  );
}

/* ── Pasos de explicación ───────────────────────────────────────────────── */

function PasoParte({ icon, donde, children }: { icon: ReactNode; donde: string; children: ReactNode }) {
  return (
    <div className="py-1">
      <div className="flex items-center gap-3 mb-4">
        <span className="fm-caticon !w-12 !h-12 [&>svg]:!w-6 [&>svg]:!h-6" style={{ ['--fm-c' as string]: 'var(--accent-mode)' }} aria-hidden="true">{icon}</span>
        <p className="text-[13px]" style={{ color: 'var(--text-muted)' }}>{donde}</p>
      </div>
      <div className="space-y-3 text-[15px] leading-relaxed [&_strong]:font-semibold [&_strong]:text-[var(--text-primary)]" style={{ color: 'var(--text-secondary)' }}>
        {children}
      </div>
    </div>
  );
}

/** Lista corta de secciones con su icono */
function PasoLista({ items }: { items: { icon: ReactNode; nombre: string; texto: string }[] }) {
  return (
    <ul className="space-y-3 py-1">
      {items.map(it => (
        <li key={it.nombre} className="flex items-start gap-3">
          <span className="fm-caticon shrink-0" style={{ ['--fm-c' as string]: 'var(--accent-mode)' }} aria-hidden="true">{it.icon}</span>
          <p className="text-[15px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>{it.nombre}</strong>: {it.texto}
          </p>
        </li>
      ))}
    </ul>
  );
}

interface Paso { titulo: string; contenido: ReactNode }

export default function WelcomeTutorialModal({ session, hogarDisponible, onClose }: Props) {
  const router = useRouter();
  const [i, setI] = useState(0);
  const cuerpoRef = useRef<HTMLDivElement>(null);
  const primeraVez = useRef(true);

  const pasos: Paso[] = [
    { titulo: 'Te damos la bienvenida a FinanceMe', contenido: <PasoBienvenida nombre={session.nombre} /> },
    { titulo: 'Tu foto de perfil', contenido: <PasoAvatar session={session} /> },
    { titulo: 'Elige cómo se ve', contenido: <PasoApariencia session={session} hogarDisponible={hogarDisponible} /> },
    {
      titulo: 'Prepara la base',
      contenido: (
        <PasoParte icon={<BankIcon />} donde="Ajustes › Cuentas y Categorías · Módulos · Menú › Previsto">
          <p><strong>Cuentas</strong>: tus bancos, con su saldo; la principal es donde cobras. Pasar dinero de una a otra es una transferencia, no un gasto. <strong>Categorías</strong>: en qué gastas (súper, coche, ocio…).</p>
          <p><strong>Recurrentes</strong> y <strong>Ahorro</strong>: los pagos que se repiten y tu dinero apartado.</p>
          <p><strong>Previsto</strong>: lo que entra y sale cada mes sin falta. Se rellena en buena parte con tus recurrentes y tu ahorro.</p>
        </PasoParte>
      ),
    },
    {
      titulo: 'El Mes',
      contenido: (
        <PasoParte icon={<CalendarIcon />} donde="Menú › Mes">
          <p>Cada mes empieza con tu Previsto ya apuntado. Lo demás lo añades a mano o, más fácil, <strong>importando el extracto del banco</strong> desde cada cuenta: lo reparte en su mes y recuerda cómo clasificaste cada movimiento.</p>
          <p>Lo que apartas va a tus <strong>cuentas de ahorro</strong>: el ahorro no cuenta como gasto.</p>
        </PasoParte>
      ),
    },
    {
      titulo: 'Y además',
      contenido: (
        <PasoLista items={[
          { icon: <ModulesIcon />, nombre: 'Módulos', texto: 'Presupuesto por categoría, Ahorro, Recurrentes y, en Hogar, Suministros.' },
          { icon: <GridIcon />, nombre: 'Resumen y Estadísticas', texto: 'cómo va el mes y en qué gastas más.' },
          { icon: <BellIcon />, nombre: 'Avisos', texto: 'los próximos pagos, con notificaciones si las activas.' },
          { icon: <SettingsIcon />, nombre: 'Integraciones', texto: 'conecta Claude u otra IA para preguntarle o que apunte por ti.' },
        ]} />
      ),
    },
    {
      titulo: 'Por dónde empezar',
      contenido: (
        <div className="py-1">
          <p className="text-[15px] leading-relaxed mb-4" style={{ color: 'var(--text-secondary)' }}>
            Sigue este orden: cada paso aprovecha el anterior.
          </p>
          <ol className="space-y-3">
            {[
              { icon: <BankIcon />, nombre: 'Cuentas y categorías', texto: 'tus bancos con su saldo de hoy y en qué gastas.' },
              { icon: <RepeatIcon />, nombre: 'Recurrentes', texto: 'suscripciones, seguros, préstamos…' },
              { icon: <PiggyIcon />, nombre: 'Ahorro', texto: 'con lo que ya tienes ahorrado.' },
              { icon: <ReceiptIcon />, nombre: 'Previsto', texto: 'ya casi hecho; añade tu nómina y tus gastos fijos.' },
              { icon: <CalendarIcon />, nombre: 'Mes', texto: 'créalo con el Previsto e importa tus extractos.' },
            ].map((it, n) => (
              <li key={it.nombre} className="flex items-center gap-3">
                <span className="fm-caticon shrink-0" style={{ ['--fm-c' as string]: 'var(--text-primary)' }} aria-hidden="true">{it.icon}</span>
                <p className="text-[15px] leading-snug" style={{ color: 'var(--text-secondary)' }}>
                  <strong className="font-semibold" style={{ color: 'var(--text-primary)' }}>{n + 1}. {it.nombre}</strong>: {it.texto}
                </p>
              </li>
            ))}
          </ol>
          <p className="text-[13px] mt-4" style={{ color: 'var(--text-muted)' }}>Tienes esta guía y mucho más en Ayuda › Por dónde empezar.</p>
        </div>
      ),
    },
  ];

  const ultimo = i === pasos.length - 1;

  // Al cambiar de paso, el foco va al contenido para que el lector de pantalla lo anuncie
  useEffect(() => {
    if (primeraVez.current) { primeraVez.current = false; return; }
    cuerpoRef.current?.focus();
  }, [i]);

  function empezar() {
    onClose();
    router.push('/personal/cuentas');
  }

  return (
    <Modal title={pasos[i].titulo} onClose={onClose} width="560px" className="fm-neutro"
      footer={
        <>
          {i > 0 && <Button onClick={() => setI(i - 1)}>Atrás</Button>}
          {ultimo
            ? <Button variant="primary" onClick={empezar}>Ir a Cuentas</Button>
            : <Button variant="primary" onClick={() => setI(i + 1)}>{i === 0 ? 'Empezar' : 'Siguiente'}</Button>}
        </>
      }>
      <div className="flex items-center gap-3 -mt-1 mb-5">
        <div className="flex-1 flex gap-1" aria-hidden="true">
          {pasos.map((_, n) => (
            <span key={n} className="h-1 flex-1 rounded-full transition-colors" style={{ background: n <= i ? 'var(--accent-mode)' : 'var(--divider)' }} />
          ))}
        </div>
        <span className="text-[13px] tabular-nums shrink-0" style={{ color: 'var(--text-muted)' }}>{i + 1} de {pasos.length}</span>
        {!ultimo && (
          <button type="button" onClick={onClose} className="text-[13px] font-medium shrink-0 min-h-8 px-1 hover:underline cursor-pointer" style={{ color: 'var(--text-secondary)' }}>
            Saltar
          </button>
        )}
      </div>
      <div ref={cuerpoRef} tabIndex={-1} className="outline-none min-h-[260px]">
        {pasos[i].contenido}
      </div>
    </Modal>
  );
}
