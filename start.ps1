$ErrorActionPreference = "Stop"
Write-Host "Starting SwingTracker..." -ForegroundColor Cyan

if (-not (Test-Path ".env")) {
  Copy-Item ".env.example" ".env"
}

if (-not (Test-Path "node_modules")) {
  Write-Host "Installing dependencies..." -ForegroundColor Yellow
  npm install
}

if (-not (Test-Path "dist/client/index.html")) {
  Write-Host "Building frontend..." -ForegroundColor Yellow
  npm run build
}

Write-Host "SwingTracker running at http://127.0.0.1:3010" -ForegroundColor Green
Start-Process "http://127.0.0.1:3010"
npm start
