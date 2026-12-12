#!/usr/bin/env bash
# Copyright 2026 Zyvor AI Labs · https://zyvor.dev
# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0

# Render docs/social/sentra-card.html (the one source) with headless Chrome + macOS sips.
#   ./docs/social/build-social-card.sh
# Writes:
#   docs/social/sentra-share-card.png      (1200x630, light: README + site Open Graph)
#   docs/social/sentra-share-card-dark.png (1200x630, dark: README dark theme; NOT copied to the site)
#   docs/social/sentra-social-card.jpg     (1600x900, dark: LinkedIn / X)
#   website/static/img/social-card.png     (byte copy of the light share PNG)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(cd "$HERE/../.." && pwd)"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
[[ -x "$CHROME" ]] || { echo "Google Chrome not found (set CHROME=...)" >&2; exit 1; }

shot() {  # theme width height scale out fmt
  local theme="$1" w="$2" h="$3" scale="$4" out="$5" fmt="$6" raw
  raw="$(mktemp "${TMPDIR:-/tmp}/sentra-card.XXXXXX.png")"
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor="$scale" \
    --window-size="${w},${h}" --screenshot="$raw" "file://$HERE/sentra-card.html?theme=${theme}&h=${h}" >/dev/null 2>&1
  if [[ "$fmt" == jpeg ]]; then sips -s format jpeg -s formatOptions 92 "$raw" --out "$out" >/dev/null
  else sips -s format png "$raw" --out "$out" >/dev/null; fi
  rm -f "$raw"
  echo "wrote ${out#"$ROOT"/} ($(sips -g pixelWidth -g pixelHeight "$out" | awk '/pixel/{printf "%s ", $2}')px, $(du -k "$out" | cut -f1) KB)"
}

shot light 1200 630 1 "$HERE/sentra-share-card.png" png
shot dark  1200 630 1 "$HERE/sentra-share-card-dark.png" png
shot dark  1200 675 1.3333 "$HERE/sentra-social-card.jpg" jpeg
cp "$HERE/sentra-share-card.png" "$ROOT/website/static/img/social-card.png"
echo "wrote website/static/img/social-card.png (copy of sentra-share-card.png)"
