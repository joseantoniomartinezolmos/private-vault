import { useState, type ReactNode } from 'react'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { BookOpen, User, ShieldAlert, Lock, Compass } from 'lucide-react'

interface ManualDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  username: string
  onStartTour?: () => void
}

const MANUAL_SIMPLE = `
# MANUAL DE USUARIO COMPLETO — PRIVATE VAULT

Bienvenido al manual oficial de Private Vault. Esta guía cubre exhaustivamente todos los apartados, botones y configuraciones de la aplicación.

---

### 1. PANTALLA DE INICIO (ACCESO Y REGISTRO)

- **Formulario de Entrada**: Introduce tu nombre de usuario y contraseña maestra.
- **Icono del Ojo**: Revela u oculta los caracteres de la contraseña en pantalla.
- **Crear Cuenta**: Define un nuevo usuario y contraseña maestra. La clave no se envía al servidor; todo el cifrado es local.
- **Kit de Recuperación**: Código único de 24 caracteres alfanuméricos generado al registrarte. Es indispensable guardarlo en lugar seguro. Permite restablecer el acceso a tu almacén si olvidas tu contraseña maestra.

---

### 2. BARRA SUPERIOR Y NAVEGACIÓN PRINCIPAL

- **Buscador Inteligente**: Filtra en tiempo real por título, usuario, URL o notas. Al hacer clic en el buscador vacío, muestra las búsquedas y accesos recientes.
- **Botón (+ Añadir)**: Abre el formulario para registrar un nuevo elemento cifrado.
- **Icono de Usuario**: Muestra información sobre tu cuenta activa y estado de sincronización.
- **Cerrar Sesión**: Bloquea el almacén y limpia la clave de cifrado local en memoria por seguridad.

---

### 3. CATEGORÍAS Y TIPOS DE ELEMENTOS

1. **Todos**: Vista general de la totalidad de elementos almacenados en tu almacén.
2. **Logins**: Credenciales web y aplicaciones con autocompletado y gestión de contraseñas.
3. **Notas Seguras**: Documentos, códigos de acceso y apuntes confidenciales cifrados.
4. **Tarjetas de Crédito**: Números de tarjeta, marcas, fechas de caducidad y códigos CVV/CVC.
5. **Identidades / DNI**: Documentos personales, números de pasaporte y licencias.
6. **Contactos**: Agendas privadas, teléfonos, correos y notas confidenciales de personas.
7. **Wifi**: Redes inalámbricas (SSID), contraseñas wifi y detalles técnicos de router.

---

### 4. EDICIÓN Y GESTIÓN DE ENTRADAS COMPACTAS

- **Diseño Ergonómico de Pantalla Completa**: En modo ordenador, todos los campos para introducir datos y el botón de "Guardar" se muestran en una única pantalla sin tener que deslizar.
- **Micro-Iconos Orientativos**: Cada campo cuenta con un icono descriptivo para una orientación visual inmediata.
- **Campos Personalizados y Notas**: Espacios dedicados para notas privadas cifradas.
- **Adjuntos Cifrados**: Sube documentos e imágenes que se cifran localmente con AES-256 antes de guardarse.
- **Botones de Copia Rápida**: Copia contraseñas o usuarios al portapapeles con un solo clic (se borra automáticamente en 30s).

---

### 5. GENERADOR DE CONTRASEÑAS

- **Perfiles Rápidos**: Segura (16 car.), Máxima (32 car.), PIN (6 dígitos) y Simple (12 car. sin símbolos).
- **Longitud Personalizada**: Deslizador para ajustar entre 4 y 64 caracteres.
- **Filtro de Caracteres**: Elige combinar mayúsculas, minúsculas, números y símbolos.
- **Medidor de Fortaleza**: Análisis automático de entropía gráfica.

---

### 6. SALUD DE CONTRASEÑAS Y SEGURIDAD

- **Evaluación Global**: Puntuación de 0 a 100 basada en entropía y patrones.
- **Alertas de Claves Débiles**: Identifica credenciales con menos de 10 caracteres o patrones sencillos.
- **Alertas de Reutilización**: Detecta si utilizas la misma clave en múltiples sitios web.
- **Revisión de Claves Antiguas**: Sugiere actualizar contraseñas que llevan más de 6 meses sin cambiar.

---

### 7. COPIAS DE SEGURIDAD E IMPORTACIÓN / EXPORTACIÓN

- **Exportar JSON Cifrado**: Descarga una copia de respaldo completa cifrada localmente con tu clave.
- **Exportar CSV**: Descarga en formato estándar CSV para migrar a otros gestores de contraseñas.
- **Importar CSV / Texto**: Carga masiva de credenciales desde Bitwarden, 1Password, Chrome o archivos de texto plano.
- **Importar Contactos (VCF/JSON)**: Carga rápida de tarjetas de contacto directamente en tu bóveda.

---

### 8. PAPELERA DE RECICLAJE CON ENTORNO VISUAL ROJO

- **Identificación Inmediata en Rojo**: Al entrar a la papelera, el fondo de la pantalla y el encabezado cambian a tonalidades rojizas de advertencia.
- **Contenedor Semi-Transparente Rojo**: Todas las contraseñas en la papelera (o el aviso de papelera vacía) quedan envueltas dentro de un marco rojo semi-transparente para evitar cualquier confusión.
- **Retención de 30 Días**: Los elementos eliminados se conservan durante 30 días antes del borrado definitivo.
- **Restauración con un Clic**: Puedes restablecer cualquier elemento a su estado activo de forma instantánea.

---

### 9. ACCESO DE EMERGENCIA (CONTACTOS DE CONFIANZA)

- **¿Qué es el Acceso de Emergencia?**:
  Permite designar a una persona de confianza (un familiar, pareja o administrador designado) para que pueda acceder a tus contraseñas en caso de fallecimiento, incapacidad o emergencia médica grave.
- **Plazo de Espera (Días de Gracia)**:
  Tú defines cuántos días deben transcurrir desde que tu contacto solicita el acceso hasta que se le concede (por ejemplo, 3 o 7 días). Durante ese período:
  - Recibirás notificaciones inmediatas sobre la solicitud.
  - Puedes rechazar o cancelar la solicitud en cualquier momento si estás bien y activo.
  - Solo si transcurre el plazo completo sin respuesta tuya, el contacto podrá abrir una copia de lectura de tu bóveda.
- **Cómo Configurar un Contacto**:
  1. Ve a **Ajustes → Acceso de Emergencia**.
  2. Haz clic en "Conceder acceso a contacto de confianza".
  3. Escribe el nombre de usuario del destinatario y selecciona el plazo de días de espera.
  4. Tu navegador sellará criptográficamente una copia de la clave de la bóveda con la clave pública del destinatario.
- **Cómo Solicitar Acceso**:
  El contacto de confianza autorizado entra a su panel de emergencia y pulsa "Solicitar Acceso". Tras cumplirse los días de espera, podrá visualizar los datos en modo solo lectura.

---

### 10. RECUPERACIÓN DE CUENTA Y OLVIDO DE CONTRASEÑA

- **¿Por qué no existe el típico enlace de restablecimiento por correo?**:
  Private Vault es un sistema **Zero-Knowledge**. El servidor no conoce tu contraseña maestra ni tiene la clave de tu bóveda. Si el servidor pudiera cambiar tu contraseña por correo, significaría que tendría acceso a tus datos secretos, violando tu privacidad.
- **Vías de Recuperación Disponibles**:
  1. **Kit de Recuperación de 24 Caracteres**:
     Al registrar tu cuenta, se genera un código de rescate único. Puedes introducir este código en la pantalla de rescate para restablecer tu contraseña maestra y conservar intactos tus secretos.
  2. **Acceso Rápido / Biometría Activa**:
     Si tienes una sesión abierta o tienes activado el inicio rápido por Face ID / Touch ID / Windows Hello en tu dispositivo, puedes acceder al almacén y cambiar tu contraseña maestra desde **Ajustes → Seguridad**.
  3. **Solicitud de Asistencia al Administrador (Admin)**:
     Si no dispones del kit de rescate, puedes enviar una solicitud formal de asistencia desde el botón "¿Olvidaste tu contraseña?" o desde la Landing Page. Esta solicitud llega directamente a la bandeja privada de soporte del Administrador (Admin) para coordinar la verificación presencial de tu identidad y la restauración segura de la cuenta.

---

### 11. INICIO RÁPIDO CON BIOMETRÍA Y CLAVE DEL DISPOSITIVO

- **Face ID, Touch ID y Windows Hello**:
  Puedes activar el inicio rápido desde **Ajustes → Inicio Rápido con Biometría / Clave del Dispositivo**.
- **Dispositivos Compatibles**:
  - iPhone y iPad: Apple Face ID o Touch ID.
  - Mac: Apple Touch ID o clave del sistema macOS.
  - Android: Sensor de huellas dactilares o PIN de bloqueo de pantalla.
  - Windows 10/11: Windows Hello (reconocimiento facial, huella digital o PIN).
- **Seguridad Máxima**:
  El sistema utiliza la API estándar WebAuthn de plataforma. La clave de descifrado local se custodia en tu dispositivo y solo se desbloquea tras la confirmación biométrica de tu sistema operativo.
`

const MANUAL_AVANZADO = `
# MANUAL TÉCNICO Y DE ARQUITECTURA CRIPTOGRÁFICA

Especificaciones técnicas detalladas sobre la arquitectura Zero-Knowledge y las primitivas criptográficas de Private Vault.

---

### 1. ARQUITECTURA ZERO-KNOWLEDGE & END-TO-END ENCRYPTION (E2EE)

- **Zero-Knowledge Principle**: El servidor backend nunca recibe ni almacena la contraseña maestra, ni las claves simétricas, ni los datos descifrados.
- **Primitiva de Cifrado Simétrico**: AES-256-GCM (Galois/Counter Mode) con IV (Vector de Inicialización) aleatorio de 96 bits por cada elemento cifrado.
- **Autenticación e Integridad**: El tag de autenticación de 128 bits de AES-GCM garantiza que los registros no puedan ser manipulados ni alterados por terceros.

---

### 2. DERIVACIÓN DE CLAVES (PBKDF2 & SALTS)

- **Master Key Derivation (MKD)**:
  - Algoritmo: PBKDF2 (Password-Based Key Derivation Function 2) con HMAC-SHA256.
  - Iteraciones: 600,000 iteraciones en cliente.
  - Salt: Generado aleatoriamente (128 bits) asignado de forma única por usuario.
- **Login Hash Derivation**:
  - Para autenticar la sesión en el servidor sin revelar la Master Key, se ejecuta una segunda derivación PBKDF2 independiente sobre la Master Key derivada.

---

### 3. PROTOCOLO CRIPTOGRÁFICO DE ACCESO DE EMERGENCIA

- **Intercambio Asimétrico de Claves**:
  - Cada usuario genera un par de claves asimétricas (Curva X25519 o RSA-OAEP 2048/4096 bits) en el cliente.
  - La clave privada se cifra con la clave de la bóveda del propietario y se respalda cifrada en el servidor.
- **Sellado Criptográfico**:
  - Al otorgar un acceso de emergencia, el cliente descarga la clave pública del beneficiario y sella simétricamente la clave de la bóveda con un secreto efímero compartido (ECDH/KEM).
- **Liberación Condicional por Tiempo (Time-Lock)**:
  - El backend almacena la concesión sellada y la fecha de solicitud.
  - Solo permite la descarga de la clave sellada si el tiempo transcurrido supera los \`wait_days\` sin que el propietario haya enviado una señal de revocación.

---

### 4. AUTENTICACIÓN BIOMÉTRICA CON WEBAUTHN DE PLATAFORMA

- **Hardware-Backed Authenticator**:
  - Interfaz con \`PublicKeyCredential\` y \`authenticatorAttachment: "platform"\`.
  - Fuerza \`userVerification: "required"\` para exigir validación biométrica del SO (Face ID, Touch ID, Windows Hello).
- **Protección de la Clave de Bóveda Local**:
  - Se genera una clave AES-GCM de 256 bits no exportable (\`extractable: false\`) en Web Cryptography API.
  - La clave de bóveda se cifra con esta clave local y se almacena en IndexedDB.
  - El descifrado en memoria solo se autoriza tras una aserción válida de la credencial biométrica de plataforma.

---

### 5. SEGURIDAD DE SESIÓN Y MEMORIA

- **Limpia Automática de Memoria**: La clave de cifrado simétrica derivada reside exclusivamente en memoria RAM en variables de ámbito cerrado.
- **Bloqueo por Inactividad**: Temporizador configurable que destruye la clave simétrica tras un período de inactividad.
- **Protección del Portapapeles**: Las claves copiadas se borran automáticamente mediante \`navigator.clipboard\` tras 30 segundos.
`

const MANUAL_ADMIN = `
# MANUAL DE ADMINISTRACIÓN Y OPERACIONES DEL SISTEMA (ADMINISTRADOR)

Documentación exclusiva para la gestión del backend, auditoría de seguridad y mantenimiento del servidor de Private Vault por el Administrador Admin.

---

### 1. BANDEJA DE SOLICITUDES DE ASISTENCIA VS REPORTES DE ERRORES

- **Segregación Estricta de Paneles**:
  - **Solicitudes de Asistencia (\`/api/admin/support-requests\`)**: Recibe exclusivamente peticiones de ayuda de usuarios, dudas de la landing page y solicitudes de recuperación por olvido de contraseña.
  - **Reportes de Errores (\`/api/admin/reports/bugs\`)**: Recibe únicamente incidencias técnicas y fallos de software reportados desde el interior de la aplicación.
- **Gestión de Solicitudes**: Cada ítem puede ser revisado, respondido y eliminado una vez resuelto.

---

### 2. PROTOCOLO DE RECUPERACIÓN DE CUENTAS EN MODO PRIVADO (ZERO-KNOWLEDGE)

- **Principio Fundamental**: El administrador NO puede descifrar arbitrariamente las contraseñas de ningún usuario sin su autorización criptográfica previa.
- **Pasos ante una Solicitud de Olvido de Contraseña**:
  1. Verificar la identidad legítima del solicitante (a través de canal seguro o contacto directo).
  2. Si el usuario cuenta con concesión de emergencia autorizada hacia el Administrador Admin, el administrador puede generar una clave de rescate asistida para el usuario.
  3. Si el usuario no contaba con concesión de emergencia y perdió su Kit de 24 caracteres, se le asistirá en el restablecimiento seguro de la cuenta desde cero, preservando la seguridad criptográfica del sistema.

---

### 3. AUDITORÍA DE SEGURIDAD Y PARÁMETROS DEL SERVIDOR

- **Rate Limiting Anti Fuerza Bruta**: Límite de intentos en \`/api/auth/login\` y en las solicitudes de asistencia para prevenir ataques de denegación de servicio.
- **CORS Estricto y Cabeceras HTTP**: Políticas CSP, X-Frame-Options DENY y HSTS activas en producción.
- **Respaldos de Base de Datos**: Respaldos cifrados que no comprometen datos sensibles ante accesos no autorizados al almacenamiento físico del servidor.
`

function renderInline(text: string) {
  const nodes: ReactNode[] = []
  const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g
  let lastIndex = 0
  let match: RegExpExecArray | null
  let key = 0

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index))
    }
    const token = match[0]
    if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={key++} className="font-bold text-foreground">
          {token.slice(2, -2)}
        </strong>,
      )
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push(
        <code key={key++} className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[0.85em] text-foreground/90">
          {token.slice(1, -1)}
        </code>,
      )
    } else {
      nodes.push(token)
    }
    lastIndex = match.index + token.length
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex))
  }
  return nodes
}

function MarkdownContent({ source }: { source: string }) {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const blocks: ReactNode[] = []
  let i = 0
  let blockKey = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i += 1
      continue
    }

    if (/^---+$/.test(trimmed)) {
      blocks.push(<hr key={blockKey++} className="my-6 border-border/40" />)
      i += 1
      continue
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.*)$/)
    if (heading) {
      const level = heading[1].length
      const title = heading[2]
      if (level === 1) {
        blocks.push(
          <h1 key={blockKey++} className="text-xl sm:text-2xl font-black text-foreground tracking-tight mt-2 mb-4 pb-2 border-b border-border/30">
            {title}
          </h1>,
        )
      } else if (level === 2) {
        blocks.push(
          <h2 key={blockKey++} className="text-base sm:text-lg font-bold text-primary tracking-tight mt-6 mb-3">
            {title}
          </h2>,
        )
      } else {
        blocks.push(
          <h3 key={blockKey++} className="text-sm sm:text-base font-bold text-foreground mt-4 mb-2">
            {title}
          </h3>,
        )
      }
      i += 1
      continue
    }

    if (trimmed.startsWith('- ')) {
      const items: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('- ')) {
        items.push(lines[i].trim().slice(2))
        i += 1
      }
      blocks.push(
        <ul key={blockKey++} className="space-y-1.5 my-3 pl-4 list-disc text-xs sm:text-sm text-muted-foreground leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      )
      continue
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i += 1
      }
      blocks.push(
        <ol key={blockKey++} className="space-y-1.5 my-3 pl-4 list-decimal text-xs sm:text-sm text-muted-foreground leading-relaxed">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      )
      continue
    }

    blocks.push(
      <p key={blockKey++} className="text-xs sm:text-sm text-muted-foreground leading-relaxed my-2">
        {renderInline(trimmed)}
      </p>,
    )
    i += 1
  }

  return <div className="space-y-1">{blocks}</div>
}

export function ManualDialog({ open, onOpenChange, username, onStartTour }: ManualDialogProps) {
  const [tab, setTab] = useState<'simple' | 'advanced' | 'admin'>('simple')
  const isAdminAccess = username.toLowerCase() === 'admin'

  const currentText = tab === 'simple' ? MANUAL_SIMPLE : tab === 'advanced' ? MANUAL_AVANZADO : MANUAL_ADMIN

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl w-[95vw] h-[85vh] p-0 flex flex-col bg-card/95 border-border/60 shadow-2xl backdrop-blur-xl overflow-hidden rounded-2xl">
        {/* Header */}
        <div className="p-5 border-b border-border/20 flex items-center justify-between gap-4 bg-background/40 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 border border-primary/25 text-primary">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base sm:text-lg font-bold text-foreground">Manual de Uso Oficial</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Guías de usuario, recuperación de cuenta y especificaciones técnicas.
              </DialogDescription>
            </div>
          </div>

          {onStartTour && (
            <button
              type="button"
              onClick={() => {
                onOpenChange(false)
                onStartTour()
              }}
              className="btn-primary-gradient hidden sm:flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold shadow-md active:scale-95 transition-transform"
            >
              <Compass className="h-3.5 w-3.5" />
              <span>Ver Recorrido Virtual</span>
            </button>
          )}
        </div>

        {/* Tab selector */}
        <div className="flex border-b border-border/20 bg-background/30 shrink-0">
          <button
            type="button"
            onClick={() => setTab('simple')}
            className={`flex-1 py-3 text-xs font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
              tab === 'simple'
                ? "border-primary text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground hover:bg-white/5"
            }`}
          >
            <User className="h-4 w-4" />
            Manual Simple (Para todos)
          </button>
          <button
            type="button"
            onClick={() => setTab('advanced')}
            className={`flex-1 py-3 text-xs font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
              tab === 'advanced'
                ? "border-primary text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground hover:bg-white/5"
            }`}
          >
            <ShieldAlert className="h-4 w-4" />
            Manual Avanzado (Técnico)
          </button>
          <button
            type="button"
            onClick={() => setTab('admin')}
            className={`flex-1 py-3 text-xs font-bold flex items-center justify-center gap-2 border-b-2 transition-all ${
              tab === 'admin'
                ? "border-primary text-primary bg-primary/5"
                : "border-transparent text-muted-foreground hover:text-foreground hover:bg-white/5"
            }`}
          >
            <Lock className="h-4 w-4" />
            Manual Administrador
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 bg-background/10 relative">
          {tab === 'admin' && !isAdminAccess ? (
            <>
              {/* Blurred dummy text behind */}
              <div className="blur-sm select-none pointer-events-none opacity-20 space-y-4">
                <MarkdownContent source={MANUAL_ADMIN} />
              </div>
              {/* Locked Overlay */}
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-background/70 backdrop-blur-md p-6">
                <div className="max-w-md w-full bg-card/90 border border-border/80 rounded-xl p-6 shadow-2xl flex flex-col items-center text-center space-y-4 animate-scale-in">
                  <div className="h-12 w-12 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary">
                    <Lock className="h-6 w-6" />
                  </div>
                  <h3 className="text-sm font-bold text-foreground">Acceso Denegado</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Este manual solo lo puede abrir el administrador Admin.
                  </p>
                </div>
              </div>
            </>
          ) : (
            <div className="select-text max-w-3xl mx-auto">
              <MarkdownContent source={currentText} />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-border/20 flex items-center justify-between shrink-0 bg-background/25">
          {onStartTour ? (
            <button
              type="button"
              onClick={() => {
                onOpenChange(false)
                onStartTour()
              }}
              className="btn-primary-gradient flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-bold shadow-md active:scale-95 transition-transform"
            >
              <Compass className="h-4 w-4" />
              <span>Iniciar Recorrido Virtual / Tutorial</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="px-4 py-2 rounded-lg text-xs font-semibold border border-border/60 hover:bg-white/5 transition-colors"
          >
            Cerrar Manual
          </button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
