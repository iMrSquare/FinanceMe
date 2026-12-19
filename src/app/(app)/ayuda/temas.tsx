import type { ReactNode } from 'react';
import {
  BankIcon, BellIcon, BoltIcon, CalendarIcon, GridIcon, HelpIcon, HomeIcon, LockIcon, PiggyIcon,
  PieIcon, ReceiptIcon, RepeatIcon, SettingsIcon, ShieldIcon, TagsIcon, TargetIcon, UploadIcon,
} from '@/components/icons';

const ChartIcon = ({ className }: { className?: string }) => (
  <svg className={className} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 3v18h18" /><path d="M7 16v-4" /><path d="M12 16V8" /><path d="M17 16v-7" />
  </svg>
);

/**
 * Bloque de texto de un tema. En los textos, **así** se marca en negrita.
 * Todo es texto plano para que el buscador de Ayuda pueda encontrarlo.
 */
export interface Bloque { titulo?: string; parrafos?: string[]; lista?: string[]; pasos?: string[] }

export interface Tema {
  id: string;
  titulo: string;
  /** Una frase que dice para qué sirve */
  resumen: string;
  icono: (p: { className?: string }) => ReactNode;
  bloques: Bloque[];
}

export interface Grupo { id: string; titulo: string; temas: Tema[] }

export const GRUPOS: Grupo[] = [
  {
    id: 'empezar',
    titulo: 'Primeros pasos',
    temas: [
      {
        id: 'organizacion',
        titulo: 'Cómo está organizada',
        resumen: 'Dos espacios, Personal y Hogar, con las mismas secciones.',
        icono: HomeIcon,
        bloques: [
          {
            parrafos: [
              '**Personal** es solo tuyo: nadie más ve tus datos. **Hogar** es compartido por todos los usuarios para los gastos de la casa, y lo activa un administrador.',
              'Cambias de espacio con el selector **Personal | Hogar** del menú lateral o tocando el logo. Cada espacio tiene su color, para que sepas siempre dónde estás.',
            ],
          },
          {
            titulo: 'Roles en Hogar',
            lista: [
              '**Administrador**: todo lo que hace un editor, y además crea usuarios, cambia roles y contraseñas, activa Hogar y hace sus copias de seguridad.',
              '**Editor**: apunta, importa y concilia en Hogar, y cambia sus cuentas, categorías y Plan.',
              '**Visor**: consulta Hogar sin poder cambiar nada.',
            ],
          },
          {
            titulo: 'El menú',
            lista: [
              'Arriba, lo de cada mes: **Resumen**, **Mes**, **Importar** y **Conciliar**.',
              '**Ajustes**: tus **Cuentas**, **Categorías y reglas**, y el **Plan**.',
              '**Módulos**: **Ahorro**, **Estadísticas** y, en Hogar, **Suministros**.',
              'Abajo, **Avisos**, **Configuración** (tu perfil y la aplicación) y esta **Ayuda**. El botón junto al logo contrae el menú y deja solo los iconos.',
              'En el móvil, la barra de abajo tiene Resumen, Mes, Importar, Conciliar y **Módulos**, donde está todo lo demás. El cambio entre Personal y Hogar está en el menú de tu avatar.',
            ],
          },
        ],
      },
      {
        id: 'empezar-pasos',
        titulo: 'Por dónde empezar',
        resumen: 'Los pasos, en orden, para dejar la aplicación lista.',
        icono: TargetIcon,
        bloques: [
          {
            parrafos: ['Sigue este orden: cada paso usa lo que preparaste en el anterior.'],
            pasos: [
              '**Cuentas.** En Ajustes › Cuentas crea cada cuenta con su saldo de un día, anterior a lo primero que vayas a importar. Marca la **principal** (donde cobras). Las cuentas donde guardas tus ahorros, del tipo **Ahorro**.',
              '**Categorías.** En Categorías y reglas crea en qué gastas (súper, coche, ocio…).',
              '**Inicio de mes.** En Configuración › Inicio de mes elige si tu mes empieza un día fijo o **al cobrar la nómina**. Decide a qué mes va cada movimiento.',
              '**Plan.** Apunta lo que entra y sale cada mes sin falta (nómina, alquiler, suscripciones…) con su cuenta, y lo que apartas para ahorrar. En **Reparto por cuenta** ves cuánto mover a cada cuenta al cobrar.',
              '**Importar.** Sube el extracto de cada banco: el Mes se llena solo y las **reglas** recuerdan cómo clasificas cada movimiento.',
              '**Conciliar.** Al acabar el mes, comprueba que todo cuadra con el banco y ciérralo.',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'cada-mes',
    titulo: 'Cada mes',
    temas: [
      {
        id: 'resumen',
        titulo: 'Resumen',
        resumen: 'Tu mes de un vistazo: tus cuentas, lo que entra y sale, los límites, el ahorro y los próximos pagos.',
        icono: GridIcon,
        bloques: [
          {
            parrafos: [
              'Arriba están las cifras del mes. **Dinero en cuentas** es el saldo de hoy de tus cuentas y cuánto quedará con lo pendiente; no cuenta las que tienen desmarcado **Suma en Dinero en cuentas**, y te dice cuáles son. **Ingresos** y **Gastos** comparan con el mes anterior; en Hogar, bajo los ingresos, ves la aportación de cada persona. **Presupuesto** es lo gastado frente a tus límites, **Ahorro** lo aportado frente a lo previsto, y **Total ahorrado** lo que hay en tus cuentas de ahorro. Toca cualquier cifra para ir a su sección.',
              'Debajo están el **calendario** del mes con los cobros de cada día, los **próximos pagos**, la gráfica de ahorro y las categorías en las que más gastas. En Hogar también aparecen los registros de luz y agua.',
            ],
          },
        ],
      },
      {
        id: 'mes',
        titulo: 'Mes',
        resumen: 'Lo que de verdad entra, sale y ahorras cada mes.',
        icono: CalendarIcon,
        bloques: [
          {
            parrafos: [
              'El mes empieza **vacío**: se llena al **importar** los extractos de tus cuentas, o apuntando a mano. Cada movimiento va al mes que le toca por su fecha, según tu **Inicio de mes**.',
              'Cada gasto e ingreso lleva su fecha, categoría y cuenta. Marca el **check** de lo que ya ha venido; con **Solo pendientes** ves lo que falta por llegar.',
              'En el bloque **Ahorro** ves lo que apartas o sacas de tus cuentas de ahorro, con los botones **Aportar** y **Retirar**. El ahorro no cuenta como gasto.',
              'Para cambiar o borrar una línea, tócala: se abre con los botones **Guardar** y **Eliminar**. En pantallas anchas también tienes el lápiz y la papelera al final de la fila.',
            ],
          },
          {
            titulo: 'Bloqueo y borrado',
            lista: [
              'El **candado** bloquea el mes para que no se cambie por error. Los meses pasados se bloquean solos, y al **cerrar** un mes en Conciliar también.',
              'Para eliminar un mes, desbloquéalo antes: se pide tu contraseña.',
            ],
          },
        ],
      },
      {
        id: 'importar',
        titulo: 'Importar el extracto del banco',
        resumen: 'Sube el extracto y la aplicación apunta los movimientos por ti.',
        icono: UploadIcon,
        bloques: [
          {
            parrafos: [
              'En **Importar** eliges la cuenta y subes su extracto en **CSV o Excel**; también puedes hacerlo con **Importar extracto** dentro de la cuenta. Reconoce los formatos de **Revolut**, **BBVA** y **Cajamar**, y cualquier fichero con columnas de fecha, concepto e importe.',
              'También se guarda el **saldo del banco** de cada día que trae el extracto. Con él, Conciliar comprueba que tus cuentas cuadran.',
              'Cada movimiento va al **mes de su fecha**, según tu Inicio de mes, aunque el extracto traiga varios meses. Si un mes aún no existe, se crea vacío. Los **meses bloqueados** no se tocan: se avisa de cuántos movimientos se quedan fuera. Con **No importar este mes** dejas fuera un mes entero.',
              'En Revolut, el extracto trae también tus **pockets**. Al terminar, te pregunta a qué cuenta van, para importarlos ahí con su saldo.',
            ],
          },
          {
            titulo: 'Revisar antes de guardar',
            lista: [
              'Los movimientos salen en tres grupos: **Para revisar**, **Con regla** (ya sabe qué hacer con ellos) y **Ya estaban** (ya apuntados).',
              'De cada uno eliges qué es: gasto o ingreso con su categoría, **transferencia** a otra de tus cuentas, aportación o retirada de una cuenta de ahorro, o ignorarlo. Si el concepto nombra otra de tus cuentas, se propone como transferencia.',
              'Con **Recordar así** guardas una **regla**: la próxima vez ese movimiento se clasifica solo. Las ves y cambias en Categorías y reglas › Reglas.',
              'Una transferencia que ya entró con el extracto de la otra cuenta no se apunta dos veces.',
            ],
          },
        ],
      },
      {
        id: 'cierre',
        titulo: 'Conciliar y cerrar el mes',
        resumen: 'Comprobar que lo apuntado cuadra con el banco y cerrar el mes.',
        icono: LockIcon,
        bloques: [
          {
            parrafos: [
              'En **Conciliar** cada mes pasa unas comprobaciones: **saldos** (el de la app frente al del banco en el último día del mes), **traspasos** (que tengan las dos cuentas), **lo que esperabas** del Plan, **ahorro**, **pagos al Hogar** y **límites**. Cada una sale en **verde** (bien), **ámbar** (aviso), **rojo** (no cuadra) o **gris** (sin comprobar). Pulsa una para ver su detalle.',
              'El saldo del banco se guarda al importar un extracto. Si no lo hay, la cuenta sale en gris y no impide el verde: pulsa **Escribir saldo** y apunta el que diga el banco ese día. Si algo del Plan no va a llegar este mes, pulsa **Ya no llegará**.',
              'Si un saldo no cuadra, abre la cuenta y pulsa **Cuadrar**: te dice desde qué día buscar la diferencia.',
              'Con nada en rojo, **Cerrar mes** lo bloquea y guarda el resultado. Si hay avisos en ámbar, antes marca **Acepto los avisos en ámbar**. Al desbloquear el mes, la conciliación se borra y se puede volver a hacer. Cuando acaba un mes, la tarjeta **«Concilia…»** del menú lateral te lo recuerda.',
            ],
          },
        ],
      },
      {
        id: 'avisos',
        titulo: 'Avisos',
        resumen: 'Los próximos pagos, para que ninguno te pille por sorpresa.',
        icono: BellIcon,
        bloques: [
          {
            parrafos: [
              'Aquí están los pagos de este mes y del siguiente que tienen fecha, sacados del **Plan** (Previsto y Recurrentes). El número naranja del menú cuenta los de los próximos 7 días; en el escritorio, Avisos te explica qué pagos lo forman.',
              'Activa las **notificaciones** en Avisos y te avisaremos en ese dispositivo la víspera y el mismo día de cada pago. Se activan en cada dispositivo por separado.',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'plan',
    titulo: 'Plan',
    temas: [
      {
        id: 'reparto',
        titulo: 'Reparto por cuenta',
        resumen: 'Cuánto mover a cada cuenta cuando cobras.',
        icono: TargetIcon,
        bloques: [
          {
            parrafos: [
              'Es la primera pestaña del **Plan**. Junta todo lo del Previsto y los Recurrentes por la cuenta en que **se aparta** el dinero, y te da el total de cada una: lo que tienes que mover a cada cuenta al cobrar.',
              'Cada línea va sola a su sitio: una transferencia, a su cuenta de destino si sale de la principal, o a la cuenta de la que sale si no (por ejemplo, un plan de pensiones que se cobra en otro banco); la aportación al Hogar, a Hogar; un gasto que se paga desde otra cuenta, a esa cuenta; lo demás **se queda en la principal**.',
              'Lo que no es mensual cuenta por su parte de cada mes: un pago trimestral, entre 3; uno anual, entre 12.',
              'Toca una línea para cambiar **Se aparta en** o para marcar **Importe estimado: la media de lo gastado**, para gastos que varían (gasolina, súper…). Entonces el importe es la media de los últimos meses y sale con «~».',
            ],
          },
        ],
      },
      {
        id: 'presupuesto',
        titulo: 'Previsto',
        resumen: 'Tus ingresos, gastos fijos y ahorro de cada mes.',
        icono: ReceiptIcon,
        bloques: [
          {
            parrafos: [
              'El **Previsto** reúne lo que esperas cada mes: tus **ingresos fijos** (nómina…), tus **gastos fijos** (alquiler, seguros…) con su categoría, y el **ahorro previsto** en cada cuenta de ahorro. Cada línea lleva su **cuenta** y su **fecha** (el día del mes en que se cobra).',
              'No se copia en el Mes: sirve para el **Reparto**, para **Avisos** y para comprobar al **conciliar** que ha llegado lo que esperabas.',
              'Las filas **Modulares** vienen de los Recurrentes y de lo que toca aportar a las cuentas de ahorro con objetivo. Se cambian en su sitio, no aquí.',
            ],
          },
        ],
      },
      {
        id: 'recurrentes',
        titulo: 'Recurrentes',
        resumen: 'Pagos que se repiten: suscripciones, seguros, cuotas, impuestos…',
        icono: RepeatIcon,
        bloques: [
          {
            parrafos: [
              'Pueden repetirse **cada mes**, **cada 2 meses**, **cada trimestre** o **cada año**. Puedes quitar los meses en que no se cobran.',
              'En el Plan van sumados en una línea **Recurrentes** (prorrateados si no son mensuales) o uno por uno. Si van sumados, puedes marcar los que quieras **en su propia línea**, con su categoría y su cuenta. También salen en Avisos.',
              'Con una **fecha de fin** (préstamos, hipoteca, cuotas de una compra…) cuentan hasta ese mes incluido. Después quedan como **Terminado** y puedes borrarlos cuando quieras.',
            ],
          },
        ],
      },
      {
        id: 'presupuesto-categorias',
        titulo: 'Límites por categoría',
        resumen: 'Cuánto quieres gastar como máximo en cada categoría, mes a mes.',
        icono: PieIcon,
        bloques: [
          {
            parrafos: [
              'Con **Crear presupuesto** eliges las categorías que quieres controlar ese mes (comida, ocio, ropa…) y escribes cuánto prevés gastar como máximo en cada una. Arriba ves el **total del mes**.',
              'En cada categoría ves lo gastado en el Mes **de** su límite, una barra y lo que **queda** o cuánto **te pasas**. Lo que gastas en categorías sin límite sale aparte, en **Fuera del presupuesto**, con un botón para añadirlas.',
              'Para cambiar importes, añadir o quitar categorías, usa **Editar presupuesto** o el lápiz de cada fila. Las categorías tratadas como transferencia o ignoradas no entran.',
              'Con **Con la media de 6 meses** se crea ya relleno con lo que gastaste de media en cada categoría (o con los meses que haya). Al crearlo o editarlo, **Rellenar con la media** hace lo mismo con las categorías elegidas. Con **Copiar mes anterior** traes los límites del último mes que los tenga.',
              'Al conciliar, la comprobación **límites** te avisa de las categorías en las que te has pasado.',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'ajustes',
    titulo: 'Ajustes',
    temas: [
      {
        id: 'cuentas',
        titulo: 'Cuentas',
        resumen: 'El saldo de cada cuenta, con sus gastos, ingresos y transferencias.',
        icono: BankIcon,
        bloques: [
          {
            parrafos: [
              'Cada cuenta tiene un **tipo** (corriente, ahorro, tarjeta, efectivo o inversión) y un **saldo inicial** en un día; al crearla es obligatorio (0 vale). La fecha que propone es anterior a todo lo apuntado, para no dejar fuera nada: si importas extractos más antiguos, usa una fecha anterior a ellos. Desde ese día, el saldo cambia con cada movimiento de la cuenta.',
              'En **Cuentas** ves el saldo de hoy de cada una y el **proyectado**, que suma lo pendiente. Al abrir una cuenta ves la gráfica de su saldo y sus movimientos con el saldo tras cada uno. Arriba eliges el **periodo**, como en Estadísticas. Toca el **concepto** de un movimiento para abrirlo y cambiarlo.',
              '**Cuadrar** compara el saldo de la app con el del banco en un día y te dice desde cuándo buscar una diferencia.',
              'Una **transferencia** entre tus cuentas no es un gasto ni un ingreso: solo mueve el saldo de las dos. Si el dinero va a otra persona, apúntalo como gasto.',
              'La **cuenta principal** es la de los ingresos nuevos y de la que salen por defecto las aportaciones al ahorro. Siempre suma en Dinero en cuentas.',
              'Desmarca **Suma en Dinero en cuentas** en el dinero que no tocas, como un plan de pensiones: la cuenta sigue con su saldo, pero no entra en el total del Resumen.',
              'Lo que no tiene cuenta no cuenta en ningún saldo. Puedes elegir su cuenta en el Mes o pasarlo todo a la principal desde Cuentas.',
              'En **Hogar** funcionan igual: las cuentas son los bancos con los que paga la casa, y las **aportaciones** de cada persona entran en la cuenta principal. Solo los editores y administradores pueden cambiarlas.',
            ],
          },
        ],
      },
      {
        id: 'huchas',
        titulo: 'Cuentas de ahorro',
        resumen: 'Tu dinero apartado, separado por objetivos: emergencias, vacaciones, coche…',
        icono: PiggyIcon,
        bloques: [
          {
            parrafos: [
              'Una cuenta de ahorro es una cuenta del tipo **Ahorro**: un pocket, un depósito o una cuenta remunerada. Las tienes todas en **Módulos › Ahorro**, con su saldo.',
              'Puede tener un **objetivo** con importe y, si quieres, fecha. Con fecha, lo que toca aportar al mes aparece en el Plan.',
              'Aportar o retirar es una **transferencia** entre la principal (o la cuenta que elijas) y la de ahorro, así que no cuenta como gasto. Hazlo con **Aportar** y **Retirar** en la cuenta o en el bloque Ahorro del Mes; al importar, márcalo como transferencia a esa cuenta.',
              'Un gasto pagado desde una cuenta de ahorro necesita su **categoría**: si no la tiene, al conciliar te pregunta si era una retirada.',
              'La **meta del año** cuenta lo aportado menos lo retirado durante el año.',
            ],
          },
        ],
      },
      {
        id: 'categorias',
        titulo: 'Categorías y reglas',
        resumen: 'En qué gastas, y cómo se clasifica cada movimiento al importar.',
        icono: TagsIcon,
        bloques: [
          {
            parrafos: [
              'Crea las **categorías** que usarás en el Mes, el Plan y las Estadísticas. Cada categoría lleva un **icono** y un **color**. Ordénalas en **grupos** (Vivienda, Transporte, Ocio…); al borrar un grupo, sus categorías quedan «Sin grupo». Con **Fusionar** juntas dos categorías en una.',
              'Opciones de cada categoría: **Tratar como transferencia** (no cuenta como gasto en las Estadísticas), **Ignorar en los informes** (se queda en el Mes, pero no sale en las Estadísticas ni en el Resumen) y **Ocultar** (no sale al elegir categoría; lo ya apuntado la conserva).',
              'En la pestaña **Reglas** está lo que se recuerda al importar: según el texto del banco, qué es cada movimiento, su categoría o la otra cuenta. Si varias encajan, gana la que tiene más condiciones.',
              'En Hogar, **Luz** y **Agua** son categorías del sistema: las completan las facturas de Suministros y no se pueden borrar ni renombrar.',
            ],
          },
        ],
      },
      {
        id: 'inicio-mes',
        titulo: 'Inicio de mes',
        resumen: 'Qué día empieza tu mes: un día fijo o al cobrar la nómina.',
        icono: CalendarIcon,
        bloques: [
          {
            parrafos: [
              'En **Configuración › Inicio de mes** decides, para Personal y para Hogar, a qué mes va cada movimiento según su fecha. Vale para importar, apuntar a mano y la IA.',
              '**Un día fijo**: el 1 es el mes natural. Si en tu casa las aportaciones llegan a final de mes, elige ese día (por ejemplo, el 27) y lo de ese día en adelante cuenta para el mes siguiente.',
              '**Al cobrar la nómina**: el mes empieza el día que llega el cobro con el texto que indiques; si un mes no llega, el día de respaldo. También puedes marcar un ingreso como **Ingreso que inicia el mes** dentro de tu cuenta principal.',
              'Cambiarlo no mueve lo ya apuntado.',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'modulos',
    titulo: 'Módulos',
    temas: [
      {
        id: 'estadisticas',
        titulo: 'Estadísticas',
        resumen: 'Cómo evolucionan tus gastos por categoría y por grupo.',
        icono: ChartIcon,
        bloques: [
          {
            parrafos: [
              'En **Filtros** eliges el **periodo** (el último mes, 3, 6 o 12 meses, el año actual, todo o unas fechas a tu medida) y, si quieres, las **categorías** que te interesan.',
              'Verás el total de cada categoría con su media al mes y su peso sobre el total, una gráfica por meses y el detalle de cada categoría.',
              'En **Reparto** elige **Grupos** para ver lo mismo sumado por grupo de categorías (Vivienda, Ocio…). Las categorías sin grupo van juntas en «Sin grupo».',
            ],
          },
        ],
      },
      {
        id: 'registros',
        titulo: 'Suministros (Hogar)',
        resumen: 'Facturas y consumos de luz y agua de la casa.',
        icono: BoltIcon,
        bloques: [
          {
            parrafos: [
              'Apunta las facturas o lecturas de **luz** y **agua** para ver cómo evoluciona el consumo.',
              '**Luz** y **Agua** son categorías fijas del sistema (grupo Suministros). Crea un **recurrente** con la categoría Luz o Agua y un importe previsto.',
              'Con fecha de cobro, el importe del registro pasa solo al **Mes** de esa fecha y completa el gasto de su categoría si ya está apuntado; si no, se añade como gasto. Así no lo apuntas dos veces.',
            ],
          },
        ],
      },
    ],
  },
  {
    id: 'cuenta',
    titulo: 'Tu cuenta',
    temas: [
      {
        id: 'configuracion',
        titulo: 'Perfil, tema y copias',
        resumen: 'Lo que hay en Configuración, abajo del menú: tu perfil, tu cuenta, el tema y tus copias de seguridad.',
        icono: SettingsIcon,
        bloques: [
          {
            lista: [
              '**Perfil**: tu foto, tu nombre y tu usuario.',
              '**Cuenta**: cambia tu contraseña, y activa la verificación en dos pasos.',
              '**Tema**: el tema, el modo claro, oscuro o el del sistema, el color de acento y qué espacio se abre al iniciar sesión.',
              '**Inicio de mes**: qué día empieza el mes en Personal y en Hogar. Mira el tema «Inicio de mes».',
              '**Importar y exportar**: descarga tus datos personales en un archivo JSON o recupéralos. Los administradores también tienen aquí la copia de seguridad de Hogar.',
              '**Integraciones**: conecta una IA (Claude, ChatGPT…) a tus finanzas. Mira el tema «Conectar una IA».',
              '**Usuarios** y **Actualizaciones** (solo administradores): crea y gestiona usuarios y mantén la aplicación al día.',
            ],
          },
        ],
      },
      {
        id: 'integraciones',
        titulo: 'Conectar una IA',
        resumen: 'Pregunta a Claude o ChatGPT por tus finanzas, o pídele que apunte por ti.',
        icono: SettingsIcon,
        bloques: [
          {
            titulo: 'Cómo conectarla',
            pasos: [
              'Abre **Configuración › Integraciones**.',
              'En **claude.ai**: ve a **Plugins › Añadir › Añadir conector personalizado** y pega la dirección que aparece en Integraciones. Te pedirá iniciar sesión en FinanceMe y elegir el permiso.',
              'En **Claude Code**, **Claude Desktop** u otras aplicaciones: crea una **clave** y copia la configuración que te da Integraciones.',
            ],
          },
          {
            titulo: 'Permisos',
            lista: [
              '**Solo consultar**: lee meses, gastos, ingresos, cuentas y sus saldos, cuentas de ahorro y sus movimientos, recurrentes, los límites por categoría, las estadísticas, las reglas de importación, las líneas del **Plan**, los traspasos y la **conciliación** de cada mes.',
              '**Consultar y añadir**: además apunta gastos, ingresos, transferencias entre cuentas y aportaciones o retiradas de ahorro, **crea cuentas**, escribe el **saldo del banco** de un día, en Personal y en Hogar, con su cuenta, su fecha y el mes que le digas, e **importa extractos**: pásale el fichero del banco, te enseña lo que propone para cada movimiento y lo importa con lo que le corrijas, como el asistente de la cuenta.',
              '**Añadir, editar y eliminar**: además cambia y borra gastos, ingresos y movimientos de ahorro de los meses abiertos (todos sus campos: concepto, importe, categoría, **cuenta**, **fecha**, comentario, el mes al que pertenecen y si ya se ha cobrado o hecho), **divide un ingreso** entre varias cuentas, **bloquea y desbloquea meses** (siempre te pide permiso antes, y no deshace lo que decidiste al cerrarlos), cambia la **categoría** de gastos antiguos aunque su mes esté bloqueado, cambia y borra **traspasos**, cambia las líneas del **Plan** y el **inicio de mes** (y pasa lo ya apuntado a su mes; te pide confirmación antes), pone el límite de cada categoría y crea, cambia u olvida las **reglas de importación** (lo que se recuerda de cada movimiento del banco).',
              'En Hogar solo puede cambiar datos si tu usuario es editor o administrador. Revoca una clave o desconecta una aplicación cuando quieras.',
            ],
          },
        ],
      },
      {
        id: 'dos-pasos',
        titulo: 'Verificación en dos pasos',
        resumen: 'Protege tu cuenta con un código de tu móvil además de la contraseña.',
        icono: ShieldIcon,
        bloques: [
          {
            parrafos: ['Con la verificación en dos pasos (2FA), al iniciar sesión te pediremos tu contraseña y después un código de 6 cifras que cambia cada 30 segundos. Necesitas una aplicación de autenticación, como Google Authenticator, Microsoft Authenticator, 1Password o Authy.'],
          },
          {
            titulo: 'Cómo activarla',
            pasos: [
              'Ve a **Configuración › Cuenta** y pulsa **Activar** en la tarjeta **Verificación en dos pasos**.',
              'Escanea el código QR con tu aplicación, o escribe la clave a mano si no puedes escanearlo.',
              'Escribe el código de 6 cifras que te muestra la aplicación y pulsa **Activar**.',
              'Guarda los **10 códigos de recuperación** en un sitio seguro: no se volverán a mostrar.',
            ],
          },
          {
            titulo: 'Si pierdes el móvil',
            lista: [
              'En el inicio de sesión, pulsa **Usar un código de recuperación** y escribe uno de tus códigos. Cada código solo sirve una vez.',
              'Desde **Configuración › Cuenta** puedes generar 10 códigos nuevos; los anteriores dejan de valer.',
              'Si tampoco tienes los códigos, pide a un administrador que te quite la verificación desde **Configuración › Usuarios**.',
            ],
          },
          {
            titulo: 'Para administradores',
            lista: [
              'En **Configuración › Usuarios**, el botón del escudo de cada usuario permite **obligarle** a usar la verificación en dos pasos.',
              'Si es obligatoria y aún no la tiene, la próxima vez que entre tendrá que configurarla antes de seguir, y no podrá desactivarla.',
            ],
          },
        ],
      },
      {
        id: 'preguntas',
        titulo: 'Preguntas frecuentes',
        resumen: 'Dudas habituales y cómo resolverlas.',
        icono: HelpIcon,
        bloques: [
          { titulo: '¿Por qué el ahorro no cuenta como gasto?', parrafos: ['Porque el dinero sigue siendo tuyo: solo pasa de una cuenta a tu cuenta de ahorro. Es una transferencia, así que no aparece entre los gastos.'] },
          { titulo: 'No puedo cambiar nada en un mes', parrafos: ['Está **bloqueado**. Los meses pasados y los ya cerrados en Conciliar se bloquean; ábrelo con el candado del Mes. En Hogar, además, necesitas ser editor o administrador.'] },
          { titulo: 'No veo Hogar', parrafos: ['Hogar lo activa un **administrador**. Hasta entonces solo lo ven los administradores.'] },
          { titulo: 'Un movimiento sale en el mes que no es', parrafos: ['El mes de cada movimiento sale de su fecha y de tu **Inicio de mes** (Configuración › Inicio de mes). Si cobras o aportas a final de mes, haz que el mes empiece ese día.'] },
          { titulo: 'El saldo de una cuenta no cuadra con el banco', parrafos: ['Abre la cuenta y pulsa **Cuadrar**: con el saldo del banco de un día te dice desde cuándo buscar la diferencia. Revisa también que el **saldo inicial** sea de un día anterior a lo primero importado.'] },
          { titulo: 'He olvidado mi contraseña', parrafos: ['Pide a un administrador que te la restablezca desde **Configuración › Usuarios**.'] },
          { titulo: 'Un pago no sale en Avisos', parrafos: ['Solo salen los pagos con **fecha**. Añádesela en el Plan, en Previsto o en Recurrentes.'] },
        ],
      },
    ],
  },
];
