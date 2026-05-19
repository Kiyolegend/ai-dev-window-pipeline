Set-Location $PSScriptRoot
Write-Host ""
Write-Host "  =========================================" -ForegroundColor Cyan
Write-Host "   AI Dev Pipeline v3 - Launcher" -ForegroundColor Cyan
Write-Host "  =========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "[1/4] Checking for .env file..."
if (Test-Path ".env.txt") { Rename-Item ".env.txt" ".env"; Write-Host "  Renamed .env.txt to .env" -ForegroundColor Yellow }
if (-not (Test-Path ".env")) {
  Write-Host "  ERROR: No .env file found!" -ForegroundColor Red
  Write-Host "  Create .env in: $PSScriptRoot" -ForegroundColor Yellow
  Write-Host "  Contents:"
  Write-Host "    DATABASE_URL=postgresql://postgres:PASSWORD@localhost:5432/ai_pipeline"
  Write-Host "    PORT=5000"
  Write-Host "    SECRET_KEY=anyrandomstring123"
  Read-Host "Press Enter to exit"; exit 1
}
Write-Host "  [OK] .env found" -ForegroundColor Green

Write-Host ""
Write-Host "[2/4] Backend packages..."
$backendMods = Join-Path $PSScriptRoot "node_modules"
if (-not (Test-Path $backendMods)) {
  Write-Host "  Installing (first run - 1-2 min)..." -ForegroundColor Yellow
  npm install
  if ($LASTEXITCODE -ne 0) { Write-Host "  ERROR: npm install failed" -ForegroundColor Red; Read-Host "Press Enter to exit"; exit 1 }
} else { Write-Host "  [OK] Already installed" -ForegroundColor Green }

Write-Host ""
Write-Host "[3/4] Frontend packages..."
$frontendMods = Join-Path (Join-Path $PSScriptRoot "frontend") "node_modules"
if (-not (Test-Path $frontendMods)) {
  Write-Host "  Installing (first run - 1-2 min)..." -ForegroundColor Yellow
  npm install --prefix frontend
  if ($LASTEXITCODE -ne 0) { Write-Host "  ERROR: Frontend install failed" -ForegroundColor Red; Read-Host "Press Enter to exit"; exit 1 }
} else { Write-Host "  [OK] Already installed" -ForegroundColor Green }

Write-Host ""
Write-Host "[4/4] Building..."
node build.mjs
if ($LASTEXITCODE -ne 0) { Write-Host "  ERROR: Build failed" -ForegroundColor Red; Read-Host "Press Enter to exit"; exit 1 }
Write-Host "  [OK] Build complete" -ForegroundColor Green

Write-Host ""
Write-Host "  =========================================" -ForegroundColor Green
Write-Host "   App running at http://localhost:5000" -ForegroundColor Green
Write-Host "   Close this window to stop the server." -ForegroundColor Green
Write-Host "  =========================================" -ForegroundColor Green
Write-Host ""
Start-Process "http://localhost:5000"
npm start