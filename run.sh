#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
echo "Starting SwingTracker at http://localhost:8820 ..."
python3 app.py
