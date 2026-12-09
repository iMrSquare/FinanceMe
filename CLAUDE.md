@AGENTS.md

# FinanceMe

Finanzas personales y del hogar organizadas por meses.

## Stack
- Next.js 16 (App Router) + React 19 + TypeScript, Tailwind 4.
- SQLite con `better-sqlite3`. Base de datos en `data/financeme.db` (`src/lib/db.ts`); `FINANCEME_DB_PATH` la cambia.
- Docker: imagen `ghcr.io/imrsquare/financeme`, `docker-compose.yml` con el volumen `./data:/app/data` y el servicio `financeme-backup` (copias en `./backups`, script `scripts/backup.sh`).
- El dueño es administrador de sistemas: soluciones simples, explícitas y fáciles de operar.

## Ámbitos
- **Personal**: de cada usuario (tablas `personal_*`).
- **Hogar**: compartido, uno por instalación (tablas sin prefijo).
- En el código, `type Ambito = { userId } | null`, donde `null` es Hogar.

## Dónde está cada cosa
- Migraciones: `src/lib/db.ts` (`CREATE TABLE IF NOT EXISTS`, `ALTER TABLE … ADD COLUMN` en try/catch y marcas en `app_settings`, p. ej. `cuentas_v1`, para las migraciones de datos de una sola vez).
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
