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
for bad in zyvor-fabric-lab-jwt-change-me REPLACE_ME change-me change-me-to-a-long-random-string \
  eval-jwt-secret-at-least-32-chars your-64-char-secret-here my-production-secret short aaaaaaaaaaaaaaa; do
  if helm template t "$chart" --set "security.jwtSecret=$bad" >/dev/null 2>&1; then
    echo "FAIL: placeholder '$bad' accepted"; exit 1
  fi
done
helm template t "$chart" --set security.jwtSecret=abcdefghijklmnopqrstuvwxyz012345 | grep -q 'jwt-secret: "abcdefghijklmnopqrstuvwxyz012345"' \
  || { echo "FAIL: explicit secret not honoured"; exit 1; }
# Upgrades: `lookup` returns nothing under `helm template`, so render a copy of
# the chart whose existing Secret comes from a test value instead. The copy is
# left in the temporary directory.
copy="$(mktemp -d)/chart"
cp -R "$chart" "$copy"
sed 's/lookup "v1" "Secret" .Release.Namespace $name/.Values.testExistingSecret/' \
  "$chart/templates/secret.yaml" >"$copy/templates/secret.yaml"
grep -q '.Values.testExistingSecret' "$copy/templates/secret.yaml" \
  || { echo "FAIL: could not stub the Secret lookup"; exit 1; }
upgraded_jwt() {
  helm template t "$copy" --set "testExistingSecret.data.jwt-secret=$(printf %s "$1" | base64 | tr -d '\n')" \
    | sed -n 's/^  jwt-secret: "\(.*\)"$/\1/p'
}
for stale in zyvor-fabric-lab-jwt-change-me change-me-to-a-long-random-string REPLACE_ME short; do
  new="$(upgraded_jwt "$stale")"
  { [ "$new" != "$stale" ] && [ "${#new}" -ge 32 ]; } \
    || { echo "FAIL: upgrade kept existing jwt secret '$stale'"; exit 1; }
done
[ "$(upgraded_jwt abcdefghijklmnopqrstuvwxyz012345)" = abcdefghijklmnopqrstuvwxyz012345 ] \
  || { echo "FAIL: upgrade replaced a good jwt secret"; exit 1; }
if printf '%s\n' "$out" | grep -q 'cors_origins = \["\*"\]'; then echo "FAIL: wildcard CORS default"; exit 1; fi
echo "helm secret checks OK"
