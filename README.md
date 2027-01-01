<div align="center">
<img src="frontend/public/icons/icon-192.png" width="96" alt="">

# Private Vault

**Gestor de contraseñas autoalojado con cifrado de extremo a extremo.**
El servidor guarda datos que no puede leer.

![React](https://img.shields.io/badge/React_19-TypeScript-61DAFB?logo=react&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-Python-009688?logo=fastapi&logoColor=white)
![Argon2id](https://img.shields.io/badge/Argon2id-AES--256--GCM-8A2BE2)
![Docker](https://img.shields.io/badge/Docker-sin_privilegios-2496ED?logo=docker&logoColor=white)
</div>

## Qué es

Una alternativa propia a Bitwarden o NordPass para mí, mi familia y mis amigos. Tiene web instalable, extensión de navegador, aplicación de escritorio (Tauri) y Android (Capacitor). Guarda contraseñas, notas, tarjetas, identidades, contactos y redes wifi, con 2FA, adjuntos e importación desde siete gestores.

![La bóveda con entradas de ejemplo y carpetas](imagenes/boveda.webp)

<details><summary>Salud de las contraseñas</summary>

![Puntuación, contraseñas repetidas, débiles y cuentas sin 2FA](imagenes/salud.webp)

</details>

## Cómo protege los datos

```mermaid
flowchart LR
    subgraph Cliente
        P[Contraseña maestra] -->|Argon2id, 64 MiB| MK[Clave maestra]
        MK -->|descifra| VK[Clave de la bóveda]
        VK -->|AES-256-GCM + AAD| R[Registros cifrados]
        MK -->|SHA-256| V[Verificador]
    end
    V -->|TLS| S[Servidor: PBKDF2 con sal]
    R -->|TLS| D[(SQLite: solo texto cifrado)]
```

- La contraseña maestra y las claves **nunca salen del dispositivo**.
- Cada registro lleva su propio nonce y va atado a su identificador con AAD. Si alguien cambia de sitio dos registros en la base de datos, dejan de descifrarse.
- Cambiar la contraseña maestra solo vuelve a cifrar la clave de la bóveda, no todos los registros.

## Modelo de amenazas

| Ataque | Defensa |
|---|---|
| Robo de la base de datos | Solo hay texto cifrado, verificadores con PBKDF2 y sesiones guardadas como hash |
| Averiguar qué usuarios existen | Sal falsa estable, calculada con una clave del servidor, y verificación de tiempo similar |
| Fuerza bruta | Límite por IP y bloqueo progresivo por usuario **e** IP, para que nadie pueda bloquear a otro |
| Reutilizar un código 2FA | Se guarda el último intervalo usado |
| CSRF y robo de sesión | Cookie `HttpOnly` y `SameSite=Strict`, token CSRF, caducidad por inactividad y absoluta |
| Falsear la IP con cabeceras | `X-Forwarded-For` solo se acepta de proxies de confianza y se lee de derecha a izquierda |
| Cabecera `Host` manipulada | Se valida antes de decidir por la ruta. [Prueba](backend/tests/test_host_poisoning.py) que reproduce el ataque |
| Arrancar con la clave de ejemplo | En producción el servidor se niega a arrancar |
| Contenedor comprometido | Usuario sin privilegios, `no-new-privileges`, límites de memoria y de procesos |

**Lo que no cubre:** un dispositivo infectado, una contraseña maestra débil o un servidor malicioso que sirva una web modificada. Esto último afecta a cualquier gestor web y es la razón de tener aplicaciones nativas.

El detalle está en el [modelo de seguridad](docs/SECURITY.md). Es un proyecto personal **sin auditoría externa**.

## Puesta en marcha

```bash
cp .env.example .env

# Terminal 1
cd backend
pip install -r requirements.txt
python -m uvicorn app.main:app --reload --port 8000

# Terminal 2
cd frontend
npm ci
npm run dev
```

Para un servidor, sigue la [guía de despliegue](docs/SERVER_DEPLOYMENT.md).

## Pruebas

```bash
cd backend  && pip install pytest httpx && python -m pytest   # 22
cd frontend && npm test                                       # 51
```

Cubren el cifrado y el AAD, TOTP, la sincronización con conflictos, el bloqueo por fuerza bruta, CSRF, la recuperación de cuentas y la ida y vuelta de importar y exportar. Se ejecutan en cada cambio con [GitHub Actions](.github/workflows/tests.yml).

## Por dónde empezar a leer

| Fichero | Qué hay |
|---|---|
| [`frontend/src/lib/crypto.ts`](frontend/src/lib/crypto.ts) | Derivación de claves y cifrado de registros |
| [`frontend/src/lib/store.ts`](frontend/src/lib/store.ts) | Estado, cola de cambios y resolución de conflictos |
| [`backend/app/security.py`](backend/app/security.py) | Sesiones, límites, IP real y 2FA |
| [`backend/tests/test_security_hardening.py`](backend/tests/test_security_hardening.py) | Los ataques, escritos como pruebas |

Más en la [arquitectura](docs/ARCHITECTURE.md), los [formatos de importación](docs/IMPORT_FORMATS.md) y las guías de [usuario](docs/USER_GUIDE.md) y [administración](docs/ADMIN_GUIDE.md).

## Licencia

Código visible para su evaluación. [Todos los derechos reservados](LICENSE).
