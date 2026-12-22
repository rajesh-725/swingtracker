#!/usr/bin/env bash
set -euo pipefail

[ -f .env ] || cp .env.example .env
[ -d node_modules ] || npm install
[ -f dist/client/index.html ] || npm run build

echo "SwingTracker running at http://127.0.0.1:3010"
npm start
