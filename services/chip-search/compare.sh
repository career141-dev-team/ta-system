#!/bin/sh
# Old against new, on the server (8 Dec 2026). Starts two throwaway copies of the chip search from the released
# code - chip-cmp-file on the cards files, chip-cmp-pg on the chip_search database - asks both the same requests
# (compare.ts, compare-requests.txt) and removes them. The live chip-search container is not touched.
#
#   sh compare.sh          the word search with no AI (free; the two lists must be identical)
#   sh compare.sh agent    the Database chat's query agent, with AI (about 120 agent runs: costs a few dollars)
#   sh compare.sh search stage2   (or: agent stage2) the Postgres copy also searches without cards in memory
#                          (CHIP_ENGINE=postgres, pool.ts): the check before Stage 2 goes live
#
# Needs db.env (the Postgres logins) and about 6 GB of free memory: each copy holds every card. Run it in a quiet hour.
# The Postgres copy builds the agent's tables in chip_search if they are not there yet.
set -eu
D=/opt/chip-search
MODE="${1:-search}"
IMG=node:22-alpine
[ -f "$D/db.env" ] || { echo "no $D/db.env - the Postgres logins are needed"; exit 1; }
KEYS="-e ANTHROPIC_API_KEY= -e OPENROUTER_API_KEY="
if [ "$MODE" = agent ]; then
  # The keys go in a private file, not on the command line (8 Dec 2026: a space after "KEY=" in .env.production split
  # the unquoted line and docker printed the key as the image name). Spaces and quotes around a value are dropped, as
  # dotenv does; the last line wins.
  KEYF=$(mktemp); chmod 600 "$KEYF"
  for k in ANTHROPIC_API_KEY OPENROUTER_API_KEY QDRANT_API_KEY; do
    printf '%s=%s\n' "$k" "$(grep "^$k=" /opt/ta-prod/.env.production | tail -n 1 | cut -d= -f2- | sed 's/^[[:space:]"'\'']*//; s/[[:space:]"'\'']*$//' || true)" >> "$KEYF"
  done
  printf 'QDRANT_URL=%s\n' "${CHIP_QDRANT_URL:-http://qdrant:6333}" >> "$KEYF"
  KEYS="--env-file $KEYF"
fi
AGENTENV=""
[ -f "$D/agent.env" ] && AGENTENV="--env-file $D/agent.env"
gone() { docker rm -f chip-cmp-file chip-cmp-pg >/dev/null 2>&1 || true; [ -n "${KEYF:-}" ] && rm -f "$KEYF"; true; }
trap gone EXIT
docker rm -f chip-cmp-file chip-cmp-pg >/dev/null 2>&1 || true
start() {
  name=$1; shift
  # shellcheck disable=SC2086
  docker run -d --name "$name" --network career141_default --memory 3g \
    -v "$D/data:/data:ro" -v "$D/code:/app:ro" -w /app/services/chip-search \
    -e CHIP_CARDS=/data/cards.jsonl -e CHIP_SEARCH_LOG=/tmp/searches.log -e C141_CHIP_SETTINGS_URL=off -e C141_CHIP_AGENT2=on \
    $KEYS $AGENTENV "$@" $IMG node --experimental-strip-types --no-warnings --import ./reg.mjs server.ts >/dev/null
}
start chip-cmp-file -e CHIP_STORE=file
ENGINE="-e CHIP_ENGINE=memory"
[ "${2:-}" = stage2 ] && ENGINE="-e CHIP_ENGINE=postgres"
# shellcheck disable=SC2086
start chip-cmp-pg --env-file "$D/db.env" -e CHIP_STORE=postgres $ENGINE
# Ready = cards loaded and the agent's table built (the file copy's SQLite build takes a few minutes).
for name in chip-cmp-file chip-cmp-pg; do
  i=0
  until docker exec "$name" wget -qO- http://127.0.0.1:3311/health 2>/dev/null | grep -q '"tableRows":[1-9]'; do
    i=$((i + 1))
    [ "$i" -gt 90 ] && { echo "$name was not ready after 15 minutes:"; docker logs --tail 20 "$name"; exit 1; }
    sleep 10
  done
  echo "$name ready: $(docker exec "$name" wget -qO- http://127.0.0.1:3311/health | cut -c1-160)"
done
docker exec chip-cmp-pg wget -qO- http://127.0.0.1:3311/health | grep -q '"store":"postgres"' || { echo "chip-cmp-pg is not reading Postgres (store empty?) - nothing compared"; exit 1; }
if [ "${2:-}" = stage2 ]; then
  docker exec chip-cmp-pg wget -qO- http://127.0.0.1:3311/health | grep -q '"engine":"postgres"' || { echo "chip-cmp-pg is not searching without cards in memory - nothing compared"; exit 1; }
fi
docker run --rm --network career141_default -v "$D/code:/app:ro" -w /app/services/chip-search $IMG \
  node --experimental-strip-types --no-warnings --import ./reg.mjs compare.ts http://chip-cmp-file:3311 http://chip-cmp-pg:3311 "$MODE"
