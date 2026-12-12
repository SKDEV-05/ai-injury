# Athlete Shield (Dr. Safety) - One-Click Offline Stand Launcher
Write-Host "=== Demarrage Athlete Shield (Backend + Frontend) ===" -ForegroundColor Cyan

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $root "backend"
$frontendDir = Join-Path $root "frontend"
$pythonExe = Join-Path $backendDir ".venv\Scripts\python.exe"

if (-not (Test-Path $pythonExe)) {
    Write-Host "Erreur: .venv introuvable dans $backendDir" -ForegroundColor Red
    exit 1
}

Write-Host "[1/2] Lancement Backend FastAPI (http://127.0.0.1:8050)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$backendDir'; & '$pythonExe' -m uvicorn main:app --host 0.0.0.0 --port 8050"

Write-Host "[2/2] Lancement Frontend Next.js (http://localhost:3000)..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$frontendDir'; npm run dev -- --webpack"

Start-Sleep -Seconds 3
Start-Process "http://localhost:3000"
Write-Host "Pret pour la demonstration !" -ForegroundColor Yellow
