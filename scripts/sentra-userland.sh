#!/usr/bin/env bash
# Copyright 2026 Zyvor AI Labs · https://zyvor.dev
# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

# Run Sentra (fabricd + agent-runtime + the web console) as an ordinary user, with no root and no
# system service. Everything lives under $SENTRA_HOME (default ~/sentra-run), so removing that
# directory removes the deployment. Both services listen on loopback only: reach the console with
#   ssh -L 9195:127.0.0.1:9195 <host>      then open https://127.0.0.1:9195 (self-signed certificate)
#
#   sentra-userland.sh install <bin-dir> <web-dist-dir>   copy binaries and console, make secrets and config
#   sentra-userland.sh start | stop | restart | status
#
# Secrets are generated on first install into $SENTRA_HOME/secrets (mode 600) and never printed.
# The admin password is read once by fabricd on its first start: `cat $SENTRA_HOME/secrets/admin_password`.
# fabricd's FluxVM driver points at a dead address so it cannot act on a FluxVM on the same host; set
# fluxvm_url in $SENTRA_HOME/fabricd.toml, and ZYVOR_AGENT_FLUXVM_URL/TOKEN in secrets/runtime.env, to attach one.
set -euo pipefail
H="${SENTRA_HOME:-$HOME/sentra-run}"
FABRICD_PORT="${SENTRA_PORT:-9195}"
RUNTIME_PORT="${SENTRA_RUNTIME_PORT:-9096}"
EGRESS_PORT="${SENTRA_EGRESS_PORT:-18082}"

secret() { # file, generator command...
  local f="$H/secrets/$1"; shift
  [[ -s "$f" ]] || { (umask 077; "$@" > "$f"); }
  chmod 600 "$f"
}

install_cmd() {
  local bins="${1:?bin dir}" web="${2:?web dist dir}"
  mkdir -p "$H"/{bin,backend,web,data/tls,state,snap,secrets,logs,run}
  chmod 700 "$H/secrets"
  install -m 755 "$bins/zyvor-fabricd" "$bins/zyvor-fabric-agent-runtime" "$H/bin/"
  rm -rf "$H/web/dist.new"; cp -R "$web" "$H/web/dist.new"
  rm -rf "$H/web/dist"; mv "$H/web/dist.new" "$H/web/dist"
  secret runtime_token openssl rand -hex 32
  secret jwt_secret openssl rand -base64 32
  secret admin_password openssl rand -base64 18
  [[ -f "$H/secrets/runtime.env" ]] || { (umask 077; : > "$H/secrets/runtime.env"); }
  cat > "$H/fabricd.toml" <<TOML
[daemon]
listen = "127.0.0.1:$FABRICD_PORT"
public_url = "https://127.0.0.1:$FABRICD_PORT"
cors_origins = ["https://127.0.0.1:$FABRICD_PORT"]

[tls]
enabled = true
cert_path = "$H/data/tls/server.crt"
key_path = "$H/data/tls/server.key"

[storage]
path = "$H/data"
image_path = "$H/data/images"

[backup]
backup_dir = "$H/data/backups"

[network]
bridge = "br0"

[driver]
# Dead address on purpose: this deployment must not drive the FluxVM that may run on this host.
fluxvm_url = "http://127.0.0.1:1"

[agent_runtime]
base_url = "http://127.0.0.1:$RUNTIME_PORT"

[auth]
enabled = true
db_path = "$H/data/auth.db"
TOML
  echo "installed under $H"
}

running() { [[ -f "$H/run/$1.pid" ]] && kill -0 "$(cat "$H/run/$1.pid")" 2>/dev/null; }

start_cmd() {
  if ! running runtime; then
    ( set -a
      [[ -s "$H/secrets/runtime.env" ]] && . "$H/secrets/runtime.env"
      ZYVOR_AGENT_API_TOKEN="$(cat "$H/secrets/runtime_token")"
      ZYVOR_AGENT_LISTEN="127.0.0.1:$RUNTIME_PORT" ZYVOR_AGENT_EGRESS_LISTEN="127.0.0.1:$EGRESS_PORT"
      ZYVOR_AGENT_STATE_DIR="$H/state" ZYVOR_AGENT_SNAPSHOT_DIR="$H/snap"
      ZYVOR_AGENT_FLUXVM_URL="${ZYVOR_AGENT_FLUXVM_URL:-http://127.0.0.1:1}"
      set +a
      cd "$H"; setsid nohup "$H/bin/zyvor-fabric-agent-runtime" >> "$H/logs/runtime.log" 2>&1 &
      echo $! > "$H/run/runtime.pid" )
  fi
  if ! running fabricd; then
    ( export ZYVOR_FABRICD_CONFIG="$H/fabricd.toml"
      ZYVOR_FABRICD_JWT_SECRET="$(cat "$H/secrets/jwt_secret")"
      ZYVOR_FABRICD_ADMIN_PASSWORD="$(cat "$H/secrets/admin_password")"
      ZYVOR_FABRICD_AGENT_RUNTIME_TOKEN="$(cat "$H/secrets/runtime_token")"
      ZYVOR_FABRICD_LOG_LEVEL=info
      export ZYVOR_FABRICD_JWT_SECRET ZYVOR_FABRICD_ADMIN_PASSWORD ZYVOR_FABRICD_AGENT_RUNTIME_TOKEN
      cd "$H/backend"; setsid nohup "$H/bin/zyvor-fabricd" >> "$H/logs/fabricd.log" 2>&1 &
      echo $! > "$H/run/fabricd.pid" )
  fi
  sleep 2; status_cmd
}

stop_cmd() {
  for s in fabricd runtime; do
    if running $s; then kill "$(cat "$H/run/$s.pid")" 2>/dev/null || true; fi
    rm -f "$H/run/$s.pid"
  done
  echo stopped
}

status_cmd() {
  for s in runtime fabricd; do
    if running $s; then echo "$s: running (pid $(cat "$H/run/$s.pid"))"; else echo "$s: stopped"; fi
  done
  curl -sk -o /dev/null -w "console https://127.0.0.1:$FABRICD_PORT -> %{http_code}\n" "https://127.0.0.1:$FABRICD_PORT/" || true
}

case "${1:-}" in
  install) shift; install_cmd "$@" ;;
  start) start_cmd ;;
  stop) stop_cmd ;;
  restart) stop_cmd; start_cmd ;;
  status) status_cmd ;;
  *) sed -n 5,16p "$0"; exit 2 ;;
esac
