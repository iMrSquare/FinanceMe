<div align="center">
  <img src="img/logo_FinanceMe-fondo-blanco.png" alt="Logo de FinanceMe" width="96" />

  # FinanceMe

  Aplicación web de gestión financiera personal y del hogar. Registra gastos, ingresos, préstamos, pagos recurrentes y servicios (luz, agua) en cuentas con su saldo, con un plan mensual, límites por categoría, cuentas de ahorro, importación de extractos del banco, conciliación de cada mes con el banco, avisos de próximos pagos, estadísticas mes a mes y conexión con aplicaciones de IA.
</div>

---

> **Aviso de seguridad:** esta aplicación está pensada para uso en red local o privada. **No se recomienda exponerla directamente a internet** sin un proxy inverso con HTTPS, autenticación adicional y el hardening adecuado.

## 1. Instalación con Docker Compose

**Requisitos:** [Docker](https://docs.docker.com/get-docker/) y [Docker Compose](https://docs.docker.com/compose/install/).

Crea un `docker-compose.yml`:

```yaml
services:
  financeme:
    image: ghcr.io/imrsquare/financeme:latest
    container_name: financeme
    restart: unless-stopped
    ports:
      - "3000:3000"
    volumes:
      - ./data:/app/data
    env_file:
      - .env

  # Copia diaria de la base de datos en ./backups (ver «Copias de seguridad»)
  financeme-backup:
    image: ghcr.io/imrsquare/financeme:latest
    container_name: financeme-backup
    restart: unless-stopped
    command: ["/app/scripts/backup.sh", "--cada-dia"]
    volumes:
      - ./data:/data
      - ./backups:/backups
    env_file:
      - .env
    environment:
      DB_FILE: /data/financeme.db
      BACKUP_DIR: /backups
    healthcheck:
      disable: true
```

Para usar otro puerto en tu máquina, cambia solo el de la izquierda; por ejemplo, `"3019:3000"` deja la app en el puerto 3019.

Junto a él, crea un archivo `.env` (ver [Variables de entorno](#3-variables-de-entorno)) con al menos `JWT_SECRET` y tu zona horaria:

```bash
echo "JWT_SECRET=$(openssl rand -base64 48)" > .env
echo "TZ=Europe/Madrid" >> .env
```

Tienes todas las variables comentadas en [`.env.example`](.env.example).

Y levántalo:

```bash
docker compose up -d
```

La aplicación estará disponible en [http://localhost:3000](http://localhost:3000). Los datos se guardan en `./data/` (volumen local), así que persisten entre reinicios y actualizaciones.

La imagen incluye un *healthcheck*: tras unos segundos, `docker ps` muestra el contenedor como `(healthy)`.

Para actualizar a la última versión:

```bash
docker compose pull && docker compose up -d
```

Para pararla:

```bash
docker compose down
```

## 2. Valores por defecto de usuario y contraseña

En el primer arranque se crea automáticamente un usuario administrador:

| Campo      | Valor      |
|------------|------------|
| Usuario    | `admin`    |
| Contraseña | `admin123` |

⚠️ La app te obligará a cambiarla en el primer inicio de sesión antes de dejarte continuar.

## 3. Variables de entorno

| Variable     | Descripción                                                                | Requerida |
|--------------|-----------------------------------------------------------------------------|-----------|
| `JWT_SECRET` | Secreto para firmar los tokens de sesión. Mínimo 32 caracteres aleatorios. Si falta o es el de ejemplo, la app genera uno aleatorio y lo guarda en `data/.jwt-secret`. | Recomendada |
| `HTTPS`      | Poner a `true` solo si el tráfico llega directamente por HTTPS sin proxy. Por defecto `false`. | No |
| `APP_URL`    | Dirección pública de la app (p. ej. `https://finanzas.example.com`). Se usa para conectar la IA por OAuth y, si empieza por `https://`, las cookies de sesión solo viajan por HTTPS. | No |
| `TZ`         | Zona horaria del servidor, usada para decidir qué pagos son «hoy» y «mañana» en las notificaciones (p. ej. `Europe/Madrid`). Por defecto, UTC. | Recomendada |
| `AVISOS_HORA` | Hora (0–23) a partir de la cual se envían las notificaciones del día. Por defecto `9`. | No |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Claves para las notificaciones push. Si no se indican, se generan solas la primera vez y se guardan en la base de datos. | No |
| `VAPID_SUBJECT` | Contacto del administrador para los servicios push (`mailto:tu@correo` o una URL `https://`). Si no se indica, se usa la dirección https desde la que se abre FinanceMe. Apple rechaza los envíos sin un contacto válido (no valen `localhost` ni dominios `.local`). | Recomendada |
| `AVISOS_DISABLED` | Poner a `true` para desactivar el envío de notificaciones. | No |
| `UPDATE_CHECK` | Poner a `false` para que el servidor no consulte GitHub en busca de versiones nuevas. | No |
| `BACKUP_HORA` | Hora de la copia diaria de la base de datos (`HH:MM`, en la zona `TZ`). Por defecto `03:30`. | No |
| `BACKUP_DIARIAS` / `BACKUP_SEMANALES` | Cuántas copias diarias y semanales se guardan. Por defecto `7` y `4`. | No |
| `BACKUP_DIA_SEMANAL` | Día de la copia semanal: `1` = lunes … `7` = domingo. Por defecto `7`. | No |

## 4. Primer acceso

1. Abre [http://localhost:3000](http://localhost:3000) desde el mismo equipo, o `http://<IP-de-tu-servidor>:3000` desde otro dispositivo de tu red local.
2. Inicia sesión con las credenciales por defecto (`admin` / `admin123`) y cambia la contraseña cuando se te solicite.
3. Cambia entre **Personal** (tus finanzas) y **Hogar** (gastos compartidos de la casa) desde el menú lateral; en el móvil, desde el menú de tu cuenta. Hogar lo activa el administrador la primera vez que lo abre.
4. Prepara la base en este orden, en Personal y en Hogar (cada paso aprovecha el anterior):
   - **Cuentas** (en **Ajustes**): tus bancos, con su saldo inicial, saldo de hoy y proyectado, gráfica y movimientos; marca cuál es la **principal**. Tu dinero apartado va en **cuentas de ahorro**, con su objetivo si quieres. Las transferencias entre tus cuentas no cuentan como gasto ni ingreso.
   - **Categorías y reglas**: las categorías se ordenan en **grupos** con color e icono, y se pueden cerrar o fusionar. Las reglas clasifican solas lo que importas, también por importe, día o sentido. En Hogar, **Luz** y **Agua** son categorías del sistema: cada factura del módulo **Suministros** completa su gasto en el mes.
   - **Plan**: lo que entra y sale cada mes. **Previsto** (ingresos, gastos fijos y ahorro, con su cuenta y su día), **Recurrentes** (suscripciones, seguros y préstamos), **Límites por categoría** y el **Reparto por cuenta**, que dice cuánto mover a cada cuenta.
   - **Mes**: nace vacío; al crearlo puedes **rellenarlo con el Previsto**, que entra como pendiente. Si cobras a final de mes, abre tu nómina en la cuenta principal y marca **Ingreso que inicia el mes**: el mes siguiente empezará ese día.
   - **Importar**: sube el extracto de cada cuenta (CSV o Excel de Revolut, también los pockets, BBVA, Cajamar y otros). Cada movimiento va a su mes, completa su línea del Previsto si la hay, no se duplica y la app recuerda cómo lo clasificas.
   - **Conciliar**: comprueba el mes con el saldo del banco, revisa lo que falta y ciérralo. Lo que sobra se queda en cuenta o se reparte entre tus cuentas de ahorro.
5. Recomendado: activa la **verificación en dos pasos** en **Configuración › Cuenta**. Desde **Configuración › Usuarios**, el administrador puede hacerla obligatoria para cada usuario.

En **Ayuda** tienes la guía de cada sección y las preguntas frecuentes.

## 5. Avisos y notificaciones

La sección **Avisos** (en Personal y en Hogar) muestra los pagos de este mes y del siguiente: los gastos del Previsto con fecha y los Recurrentes con fecha de cobro, hasta su fecha de fin y salvo en los meses que hayas excluido. Desde ahí puedes activar las **notificaciones en cada dispositivo**; se envían la víspera y el mismo día de cada pago, a partir de la hora indicada en `AVISOS_HORA`.

Requisitos del navegador:

- **HTTPS obligatorio.** Los navegadores solo permiten notificaciones en páginas servidas por HTTPS (o desde `localhost`). Si accedes por `http://<IP>:3000`, pon delante un proxy inverso con certificado (Caddy, Nginx Proxy Manager, Traefik, Tailscale Serve…).
- **iPhone / iPad:** iOS 16.4 o superior y la app **instalada en la pantalla de inicio** (Safari → Compartir → «Añadir a pantalla de inicio»). Después, abre FinanceMe desde el icono y actívalas en Avisos.
- **Android y escritorio:** Chrome, Edge, Firefox o Safari recientes.

Configura `TZ` con tu zona horaria para que «hoy» y «mañana» coincidan con tu calendario. Las claves VAPID se generan solas; si cambias de servidor sin conservar la carpeta `data/`, tendrás que volver a activar las notificaciones en cada dispositivo.

## 6. Conectar una aplicación de IA

En **Configuración › Integraciones** puedes conectar Claude, ChatGPT u otra IA compatible con MCP para que consulte tus meses, gastos, cuentas, huchas, presupuesto y estadísticas, o apunte, cambie y borre gastos, ingresos, transferencias y movimientos de huchas por ti, en Personal y en Hogar (con su concepto, cuenta, fecha y mes), o divida un ingreso entre varias cuentas. También puede ajustar tus datos: crear cuentas, guardar el saldo del banco, corregir traspasos, cambiar el inicio de mes o editar el Plan. Y puede importar el extracto de una cuenta: te enseña lo que propone para cada movimiento e importa lo que le confirmes. Cada conexión es de **solo consultar**, de **consultar y añadir** o de **añadir, editar y eliminar** (en meses abiertos; para cambiar uno bloqueado te pide permiso para desbloquearlo y lo vuelve a bloquear al acabar), y puedes revocarlas cuando quieras.

- **Con una clave** (Claude Code, Claude Desktop, Cursor, VS Code…): crea una clave en Integraciones y copia la configuración que te muestra. Funciona dentro de tu red local.
- **Iniciando sesión** (claude.ai, ChatGPT): en claude.ai, ve a **Plugins › Añadir › Añadir conector personalizado** y pega la URL `https://<tu-dominio>/api/mcp`; luego autoriza el acceso en FinanceMe. Necesita la app publicada en internet con HTTPS (proxy inverso, Cloudflare Tunnel, Tailscale Funnel…). Si la dirección que ves en Integraciones no es la pública, define `APP_URL` en el `.env`.

La IA llega a tu parte Personal y al Hogar si tienes acceso; en el Hogar solo puede añadir si tu usuario es editor o administrador.

## 7. Actualizaciones

Cada 12 horas el servidor consulta la última versión publicada en [GitHub Releases](https://github.com/iMrSquare/FinanceMe/releases). Si hay una más reciente, los administradores ven el aviso junto a la versión en el menú y, en **Configuración › Actualizaciones**, las novedades y los comandos para actualizar:

```bash
docker compose pull
docker compose up -d
```

Tus datos, en la carpeta `data/`, se conservan. Tras actualizar, quien tenga la aplicación abierta verá el aviso «FinanceMe se ha actualizado» con un botón para recargar.

La comprobación solo lee la API pública de GitHub. Se desactiva con `UPDATE_CHECK=false`.

> **Si vienes de v1.x:** desde la v0.1.4 las versiones se numeran 0.1.x (v1.2.0 pasó a ser v0.1.3). Una instalación en v1.2.0 no avisará de las nuevas: actualízala a mano una vez con los comandos de arriba.

> **Si vienes de v0.2.2 o anterior: el modelo único.** Haz antes una copia (ver [Copias de seguridad](#8-copias-de-seguridad)). La primera vez que arranca, la v0.2.3 copia los datos de Personal y Hogar a unas tablas comunes y comprueba al céntimo que los saldos y los totales de cada mes salen iguales. Antes guarda `data/financeme-antes-modelo-unico.db`. Si algo no cuadra (por ejemplo, un gasto con una cuenta que ya no existe), no arranca: deja en `data/` el informe `informe-modelo-unico.txt` y la plantilla `decisiones-modelo-unico.json`. Rellena la plantilla y vuelve a arrancar. Puedes probarlo antes sobre una copia, sin escribir nada:
>
> ```bash
> cp data/financeme.db data/financeme.prueba.db
> npm run migrar -- --dry-run --db data/financeme.prueba.db
> ```
>
> Las tablas antiguas (`personal_*`, `gastos`, `ingresos`, `huchas`…) se quedan en la base de datos, intactas y sin usar, por si hiciera falta volver atrás. Se borrarán en una versión posterior. Las copias JSON de Exportar de versiones anteriores ya no se pueden importar: para recuperar datos antiguos, restaura una copia de la base de datos.

## 8. Copias de seguridad

El servicio `financeme-backup` del `docker-compose.yml` copia cada día la base de datos en `./backups`, una carpeta aparte de `./data`:

- `backups/financeme-AAAA-MM-DD.db`: las 7 últimas copias diarias.
- `backups/semanal/financeme-AAAA-MM-DD.db`: las 4 últimas semanales (la del domingo).

La copia se hace con `sqlite3 .backup`, que es consistente aunque la app esté escribiendo, y se comprueba con `PRAGMA integrity_check` antes de guardarla. La hora y el número de copias se cambian en el `.env` (ver [Variables de entorno](#3-variables-de-entorno)). El servicio escribe en su registro cada copia: `docker compose logs financeme-backup`.

Para hacer una copia ahora (por ejemplo, antes de actualizar):

```bash
docker compose exec financeme-backup /app/scripts/backup.sh
```

Sin Docker, desde la carpeta del repositorio, `scripts/backup.sh` hace lo mismo con `./data/financeme.db` (necesita `sqlite3`).

**Restaurar una copia:**

```bash
docker compose stop financeme
mv data/financeme.db data/financeme.db.roto
rm -f data/financeme.db-wal data/financeme.db-shm
cp backups/financeme-2026-12-08.db data/financeme.db
docker compose start financeme
```

Borra los archivos `-wal` y `-shm` antes de copiar: son de la base de datos anterior y no deben mezclarse con la copia.

## 9. Imágenes de la aplicación

<table>
  <tr>
    <td><img src="img/01-personal-resumen.png" alt="Personal · Resumen, tema claro" width="400"/></td>
    <td><img src="img/02-hogar-mes.png" alt="Hogar · Mes, tema oscuro" width="400"/></td>
  </tr>
  <tr>
    <td align="center"><sub>Personal · Resumen (claro)</sub></td>
    <td align="center"><sub>Hogar · Mes (oscuro)</sub></td>
  </tr>
  <tr>
    <td><img src="img/03-personal-estadisticas.png" alt="Personal · Estadísticas, tema oscuro" width="400"/></td>
    <td><img src="img/04-hogar-presupuesto.png" alt="Hogar · Previsto, tema claro" width="400"/></td>
  </tr>
  <tr>
    <td align="center"><sub>Personal · Estadísticas (oscuro)</sub></td>
    <td align="center"><sub>Hogar · Previsto (claro)</sub></td>
  </tr>
</table>

---

## Licencia

MIT — ver [LICENSE](LICENSE).
