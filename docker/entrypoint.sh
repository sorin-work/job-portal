#!/bin/sh
set -e

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  node ace migration:run --force
fi

# The seeder does nothing once the demo account exists.
if [ "${SEED_DEMO:-false}" = "true" ]; then
  node ace db:seed --files database/seeders/demo_seeder.js
fi

exec "$@"
