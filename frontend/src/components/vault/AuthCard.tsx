import { useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { ShieldCheck, Loader2, Eye, EyeOff, Lock, UserPlus, ArrowLeft, Mail, AlertCircle, KeyRound, Server } from "lucide-react";
import { evaluateMasterPassword, isPasswordAcceptable, subscribePasswordStrengthReady } from "@/lib/passwordStrength";
import { forgotPassword, submitSupportRequest, verifyRecoveryCode, finalizeRecovery, getRegistrationPolicy, type RegistrationPolicy } from "@/lib/api";
import { DEFAULT_KDF_PARAMS, authVerifierB64, deriveMasterKeyBytes, randomBytes, wrapVaultKeyWithMasterKey } from "@/lib/crypto";
import { bytesToB64 } from "@/lib/base64";
import { deriveFromRecoveryCode, unwrapVaultKeyWithRecoveryCode } from "@/lib/recoveryKit";
import { toast } from "sonner";
import logoImg from "@/assets/logo.png";
import { HelpButton } from "./HelpButton";

interface AuthCardProps {
  mode: "login" | "register";
  onSubmit: (username: string, password: string, inviteCode?: string) => Promise<void>;
  onToggleMode: () => void;
  onChangeServer?: () => void;
}

// Particle positions (static, generated once)
const PARTICLES = Array.from({ length: 20 }, (_, i) => ({
  id: i,
  x: Math.round(5 + (i * 4.5 + (i % 5) * 11) % 90),
  y: Math.round(5 + (i * 6.7 + (i % 7) * 9) % 90),
  size: 2 + (i % 3),
  duration: 6 + (i % 5) * 1.5,
  delay: -(i * 0.8) % 7,
  opacity: 0.3 + (i % 4) * 0.15,
}));


export function AuthCard({ mode, onSubmit, onToggleMode, onChangeServer }: AuthCardProps) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [regPolicy, setRegPolicy] = useState<RegistrationPolicy | null>(null);
  const [zxcvbnTick, setZxcvbnTick] = useState(0);
  const [status, setStatus] = useState<{ kind: "idle" | "loading" | "error"; msg?: string }>({
    kind: "idle",
  });
  const [showPassword, setShowPassword] = useState(false);

  // Recovery wizard state (forgot password)
  const [forgotMode, setForgotMode] = useState(false);
  const [forgotTab, setForgotTab] = useState<"support" | "code">("support");
  const [forgotUsername, setForgotUsername] = useState("");
  const [sendingMail, setSendingMail] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState("");
  const [recoveryNewPw, setRecoveryNewPw] = useState("");
  const [recoveryConfirmPw, setRecoveryConfirmPw] = useState("");
  const [recoveringWithCode, setRecoveringWithCode] = useState(false);

  useEffect(() => {
    void getRegistrationPolicy().then(setRegPolicy).catch(() => {});
  }, []);

  useEffect(() => {
    return subscribePasswordStrengthReady(() => setZxcvbnTick((t) => t + 1));
  }, []);

  const isRegister = mode === "register";
  const canSelfRegister = regPolicy ? regPolicy.allow_self_register : true;
  const requiresInvite = Boolean(regPolicy?.requires_invite);

  const strength = useMemo(
    () => (isRegister && password ? evaluateMasterPassword(password) : null),
    [isRegister, password, zxcvbnTick],
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (username.trim().length < 3) {
      setStatus({ kind: "error", msg: "El usuario debe tener al menos 3 caracteres." });
      return;
    }
    if (isRegister && requiresInvite && !inviteCode.trim()) {
      setStatus({ kind: "error", msg: "Introduce el código de invitación proporcionado por el administrador." });
      return;
    }
    if (isRegister && password !== confirmPassword) {
      setStatus({ kind: "error", msg: "Las contraseñas maestras no coinciden." });
      return;
    }
    if (!isPasswordAcceptable(password, isRegister)) {
      setStatus({
        kind: "error",
        msg: isRegister
          ? "La contraseña maestra debe tener al menos 10 caracteres y ser robusta."
          : "Introduce la contraseña maestra.",
      });
      return;
    }
    setStatus({ kind: "loading", msg: "Derivando clave…" });
    try {
      await onSubmit(username.trim(), password, inviteCode.trim() || undefined);
    } catch (err) {
      setStatus({
        kind: "error",
        msg: err instanceof Error ? err.message : "Error inesperado.",
      });
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = forgotUsername.trim();
    if (!targetUser) return;
    setSendingMail(true);
    const loadToast = toast.loading("Enviando solicitud de recuperación...");
    try {
      const [fpRes, supRes] = await Promise.allSettled([
        forgotPassword(targetUser),
        submitSupportRequest({
          username: targetUser,
          request_type: "Olvido de Contraseña / Asistencia",
          message: `El usuario "${targetUser}" solicita ayuda al administrador por olvido o restablecimiento de su contraseña maestra.`,
        }),
      ]);
      toast.dismiss(loadToast);
      if (fpRes.status === "rejected" && supRes.status === "rejected") {
        const reason = supRes.reason instanceof Error ? supRes.reason.message : "No se pudo contactar con el servidor.";
        toast.error(reason);
        return;
      }
      toast.success("Solicitud registrada", {
        description: "Se ha notificado al administrador de tu solicitud.",
        duration: 5000,
      });
      setForgotMode(false);
      setForgotUsername("");
      setStatus({ kind: "idle" });
    } catch (err) {
      toast.dismiss(loadToast);
      toast.error(err instanceof Error ? err.message : "Error al procesar la solicitud.");
    } finally {
      setSendingMail(false);
    }
  };

  const handleRecoveryCodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetUser = forgotUsername.trim();
    if (targetUser.length < 3) {
      toast.error("Introduce un nombre de usuario válido");
      return;
    }
    if (!recoveryCode.trim()) {
      toast.error("Introduce tu código de recuperación de 24 caracteres");
      return;
    }
    if (!isPasswordAcceptable(recoveryNewPw, true)) {
      toast.error("La nueva contraseña debe tener al menos 10 caracteres y ser robusta");
      return;
    }
    if (recoveryNewPw !== recoveryConfirmPw) {
      toast.error("Las contraseñas no coinciden");
      return;
    }

    setRecoveringWithCode(true);
    const loadToast = toast.loading("Verificando código y re-cifrando tu clave de bóveda...");
    let recoveryKeyBytes: Uint8Array | null = null;
    let recoveredVaultKey: Uint8Array | null = null;
    let newMasterKey: Uint8Array | null = null;

    try {
      const derived = await deriveFromRecoveryCode(recoveryCode.trim());
      recoveryKeyBytes = derived.recoveryKeyBytes;

      const verified = await verifyRecoveryCode({
        username: targetUser,
        recovery_verifier_b64: derived.recoveryVerifierB64,
      });

      recoveredVaultKey = await unwrapVaultKeyWithRecoveryCode(
        recoveryKeyBytes,
        verified.recovery_wrapped_vault_key_b64,
        verified.recovery_wrapped_nonce_b64,
      );

      const authSaltB64 = bytesToB64(randomBytes(16));
      newMasterKey = await deriveMasterKeyBytes(recoveryNewPw, authSaltB64, DEFAULT_KDF_PARAMS);
      const newVerifierB64 = await authVerifierB64(newMasterKey);
      const wrapped = await wrapVaultKeyWithMasterKey(newMasterKey, recoveredVaultKey);

      await finalizeRecovery({
        recovery_session_token: verified.recovery_session_token,
        new_auth_verifier_b64: newVerifierB64,
        new_wrapped_vault_key_b64: wrapped.wrapped_b64,
        new_vault_key_iv_b64: wrapped.nonce_b64,
        new_vault_key_salt_b64: authSaltB64,
        kdf_params: DEFAULT_KDF_PARAMS,
      });

      toast.dismiss(loadToast);
      toast.success("Contraseña maestra restablecida con éxito", {
        description: "Ya puedes iniciar sesión con tu nueva contraseña maestra.",
        duration: 6000,
      });
      setUsername(targetUser);
      setPassword("");
      setRecoveryCode("");
      setRecoveryNewPw("");
      setRecoveryConfirmPw("");
      setForgotMode(false);
      setForgotTab("support");
      setStatus({ kind: "idle" });
    } catch (err) {
      toast.dismiss(loadToast);
      toast.error(err instanceof Error ? err.message : "No se pudo validar el código de recuperación");
    } finally {
      recoveryKeyBytes?.fill(0);
      recoveredVaultKey?.fill(0);
      newMasterKey?.fill(0);
      setRecoveringWithCode(false);
    }
  };

  return (
    <>
      {/* Animated background */}
      <div className="auth-bg" aria-hidden="true">
        {PARTICLES.map((p) => (
          <span
            key={p.id}
            className="auth-particle"
            style={{
              left: `${p.x}%`,
              top: `${p.y}%`,
              width: `${p.size}px`,
              height: `${p.size}px`,
              opacity: p.opacity,
              '--duration': `${p.duration}s`,
              '--delay': `${p.delay}s`,
            } as React.CSSProperties}
          />
        ))}
      </div>


      <div className="relative z-10 w-full max-w-md animate-slide-up pt-safe pb-safe px-3 sm:px-0">
        {/* Logo + title */}
        <div className="mb-8 flex flex-col items-center text-center">

          <div className="relative mb-5 flex items-center justify-center h-24 w-24 sm:h-28 sm:w-28">
            <img
              src={logoImg}
              alt="Private Vault"
              className="h-full w-full object-contain drop-shadow-[0_0_20px_rgba(203,121,158,0.3)]"
              draggable={false}
            />
          </div>
          <h1 className="gradient-text text-2xl sm:text-3xl font-extrabold tracking-tight">
            PRIVATE VAULT
          </h1>
          <p className="mt-2 text-xs text-muted-foreground/80 tracking-wider uppercase font-semibold">
            E2EE · local-first · sin terceros
          </p>
        </div>

        {/* Auth card */}
        {!forgotMode ? (
          <div className="auth-card rounded-xl p-5 sm:p-9 shadow-2xl">
            {/* Mode header */}
            <div className="mb-7 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                {isRegister
                  ? <UserPlus className="h-4.5 w-4.5 text-primary" />
                  : <Lock className="h-4.5 w-4.5 text-primary" />
                }
                <h2 className="text-lg font-semibold text-foreground">
                  {isRegister ? "Crear cuenta" : "Iniciar sesión"}
                </h2>
              </div>
              {(isRegister || canSelfRegister) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatus({ kind: "idle" });
                    setConfirmPassword("");
                    onToggleMode();
                  }}
                  className="group rounded-md px-3 py-1.5 text-xs font-medium text-muted-foreground border border-border/50 hover:border-primary/40 hover:text-primary hover:bg-primary/5 transition-all duration-200 focus-visible:outline-none"
                >
                  {isRegister ? "← Iniciar sesión" : "Crear cuenta"}
                </button>
              )}
            </div>

            <form onSubmit={handleSubmit} className="space-y-5">
              {/* Username */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label
                    htmlFor="username"
                    className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70"
                  >
                    Usuario
                  </Label>
                  <HelpButton
                    title="Nombre de Usuario"
                    description="👋 Elige un identificador de usuario para tu cuenta. Debe tener entre 3 y 64 caracteres, utilizando únicamente letras, números y los caracteres punto (.), guion (-) o guion bajo (_)."
                  />
                </div>
                <Input
                  id="username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="ej. tu_usuario"
                  className="input-premium h-12 rounded-lg text-sm"
                  minLength={3}
                  required
                />
              </div>

              {/* Password */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label
                    htmlFor="master"
                    className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70"
                  >
                    Contraseña maestra
                  </Label>
                  <HelpButton
                    title="Contraseña Maestra"
                    description={isRegister 
                      ? "🔑 La contraseña maestra es la clave principal que cifra localmente tu almacén en el navegador mediante Argon2id.\n\n⚠️ Importante: Si la olvidas o la pierdes, no existe forma de recuperar tus datos guardados."
                      : "🔑 Introduce la contraseña maestra de tu cuenta para descifrar e inicializar tu almacén de contraseñas de forma local."
                    }
                  />
                </div>
                <div className="relative">
                  <Input
                    id="master"
                    type={showPassword ? "text" : "password"}
                    autoComplete={isRegister ? "new-password" : "current-password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••••••"
                    className="input-premium h-12 rounded-lg font-mono tracking-widest pr-12 text-sm"
                    minLength={1}
                    required
                  />
                  <button
                    type="button"
                    className="absolute right-3.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-all hover:text-foreground hover:bg-white/5 focus-visible:outline-none"
                    onClick={() => setShowPassword(!showPassword)}
                    aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                    title={showPassword ? "Ocultar" : "Mostrar"}
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {!isRegister && (
                  <div className="flex justify-end items-center gap-1 pt-1">
                    <HelpButton
                      title="¿Olvidaste tu contraseña?"
                      description="Si has perdido el acceso a tu cuenta, dispones de dos opciones:\n\n1. Contactar con el administrador del servidor para solicitar soporte.\n2. Utilizar tu código de recuperación de 24 caracteres (si lo generaste previamente en Ajustes) para restablecer la contraseña maestra directamente sin perder tus datos."
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setForgotUsername(username);
                        setForgotMode(true);
                      }}
                      className="text-[11px] font-medium text-primary hover:underline bg-transparent border-none cursor-pointer"
                    >
                      ¿Olvidaste tu contraseña?
                    </button>
                  </div>
                )}
                {/* Error status with attempt count */}
                {status.kind === "error" && (
                  <div className="p-3 rounded-lg border border-destructive/50 bg-destructive/10 text-destructive text-xs font-semibold flex items-center gap-2 animate-scale-in">
                    <AlertCircle className="h-4 w-4 shrink-0" />
                    <span>{status.msg}</span>
                  </div>
                )}

                {/* Strength meter */}
                {strength && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-2.5">
                      <div className="strength-bar flex-1">
                        <div
                          className="strength-fill"
                          style={{
                            width: `${Math.min(100, (strength.score / 4) * 100)}%`,
                            background:
                              strength.level === 'strong'
                              ? 'linear-gradient(90deg, #CB799E, #DA5893)'
                              : strength.level === 'good'
                                ? 'linear-gradient(90deg, #10B981, #CB799E)'
                                : strength.level === 'fair'
                                  ? 'linear-gradient(90deg, #F59E0B, #F59E0B)'
                                  : '#E55353',
                          }}
                        />
                      </div>
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider ${
                          strength.level === 'strong'
                            ? 'text-primary'
                            : strength.level === 'good'
                              ? 'text-emerald-400'
                              : strength.level === 'fair'
                                ? 'text-amber-400'
                                : 'text-destructive'
                        }`}
                      >
                        {strength.label}
                      </span>
                    </div>
                    {strength.hints.filter(Boolean).length > 0 && (
                      <ul className="text-[10px] text-muted-foreground list-none space-y-0.5 pl-0">
                        {strength.hints.filter(Boolean).map((hint, idx) => (
                          <li key={idx} className="flex items-center gap-1.5">
                            <span className="inline-block h-1 w-1 rounded-full bg-muted-foreground/50 shrink-0" />
                            {hint}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>

              {/* Confirm Password & Invite Code in Register mode */}
              {isRegister && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label
                      htmlFor="master-confirm"
                      className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70"
                    >
                      Confirmar contraseña maestra
                    </Label>
                    <Input
                      id="master-confirm"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite la contraseña maestra"
                      className="input-premium h-12 rounded-lg font-mono tracking-widest text-sm"
                      required
                    />
                  </div>
                  {requiresInvite && (
                    <div className="space-y-2">
                      <Label
                        htmlFor="invite-code"
                        className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70"
                      >
                        Código de invitación
                      </Label>
                      <Input
                        id="invite-code"
                        type="text"
                        value={inviteCode}
                        onChange={(e) => setInviteCode(e.target.value)}
                        placeholder="XXXX-XXXX-XXXX-XXXX"
                        className="input-premium h-11 rounded-lg font-mono uppercase tracking-wider text-sm"
                        required
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Submit */}
              <div className="pt-1">
                <button
                  type="submit"
                  disabled={status.kind === "loading"}
                  className="btn-primary-gradient relative w-full h-12 rounded-lg text-sm font-semibold overflow-hidden disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {status.kind === "loading" ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Derivando clave…</span>
                    </>
                  ) : isRegister ? (
                    <>
                      <UserPlus className="h-4 w-4" />
                      <span>Crear cuenta</span>
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4" />
                      <span>Entrar al vault</span>
                    </>
                  )}
                </button>
              </div>

              {/* Status message */}
              {status.kind === "loading" && (
                <div className="min-h-[1.25rem] text-center text-xs">
                  <span className="text-muted-foreground/80">{status.msg}</span>
                </div>
              )}
            </form>
          </div>
        ) : (
          <div className="auth-card rounded-lg p-7 sm:p-9 space-y-5">
            {/* Header */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setForgotMode(false)}
                className="p-1 rounded-lg hover:bg-white/5 text-muted-foreground hover:text-foreground transition-colors"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <h2 className="text-base font-bold text-foreground">
                Recuperar Contraseña
              </h2>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-background/50 p-1 border border-border/40">
                <button
                  type="button"
                  onClick={() => setForgotTab("support")}
                  className={`rounded-md py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                    forgotTab === "support"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Solicitar soporte
                </button>
                <button
                  type="button"
                  onClick={() => setForgotTab("code")}
                  className={`rounded-md py-1.5 px-2 text-xs font-semibold transition-colors cursor-pointer ${
                    forgotTab === "code"
                      ? "bg-primary text-primary-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  Código de 24 caracteres
                </button>
              </div>

              {forgotTab === "support" ? (
                <>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    ¿Quieres notificar al administrador para solicitar ayuda con la recuperación de tu cuenta?
                  </p>

                  <form onSubmit={handleForgotSubmit} className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="forgot-user" className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                        Tu nombre de usuario
                      </Label>
                      <Input
                        id="forgot-user"
                        type="text"
                        value={forgotUsername}
                        onChange={(e) => setForgotUsername(e.target.value)}
                        placeholder="Introduce tu usuario ej. usuario"
                        className="input-premium h-11 rounded-lg text-sm"
                        required
                        autoFocus
                      />
                    </div>

                    <div className="flex gap-2 pt-2">
                      <Button
                        type="button"
                        variant="outline"
                        className="flex-1 h-11 rounded-lg text-xs"
                        onClick={() => setForgotMode(false)}
                      >
                        No, volver
                      </Button>
                      <Button
                        type="submit"
                        disabled={sendingMail}
                        className="flex-1 h-11 rounded-lg text-xs flex items-center justify-center gap-1.5"
                      >
                        {sendingMail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />}
                        <span>Sí, enviar</span>
                      </Button>
                    </div>
                  </form>
                </>
              ) : (
                <form onSubmit={handleRecoveryCodeSubmit} className="space-y-3">
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Restablece tu contraseña maestra sin perder tus datos usando tu código de recuperación de un solo uso.
                  </p>

                  <div className="space-y-1.5">
                    <Label htmlFor="rec-user" className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                      Usuario
                    </Label>
                    <Input
                      id="rec-user"
                      type="text"
                      value={forgotUsername}
                      onChange={(e) => setForgotUsername(e.target.value)}
                      placeholder="Tu nombre de usuario"
                      className="input-premium h-10 rounded-lg text-sm"
                      required
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="rec-code" className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                      Código de recuperación (24 caracteres)
                    </Label>
                    <Input
                      id="rec-code"
                      type="text"
                      value={recoveryCode}
                      onChange={(e) => setRecoveryCode(e.target.value)}
                      placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
                      className="input-premium h-10 rounded-lg text-xs font-mono uppercase tracking-wider"
                      required
                      autoComplete="off"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="rec-new-pw" className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                      Nueva contraseña maestra
                    </Label>
                    <Input
                      id="rec-new-pw"
                      type="password"
                      value={recoveryNewPw}
                      onChange={(e) => setRecoveryNewPw(e.target.value)}
                      placeholder="Mínimo 10 caracteres robustos"
                      className="input-premium h-10 rounded-lg text-sm"
                      required
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="rec-confirm-pw" className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70">
                      Confirmar nueva contraseña
                    </Label>
                    <Input
                      id="rec-confirm-pw"
                      type="password"
                      value={recoveryConfirmPw}
                      onChange={(e) => setRecoveryConfirmPw(e.target.value)}
                      placeholder="Repite la nueva contraseña"
                      className="input-premium h-10 rounded-lg text-sm"
                      required
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="flex gap-2 pt-2">
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 h-10 rounded-lg text-xs"
                      onClick={() => setForgotMode(false)}
                    >
                      Volver
                    </Button>
                    <Button
                      type="submit"
                      disabled={recoveringWithCode}
                      className="flex-1 h-10 rounded-lg text-xs flex items-center justify-center gap-1.5"
                    >
                      {recoveringWithCode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
                      <span>Restablecer clave</span>
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        {/* Security Warning */}
        <div className="mt-4 p-2.5 rounded-lg border border-border/40 bg-background/40 flex items-center justify-between text-[11px] text-muted-foreground/80">
          <div className="flex items-center gap-1.5 truncate">
            <Lock className="h-3.5 w-3.5 text-primary shrink-0" />
            <span className="truncate">Protección: 5 fallos = 5 min bloqueo (10m al 6º, 20m al 7º)</span>
          </div>
          <HelpButton
            title="Política de Seguridad y Bloqueo de Intentos"
            description="🛡️ Protección de Seguridad Anti-Fuerza Bruta:\n\nPara proteger tu bóveda contra ataques de diccionario o prueba repetida de contraseñas:\n\n1. Tras 5 intentos fallidos consecutivos, el acceso se bloquea por seguridad durante 5 minutos.\n2. Al 6º intento fallido consecutivo, el tiempo aumenta a 10 minutos.\n3. A partir del 7º intento fallido, el bloqueo aumenta a 20 minutos por cada fallo adicional.\n\n💡 Un inicio de sesión correcto restablece inmediatamente el contador de seguridad a 0."
          />
        </div>

        {/* Footer */}
        <div className="mt-4 flex flex-col items-center justify-center gap-2 text-[11px] text-muted-foreground/60">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-3.5 w-3.5 text-primary/60" />
            <span>Tus datos nunca salen de tu equipo. Cifrado AES-256-GCM + Argon2id.</span>
          </div>
          {onChangeServer && (
            <button
              type="button"
              onClick={onChangeServer}
              className="inline-flex items-center gap-1.5 text-xs text-primary/90 hover:text-primary hover:underline bg-transparent border-none cursor-pointer no-min-h"
            >
              <Server className="h-3.5 w-3.5" />
              <span>Cambiar URL del servidor</span>
            </button>
          )}
        </div>
      </div>
    </>
  );
}
