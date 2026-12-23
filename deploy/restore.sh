#!/bin/sh
# Puts a backup back:  sh restore.sh backups/spaces-20261223-030000.dump
# What is there now is saved first, and is only replaced once the backup was read without a fault.
set -eu
cd "$(dirname "$0")"
file=${1:?Which backup? For example: sh restore.sh backups/spaces-20261223-030000.dump}
[ -f "$file" ] || { echo "There is no file $file" >&2; exit 1; }
file=$(cd "$(dirname "$file")" && pwd)/$(basename "$file")
sql() { docker compose exec -T db psql -qtA -v ON_ERROR_STOP=1 -U spaces -d "$1" -c "$2"; }

docker compose up -d --wait db
sql postgres "DROP DATABASE IF EXISTS spaces_new WITH (FORCE)"
sql postgres "CREATE DATABASE spaces_new"
# the container reads the file, because backups belong to root and whoever runs this may not
docker compose run --rm --no-deps -v "$file:/restore.dump:ro" --entrypoint pg_restore backup \
  -d spaces_new --no-owner --exit-on-error --single-transaction /restore.dump
echo "The backup was read: $(sql spaces_new 'SELECT count(*) FROM projects') projects."

docker compose stop api backup
docker compose run --rm --no-deps backup before-restore
sql postgres "DROP DATABASE spaces WITH (FORCE)"
sql postgres "ALTER DATABASE spaces_new RENAME TO spaces"
docker compose run --rm migrate # a backup can be older than the app
docker compose up -d --wait
echo "Done. The app is running with the backup."
