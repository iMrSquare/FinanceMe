import type { ReactNode } from 'react';
import Link from 'next/link';
import PageHeader from '@/components/ui/PageHeader';
import AppFooter from '@/components/AppFooter';
import BotonTutorial from './BotonTutorial';

export const metadata = { title: 'Ayuda' };

interface Tema { id: string; titulo: string; contenido: ReactNode }

const TEMAS: Tema[] = [
  {
    id: 'ambitos',
    titulo: 'Personal y Hogar',
    contenido: (
      <>
        <p>La aplicación tiene dos espacios con las mismas secciones. <strong>Personal</strong> es solo tuyo: nadie más ve tus datos.</p>
        <p><strong>Hogar</strong> es compartido por todos los usuarios para los gastos de la casa. Lo activa un administrador, y cada persona tiene un rol: <strong>Administrador</strong>, <strong>Editor</strong> (puede apuntar y cambiar) o <strong>Visor</strong> (solo consulta).</p>
        <p>Cambias de espacio con el selector Personal | Hogar del menú o tocando el logo. Cada espacio tiene su color.</p>
      </>
    ),
  },
  {
    id: 'presupuesto',
    titulo: 'Presupuesto',
    contenido: (
      <>
        <p>Es la base de todo: tus <strong>ingresos</strong> y <strong>gastos fijos</strong> de cada mes (alquiler, luz, nómina…), con su día de cobro.</p>
        <p>Los <strong>Recurrentes</strong> entran solos como filas del Presupuesto. En <strong>Ahorro previsto</strong> indicas cuánto quieres apartar cada mes en cada hucha.</p>
      </>
    ),
  },
  {
    id: 'mes',
    titulo: 'Mes',
    contenido: (
      <>
        <p>Al crear un mes puedes <strong>importar el Presupuesto</strong>: se rellena con tus fijos, tus recurrentes y el ahorro previsto.</p>
        <p>Apuntas cada gasto e ingreso con su fecha, categoría y banco, y marcas el <strong>check</strong> cuando el cargo ya ha venido. «Solo pendientes» enseña lo que falta por llegar.</p>
        <p>Con <strong>Importar</strong> subes el extracto del banco en CSV o Excel (Revolut, BBVA y Cajamar). Lo que ya estaba apuntado se marca como venido en lugar de duplicarse, y la app recuerda la categoría de cada concepto.</p>
        <p>Los meses pasados se <strong>bloquean</strong> solos para que no se cambien por error. Puedes desbloquearlos con el candado.</p>
      </>
    ),
  },
  {
    id: 'cierre',
    titulo: 'Queda en cuenta y cierre del mes',
    contenido: (
      <>
        <p><strong>Queda en cuenta</strong> = saldo del mes anterior + ingresos − gastos − ahorro neto. El ahorro no es un gasto: es dinero que pasa a tus huchas.</p>
        <p>Cuando un mes se cierra, decides qué hacer con lo que sobró: mandarlo a una hucha o dejarlo en cuenta. Lo que se queda aparece en el mes siguiente como <strong>«Saldo del mes anterior»</strong>. Si el mes acabó en negativo, puedes cubrirlo retirando de una hucha.</p>
        <p>Mientras haya un cierre pendiente, el menú lateral te lo recuerda con la tarjeta «Cierra…».</p>
      </>
    ),
  },
  {
    id: 'huchas',
    titulo: 'Huchas',
    contenido: (
      <>
        <p>Cada hucha guarda un dinero apartado, con su <strong>saldo</strong> y, si quieres, un <strong>objetivo</strong> con fecha. Arriba ves lo ahorrado en el año frente a tu meta anual.</p>
        <p>Las aportaciones y retiradas se apuntan en el Mes, en el bloque Huchas, y actualizan el saldo al momento.</p>
      </>
    ),
  },
  {
    id: 'recurrentes',
    titulo: 'Recurrentes',
    contenido: <p>Pagos que se repiten cada mes, cada dos meses, cada trimestre o cada año: suscripciones, seguros, impuestos… Entran en el Presupuesto (prorrateados si no son mensuales) y en Avisos.</p>,
  },
  {
    id: 'registros',
    titulo: 'Registros (Hogar)',
    contenido: <p>Lecturas y facturas de luz y agua de la casa, para seguir el consumo y vincular cada factura con su gasto del Mes.</p>,
  },
  {
    id: 'avisos',
    titulo: 'Avisos',
    contenido: (
      <>
        <p>Los <strong>próximos pagos</strong> de este mes y del siguiente, sacados del Presupuesto y de Recurrentes. El número naranja del menú cuenta los de los próximos 7 días.</p>
        <p>Activa las <strong>notificaciones</strong> en Avisos y te avisaremos en ese dispositivo la víspera y el mismo día de cada pago.</p>
      </>
    ),
  },
  {
    id: 'resumen',
    titulo: 'Resumen y Estadísticas',
    contenido: (
      <>
        <p>El <strong>Resumen</strong> es tu portada: lo que queda en cuenta, el calendario de pagos, el ahorro y las categorías en las que más gastas. Toca una cifra para ir a su sección.</p>
        <p>En <strong>Estadísticas</strong> ves cómo evolucionan tus gastos, por periodo y por categoría.</p>
      </>
    ),
  },
  {
    id: 'categorias',
    titulo: 'Categorías y bancos',
    contenido: <p>Crea las categorías y los bancos que usarás al apuntar. Cada categoría lleva un icono y un color que verás en toda la aplicación.</p>,
  },
  {
    id: 'atajos',
    titulo: 'Atajos',
    contenido: (
      <ul>
        <li><kbd className="fm-kbd">⌘K</kbd> o <kbd className="fm-kbd">Ctrl K</kbd> abre el buscador para saltar a cualquier sección.</li>
        <li>El botón junto al logo contrae el menú lateral y deja solo los iconos.</li>
        <li>En el móvil, el cambio entre Personal y Hogar está en el menú de tu avatar.</li>
      </ul>
    ),
  },
  {
    id: 'cuenta',
    titulo: 'Tu cuenta y tus datos',
    contenido: (
      <>
        <p>En <Link href="/ajustes" className="underline">Configuración</Link> cambias tu foto y tu nombre, tu contraseña y la apariencia (tema y modo claro u oscuro), y puedes exportar o importar tus datos personales en un archivo JSON.</p>
        <p>Los administradores tienen también la copia de seguridad de Hogar en Importar y exportar, y gestionan los usuarios y las actualizaciones.</p>
      </>
    ),
  },
];

export default function AyudaPage() {
  return (
    <div className="max-w-5xl">
      <PageHeader title="Ayuda" subtitle="Cómo funciona FinanceMe y cómo sacarle partido" />

      <section className="fm-card fm-ayuda-inicio" aria-label="Tutorial">
        <div className="min-w-0">
          <h2>¿Empiezas ahora?</h2>
          <p>El tutorial de bienvenida te guía paso a paso: tu foto, la apariencia y las partes básicas de la aplicación.</p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <BotonTutorial />
          <Link href="/changelog" className="fm-ayuda-link">Ver novedades</Link>
        </div>
      </section>

      <nav className="fm-ayuda-indice" aria-label="Temas de ayuda">
        {TEMAS.map(t => <a key={t.id} href={`#${t.id}`}>{t.titulo}</a>)}
      </nav>

      <div className="fm-ayuda-temas">
        {TEMAS.map(t => (
          <section key={t.id} id={t.id} className="fm-card fm-ayuda-tema" aria-labelledby={`${t.id}-t`}>
            <h2 id={`${t.id}-t`}>{t.titulo}</h2>
            <div className="fm-ayuda-texto">{t.contenido}</div>
          </section>
        ))}
      </div>

      <AppFooter />
    </div>
  );
}
