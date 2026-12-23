#!/bin/sh
# Runs in the backup container. All data is in the database, so one file holds everything.
set -eu
umask 077

copy() {
  file="/backups/${1:-spaces}-$(date -u +%Y%m%d-%H%M%S).dump"
  pg_dump --format=custom --file="$file.part"
  pg_restore --list "$file.part" >/dev/null # a file that cannot be read is no backup
  mv "$file.part" "$file"
  echo "Saved $file ($(du -h "$file" | cut -f1))"
}

if [ "${1:-}" != every-night ]; then
  copy "${1:-spaces}"
  exit
fi
while true; do
  # at 03:00 UTC
  sleep $(((97200 - $(date -u +%s) % 86400) % 86400 + 1))
  if copy; then
    find /backups -name 'spaces-*.dump' -mtime "+$BACKUP_DAYS" -exec rm -- {} +
  else
    echo "THE BACKUP FAILED" >&2 # older ones stay
  fi
done
