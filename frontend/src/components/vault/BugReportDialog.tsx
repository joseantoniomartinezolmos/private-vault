import * as React from "react";
import { useState, useRef } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { AlertTriangle, Upload, X, Image, Loader2, ZoomIn } from "lucide-react";
import { submitBugReport, type BugReportAttachment } from "@/lib/api";
import { toast } from "sonner";

interface BugReportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BugReportDialog({ open, onOpenChange }: BugReportDialogProps) {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [attachments, setAttachments] = useState<BugReportAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<{ src: string; alt: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ALLOWED_MIMES = new Set(["image/png", "image/jpeg", "image/webp"]);
  const MAX_REPORT_IMAGE_BYTES = 1_450_000; // <= 2.1MB base64 backend cap
  const MAX_REPORT_IMAGES = 3;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;

    const remainingSlots = MAX_REPORT_IMAGES - attachments.length;
    if (remainingSlots <= 0) {
      toast.error(`Solo se permiten hasta ${MAX_REPORT_IMAGES} imágenes por reporte.`);
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    Array.from(files).slice(0, remainingSlots).forEach((file) => {
      if (!ALLOWED_MIMES.has(file.type)) {
        toast.error(`"${file.name}" debe ser PNG, JPEG o WebP.`);
        return;
      }
      if (file.size > MAX_REPORT_IMAGE_BYTES) {
        toast.error(`"${file.name}" supera el límite de 1,4 MB por imagen.`);
        return;
      }

      const reader = new FileReader();
      reader.onload = (evt) => {
        const dataUrl = evt.target?.result as string;
        setAttachments((prev) =>
          prev.length >= MAX_REPORT_IMAGES
            ? prev
            : [
                ...prev,
                {
                  filename: file.name,
                  mime_type: file.type,
                  data_b64: dataUrl,
                },
              ]
        );
      };
      reader.readAsDataURL(file);
    });

    // Reset input
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3 || description.trim().length < 5) {
      toast.error("Introduce un título (mín. 3 caracteres) y una descripción (mín. 5 caracteres).");
      return;
    }

    setSubmitting(true);
    try {
      await submitBugReport(title.trim(), description.trim(), attachments);
      toast.success("Error reportado correctamente", {
        description: "El administrador revisará el reporte y sus capturas.",
      });
      setTitle("");
      setDescription("");
      setAttachments([]);
      onOpenChange(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error al enviar el reporte");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl w-[calc(100vw-2rem)] max-h-[calc(100vh-4rem)] bg-card dialog-glass border border-border/60 rounded-xl p-0 overflow-hidden flex flex-col shadow-2xl animate-scale-in text-left">
        {/* Header */}
        <div className="px-8 py-6 border-b border-border/40 shrink-0">
          <div className="flex items-center gap-2 text-amber-500">
            <AlertTriangle className="h-5 w-5" />
            <DialogTitle className="text-lg font-bold text-foreground">Reportar un Error técnico</DialogTitle>
          </div>
          <DialogDescription className="text-xs text-muted-foreground mt-1">
            Describe detalladamente el problema y adjunta capturas si es necesario. Llegará directamente al administrador.
          </DialogDescription>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-8 space-y-6">
          <div className="space-y-2">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Título del Error</label>
            <input
              type="text"
              required
              placeholder="Ej: Fallo en la importación de LastPass"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full rounded-xl border border-border/50 bg-background/50 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:ring-2 focus:ring-primary/50"
            />
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Descripción del Problema</label>
            <textarea
              required
              rows={10}
              placeholder="Explica qué estabas haciendo, qué ha fallado y cuáles son los pasos exactos para reproducir el error...&#10;&#10;Cuanto más detalle incluyas, más fácil será diagnosticar y solucionar el problema."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full rounded-xl border border-border/50 bg-background/50 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground/40 focus:outline-none focus:ring-2 focus:ring-primary/50 resize-y min-h-[180px]"
            />
          </div>

          {/* Attachments Section */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-muted-foreground uppercase tracking-wider block">
              Capturas de pantalla o imágenes adjuntas
            </label>
            
            <div className="flex items-center gap-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 text-xs rounded-lg flex items-center gap-1.5 border-dashed border-primary/30 hover:border-primary/60 text-primary font-semibold hover:bg-primary/5"
              >
                <Upload className="h-4 w-4" />
                Adjuntar imágenes
              </Button>
              <span className="text-[10px] text-muted-foreground/75">
                (Máximo 3 imágenes PNG, JPEG o WebP de hasta 1,4 MB cada una)
              </span>
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                ref={fileInputRef}
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {/* Thumbnail list */}
            {attachments.length > 0 && (
              <div className="grid grid-cols-4 gap-3 pt-2">
                {attachments.map((attach, idx) => (
                  <div
                    key={idx}
                    className="relative group aspect-video rounded-lg border border-border/60 overflow-hidden bg-background"
                  >
                    <img
                      src={attach.data_b64}
                      alt={attach.filename}
                      className="h-full w-full object-cover cursor-pointer"
                      onClick={() => setLightboxImage({ src: attach.data_b64, alt: attach.filename })}
                    />
                    <div className="absolute inset-0 bg-black/45 opacity-100 md:opacity-0 md:group-hover:opacity-100 transition-opacity flex items-center justify-center gap-3">
                      <button
                        type="button"
                        onClick={() => setLightboxImage({ src: attach.data_b64, alt: attach.filename })}
                        className="p-1.5 rounded-full bg-primary text-primary-foreground hover:scale-110 transition-transform"
                        title="Ver en grande"
                      >
                        <ZoomIn className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeAttachment(idx)}
                        className="p-1.5 rounded-full bg-destructive text-destructive-foreground hover:scale-110 transition-transform"
                        title="Eliminar"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <span className="absolute bottom-1 left-1 right-1 truncate text-[9px] bg-black/60 px-1 py-0.5 rounded text-white font-mono text-center pointer-events-none">
                      {attach.filename}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>

        {/* Footer */}
        <div className="px-8 py-5 border-t border-border/40 flex items-center justify-between gap-3 shrink-0 bg-background/25">
          <div className="text-xs text-muted-foreground/60">
            {attachments.length > 0 && (
              <span>{attachments.length} imagen{attachments.length > 1 ? "es" : ""} adjunta{attachments.length > 1 ? "s" : ""}</span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="rounded-lg h-9 text-xs"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleSubmit}
              disabled={submitting}
              className="btn-primary-gradient rounded-lg h-9 text-xs font-bold flex items-center gap-1.5"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Enviando...
                </>
              ) : (
                <>
                  Enviar Reporte
                </>
              )}
            </Button>
          </div>
        </div>

        {/* Fullscreen Lightbox Modal */}
        {lightboxImage && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm animate-fade-in"
            onClick={() => setLightboxImage(null)}
          >
            <div className="relative max-w-4xl w-full flex flex-col items-center gap-4 px-4" onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setLightboxImage(null)}
                className="absolute top-0 right-4 p-2 rounded-full bg-black/60 text-white hover:bg-black/80 transition-colors z-10"
              >
                <X className="h-5 w-5" />
              </button>
              <img
                src={lightboxImage.src}
                alt={lightboxImage.alt}
                className="max-h-[75vh] max-w-full rounded-xl shadow-2xl object-contain border border-border/40"
              />
              <div className="text-xs text-white/70 font-mono">{lightboxImage.alt}</div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
