#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
# Run after starting the demo profile. Overwrites only the single synthetic demo row.
work=$(mktemp -d)
trap 'rm -rf -- "$work"' EXIT
compose=(sudo docker compose --profile demo)
base=http://127.0.0.1:8001/demo/snapshot
normal=$(curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:8000/demo/snapshot)
test "$normal" = 404
curl --fail -sS -H 'Content-Type: application/json' -d '{"battery_percent":68,"network":"wifi"}' "$base" > "$work/post.json"
"${compose[@]}" restart demo-api
for i in {1..30}; do
    if curl --fail -sS "$base" > "$work/get.json" 2>/dev/null; then break; fi
    sleep 1
done
"${compose[@]}" exec -T db sh -c 'psql -X -v ON_ERROR_STOP=1 -At -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "SELECT row_to_json(t) FROM (SELECT id,collected_at,battery_percent,network FROM demo_snapshot WHERE slot=1) t"' > "$work/db.json"
curl --fail -sS http://127.0.0.1:5173/demo/snapshot > "$work/web.json"
python3 - "$work" <<'PY'
import json,sys
from pathlib import Path
from datetime import datetime
p=Path(sys.argv[1]); post,get,db,web=[json.loads((p/f'{x}.json').read_text()) for x in ('post','get','db','web')]
assert post == get == web, 'POST, GET after restart and web proxy differ'
for k in ('id','battery_percent','network'): assert post[k] == db[k], k
assert datetime.fromisoformat(post['collected_at'].replace('Z','+00:00')) == datetime.fromisoformat(db['collected_at']), 'timestamp mismatch'
print('PASS: default 404, persistence, API/DB/web proxy UUID and time')
print(json.dumps(post,ensure_ascii=False,indent=2))
PY
