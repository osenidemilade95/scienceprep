#!/usr/bin/env bash
# SciencePrep — fresh instabox setup (run from the extracted jupeb-prep folder)
set -euo pipefail
APP_DIR="$(cd "$(dirname "$0")/.." && pwd)"
SERVER_DIR="$APP_DIR/server"
export PATH="$HOME/.local/share/mise/installs/node/latest/bin:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH"

command -v node >/dev/null || { echo "ERROR: node not found. Install Node 20+ (mise install node) and re-run."; exit 1; }
echo "node: $(node --version) at $(command -v node)"

[ -f "$SERVER_DIR/.env.local" ] && chmod 600 "$SERVER_DIR/.env.local" || echo "WARNING: server/.env.local missing — server will warn about AUTH_SECRET"
mkdir -p "$SERVER_DIR/data/chat-uploads" "$SERVER_DIR/data/uploads"

if command -v systemctl >/dev/null 2>&1 && sudo -n true 2>/dev/null; then
  NODE_BIN="$(command -v node)"
  sudo tee /etc/systemd/system/scienceprep.service >/dev/null <<UNIT
[Unit]
Description=SciencePrep server
After=network.target

[Service]
WorkingDirectory=$SERVER_DIR
ExecStart=$NODE_BIN server.js
Restart=always
RestartSec=3
Environment=PORT=4180

[Install]
WantedBy=multi-user.target
UNIT
  sudo systemctl daemon-reload
  sudo systemctl enable --now scienceprep
  echo "Installed and started systemd service 'scienceprep' (restart=always, enabled on boot)."
else
  echo "systemd/sudo unavailable — starting with nohup instead (no autostart on reboot)."
  mkdir -p /data/tmp/opencode
  (cd "$SERVER_DIR" && setsid nohup node server.js > /data/tmp/opencode/scienceprep-server.log 2>&1 < /dev/null &)
fi

sleep 2
if curl -fs http://127.0.0.1:4180/api/health >/dev/null; then
  echo "HEALTH OK: http://127.0.0.1:4180/api/health"
else
  echo "ERROR: server did not answer on :4180. Check: journalctl -u scienceprep -n 50 (or /data/tmp/opencode/scienceprep-server.log)"
  exit 1
fi

cat <<EOF

Next steps:
1. In the instabox dashboard for THIS machine, publish port 4180.
   Your public URL will look like: https://4180-<machine-id>.instabox.tech
2. Open that URL, log in with the admin account from server/.env.local.
3. Take a snapshot of this machine once verified (dashboard) — that is your backup.
   Store data lives in server/data/store.json (+ uploads in server/data/uploads and server/data/chat-uploads).
EOF
