# Fase 1: importar el extracto como vía principal

Rama `fase-1-importacion`. Trabajo sobre `data/financeme.prod-copia.db` (la de hoy) y su copia migrada `data/financeme.fase0-prueba.db`. Un commit por punto.

## Lo que he visto en los datos

- **Todos los movimientos migrados tienen `origen = 'manual'`.** Las tablas antiguas no guardaban de dónde venía cada línea, así que el origen no sirve para la limpieza.
- **Personal de octubre y noviembre tiene 20 líneas no realizadas que son reales** (Casa, Coche, Gym…). Igual que el Hogar de ago-2025 a ago-2026: `realizado = 0` no basta.
- **«Intereses BBVA» de diciembre es de 40 € y en el plan está a 14 €**: si exijo el mismo importe, no entra en la lista.
- **Reglas:** hay 50, y 33 son de gasto sin categoría. La tabla solo admite una regla por texto (`UNIQUE (ambito_id, clave)`), por eso «MARIA GEMA» solo puede ir a un sitio.
- **Categorías:** el Hogar tiene «Préstamo» y «Préstamos».
- **Hoy `categoriaPorNombre` crea la categoría si no existe.** Lo usan la importación, la IA y los enlaces. Hay que cerrarlo.

## 1. El mes nace vacío

- Crear un mes no copia nada del plan: ni a mano, ni al importar, ni desde la IA, ni al marcar la nómina.
  - Quito `applyFijosToMes`, `llenarMesPersonal`, `crearMesPersonalConPrevisto` e `insertarAhorroPrevistoMes`.
  - En «Nuevo mes» quito la casilla «Importar el Previsto» y la opción de sobrescribir.
- `encaje` y la propuesta ya no emparejan con líneas previstas. Solo cruzan con movimientos ya realizados (lo importado antes) para no duplicar; eso lo hace la huella (punto 4).
- **Luz y agua:** al guardar un registro se crea su gasto si no hay línea en el mes. Ya lo hace hoy cuando no encuentra línea: lo dejo como camino normal.
- Archivos:
  - `src/lib/db.ts`, `src/lib/mesesPersonal.ts` (se borra), `src/lib/importacion.ts`, `src/lib/nomina.ts`;
  - `src/app/api/meses/route.ts`, `src/app/api/personal/mes/meses/route.ts`;
  - `src/components/mes/MesView.tsx` (NuevoMesModal), los dos `*MesPageClient.tsx`.

## 2. Limpieza de las líneas previstas que ya existen

Script `scripts/limpiar-previsto.ts`:
- Por defecto solo lista. `--aplicar` borra. `--incluir-bloqueados` permite tocar meses bloqueados.
- Todo va en una transacción, con los totales de antes y después.

Una línea es candidata si cumple todo esto:
- no está realizada;
- no está enlazada ni vinculada a un registro;
- su concepto coincide con una línea del plan del ámbito (sin mayúsculas ni tildes; el importe puede diferir);
- su mes es el actual o posterior, o su importe es 0.

Lo de meses pasados con importe distinto de 0 no entra nunca. Con esto salen las 16 que esperas (13 del Hogar de diciembre, Intereses BBVA, la aportación a PIA Axa y el Ocio de 0 € de noviembre), y no salen las de octubre y noviembre. Te enseño la lista antes de aplicar nada.

## 3. Inicio de mes configurable

- **Dónde se guarda:** en `ambitos.ajustes.inicio_mes`, con dos modos:
  - `{ modo: 'dia', dia: N }`;
  - `{ modo: 'nomina', concepto: 'X', respaldo: N }`, donde X es el texto que aparece en el banco, no una línea del plan.
- **Una sola función, `mesDeFecha(a, fecha)`, decide el mes:**
  - Modo día: desde el día N va al mes siguiente.
  - Modo nómina: va al mes siguiente si en ese mes natural ya hay un ingreso cuyo concepto contiene X con fecha anterior o igual; si no lo hay, desde el día de respaldo.
  - Se guarda el corte de cada mes, igual que hoy los «cortes».
- **La usan todos:** importación, alta manual (gasto, ingreso, transferencia, hucha), IA y edición de fecha. Si cambias la fecha, el movimiento cambia de mes.
- **Se quita el selector de mes:**
  - En el alta manual, el mes sale de la fecha.
  - En MCP desaparece el parámetro `mes`, y la respuesta dice en qué mes ha caído.
  - El Mes que estás viendo solo propone la fecha por defecto.
- **Pantalla:** «Inicio de mes» en Configuración, con una tarjeta para Personal y otra para el Hogar (esta, solo para quien puede editar el Hogar). La saco del asistente de importación.
- **Lo que ya está apuntado no se mueve solo.** Se recalcula solo lo nuevo o lo que se edita.
- Archivos:
  - `src/lib/inicioMes.ts` (se reescribe), `src/lib/db.ts` (altas), `src/lib/cuentas.ts`, `src/lib/mcp.ts`, `src/lib/cuentasRutas.ts`;
  - rutas de gastos, ingresos, transferencias y huchas;
  - `src/components/configuracion/InicioMes.tsx` (nuevo), los formularios de `MesView.tsx` / `HuchasMes.tsx` / `cuentas/comunes.tsx`.

## 4. Huella contra duplicados

- **Cálculo:** `huella = sha1(cuenta_id | fecha | importe en céntimos | texto del banco normalizado | n.º de orden entre iguales del mismo día)`.
  - Se usa el texto del banco, no el concepto que hayas escrito, para que una línea reimportada sea la misma.
  - Índice único `(ambito_id, huella)`.
- **Columna nueva `huella_contra`:** un traspaso es una línea en cada banco y guarda la huella del otro lado.
- **Reimportar:** lo que ya tiene huella se salta, y el resumen dice «23 ya estaban».
- **Lo importado antes de esta fase no tiene huella.** Si una línea coincide con un movimiento realizado sin huella de la misma cuenta, fecha e importe, se toma como «ya estaba» y se le pone la huella. Así un extracto que solapa con lo de antes tampoco duplica.
- Archivos:
  - `src/lib/modelo/esquema.ts` (columna e índices), `src/lib/importacion.ts`, `src/lib/extractos.ts` (texto normalizado);
  - `src/components/cuentas/ImportarExtracto.tsx` (resumen).

## 5. Reglas con condiciones

- **La tabla `reglas` se reconstruye sin el UNIQUE por texto** (SQLite no deja quitarlo). La migración va en una transacción y cuenta las filas antes y después.
- **Columnas nuevas:**
  - `importe_min` e `importe_max` (iguales para un importe exacto; en valor absoluto);
  - `dia_min` y `dia_max` (con vuelta, p. ej. 28–3);
  - `sentido` (`cargo` / `abono` / NULL).
- **Las reglas actuales pasan como reglas de solo texto.**
- **Cuál gana:** la regla que encaja con más condiciones; si empatan, la más reciente.
- **Validación:** una regla de gasto sin categoría se rechaza en la API, la interfaz y MCP.
  - Las 33 que ya están sin categoría se quedan, marcadas «Sin categoría» en la pantalla para que las completes.
  - Mientras tanto, clasifican la línea como gasto sin categoría y la dejan entre las dudosas.
- **Pantalla «Reglas»** junto a Categorías (Personal y Hogar): lista con texto, condiciones y acción; editar y borrar.
- Archivos:
  - `src/lib/modelo/esquema.ts`, `src/lib/migraciones/reglasV2.ts` (nuevo);
  - `src/lib/reglas.ts` (nuevo: encaje y prioridad, sale de `importacion.ts`);
  - `src/lib/mcp.ts` (`guardar_regla`, `listar_reglas`);
  - rutas `api/{personal,hogar}/reglas`, `src/components/gestion/Reglas.tsx` (nuevo), `GestionView.tsx`.

## 6. Traspasos automáticos

- **Detección:**
  - Si el texto nombra otra cuenta propia, o uno de sus alias, se propone traspaso.
  - Columna nueva `cuentas.alias`: varios separados por comas, editables en la cuenta (p. ej. «pocket eur ocio» o «Gema» para PIA Intensa).
- **Emparejado:** al importar la segunda cuenta, la línea que corresponde a un traspaso ya creado desde la primera se toma como «ya estaba» y guarda su `huella_contra`. Tiene que ser el mismo importe y como mucho ±3 días; así queda un solo traspaso.
- Archivos: `src/lib/importacion.ts`, `src/lib/modelo/esquema.ts`, `src/lib/db.ts` (cuentas), el formulario de cuenta en `cuentas/comunes.tsx`.

## 7. Revisión por excepción

- **Cada línea dice por qué se ha clasificado así:** «Regla: …», «Nombra la cuenta BBVA», «Ya estaba» o «Nueva».
- **Orden en el asistente:**
  - arriba, las nuevas y las dudosas (sin regla, regla sin categoría, o regla que sí encaja por texto pero no por importe o día);
  - debajo, plegadas, las que encajan con una regla, con «Aceptar todas»;
  - al final, plegadas, las que ya estaban.
- **Al corregir una línea, «Recordar así»** abre la regla con el texto, el importe exacto, el día ±2 y el sentido ya rellenados, para quitar lo que sobre.
- `revisar_extracto` (MCP) devuelve lo mismo: `motivo`, `regla` y `dudosa`.
- Archivos: `src/lib/importacion.ts`, `src/components/cuentas/ImportarExtracto.tsx`, `src/lib/mcp.ts`.

## 8. Categorías cerradas y fusión

- `categoriaPorNombre` deja de crear: una categoría que no existe da error con la lista de las válidas, en la importación, MCP, las rutas y los enlaces.
  - **«Pagado por mí»:** si el Hogar no tiene una categoría con ese nombre, se pide elegir una del Hogar.
- Solo se crean en Categorías (Ajustes).
- **«Fusionar con…»** en cada categoría: mueve movimientos, presupuestos (sumando si coinciden mes y categoría), reglas y plan a la otra, y borra la vacía. Va en una transacción.
- Archivos: `src/lib/db.ts`, `src/lib/mcp.ts`, rutas de categorías (`api/categorias/[id]/fusionar`, `api/personal/categorias/[id]/fusionar`), `GestionView.tsx`.

## 9. Tests

- Nuevos:
  - `tests/huella.test.ts`: reimportar y solapar; el mismo café dos veces el mismo día cuenta como dos.
  - `tests/reglas.test.ts`: el caso de Gema (50 € el día 30 → PIA Intensa; 60 € el día 2 → gasto «Otros»), la prioridad, el empate por fecha y el rechazo sin categoría.
  - `tests/traspasos.test.ts`: detección por nombre y alias; Revolut → BBVA importado desde las dos cuentas da un traspaso.
  - `tests/inicioMes.test.ts` (se amplía): día fijo y nómina, también en el alta manual y al editar la fecha.
  - `tests/meses.test.ts`: diciembre nuevo sale vacío; la limpieza solo propone las candidatas.
  - `tests/categorias.test.ts`: la fusión y el rechazo de categorías inexistentes.
- Los tests de importación de hoy que cruzan con el Previsto se cambian: el mes ya no trae líneas previstas.

## Comprobación de saldos

Script `scripts/saldos.ts`: guarda en JSON el saldo actual y proyectado de todas las cuentas de todos los ámbitos, y compara dos JSON. Lo lanzo sobre la copia al empezar y al terminar. Solo debe cambiar el proyectado, en lo que quite la limpieza confirmada.

## Fuera de esta fase

- La conciliación y el cierre son de la Fase 2.
- No toco el plan como pantalla: sigue existiendo, pero ya no escribe en `movimientos`.

## Necesito tu OK en

1. El criterio de la limpieza (punto 2), sobre todo «mes actual o posterior, o importe 0».
2. El modo nómina por texto del banco, en vez de por una línea del plan.
3. Que lo ya apuntado no cambie de mes al configurar el inicio, solo lo nuevo o lo editado.
4. Que las 33 reglas sin categoría se queden como «dudosas» hasta que las completes, en vez de borrarlas.
