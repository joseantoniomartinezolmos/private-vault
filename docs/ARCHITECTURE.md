# Arquitectura Técnica del Sistema (Private Vault v2)

## 1. Visión General

**Private Vault** implementa una arquitectura cliente-servidor **Zero-Knowledge v2** basada en registros cifrados independientes (`enc_v = 2`). Todas las operaciones criptográficas sobre la bóveda (derivación de claves, cifrado/descifrado de registros, carpetas, adjuntos, evaluación de fortaleza y generación TOTP) ocurren **exclusivamente en el cliente**. El servidor nunca tiene acceso a la contraseña maestra, a la `vault_key` ni a las entradas en claro.

```mermaid
flowchart TB
    subgraph Clients["Clientes (Cifrado E2EE Local)"]
        WEB["Web App / PWA\n(React 19 + Vite 8 + Tailwind v4)"]
        EXT["Extensión MV3 v2.1.0\n(Vivaldi / Chrome / Brave / Edge)"]
        DESK["Escritorio Tauri v2\n(Windows / Linux / macOS)"]
        MOB["Android Capacitor 8\n(FLAG_SECURE + allowBackup=false)"]
    end

    subgraph Edge["Borde TLS / Proxy"]
        CF["Cloudflare Edge + Tunnel\n(private-vault)\no Caddy / Nginx TLS"]
    end

    subgraph Server["Stack Docker Compose (red interna pv-internal)"]
        FE["pv-frontend (Nginx 1.27)\n64 MiB · 50 PIDs\nSPA + Proxy /api/*"]
        LD["pv-landing (Nginx 1.27)\n64 MiB · 50 PIDs\nDescargas + /api/support/request"]
        BE["pv-backend (FastAPI + Uvicorn)\n256 MiB · 100 PIDs · UID 10001"]
        DB[("SQLite WAL\n/data/pv.sqlite\n+ /data/attachments/")]
    end

    WEB & EXT & DESK & MOB -->|HTTPS / TLS 1.3| CF
    CF --> FE & LD & BE
    FE -->|/api/*| BE
    LD -->|/api/support/request, /api/health| BE
    BE --> DB
```

---

## 2. Capa Cliente (`frontend/src/` y `extension/src/`)

### 2.1 Criptografía Zero-Knowledge y Estado
- **`lib/crypto.ts`**:
  - Derivación de clave maestra con **Argon2id** (`@noble/hashes/argon2`, `opslimit=2`, `memlimit_kib=65536` [64 MiB], salida de 32 bytes).
  - Envoltura de `vault_key` (32 bytes aleatorios) con **AES-256-GCM**.
  - Cifrado por registro independiente con nonce CSPRNG de 96 bits y **Additional Authenticated Data** (`AAD = UTF8("pv:v2:" + record_id)`), impidiendo intercambios de ciphertexts entre registros o cuentas.
- **`lib/store.ts` (`VaultStore`)**:
  - Cola de serialización asíncrona (`enqueue`) que previene condiciones de carrera entre ediciones rápidas.
  - Mutaciones puras sobre estado vivo (`mutateVault`) evitando clones profundos innecesarios en bóvedas grandes.
  - Sincronización incremental por cursor (`v2Sync` → `/api/v2/sync`), detección automática de saltos de revisión multi-dispositivo (`advanceRevisionOrPull`).
  - Envíos por lotes atómicos (`v2Batch`) acotados a **≤ 500 operaciones** y **≤ 6 MiB** por lote, ordenando siempre carpetas antes que entradas.
  - Resolución de conflictos HTTP `409 Conflict` e historial cifrado de versiones por registro (hasta 10 instantáneas).

### 2.2 Organización por Carpetas (`VaultView.tsx`, `folders.test.ts`)
- Carpetas cifradas como registros reales v2 (`record_type = "folder"`) sincronizadas entre Web y Extensión MV3.
- **Clonación fiel de carpetas en importación**: NordPass (`type=folder` / `shared_folder`), Bitwarden JSON/CSV, LastPass (`grouping`), 1Password (`Vault`/`Folder`/`Tags`), KeePass/KeePassXC (`Group` sin prefijo `Root/`), Proton Pass (`vault`) y Dashlane (`category`).
- **Eliminación controlada de carpetas**: al eliminar una carpeta el usuario elige explícitamente entre:
  - **Conservar las contraseñas** (por defecto): mueve las entradas a la raíz (sin carpeta).
  - **Eliminar también las contraseñas**: las traslada a la Papelera de forma reversible.
- **Menú de movimiento por entrada**: permite mover cualquier elemento individual a una carpeta existente o a la raíz directamente desde la vista de bóveda.

### 2.3 Cliente HTTP, Utilidades y Rendimiento
- **`lib/api.ts` & `lib/apiBase.ts`**: Compatibilidad dual: en Web usa rutas relativas `/api/*` con cookies `HttpOnly`; en Tauri/Capacitor/Extensión soporta URL personalizada HTTPS (`setCustomApiBaseUrl`) y cabecera `Authorization: Bearer <session_id>`.
- **`lib/totp.ts`**: Generador WebCrypto RFC 6238 en tiempo real (SHA-1/SHA-256/SHA-512) y parser `otpauth://`.
- **`lib/passwordStrength.ts`**: Carga diferida (lazy import) y reactiva de `@zxcvbn-ts/*` con limpieza de caché al bloquear la bóveda (`clearStrengthCache()`), manteniendo el bundle inicial ligero.
- **`lib/passwordHealth.ts` & `lib/breachCheck.ts`**: Auditoría exclusiva sobre credenciales `login` activas (vacías, débiles, reutilizadas, antiguas, sin 2FA) y escaneo HIBP K-Anonymity (prefijo SHA-1 de 5 caracteres) con caché de prefijos y reporte honesto de errores de red.
- **`lib/saveFile.ts`**: Descargas web/iOS PWA (fallback `navigator.share`) y exportaciones nativas Android vía `@capacitor/filesystem` + `@capacitor/share` con limpieza de archivos temporales.

### 2.4 Optimizaciones de Rendimiento y Recursos (`0a1bf41`)
- **Cifrado/Descifrado masivo**: optimización en `VaultStore` reduciendo el tiempo de descifrado de 5.000 registros de `1079 ms` a `459 ms`.
- **Code Splitting**: chunk inicial de JS reducido de `401 kB` a `294 kB` mediante carga diferida de analizadores pesados (`@zxcvbn-ts`, paneles secundarios).
- **Canvas y UI**: throttling de renderizado en fondos animados y eliminación de trabajo ocioso (0% CPU en reposo en popup y pestañas inactivas).
- **Fuentes autoalojadas**: `Inter` y `JetBrains Mono` servidas en local (`.woff2`), cero peticiones externas a CDNs o Google Fonts.

---

## 3. Capa Backend (`backend/app/`)

### 3.1 Endpoints Principales (`main.py`)
| Dominio | Rutas | Función |
|---|---|---|
| **Salud** | `GET /api/health` | Comprobación de estado de API, conexión SQLite y directorio de adjuntos. |
| **Autenticación y Registro** | `/api/auth/registration-policy`, `/api/auth/register/*`, `/api/auth/login`, `/api/auth/logout`, `/api/auth/totp/*` | Registro privado (`closed`/`invite`/`open`), login con verificador PBKDF2-HMAC-SHA256, 2FA TOTP con protección anti-replay (`totp_last_used_timestep`) y códigos de respaldo. |
| **Sincronización v2** | `/api/v2/vault-key`, `/api/v2/sync`, `/api/v2/records/*`, `/api/v2/records/batch` | Sincronización incremental por revisión, CRUD con control optimista (409) y lotes atómicos. |
| **Historial** | `/api/v2/records/{id}/versions`, `/restore` | Hasta 10 instantáneas históricas cifradas por registro. |
| **Adjuntos** | `/api/attachments` | Subida/descarga en streaming (`FileResponse`, header `X-PV-Nonce`) hasta 20 MB cifrados (14,5 MB en claro; cuota 500 MB/usuario) sin inflar la RAM. |
| **Recuperación y Emergencia** | `/api/auth/recovery/*`, `/api/emergency/*` | Kit personal de 24 caracteres en 2 pasos y concesiones voluntarias asimétricas X25519. |
| **Administración** | `/api/admin/invites`, `/api/admin/users/*`, `/api/admin/backup/*`, `/api/admin/events` | Códigos de invitación (hash SHA-256), reset 2FA, logout forzado, backup transaccional (`BEGIN DEFERRED`) y auditoría CSV. |
| **Soporte y Reportes** | `/api/support/request`, `/api/reports/bugs` | Buzón público de la landing y reportes autenticados con verificación de magic bytes (PNG/JPEG/WebP). |

### 3.2 Base de Datos SQLite y Tuning de Bajo Consumo (`db.py`)

Motor SQLAlchemy 2 con SQLite en modo **WAL** y pool acotado para mínima huella de RAM:
- **Pool**: `pool_size=2`, `max_overflow=4`, `pool_recycle=1800`, `connect_args={"check_same_thread": False, "timeout": 30}`.
- **PRAGMAs activos en cada conexión**:
  ```sql
  PRAGMA busy_timeout=30000;
  PRAGMA synchronous=NORMAL;
  PRAGMA foreign_keys=ON;
  PRAGMA wal_autocheckpoint=100;
  PRAGMA temp_store=MEMORY;
  PRAGMA cache_size=-4000;         -- ~4 MiB máx de caché por conexión
  PRAGMA mmap_size=0;              -- Evita inflación de RSS por memory-mapping
  PRAGMA journal_size_limit=8388608; -- WAL acotado a 8 MiB
  ```
- **Índices compuestos clave**:
  - `uq_users_username_lower` (`UNIQUE` sobre `LOWER(username)`).
  - `uq_trusted_devices_user_device` (`UNIQUE(user_id, device_id)`).
  - `ix_vault_records_user_revision_id`, `ix_vault_records_user_deleted`.
  - `ix_sessions_user_seen`, `ix_sessions_created_at`, `ix_security_events_user_created`.
- **Migraciones idempotentes**: ejecutadas automáticamente al arrancar (`init_db()`), incluyendo purga de cualquier columna heredada en claro.

### 3.3 Runtime Uvicorn (`backend/Dockerfile`)
- Imagen base `python:3.12-slim` sin herramientas de compilación en la capa final (`apt-get purge` de `gcc` y `libffi-dev`).
- `MALLOC_ARENA_MAX=2` para contener la fragmentación de memoria de `glibc`.
- Usuario sin privilegios `pv` (`UID 10001`, `GID 10001`).
- Parámetros de ejecución:
  ```text
  uvicorn app.main:app --host 0.0.0.0 --port 8000 \
    --workers 1 --timeout-keep-alive 5 --limit-concurrency 64 \
    --proxy-headers --forwarded-allow-ips 127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16
  ```

### 3.4 Seguridad y Middleware (`middleware.py` & `security.py`)
- Verificadores de autenticación re-hasheados en servidor con **PBKDF2-HMAC-SHA256** (100.000 iteraciones + sal aleatoria).
- Secretos TOTP cifrados con `MultiFernet` bajo clave independiente `PV_TOTP_ENCRYPTION_KEY`.
- Tokens de sesión almacenados únicamente como hash **SHA-256** (`sessions.session_id`).
- `SlidingWindowRateLimiter` acotado en memoria (`max_keys=10000`) y bloqueo progresivo aislado por par `(usuario, IP)`.
- Protección CSRF (`X-PV-CSRF`), HSTS condicional en producción y CSP estricta.

---

## 4. Infraestructura de Contenedores y Nginx

### 4.1 Límites y Endurecimiento (`docker-compose.yml`)

| Contenedor | Imagen | Límite RAM | Límite PIDs | Seguridad | Logging | Puerto Host |
|---|---|---|---|---|---|---|
| `pv-backend` | `python:3.12-slim` | `256m` | `100` | `UID 10001`, `no-new-privileges` | `json-file` (`5m × 3`) | Interno (`8000`) |
| `pv-frontend` | `nginx:1.27-alpine` | `64m` | `50` | `no-new-privileges`, `server_tokens off` | `json-file` (`5m × 3`) | `127.0.0.1:${PV_APP_PORT:-8080}:80` |
| `pv-landing` | `nginx:1.27-alpine` | `64m` | `50` | `no-new-privileges`, `server_tokens off` | `json-file` (`5m × 3`) | `127.0.0.1:${PV_LANDING_PORT:-8081}:80` |
| `pv-cloudflared` *(perfil `cloudflare`)* | `cloudflare/cloudflared:latest` | `128m` | — | `no-new-privileges` | `json-file` (`5m × 3`) | Saliente (QUIC/HTTP2) |

### 4.2 Proxy Nginx (`frontend/nginx.conf` y `landing/landing-nginx.conf`)
- **Compresión Gzip** nivel 5 para JS, CSS, JSON, manifest y SVG (`min_length 1024`).
- **Cabeceras de seguridad explícitas en cada `location`** (evitando la pérdida por herencia de `add_header` en Nginx): `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Permissions-Policy`, y `Content-Security-Policy` permitiendo `connect-src 'self' https://api.pwnedpasswords.com` únicamente en la app.
- **Cache inteligente**: `1y immutable` para bundles Vite con hash, `no-cache` para `index.html`, `manifest.json` y `sw.js`, y `no-store` con `Content-Disposition: attachment` para `/downloads/`.
- **Resolución DNS dinámica**: `resolver 127.0.0.11 valid=30s ipv6=off` en ambos Nginx para tolerar recreaciones de `pv-backend` sin errores `502` permanentes.
- **Aislamiento de la Landing**: `landing-nginx.conf` restringe el proxy de API **únicamente** a `location = /api/support/request` (`client_max_body_size 1M`) y `location = /api/health`.
- **Subida de adjuntos sin buffering en disco**: `proxy_request_buffering off` y `client_max_body_size 64M` en `frontend/nginx.conf`.
