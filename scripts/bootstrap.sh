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

# Reassemble the ordered, verified source archive committed to this repository.
cat "$PAYLOAD_DIR"/perkquest-source-[0-9][0-9].b64 | base64 --decode | tar -xz -C "$TMP"
APP="$TMP/perkquest"

if [[ ! -f "$APP/prisma/schema.prisma" || ! -d "$APP/src/app" ]]; then
  echo "PerkQuest source payload is incomplete." >&2
  exit 1
fi

# Materialize application source while preserving the repository bootstrap script.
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
npx next build
