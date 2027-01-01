# Despliegue en un servidor Linux

Cómo poner Private Vault en un VPS o en un servidor doméstico con Docker Compose v2.

> [!IMPORTANT]
> **Política de secretos**: Este documento nunca contiene valores reales de `PV_SESSION_SECRET`, `PV_TOTP_ENCRYPTION_KEY`, `TUNNEL_TOKEN` ni contraseñas. Sustituye siempre los marcadores `<...>` por valores generados criptográficamente en el propio servidor y mantén `.env.production` con permisos `chmod 600`.

---

## 1. Requisitos del Servidor

- **Sistema operativo**: Ubuntu 22.04/24.04 LTS o Debian 12+ (1 vCPU, 1–2 GB RAM, 20 GB SSD son suficientes para decenas de usuarios; en la práctica el stack completo está acotado a `512 MiB` de límite RAM total).
- **Docker Engine + Docker Compose v2** instalados (`docker compose version`).
- **Un dominio propio** para exponer:
  - Aplicación Web + API (`/api/*`): p. ej. `app.tu-dominio.com`
  - Landing de descargas e instrucciones: p. ej. `tu-dominio.com`
  - *(Opcional)* API directa para clientes nativos/extensiones heredadas: p. ej. `api.tu-dominio.com`

---

## 2. Configuración Inicial de Producción

1. Sube o clona el repositorio en el servidor (p. ej. `/opt/private-vault` o `/home/usuario/apps/private-vault`):
   ```bash
   cd /opt/private-vault
   cp .env.production.example .env.production
   chmod 600 .env.production
   ```

2. Genera los secretos criptográficos obligatorios (valores distintos e independientes):
   ```bash
   python3 -c 'import secrets; print("PV_SESSION_SECRET=" + secrets.token_urlsafe(48))'
   python3 -c 'import secrets; print("PV_TOTP_ENCRYPTION_KEY=" + secrets.token_urlsafe(48))'
   python3 -c 'import secrets; print("PV_ADMIN_BOOTSTRAP_TOKEN=" + secrets.token_urlsafe(24))'
   ```

3. Referencia completa de variables de `.env.production`:

   | Variable | Valor recomendado | Descripción técnica |
   |---|---|---|
   | `PV_ENV` | `prod` | Deshabilita `/docs`, `/redoc`, `/openapi.json`, activa `HSTS` y endurece cookies. |
   | `PV_COOKIE_SECURE` | `true` | Exige atributo `Secure` en cookies de sesión y CSRF (HTTPS obligatorio). |
   | `PV_DB_PATH` | `/data/pv.sqlite` | Ruta dentro del volumen Docker `pv_data` (permisos `UID 10001:10001`). |
   | `PV_ATTACHMENTS_DIR` | `/data/attachments` | Subdirectorio estricto para adjuntos cifrados en streaming. |
   | `PV_SESSION_SECRET` | `<48B_URLSAFE>` | Secreto de firma/derivación para sesión. |
   | `PV_TOTP_ENCRYPTION_KEY` | `<48B_URLSAFE>` | Clave independiente para cifrar secretos TOTP (`MultiFernet`, admite rotación separada por comas). |
   | `PV_REGISTRATION_MODE` | `invite` | `invite` (solo con código admin), `closed` (solo admin crea cuentas) u `open` (solo local). |
   | `PV_ADMIN_USERNAME` | `Admin` | Usuario único con privilegios de administración (comparación insensible a mayúsculas con índice `LOWER(username)`). |
   | `PV_AUTO_SEED_ADMIN` | `true` / `false` | Con `true` marca automáticamente al primer usuario coincidente con `PV_ADMIN_USERNAME` como admin. |
   | `PV_ADMIN_BOOTSTRAP_TOKEN` | `<24B_URLSAFE>` | Opcional: protege la creación inicial del admin si el registro está expuesto durante el primer arranque. |
   | `PV_CORS_ORIGINS` | `https://app...,https://...` | Orígenes CORS permitidos separados por comas. |
   | `PV_ALLOW_NATIVE_CORS` | `true` | Permite clientes Tauri v2, Capacitor Android y extensión MV3. |
   | `PV_TRUSTED_PROXIES` | `127.0.0.1/32,...` | CIDRs de proxies desde los que se confía en `X-Forwarded-For` / `X-Forwarded-Proto`. |
   | `PV_TRUST_CLOUDFLARE_HEADER` | `true` (con Tunnel) / `false` | Habilita lectura de `CF-Connecting-IP` únicamente cuando el tráfico llega de Cloudflare. |
   | `PV_APP_PORT` | `8080` | Puerto local en `127.0.0.1` para `pv-frontend`. |
   | `PV_LANDING_PORT` | `8081` | Puerto local en `127.0.0.1` para `pv-landing`. |
   | `TUNNEL_TOKEN` | `<CLOUDFLARE_TOKEN>` | Token JWT leído por `cloudflare/cloudflared:latest` (`command: tunnel run`). **No** usar `CLOUDFLARE_TUNNEL_TOKEN`. |

4. *(Opcional)* Si la landing está en un dominio distinto a `app.*`, verifica la metaetiqueta en `landing/index.html`:
   ```html
   <meta name="pv-app-url" content="https://app.tu-dominio.com" />
   ```
   y coloca los instaladores compilados en `landing/downloads/`.

---

## 3. Levantar los Contenedores

```bash
docker compose up -d --build
docker compose ps
```

El backend corre bajo usuario sin privilegios `pv` (`UID 10001`), usando el volumen Docker gestionado `pv_data:/data`. `pv-frontend` y `pv-landing` solo escuchan en `127.0.0.1`, nunca expuestos directamente en `0.0.0.0`.

Verificación local:
```bash
curl -fsS http://127.0.0.1:${PV_APP_PORT:-8080}/api/health
# {"status":"ok","service":"private-vault-backend","database":"ok","storage":"ok"}
```

---

## 4. Opciones de Exposición HTTPS

### Opción A: Caddy 2 (TLS automático con Let's Encrypt)

```caddyfile
vault.tu-dominio.com {
    reverse_proxy 127.0.0.1:8080
}

descargas.tu-dominio.com {
    reverse_proxy 127.0.0.1:8081
}
```
Recarga: `sudo systemctl reload caddy`.

### Opción B: Nginx + Certbot

```nginx
server {
    listen 443 ssl http2;
    server_name vault.tu-dominio.com;

    ssl_certificate /etc/letsencrypt/live/vault.tu-dominio.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/vault.tu-dominio.com/privkey.pem;
    client_max_body_size 64m;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
```

### Opción C: Cloudflare Tunnel (Sin abrir puertos 80/443)

1. Configura `TUNNEL_TOKEN=<token>` y `PV_TRUST_CLOUDFLARE_HEADER=true` en `.env.production`.
2. Arranca con el perfil opcional `cloudflare`:
   ```bash
   docker compose --profile cloudflare up -d --build
   ```
   > **Nota crítica**: La imagen oficial `cloudflare/cloudflared:latest` ejecutando `tunnel run` lee la variable de entorno **`TUNNEL_TOKEN`** (no `CLOUDFLARE_TUNNEL_TOKEN`).
3. En Cloudflare Zero Trust / API de túneles apunta los hostnames hacia la red interna `pv-internal` (`http://pv-frontend:80`, `http://pv-landing:80`, `http://pv-backend:8000`).
