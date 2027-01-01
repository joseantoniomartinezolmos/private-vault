# Formatos de Importación y Exportación (10 Gestores + CSV Universal)

Private Vault soporta detección automática y selección manual sobre CSV (UTF-8 con o sin BOM, LF/CRLF, comas/punto y coma/tabulaciones, campos multilínea RFC 4180 y espacios antes de comillas) y Bitwarden JSON sin cifrar, manteniendo **separación estricta entre notas, contraseñas, tarjetas, identidades, contactos y Wi-Fi** sin mezclarlos jamás.

## 1. Formatos de Importación Soportados (`frontend/src/lib/csv/`)

| Gestor | Formato | Tipos y Campos Preservados | Notas |
|---|---|---|---|
| **NordPass** | `.csv` (24 cols) | `login`, `note`, `card`, `identity`, `contact` (`personal_info`), `folder`, `shared_folder`, `additional_urls` (salto de línea / coma / punto y coma), `custom_fields` (`hidden`/`secret`), `zipCode`, `expirydate` (`YYYY-MM`/`MM/YYYY`) | Filas `type=folder` crean carpetas reales sin duplicar entradas; si falta `type`, infiere estrictamente `note` / `card` / `contact` / `login` |
| **Bitwarden** | `.json` (con/sin BOM) y `.csv` | Logins (multi-URI), Notas, Tarjetas, Identidades (`email`/`ssn`/`passport`/`license`/documentos ES), Contactos, Carpetas, `totpSecret`, `favorite`, `customFields`, `passwordHistory`, `creationDate`/`revisionDate` | JSON cifrados (`encrypted: true`) se rechazan con aviso claro |
| **Apple Passwords** | `.csv` (EN / ES) | Credenciales, múltiples títulos, `Notes`, `OTPAuth` (`totpSecret`) | Soporta cabeceras en inglés y español (`Título`, `Nombre de usuario`, `Contraseña`) |
| **Google / Chrome / Edge / Android** | `.csv` | `name`/`url`/`username`/`password`/`note` | Omite filas vacías y no crea carpeta fantasma `"General"` |
| **Firefox (`about:logins`)** | `.csv` | `url`/`hostname`, `username`, `password`, `httpRealm`, `formActionOrigin`, fechas Unix | Preserva `httpRealm` y `formActionOrigin` como campos personalizados |
| **LastPass** | `.csv` | Logins, Notas seguras (`http://sn` y `https://sn`), Tarjetas (`NoteType:Credit Card` / `Payment Card`, meses por nombre y `Expiration Date`), `totp`, `grouping` (carpetas), `fav`, notas multilínea | Mapea favoritos y carpetas `grouping` sin mezclar notas con logins |
| **1Password** | `.csv` (v7 y v8, EN/ES) | `Login`, `Note`/`Nota segura`, `Card`/`Tarjeta`, `Identity`/`Identidad`, `Contact`/`Contacto`, `Wi-Fi`, `OTPAuth`, `Favorite`, `Vault`/`Folder`/`Tags` | Compatible también con reimportación de CSV Universal |
| **KeePass / KeePassXC** | `.csv` | `Group` (sin prefijo `Root/`), `Title`, `Username`, `Password`, `URL`, `Notes`, `TOTP`, fechas | Filas sin usuario/URL/clave con nota se clasifican como `note` |
| **Proton Pass** | `.csv` | `login`, `note`, `alias` (como nota segura sin falso aviso de contraseña vacía), `creditCard` (JSON en `note`), `identity` (JSON en `note`), `vault`, `totp`, `email`/`username`, timestamps | Detectado antes de NordPass compacto cuando contiene columna `vault` |
| **Dashlane** | `.csv` (`credentials.csv` y `securenotes.csv`) | `title`, `url`, `username`, `username2`, `username3`, `password`, `note`, `category`, `otpSecret` y notas seguras dedicadas | Conserva usuarios alternativos en campos personalizados |
| **Texto Libre** | Manual | Credenciales (`Title \| user \| pass \| url` o con etiquetas), tarjetas validadas por Luhn, DNI/NIE, teléfonos y notas planas | El texto libre sin credenciales se clasifica como **Nota Segura** (nunca en `password`) |

> **Guardas de seguridad**: Los archivos cifrados de Bitwarden (`encrypted: true`) y las copias cifradas propias de Private Vault (`.json` v1/v2, incluso vacías) se detectan explícitamente y orientan al usuario en español para evitar importaciones corruptas.

## 2. Formatos de Exportación (`frontend/src/lib/export/`)

1. **Bitwarden JSON** *(Recomendado — 100% sin pérdidas)*: conserva los 6 tipos, `totpSecret`, `favorite`, `customFields`, `passwordHistory`, `creationDate`/`revisionDate`, documentos de identidad y carpetas.
2. **NordPass CSV**: 24 columnas estándar, `contact -> personal_info`, `additional_urls` separados por salto de línea, sin escapar fórmulas `=`, `+`, `-`, `@` en contraseñas, y aviso transparente si hay campos TOTP que NordPass CSV no soporta.
3. **CSV Universal (1Password / KeePassXC / Proton Pass / LastPass)**: columnas estándar `type,folder,title,url,username,password,totp,notes,favorite` manteniendo notas y contraseñas estrictamente separadas.
4. **Apple Passwords CSV**: `Title,URL,Username,Password,Notes,OTPAuth` (con sanitización de URI TOTP e informe transparente de omisiones como notas, tarjetas y Wi-Fi).
5. **Google Chrome CSV**: división automática en partes de hasta 3.000 credenciales `login` descargadas secuencialmente.
6. **Bitwarden CSV**: formato tabular compatible con Bitwarden.
7. **Texto Plano Estructurado (`.txt`)**: incluye todos los campos de los 6 tipos para archivo físico seguro.
8. **Copia de Seguridad Cifrada E2EE (`.json`)**: copia personal o global de administrador desde *Ajustes → Copias* (recomendada como respaldo principal).

## 3. Deduplicación (`frontend/src/lib/deduplication.ts`)

- Nunca agrupa notas ni entradas de distinto dominio.
- Evita falsos positivos en contactos sin teléfono/correo, identidades sin documento o logins vacíos.
- En tarjetas compara por el número normalizado completo (evita colisiones por últimos 4 dígitos).
- Al fusionar duplicados exactos combina historial de contraseñas, `attachmentIds` (unión sin duplicados), URLs, `customFields` (renombrando conflictos `(anterior)`), `totpSecret` alternativo (en campo oculto), `favorite`, notas y cualquier campo relleno de la entrada anterior.
