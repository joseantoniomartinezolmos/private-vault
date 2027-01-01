# Guía de Usuario — Private Vault

## Primeros Pasos

1. **Registro e Inicio de Sesión**:
   - Crea tu cuenta con usuario único (mínimo 3 caracteres), contraseña maestra robusta (mínimo 10 caracteres, confirmada) y, si el servidor está en modo privado por invitación, el **código de invitación** que te facilitó el administrador.
   - **Importante**: La contraseña maestra nunca viaja al servidor. En cuanto entres, genera tu **Kit de Recuperación de 24 caracteres** en *Ajustes → Seguridad General* y guárdalo en un lugar físico seguro.

2. **Gestión de Bóveda (6 Tipos Estrictamente Separados)**:
   - Pulsa **Añadir** para crear entradas de tipo **Login, Nota, Tarjeta, Identidad, Contacto o Wi-Fi** (las notas y las contraseñas nunca se mezclan).
   - Organiza con **Carpetas** (las carpetas importadas de otros proveedores se clonan automáticamente; puedes mover cualquier entrada desde su menú; al eliminar una carpeta eliges **conservar sus contraseñas sin carpeta** —opción por defecto— o enviarlas también a la Papelera), añade **URLs múltiples**, adjunta archivos cifrados (hasta 14,5 MB en claro / 20 MB cifrados), añade **campos personalizados** (normales u ocultos) y configura tu **clave TOTP (2FA)** para ver el código de 6 dígitos en tiempo real.
   - Desde el detalle de cualquier entrada puedes consultar y restaurar su **Historial de Versiones E2EE** (hasta 10 instantáneas por registro).

3. **Salud de Contraseñas y Comprobación de Brechas (HIBP)**:
   - Abre la pestaña **Seguridad / Salud** para revisar exclusivamente tus credenciales `login` activas (sin contaminar el índice con notas, tarjetas ni papelera): detecta contraseñas vacías, débiles (`zxcvbn`), reutilizadas, antiguas (>180 días) y cuentas sin 2FA.
   - Pulsa **Comprobar brechas** para verificar tus contraseñas contra *Have I Been Pwned* mediante K-Anonymity (solo se envían los 5 primeros caracteres del hash SHA-1, nunca tu contraseña).

4. **Seguridad de la Cuenta (Ajustes)**:
   - **Auto-bloqueo**: Configura entre 5 y 60 minutos de inactividad real; al bloquearse se borran claves de RAM, caché y portapapeles.
   - **Portapapeles seguro**: Todo secreto copiado se borra automáticamente a los **30 segundos**.
   - **Doble Factor (2FA)**, **Dispositivos de Confianza** y **Biometría** del dispositivo (Face ID, Touch ID, Windows Hello, huella Android).
   - **Kit de Recuperación Personal (24 caracteres)**: Genéralo desde *Ajustes → Seguridad General*. Si olvidas tu clave maestra, pulsa *¿Olvidaste tu contraseña?* → **Código de 24 caracteres** en el login para restablecerla de forma Zero-Knowledge.

5. **Importar, Exportar y Limpiar Duplicados**:
   - Importa `.csv` o `.json` desde **10 gestores** (NordPass, Bitwarden JSON/CSV, Apple Passwords, Chrome/Google, Firefox, LastPass, 1Password, KeePassXC, Proton Pass y Dashlane) o **Texto Libre** desde *Importar / Exportar* o *Ajustes → Copias*.
   - Exporta en **Bitwarden JSON** (sin pérdidas), **NordPass CSV**, **CSV Universal**, **Apple Passwords CSV**, **Google Chrome CSV**, **Bitwarden CSV**, **Texto Plano** o **Backup Cifrado E2EE**.
   - Fusiona duplicados exactos desde *Eliminar duplicados* preservando adjuntos, historial de contraseñas, campos personalizados y TOTP alternativo.

6. **Extensión de Navegador (`v2.1.0`) para Vivaldi / Chrome / Brave / Edge**:
   - Descarga `PrivateVault-Extension.zip` desde la landing (`https://tu-dominio.com/downloads/PrivateVault-Extension.zip`) y descomprímelo en una carpeta permanente.
   - Abre `vivaldi://extensions` (o `chrome://extensions`), activa **Modo de desarrollador**, pulsa **Cargar descomprimida** y elige la carpeta con `manifest.json`.
   - Introduce la dirección de tu servidor (`https://app.tu-dominio.com`), acepta el permiso del navegador e inicia sesión. Incluye tema obsidiana estilo NordPass, selector `Almacén / Carpetas / Papelera`, búsquedas recientes, TOTP en vivo, salud de contraseñas, generador integrado y botón **Pantalla completa**.
