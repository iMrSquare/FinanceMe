'use client';
import { useDeferredValue, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useTutorial } from '@/components/TutorialProvider';
import { useVersionNotification } from '@/components/VersionProvider';
import { APP_VERSION } from '@/lib/constants';
import Button from '@/components/ui/Button';
import { GRUPOS, type Bloque, type Tema } from './temas';

/** Quita tildes y mayúsculas letra a letra, para que cada posición siga casando con el texto original */
const normaliza = (s: string) => Array.from(s, c => c.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()).join('');

const textoDe = (t: Tema) => [t.titulo, t.resumen, ...t.bloques.flatMap(b => [b.titulo ?? '', ...(b.parrafos ?? []), ...(b.lista ?? []), ...(b.pasos ?? [])])].join(' ');

/** Pinta **negrita** y resalta lo que se busca */
function Texto({ texto, q }: { texto: string; q: string }) {
  const trozos = texto.split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return <>{trozos.map((t, i) => t.startsWith('**')
    ? <strong key={i}><Resalta texto={t.slice(2, -2)} q={q} /></strong>
    : <Resalta key={i} texto={t} q={q} />)}</>;
}

function Resalta({ texto, q }: { texto: string; q: string }) {
  if (!q) return <>{texto}</>;
  const n = normaliza(texto);
  const partes: ReactNode[] = [];
  let desde = 0;
  for (let i = n.indexOf(q); i !== -1; i = n.indexOf(q, i + q.length)) {
    if (i > desde) partes.push(texto.slice(desde, i));
    partes.push(<mark key={i} className="fm-ayuda-mark">{texto.slice(i, i + q.length)}</mark>);
    desde = i + q.length;
  }
  partes.push(texto.slice(desde));
  return <>{partes}</>;
}

function BloqueAyuda({ b, q }: { b: Bloque; q: string }) {
  return (
    <div className="fm-ayuda-bloque">
      {b.titulo && <h4><Texto texto={b.titulo} q={q} /></h4>}
      {b.parrafos?.map((p, i) => <p key={i}><Texto texto={p} q={q} /></p>)}
      {b.lista && <ul>{b.lista.map((l, i) => <li key={i}><Texto texto={l} q={q} /></li>)}</ul>}
      {b.pasos && <ol className="fm-ayuda-pasos">{b.pasos.map((l, i) => <li key={i}><span aria-hidden="true">{i + 1}</span><p><Texto texto={l} q={q} /></p></li>)}</ol>}
    </div>
  );
}

const LupaIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" />
  </svg>
);

export default function AyudaClient() {
  const tutorial = useTutorial();
  const { show: nuevaVersion } = useVersionNotification();
  const [busqueda, setBusqueda] = useState('');
  const q = normaliza(useDeferredValue(busqueda).trim());

  const grupos = useMemo(() => GRUPOS
    .map(g => ({ ...g, temas: q ? g.temas.filter(t => normaliza(textoDe(t)).includes(q)) : g.temas }))
    .filter(g => g.temas.length > 0), [q]);
  const encontrados = grupos.reduce((n, g) => n + g.temas.length, 0);

  return (
    <>
      <div className="fm-ayuda-buscar">
        <LupaIcon />
        <label htmlFor="ayuda-buscar" className="sr-only">Buscar en la ayuda</label>
        <input id="ayuda-buscar" type="search" value={busqueda} onChange={e => setBusqueda(e.target.value)} autoComplete="off"
          placeholder="Busca en la ayuda: importar, conciliar, ahorro, contraseña…" />
      </div>
      <p className="sr-only" aria-live="polite">{q ? `${encontrados} tema${encontrados !== 1 ? 's' : ''} encontrado${encontrados !== 1 ? 's' : ''}` : ''}</p>

      {!q && (
        <section className="fm-card fm-ayuda-inicio" aria-label="Tutorial">
          <div className="min-w-0">
            <h2>¿Empiezas ahora?</h2>
            <p>El tutorial de bienvenida te guía paso a paso: tu foto, el tema y las partes básicas de la aplicación.</p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button variant="primary" onClick={() => tutorial.open()}>Iniciar el tutorial</Button>
            <Link href="/changelog" className="fm-ayuda-link">
              {/* El mismo punto que lleva Ayuda en el menú: aquí sigue el camino hasta las novedades sin leer */}
              {nuevaVersion && <span className="fm-side-punto fm-ayuda-punto" title={`Novedades de la ${APP_VERSION}`} aria-hidden="true" />}
              Ver novedades{nuevaVersion && <span className="sr-only"> (hay novedades de la {APP_VERSION} sin leer)</span>}
            </Link>
          </div>
        </section>
      )}

      {grupos.length === 0 ? (
        <div className="fm-card fm-ayuda-vacio">
          <p className="font-semibold" style={{ color: 'var(--text-primary)' }}>No hay nada sobre «{busqueda.trim()}»</p>
          <p>Prueba con otra palabra, como «mes», «hucha» o «avisos».</p>
          <Button size="sm" onClick={() => setBusqueda('')}>Ver toda la ayuda</Button>
        </div>
      ) : (
        <div className="fm-ayuda-layout">
          <nav className="fm-ayuda-nav" aria-label="Temas de ayuda">
            {grupos.map(g => (
              <div key={g.id}>
                <p>{g.titulo}</p>
                <ul>
                  {g.temas.map(t => (
                    <li key={t.id}><a href={`#${t.id}`}><t.icono className="w-4 h-4" />{t.titulo}</a></li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>

          <div className="min-w-0">
            {grupos.map(g => (
              <section key={g.id} className="fm-ayuda-grupo" aria-labelledby={`grupo-${g.id}`}>
                <h2 id={`grupo-${g.id}`}>{g.titulo}</h2>
                {g.temas.map(t => (
                  <article key={t.id} id={t.id} className="fm-card fm-ayuda-tema" aria-labelledby={`${t.id}-t`}>
                    <header>
                      <span className="fm-ayuda-icono"><t.icono className="w-5 h-5" /></span>
                      <div className="min-w-0">
                        <h3 id={`${t.id}-t`}><Texto texto={t.titulo} q={q} /></h3>
                        <p><Texto texto={t.resumen} q={q} /></p>
                      </div>
                    </header>
                    <div className="fm-ayuda-texto">
                      {t.bloques.map((b, i) => <BloqueAyuda key={i} b={b} q={q} />)}
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
