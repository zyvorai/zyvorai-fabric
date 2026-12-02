#!/usr/bin/env bash
# Copyright 2026 Zyvor AI Labs · https://zyvor.dev
# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
# Helm checks: default install gets a random JWT secret (never the public
# placeholder) and the placeholder is rejected.
set -euo pipefail
cd "$(dirname "$0")/.."
chart=charts/zyvor-fabric
out="$(helm template t "$chart")"
jwt="$(printf '%s\n' "$out" | sed -n 's/^  jwt-secret: "\(.*\)"$/\1/p')"
[ "${#jwt}" -ge 32 ] || { echo "FAIL: default jwt-secret missing or short"; exit 1; }
case "$jwt" in *change-me*) echo "FAIL: placeholder jwt secret rendered"; exit 1;; esac
jwt2="$(helm template t "$chart" | sed -n 's/^  jwt-secret: "\(.*\)"$/\1/p')"
[ "$jwt" != "$jwt2" ] || { echo "FAIL: jwt secret not random"; exit 1; }
for bad in zyvor-fabric-lab-jwt-change-me REPLACE_ME change-me; do
  if helm template t "$chart" --set "security.jwtSecret=$bad" >/dev/null 2>&1; then
    echo "FAIL: placeholder '$bad' accepted"; exit 1
  fi
done
helm template t "$chart" --set security.jwtSecret=abcdefghijklmnopqrstuvwxyz012345 | grep -q 'jwt-secret: "abcdefghijklmnopqrstuvwxyz012345"' \
  || { echo "FAIL: explicit secret not honoured"; exit 1; }
if printf '%s\n' "$out" | grep -q 'cors_origins = \["\*"\]'; then echo "FAIL: wildcard CORS default"; exit 1; fi
echo "helm secret checks OK"
