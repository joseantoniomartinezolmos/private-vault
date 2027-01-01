import React, { useState, useEffect, useRef } from 'react'
import {
  Shield,
  Search,
  FolderLock,
  PlusCircle,
  LayoutGrid,
  Trash2,
  Fingerprint,
  BookOpen,
  ChevronRight,
  ChevronLeft,
  X,
  Sparkles,
  RefreshCw,
  ShieldAlert,
  Upload,
  AlertTriangle,
  Settings,
  Clock,
  Lock,
  HeartHandshake,
  Download,
  Activity,
} from 'lucide-react'
import { Button } from '@/components/ui/button'

export interface TourStep {
  targetId?: string
  title: string
  icon: React.ReactNode
  description: string
  tips?: string[]
}

const TOUR_STEPS: TourStep[] = [
  {
    title: '¡Te damos la bienvenida a Private Vault!',
    icon: <Shield className="h-6 w-6 text-primary" />,
    description:
      'Tu caja fuerte personal con arquitectura Zero-Knowledge y cifrado de grado militar AES-256-GCM. Tus contraseñas y secretos se cifran localmente en tu propio dispositivo antes de salir de él, por lo que nadie (ni siquiera el administrador) puede ver tus datos.',
    tips: [
      'Cifrado local con Web Crypto API en tu navegador.',
      'Claves maestras protegidas con derivación Argon2id.',
    ],
  },
  {
    targetId: 'tour-search',
    title: 'Buscador Inteligente e Historial',
    icon: <Search className="h-5 w-5 text-primary" />,
    description:
      'Encuentra cualquier credencial al instante filtrando por título, usuario o URL. Al pulsar sobre el campo vacío se despliega tu historial de accesos y búsquedas recientes. También cuenta con un botón (X) para limpiar la búsqueda rápidamente.',
    tips: [
      'Pulsa Enter para fijar o guardar búsquedas recurrentes.',
      'Filtrado en tiempo real sin recargar la pantalla.',
    ],
  },
  {
    targetId: 'tour-categories',
    title: 'Categorías de Información Especializadas',
    icon: <FolderLock className="h-5 w-5 text-primary" />,
    description:
      'Organiza tus secretos en 6 tipos específicos con iconos 3D: Logins web (con múltiples URLs), Notas confidenciales, Tarjetas de crédito/débito (con CVV y PIN), Documentos de Identidad (DNI/Pasaporte), Contactos de confianza y Redes Wifi (con SSID y clave de router).',
    tips: [
      'Cada tipo adapta sus campos y validaciones automáticamente.',
      'Iconos interactivos para filtrar rápidamente por categoría.',
    ],
  },
  {
    targetId: 'tour-add-btn',
    title: 'Formularios Compactos y Guardado Rápido',
    icon: <PlusCircle className="h-5 w-5 text-primary" />,
    description:
      'Añade nuevos elementos con formularios optimizados: en ordenador todos los campos y el botón Guardar caben en una sola pantalla sin necesidad de deslizar. Cada campo cuenta con micro-iconos orientativos y botones de ayuda interactiva (?).',
    tips: [
      'Botón Guardar siempre visible sin scroll vertical en PC.',
      'Soporta archivos adjuntos encriptados localmente antes de subirlos.',
    ],
  },
  {
    targetId: 'tour-generator',
    title: 'Herramienta: Generador de Claves Seguras',
    icon: <RefreshCw className="h-5 w-5 text-primary" />,
    description:
      '¿Para qué sirve y por qué usarlo? Genera contraseñas impredecibles utilizando entropía criptográfica real del sistema. Te permite elegir entre perfiles: Clave Segura, Máxima Entropía, PIN numérico y Fácil de recordar, evitando claves vulnerables o repetidas.',
    tips: [
      'Configura longitud, mayúsculas, dígitos y símbolos especiales.',
      'Copiado instantáneo al portapapeles con borrado automático tras 5 minutos.',
    ],
  },
  {
    targetId: 'tour-health',
    title: 'Herramienta: Salud de Contraseñas',
    icon: <ShieldAlert className="h-5 w-5 text-amber-400" />,
    description:
      '¿Para qué sirve y por qué es vital? Analiza todo tu almacén de forma 100% local para detectar contraseñas débiles, repetidas o que no has renovado en mucho tiempo. Te proporciona una puntuación de seguridad global y te indica directamente qué credenciales debes reforzar.',
    tips: [
      'Auditoría matemática privada, ninguna clave sale de tu equipo.',
      'Te ayuda a mantener una higiene de seguridad impecable.',
    ],
  },
  {
    targetId: 'tour-import-export',
    title: 'Herramienta: Importar / Exportar Datos',
    icon: <Upload className="h-5 w-5 text-primary" />,
    description:
      '¿Para qué sirve? Migra todas tus contraseñas en segundos desde Bitwarden, Google Chrome, NordPass o listas en texto libre mediante nuestro analizador inteligente. Además, puedes exportar copias en formato estándar CSV compatible o texto plano completo.',
    tips: [
      'Importador inteligente para pegar notas desordenadas en texto plano.',
      'Exportación compatible con cualquier otro gestor de contraseñas.',
    ],
  },
  {
    targetId: 'tour-trash',
    title: 'Papelera de Reciclaje con Contenedor Seguro',
    icon: <Trash2 className="h-5 w-5 text-red-400" />,
    description:
      '¿Para qué sirve y por qué existe? Los elementos eliminados se conservan protegidos durante 30 días dentro del recuadro rojo semi-transparente en el centro de la pantalla. Evita pérdidas accidentales permitiéndote restaurar contraseñas con un clic o vaciarlas permanentemente.',
    tips: [
      'El recuadro rojo central te indica con claridad que estás en la papelera.',
      'Purga automática irreversible tras 30 días para tu tranquilidad.',
    ],
  },
  {
    targetId: 'tour-report-bug',
    title: 'Canal Técnico: Reportar Error',
    icon: <AlertTriangle className="h-5 w-5 text-amber-500" />,
    description:
      '¿Para qué sirve? Si encuentras algún fallo técnico, problema visual o anomalía en la aplicación, puedes enviar un reporte con título y descripción directamente desde aquí. Este canal está estrictamente separado de las solicitudes de asistencia del usuario.',
    tips: [
      'Envío directo y seguro a la tabla de errores del administrador.',
      'Permite solucionar incidencias de software de forma rápida y ordenada.',
    ],
  },
  {
    targetId: 'tour-settings',
    title: 'Panel de Ajustes y Configuración',
    icon: <Settings className="h-5 w-5 text-primary" />,
    description:
      'Desde este icono de engranaje en la cabecera accedes a la configuración avanzada de seguridad, autenticación y administración. A continuación veremos por encima cada uno de sus apartados clave.',
    tips: [
      'Disponible en todo momento en la barra superior derecha.',
      'Organizado en secciones temáticas para una gestión cómoda.',
    ],
  },
  {
    title: 'Ajustes: Seguridad General y Auto-bloqueo',
    icon: <Clock className="h-5 w-5 text-primary" />,
    description:
      '¿Qué hace y para qué sirve? Configura el tiempo de inactividad permitido (entre 5 y 60 minutos) antes de bloquear la bóveda para proteger tus datos si te ausentas de tu pantalla. También te permite cambiar tu contraseña maestra (reencriptando todo el almacén) y gestionar tus dispositivos de confianza.',
    tips: [
      'Recomendado: 15 minutos de auto-bloqueo en ordenadores personales.',
      'Permite cerrar sesiones remotas de forma individual o global.',
    ],
  },
  {
    title: 'Ajustes: Inicio Rápido con Biometría',
    icon: <Fingerprint className="h-5 w-5 text-emerald-400" />,
    description:
      '¿Para qué sirve y por qué es revolucionario? Desbloquea tu almacén en menos de 1 segundo usando Face ID, Touch ID, Windows Hello o huella dactilar en Android. Utiliza el estándar WebAuthn de plataforma con una clave AES-256-GCM no exportable en tu navegador, garantizando máxima seguridad Zero-Knowledge sin enviar secretos al servidor.',
    tips: [
      'Actívalo con un solo toque desde la pestaña de Seguridad General.',
      'Aparece directamente en la pantalla de desbloqueo como botón rápido.',
    ],
  },
  {
    title: 'Ajustes: Doble Factor de Autenticación (2FA)',
    icon: <Lock className="h-5 w-5 text-primary" />,
    description:
      '¿Por qué debes activarlo? Añade una segunda barrera física a tu cuenta mediante códigos dinámicos de 6 dígitos (TOTP) con apps como Google Authenticator o Aegis. Incluso si alguien descubriera tu contraseña maestra, no podrá acceder a tu cuenta sin tu móvil.',
    tips: [
      'Incluye 8 códigos de respaldo de un solo uso por si pierdes tu móvil.',
      'Escaneo rápido mediante código QR en pantalla.',
    ],
  },
  {
    title: 'Ajustes: Acceso de Emergencia y Rescate',
    icon: <HeartHandshake className="h-5 w-5 text-primary" />,
    description:
      '¿Para qué sirve? En arquitectura Zero-Knowledge no existe restablecer contraseña por email. Este sistema permite otorgar una concesión criptográfica sellada (X25519) a una persona de confianza o al administrador (Admin) para que pueda generarte un código de rescate temporal si olvidas tu contraseña, sin que nadie pueda ver tus contraseñas en claro.',
    tips: [
      'Garantiza que nunca te quedes bloqueado fuera de tu cuenta.',
      'El descifrado de la bóveda ocurre siempre en tu propio dispositivo.',
    ],
  },
  {
    title: 'Ajustes: Copias de Seguridad y Backups',
    icon: <Download className="h-5 w-5 text-primary" />,
    description:
      '¿Para qué sirve y por qué es importante? Te permite descargar un archivo JSON con una copia de seguridad cifrada completa de todo tu almacén. Si tu disco o servidor sufre un daño imprevisto, podrás restaurar todas tus contraseñas inmediatamente.',
    tips: [
      'El archivo descargado está completamente protegido y cifrado.',
      'Restaura tus datos en segundos desde el mismo panel.',
    ],
  },
  {
    title: 'Ajustes: Registro de Actividad',
    icon: <Activity className="h-5 w-5 text-primary" />,
    description:
      '¿Para qué sirve? Guarda una bitácora cronológica local con los eventos relevantes de tu cuenta: inicios de sesión, cambios de contraseña, bloqueos automáticos y sincronizaciones. Te permite verificar que nadie ha intentado acceder indebidamente a tu bóveda.',
    tips: [
      'Auditoría transparente accesible en cualquier momento.',
      'Refleja las fechas, horas y estado de cada acción.',
    ],
  },
  {
    targetId: 'tour-manual',
    title: 'Manual de Uso y Reinicio del Tutorial',
    icon: <BookOpen className="h-5 w-5 text-primary" />,
    description:
      '¿Necesitas repasar algo? En el Manual de Uso encontrarás la guía detallada de todas las funciones, el protocolo de recuperación paso a paso y el botón para volver a iniciar este recorrido virtual cuando lo desees.',
    tips: [
      'Pulsa "Iniciar Recorrido Virtual" en el manual para volver a verlo.',
      'Documentación disponible para usuarios comunes y administradores.',
    ],
  },
]

interface AppTourProps {
  open: boolean
  onClose: () => void
  onComplete?: () => void
}

export function AppTour({ open, onClose, onComplete }: AppTourProps) {
  const [currentStepIndex, setCurrentStepIndex] = useState(0)
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)

  const step = TOUR_STEPS[currentStepIndex]
  const isFirst = currentStepIndex === 0
  const isLast = currentStepIndex === TOUR_STEPS.length - 1

  // Medir y calcular la posición del elemento objetivo
  useEffect(() => {
    if (!open) {
      setTargetRect(null)
      return
    }

    const updateRect = () => {
      if (!step.targetId) {
        setTargetRect(null)
        return
      }

      const el = document.getElementById(step.targetId)
      if (el) {
        const rect = el.getBoundingClientRect()
        setTargetRect(rect)
        // Desplazar a la vista si está fuera de pantalla
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else {
        setTargetRect(null)
      }
    }

    updateRect()
    window.addEventListener('resize', updateRect)
    window.addEventListener('scroll', updateRect, true)

    return () => {
      window.removeEventListener('resize', updateRect)
      window.removeEventListener('scroll', updateRect, true)
    }
  }, [open, currentStepIndex, step.targetId])

  if (!open) return null

  const handleNext = () => {
    if (isLast) {
      if (onComplete) onComplete()
      onClose()
    } else {
      setCurrentStepIndex((prev) => prev + 1)
    }
  }

  const handlePrev = () => {
    if (!isFirst) {
      setCurrentStepIndex((prev) => prev - 1)
    }
  }

  const handleSkip = () => {
    if (onComplete) onComplete()
    onClose()
  }

  // Posicionamiento dinámico de la tarjeta flotante
  const getCardStyle = (): React.CSSProperties => {
    if (!targetRect) {
      // Centro de pantalla para pasos sin ancla
      return {
        top: '50%',
        left: '50%',
        transform: 'translate(-50%, -50%)',
        maxWidth: '540px',
        width: 'calc(100vw - 2rem)',
      }
    }

    const margin = 16
    const cardWidth = 440
    const cardHeight = 280

    const viewportW = window.innerWidth
    const viewportH = window.innerHeight

    // Determinar si colocar arriba o abajo
    const spaceBelow = viewportH - targetRect.bottom
    const spaceAbove = targetRect.top

    let top: number
    if (spaceBelow >= cardHeight || spaceBelow > spaceAbove) {
      top = targetRect.bottom + margin
    } else {
      top = Math.max(margin, targetRect.top - cardHeight - margin)
    }

    // Centrar horizontalmente respecto al elemento objetivo, con límites de pantalla
    let left = targetRect.left + targetRect.width / 2 - cardWidth / 2
    left = Math.max(margin, Math.min(left, viewportW - cardWidth - margin))

    return {
      top: `${top}px`,
      left: `${left}px`,
      maxWidth: `${cardWidth}px`,
      width: 'calc(100vw - 2rem)',
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden animate-fade-in select-none">
      {/* SVG Spotlight Cutout Mask */}
      <svg className="fixed inset-0 w-full h-full pointer-events-none" style={{ zIndex: 51 }}>
        <defs>
          <mask id="pv-spotlight-mask">
            {/* Fondo blanco: oculta todo (lo deja oscuro) */}
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {/* Corte negro: deja ver el elemento transparente en color */}
            {targetRect && (
              <rect
                x={targetRect.left - 6}
                y={targetRect.top - 6}
                width={targetRect.width + 12}
                height={targetRect.height + 12}
                rx="14"
                fill="black"
              />
            )}
          </mask>
        </defs>
        {/* Capa oscura que usa la máscara */}
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(10, 10, 15, 0.78)"
          mask="url(#pv-spotlight-mask)"
        />
      </svg>

      {/* Halo y borde pulsante sobre el elemento resaltado */}
      {targetRect && (
        <div
          style={{
            position: 'fixed',
            left: targetRect.left - 6,
            top: targetRect.top - 6,
            width: targetRect.width + 12,
            height: targetRect.height + 12,
            zIndex: 52,
          }}
          className="pointer-events-none rounded-2xl ring-2 ring-primary ring-offset-2 ring-offset-background shadow-[0_0_30px_rgba(203,121,158,0.45)] animate-pulse transition-all duration-300"
        />
      )}

      {/* Floating Tooltip Card */}
      <div
        ref={cardRef}
        style={{
          position: 'fixed',
          zIndex: 55,
          ...getCardStyle(),
        }}
        className="dialog-glass border border-border/70 rounded-2xl p-4 sm:p-5 shadow-2xl animate-scale-in text-foreground flex flex-col space-y-3.5 backdrop-blur-xl bg-card/95"
      >
        {/* Card Header */}
        <div className="flex items-center justify-between gap-2 border-b border-border/30 pb-2.5">
          <div className="flex items-center gap-2">
            <span className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary/15 text-primary text-[10px] font-bold tracking-wider uppercase border border-primary/25">
              <Sparkles className="h-3 w-3" />
              Recorrido Guiado
            </span>
            <span className="text-[11px] font-mono text-muted-foreground">
              Paso {currentStepIndex + 1} de {TOUR_STEPS.length}
            </span>
          </div>

          <button
            type="button"
            onClick={handleSkip}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-white/10 transition-colors"
            title="Saltar tutorial"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Card Body */}
        <div className="space-y-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 border border-primary/25">
              {step.icon}
            </div>
            <h3 className="text-sm sm:text-base font-bold text-foreground tracking-tight leading-snug">
              {step.title}
            </h3>
          </div>

          <p className="text-xs sm:text-[13px] text-muted-foreground/90 leading-relaxed font-sans pt-1">
            {step.description}
          </p>

          {step.tips && step.tips.length > 0 && (
            <div className="bg-background/40 rounded-xl p-2.5 border border-border/30 space-y-1 mt-2">
              {step.tips.map((tip, idx) => (
                <div key={idx} className="flex items-start gap-1.5 text-[11px] text-muted-foreground">
                  <span className="text-primary font-bold shrink-0">•</span>
                  <span>{tip}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Card Footer */}
        <div className="flex items-center justify-between pt-2 border-t border-border/30 gap-2">
          <button
            type="button"
            onClick={handleSkip}
            className="text-xs text-muted-foreground/70 hover:text-muted-foreground transition-colors font-medium px-1"
          >
            Saltar tour
          </button>

          <div className="flex items-center gap-2">
            {!isFirst && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handlePrev}
                className="h-8 px-3 rounded-lg text-xs border-border/60 hover:bg-white/5"
              >
                <ChevronLeft className="h-3.5 w-3.5 mr-1" />
                Atrás
              </Button>
            )}

            <Button
              type="button"
              size="sm"
              onClick={handleNext}
              className="h-8 px-4 rounded-lg text-xs font-semibold btn-primary-gradient shadow-md flex items-center gap-1"
            >
              <span>{isLast ? 'Finalizar Recorrido' : 'Siguiente'}</span>
              {!isLast && <ChevronRight className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
