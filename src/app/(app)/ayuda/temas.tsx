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
              '**Editor**: apunta y cambia gastos, ingresos, previsto, módulos y categorías de Hogar.',
              '**Visor**: consulta Hogar sin poder cambiar nada.',
            ],
          },
          {
            titulo: 'El menú',
            lista: [
              'Arriba, **Resumen**, **Mes** y **Previsto**: lo que usarás cada día.',
              '**Módulos**: Presupuesto, Huchas, Recurrentes, Estadísticas y, en Hogar, Suministros.',
              '**Ajustes**: Categorías y Cuentas.',
              'Abajo, **Avisos**, **Configuración** y esta **Ayuda**. El botón junto al logo contrae el menú y deja solo los iconos.',
              'En el móvil, las secciones están en la barra de abajo, y el cambio entre Personal y Hogar, en el menú de tu avatar.',
            ],
          },
        ],
      },
      {
        id: 'empezar-pasos',
        titulo: 'Por dónde empezar',
        resumen: 'Los pasos, en orden, para dejar la aplicación lista en unos minutos.',
        icono: TargetIcon,
        bloques: [
          {
            parrafos: ['Sigue este orden: cada paso usa lo que preparaste en el anterior, y así el Previsto y el Mes casi se rellenan solos.'],
            pasos: [
              '**Cuentas y categorías.** En Ajustes › Cuentas crea tus cuentas con el saldo que tienen hoy y marca cuál es la **principal** (donde cobras). En Ajustes › Categorías crea en qué gastas (súper, coche, ocio…). Las usarás en todo lo demás.',
              '**Recurrentes.** Añade los pagos que se repiten: suscripciones, seguros, cuotas, y los préstamos con su fecha de fin.',
              '**Huchas.** Crea tus huchas con lo que ya tienes ahorrado y, si quieres, un objetivo.',
              '**Previsto.** Ya tendrá buena parte hecha: tus recurrentes y lo que toca aportar a las huchas con objetivo aparecen solos. Añade tus ingresos y gastos fijos (nómina, alquiler…) con su cuenta y su fecha, y el ahorro previsto.',
              '**Mes.** Crea el mes e importa el Previsto: se rellena con todo lo anterior.',
              'Durante el mes, apunta lo que gastas o **importa el extracto** del banco desde su cuenta, y marca lo que ya ha venido. Si cobras a final de mes, marca tu nómina como **Ingreso que inicia el mes**.',
              'Al acabar el mes, **ciérralo** y decide qué hacer con lo que sobró.',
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
        resumen: 'Tu mes de un vistazo: tus cuentas, lo que entra y sale, el presupuesto, el ahorro y los próximos pagos.',
        icono: GridIcon,
        bloques: [
          {
            parrafos: [
              'Arriba están las cifras del mes. **Dinero en cuentas** es el saldo de hoy de todas tus cuentas y cuánto quedará con lo pendiente. **Ingresos** y **Gastos** comparan con el mes anterior; bajo los gastos ves cuánto falta por venir y, en Hogar, bajo los ingresos, la aportación de cada persona. **Presupuesto** es lo gastado frente a tu límite, **Ahorro** lo aportado frente a lo previsto, y **Total ahorrado** lo que hay en tus huchas. Toca cualquier cifra para ir a su sección.',
              'Debajo están el **calendario** del mes con los cobros de cada día, los **próximos pagos**, la gráfica de ahorro y las categorías en las que más gastas. En Hogar también aparecen los registros de luz y agua.',
            ],
          },
        ],
      },
      {
        id: 'presupuesto',
        titulo: 'Previsto',
        resumen: 'Tus ingresos y gastos fijos de cada mes. Es la base del Mes.',
        icono: ReceiptIcon,
        bloques: [
          {
            parrafos: [
              'El **Previsto** (antes, Presupuesto) reúne lo que esperas cada mes: tus **ingresos fijos** (nómina…), tus **gastos fijos** (alquiler, seguros…) con su categoría, y el **ahorro previsto**. Ingresos y gastos llevan su **cuenta** y su **fecha** (el día del mes en que se cobran), que pasan tal cual a cada Mes y a Avisos. Al crear un Mes, todo esto se copia en él.',
              'Las filas **Modulares** vienen de tus módulos: los Recurrentes y lo que toca aportar a las huchas con objetivo. No se editan aquí, sino en su módulo.',
              'Lo que termina en una fecha (un préstamo, la hipoteca…) se apunta en **Recurrentes** con su fecha de fin.',
            ],
          },
          {
            titulo: 'Ahorro previsto',
            parrafos: [
              'El ahorro no es un gasto. En **Ahorro previsto** indicas cuánto quieres apartar cada mes en cada hucha. Al crear el Mes entra como aportación **pendiente**, que marcas cuando la haces.',
              'Arriba ves cuánto **queda en cuenta** tras los gastos fijos y el ahorro previsto.',
            ],
          },
        ],
      },
      {
        id: 'presupuesto-categorias',
        titulo: 'Presupuesto',
        resumen: 'Cuánto quieres gastar como máximo en cada categoría, mes a mes.',
        icono: PieIcon,
        bloques: [
          {
            parrafos: [
              'Con **Crear presupuesto** eliges las categorías que quieres controlar ese mes (comida, ocio, ropa…) y escribes cuánto prevés gastar como máximo en cada una. Arriba ves el **total previsto del mes**.',
              'En cada categoría ves lo gastado en el Mes **de** lo previsto, una barra y lo que **queda** o cuánto **te pasas**. Lo que gastas en categorías que no están en el presupuesto sale aparte, en **Fuera del presupuesto**, con un botón para añadirlas.',
              'Para cambiar importes, añadir o quitar categorías, usa **Editar presupuesto** o el lápiz de cada fila. Las categorías tratadas como transferencia o ignoradas no entran.',
              'Con **Con la media de 6 meses** el presupuesto se crea ya relleno con lo que gastaste de media en cada categoría los últimos 6 meses (o los 3 últimos, si aún no hay 6). Al crearlo o editarlo, **Rellenar con la media** hace lo mismo con las categorías elegidas.',
              'Con **Copiar mes anterior** traes las categorías e importes del último mes que tenga presupuesto. Si el mes ya tiene uno, te pregunta antes de sustituirlo.',
              'No confundirlo con el **Previsto**: el Previsto son tus ingresos y gastos fijos, que se copian en cada Mes; el Presupuesto es un límite para lo que gastas en cada categoría.',
            ],
          },
        ],
      },
      {
        id: 'mes',
        titulo: 'Mes',
        resumen: 'Donde apuntas lo que de verdad entra, sale y ahorras cada mes.',
        icono: CalendarIcon,
        bloques: [
          {
            parrafos: [
              'Al crear un mes puedes **importar el Previsto**: se rellena con tus fijos, tus recurrentes y el ahorro previsto.',
              'Apunta cada gasto e ingreso con su fecha, categoría y cuenta. En Hogar, las aportaciones de cada persona también llevan su fecha y su cuenta. Marca el **check** de un gasto cuando el cargo ya haya venido; con **Solo pendientes** ves lo que falta por llegar.',
              'En el bloque **Huchas** apuntas lo que apartas o sacas de cada hucha. El ahorro no cuenta como gasto.',
              'Para cambiar o borrar una línea, tócala: se abre con los botones **Guardar** y **Eliminar**. En pantallas anchas también tienes el lápiz y la papelera al final de la fila.',
            ],
          },
          {
            titulo: 'Bloqueo y borrado',
            lista: [
              'El **candado** bloquea el mes para que no se cambie por error. Los meses pasados se bloquean solos.',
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
              'Abre la cuenta en **Ajustes › Cuentas**, pulsa **Importar extracto** y sube el extracto de esa cuenta en **CSV o Excel**. Reconoce los formatos de **Revolut**, **BBVA** y **Cajamar**.',
              'Cada movimiento va al **Mes de su fecha**, aunque el extracto traiga varios meses. Si un mes aún no existe, se crea con su Previsto, como al crearlo a mano. Los **meses bloqueados** no se tocan: se avisa de cuántos movimientos se quedan fuera. Con **No importar este mes** dejas fuera un mes entero.',
              'Si cobras a final de mes, en **El mes empieza** elige **al cobrar** tu nómina (uno de los ingresos del Previsto): desde ese cobro, todo va al mes siguiente. Por ejemplo, si cobras el 30 de noviembre, lo de ese día en adelante va a Diciembre. Si un mes no aparece el cobro, se usa el día que elijas. Se recuerda para la próxima vez y solo afecta a la importación.',
              'Antes de guardar, revisas cada movimiento y eliges qué hacer con él: apuntarlo como gasto o ingreso, como aportación a una hucha, como **transferencia** a otra de tus cuentas, o ignorarlo. Lo nuevo se apunta en la cuenta del extracto. Si el concepto nombra otra de tus cuentas, se propone como transferencia (o como aportación, si es la cuenta de una hucha).',
            ],
          },
          {
            titulo: 'Sin duplicados',
            lista: [
              'Si un movimiento coincide con algo ya apuntado (mismo importe y fecha parecida), se marca como **ya venido** y se ajusta el importe real, en lugar de apuntarlo dos veces.',
              'Una transferencia que ya entró con el extracto de la otra cuenta se marca como **ya registrada**: no se apunta dos veces.',
              'La aplicación **recuerda la categoría** de cada concepto y las huchas de tus movimientos de ahorro, para la próxima vez.',
            ],
          },
        ],
      },
      {
        id: 'cierre',
        titulo: 'Queda en cuenta y cierre del mes',
        resumen: 'Cuánto dinero te queda y qué hacer con lo que sobra al acabar el mes.',
        icono: LockIcon,
        bloques: [
          {
            parrafos: [
              '**Queda en cuenta** = saldo del mes anterior + ingresos − gastos − ahorro neto. El ahorro no es un gasto: es dinero que pasa de tu cuenta a tus huchas.',
              'Cuando acaba un mes, la tarjeta **«Cierra…»** del menú lateral te recuerda cerrarlo. Al cerrarlo decides qué hacer con lo que sobró: **dejarlo en cuenta** (lo que sale elegido) o mandarlo **a huchas**, repartiéndolo entre varias si quieres con **Añadir otra hucha**.',
              'Lo que se queda en cuenta pasa al mes siguiente. No es un ingreso ni cambia el saldo de tus cuentas (ese dinero ya estaba en ellas): solo se suma a lo que **queda en cuenta**. En el Mes lo ves aparte: **Resultado del mes** es solo ese mes (ingresos − gastos − ahorro) y la cifra **De noviembre** (o del mes que toque) es lo que arrastras; las dos juntas dan lo que queda en cuenta. Al cerrar, se decide sobre el total. Si el mes acabó en negativo, puedes cubrirlo retirando de una o varias huchas.',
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
              'Aquí están los pagos de este mes y del siguiente que tienen fecha, sacados del **Previsto** y de **Recurrentes**. El número naranja del menú cuenta los de los próximos 7 días; en el escritorio, Avisos te explica qué pagos lo forman.',
              'Activa las **notificaciones** en Avisos y te avisaremos en ese dispositivo la víspera y el mismo día de cada pago. Se activan en cada dispositivo por separado.',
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
        id: 'huchas',
        titulo: 'Huchas',
        resumen: 'Tu dinero apartado, separado por objetivos: emergencias, vacaciones, coche…',
        icono: PiggyIcon,
        bloques: [
          {
            parrafos: [
              'Cada hucha guarda un dinero apartado con su **saldo**. Al crearla, indica cuánto hay hoy en ella y elige su **icono**, de la misma biblioteca que las categorías.',
              'Puede tener un **objetivo** con importe y, si quieres, fecha. Con fecha, lo que toca aportar al mes aparece como fila Modular en el Previsto.',
              'Las aportaciones y las retiradas se apuntan en el **Mes**, en el bloque Huchas, y actualizan el saldo al momento.',
              'Con el botón de **movimientos** de cada hucha ves todas sus aportaciones y retiradas mes a mes, y puedes **añadir**, **cambiar** o **eliminar** las de cualquier mes. Si el mes está **bloqueado**, te avisa antes de guardar: el cambio altera su balance y lo que queda en cuenta en los meses siguientes.',
              'La **meta del año** cuenta lo aportado menos lo retirado de todas las huchas durante el año.',
              'En Personal, una hucha puede estar en una **cuenta** (por ejemplo, un pocket de Revolut). Aportar a ella pasa el dinero de la cuenta principal, o de la que elijas en el movimiento, a la de la hucha.',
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
              'Eliges si van al Previsto y al Mes **en una sola línea** (prorrateados si no son mensuales) o **uno a uno**. Si van en una sola línea, puedes marcar los que quieras **en su propia línea**, con su categoría y su cuenta. También salen en Avisos.',
              'Con una **fecha de fin** (préstamos, hipoteca, cuotas de una compra…) se añaden al Mes hasta ese mes incluido. Después quedan como **Terminado**: ya no cuentan en el Previsto, el Mes ni los avisos, y puedes borrarlos cuando quieras.',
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
              '**Luz** y **Agua** son categorías fijas del sistema (grupo Suministros). Crea un **recurrente** con la categoría Luz o Agua y un importe previsto: en el Mes será una previsión.',
              'Con fecha de cobro, el importe del registro pasa solo al **Mes** de esa fecha y completa el gasto de su categoría (la previsión del recurrente o uno que ya hayas apuntado con esa categoría); si no hay ninguno, se añade como gasto. Así no lo apuntas dos veces.',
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
        id: 'cuentas',
        titulo: 'Cuentas',
        resumen: 'El saldo de cada cuenta, con sus gastos, ingresos y transferencias.',
        icono: BankIcon,
        bloques: [
          {
            parrafos: [
              'Cada cuenta (banco, tarjeta, efectivo…) tiene un **tipo** y un **saldo inicial** al empezar un día. Desde esa fecha, su saldo cambia con los gastos e ingresos del Mes que llevan esa cuenta, con las transferencias y con las huchas que están en otra cuenta.',
              'En **Cuentas** ves el saldo de hoy de cada una y el **proyectado**, que suma lo que está pendiente de cobrar y pagar. Al abrir una cuenta ves la gráfica de su saldo y sus movimientos con el saldo tras cada uno. Arriba eliges el **periodo** (el mes, 3, 6 o 12 meses, el año, todo o unas fechas), como en Estadísticas.',
              'Toca el **concepto** de un movimiento para abrirlo y cambiarlo.',
              'Una **transferencia** entre tus cuentas no es un gasto ni un ingreso: solo mueve el saldo de las dos. Si el dinero va a otra persona, apúntalo como gasto.',
              'La **cuenta principal** es la cuenta por defecto de los ingresos nuevos y de la que salen las aportaciones a huchas que están en otra cuenta.',
              'Lo que no tiene cuenta no cuenta en ningún saldo. Puedes elegir su cuenta en el Mes o pasarlo todo a la principal desde Cuentas.',
              'Si cobras a final de mes, abre el ingreso (la nómina, por ejemplo) en los movimientos de tu **cuenta principal** y activa **Ingreso que inicia el mes de…**. Solo los ingresos con fecha de la cuenta principal pueden iniciar el mes. Desde ese día empieza el mes siguiente. Lo ya apuntado desde ese día (de todas las cuentas) pasa a ese mes, completando lo que esperaba el Previsto, y al importar extractos el mes también empezará ese día. Funciona igual en Personal y en Hogar. Los meses bloqueados no se tocan.',
              'En **Hogar** funcionan igual: las cuentas son los bancos con los que paga la casa, y las **aportaciones** de cada persona entran en la cuenta principal. Los gastos y aportaciones se apuntan en el Mes; desde la cuenta puedes añadir transferencias. Solo los editores y administradores pueden cambiarlas.',
            ],
          },
        ],
      },
      {
        id: 'categorias',
        titulo: 'Categorías',
        resumen: 'Las etiquetas que usas al apuntar cualquier gasto o ingreso.',
        icono: TagsIcon,
        bloques: [
          {
            parrafos: [
              'Crea las **categorías** que usarás en el Previsto, el Mes, el Presupuesto y las Estadísticas. Cada categoría lleva un **icono** y un **color** que verás en toda la aplicación.',
              'Ordena las categorías en **grupos** (Vivienda, Transporte, Ocio…), cada uno con su color e icono. Pliega un grupo para verlo más recogido y cambia su orden con las flechas. Al borrar un grupo, sus categorías quedan «Sin grupo».',
              'Opciones de cada categoría: **Tratar como transferencia** (movimientos entre tus cuentas: no cuentan como gasto en las Estadísticas), **Ignorar en los informes** (se quedan en el Mes, pero no salen en las Estadísticas ni en el Resumen) y **Ocultar** (no sale al elegir categoría; lo ya apuntado la conserva).',
              'En Hogar, **Luz** y **Agua** son categorías del sistema: las completan las facturas del módulo Suministros y no se pueden borrar ni renombrar.',
              'Personal y Hogar tienen sus propias categorías y grupos. Los bancos son tus **Cuentas**, en Ajustes › Cuentas.',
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
        titulo: 'Configuración',
        resumen: 'Tu perfil, tu cuenta, el tema y tus copias de seguridad.',
        icono: SettingsIcon,
        bloques: [
          {
            lista: [
              '**Perfil**: tu foto, tu nombre y tu usuario.',
              '**Cuenta**: cambia tu contraseña, y activa la verificación en dos pasos.',
              '**Tema**: el tema, el modo claro, oscuro o el del sistema, el color de acento y qué espacio se abre al iniciar sesión.',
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
              '**Solo consultar**: lee meses, gastos, ingresos, cuentas y sus saldos, huchas y sus movimientos, recurrentes, el presupuesto, las estadísticas y las reglas de importación.',
              '**Consultar y añadir**: además apunta gastos, ingresos, transferencias entre cuentas y movimientos de huchas, en Personal y en Hogar, con su cuenta, su fecha y el mes que le digas, e **importa extractos**: pásale el fichero del banco, te enseña lo que propone para cada movimiento y lo importa con lo que le corrijas, como el asistente de la cuenta.',
              '**Añadir, editar y eliminar**: además cambia y borra gastos, ingresos y movimientos de huchas de los meses abiertos (todos sus campos: concepto, importe, categoría, **cuenta**, **fecha**, comentario, el mes al que pertenecen y si ya se ha cobrado o hecho), **divide un ingreso** entre varias cuentas, **bloquea y desbloquea meses** (siempre te pide permiso antes, y no deshace lo que decidiste al cerrarlos), cambia la **categoría** de gastos antiguos aunque su mes esté bloqueado, pone el presupuesto de cada categoría y crea, cambia u olvida las **reglas de importación** (lo que se recuerda de cada movimiento del banco).',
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
          { titulo: '¿Por qué el ahorro no cuenta como gasto?', parrafos: ['Porque el dinero sigue siendo tuyo: solo pasa de tu cuenta a una hucha. Por eso resta de lo que **queda en cuenta**, pero no aparece entre los gastos.'] },
          { titulo: 'No puedo cambiar nada en un mes', parrafos: ['Está **bloqueado**. Los meses pasados se bloquean solos; ábrelo con el candado del Mes. En Hogar, además, necesitas ser editor o administrador.'] },
          { titulo: 'No veo Hogar', parrafos: ['Hogar lo activa un **administrador**. Hasta entonces solo lo ven los administradores.'] },
          { titulo: 'He olvidado mi contraseña', parrafos: ['Pide a un administrador que te la restablezca desde **Configuración › Usuarios**.'] },
          { titulo: 'Un pago no sale en Avisos', parrafos: ['Solo salen los pagos con **fecha**. Añádeselo en el Previsto o en Recurrentes.'] },
        ],
      },
    ],
  },
];
