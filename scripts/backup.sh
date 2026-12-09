#!/bin/sh
# Copia de seguridad de la base de datos de FinanceMe.
#
#   scripts/backup.sh               hace una copia ahora y rota las antiguas
#   scripts/backup.sh --cada-dia    se queda en marcha y hace una copia al día a la hora BACKUP_HORA
#                                   (es lo que ejecuta el servicio financeme-backup de docker-compose)
#
# Usa «sqlite3 .backup», no «cp»: la copia es consistente aunque la app esté escribiendo.
# Guarda las copias diarias en BACKUP_DIR y, el día BACKUP_DIA_SEMANAL, una copia más en BACKUP_DIR/semanal.
#
# Variables (todas opcionales):
#   DB_FILE             base de datos a copiar          (por defecto ./data/financeme.db)
#   BACKUP_DIR          carpeta de las copias            (por defecto ./backups)
#   BACKUP_DIARIAS      copias diarias que se guardan    (por defecto 7)
#   BACKUP_SEMANALES    copias semanales que se guardan  (por defecto 4)
#   BACKUP_DIA_SEMANAL  día de la copia semanal, 1 = lunes … 7 = domingo (por defecto 7)
#   BACKUP_HORA         hora de la copia diaria con --cada-dia, HH:MM (por defecto 03:30)
set -eu

DB_FILE="${DB_FILE:-./data/financeme.db}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_DIARIAS="${BACKUP_DIARIAS:-7}"
BACKUP_SEMANALES="${BACKUP_SEMANALES:-4}"
BACKUP_DIA_SEMANAL="${BACKUP_DIA_SEMANAL:-7}"
BACKUP_HORA="${BACKUP_HORA:-03:30}"

log() { echo "$(date '+%Y-%m-%d %H:%M:%S') backup: $*"; }

# Borra las copias más antiguas de una carpeta y deja las N más recientes (el nombre lleva la fecha)
rotar() {
  carpeta="$1"; guardar="$2"
  ls -1 "$carpeta"/financeme-*.db 2>/dev/null | sort -r | tail -n +"$((guardar + 1))" | while read -r viejo; do
    rm -f "$viejo"
    log "borrada $viejo"
  done
}

copiar() {
  command -v sqlite3 >/dev/null 2>&1 || { log "falta sqlite3"; exit 1; }
  [ -f "$DB_FILE" ] || { log "no existe $DB_FILE"; exit 1; }
  mkdir -p "$BACKUP_DIR/semanal"

  hoy="$(date +%Y-%m-%d)"
  destino="$BACKUP_DIR/financeme-$hoy.db"
  tmp="$destino.tmp"
  rm -f "$tmp" "$tmp-shm" "$tmp-wal"

  sqlite3 "$DB_FILE" ".backup '$tmp'"
  # La copia hereda el modo WAL; en modo normal es un único archivo, sin -wal ni -shm al lado
  sqlite3 "$tmp" 'PRAGMA journal_mode=DELETE;' >/dev/null
  if [ "$(sqlite3 "$tmp" 'PRAGMA integrity_check;')" != "ok" ]; then
    rm -f "$tmp" "$tmp-shm" "$tmp-wal"
    log "la copia no pasa integrity_check; no se guarda"
    exit 1
  fi
  mv -f "$tmp" "$destino"
  rm -f "$tmp-shm" "$tmp-wal"
  log "copia guardada en $destino"

  # Semanal: el día elegido, o si todavía no hay ninguna
  if [ "$(date +%u)" = "$BACKUP_DIA_SEMANAL" ] || ! ls "$BACKUP_DIR"/semanal/financeme-*.db >/dev/null 2>&1; then
    cp -f "$destino" "$BACKUP_DIR/semanal/financeme-$hoy.db"
    log "copia semanal guardada en $BACKUP_DIR/semanal/financeme-$hoy.db"
  fi

  rotar "$BACKUP_DIR" "$BACKUP_DIARIAS"
  rotar "$BACKUP_DIR/semanal" "$BACKUP_SEMANALES"
}

case "${1:-}" in
  --cada-dia)
    log "en marcha: una copia al día a las $BACKUP_HORA ($BACKUP_DIARIAS diarias, $BACKUP_SEMANALES semanales)"
    while true; do
      if [ "$(date +%H:%M)" = "$BACKUP_HORA" ] && [ ! -f "$BACKUP_DIR/financeme-$(date +%Y-%m-%d).db" ]; then
        ( copiar ) || log "la copia ha fallado"
      fi
      sleep 30
    done
    ;;
  "")
    copiar
    ;;
  *)
    echo "Uso: $0 [--cada-dia]" >&2
    exit 2
    ;;
esac
