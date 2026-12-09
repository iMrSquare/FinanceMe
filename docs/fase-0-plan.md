# Fase 0 · Modelo único: plan y mapeo

Rama `fase-0-modelo-unico`. Trabajo contra `data/financeme.prod-copia.db`.

## 0. Lo que he visto en tu copia local

| | Personal Jose (user 2) | Personal Gema (user 3) | Hogar |
| --- | --- | --- | --- |
| Meses | 7 (jun–dic 2026) | 6 | 17 (ago 2025–dic 2026) |
| Gastos / ingresos | 143 / 21 | 98 / 13 | 401 / 37 |
| Cuentas | BBVA, Revolut, Trade Republic | Imagin, Revolut, Cajamar, Myinvestor | BBVA, Cajamar, Revolut, Revolut Ahorro |
| Huchas | PIA Intensa, PIA Axa, Trade Republic (ninguna con `cuenta_id`) | 5 (ninguna con `cuenta_id`) | Revolut Ahorro (sin `cuenta_id`) |

**Esta copia no es la de tu servidor.** Con el código actual salen saldos que no se parecen a la referencia de la fase. Por ejemplo, Hogar Revolut sale a 20.197,47 € (esperado: 623,46 €) y PIA Axa a 1.200 € (esperado: 600 €). Además, todas las cuentas personales tienen saldo inicial 0 y la última comprobación de versión es de la v0.2.0. Antes de la migración real necesito una copia reciente del servidor (ver «Qué necesito de ti»).

Datos que la migración tiene que resolver:
- **Nombres de cuenta que no casan:** un gasto del Hogar (Internet, mayo de 2026) está en «Revolut Conjunta», que no existe. Lo demás que no casa está vacío (`banco` NULL): 183 gastos del Hogar, 58 gastos y 13 ingresos de Gema, y algunos fijos y recurrentes. Esas líneas no tienen cuenta, y así deben seguir.
- **Hucha y cuenta con el mismo nombre:** Trade Republic (Personal de Jose) y Revolut Ahorro (Hogar). Ninguna de las dos huchas tiene `cuenta_id`.
- **Cuenta BBVA del Hogar:** solo tiene 18 gastos, todos «Prestamo BBVA» de 120,72 € (uno por mes). Es la copia de tu BBVA personal.
- **Aportaciones al Hogar:** el campo `inquilino` vale «Jose», «Gema», «Jose - BBVA», «Jose - Conjunta» y «Devoluciones Gastos Notaria». En septiembre, octubre y noviembre la aportación de Jose (782,69 / 805,91 / 772,84) no coincide con «Casa» 700 en Personal, así que esos pares no saldrán automáticos.

## 1. Esquema nuevo

Uno con lo que proponía la fase, con estos ajustes:

1. **Choque de nombres.** `meses` y `categorias` ya existen (son del Hogar). Propongo renombrar las antiguas a `hogar_meses_v1` y `hogar_categorias_v1` dentro de la migración, para que las nuevas tengan el nombre limpio que usan las Fases 1 y 2. Los datos antiguos no se tocan. La única pega: la v0.2.2 deja de funcionar sobre una base de datos ya migrada, así que volver atrás es restaurar la copia que la migración hace antes de empezar.
2. **`movimientos.cuenta_id` admite NULL** («sin cuenta», como hoy). No me invento cuentas para las 250 líneas que no la tienen. La pantalla «Asignar sin cuenta» sigue existiendo.
3. **Se mantiene la regla actual de «realizado».** Un gasto cuenta en el saldo actual si es de un mes pasado o está cobrado. Un ingreso sin fecha cuenta desde su mes, y uno con fecha, desde esa fecha. Si lo cambiara aquí, cambiarían los saldos, y la fase exige que salgan iguales. Lo replanteamos en la Fase 1/2.
4. **Luz y agua:** `registro_luz` y `registro_agua` no tienen pareja en Personal y se quedan como están. `movimientos` lleva `registro_tipo`, `registro_id` e `importe_previsto`.
5. **Ámbito Personal opcional:** se crea para los usuarios que ya tienen algo en `personal_*` (hoy, los dos). Un usuario sin Personal ve solo el Hogar, con un botón «Empezar a usar Personal».

```
ambitos      id, tipo ('personal'|'hogar'), nombre, user_id (dueño si es personal), ajustes JSON, creado
miembros     id, ambito_id, user_id, rol ('ver'|'editar'), nombre_visible        UNIQUE(ambito_id, user_id)
cuentas      id, ambito_id, nombre, color, tipo, saldo_inicial, fecha_saldo, principal, suma_en_total,
             objetivo, fecha_objetivo, icono, orden                              UNIQUE(ambito_id, nombre)
grupos       id, ambito_id, nombre, color, icono, orden
categorias   id, ambito_id, nombre, color, icono, grupo_id, oculta, transferencia, ignorar, sistema
             UNIQUE(ambito_id, nombre)
meses        id, ambito_id, anio, mes, bloqueado, autobloqueado, cierre          UNIQUE(ambito_id, anio, mes)
movimientos  id, ambito_id, mes_id, tipo ('gasto'|'ingreso'|'traspaso'), cuenta_id NULL, contracuenta_id NULL,
             fecha NULL, importe (>0), concepto, categoria_id NULL, miembro_id NULL, realizado, comentario,
             enlace_id NULL, enlace_tipo NULL ('aportacion'|'pagado_por_mi'), huella NULL,
             origen ('manual'|'importado'|'ia'|'previsto'), registro_tipo, registro_id, importe_previsto,
             legado (tabla:id de origen, para la verificación y para deshacer)
plan         id, ambito_id, tipo ('gasto'|'ingreso'|'traspaso'), concepto, importe, periodicidad, meses,
             dia_cobro, cuenta_id, contracuenta_id, categoria_id, fin, aparte, registro_tipo, comentario, orden
plan_auto    id, ambito_id, tipo, cuenta_id, categoria_id, redondeo, desglose    (el antiguo presupuesto_auto)
presupuestos id, ambito_id, anio, mes, categoria_id, importe                     UNIQUE(ambito_id, anio, mes, categoria_id)
reglas       id, ambito_id, clave, accion, concepto, categoria_id, cuenta_id, updated_at   UNIQUE(ambito_id, clave)
```

Todo por id, con `FOREIGN KEY`. Las huchas no tienen tabla propia: una hucha es una cuenta `tipo='ahorro'` con `objetivo` y `fecha_objetivo`. Las aportaciones y retiradas son movimientos `tipo='traspaso'`.

## 2. Mapeo tabla antigua → tabla nueva

`H` = Hogar, `P` = Personal. «→ ámbito» quiere decir que el `user_id` (P) o su ausencia (H) pasa a `ambito_id`.

| Antigua (H / P) | Nueva | Columnas |
| --- | --- | --- |
| `users` | `ambitos` + `miembros` | Un ámbito `hogar` único. Un ámbito `personal` por usuario con datos (`user_id`). Miembros del Hogar: todos los usuarios, con rol `editar` si `role` es admin o editor y `ver` si es visor; `nombre_visible` = la primera palabra de `users.nombre` («Jose», «Gema»), editable. |
| `categorias` tipo `prestamo` (H) / `personal_bancos` (P) | `cuentas` | nombre, color, `tipo_cuenta`/`tipo` → tipo, saldo_inicial, fecha_saldo, principal. `suma_en_total` = 1. |
| `huchas` / `personal_huchas` | `cuentas` (tipo `ahorro`) | nombre, icono, objetivo, fecha_objetivo, orden. Si tiene `cuenta_id`, se funde con esa cuenta: se suma `saldo_inicial` y la cuenta pasa a tipo ahorro con objetivo. Si no, se crea una cuenta con el `saldo_inicial` de la hucha y `fecha_saldo` = la del primer movimiento o la de su creación. **Fundir por nombre** (Trade Republic, Revolut Ahorro): lo propone el informe y solo se hace si lo apruebas. |
| `categorias` tipo `gasto` (H) / `personal_categorias` (P) | `categorias` | nombre, color, icono, grupo_id (remapeado), oculta, transferencia, ignorar, sistema. |
| `categorias` tipo `luz` / `agua` (H) | (se quedan) | Son compañías de suministro, no categorías. Siguen en `hogar_categorias_v1`, y los registros de luz y agua las leen de ahí. |
| `categoria_grupos` / `personal_categoria_grupos` | `grupos` | nombre, color, icono, orden. |
| `meses` / `personal_meses` | `meses` | anio, mes, bloqueado, autobloqueado, cierre. |
| `gastos` (H) / `personal_gastos_mes` (P) | `movimientos` tipo `gasto` | `gasto`/`concepto` → concepto · importe · fecha · `categoria` (texto) → categoria_id · `banco` (texto) → cuenta_id · `cobrado` → realizado · comentario · registro_* · `origen` = `manual` (o `importado` si no puedo saberlo). En P, `mes_id` sale de (user_id, anio, mes). |
| `prestamos` (H, 0 filas) | `movimientos` tipo `gasto` | Igual que gastos, con realizado = 1. |
| `ingresos` (H) | `movimientos` tipo `ingreso` | `aportacion` → importe · fecha · comentario · `banco` → cuenta_id (NULL → la cuenta principal de entonces, que es lo que hace hoy el saldo) · `inquilino` → miembro_id si empieza por el `nombre_visible` de un miembro, y concepto = `inquilino` completo («Jose - BBVA»). «Devoluciones Gastos Notaria» queda como ingreso sin miembro. |
| `personal_ingresos_mes` | `movimientos` tipo `ingreso` | concepto, importe, fecha, comentario, `banco` → cuenta_id. |
| `hucha_movimientos` / `personal_hucha_movimientos` | `movimientos` tipo `traspaso` | Importe positivo (aportación): cuenta_id = origen (`cuenta_id` del movimiento o la principal) y contracuenta_id = la cuenta de la hucha. Importe negativo (retirada): al revés. `hecho` → realizado. **Hucha sin cuenta:** hoy su aportación no resta de ninguna cuenta. Para que los saldos salgan iguales, se migra como traspaso sin origen (`cuenta_id` NULL), es decir, una entrada en la cuenta de ahorro que no sale de ninguna parte. El informe lista cuántos hay por hucha para que decidas si quieres ponerles origen después. |
| `transferencias` / `personal_transferencias` | `movimientos` tipo `traspaso` | fecha, origen_id → cuenta_id, destino_id → contracuenta_id, importe, concepto, comentario. Mes: el de su fecha (las dos tablas tienen hoy 0 filas). |
| `fijos` (H: gasto / prestamo / ingreso) / `personal_gastos_fijos` / `personal_ingresos_fijos` | `plan` | periodicidad `mensual` · `gasto`/`concepto` → concepto · importe · `cobro` → dia_cobro · `vencimiento` → fin · `banco` → cuenta_id · categoria → categoria_id · registro_tipo. |
| `hogar_recurrentes` / `personal_suscripciones` | `plan` | nombre → concepto, importe, cobro, periodicidad, meses, fin, aparte, categoria, banco, registro_tipo. |
| `ahorro_previsto` / `personal_ahorro_previsto` | `plan` tipo `traspaso` | hucha_id → contracuenta_id (la cuenta de la hucha), cuenta_id = la principal, concepto, importe, orden. |
| `presupuesto_categorias` / `personal_presupuesto_categorias` | `presupuestos` | anio, mes, categoria_id remapeado, importe. |
| `presupuesto_auto` / `personal_presupuesto_auto` | `plan_auto` | tipo, `banco` → cuenta_id, `categoria` → categoria_id, redondeo, desglose. |
| `import_reglas` | `reglas` | user_id → ambito (NULL = Hogar), clave, accion, concepto, `categoria` → categoria_id, `hucha_id` → cuenta_id de la hucha (y accion `hucha` → `traspaso`), cuenta_id, updated_at. |
| `ahorro`, `ahorro_mes`, `ahorro_objetivos`, `personal_ahorro*`, `presupuesto_auto` antiguo | (nada) | Restos de versiones anteriores, sin uso. Se quedan como están. |
| `registro_luz`, `registro_agua`, `push_*`, `oauth_*`, `integracion_claves`, `intentos_fallidos`, `app_settings` | (sin cambios) | No tienen pareja. Los ajustes por ámbito (inicio de mes, cortes) se copian a `ambitos.ajustes`. |

Si un nombre de cuenta o de categoría no casa con nada (no vacío, como «Revolut Conjunta»), la migración se para y lo lista. Para seguir, la línea se reasigna en `decisiones.json` (ver 3).

## 3. Migración (`src/lib/migraciones/modeloUnico.ts`)

- **Script:** `npm run migrar -- --dry-run --db data/financeme.prod-copia.db`. Necesita `tsx` como dependencia de desarrollo.
- **Una sola transacción:**
  1. Crea las tablas.
  2. Copia los datos.
  3. Verifica.
  4. Escribe `modelo_unico_v1` en `app_settings`.
  Si algo falla, se revierte todo. Con la marca puesta, la migración no hace nada (es idempotente).
- **Decisiones explícitas en un archivo.** El dry-run escribe `data/decisiones-modelo-unico.json` con todo lo que necesita tu OK, y la migración real lo lee:
  - nombres de cuenta desconocidos → a qué cuenta van (o a «sin cuenta»);
  - huchas que se pueden fundir por nombre con una cuenta (sí / no);
  - la cuenta BBVA del Hogar que replica la personal: solo se lista; no se borra ni se enlaza;
  - pares Personal ↔ Hogar candidatos (mismo importe, fechas a ±5 días). Por defecto no se enlazan; se enlazan los que marques.
- **Verificación.** Calculo por ámbito y mes los ingresos, gastos y ahorro, y el saldo actual y proyectado de cada cuenta y de cada hucha, de dos formas:
  - **antes:** con una copia congelada del cálculo actual, que vive dentro del módulo de migración para no depender del código que voy a cambiar;
  - **después:** con el `cuentas.ts` nuevo.
  Se comparan al céntimo. Una hucha fundida se compara con la suma de las dos partes. Si algo difiere, se revierte y el informe dice qué y cuánto.
- **En el servidor:** la app migra sola al arrancar si falta la marca. Antes de migrar hace una copia, `data/financeme-antes-modelo-unico.db`. Si la verificación falla, la app no arranca y lo explica en el log, para que no funcione a medias.

## 4. Cambios en el código (después de la migración)

- **`src/lib`:** módulos por concepto (`ambitos.ts`, `movimientos.ts`, `cuentas.ts`, `categorias.ts`, `meses.ts`, `plan.ts`, `presupuestos.ts`, `reglas.ts`), todos con un `ambitoId`. Sin ramas `if (a) personal_... else ...`. `type Ambito = { userId } | null` se mantiene solo en el borde (rutas y MCP), donde se traduce a `ambitoId`.
- **De `db.ts` (3.189 líneas) salen:** el CRUD de Personal y Hogar, las huchas, el previsto y el presupuesto. Quedan la conexión, las migraciones de esquema, los usuarios y los ajustes.
- **Rutas API:** las 13 que hacen SQL directo y las demás que llaman a funciones duplicadas. Las de Personal y Hogar se juntan donde ya hacen lo mismo. Las URLs que usa la interfaz se mantienen para no tocar todo de golpe.
- **Interfaz:** campos nuevos (`concepto`, `cuenta_id`, `categoria_id`) y selector de cuenta por id. La pantalla de huchas pasa a leer cuentas de ahorro, con lo mínimo para que siga funcionando. El remate de «Hucha = cuenta» es de la Fase 2.
- **MCP:** las herramientas siguen recibiendo `ambito: "personal" | "hogar"`, con las mismas respuestas. Por dentro usan el modelo nuevo.
- **Enlaces:**
  - **Interfaz:** casilla en el alta de un gasto de Personal: «Aportación al Hogar» o «Pagado por mí para el Hogar».
  - **Aportación:** crea en el Hogar el ingreso del miembro.
  - **Pagado por mí:** crea en el Hogar el gasto de su categoría, sin cuenta, más la aportación del miembro.
  - **Editar o borrar:** cambia los dos lados.
  - **Permisos:** con rol `ver` en el Hogar no se ofrece la casilla y la API la rechaza.
  - **MCP:** lo mismo con `enlace: "aportacion" | "pagado_por_mi"`.
- **Tablas antiguas:** intactas y sin usar. Nota en el README y TODO para borrarlas en la versión siguiente.

## 5. Tests

- Migración sobre una base de datos de ejemplo con datos de las dos formas: cuentas por nombre, hucha con y sin cuenta, hucha que se funde, aportaciones del Hogar e inquilino sin miembro. Totales iguales antes y después; si hay un nombre desconocido, se para; idempotente.
- Usuario solo-Hogar sin Personal: puede listar, apuntar y ver el Resumen.
- Enlace al crear, editar y borrar (aportación y pagado por mí), y rechazo con rol `ver`.
- Los tests de caracterización de la tarea 01 siguen pasando con los mismos valores; si cambia la API, adapto la llamada.

## 6. Commits

1. Esquema
2. Migración y verificación (con el informe y `npm run migrar`)
3. lib y API
4. Interfaz
5. MCP
6. Enlaces

## Qué necesito de ti

1. **Una copia reciente de la base de datos del servidor** como `data/financeme.prod-copia.db`. Tu imagen actual no trae `sqlite3`, así que lo más seguro es parar la app un momento y copiar:
   ```bash
   docker compose stop financeme && cp data/financeme.db /tmp/financeme-copia.db && docker compose start financeme
   ```
   Después, la traes al Mac (`scp`) y la dejas en `data/financeme.prod-copia.db`. Hasta entonces sigo con la copia local, y la verificación final la repito sobre la buena.
2. **OK a los ajustes del modelo:** renombrar `meses` y `categorias` antiguas, `cuenta_id` opcional, mantener la regla de «realizado» y traspasos sin origen para las huchas sin cuenta.
3. **Las decisiones de datos:** las concretas las verás en el informe del dry-run, en `decisiones-modelo-unico.json`, antes de la migración real.
