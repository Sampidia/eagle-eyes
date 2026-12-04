#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
export NODE_OPTIONS="${NODE_OPTIONS:-} --dns-result-order=ipv4first"

echo "Applying D1 migrations..."
npx wrangler d1 migrations apply eagle-eyes-election --remote

echo "Seeding polling_units chunks..."
for f in migrations/seed_chunks/chunk_*.sql; do
  echo "  -> $f"
  npx wrangler d1 execute eagle-eyes-election --remote --file="$f"
done

echo "Done seeding all polling units."

