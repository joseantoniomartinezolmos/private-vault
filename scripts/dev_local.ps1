# Desarrollo local: backend (FastAPI) + frontend (Vite).
# Uso: desde la raiz del proyecto:
#   .\scripts\dev_local.ps1

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Assert-Command($name) {
  if (-not (Get-Command $name -ErrorAction SilentlyContinue)) {
    throw "No se encontro '$name'. Instalalo y vuelve a ejecutar el script."
  }
}

Assert-Command 'python'
Assert-Command 'npm'

if (-not (Test-Path '.env')) {
  if (Test-Path '.env.example') {
    Copy-Item '.env.example' '.env'
    Write-Host '==> Creado .env desde .env.example'
  }
}

$venv = Join-Path $Root 'backend\.venv'
if (-not (Test-Path $venv)) {
  Write-Host '==> Creando entorno virtual Python...'
  python -m venv $venv
}

$pip = Join-Path $venv 'Scripts\pip.exe'
$python = Join-Path $venv 'Scripts\python.exe'
$backendDir = Join-Path $Root 'backend'
$frontendDir = Join-Path $Root 'frontend'
$requirements = Join-Path $backendDir 'requirements.txt'

Write-Host '==> Instalando dependencias del backend...'
& $pip install -q -r $requirements

$nodeModules = Join-Path $frontendDir 'node_modules'
$nobleHashes = Join-Path $frontendDir 'node_modules\@noble\hashes'
$needsFrontendInstall = (-not (Test-Path $nodeModules)) -or (-not (Test-Path $nobleHashes))
if ($needsFrontendInstall) {
  Write-Host '==> Instalando dependencias del frontend (npm install)...'
  Push-Location $frontendDir
  npm install --strict-ssl=false
  Pop-Location
}

if (-not $env:PV_DB_PATH) { $env:PV_DB_PATH = 'data/pv.sqlite' }
if (-not $env:PV_COOKIE_SECURE) { $env:PV_COOKIE_SECURE = 'false' }
if (-not $env:PV_COOKIE_SAMESITE) { $env:PV_COOKIE_SAMESITE = 'lax' }
if (-not $env:PV_ENV) { $env:PV_ENV = 'dev' }
if (-not $env:PV_BACKEND_HOST) { $env:PV_BACKEND_HOST = '0.0.0.0' }
if (-not $env:PV_BACKEND_PORT) { $env:PV_BACKEND_PORT = '8000' }

Write-Host ''
Write-Host '==> PRIVATE VAULT - Servidor de Desarrollo con código QR Móvil' -ForegroundColor Cyan
Write-Host '    Escanea el código QR que aparecerá abajo con la cámara de tu móvil para abrir la app' -ForegroundColor Yellow
Write-Host '    API Backend: http://127.0.0.1:8000/api/'
Write-Host '    Para parar: Ctrl+C en esta ventana'
Write-Host ''

$uvicornArgs = @(
  '-m', 'uvicorn', 'app.main:app',
  '--host', $env:PV_BACKEND_HOST,
  '--port', $env:PV_BACKEND_PORT,
  '--reload'
)

$backendJob = Start-Process -FilePath $python -ArgumentList $uvicornArgs -WorkingDirectory $backendDir -PassThru -WindowStyle Normal

Start-Sleep -Seconds 2

Push-Location $frontendDir
try {
  npm run dev
}
finally {
  Pop-Location
  if (-not $backendJob.HasExited) {
    Stop-Process -Id $backendJob.Id -Force -ErrorAction SilentlyContinue
  }
}
