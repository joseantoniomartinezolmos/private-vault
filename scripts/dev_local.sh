#!/usr/bin/env sh
# Desarrollo local: backend + frontend (Linux/macOS)
set -eu

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

command -v python3 >/dev/null 2>&1 || command -v python >/dev/null 2>&1 || {
  echo "python no encontrado" >&2
  exit 1
}
command -v npm >/dev/null 2>&1 || { echo "npm no encontrado" >&2; exit 1; }

PYTHON="$(command -v python3 2>/dev/null || command -v python)"

if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo "==> Creado .env"
fi

VENV="$ROOT/backend/.venv"
if [ ! -d "$VENV" ]; then
  echo "==> Creando venv..."
  "$PYTHON" -m venv "$VENV"
fi

"$VENV/bin/pip" install -q -r "$ROOT/backend/requirements.txt"

if [ ! -d "$ROOT/frontend/node_modules" ]; then
  echo "==> npm ci (frontend)..."
  (cd "$ROOT/frontend" && npm ci)
fi

export PV_ENV="${PV_ENV:-dev}"
export PV_BACKEND_HOST="${PV_BACKEND_HOST:-127.0.0.1}"
export PV_BACKEND_PORT="${PV_BACKEND_PORT:-8001}"
export PV_COOKIE_SECURE="${PV_COOKIE_SECURE:-false}"
export PV_COOKIE_SAMESITE="${PV_COOKIE_SAMESITE:-lax}"
export PV_DB_PATH="${PV_DB_PATH:-data/pv.sqlite}"

echo ""
echo "==> PRIVATE VAULT — desarrollo local"
echo "    Frontend: http://localhost:5173/"
echo ""

(cd "$ROOT/backend" && "$VENV/bin/uvicorn" app.main:app \
  --host "$PV_BACKEND_HOST" --port "$PV_BACKEND_PORT" --reload) &
BACK_PID=$!

trap 'kill "$BACK_PID" 2>/dev/null || true' EXIT INT TERM

sleep 2
(cd "$ROOT/frontend" && npm run dev)
