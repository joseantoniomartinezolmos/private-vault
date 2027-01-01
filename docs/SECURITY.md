# Modelo de Seguridad y Criptografía (Private Vault v2)

## 1. Zero-Knowledge y Cifrado por Registro (`enc_v = 2`)

1. **Derivación de Clave Maestra (Cliente)**:
   - Algoritmo: **Argon2id** (`@noble/hashes/argon2`), `opslimit = 2`, `memlimit_kib = 65536` (64 MiB), `output_len = 32` para cuentas nuevas (validado en servidor dentro de cotas seguras `opslimit` 1..10, `memlimit_kib` 16384..262144).
   - Sal única de 16 bytes CSPRNG por usuario (`auth_salt_b64`).
2. **Envoltura de `vault_key` y Hashing de Verificador en Servidor**:
   - Cada usuario posee una clave aleatoria de bóveda de 32 bytes (`vault_key`), cifrada en el cliente con `AES-256-GCM` mediante la `masterKey`.
   - El cliente envía únicamente `auth_verifier_b64 = SHA-256(masterKey)`. El servidor **nunca** guarda ese verificador en crudo: lo vuelve a derivar server-side con **PBKDF2-HMAC-SHA256** (100.000 iteraciones + sal aleatoria de 16 bytes, formato `pbkdf2_sha256$<salt>$<dk>`). Las cuentas previas en formato raw se actualizan de forma transparente en su siguiente inicio de sesión.
3. **Cifrado Autenticado por Registro (AAD)**:
   - Cada registro v2 (`VaultRecord`) se cifra independientemente con **AES-256-GCM**, nonce aleatorio de 96 bits (`nonce_b64`) y **Additional Authenticated Data**:
     `AAD = UTF8("pv:v2:" + record_id)`
   - Esto impide intercambios o reubicaciones de ciphertexts entre IDs distintos o cuentas diferentes.
4. **Higiene de Memoria en Cliente**:
   - Al bloquear, cerrar sesión, cambiar contraseña o finalizar una recuperación, todos los `Uint8Array` de claves se rellenan con ceros (`.fill(0)` en bloques `try/finally`), `vaultStore.clear()` purga el almacén en memoria, `clearStrengthCache()` limpia la caché de `zxcvbn` y `clearClipboardIfOwned()` limpia el portapapeles si aún contiene un secreto copiado (auto-borrado a los 30s con reanudación al volver el foco).

## 2. Control de Acceso Privado, Sesiones, CSRF y Cabeceras

- **Política de Registro Privado (`PV_REGISTRATION_MODE`)**:
  - En producción (`PV_ENV=prod`) el valor por defecto es `closed` (recomendado `invite` para uso con familia y amigos mediante códigos de invitación hasheados con SHA-256 en la tabla `invite_codes`).
  - La inicialización de la cuenta administradora soporta `PV_ADMIN_BOOTSTRAP_TOKEN` opcional para evitar secuestro del primer registro.
- **Sesiones**: Los IDs de sesión se generan con entropía criptográfica (`secrets.token_urlsafe(48)`); en SQLite (`sessions.session_id`) se almacena únicamente el hash **SHA-256**. En Web se usa **exclusivamente cookie `HttpOnly`** (nunca `sessionStorage`); el header Bearer queda reservado a clientes nativos (Tauri, Capacitor y Extensión).
- **Expiración dual**: Inactividad máxima (`PV_SESSION_IDLE_DAYS`, 15 días) y vida útil absoluta (`PV_SESSION_MAX_LIFETIME_DAYS`, 30 días). Al cambiar la contraseña maestra o finalizar una recuperación se rotan sesiones y se revocan dispositivos de confianza previos.
- **CSRF**: `X-PV-CSRF` comparado en tiempo constante frente a la cookie `pv_csrf` en peticiones mutantes de navegador. `/api/reports/bugs` exige autenticación y verificación de magic bytes de imagen (PNG/JPEG/WebP).
- **Cabeceras HTTP y Fuentes Locales**:
  - Backend FastAPI: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `Strict-Transport-Security` (en producción), CSP de API (`default-src 'none'; frame-ancestors 'none'`). `/docs`, `/redoc` y `/openapi.json` deshabilitados en producción.
  - Frontend y Landing Nginx: Cabeceras de seguridad repetidas explícitamente en cada bloque `location` (evitando el descarte por herencia de Nginx) y fuentes autoalojadas (`Inter` y `JetBrains Mono`) sin peticiones a terceros.

## 3. 2FA (TOTP), Anti-Fuerza Bruta y Dispositivos de Confianza

- **2FA de Cuenta**: `POST /api/auth/totp/setup`, `totp_last_used_timestep` contra reutilización en la misma ventana de 30s, códigos de respaldo verificados en tiempo constante (`hmac.compare_digest`), cifrado de secretos con clave dedicada `PV_TOTP_ENCRYPTION_KEY` (`MultiFernet`), y `POST /api/admin/users/{id}/reset-totp` para recuperación administrativa sin tocar el cifrado E2EE.
- **Pre-Auth 2FA**: Límite de 5 intentos por token temporal antes de invalidarlo.
- **Rate Limiting y Lockout Progresivo por `(usuario, IP)`**: `SlidingWindowRateLimiter` acotado en memoria (`max_keys=10000`), lectura confiable de proxies (`PV_TRUSTED_PROXIES`, `PV_TRUST_CLOUDFLARE_HEADER=false` por defecto) y bloqueo progresivo aislado por `(username, ip)` (5 min -> 10 min -> 20 min) para impedir bloqueos DoS remotos entre usuarios.
- **Dispositivos de Confianza**: Índice único compuesto `(user_id, device_id)`, verificación *fail-closed* frente al servidor y revocación limpia antes de cerrar sesión.

## 4. Recuperación Zero-Knowledge y Acceso de Emergencia

- **Kit de Recuperación Personal (24 caracteres)**: Autogestionable desde *Ajustes → Seguridad General* (`XXXX-XXXX-...`), de un solo uso y proceso en 2 pasos (`/api/auth/recovery/verify` -> `/api/auth/recovery/finalize`).
- **Acceso de Emergencia Voluntario (X25519)**: Cajas selladas asimétricas X25519 creadas únicamente cuando el usuario autoriza explícitamente a un contacto de confianza (sin concesiones silenciosas automáticas).

## 5. Endurecimiento Multiplataforma

- **Android Capacitor**: Carga assets locales empaquetados (`webDir: 'dist'`, `androidScheme: 'https'`, `cleartext: false`), `android:allowBackup="false"`, `WindowManager.LayoutParams.FLAG_SECURE` en `MainActivity`, `minifyEnabled true` + `proguard-android-optimize.txt` con reglas `@JavascriptInterface`.
- **Tauri Desktop**: CSP estricta en `src-tauri/tauri.conf.json` y configuración de servidor propio.
- **Extensión MV3**: Sin permisos permanentes `<all_urls>` ni dominios hardcoded (`activeTab` + `chrome.permissions.request`), sin almacenar entradas en claro en `chrome.storage.session`, auto-bloqueo vía `chrome.alarms`, limpieza de credenciales pendientes al bloquear/salir y portapapeles limpiado a los 30s.
