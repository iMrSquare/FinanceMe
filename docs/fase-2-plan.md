# Fase 2: conciliación mensual, cuentas fiables y el Plan como reparto de la nómina

Rama `fase-2-conciliacion`, que sale de `fase-1-importacion` (sin fusionar nada en `main`). Trabajo sobre `data/financeme.fase2.db`, una copia de `financeme.fase1.db` (que ya tiene la limpieza hecha). Un commit por bloque.

## Lo que he visto en los datos

- **Los extractos de Revolut traen el saldo** después de cada línea (columna «Saldo»). Los tres de septiembre, octubre y noviembre están en `data/extractos/`. BBVA y Cajamar también traen una columna de saldo. Hoy no se guarda.
- **De BBVA, Trade Republic y las PIA no hay extractos de esos meses**, así que la app no sabe qué saldo tenían en el banco. Decidido: una cuenta sin saldo del banco en el mes sale en gris, «sin comprobar», con «Escribir saldo», y no impide el verde.
- **`cuentas.suma_en_total` ya existe** en el esquema (la Fase 0 la creó), pero ninguna pantalla la usa todavía.
- **Las cuentas de tu Personal empiezan el 3 y el 4 de septiembre.** Lo anterior a esa fecha no cuenta.
- **El plan no sabe adónde se aparta cada gasto.** La gasolina y las suscripciones son gastos en Revolut (decidimos que los pockets no son cuentas), y las suscripciones del plan no tienen cuenta. Para que el reparto salga como en tu tabla («Pocket Coche», «Pocket Suscripciones») hace falta un dato nuevo. Decidido: el campo «Se aparta en» de cada línea del plan (punto 3); los pockets siguen sin ser cuentas.
- **El «saldo del mes anterior»** del cierre actual solo aplica desde noviembre de 2026. Ahora que cada cuenta tiene su saldo, ya no hace falta: lo quito (ver punto 1).

## 1. Conciliación y cierre

### Saldos del banco
- Tabla nueva `saldos_banco`: `cuenta_id`, `fecha`, `saldo` y `origen` ('extracto' | 'manual'). Hay uno por cuenta y día.
- **Al importar** se guarda el último saldo de cada día que traiga el extracto (Revolut, BBVA, Cajamar). Si reimportas los extractos de septiembre a noviembre, la huella no duplica nada y solo se añaden los saldos.
- **A mano:** «Saldo del banco» con fecha. Por defecto es el último día del mes.

### Comprobaciones
Cada una sale en verde, ámbar o rojo, y se despliega al pulsarla.

| Comprobación | Verde | Ámbar | Rojo |
| --- | --- | --- | --- |
| Saldos por cuenta | El saldo de la app en la fecha del último saldo del banco del mes es igual al del banco | — | No cuadra: diferencia y candidatas |
| Traspasos | Ninguno cojo | — | Pareja sin juntar, o salida a una cuenta importada sin su entrada |
| Ingresos | Han llegado los ingresos del plan | Ha llegado con otro importe | No ha llegado |
| Ahorro | Lo que sube cada cuenta de ahorro es igual a lo aportado | Diferencia por intereses o comisiones (las muestra) | — |
| Enlaces Personal ↔ Hogar | Todos tienen gemelo con el mismo importe | — | Sin gemelo o con otro importe |
| Pendientes | Nada pendiente | Gastos sin categoría, o líneas del plan que no han llegado (con «Ya no llegará») | — |
| Presupuesto | Ninguna categoría se pasa | Se pasa alguna (solo aviso) | — |

Detalles:
- **Saldos.** Se compara por fecha, no por mes: es el saldo de la app sumando todo lo de la cuenta hasta ese día. Así da igual que el mes empiece con la nómina.
  - Si no cuadra, las candidatas son las líneas sin categoría, las que tienen un importe parecido a la diferencia (±1 €, o el doble o la mitad) y los posibles duplicados (mismo día, mismo importe).
- **Cuándo llega una línea del plan.** Un movimiento le corresponde si:
  - es del mismo tipo y su concepto contiene el del plan (sin mayúsculas ni tildes);
  - o, si no, es de la misma categoría y cuenta con un importe de ±30 %.
  - Las líneas de 0 € no se esperan. «Ya no llegará» se guarda por mes en la tabla nueva `plan_descartes`.
  - Los no mensuales solo se esperan en sus meses.
- **Cerrar mes.** Con todo en verde, o con el ámbar aceptado, bloquea el mes. El resultado se guarda en la columna nueva `meses.conciliacion` (JSON con fecha y estado).
  - Desbloquear el mes borra ese resultado.
  - Sustituye a `CierreMes.tsx` y `getCierrePendiente`; el reparto del sobrante a huchas desaparece.
- **MCP:** `conciliar_mes(ambito, anio, mes)`, solo lectura.
- **Archivos:**
  - nuevos: `src/lib/conciliacion.ts`, `src/components/conciliacion/ConciliacionView.tsx` y las páginas `/{personal,hogar}/conciliar/[anio]/[mes]`;
  - `importacion.ts`, `extractos.ts` (campo `saldo`), `db.ts`, `mcp.ts`, y las páginas del mes (se va el aviso de cierre).

### Boceto: Conciliar
```
Conciliar · Noviembre 2026 · Personal                        ‹ oct   dic ›
─────────────────────────────────────────────────────────────────────────
● Saldos por cuenta                                        2 de 2 cuadran
    Revolut         banco 30/11  272,12 €   app 272,12 €        ✓
    BBVA            sin saldo del banco          [Escribir saldo]
● Traspasos                                                 Ninguno cojo
● Ingresos                                Nómina 1.700,00 € · llegó el 28
● Ahorro                       PIA Axa +200 · PIA Intensa +50 · TR +100 ✓
● Enlaces Personal ↔ Hogar                         1 de 1 con su gemelo
◐ Pendientes                                         1 sin llegar
    Intereses BBVA · 14,00 €            [Es este…]  [Ya no llegará]
◐ Presupuesto                                     Ocio: 62 € de 50 €
─────────────────────────────────────────────────────────────────────────
☐ Acepto los avisos en ámbar                              [Cerrar mes]
```

## 2. Cuentas

- **Saldo inicial obligatorio** al crear una cuenta, con su fecha. La fecha por defecto, por orden:
  1. la del primer movimiento importado en la cuenta;
  2. si no, el día 1 del primer mes con datos del ámbito;
  3. nunca hoy. Si el ámbito no tiene datos, el día 1 del mes actual.
- **«Cuadrar»** en el detalle de la cuenta: escribes el saldo real y la fecha (hoy por defecto). Ves la diferencia con la app y desde cuándo: la fecha del último saldo del banco que cuadraba. Al guardarlo queda como saldo del banco.
- **Casilla «Suma en Dinero en cuentas»** en el formulario de la cuenta, desactivada en la principal. El Resumen indica «sin contar 2 cuentas» cuando las haya.
  - La API se niega a desmarcar la principal.
  - Al marcar otra cuenta como principal, esa vuelve a sumar.
- **MCP:** `editar_cuenta` cambia el saldo inicial, la fecha y la casilla. La primera llamada devuelve lo que va a cambiar (también cómo queda el saldo); con `confirmar: true` lo aplica.
- **Archivos:** `db.ts` (createCuenta, updateCuenta), `cuentasApi`, `cuentas/comunes.tsx`, `CuentaDetalle.tsx`, `TarjetasResumen.tsx` y `mcp.ts`.

## 3. Plan = reparto de la nómina

- **Una pantalla, «Plan»**, en `/{personal,hogar}/plan` con dos pestañas:
  - **Reparto por cuenta:** lista las líneas del Previsto y de Recurrentes, que se siguen editando con los formularios de siempre.
  - **Límites por categoría:** el Presupuesto actual, con lo gastado en el mes.
- Las direcciones antiguas (`/previsto`, `/presupuesto`, `/modulos/recurrentes`) llevan a la pestaña que toca.
- **Importe mensual:** el mensual tal cual, el anual entre 12, el semestral entre 6, el trimestral entre 3 y el bimestral entre 2. Lo que ya ha pasado su `fin` no cuenta.
- **Agrupar por dónde se aparta.** Campo nuevo `plan.apartado` («Se aparta en»). Si está vacío, se deduce así:
  - un traspaso va con su cuenta de destino (PIA Intensa, PIA Axa);
  - un gasto enlazado al Hogar va con «Hogar»;
  - un gasto de una cuenta que no es la principal va con esa cuenta (BBVA);
  - lo demás se queda en la principal: «Se queda en Revolut».
- **Importe estimado.** Columnas nuevas `plan.estimado` ('media') y `plan.estimado_meses` (N). El importe es la media de lo gastado en esa categoría los últimos N meses cerrados, y en el reparto sale con «~».
- **Abajo:** total fijo, ingresos del plan y lo que queda libre. En el Hogar, los ingresos son las aportaciones de los miembros.
- El Plan no escribe nada en el mes. Solo lo leen la conciliación y los avisos de límite.

### Boceto: Plan · Reparto
```
Plan · Personal               [Reparto por cuenta]  [Límites por categoría]
─────────────────────────────────────────────────────────────────────────
Hogar                                                  Pasar al cobrar
   Casa (aportación) 700,00                                   700,00 €
BBVA
   Préstamo 120,72 · Plan Estarseguro 41,89 · Tarjeta 101 ·
   PIA Axa 200                                                463,61 €
Pocket Suscripciones
   Claude 18 · Synergym 4,99 · Apple TV 4,99 · iCloud 2,99 ·
   anuales 125,50/12 = 10,46                                   41,43 €
Pocket Coche
   Gasolina ~ media 3 meses                                  ~100,00 €
PIA Intensa
   Pasar a Gema 50                                             50,00 €
─────────────────────────────────────────────────────────────────────────
Fijo 1.355,04 €  ·  Nómina 1.700,00 €  ·  Libre ~344,96 €
```

## 4. Hucha = cuenta de ahorro

- La pantalla «Huchas» (`/modulos/huchas`) pasa a Cuentas: cada cuenta de ahorro con objetivo muestra su barra de progreso y cuánto hay que aportar al mes para llegar a la fecha.
- «Aportar» y «Retirar» en el detalle de la cuenta crean un traspaso.
- `/modulos/huchas` lleva a Cuentas.
- Cambio los textos «hucha» por «cuenta de ahorro» donde queden: Mes, importador, reglas y MCP. Las herramientas MCP siguen llamándose igual para no romper a quien las usa.
- «Ahorro» y «Objetivos» (los objetivos anuales) siguen como están.

## 5. Menú

- **Escritorio**, en dos bloques:
  - De cada mes: Resumen · Mes · Importar · Conciliar.
  - Configuración: Cuentas · Categorías y reglas · Plan · Ajustes.
  - Debajo, Suministros (Hogar), Estadísticas, Ahorro, Avisos y Ayuda.
- **«Importar»** es una página nueva con tus cuentas y un botón «Importar extracto» en cada una (usa el asistente que ya existe).
- **«Conciliar»** abre el último mes sin cerrar.
- **«Categorías y reglas»** es la pantalla de Categorías con una pestaña Reglas; la dirección `/reglas` sigue funcionando.
- **Móvil:** la barra inferior lleva Resumen · Mes · Importar · Conciliar · Más.

## 6. Tests

- Un mes que cuadra.
- Un mes con 3 descuadres: saldo, traspaso cojo y enlace roto.
- La casilla «suma en el total»: la principal no se puede desmarcar, y la cuenta desmarcada no suma.
- La fecha por defecto del saldo inicial: no deja fuera movimientos anteriores y nunca es hoy.
- El reparto con un anual, un bimestral y un estimado.
- Cerrar el mes lo bloquea y guarda el estado; desbloquearlo lo borra.
- El saldo del banco que se guarda al importar.

## Orden de los commits

1. Saldos del banco (tabla e importación).
2. Cuentas (saldo inicial, casilla y Cuadrar).
3. Conciliación (lógica, MCP y tests).
4. Pantalla de conciliación y cierre.
5. Plan.
6. Cuentas de ahorro.
7. Menú.

Al final, reimporto los extractos de Revolut de septiembre a noviembre en la copia y te enseño la conciliación de los tres meses.
