#!/usr/bin/env bash
set -euo pipefail

ROOT="$(pwd)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

PAYLOAD_DIR="$ROOT/payload"
if [[ ! -d "$PAYLOAD_DIR" ]]; then
  echo "Missing source payload directory: $PAYLOAD_DIR" >&2
  exit 1
fi

# Reassemble the ordered source archive committed to this repository.
cat "$PAYLOAD_DIR"/perkquest-source-[0-9][0-9].b64 | base64 --decode | tar -xz -C "$TMP"
APP="$TMP/perkquest"

if [[ ! -f "$APP/prisma/schema.prisma" || ! -d "$APP/src/app" ]]; then
  echo "PerkQuest source payload is incomplete." >&2
  exit 1
fi

# Materialize application source while preserving this bootstrap script.
for dir in src prisma public; do
  rm -rf "$ROOT/$dir"
  cp -a "$APP/$dir" "$ROOT/$dir"
done

for file in next.config.ts next-env.d.ts postcss.config.mjs eslint.config.mjs tsconfig.json prisma.config.ts .env.example; do
  if [[ -f "$APP/$file" ]]; then
    cp "$APP/$file" "$ROOT/$file"
  fi
done

mkdir -p "$ROOT/scripts"
if [[ -d "$APP/scripts" ]]; then
  cp -a "$APP/scripts/." "$ROOT/scripts/"
fi

echo "PerkQuest source unpacked."
npx prisma validate
npx prisma generate

# Bootstrap an immutable first migration only when this database has no migration
# history in the source tree. Subsequent schema changes must add reviewed migration
# files to the repository rather than silently rewriting this baseline.
BASELINE="prisma/migrations/20261216000000_initial/migration.sql"
if [[ ! -f "$BASELINE" ]] && ! find prisma/migrations -mindepth 2 -name migration.sql -print -quit | grep -q .; then
  mkdir -p "$(dirname "$BASELINE")"
  npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script > "$BASELINE"
fi

npx prisma migrate deploy
npx next build
