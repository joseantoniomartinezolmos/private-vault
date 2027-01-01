# Compilación Multiplataforma (Web/PWA, Extensión, Windows, Linux, macOS, Android e iOS)

## 1. Web App y PWA (Escritorio, iPhone/iPad iOS y Android)

La aplicación web en `frontend/` es una **PWA completa** (`manifest.json` + `sw.js` `pv-v3`) lista para instalarse en 1 toque:
- **iPhone / iPad (iOS)**: Abrir la URL HTTPS de tu servidor en **Safari** → botón **Compartir** (`□↑`) → **Añadir a pantalla de inicio**.
- **Android**: Abrir la URL HTTPS en **Chrome** o **Brave** → menú **⋮** → **Instalar aplicación** (o usar el APK nativo de Capacitor).

```powershell
cd frontend
npm ci
npm run build
```

---

## 2. Extensión de Navegador (Vivaldi / Chrome / Edge / Brave MV3)

La extensión (`extension/`, v2.1.0) ofrece una interfaz oscura estilo NordPass (carpetas reales, búsquedas recientes, salud de contraseñas, códigos 2FA TOTP en vivo y botón *Pantalla completa*), sincroniza con `/api/v2/sync`, solicita permisos de host dinámicamente mediante `chrome.permissions.request()` y no deja scripts en ejecución en pestañas inactivas (**0% RAM en reposo**).

```powershell
cd extension
npm ci
npm run build
```

- **Instalación en Vivaldi**: abre `vivaldi:extensions` (en Chrome/Brave/Edge: `chrome://extensions`), activa **Modo de desarrollador**, pulsa **Cargar desempaquetado** y selecciona la carpeta extraída (o `extension/dist/`).
- **Empaquetado ZIP portable**: los archivos `extension/private-vault-extension.zip` y `landing/downloads/PrivateVault-Extension.zip` se empaquetan con rutas POSIX (`/`) listos para descargar desde la landing.

---

## 3. Aplicación de Escritorio (Tauri v2: Windows, Linux y macOS)

Configuración en `src-tauri/tauri.conf.json` y `src-tauri/Cargo.toml` (`v2.0.0`):
- CSP estricta (`default-src 'self'`, conexiones HTTPS y loopback).
- Pantalla inicial `TauriSetupScreen` para indicar la URL HTTPS de tu servidor propio (editable posteriormente desde el login o ajustes).

### Compilación local (requiere Rust estable y dependencias del SO)
```powershell
npm install
npm run build:desktop
```

### Compilación automática en GitHub Actions (`.github/workflows/build-desktop.yml`)
- Se ejecuta manualmente (`workflow_dispatch`) o automáticamente al publicar un tag `v*` (ej. `git tag v2.0.0 && git push origin v2.0.0`).
- Publica automáticamente una **GitHub Release** con sumas `SHA256SUMS.txt` y los siguientes artefactos normalizados:
  - **Windows**: `PrivateVault-Setup.exe` (NSIS) y `PrivateVault.msi`
  - **Linux**: `PrivateVault.AppImage` y `PrivateVault.deb`
  - **macOS Universal**: `PrivateVault.dmg`
  - **Extensión Navegador**: `PrivateVault-Extension.zip`
- Para servir los instaladores desde tu propia landing, cópialos a `landing/downloads/` y reinicia el contenedor `landing`.

---

## 4. Aplicación Android Nativa (Capacitor 8)

Configuración endurecida en `frontend/capacitor.config.ts` y `frontend/android/`:
- **Assets locales empaquetados**: `webDir: 'dist'` con `androidScheme: 'https'` y `cleartext: false` (sin URL remota fija; el usuario introduce su servidor propio al abrir la app).
- `AndroidManifest.xml`: `android:allowBackup="false"`.
- `MainActivity.java`: `WindowManager.LayoutParams.FLAG_SECURE` activado (impide capturas de pantalla y miniaturas en multitarea).
- `app/build.gradle`: `versionCode 2`, `versionName "2.0.0"`, `minifyEnabled true`, `shrinkResources true`, `proguard-android-optimize.txt` + reglas keep de `@JavascriptInterface` y Capacitor en `proguard-rules.pro`.
- Plugins nativos: `@capacitor/filesystem@^8` y `@capacitor/share@^8` (con limpieza automática de archivos temporales en caché tras compartir).

Sincronizar build web hacia Android:
```powershell
cd frontend
npm run build
npx cap sync android
```

Generar el `.apk` / `.aab` firmado de producción: abre `frontend/android` en Android Studio (`Build -> Generate Signed Bundle / APK`) o ejecuta `./gradlew assembleRelease` con tu keystore configurado. Si copias `PrivateVault.apk` a `landing/downloads/PrivateVault.apk`, la tarjeta Android de la landing mostrará automáticamente el botón de descarga directa del APK además de la guía PWA.
