#!/bin/sh
# Starts (or restarts) the chip search service from the code in /opt/chip-search/code.
# On the app's Docker network only: the app reaches it as http://chip-search:3311,
# nothing outside the server can.
# The query agent (agent2.ts): "on" = everyone (owner, 30 Nov 2026), "test" = only the calls that ask
# for it (the chat asks for admins), "off" = nobody. A word in /opt/chip-search/agent2.mode overrides "on".
set -eu
D=/opt/chip-search
# The Cloudflare keys for reading one person's whole CV live (the bridge, 1 Dec 2026), when the file is there.
R2ENV=""
[ -f "$D/r2.env" ] && R2ENV="--env-file $D/r2.env"
# Agent settings (1 Dec 2026), when the file is there: CHIP_AGENT_MODEL, CHIP_AGENT2_MODEL, CHIP_AGENT2_EFFORT.
# Change one and run this script again - no release needed.
AGENTENV=""
[ -f "$D/agent.env" ] && AGENTENV="--env-file $D/agent.env"
# The Postgres store (8 Dec 2026), when the file is there: CHIP_PG_URL, CHIP_PG_READ_URL, CHIP_CARD_SECRET, and
# CHIP_STORE=postgres to read the cards from it (without that line the service keeps the cards file).
DBENV=""
[ -f "$D/db.env" ] && DBENV="--env-file $D/db.env"
docker rm -f chip-search 2>/dev/null || true
docker run -d --name chip-search --restart unless-stopped --network career141_default \
  --memory 4g -v "$D/data:/data:ro" -v "$D/code:/app:ro" -w /app/services/chip-search \
  -e ANTHROPIC_API_KEY="$(grep '^ANTHROPIC_API_KEY=' /opt/ta-prod/.env.production | cut -d= -f2- || true)" \
  -e OPENROUTER_API_KEY="$(grep '^OPENROUTER_API_KEY=' /opt/ta-prod/.env.production | cut -d= -f2- || true)" \
  -e CHIP_CARDS=/data/cards.jsonl \
  -e QDRANT_URL="${CHIP_QDRANT_URL:-http://qdrant:6333}" \
  -e QDRANT_API_KEY="$(grep '^QDRANT_API_KEY=' /opt/ta-prod/.env.production | cut -d= -f2- || true)" \
  $R2ENV $AGENTENV $DBENV \
  -e C141_CHIP_AGENT2="${C141_CHIP_AGENT2:-$(cat "$D/agent2.mode" 2>/dev/null || echo on)}" \
  node:22-alpine node --experimental-strip-types --no-warnings --import ./reg.mjs server.ts
