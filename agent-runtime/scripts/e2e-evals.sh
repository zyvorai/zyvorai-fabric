#!/usr/bin/env bash
# Copyright 2026 Zyvor AI Labs · https://zyvor.dev
# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

# End-to-end check of the eval routes on real sockets. No FluxVM needed: sessions cannot start
# (the runtime answers 502), so every case must be recorded as failed, never left hanging.
#   cargo build --release && agent-runtime/scripts/e2e-evals.sh
set -uo pipefail
BIN="${BIN:-$(cd "$(dirname "$0")/.." && pwd)/target/release/zyvor-fabric-agent-runtime}"
W="$(mktemp -d /tmp/zyvor-evals-e2e.XXXXXX)"
API=http://127.0.0.1:19196
TOKEN=e2e-token
PASS=0; FAIL=0
pids=()
cleanup() { for p in "${pids[@]}"; do kill "$p" 2>/dev/null; done; rm -rf "$W"; }
trap cleanup EXIT
check() { if [[ "$3" == *"$2"* ]]; then echo "PASS  $1"; PASS=$((PASS+1)); else echo "FAIL  $1  (want '$2', got '$3')"; FAIL=$((FAIL+1)); fi; }
api() { curl -s -o "$W/body" -w '%{http_code}' -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' "$@"; }
body() { cat "$W/body"; }
jq_() { python3 -c "import sys,json; d=json.load(sys.stdin); print($1)"; }

start_runtime() {
  ZYVOR_AGENT_API_TOKEN=$TOKEN ZYVOR_AGENT_LISTEN=127.0.0.1:19196 ZYVOR_AGENT_EGRESS_LISTEN=127.0.0.1:19182 \
  ZYVOR_AGENT_PROXY_LISTEN=127.0.0.1:19183 ZYVOR_AGENT_STATE_DIR="$W/state" ZYVOR_AGENT_SNAPSHOT_DIR="$W/snap" \
  ZYVOR_AGENT_FLUXVM_URL=http://127.0.0.1:1 ZYVOR_AGENT_SYNC_INTERVAL_MS=3600000 \
  "$BIN" >"$W/runtime.log" 2>&1 & RT=$!; pids+=($RT)
  for _ in $(seq 50); do curl -s -o /dev/null "$API/v1/agents" -H "Authorization: Bearer $TOKEN" && return 0; sleep 0.2; done
  echo "runtime did not start"; cat "$W/runtime.log"; exit 1
}

start_runtime
BUNDLE=$(printf 'export default 1' | base64)
api -X POST "$API/v1/agents" -d "{\"name\":\"bot\",\"bundle_base64\":\"$BUNDLE\",\"manifest\":{\"template\":\"t\"}}" >/dev/null

echo "== validation"
case_ok='{"name":"c1","input":{},"checks":[{"kind":"completed"},{"kind":"contains","text":"x"}]}'
check "an unknown agent is 404" 404 "$(api -X POST "$API/v1/evals" -d "{\"name\":\"n\",\"agent\":\"nope\",\"cases\":[$case_ok]}")"
check "no cases is 400" 400 "$(api -X POST "$API/v1/evals" -d '{"name":"n","agent":"bot","cases":[]}')"
check "  ...with a reason" "1 to 50 cases" "$(body)"
check "a case with no checks is 400" 400 "$(api -X POST "$API/v1/evals" -d '{"name":"n","agent":"bot","cases":[{"name":"c","checks":[]}]}')"
check "a bad regex is 400" 400 "$(api -X POST "$API/v1/evals" -d '{"name":"n","agent":"bot","cases":[{"name":"c","checks":[{"kind":"matches","pattern":"("}]}]}')"
check "an unknown check kind is rejected" 4 "$(api -X POST "$API/v1/evals" -d '{"name":"n","agent":"bot","cases":[{"name":"c","checks":[{"kind":"nope"}]}]}')"

echo "== create, list, run"
check "a valid eval is created" 201 "$(api -X POST "$API/v1/evals" -d "{\"name\":\"basics\",\"agent\":\"bot\",\"cases\":[$case_ok]}")"
EID=$(body | jq_ 'd["id"]')
api "$API/v1/evals" >/dev/null; check "it is listed" basics "$(body)"
check "running an unknown eval is 404" 404 "$(api -X POST "$API/v1/evals/00000000-0000-0000-0000-000000000000/run")"
check "a run is accepted" 202 "$(api -X POST "$API/v1/evals/$EID/run")"
check "  ...and records the deployed agent version" '"agent_version"' "$(body)"
status=""
for _ in $(seq 40); do
  api "$API/v1/eval-runs?eval_id=$EID" >/dev/null
  status=$(body | jq_ 'd["items"][0]["status"]')
  [[ "$status" == "done" ]] && break; sleep 0.5
done
check "the run finishes instead of hanging" done "$status"
check "a case that could not start is recorded as failed" False "$(body | jq_ 'd["items"][0]["results"][0]["passed"]')"
check "  ...with the reason" error "$(body | jq_ '"error" if d["items"][0]["results"][0].get("error") else "none"')"

echo "== a restart closes a run that was still going"
kill $RT; wait $RT 2>/dev/null
python3 - "$W/state" "$EID" <<'PY'
import sys, json, uuid, datetime
state, eid = sys.argv[1:]
now = datetime.datetime.now(datetime.timezone.utc).isoformat()
runs = json.load(open(f"{state}/eval_runs.json"))
runs.append({"id": str(uuid.uuid4()), "eval_id": eid, "agent": "bot", "agent_version": "v", "status": "running",
             "started_at": now, "finished_at": None, "total": 1, "results": []})
json.dump(runs, open(f"{state}/eval_runs.json", "w"))
PY
start_runtime
api "$API/v1/eval-runs?eval_id=$EID" >/dev/null
check "no run is left running after a restart" 0 "$(body | jq_ 'sum(1 for r in d["items"] if r["status"]=="running")')"
check "  ...the interrupted case is named" interrupted "$(body)"

echo "== delete"
check "deleting an eval is 204" 204 "$(api -X DELETE "$API/v1/evals/$EID")"
check "  ...and a second delete is 404" 404 "$(api -X DELETE "$API/v1/evals/$EID")"
api "$API/v1/eval-runs?eval_id=$EID" >/dev/null
check "  ...its runs go with it" '"items":[]' "$(body | tr -d ' \n')"

echo; echo "passed $PASS, failed $FAIL"
[[ $FAIL -eq 0 ]]
