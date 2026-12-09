@AGENTS.md

# FinanceMe

Finanzas personales y del hogar organizadas por meses.

## Stack
- Next.js 16 (App Router) + React 19 + TypeScript, Tailwind 4.
- SQLite con `better-sqlite3`. Base de datos en `data/financeme.db` (`src/lib/db.ts`); `FINANCEME_DB_PATH` la cambia.
- Docker: imagen `ghcr.io/imrsquare/financeme`, `docker-compose.yml` con el volumen `./data:/app/data` y el servicio `financeme-backup` (copias en `./backups`, script `scripts/backup.sh`).
- El dueño es administrador de sistemas: soluciones simples, explícitas y fáciles de operar.

## Ámbitos
- **Personal** (de cada usuario, opcional) y **Hogar** (uno por instalación) comparten las tablas del modelo único (`src/lib/modelo/esquema.ts`): `ambitos`, `miembros`, `cuentas`, `categorias`, `grupos`, `meses`, `movimientos`, `plan`, `plan_auto`, `presupuestos`, `reglas`, todas por `ambito_id`.
- En el código, `type Ambito = { userId } | null`, donde `null` es Hogar; `idAmbito(a)` da su id.
- Una hucha es una cuenta `tipo='ahorro'`; aportar o retirar es un movimiento `traspaso`.
- Movimientos enlazados (aportación / pagado por mí): `enlace_id`; `actualizarMovimiento` y `borrarMovimiento` cambian también los gemelos.
- Las tablas antiguas (`personal_*`, `gastos`, `ingresos`…) siguen en la BBDD sin usar; solo las lee la migración (`src/lib/migraciones/`). Excepción: compañías de luz y agua en `hogar_categorias_v1`, y `registro_luz` / `registro_agua`.

## Dónde está cada cosa
- Migración al modelo único: `src/lib/migraciones/modeloUnico.ts` (prueba: `npm run migrar -- --dry-run --db <copia>`). Migraciones antiguas: `src/lib/db.ts` (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN` en try/catch y marcas en `app_settings`, p. ej. `cuentas_v1`, para las migraciones de datos de una sola vez).
- Saldos: `src/lib/cuentas.ts`. Importación de extractos: `src/lib/importacion.ts` y `src/lib/extractos.ts`. Inicio de mes: `src/lib/inicioMes.ts`.
- Previsto al crear un mes: `llenarMesPersonal` (`src/lib/mesesPersonal.ts`) y `applyFijosToMes` (`db.ts`).
- Servidor MCP para IA: `src/lib/mcp.ts`.

## Tests y comprobaciones
```bash
npm test            # Vitest, una vez (npm run test:watch para modo vigilancia)
npm run lint
npx tsc --noEmit
```
- Cada archivo de tests usa una base de datos temporal (`tests/setup.ts`); nunca `data/`.
- Datos de ejemplo de Personal y Hogar en `tests/fixtures.ts`. Los saldos dependen de la fecha de hoy: los tests la fijan con `fijarHoy()`.
- El CI (`.github/workflows/docker.yml`) ejecuta lint, tipos y tests en cada push y PR; la imagen solo se publica desde `main` o una etiqueta si pasan.

## Reglas de trabajo
- Nunca trabajar contra `data/financeme.db` de producción: siempre contra una copia (`cp data/financeme.db data/financeme.prod-copia.db` y `FINANCEME_DB_PATH=data/financeme.prod-copia.db`).
- Toda migración de datos debe ser idempotente, ir dentro de una transacción y verificar los totales antes y después.
- Los textos de la interfaz van en español, claros y cortos.
