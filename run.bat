@echo off
title SwingTracker (Python)
cd /d "%~dp0"
echo Starting SwingTracker at http://localhost:8820 ...
start "" http://localhost:8820
python app.py
pause
