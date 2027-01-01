# Desarrollo Local y Pruebas

## Entorno Local

| Servicio | Herramienta | Dirección por defecto | Base de datos / salida |
|---|---|---|---|
| Backend API | FastAPI + Uvicorn | `http://127.0.0.1:8000` | `data/pv.sqlite` (relativa a la raíz del repo) |
| Frontend Web | React 19 + Vite 8 | `http://localhost:5173` | `frontend/dist/` |
| Extensión MV3 | Vite 8 + Chrome MV3 | Cargar carpeta `extension/dist/` | `extension/private-vault-extension.zip` |

El servidor Vite del frontend incluye proxy `/api -> http://127.0.0.1:8000` en `dev` y `preview`.

## Configuración Inicial

1. Copia `.env.example` a `.env` en la raíz del repositorio:
   ```powershell
   Copy-Item .env.example .env
   ```
   Asegúrate de tener `PV_ENV=dev` y `PV_COOKIE_SECURE=false` para pruebas por HTTP en `localhost`.

2. **Backend**:
   ```powershell
   cd backend
   .\.venv\Scripts\python.exe -m pip install -r requirements.txt
   .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
   ```

3. **Frontend**:
   ```powershell
   cd frontend
   npm ci
   npm run dev
   ```

## Suite de Verificación Completa

```powershell
# 1. Tests Backend (19 tests: seguridad, invitaciones, PBKDF2, TOTP reset, backup WAL, v2, 409, reset script)
cd backend
.\.venv\Scripts\pytest.exe -v

# 2. Tests Frontend (49 tests) + TypeScript + Build Producción
cd ..\frontend
npx vitest run
npx tsc -b
npm run build

# 3. Extensión MV3
cd ..\extension
npm ci
npm run build
```

## Scripts Útiles en `backend/scripts/`

- `backup_server.py`: Copia de seguridad online segura para SQLite en modo WAL (`sqlite3.Connection.backup()` + `PRAGMA quick_check` + adjuntos `.tar.gz` + retención automática).
- `reset_keep_admin.py`: Reinicia tablas operativas conservando únicamente la cuenta admin (`--dry-run` recomendado primero; incluye protecciones estrictas de directorio de adjuntos para no tocar la base de datos SQLite).
