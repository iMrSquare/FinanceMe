'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, useEffect, useRef } from 'react';
import { CalendarIcon, GridIcon, ReceiptIcon, ModulesIcon, BellIcon, PiggyIcon, RepeatIcon, ClipboardIcon, HelpIcon, LockIcon } from './icons';
import BuscadorNav, { type Destino } from './BuscadorNav';
import { formatEUR } from '@/lib/format';
import { SECCIONES_CONFIG } from '@/lib/configuracion';
import { pedirCierreMes, EVENTO_ACTUALIZAR_MENU } from './mes/CierreMes';
import type { SessionUser } from '@/lib/auth';
import Logo from './Logo';
import { APP_VERSION } from '@/lib/constants';
import { useVersionNotification } from './VersionProvider';
import Button from './ui/Button';
import Modal from './ui/Modal';
import { disablePushOnLogout } from '@/lib/pushClient';

function PanelIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" />
      <path d={collapsed ? 'm13 10 2 2-2 2' : 'm15 10-2 2 2 2'} />
    </svg>
  );
}

function SettingsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3"/>
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/>
    </svg>
  );
}

function StatsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>
    </svg>
  );
}

function TagsIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.6 2.6A2 2 0 0 0 11.2 2H4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 .6 1.4l8.7 8.7a2.4 2.4 0 0 0 3.4 0l6.6-6.6a2.4 2.4 0 0 0 0-3.4z"/><circle cx="7.5" cy="7.5" r=".5"/>
    </svg>
  );
}

function SearchIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>
    </svg>
  );
}

function DotsIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>
    </svg>
  );
}

interface NavItem { href: string; label: string; icon: React.ReactElement; }

/** Contadores del menú de escritorio (GET /api/sidebar) */
interface Contadores { avisos: number; diasAviso: number; cierre: { mes: number; anio: number; queda: number } | null }
interface SideItem extends NavItem { badge?: number; badgeTitle?: string; alerta?: boolean; /** Punto de aviso sin número (p. ej. versión nueva) */ punto?: string }

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** Grupos del menú lateral de escritorio */
function gruposEscritorio(base: '/hogar' | '/personal'): { titulo: string | null; items: SideItem[] }[] {
  const ico = 'w-[18px] h-[18px]';
  return [
    { titulo: null, items: [
      { href: base, label: 'Resumen', icon: <GridIcon className={ico} /> },
      { href: `${base}/mes`, label: 'Mes', icon: <CalendarIcon className={ico} /> },
      { href: `${base}/presupuesto`, label: 'Presupuesto', icon: <ReceiptIcon className={ico} /> },
    ] },
    { titulo: 'Módulos', items: [
      ...(base === '/hogar' ? [{ href: '/hogar/modulos/registros', label: 'Registros', icon: <ClipboardIcon className={ico} /> }] : []),
      { href: `${base}/modulos/huchas`, label: 'Huchas', icon: <PiggyIcon className={ico} /> },
      { href: `${base}/modulos/recurrentes`, label: 'Recurrentes', icon: <RepeatIcon className={ico} /> },
    ] },
    { titulo: 'Ajustes', items: [
      { href: `${base}/estadisticas`, label: 'Estadísticas', icon: <StatsIcon className={ico} /> },
      { href: `${base}/gestion`, label: 'Categorías y bancos', icon: <TagsIcon className={ico} /> },
    ] },
  ];
}

const iconCls = 'w-[18px] h-[18px]';
const navFor = (base: '/hogar' | '/personal'): NavItem[] => [
  { href: base, label: 'Resumen', icon: <GridIcon className={iconCls} /> },
  { href: `${base}/mes`, label: 'Mes', icon: <CalendarIcon className={iconCls} /> },
  { href: `${base}/presupuesto`, label: 'Presupuesto', icon: <ReceiptIcon className={iconCls} /> },
  { href: `${base}/modulos`, label: 'Módulos', icon: <ModulesIcon className={iconCls} /> },
  { href: `${base}/avisos`, label: 'Avisos', icon: <BellIcon className={iconCls} /> },
];
const NAV_HOGAR = navFor('/hogar');
const NAV_PERSONAL = navFor('/personal');

function withCenterResumen(items: NavItem[]): NavItem[] {
  const idx = items.findIndex(i => i.label === 'Resumen');
  if (idx === -1) return items;
  const resumen = items[idx];
  const rest = items.filter((_, i) => i !== idx);
  const mid = Math.ceil(rest.length / 2);
  return [...rest.slice(0, mid), resumen, ...rest.slice(mid)];
}

interface Props {
  session: SessionUser | null;
  hogarActivated: boolean;
  /** Versión publicada más reciente que la instalada (solo administradores) */
  updateDisponible?: string | null;
}

export default function Sidebar({ session, hogarActivated, updateDisponible }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const { show: hasNewVersion } = useVersionNotification();
  const [collapsed, setCollapsed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [navHidden, setNavHidden] = useState(false);
  const [mode, setMode] = useState<'hogar' | 'personal'>('personal');
  const [showHogarModal, setShowHogarModal] = useState(false);
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const [contadores, setContadores] = useState<Contadores | null>(null);
  const [buscadorOpen, setBuscadorOpen] = useState(false);
  const [recarga, setRecarga] = useState(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const lastScrollRef = useRef(0);

  const hogarBloqueado = !hogarActivated && session?.role !== 'admin';

  /* eslint-disable react-hooks/set-state-in-effect -- sincroniza con localStorage y la ruta actual */
  useEffect(() => {
    if (localStorage.getItem('sidebar') === 'collapsed') setCollapsed(true);
    const saved = localStorage.getItem('app-mode');
    if (saved === 'hogar') setMode('hogar');
  }, []);

  useEffect(() => {
    if (pathname.startsWith('/personal')) {
      setMode('personal');
      localStorage.setItem('app-mode', 'personal');
    } else if (pathname.startsWith('/hogar')) {
      setMode('hogar');
      localStorage.setItem('app-mode', 'hogar');
    }
    setMobileOpen(false);
    setPendingHref(null);
    setNavHidden(false);
    lastScrollRef.current = 0;
  }, [pathname]);
  /* eslint-enable react-hooks/set-state-in-effect */

  // Contadores del menú de escritorio: se piden al cambiar de ámbito o de página
  useEffect(() => {
    if (mode === 'hogar' && hogarBloqueado) return;
    let vivo = true;
    fetch(`/api/sidebar?ambito=${mode}`).then(r => (r.ok ? r.json() : null)).catch(() => null)
      .then(d => { if (vivo) setContadores(d && typeof d === 'object' && 'avisos' in d ? d : null); });
    return () => { vivo = false; };
  }, [mode, pathname, hogarBloqueado, recarga]);

  useEffect(() => {
    const onActualizar = () => setRecarga(n => n + 1);
    window.addEventListener(EVENTO_ACTUALIZAR_MENU, onActualizar);
    return () => window.removeEventListener(EVENTO_ACTUALIZAR_MENU, onActualizar);
  }, []);

  // ⌘K / Ctrl+K abre el buscador de secciones
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setBuscadorOpen(true); }
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  // El acento de botones y navegación sigue al ámbito activo (ver globals.css)
  useEffect(() => {
    document.documentElement.dataset.ambito = mode;
  }, [mode]);

  function toggleMode(next: 'hogar' | 'personal') {
    if (next === 'hogar' && !hogarActivated) {
      setShowHogarModal(true);
      return;
    }
    applyMode(next);
  }

  function handleLogoClick() {
    const next = mode === 'personal' ? 'hogar' : 'personal';
    if (next === 'hogar' && hogarBloqueado) return;
    toggleMode(next);
  }

  function applyMode(next: 'hogar' | 'personal') {
    setMode(next);
    localStorage.setItem('app-mode', next);
    if (next === 'personal' && !pathname.startsWith('/personal')) router.push('/personal');
    if (next === 'hogar' && pathname.startsWith('/personal')) router.push('/hogar');
  }

  async function confirmHogar() {
    const res = await fetch('/api/hogar/activate', { method: 'POST' });
    if (!res.ok) return;
    setShowHogarModal(false);
    setMobileOpen(false);
    applyMode('hogar');
    router.refresh();
  }

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    }
    function handleKey(e: KeyboardEvent) { if (e.key === 'Escape') setMenuOpen(false); }
    if (menuOpen) { document.addEventListener('mousedown', handleClick); document.addEventListener('keydown', handleKey); }
    return () => { document.removeEventListener('mousedown', handleClick); document.removeEventListener('keydown', handleKey); };
  }, [menuOpen]);

  useEffect(() => {
    document.body.style.overflow = mobileOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  // Oculta la barra inferior al bajar y la muestra al subir
  useEffect(() => {
    let el: HTMLElement | null = null;
    let remove: (() => void) | null = null;
    function attach() {
      el = document.querySelector('main');
      if (!el) return false;
      function onScroll() {
        const current = el!.scrollTop;
        const diff = current - lastScrollRef.current;
        if (Math.abs(diff) < 5) return;
        setNavHidden(diff > 0 && current > 60);
        lastScrollRef.current = current;
      }
      el.addEventListener('scroll', onScroll, { passive: true });
      remove = () => el!.removeEventListener('scroll', onScroll);
      return true;
    }
    if (!attach()) {
      const t = setTimeout(attach, 200);
      return () => clearTimeout(t);
    }
    return () => remove?.();
  }, []);

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    localStorage.setItem('sidebar', next ? 'collapsed' : 'expanded');
  }

  async function handleLogout() {
    // Antes de soltar la sesión: si no, este dispositivo seguiría recibiendo los avisos de la cuenta
    await disablePushOnLogout().catch(() => {});
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }

  function isActive(href: string) {
    if (href === '/hogar') return pathname === '/hogar';
    if (href === '/personal') return pathname === '/personal';
    return pathname.startsWith(href);
  }
  const isActiveMobile = (href: string) => (pendingHref ? pendingHref === href : isActive(href));

  const initials = session ? session.nombre.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase() : '??';
  const navItems = mode === 'personal' ? NAV_PERSONAL : NAV_HOGAR;
  const mobileNavItems = withCenterResumen(navItems);
  const cambiarA = mode === 'personal' ? 'Hogar' : 'Personal';
  const modoLabel = mode === 'personal' ? 'Personal' : 'Hogar';
  const modoColor = mode === 'personal' ? 'var(--accent-personal)' : 'var(--accent-hogar)';

  const avatar = (size: number) => session?.avatarUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={session.avatarUrl} alt="" width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />
  ) : (
    <span className="rounded-full grid place-items-center font-semibold text-xs shrink-0" style={{ width: size, height: size, background: 'var(--accent-mode)', color: 'var(--on-accent)' }}>{initials}</span>
  );

  const tabs = () => (
    <div className="fm-tabs" role="group" aria-label="Ámbito">
      <button type="button" className="fm-tab" data-ambito="personal" aria-pressed={mode === 'personal'} onClick={() => { setMobileOpen(false); toggleMode('personal'); }}>
        Personal
      </button>
      <button type="button" className="fm-tab" data-ambito="hogar" aria-pressed={mode === 'hogar'} onClick={() => { setMobileOpen(false); toggleMode('hogar'); }} disabled={hogarBloqueado}
        title={hogarBloqueado ? 'Pendiente de activación por un administrador' : undefined}>
        Hogar
      </button>
    </div>
  );

  const version = (
    <Link href="/changelog" className="flex items-center justify-center gap-1.5 text-xs hover:underline" style={{ color: 'var(--text-muted)' }}>
      {hasNewVersion ? (
        <>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold" style={{ background: 'var(--accent-mode)', color: 'var(--on-accent)' }}>Nuevo</span>
          <span className="font-semibold" style={{ color: 'var(--text-primary)' }}>{APP_VERSION}</span>
        </>
      ) : APP_VERSION}
    </Link>
  );

  const avisoActualizacion = updateDisponible ? (
    <Link href="/ajustes?seccion=actualizaciones" onClick={() => setMobileOpen(false)}
      className="flex items-center justify-center gap-1.5 mt-1.5 text-xs font-medium hover:underline" style={{ color: 'var(--accent-mode)' }}>
      <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--accent-mode)' }} aria-hidden="true" />
      {updateDisponible} disponible
    </Link>
  ) : null;

  const menuLinkCls = 'flex items-center gap-3 px-4 py-3 text-sm font-medium w-full text-left transition-colors hover:bg-[var(--btn-hover)]';

  const grupos = gruposEscritorio(mode === 'personal' ? '/personal' : '/hogar');
  const sideLink = ({ href, label, icon, badge, badgeTitle, alerta, punto }: SideItem) => {
    const conBadge = !!badge && badge > 0;
    return (
      <Link key={href} href={href} className={`fm-side-item ${collapsed ? 'justify-center !px-0 w-12 mx-auto relative' : ''}`}
        aria-current={isActive(href) ? 'page' : undefined} title={collapsed ? label : undefined}
        aria-label={collapsed || conBadge ? `${label}${conBadge ? `, ${badge} ${badgeTitle ?? ''}` : ''}` : undefined}>
        {icon}
        {!collapsed && <span className="flex-1 truncate">{label}</span>}
        {conBadge && (collapsed
          ? <span className={`fm-side-dot ${alerta ? 'fm-badge-alerta' : ''}`} aria-hidden="true" />
          : <span className={`fm-badge ${alerta ? 'fm-badge-alerta' : ''}`} title={`${badge} ${badgeTitle ?? ''}`} aria-hidden="true">{badge}</span>)}
        {punto && !conBadge && <span className={collapsed ? 'fm-side-dot fm-side-dot-accent' : 'fm-side-punto'} title={punto} aria-label={punto} />}
      </Link>
    );
  };

  // Destinos del buscador: las secciones de los dos ámbitos y las generales
  const destinos: Destino[] = [
    ...(['personal', 'hogar'] as const).filter(m => m === 'personal' || !hogarBloqueado).flatMap(m =>
      [...gruposEscritorio(m === 'personal' ? '/personal' : '/hogar').flatMap(g => g.items),
        { href: `/${m}/avisos`, label: 'Avisos', icon: <BellIcon className={iconCls} /> },
        { href: `/${m}/modulos`, label: 'Módulos', icon: <ModulesIcon className={iconCls} /> },
      ].map(i => ({ href: i.href, label: i.label, icon: i.icon, grupo: m === 'personal' ? 'Personal' : 'Hogar' }))),
    ...SECCIONES_CONFIG.filter(s => !s.admin || session?.role === 'admin')
      .map(s => ({ href: `/ajustes?seccion=${s.id}`, label: s.label, grupo: 'Configuración', icon: <SettingsIcon /> })),
    { href: '/ayuda', label: 'Ayuda', grupo: 'FinanceMe', icon: <HelpIcon className="w-4 h-4" /> },
    { href: '/changelog', label: 'Novedades', grupo: 'FinanceMe', icon: <HelpIcon className="w-4 h-4" /> },
  ].sort((a, b) => (a.grupo === modoLabel ? -1 : 0) - (b.grupo === modoLabel ? -1 : 0));

  return (
    <>
      {/* ── Escritorio ─────────────────────────────────────── */}
      <aside className={`fm-side ${collapsed ? 'w-[76px]' : 'w-[264px]'} shrink-0 hidden lg:flex flex-col transition-[width] duration-200`}
        data-collapsed={collapsed || undefined} aria-label="Navegación principal">
        <div className={`fm-side-scroll ${collapsed ? 'px-3 items-center' : 'px-4'}`}>
          <div className={`flex items-center gap-2.5 ${collapsed ? 'flex-col' : ''}`}>
            <button onClick={handleLogoClick} className="w-9 h-9 shrink-0 rounded-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--accent-mode)]"
              title={`Cambiar a ${cambiarA}`} aria-label={`Cambiar a ${cambiarA}`}>
              <Logo mode={mode} className="w-full h-full" />
            </button>
            {!collapsed && (
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block font-semibold text-[17px] tracking-[-0.01em] truncate" style={{ color: 'var(--text-primary)' }}>FinanceMe</span>
                <span className="block text-[13px] truncate" style={{ color: 'var(--text-muted)' }}>{modoLabel}</span>
              </span>
            )}
            <button onClick={toggleCollapsed} className="fm-side-round"
              title={collapsed ? 'Expandir menú' : 'Contraer menú'} aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'} aria-expanded={!collapsed}>
              <PanelIcon collapsed={collapsed} />
            </button>
          </div>

          {!collapsed && (
            <div>
              <div className="fm-seg" role="group" aria-label="Ámbito">
                {(['personal', 'hogar'] as const).map(m => (
                  <button key={m} type="button" aria-pressed={mode === m} onClick={() => toggleMode(m)} disabled={m === 'hogar' && hogarBloqueado}
                    title={m === 'hogar' && hogarBloqueado ? 'Pendiente de activación por un administrador' : undefined}>
                    <i aria-hidden="true" style={{ background: m === 'personal' ? 'var(--accent-personal)' : 'var(--accent-hogar)' }} />
                    {m === 'personal' ? 'Personal' : 'Hogar'}
                  </button>
                ))}
              </div>
              {hogarBloqueado && (
                <p className="text-xs mt-1.5 text-center" style={{ color: 'var(--text-muted)' }}>Hogar pendiente de activación por un administrador</p>
              )}
            </div>
          )}

          {collapsed ? (
            <button type="button" className="fm-side-round !w-10 !h-10" onClick={() => setBuscadorOpen(true)} title="Buscar (⌘K)" aria-label="Buscar una sección"><SearchIcon /></button>
          ) : (
            <button type="button" className="fm-side-search" onClick={() => setBuscadorOpen(true)} aria-label="Buscar una sección (⌘K)">
              <SearchIcon /><span>Buscar</span><kbd>⌘K</kbd>
            </button>
          )}

          <nav className="flex flex-col gap-3.5 w-full" aria-label="Secciones">
            {grupos.map((g, i) => (
              <div key={i} className="flex flex-col gap-0.5">
                {g.titulo && (collapsed
                  ? <span className="fm-side-sep" aria-hidden="true" />
                  : <span className="fm-side-title">{g.titulo}</span>)}
                {g.items.map(item => sideLink(item))}
              </div>
            ))}
          </nav>

          <div className="flex-1 min-h-2" />

          {collapsed && contadores?.cierre && (
            <button type="button" className="fm-side-round !w-10 !h-10 relative !text-[var(--saving)]" title={`Cierra ${MESES[contadores.cierre.mes - 1]}`}
              aria-label={`Cerrar ${MESES[contadores.cierre.mes - 1]}`}
              onClick={() => pedirCierreMes(mode, pathname.startsWith(`/${mode}/mes`), () => router.push(`/${mode}/mes`))}>
              <LockIcon className="w-4 h-4" /><span className="fm-side-dot fm-badge-alerta !top-0 !right-0" aria-hidden="true" />
            </button>
          )}
          {!collapsed && contadores?.cierre && (
            <div className="fm-side-task">
              <span className="fm-side-task-ico"><LockIcon className="w-4 h-4" /></span>
              <b>Cierra {MESES[contadores.cierre.mes - 1]}</b>
              <p>
                Quedaron <span className={contadores.cierre.queda > 0 ? 'text-money-in' : 'text-money-out'}>{formatEUR(contadores.cierre.queda, { signo: true })}</span> en cuenta.
                Decide si van a una hucha o pasan a {MESES[new Date().getMonth()]}.
              </p>
              <button type="button" className="fm-side-task-btn cursor-pointer"
                onClick={() => pedirCierreMes(mode, pathname.startsWith(`/${mode}/mes`), () => router.push(`/${mode}/mes`))}>Cerrar el mes</button>
            </div>
          )}

          <div className="fm-side-foot">
            {sideLink({ href: `/${mode}/avisos`, label: 'Avisos', icon: <BellIcon className={iconCls} />, badge: contadores?.avisos, alerta: true,
              badgeTitle: `pagos en los próximos ${contadores?.diasAviso ?? 7} días` })}
            {sideLink({ href: '/ajustes', label: 'Configuración', icon: <span className="inline-grid [&_svg]:w-[18px] [&_svg]:h-[18px]"><SettingsIcon /></span>,
              punto: updateDisponible ? `${updateDisponible} disponible` : undefined })}
            {sideLink({ href: '/ayuda', label: 'Ayuda', icon: <HelpIcon className={iconCls} />, punto: hasNewVersion ? `Novedades de la ${APP_VERSION}` : undefined })}
          </div>

          <div className="fm-side-user" ref={menuRef}>
            <button onClick={() => setMenuOpen(o => !o)} aria-expanded={menuOpen} aria-haspopup="menu"
              className={`w-full flex items-center ${collapsed ? 'justify-center' : 'gap-2.5 px-1.5'} py-1.5 rounded-[var(--radius-control)] cursor-pointer transition-colors hover:bg-[var(--btn-hover)]`}
              style={{ background: menuOpen ? 'var(--btn-hover)' : undefined }}
              title={collapsed ? session?.nombre ?? 'Usuario' : undefined} aria-label={collapsed ? `Menú de ${session?.nombre ?? 'usuario'}` : undefined}>
              <span className="relative shrink-0">{avatar(36)}</span>
              {!collapsed && session && (
                <span className="min-w-0 flex-1 text-left leading-tight">
                  <span className="block font-medium text-sm truncate" style={{ color: 'var(--text-primary)' }}>{session.nombre}</span>
                  <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>@{session.username}{session.role === 'admin' ? ' · Administrador' : ''}</span>
                </span>
              )}
              {!collapsed && <span className="shrink-0" style={{ color: 'var(--text-muted)' }}><DotsIcon /></span>}
            </button>

            {menuOpen && (
              <div role="menu" className="absolute bottom-full left-0 mb-2 w-full min-w-48 rounded-[var(--radius-card)] overflow-hidden z-50 fm-card fm-surface" style={{ boxShadow: '0 12px 32px rgba(10,16,28,.18)' }}>
                <button role="menuitem" onClick={handleLogout} className={`${menuLinkCls} cursor-pointer`} style={{ color: 'var(--money-out)' }}><LogoutIcon />Cerrar sesión</button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {buscadorOpen && <BuscadorNav destinos={destinos} onClose={() => setBuscadorOpen(false)} />}

      {/* ── Cabecera móvil ─────────────────────────────────── */}
      <header className="lg:hidden fixed top-0 left-0 right-0 z-40 flex items-center justify-between gap-3 px-4 h-14 border-b"
        style={{ background: 'var(--bg-sidebar)', borderColor: 'var(--sidebar-border)' }}>
        <div className="flex items-center gap-2 min-w-0">
          <button onClick={handleLogoClick} className="w-8 h-8 shrink-0 rounded-lg" title={`Cambiar a ${cambiarA}`} aria-label={`Cambiar a ${cambiarA}`}>
            <Logo mode={mode} className="w-full h-full" />
          </button>
          <span className="font-semibold text-base truncate" style={{ color: 'var(--text-primary)' }}>
            FinanceMe <span aria-hidden="true" style={{ color: 'var(--text-muted)' }}>·</span> <span style={{ color: modoColor }}>{modoLabel}</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setMobileOpen(true)} className="relative rounded-full" aria-label="Abrir menú de usuario">
            {avatar(34)}
            {(hasNewVersion || updateDisponible) && (
              <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full" style={{ background: 'var(--money-out)', border: '2px solid var(--bg-sidebar)' }} aria-label="Hay una versión nueva" />
            )}
          </button>
        </div>
      </header>

      {/* ── Barra inferior móvil ───────────────────────────── */}
      <nav className="lg:hidden fixed bottom-0 left-0 right-0 z-40 flex border-t" aria-label="Secciones"
        style={{
          background: 'var(--bg-sidebar)', borderColor: 'var(--sidebar-border)',
          transform: navHidden ? 'translateY(100%)' : 'translateY(0)', transition: 'transform 300ms ease',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}>
        {mobileNavItems.map(({ href, label, icon }) => {
          const active = isActiveMobile(href);
          return (
            <Link key={href} href={href} onClick={() => setPendingHref(href)} className="fm-bottom-item" aria-current={active ? 'page' : undefined}
              aria-label={label === 'Resumen' ? 'Resumen' : undefined}>
              {label === 'Resumen' ? <span className="fm-bottom-fab">{icon}</span> : <>{icon}<span>{label}</span></>}
            </Link>
          );
        })}
      </nav>

      {/* ── Menú de usuario móvil ──────────────────────────── */}
      {mobileOpen && (
        <Modal title="Tu cuenta" onClose={() => setMobileOpen(false)}>
          <Link href="/ajustes?seccion=perfil" onClick={() => setMobileOpen(false)} aria-label="Ir a Mi perfil"
            className="flex items-center gap-3 p-3 mb-4 rounded-[var(--radius-control)] transition-colors active:bg-[var(--btn-hover)]" style={{ background: 'var(--row-hover)' }}>
            {avatar(44)}
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-sm truncate" style={{ color: 'var(--text-primary)' }}>{session?.nombre}</span>
              <span className="block text-xs truncate" style={{ color: 'var(--text-muted)' }}>{session ? `@${session.username} · Ver mi perfil` : ''}</span>
            </span>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ color: 'var(--text-muted)' }}><polyline points="9 18 15 12 9 6" /></svg>
          </Link>
          <div className="mb-4">
            <div className="[&_.fm-tab]:min-h-11">{tabs()}</div>
            {hogarBloqueado && (
              <p className="text-xs mt-1.5 text-center" style={{ color: 'var(--text-muted)' }}>Hogar pendiente de activación por un administrador</p>
            )}
          </div>
          <div className="fm-card overflow-hidden mb-4">
            {session && (
              <Link href="/ajustes" onClick={() => setMobileOpen(false)} className={menuLinkCls} style={{ color: 'var(--text-primary)', minHeight: 48, borderBottom: '1px solid var(--divider)' }}><SettingsIcon />Configuración</Link>
            )}
            <button onClick={handleLogout} className={menuLinkCls} style={{ color: 'var(--money-out)', minHeight: 48 }}><LogoutIcon />Cerrar sesión</button>
          </div>
          {version}
          {avisoActualizacion}
        </Modal>
      )}

      {/* ── Activación de Hogar ────────────────────────────── */}
      {showHogarModal && (
        <Modal title="Activar Hogar" onClose={() => setShowHogarModal(false)}
          footer={<>
            <Button onClick={() => setShowHogarModal(false)}>Cancelar</Button>
            <Button variant="primary" onClick={confirmHogar}>Activar Hogar</Button>
          </>}>
          <p className="text-sm mb-3" style={{ color: 'var(--text-secondary)' }}>
            Hogar es un espacio <strong>compartido por todos los usuarios</strong> de la aplicación: los gastos, ingresos y registros de luz y agua serán visibles y editables por todos.
          </p>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Antes de empezar, revisa los usuarios y sus permisos en <strong>Configuración → Usuarios</strong>.
          </p>
        </Modal>
      )}
    </>
  );
}
