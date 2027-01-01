import { useState, useEffect, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Eye, EyeOff, Copy, Check, RefreshCw, Trash2, Paperclip, Download, Loader2, CreditCard, User, Users, FileText, KeyRound, Image as ImageIcon, Wifi, Mail, Phone, Globe, Calendar, MapPin, Hash, Tag, Lock, Shield, Folder, Plus } from "lucide-react";
import { toast } from "sonner";
import { copySecret } from "@/lib/clipboard";
import { generatePassword, type GeneratorOptions } from "@/lib/passwordGenerator";
import { encryptAttachment, decryptAttachment } from "../../lib/attachments";
import { uploadAttachment, downloadAttachment, deleteAttachment } from "../../lib/api";
import { b64ToBytes } from "../../lib/base64";
import { saveOrDownloadFile } from "../../lib/saveFile";
import { evaluateMasterPassword } from "@/lib/passwordStrength";
import type { VaultEntry, VaultFolder } from "./types";
import { HelpButton } from "./HelpButton";
import {
  CustomPasswordIcon,
  CustomNoteIcon,
  CustomCardIcon,
  CustomContactIcon,
  CustomIdentityIcon,
} from "./icons";


interface EntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry: VaultEntry | null;
  folders?: VaultFolder[];
  onCreateFolder?: (name: string) => Promise<VaultFolder>;
  onSave: (entry: VaultEntry) => Promise<void> | void;
  onDelete?: (id: string) => void;
  vaultKey: Uint8Array | null;
  autoOpenAttachment?: boolean;
}

const CATEGORIES = ["General", "Trabajo", "Banca", "Social", "Compras", "Servidores"];

const DEFAULT_GEN: GeneratorOptions = {
  length: 20,
  uppercase: true,
  lowercase: true,
  numbers: true,
  symbols: true,
};

function emptyEntry(entryType: VaultEntry["entryType"] = "login"): VaultEntry {
  const isCard = entryType === "card";
  const isIdentity = entryType === "identity";
  return {
    id: "",
    entryType,
    title: "",
    username: "",
    password: "",
    url: "",
    notes: "",
    category: "General",
    folderId: null,
    customFields: [],
    cardholderName: "",
    cardNumber: "",
    cardExpiryMonth: isCard ? "01" : "",
    cardExpiryYear: isCard ? new Date().getFullYear().toString() : "",
    cardCvv: "",
    cardBrand: "",
    cardPin: "",
    cardZipCode: "",
    cardExpiry: "",
    fullName: "",
    idDocumentType: isIdentity ? "DNI" : "",
    idDocumentNumber: "",
    dateOfBirth: "",
    nationality: "",
    address: "",
    phone: "",
    address1: "",
    address2: "",
    city: "",
    stateProvince: "",
    zipCode: "",
    countryRegion: "",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function EntryDialog({
  open,
  onOpenChange,
  entry,
  folders = [],
  onCreateFolder,
  onSave,
  onDelete,
  vaultKey,
  autoOpenAttachment,
}: EntryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <EntryDialogForm
          key={entry?.id ?? "new"}
          entry={entry}
          folders={folders}
          onCreateFolder={onCreateFolder}
          onSave={onSave}
          onDelete={onDelete}
          onClose={() => onOpenChange(false)}
          vaultKey={vaultKey}
          autoOpenAttachment={autoOpenAttachment}
        />
      ) : null}
    </Dialog>
  );
}

function EntryDialogForm({
  entry,
  folders = [],
  onCreateFolder,
  onSave,
  onDelete,
  onClose,
  vaultKey,
  autoOpenAttachment,
}: {
  entry: VaultEntry | null;
  folders?: VaultFolder[];
  onCreateFolder?: (name: string) => Promise<VaultFolder>;
  onSave: (entry: VaultEntry) => Promise<void> | void;
  onDelete?: (id: string) => void;
  onClose: () => void;
  vaultKey: Uint8Array | null;
  autoOpenAttachment?: boolean;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const [showTotpSecret, setShowTotpSecret] = useState(false);
  const [showCvv, setShowCvv] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [saving, setSaving] = useState(false);
  const [isCreatingInlineFolder, setIsCreatingInlineFolder] = useState(false);
  const [inlineFolderName, setInlineFolderName] = useState("");
  const [copied, setCopied] = useState(false);
  const [genOpts, setGenOpts] = useState<GeneratorOptions>(DEFAULT_GEN);
  const [draft, setDraft] = useState<VaultEntry>(() => {
    const targetType = entry?.entryType ?? "login";
    const initial = {
      ...emptyEntry(targetType),
      ...entry,
      entryType: targetType,
    };
    if (targetType === "card" && !initial.cardExpiry && initial.cardExpiryMonth && initial.cardExpiryYear) {
      const yy = initial.cardExpiryYear.slice(-2);
      initial.cardExpiry = `${initial.cardExpiryMonth.padStart(2, "0")}/${yy}`;
    }
    return initial;
  });
  const [attachments, setAttachments] = useState<{ id: string; filename: string; mimeType: string; dataB64: string; loading: boolean }[]>([]);
  const [isUploading, setIsUploading] = useState(false);
  const [showGenerator, setShowGenerator] = useState(false);
  const [urls, setUrls] = useState<string[]>(() => {
    if (entry?.urls && entry.urls.length > 0) {
      return [...entry.urls];
    }
    return entry?.url ? [entry.url] : [""];
  });

  const handleUrlChange = (index: number, val: string) => {
    const nextUrls = [...urls];
    nextUrls[index] = val;
    setUrls(nextUrls);
  };

  const handleAddUrl = () => {
    setUrls([...urls, ""]);
  };

  const handleRemoveUrl = (index: number) => {
    const nextUrls = urls.filter((_, i) => i !== index);
    setUrls(nextUrls.length > 0 ? nextUrls : [""]);
  };

  const notesRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadedThisSessionRef = useRef<string[]>([]);

  const isNew = !entry?.id;
  const passwordStrength = draft.password ? evaluateMasterPassword(draft.password) : null;

  useEffect(() => {
    return () => {
      // Limpiar adjuntos subidos en esta sesión que nunca se confirmaron al guardar
      for (const id of uploadedThisSessionRef.current) {
        deleteAttachment(id).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (notesRef.current) {
      notesRef.current.style.height = "auto";
      notesRef.current.style.height = `${notesRef.current.scrollHeight}px`;
    }
  }, [draft.notes, draft.entryType]);

  useEffect(() => {
    if (autoOpenAttachment) {
      const timer = setTimeout(() => {
        if (fileInputRef.current) {
          fileInputRef.current.click();
        }
      }, 150);
      return () => clearTimeout(timer);
    }
  }, [autoOpenAttachment]);

  useEffect(() => {
    if (!entry || !entry.attachmentIds || entry.attachmentIds.length === 0 || !vaultKey) return;
    
    const loadAttachments = async () => {
      const initial = entry.attachmentIds!.map(id => ({
        id,
        filename: 'Descargando...',
        mimeType: '',
        dataB64: '',
        loading: true
      }));
      setAttachments(initial);

      for (const id of entry.attachmentIds!) {
        try {
          const { bytes, nonceB64 } = await downloadAttachment(id);
          const payload = await decryptAttachment(vaultKey, bytes, nonceB64);
          setAttachments(prev => prev.map(item => item.id === id ? {
            id,
            filename: payload.filename,
            mimeType: payload.mimeType,
            dataB64: payload.data,
            loading: false
          } : item));
        } catch (err) {
          console.error(`Error loading attachment ${id}:`, err);
          setAttachments(prev => prev.map(item => item.id === id ? {
            id,
            filename: 'Error al descargar',
            mimeType: '',
            dataB64: '',
            loading: false
          } : item));
        }
      }
    };

    void loadAttachments();
  }, [entry, vaultKey]);

  // 14.5MB raw => ~19.4MB tras codificación Base64 + AES-GCM (siempre bajo el límite de 20MB del servidor)
  const MAX_ATTACHMENT_BYTES = Math.floor(14.5 * 1024 * 1024);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !vaultKey) return;

    if (file.size > MAX_ATTACHMENT_BYTES) {
      toast.error(`El archivo supera el límite de 14,5 MB (20 MB cifrado).`);
      e.target.value = "";
      return;
    }
    
    setIsUploading(true);
    const loadingToast = toast.loading("Cifrando y subiendo archivo...");
    try {
      const { blob, nonceB64 } = await encryptAttachment(vaultKey, file);
      const id = await uploadAttachment(blob, nonceB64);
      uploadedThisSessionRef.current.push(id);
      
      const newAtt = {
        id,
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        dataB64: '',
        loading: true // to load its decrypted content locally
      };
      
      setAttachments(prev => [...prev, newAtt]);
      
      const nextIds = [...(draft.attachmentIds || []), id];
      const nextDraft = { ...draft, attachmentIds: nextIds };
      setDraft(nextDraft);
      
      // Cargar el archivo recién subido localmente para previsualización inmediata
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64data = (reader.result as string).split(',')[1] || '';
        setAttachments(prev => prev.map(item => item.id === id ? {
          ...item,
          dataB64: base64data,
          loading: false
        } : item));
      };
      reader.readAsDataURL(file);

      toast.dismiss(loadingToast);
      toast.success("Archivo subido y cifrado correctamente");
    } catch (err) {
      toast.dismiss(loadingToast);
      toast.error(err instanceof Error ? err.message : "Error al subir archivo");
    } finally {
      setIsUploading(false);
      e.target.value = "";
    }
  };

  const handleDownload = async (att: typeof attachments[0]) => {
    if (att.loading || !vaultKey) return;
    try {
      let dataBytes: Uint8Array;
      if (att.dataB64) {
        dataBytes = b64ToBytes(att.dataB64);
      } else {
        const loadingToast = toast.loading("Descargando y descifrando...");
        const { bytes, nonceB64 } = await downloadAttachment(att.id);
        const payload = await decryptAttachment(vaultKey, bytes, nonceB64);
        dataBytes = b64ToBytes(payload.data);
        toast.dismiss(loadingToast);
      }
      await saveOrDownloadFile(att.filename, dataBytes, att.mimeType);
    } catch (err) {
      toast.error("Error al descargar archivo");
    }
  };

  const [attachmentToDelete, setAttachmentToDelete] = useState<string | null>(null);

  const handleDeleteAttachmentClick = (id: string) => {
    setAttachmentToDelete(id);
  };

  const handleConfirmDeleteAttachment = async () => {
    if (!attachmentToDelete) return;
    const id = attachmentToDelete;
    const loadingToast = toast.loading("Eliminando archivo...");
    try {
      const nextIds = (draft.attachmentIds || []).filter(item => item !== id);
      const nextDraft = { ...draft, attachmentIds: nextIds };

      // Guardar la entrada actualizada ANTES de borrar el blob en el servidor para evitar referencias huérfanas si falla la red
      if (draft.id) {
        await onSave(nextDraft);
      }

      await deleteAttachment(id);
      setAttachments(prev => prev.filter(item => item.id !== id));
      setDraft(nextDraft);

      toast.dismiss(loadingToast);
      toast.success("Archivo adjunto eliminado");
    } catch (err) {
      toast.dismiss(loadingToast);
      toast.error(err instanceof Error ? err.message : "Error al eliminar archivo");
    } finally {
      setAttachmentToDelete(null);
    }
  };

  const handleGenerate = () => {
    const pwd = generatePassword(genOpts);
    setDraft((prev) => ({ ...prev, password: pwd }));
    toast.success("Contraseña aleatoria generada");
  };

  const detectCardBrand = (number: string) => {
    const clean = number.replace(/\D/g, "");
    if (clean.startsWith("4")) return "Visa";
    if (clean.startsWith("5")) return "Mastercard";
    if (clean.startsWith("3")) return "Amex";
    return "";
  };

  const formatCardNumber = (val: string) => {
    const clean = val.replace(/\D/g, "").substring(0, 16);
    if (clean.startsWith("3")) { // Amex
      const cleanAmex = clean.substring(0, 15);
      const part1 = cleanAmex.substring(0, 4);
      const part2 = cleanAmex.substring(4, 10);
      const part3 = cleanAmex.substring(10, 15);
      return [part1, part2, part3].filter(Boolean).join(" ");
    }
    const parts = [];
    for (let i = 0; i < clean.length; i += 4) {
      parts.push(clean.substring(i, i + 4));
    }
    return parts.join(" ");
  };

  const handleCardExpiryChange = (val: string) => {
    let clean = val.replace(/[^\d/]/g, "");
    if (clean.length === 2 && !clean.includes("/") && !draft.cardExpiry?.endsWith("/")) {
      clean = `${clean}/`;
    }
    clean = clean.substring(0, 5);
    const parts = clean.split("/");
    setDraft((prev) => ({
      ...prev,
      cardExpiry: clean,
      cardExpiryMonth: parts[0] || prev.cardExpiryMonth,
      cardExpiryYear: parts[1] ? (parts[1].length === 2 ? `20${parts[1]}` : parts[1]) : prev.cardExpiryYear,
    }));
  };

  const handleCardNumberChange = (val: string) => {
    const brand = detectCardBrand(val);
    setDraft({
      ...draft,
      cardNumber: formatCardNumber(val),
      cardBrand: brand || draft.cardBrand,
    });
  };

  const handleCopy = async () => {
    if (!draft.password) return;
    await copySecret(draft.password);
    setCopied(true);
    toast.success("Contraseña copiada", { description: "Se borrará del portapapeles en 30s." });
    setTimeout(() => setCopied(false), 1500);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!draft.title.trim()) {
      toast.error("El título es obligatorio");
      return;
    }
    const cleanUrls = urls.map(u => u.trim()).filter(u => u !== "");
    let finalExpiryMonth = draft.entryType === "card" ? draft.cardExpiryMonth : "";
    let finalExpiryYear = draft.entryType === "card" ? draft.cardExpiryYear : "";
    if (draft.entryType === "card" && draft.cardExpiry) {
      const match = draft.cardExpiry.match(/^(\d{1,2})(?:\s*\/\s*(\d{2,4}))?$/);
      if (match) {
        if (match[1]) finalExpiryMonth = match[1].padStart(2, "0");
        if (match[2]) finalExpiryYear = match[2].length === 2 ? `20${match[2]}` : match[2];
      }
    }
    setSaving(true);
    try {
      await onSave({
        ...draft,
        id: draft.id || crypto.randomUUID(),
        urls: cleanUrls,
        url: cleanUrls[0] || "",
        totpSecret: draft.totpSecret?.trim() || undefined,
        customFields: (draft.customFields ?? []).filter((cf) => cf.name.trim() || cf.value.trim()),
        cardExpiryMonth: finalExpiryMonth,
        cardExpiryYear: finalExpiryYear,
        idDocumentType: draft.entryType === "identity" ? (draft.idDocumentType || "DNI") : "",
      });
      uploadedThisSessionRef.current = [];
      onClose();
    } catch {
      // Error ya mostrado por onSave; mantener modal abierto para reintentar
    } finally {
      setSaving(false);
    }
  };

  const renderFolderSelector = () => (
    <Field
      label="Carpeta organizativa"
      helpTitle="Carpeta organizativa"
      helpDescription="📁 Organiza tus elementos en carpetas (estilo NordPass). Puedes elegir una carpeta existente o crear una nueva en línea."
      icon={Folder}
    >
      <div className="flex items-center gap-2">
        <select
          value={draft.folderId || ""}
          onChange={(e) => {
            if (e.target.value === "__new__") {
              setIsCreatingInlineFolder(true);
            } else {
              setDraft((prev) => ({ ...prev, folderId: e.target.value || null }));
            }
          }}
          className="flex-1 h-9 rounded-lg border border-border/60 bg-input/40 px-3 text-xs sm:text-sm text-foreground focus:border-primary/70 focus:outline-none cursor-pointer"
        >
          <option value="">Sin carpeta</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
          <option value="__new__">+ Nueva carpeta…</option>
        </select>
      </div>
      {isCreatingInlineFolder && (
        <div className="mt-2 flex items-center gap-2 animate-scale-in">
          <Input
            value={inlineFolderName}
            onChange={(e) => setInlineFolderName(e.target.value)}
            placeholder="Nombre de la nueva carpeta (1-100 caracteres)"
            className="h-8 text-xs bg-input/50"
            autoFocus
            maxLength={100}
            onKeyDown={async (e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const trimmed = inlineFolderName.trim();
                if (!trimmed) return;
                try {
                  if (onCreateFolder) {
                    const newF = await onCreateFolder(trimmed);
                    setDraft((prev) => ({ ...prev, folderId: newF.id }));
                  }
                  setIsCreatingInlineFolder(false);
                  setInlineFolderName("");
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Error al crear carpeta');
                }
              }
            }}
          />
          <button
            type="button"
            onClick={async () => {
              const trimmed = inlineFolderName.trim();
              if (!trimmed) return;
              try {
                if (onCreateFolder) {
                  const newF = await onCreateFolder(trimmed);
                  setDraft((prev) => ({ ...prev, folderId: newF.id }));
                }
                setIsCreatingInlineFolder(false);
                setInlineFolderName("");
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Error al crear carpeta');
              }
            }}
            className="h-8 px-2.5 rounded-lg bg-primary text-primary-foreground text-xs font-semibold shrink-0 cursor-pointer"
          >
            Crear
          </button>
          <button
            type="button"
            onClick={() => {
              setIsCreatingInlineFolder(false);
              setInlineFolderName("");
            }}
            className="h-8 px-2 rounded-lg text-xs text-muted-foreground hover:text-foreground shrink-0 cursor-pointer"
          >
            Cancelar
          </button>
        </div>
      )}
    </Field>
  );

  const renderCustomFieldsSection = () => {
    const fields = draft.customFields ?? [];
    return (
      <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2">
        <div className="flex items-center justify-between pb-1 border-b border-border/20">
          <span className="text-xs font-bold text-foreground/90 flex items-center gap-1.5">
            <Tag className="h-3.5 w-3.5 text-primary" />
            Campos personalizados ({fields.length})
          </span>
          <button
            type="button"
            onClick={() =>
              setDraft((prev) => ({
                ...prev,
                customFields: [...(prev.customFields ?? []), { name: "", value: "", hidden: false }],
              }))
            }
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:text-primary/80 cursor-pointer"
          >
            <Plus className="h-3 w-3" /> Añadir campo
          </button>
        </div>
        {fields.length > 0 && (
          <div className="space-y-1.5">
            {fields.map((cf, idx) => (
              <div key={idx} className="grid grid-cols-[1fr_1fr_auto_auto] gap-1.5 items-center">
                <Input
                  value={cf.name}
                  onChange={(e) => {
                    const next = [...fields];
                    next[idx] = { ...cf, name: e.target.value };
                    setDraft({ ...draft, customFields: next });
                  }}
                  placeholder="Nombre"
                  className="h-8 bg-input/40 border-border/60 text-xs rounded-lg"
                />
                <Input
                  type={cf.hidden ? "password" : "text"}
                  value={cf.value}
                  onChange={(e) => {
                    const next = [...fields];
                    next[idx] = { ...cf, value: e.target.value };
                    setDraft({ ...draft, customFields: next });
                  }}
                  placeholder="Valor"
                  className="h-8 bg-input/40 border-border/60 text-xs font-mono rounded-lg"
                />
                <button
                  type="button"
                  onClick={() => {
                    const next = [...fields];
                    next[idx] = { ...cf, hidden: !cf.hidden };
                    setDraft({ ...draft, customFields: next });
                  }}
                  title={cf.hidden ? "Mostrar como texto" : "Ocultar como secreto"}
                  className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent/50"
                >
                  {cf.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = fields.filter((_, i) => i !== idx);
                    setDraft({ ...draft, customFields: next });
                  }}
                  title="Eliminar campo"
                  className="h-8 w-8 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const renderAttachmentsSection = () => {
    return (
      <Field
        label="Archivos adjuntos"
        helpTitle="Archivos Adjuntos Cifrados"
        helpDescription="📎 Sube cualquier archivo adjunto de hasta 20MB. El archivo se encripta de forma local en tu navegador antes de enviarse al servidor."
      >
        <div className="space-y-2 rounded-lg border border-border/60 bg-background/50 p-3">
          {attachments.length > 0 && (
            <div className="space-y-1 max-h-32 overflow-y-auto pr-1">
              {attachments.map(att => (
                <div key={att.id} className="flex items-center justify-between gap-2 rounded bg-accent/40 p-2 text-xs">
                  <span className="flex items-center gap-1.5 truncate text-foreground/80 font-medium">
                    <Paperclip className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                    {att.filename}
                  </span>
                  <div className="flex items-center gap-1">
                    {att.loading ? (
                      <Loader2 className="h-3 w-3 animate-spin text-muted-foreground" />
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDownload(att)}
                          className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-accent"
                          title="Descargar"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteAttachmentClick(att.id)}
                          className="p-1 rounded text-muted-foreground hover:text-destructive hover:bg-accent"
                          title="Eliminar"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="flex items-center justify-between pt-1">
            <span className="text-[10px] text-muted-foreground">
              Máx: 20MB. Cifrado local.
            </span>
            <label className={`cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold text-primary hover:text-primary/80 transition-colors ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}>
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={handleUpload}
                disabled={isUploading || !vaultKey}
              />
              <Paperclip className="h-3.5 w-3.5" />
              Subir archivo
            </label>
          </div>
        </div>
      </Field>
    );
  };


  return (
    <DialogContent className="max-h-[92dvh] w-[calc(100vw-1.25rem)] max-w-full sm:max-w-2xl md:max-w-4xl lg:max-w-5xl p-3 sm:p-4 md:p-5 overflow-x-hidden overflow-y-auto bg-card dialog-glass rounded-2xl animate-detail-slide-in">
      <DialogHeader className="space-y-1 px-0.5 sm:px-1 border-b border-border/40 pb-2 sm:pb-2.5">
        <div className="flex items-center justify-between pr-8">
          <DialogTitle className="text-base sm:text-lg font-bold gradient-text flex items-center gap-2">
            {isNew ? "Nueva entrada" : "Editar entrada"}
          </DialogTitle>
          <span className="text-[10px] sm:text-xs font-semibold px-2.5 py-0.5 rounded-full bg-primary/10 text-primary border border-primary/20 capitalize">
            {draft.entryType === "login"
              ? "Login"
              : draft.entryType === "note"
              ? "Nota"
              : draft.entryType === "card"
              ? "Tarjeta"
              : draft.entryType === "identity"
              ? "Identidad"
              : draft.entryType === "contact"
              ? "Contacto"
              : "Wifi"}
          </span>
        </div>
        <DialogDescription className="text-[11px] text-muted-foreground/80">
          Cifrado seguro de extremo a extremo (E2EE) con AES-256-GCM local en tu dispositivo.
        </DialogDescription>
      </DialogHeader>

      <form onSubmit={handleSave} className="space-y-3 px-0.5 sm:px-1 pt-2.5 sm:pt-3 pb-1">
        {isNew && (
          <div className="p-1 bg-background/60 rounded-xl border border-border/60 mb-1.5 sm:mb-2">
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1">
              {(["login", "note", "card", "identity", "contact", "wifi"] as const).map((type) => {
                const isActive = draft.entryType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => {
                      setDraft((prev) => ({
                        ...emptyEntry(type),
                        entryType: type,
                        title: prev.title,
                        notes: prev.notes,
                        category: prev.category,
                        folderId: prev.folderId,
                        customFields: prev.customFields,
                        attachmentIds: prev.attachmentIds,
                      }));
                    }}
                    className={`flex items-center justify-center gap-1.5 py-1.5 px-2 rounded-lg text-xs font-medium transition-all duration-200 cursor-pointer ${
                      isActive
                        ? "bg-primary text-primary-foreground font-semibold shadow-sm scale-[1.02]"
                        : "text-muted-foreground hover:text-foreground hover:bg-accent/40"
                    }`}
                  >
                    {type === "login" && <CustomPasswordIcon className="h-3.5 w-3.5 shrink-0" />}
                    {type === "note" && <CustomNoteIcon className="h-3.5 w-3.5 shrink-0" />}
                    {type === "card" && <CustomCardIcon className="h-3.5 w-3.5 shrink-0" />}
                    {type === "identity" && <CustomIdentityIcon className="h-3.5 w-3.5 shrink-0" />}
                    {type === "contact" && <CustomContactIcon className="h-3.5 w-3.5 shrink-0" />}
                    {type === "wifi" && <Wifi className="h-3.5 w-3.5 shrink-0" />}
                    <span className="truncate text-[11px] sm:text-xs">
                      {type === "login" && "Login"}
                      {type === "note" && "Nota"}
                      {type === "card" && "Tarjeta"}
                      {type === "identity" && "Identidad"}
                      {type === "contact" && "Contacto"}
                      {type === "wifi" && "Wifi"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* SECURE NOTE: Compact and clean full-width layout */}
        {draft.entryType === "note" ? (
          <div key="note-type" className="space-y-2.5 animate-detail-slide-in">
            <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
              <Field
                label="Título de la nota *"
                helpTitle="Título de la nota"
                helpDescription="🏷️ Asigna un nombre descriptivo para identificar esta nota en tu lista."
                icon={Tag}
              >
                <Input
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="Ej. Nota Secreta, Códigos de recuperación, Ideas..."
                  autoFocus
                  required
                  className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                />
              </Field>

              <Field
                label="Contenido de la nota segura"
                helpTitle="Nota segura"
                helpDescription="📝 Espacio amplio para apuntar tus notas privadas. Todo el texto se cifra localmente."
                icon={FileText}
              >
                <Textarea
                  ref={notesRef}
                  value={draft.notes}
                  onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                  placeholder="Escribe tus notas privadas aquí..."
                  className="bg-input/40 border-border/60 focus:border-primary/70 rounded-xl h-[170px] sm:h-[190px] max-h-[260px] font-sans leading-relaxed text-xs sm:text-sm p-3 w-full"
                />
              </Field>
            </div>

            {renderFolderSelector()}
            {renderAttachmentsSection()}
          </div>
        ) : (
          /* BALANCED 2-COLUMN GRID (COMPACT SINGLE-SCREEN IN DESKTOP) */
          <div key={draft.entryType} className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4 animate-detail-slide-in">
            
            {/* ── TYPE: LOGIN ── */}
            {draft.entryType === "login" && (
              <>
                {/* Columna Izquierda: Credenciales */}
                <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 pb-1.5 border-b border-border/20">
                    <KeyRound className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-xs font-bold text-foreground/90">Credenciales de acceso</h3>
                  </div>

                  <Field
                    label="Título del elemento *"
                    helpTitle="Título"
                    helpDescription="🏷️ Nombre del servicio o aplicación (ej. Google, Amazon, Banco)."
                    icon={Tag}
                  >
                    <Input
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      placeholder="Ej. Google, Netflix, Amazon..."
                      autoFocus
                      required
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <Field
                    label="Correo electrónico o usuario"
                    helpTitle="Usuario"
                    helpDescription="👤 El nombre de usuario o email con el que inicias sesión."
                    icon={User}
                  >
                    <Input
                      value={draft.username}
                      onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                      placeholder="ejemplo@dominio.com"
                      autoComplete="off"
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <Field
                    label="Contraseña"
                    helpTitle="Contraseña cifrada"
                    helpDescription="🔑 Contraseña de acceso al servicio."
                    icon={Lock}
                  >
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={draft.password}
                        onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                        placeholder="••••••••"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 pr-20 font-mono tracking-wider rounded-lg text-xs sm:text-sm"
                        autoComplete="off"
                      />
                      <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
                        <IconBtn label={showPassword ? "Ocultar" : "Mostrar"} onClick={() => setShowPassword((s) => !s)}>
                          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </IconBtn>
                        <IconBtn label="Copiar" onClick={() => void handleCopy()}>
                          {copied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
                        </IconBtn>
                      </div>
                    </div>

                    {passwordStrength && (
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1.5 flex-1 bg-background/70 rounded-full overflow-hidden border border-border/30">
                          <div
                            className="h-full transition-all duration-300 rounded-full"
                            style={{
                              width: `${Math.min(100, Math.max(15, (passwordStrength.score / 4) * 100))}%`,
                              background:
                                passwordStrength.level === 'strong'
                                  ? 'oklch(0.78 0.20 145)'
                                  : passwordStrength.level === 'good'
                                    ? 'oklch(0.75 0.18 200)'
                                    : passwordStrength.level === 'fair'
                                      ? 'oklch(0.78 0.20 55)'
                                      : 'oklch(0.60 0.24 25)',
                            }}
                          />
                        </div>
                        <span className={`text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded ${
                          passwordStrength.level === 'strong'
                            ? 'text-emerald-400 bg-emerald-500/10'
                            : passwordStrength.level === 'good'
                              ? 'text-primary bg-primary/10'
                              : passwordStrength.level === 'fair'
                                ? 'text-amber-400 bg-amber-500/10'
                                : 'text-destructive bg-destructive/10'
                        }`}>
                          {passwordStrength.label}
                        </span>
                      </div>
                    )}

                    <div className="mt-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full h-8 text-[11px] rounded-lg font-medium border-border/60 hover:bg-accent/50 py-1"
                        onClick={() => setShowGenerator(!showGenerator)}
                      >
                        <RefreshCw className="h-3 w-3 mr-1.5" />
                        {showGenerator ? "Ocultar generador" : "Generador de contraseñas"}
                      </Button>
                    </div>

                    {showGenerator && (
                      <PasswordGeneratorSubpanel
                        genOpts={genOpts}
                        setGenOpts={setGenOpts}
                        onApply={(pwd) => {
                          setDraft((prev) => ({ ...prev, password: pwd }));
                          toast.success("Contraseña aleatoria generada");
                        }}
                      />
                    )}
                  </Field>

                  <Field label="Clave TOTP / 2FA (opcional)" icon={Shield}>
                    <div className="relative">
                      <Input
                        type={showTotpSecret ? "text" : "password"}
                        value={draft.totpSecret ?? ""}
                        onChange={(e) => setDraft({ ...draft, totpSecret: e.target.value })}
                        placeholder="Secreto Base32 o otpauth://totp/..."
                        autoComplete="off"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 pr-10 font-mono rounded-lg text-xs"
                      />
                      <div className="absolute inset-y-0 right-1 flex items-center">
                        <IconBtn label={showTotpSecret ? "Ocultar" : "Mostrar"} onClick={() => setShowTotpSecret((s) => !s)}>
                          {showTotpSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </IconBtn>
                      </div>
                    </div>
                  </Field>
                </div>

                {/* Columna Derecha: Sitios Web + Notas + Adjuntos */}
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between pb-1.5 border-b border-border/20">
                      <div className="flex items-center gap-1.5">
                        <Globe className="h-3.5 w-3.5 text-primary" />
                        <span className="text-xs font-bold text-foreground/90">Dirección Web (URL)</span>
                      </div>
                      <HelpButton
                        title="Sitios Web"
                        description="🌐 Agrega las direcciones de los sitios web correspondientes a esta cuenta para autocompletado y acceso rápido."
                      />
                    </div>
                    <div className="space-y-1.5">
                      {urls.map((u, index) => (
                        <div key={index} className="flex gap-1.5 items-center">
                          <Input
                            type="text"
                            value={u}
                            onChange={(e) => handleUrlChange(index, e.target.value)}
                            placeholder="https://ejemplo.com"
                            className="h-8.5 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                          />
                          {urls.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveUrl(index)}
                              className="h-8.5 w-8.5 flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 rounded-lg transition-colors shrink-0"
                              title="Eliminar sitio web"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={handleAddUrl}
                        className="w-full h-8 border border-dashed border-border/80 rounded-lg bg-background/20 hover:bg-background/40 hover:border-primary/50 text-foreground/80 flex items-center justify-center gap-1.5 transition-all text-[11px] font-semibold"
                      >
                        + Añadir otro sitio web
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2">
                    <div className="flex items-center justify-between pb-1 border-b border-border/20">
                      <span className="text-xs font-bold text-foreground/90 flex items-center gap-1.5">
                        <FileText className="h-3.5 w-3.5 text-primary" />
                        Notas adicionales
                      </span>
                    </div>
                    <Textarea
                      ref={notesRef}
                      value={draft.notes}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      placeholder="Notas privadas sobre esta cuenta..."
                      className="resize-none bg-input/40 border-border/60 focus:border-primary/70 rounded-lg h-[68px] min-h-[50px] max-h-[120px] text-xs leading-relaxed"
                    />
                  </div>

                  {renderFolderSelector()}
            {renderAttachmentsSection()}
                </div>
              </>
            )}

            {/* ── TYPE: CARD ── */}
            {draft.entryType === "card" && (
              <>
                {/* Columna Izquierda: Identificación de la Tarjeta */}
                <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                    <CreditCard className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-xs font-bold text-foreground/90">Datos de la tarjeta</h3>
                  </div>

                  <Field label="Título de la tarjeta *" icon={Tag}>
                    <Input
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      placeholder="Ej. Mi Tarjeta Santander, Débito..."
                      autoFocus
                      required
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <Field label="Nombre del titular" icon={User}>
                    <Input
                      value={draft.cardholderName}
                      onChange={(e) => setDraft({ ...draft, cardholderName: e.target.value })}
                      placeholder="Juan Pérez"
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <Field label="Número de tarjeta *" icon={CreditCard}>
                    <div className="relative">
                      <Input
                        value={draft.cardNumber}
                        onChange={(e) => handleCardNumberChange(e.target.value)}
                        placeholder="0000 0000 0000 0000"
                        required
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 font-mono tracking-wider pr-9 rounded-lg text-xs sm:text-sm"
                      />
                      <div className="absolute inset-y-0 right-1 flex items-center">
                        <IconBtn
                          label="Copiar"
                          onClick={async () => {
                            if (!draft.cardNumber) return;
                            await copySecret(draft.cardNumber.replace(/\s/g, ""));
                            toast.success("Número de tarjeta copiado");
                          }}
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </IconBtn>
                      </div>
                    </div>
                  </Field>

                  <Field label="Marca de la tarjeta" icon={Shield}>
                    <Input
                      value={draft.cardBrand}
                      onChange={(e) => setDraft({ ...draft, cardBrand: e.target.value })}
                      placeholder="Visa / Mastercard / Amex"
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>
                </div>

                {/* Columna Derecha: Seguridad, Código Postal y Notas */}
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                      <Lock className="h-3.5 w-3.5 text-primary" />
                      <h3 className="text-xs font-bold text-foreground/90">Seguridad y Facturación</h3>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <Field label="Caducidad" icon={Calendar}>
                        <Input
                          value={draft.cardExpiry}
                          onChange={(e) => handleCardExpiryChange(e.target.value)}
                          placeholder="MM/AA"
                          className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg font-mono text-center text-xs"
                        />
                      </Field>

                      <Field label="CVV" icon={Lock}>
                        <div className="relative">
                          <Input
                            type={showCvv ? "text" : "password"}
                            value={draft.cardCvv}
                            onChange={(e) => setDraft({ ...draft, cardCvv: e.target.value.replace(/\D/g, "").substring(0, 4) })}
                            placeholder="123"
                            className="h-9 bg-input/40 border-border/60 focus:border-primary/70 pr-8 font-mono text-center rounded-lg text-xs"
                          />
                          <div className="absolute inset-y-0 right-0.5 flex items-center">
                            <IconBtn label={showCvv ? "Ocultar" : "Mostrar"} onClick={() => setShowCvv((s) => !s)}>
                              {showCvv ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                            </IconBtn>
                          </div>
                        </div>
                      </Field>

                      <Field label="PIN" icon={KeyRound}>
                        <div className="relative">
                          <Input
                            type={showPin ? "text" : "password"}
                            value={draft.cardPin}
                            onChange={(e) => setDraft({ ...draft, cardPin: e.target.value.replace(/\D/g, "").substring(0, 8) })}
                            placeholder="1234"
                            className="h-9 bg-input/40 border-border/60 focus:border-primary/70 pr-8 font-mono text-center rounded-lg text-xs"
                          />
                          <div className="absolute inset-y-0 right-0.5 flex items-center">
                            <IconBtn label={showPin ? "Ocultar" : "Mostrar"} onClick={() => setShowPin((s) => !s)}>
                              {showPin ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                            </IconBtn>
                          </div>
                        </div>
                      </Field>
                    </div>

                    <Field label="Código postal de facturación" icon={MapPin}>
                      <Input
                        value={draft.cardZipCode}
                        onChange={(e) => setDraft({ ...draft, cardZipCode: e.target.value })}
                        placeholder="28001"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-center text-xs sm:text-sm"
                      />
                    </Field>

                    <Field label="Notas adicionales" icon={FileText}>
                      <Textarea
                        value={draft.notes}
                        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                        placeholder="Notas privadas sobre esta tarjeta (límite, banco, etc.)..."
                        className="resize-none bg-input/40 border-border/60 focus:border-primary/70 rounded-lg h-[64px] min-h-[45px] text-xs leading-relaxed"
                      />
                    </Field>
                  </div>

                  {renderFolderSelector()}
            {renderAttachmentsSection()}
                </div>
              </>
            )}

            {/* ── TYPE: IDENTITY ── */}
            {draft.entryType === "identity" && (
              <>
                {/* Columna Izquierda: Documento */}
                <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                    <User className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-xs font-bold text-foreground/90">Datos del documento</h3>
                  </div>

                  <Field label="Título de la identidad *" icon={Tag}>
                    <Input
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      placeholder="Ej. Mi DNI, Pasaporte..."
                      autoFocus
                      required
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <Field label="Nombre completo" icon={User}>
                    <Input
                      value={draft.fullName}
                      onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                      placeholder="Juan Pérez Gómez"
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Tipo de documento">
                      <select
                        value={draft.idDocumentType}
                        onChange={(e) => setDraft({ ...draft, idDocumentType: e.target.value })}
                        className="select-premium h-9 w-full rounded-lg text-xs"
                      >
                        {["DNI", "NIE", "Pasaporte", "Licencia", "Otro"].map((t) => (
                          <option key={t} value={t} className="bg-card">{t}</option>
                        ))}
                      </select>
                    </Field>

                    <Field label="Número documento" icon={Hash}>
                      <Input
                        value={draft.idDocumentNumber}
                        onChange={(e) => setDraft({ ...draft, idDocumentNumber: e.target.value })}
                        placeholder="12345678Z"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 font-mono uppercase rounded-lg text-xs"
                      />
                    </Field>
                  </div>
                </div>

                {/* Columna Derecha: Datos Personales, Domicilio y Notas */}
                <div className="space-y-2.5">
                <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                    <MapPin className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-xs font-bold text-foreground/90">Detalles personales y dirección</h3>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Fecha de nacimiento" icon={Calendar}>
                      <Input
                        type="date"
                        value={draft.dateOfBirth}
                        onChange={(e) => setDraft({ ...draft, dateOfBirth: e.target.value })}
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 text-xs rounded-lg"
                      />
                    </Field>

                    <Field label="Nacionalidad" icon={Globe}>
                      <Input
                        value={draft.nationality}
                        onChange={(e) => setDraft({ ...draft, nationality: e.target.value })}
                        placeholder="Española"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Field label="Teléfono de contacto" icon={Phone}>
                      <Input
                        value={draft.phone}
                        onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                        placeholder="+34 600 000 000"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>

                    <Field label="Dirección postal" icon={MapPin}>
                      <Input
                        value={draft.address}
                        onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                        placeholder="Gran Vía 42, 4ºA"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>
                  </div>

                  <Field label="Notas adicionales" icon={FileText}>
                    <Textarea
                      value={draft.notes}
                      onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                      placeholder="Notas sobre este documento (fecha de renovación, lugar de expedición, etc.)..."
                      className="resize-none bg-input/40 border-border/60 focus:border-primary/70 rounded-lg h-[64px] min-h-[45px] text-xs leading-relaxed"
                    />
                  </Field>
                </div>
                {renderFolderSelector()}
                {renderAttachmentsSection()}
                </div>
              </>
            )}

            {/* ── TYPE: CONTACT ── */}
            {draft.entryType === "contact" && (
              <>
                {/* Columna Izquierda: Información de Contacto */}
                <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                    <Users className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-xs font-bold text-foreground/90">Datos de contacto</h3>
                  </div>

                  <Field label="Título / Apodo *" icon={Tag}>
                    <Input
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      placeholder="Ej. Juan Trabajo, Dra. Gómez..."
                      autoFocus
                      required
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <Field label="Nombre completo *" icon={User}>
                    <Input
                      value={draft.fullName}
                      onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                      placeholder="Juan Pérez"
                      required
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <div className="grid grid-cols-2 gap-2">
                    <Field label="Correo electrónico" icon={Mail}>
                      <Input
                        value={draft.username}
                        onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                        placeholder="juan@dominio.com"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>

                    <Field label="Teléfono" icon={Phone}>
                      <Input
                        value={draft.phone}
                        onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                        placeholder="+34 600 000 000"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>
                  </div>
                </div>

                {/* Columna Derecha: Dirección Postal y Notas */}
                <div className="space-y-2.5">
                <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                    <MapPin className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-xs font-bold text-foreground/90">Dirección y notas</h3>
                  </div>

                  <Field label="Dirección postal" icon={MapPin}>
                    <Input
                      value={draft.address1}
                      onChange={(e) => setDraft({ ...draft, address1: e.target.value })}
                      placeholder="Calle, número, piso o puerta"
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                    />
                  </Field>

                  <div className="grid grid-cols-3 gap-2">
                    <Field label="Ciudad">
                      <Input
                        value={draft.city}
                        onChange={(e) => setDraft({ ...draft, city: e.target.value })}
                        placeholder="Ciudad"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>

                    <Field label="Provincia">
                      <Input
                        value={draft.stateProvince}
                        onChange={(e) => setDraft({ ...draft, stateProvince: e.target.value })}
                        placeholder="Provincia"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>

                    <Field label="C. Postal">
                      <Input
                        value={draft.zipCode}
                        onChange={(e) => setDraft({ ...draft, zipCode: e.target.value })}
                        placeholder="28001"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <Field label="País / Región" icon={Globe}>
                      <Input
                        value={draft.countryRegion}
                        onChange={(e) => setDraft({ ...draft, countryRegion: e.target.value })}
                        placeholder="España"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>

                    <Field label="Notas" icon={FileText}>
                      <Input
                        value={draft.notes}
                        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                        placeholder="Notas privadas..."
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs"
                      />
                    </Field>
                  </div>
                </div>
                {renderFolderSelector()}
                {renderAttachmentsSection()}
                </div>
              </>
            )}

            {/* ── TYPE: WIFI ── */}
            {draft.entryType === "wifi" && (
              <>
                {/* Columna Izquierda: Red y Clave */}
                <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                  <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                    <Wifi className="h-3.5 w-3.5 text-primary" />
                    <h3 className="text-xs font-bold text-foreground/90">Acceso a la Red Wifi</h3>
                  </div>

                  <Field label="Nombre de la Wifi (SSID) *" icon={Wifi}>
                    <Input
                      value={draft.title}
                      onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                      placeholder="Ej. Mi Red Fibra 5G, Oficina-Invitados..."
                      autoFocus
                      required
                      className="h-9 bg-input/40 border-border/60 focus:border-primary/70 rounded-lg text-xs sm:text-sm"
                    />
                  </Field>

                  <Field label="Contraseña Wifi" icon={Lock}>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={draft.password}
                        onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                        placeholder="••••••••"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 pr-20 font-mono tracking-wider rounded-lg text-xs sm:text-sm"
                        autoComplete="off"
                      />
                      <div className="absolute inset-y-0 right-1 flex items-center gap-0.5">
                        <IconBtn label={showPassword ? "Ocultar" : "Mostrar"} onClick={() => setShowPassword((s) => !s)}>
                          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </IconBtn>
                        <IconBtn label="Copiar" onClick={() => void handleCopy()}>
                          {copied ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
                        </IconBtn>
                      </div>
                    </div>

                    <div className="mt-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full h-8 text-[11px] rounded-lg font-medium border-border/60 hover:bg-accent/50 py-1"
                        onClick={() => setShowGenerator(!showGenerator)}
                      >
                        <RefreshCw className="h-3 w-3 mr-1.5" />
                        {showGenerator ? "Ocultar generador" : "Generador de contraseñas"}
                      </Button>
                    </div>

                    {showGenerator && (
                      <PasswordGeneratorSubpanel
                        genOpts={genOpts}
                        setGenOpts={setGenOpts}
                        onApply={(pwd) => {
                          setDraft((prev) => ({ ...prev, password: pwd }));
                          toast.success("Contraseña aleatoria generada");
                        }}
                      />
                    )}
                  </Field>

                  <Field label="Clave TOTP / 2FA (opcional)" icon={Shield}>
                    <div className="relative">
                      <Input
                        type={showTotpSecret ? "text" : "password"}
                        value={draft.totpSecret ?? ""}
                        onChange={(e) => setDraft({ ...draft, totpSecret: e.target.value })}
                        placeholder="Secreto Base32 o otpauth://totp/..."
                        autoComplete="off"
                        className="h-9 bg-input/40 border-border/60 focus:border-primary/70 pr-10 font-mono rounded-lg text-xs"
                      />
                      <div className="absolute inset-y-0 right-1 flex items-center">
                        <IconBtn label={showTotpSecret ? "Ocultar" : "Mostrar"} onClick={() => setShowTotpSecret((s) => !s)}>
                          {showTotpSecret ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </IconBtn>
                      </div>
                    </div>
                  </Field>
                </div>

                {/* Columna Derecha: Configuración y Notas del Router */}
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-border/40 bg-background/40 p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex items-center gap-1.5 pb-1.5 border-b border-border/20">
                      <FileText className="h-3.5 w-3.5 text-primary" />
                      <h3 className="text-xs font-bold text-foreground/90">Notas y configuración de red</h3>
                    </div>

                    <Field label="Notas privadas de la red" icon={FileText}>
                      <Textarea
                        value={draft.notes}
                        onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
                        placeholder="Ej. IP del router (192.168.1.1), usuario del técnico, contraseña de panel de control..."
                        className="resize-none bg-input/40 border-border/60 focus:border-primary/70 rounded-lg h-[110px] min-h-[80px] max-h-[160px] text-xs leading-relaxed"
                      />
                    </Field>
                  </div>

                  {renderFolderSelector()}
            {renderAttachmentsSection()}
                </div>
              </>
            )}

          </div>
        )}

        {renderCustomFieldsSection()}

        {/* Footer controls: Compact and directly accessible */}
        <div className="flex items-center justify-between gap-2 pt-2.5 sm:pt-3 border-t border-border/40">
          {!isNew && onDelete ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                onDelete(draft.id);
                onClose();
              }}
              className="h-8.5 sm:h-9 text-destructive hover:bg-destructive/10 hover:text-destructive rounded-lg text-xs px-3"
            >
              <Trash2 className="h-3.5 w-3.5 mr-1.5" />
              Eliminar
            </Button>
          ) : (
            <span />
          )}
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              onClick={async () => {
                for (const id of uploadedThisSessionRef.current) {
                  try { await deleteAttachment(id); } catch { /* best effort */ }
                }
                uploadedThisSessionRef.current = [];
                onClose();
              }}
              className="h-8.5 sm:h-9 rounded-lg text-xs px-3.5"
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={saving} className="h-8.5 sm:h-9 rounded-lg px-5 text-xs font-semibold shadow-md btn-primary-gradient">
              {saving ? <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />Guardando...</> : "Guardar"}
            </Button>
          </div>
        </div>
      </form>

      {/* Attachment Delete Confirmation Dialog */}
      <AlertDialog open={!!attachmentToDelete} onOpenChange={(o) => !o && setAttachmentToDelete(null)}>
        <AlertDialogContent className="dialog-glass border border-border/40 text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-400 font-bold">¿Eliminar archivo adjunto?</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground text-xs leading-relaxed">
              ¿Seguro que deseas eliminar este archivo adjunto? Esta acción no se puede deshacer y el archivo se borrará permanentemente del servidor.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-lg">Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleConfirmDeleteAttachment} className="bg-destructive hover:bg-destructive/90 text-destructive-foreground rounded-lg">
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DialogContent>
  );
}

function PasswordGeneratorSubpanel({
  genOpts,
  setGenOpts,
  onApply,
}: {
  genOpts: GeneratorOptions;
  setGenOpts: React.Dispatch<React.SetStateAction<GeneratorOptions>>;
  onApply: (pwd: string) => void;
}) {
  const handleGenerateClick = () => {
    const pwd = generatePassword(genOpts);
    onApply(pwd);
  };

  return (
    <div className="mt-2.5 p-3 rounded-xl border border-primary/20 bg-primary/5 space-y-3 animate-scale-in">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-foreground/85">
          Longitud ({genOpts.length})
        </span>
        <input
          type="range"
          min={4}
          max={64}
          value={genOpts.length}
          onChange={(e) => {
            const len = Number(e.target.value);
            setGenOpts((prev) => ({ ...prev, length: len }));
          }}
          className="h-2 flex-1 cursor-pointer accent-primary rounded-lg bg-background/70"
        />
        <span className="w-7 text-right font-mono text-xs font-bold text-primary">
          {genOpts.length}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        {(
          [
            ["uppercase", "Mayúsculas (A-Z)"],
            ["lowercase", "Minúsculas (a-z)"],
            ["numbers", "Números (0-9)"],
            ["symbols", "Símbolos (!@#$)"],
          ] as const
        ).map(([key, label]) => (
          <label
            key={key}
            className="flex items-center gap-2 p-1.5 rounded-md hover:bg-background/40 cursor-pointer text-muted-foreground hover:text-foreground transition-colors"
          >
            <input
              type="checkbox"
              checked={genOpts[key]}
              onChange={(e) => {
                const next = { ...genOpts, [key]: e.target.checked };
                setGenOpts(next);
              }}
              className="h-4 w-4 rounded border-border bg-input/40 accent-primary cursor-pointer"
            />
            <span className="text-[11px] sm:text-xs">{label}</span>
          </label>
        ))}
      </div>

      <Button
        type="button"
        size="sm"
        className="w-full text-xs h-9 rounded-lg font-medium shadow-sm"
        onClick={handleGenerateClick}
      >
        <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
        Generar y aplicar contraseña
      </Button>
    </div>
  );
}

function Field({
  label,
  helpTitle,
  helpDescription,
  children,
  icon: Icon,
}: {
  label: string;
  helpTitle?: string;
  helpDescription?: string;
  children: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <Label className="text-[11px] sm:text-xs font-semibold text-foreground/85 tracking-normal select-none flex items-center gap-1.5">
          {Icon && <Icon className="h-3.5 w-3.5 text-primary/70 shrink-0" />}
          <span>{label}</span>
        </Label>
        {helpTitle && helpDescription && (
          <HelpButton title={helpTitle} description={helpDescription} />
        )}
      </div>
      {children}
    </div>
  );
}

function IconBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none cursor-pointer active:scale-95"
    >
      {children}
    </button>
  );
}
