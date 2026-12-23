#!/bin/sh
# Makes a backup now, in the same folder as the nightly ones.
set -eu
cd "$(dirname "$0")"
docker compose run --rm backup spaces
