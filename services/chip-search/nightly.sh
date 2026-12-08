#!/bin/sh
# The nightly card refresh (systemd timer chip-search-nightly, 03:30 Colombo,
# after the 02:30 backup). Read-only export -> build.ts -> service reload.
# Never writes to the Convex database. With CHIP_STORE=postgres in $D/db.env (8 Dec 2026) the files are also
# copied into the chip search's own chip_search database, and the agent's tables there are rebuilt.
# "nightly.sh text" writes only the names and CV text file (no cards, no AI) and reloads.
# "nightly.sh sync" copies the cards and CV text files into Postgres as they are, nothing else: the first import.
# The Cloudflare R2 keys for the CVs' text are read from $D/r2.env when that file is there
# (R2_ENDPOINT, R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, as on the backend).
set -eu
D=/opt/chip-search
MODE="${1:-}"
R2ENV=""
[ -f "$D/r2.env" ] && R2ENV="--env-file $D/r2.env"
DBENV=""
[ -f "$D/db.env" ] && DBENV="--env-file $D/db.env"
# The first import copies into Postgres before the service is switched to it (CHIP_STORE in db.env stays off).
SYNCENV=""
[ "$MODE" = sync ] && SYNCENV="-e CHIP_STORE=postgres"
# The CV texts copied from Cloudflare on 25 Nov (about 60,000) start the disk copy, once.
[ -d "$D/data/raw" ] || { [ -d /root/chips/raw ] && cp -al /root/chips/raw "$D/data/raw" 2>/dev/null || mkdir -p "$D/data/raw"; }
PG=career141-postgres-1
if [ "$MODE" != sync ]; then
# ON_ERROR_STOP: a failed export ends the job here, before any file of ours is touched.
docker exec -i "$PG" sh -c 'psql -U "$POSTGRES_USER" -d convex_self_hosted -q -v ON_ERROR_STOP=1' < "$D/code/services/chip-search/export.sql"
docker cp "$PG:/tmp/chip-cand.jsonl" "$D/data/cand.jsonl"
docker cp "$PG:/tmp/chip-res.jsonl" "$D/data/res.jsonl"
docker exec "$PG" rm -f /tmp/chip-cand.jsonl /tmp/chip-res.jsonl
fi
# On the app's network, so the build reaches Postgres by name.
docker run --rm --cpus 2 --network career141_default -v "$D/data:/data" -v "$D/code:/app" -w /app/services/chip-search \
  -e ANTHROPIC_API_KEY="$(grep '^ANTHROPIC_API_KEY=' /opt/ta-prod/.env.production | cut -d= -f2- || true)" \
  -e OPENROUTER_API_KEY="$(grep '^OPENROUTER_API_KEY=' /opt/ta-prod/.env.production | cut -d= -f2- || true)" \
  $R2ENV $DBENV $SYNCENV node:22-alpine node --experimental-strip-types --no-warnings --import ./reg.mjs build.ts $MODE
rm -f "$D/data/cand.jsonl" "$D/data/res.jsonl"
# ?agent=1: the agent's Postgres tables are rebuilt from the store (the file mode ignores it).
docker exec chip-search wget -qO- --post-data= "http://127.0.0.1:3311/reload?agent=1"
