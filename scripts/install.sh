#!/bin/bash
# Copyright 2026 Zyvor AI Labs · https://zyvor.dev
# SPDX-License-Identifier: LicenseRef-Zyvor-Production-2.0
set -euo pipefail

echo "=== Sentra installer (sentrad) ==="
echo "Zyvor suite — zyvor.dev · HyperSDK · © 2026"
echo "No git clone required after you have this tree."
echo ""

# Build backend
echo "[1/6] Building backend..."
cd backend
cargo build --release
cd ..

# Build web UI
echo "[2/6] Building web UI..."
cd web
npm install --silent
npm run build
cd ..

# Install binaries
echo "[3/6] Installing binaries..."
sudo install -d /usr/bin
sudo install -m 0755 backend/target/release/sentrad  /usr/bin/sentrad
sudo install -m 0755 backend/target/release/sentractl      /usr/bin/sentractl
# sentractl was named zyvorctl before the rename; drop a stale copy
sudo rm -f /usr/bin/zyvorctl /usr/local/bin/zyvorctl

# Install config
echo "[4/6] Installing configuration..."
sudo install -d /etc/sentrad
sudo install -m 0644 configs/sentrad.toml /etc/sentrad/sentrad.toml
sudo install -m 0644 configs/sentrad.env  /etc/sentrad/sentrad.env
sudo install -m 0644 configs/pam.d/sentrad /etc/pam.d/sentrad

# Create the sentrad system group and runtime directories directly
# (no systemd-sysusers/tmpfiles dependency — the daemon also creates these
# defensively at startup, see daemon.rs::ensure_runtime_dirs, but creating
# them here up front gets ownership/mode right from first boot).
echo "[5/6] Creating system group and directories..."
getent group sentrad >/dev/null || sudo groupadd -r sentrad
sudo install -d /var/lib/sentrad/images
sudo install -d -m 0750 /var/lib/sentrad/state
sudo install -d /run/sentrad
sudo install -d /var/log/sentrad

# Install systemd units (optional — nothing here enables or starts them;
# sentrad runs fine without systemd at all, this is only for
# operators who choose to supervise it that way).
sudo install -d /usr/lib/systemd/system
sudo install -m 0644 systemd/sentrad.service /usr/lib/systemd/system/sentrad.service
if command -v systemctl &>/dev/null; then
    sudo systemctl daemon-reload
fi

sudo install -d /etc/modules-load.d
sudo install -m 0644 configs/modules-load.d/sentrad.conf /etc/modules-load.d/sentrad.conf

# Install web UI
echo "[6/6] Installing web UI..."
sudo install -d /usr/share/sentrad/web
sudo cp -r web/dist/* /usr/share/sentrad/web/

echo ""
echo "=== Installation complete ==="
echo ""
echo "To run sentrad directly:"
echo "  sudo sentrad"
echo ""
echo "Or, if you'd rather run it under systemd:"
echo "  sudo systemctl enable --now sentrad.service"
echo "  sudo systemctl status sentrad"
echo ""
echo "To enable debug logging:"
echo "  echo 'SENTRAD_LOG_LEVEL=debug' | sudo tee -a /etc/sentrad/sentrad.env"
echo ""
echo "Access web UI at http://localhost:9095"
echo "Use sentractl from the command line"
