#!/usr/bin/env bash
# Run this ON each app server (web-01, web-02) to deploy/update InsureTrack.
# Usage: ./deploy.sh <instance-name>   e.g. ./deploy.sh web-01
set -euo pipefail

INSTANCE_NAME="${1:?Usage: deploy.sh <instance-name>}"
APP_DIR=/opt/insuretrack
REPO_URL="git@github.com:YOUR_USERNAME/insuretrack.git"   # replace before first deploy

if [ ! -d "$APP_DIR/.git" ]; then
  sudo mkdir -p "$APP_DIR"
  sudo chown "$(whoami)" "$APP_DIR"
  git clone "$REPO_URL" "$APP_DIR"
fi

cd "$APP_DIR"
git pull
npm ci --omit=dev

if [ ! -f .env ]; then
  echo "Create $APP_DIR/.env from .env.example first (DATABASE_URL must point at the shared Postgres host, INSTANCE_NAME=$INSTANCE_NAME)." >&2
  exit 1
fi

# Schema is applied once, from whichever server runs migrate first —
# CREATE TABLE IF NOT EXISTS makes re-runs harmless.
npm run migrate

sudo cp deployment/insuretrack.service /etc/systemd/system/insuretrack.service
sudo systemctl daemon-reload
sudo systemctl enable insuretrack
sudo systemctl restart insuretrack
sudo systemctl status insuretrack --no-pager
