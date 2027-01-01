# Guía de Administración — Private Vault

## 1. Cuenta Administradora Única (`PV_ADMIN_USERNAME`)

- Existe una cuenta administradora designada por `PV_ADMIN_USERNAME`.
- El registro bloquea cualquier suplantación por mayúsculas/minúsculas mediante índice único `LOWER(username)` y comprobaciones exactas en backend.
- Para la puesta en marcha en un servidor nuevo, configura `PV_ADMIN_BOOTSTRAP_TOKEN` en `.env` (ver [`docs/SERVER_DEPLOYMENT.md`](SERVER_DEPLOYMENT.md)).

## 2. Política de Registro Privado (`PV_REGISTRATION_MODE`)

- **`invite`** *(Recomendado para familia y amigos)*: nadie puede registrarse sin un código de invitación generado por el administrador.
- **`closed`** *(Por defecto en `PV_ENV=prod`)*: el registro público está cerrado; solo el administrador puede crear cuentas.
- **`open`**: registro abierto (solo recomendado en pruebas locales).

## 3. Panel de Administración (Ajustes → Admin)

- **Códigos de Invitación (`POST/GET/DELETE /api/admin/invites`)**: Genera códigos con etiqueta (ej. `"Hermano"`, `"Mamá"`), límite de usos y caducidad en horas. El servidor almacena solo su hash SHA-256.
- **Gestión de Usuarios (`GET /api/admin/users`)**: Consulta estado de 2FA, sesiones activas, número de registros y adjuntos, fecha de última actividad, cierre forzado de sesiones (`POST /api/admin/users/{id}/logout-all`), **restablecimiento de 2FA** (`POST /api/admin/users/{id}/reset-totp`) y eliminación completa en cascada (`DELETE /api/admin/users/{id}`).
- **Backup Global Cifrado**: Exportación transaccional (`BEGIN DEFERRED`) e importación validada incluyendo usuarios, registros v2, versiones, adjuntos cifrados, pares X25519, dispositivos de confianza y concesiones de emergencia.
- **Eventos de Seguridad**: Registro auditable descargable en CSV (`registro_actividad_admin_*.csv`) con protección anti-fórmulas Excel.
- **Solicitudes de Asistencia y Reportes de Errores**: Buzones paginados y estrictamente separados para consultas de la landing (`/api/support/request`) y reportes autenticados desde la app (`/api/reports/bugs`, validando magic bytes PNG/JPEG/WebP).
- **Acceso de Emergencia Voluntario**: Si un usuario configuró previamente una concesión X25519 hacia el administrador, este puede generarle un código de recuperación de 24 caracteres de un solo uso sin ver jamás su bóveda en claro.

## 4. Despliegue en Servidor Linux, Cloudflare Tunnel y Backups WAL

Consulta la guía técnica completa en **[`docs/SERVER_DEPLOYMENT.md`](SERVER_DEPLOYMENT.md)**:
1. Copia `.env.production.example` a `.env.production` (`chmod 600`) y genera claves independientes para `PV_SESSION_SECRET` y `PV_TOTP_ENCRYPTION_KEY`.
2. Levanta los contenedores con `docker compose up -d --build` detrás de Caddy/Nginx HTTPS, o con Cloudflare Tunnel dedicado (`TUNNEL_TOKEN=...` + `docker compose --profile cloudflare up -d cloudflared`).
3. Programa backups diarios consistentes con SQLite WAL mediante `backend/scripts/backup_server.py` (o `scripts/backup.sh` en `mi-servidor`, con verificación `gzip -t` y réplica atómica con SHA-256 al NAS).
