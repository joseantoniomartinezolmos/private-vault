import * as React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import logoImg from "@/assets/logo.png";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import {
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  LogOut,
  Search,
  Plus,
  Upload,
  Pencil,
  Trash2,
  Copy,
  Globe,
  KeyRound,
  Settings,
  LockKeyhole,
  Briefcase,
  Landmark,
  Users,
  ShoppingCart,
  Server,
  FileText,
  ShieldAlert,
  Shield,
  CreditCard,
  User,
  Image,
  RefreshCw,
  Menu,
  X,
  History,
  MoreVertical,
  BookOpen,
  Smartphone,
  AlertTriangle,
  Eye,
  EyeOff,
  ExternalLink,
  Maximize2,
  Minimize2,
  Check,
  Loader2,
  Download,
  Wifi,
  Sparkles,
  Folder,
  FolderMinus,
  FolderInput,
  FolderPlus,
} from "lucide-react";
import { GlassIcons, type GlassIconsItem } from "@/components/ui/GlassIcons";
import { copySecret } from "@/lib/clipboard";
import {
  CustomPasswordIcon,
  CustomNoteIcon,
  CustomCardIcon,
  CustomContactIcon,
  CustomIdentityIcon,
} from "./icons";
import { decryptAttachment } from "../../lib/attachments";
import { downloadAttachment } from "../../lib/api";
import { b64ToBytes } from "../../lib/base64";
import { saveOrDownloadFile } from "../../lib/saveFile";
import { toast } from "sonner";
import { HelpButton } from "./HelpButton";
import type { VaultEntry, VaultFolder } from "./types";
import { CustomCheckbox } from "./CustomCheckbox";
import { EntryIcon } from "./EntryIcon";
import { EntryRow, RowAction } from "./EntryRow";
import { EntryList } from "./EntryList";
import { generateTotp, type TotpResult } from "@/lib/totp";

const BugReportDialog = React.lazy(() => import("./BugReportDialog").then((m) => ({ default: m.BugReportDialog })));
const TextImportDialog = React.lazy(() => import("./TextImportDialog").then((m) => ({ default: m.TextImportDialog })));
const EntryDialog = React.lazy(() => import("./EntryDialog").then((m) => ({ default: m.EntryDialog })));
const PasswordHealthPanel = React.lazy(() => import("./PasswordHealthPanel").then((m) => ({ default: m.PasswordHealthPanel })));
const PasswordGeneratorPanel = React.lazy(() => import("./PasswordGeneratorPanel").then((m) => ({ default: m.PasswordGeneratorPanel })));
const ManualDialog = React.lazy(() => import("./ManualDialog").then((m) => ({ default: m.ManualDialog })));
const EntryVersionHistoryDialog = React.lazy(() => import("./EntryVersionHistoryDialog").then((m) => ({ default: m.EntryVersionHistoryDialog })));

const MAIN_BACKGROUND_PARTICLES = Array.from({ length: 10 }, (_, i) => ({
  id: i,
  x: Math.round(8 + (i * 9.5 + (i % 4) * 7) % 84),
  y: Math.round(6 + (i * 11.3 + (i % 3) * 13) % 86),
  size: 2 + (i % 2),
  duration: 7 + (i % 4) * 1.8,
  delay: -(i * 0.9) % 7,
  opacity: 0.22 + (i % 3) * 0.12,
}));



interface VaultViewProps {
  username: string;
  entries: VaultEntry[];
  folders?: VaultFolder[];
  version: number;
  importing?: boolean;
  vaultKey: Uint8Array | null;
  onLogout: () => void;
  onLock: () => void;
  onOpenSettings: () => void;
  onSave: (entry: VaultEntry) => Promise<void> | void;
  onDelete: (id: string, permanent?: boolean) => void;
  onDeleteBatch: (ids: string[], permanent?: boolean) => void;
  onRestore: (id: string) => void;
  onEmptyTrash: () => void;
  onCreateFolder?: (name: string) => Promise<VaultFolder>;
  onRenameFolder?: (folderId: string, newName: string) => Promise<void>;
  onDeleteFolder?: (folderId: string, options?: { deleteEntries?: boolean }) => Promise<void>;
  onMoveToFolder?: (entryIds: string[], folderId: string | null) => Promise<void>;
  onImportCsv: (file: File) => void | Promise<void>;
  onExportCsv: (format?: 'compatible' | 'plain') => void;
  onImportContacts?: (contacts: Omit<VaultEntry, "id">[]) => void;
  initialEditEntryId?: string;
  onImportParsedEntries?: (imported: Partial<VaultEntry>[], formatName?: string) => Promise<void>;
  onStartTour?: () => void;
  onDeduplicate?: () => void | Promise<void>;
  onEntryRestored?: (entry: VaultEntry) => void;
}

export function VaultView({
  username,
  entries,
  folders = [],
  version: _version,
  importing = false,
  vaultKey,
  onLogout,
  onLock,
  onOpenSettings,
  onSave,
  onDelete,
  onDeleteBatch,
  onRestore,
  onEmptyTrash,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onMoveToFolder,
  onImportCsv,
  onExportCsv,
  onImportContacts,
  initialEditEntryId,
  onImportParsedEntries,
  onStartTour,
  onDeduplicate,
  onEntryRestored,
}: VaultViewProps) {
  const [query, setQuery] = useState("");
  const [entryTypeFilter, setEntryTypeFilter] = useState<'all' | 'login' | 'note' | 'card' | 'identity' | 'contact' | 'wifi'>('all');
  const [dialogOpen, setDialogOpen] = useState(false);
  const [importContactOpen, setImportContactOpen] = useState(false);
  const [textImportOpen, setTextImportOpen] = useState(false);
  const [importDropdownOpen, setImportDropdownOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<'compatible' | 'plain' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);

  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 767px)').matches : false
  );
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const onChange = (e: MediaQueryListEvent) => setIsMobile(e.matches);
    setIsMobile(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const handleNativeImport = async () => {
    if (!('contacts' in navigator) || !('select' in (navigator as any).contacts)) {
      toast.error("La API de Contactos nativa no está soportada en este navegador. Usa la importación por archivo .vcf.");
      return;
    }
    try {
      const fields = ['name', 'email', 'tel', 'address'];
      const nativeContacts = await (navigator as any).contacts.select(fields, { multiple: true });
      if (nativeContacts && nativeContacts.length > 0) {
        const parsed: Omit<VaultEntry, 'id'>[] = nativeContacts.map((c: any) => {
          const name = c.name && c.name[0] ? c.name[0] : '';
          const email = c.email && c.email[0] ? c.email[0] : '';
          const phone = c.tel && c.tel[0] ? c.tel[0] : '';
          
          let address1 = '';
          let city = '';
          let stateProvince = '';
          let zipCode = '';
          let countryRegion = '';
          
          if (c.address && c.address[0]) {
            const addr = c.address[0];
            address1 = addr.streetAddress || '';
            city = addr.city || '';
            stateProvince = addr.region || '';
            zipCode = addr.postalCode || '';
            countryRegion = addr.country || '';
          }
          
          return {
            title: name || email || phone || "Contacto nativo",
            fullName: name,
            username: email,
            password: "",
            url: "",
            notes: "Importado desde contactos nativos del móvil",
            category: "General",
            phone: phone,
            address1: address1,
            address2: '',
            city: city,
            stateProvince: stateProvince,
            zipCode: zipCode,
            countryRegion: countryRegion,
            attachmentIds: [],
            passwordHistory: []
          };
        });
        if (onImportContacts) {
          onImportContacts(parsed);
        }
        setImportContactOpen(false);
      }
    } catch (e) {
      console.error(e);
      toast.error("Error al acceder a los contactos del móvil o cancelado.");
    }
  };

  const handleVcfImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async (evt) => {
      const text = evt.target?.result as string;
      try {
        const imported = parseVcfContacts(text);
        if (imported.length === 0) {
          toast.error("No se encontraron contactos válidos en el archivo.");
          return;
        }
        if (onImportContacts) {
          onImportContacts(imported);
        }
        setImportContactOpen(false);
      } catch (err) {
        toast.error("Error al procesar el archivo .vcf");
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };
  const [dialogAutoOpenAttachment, setDialogAutoOpenAttachment] = useState(false);
  const [editing, setEditing] = useState<VaultEntry | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<VaultEntry | null>(null);
  const [isClosingEntry, setIsClosingEntry] = useState(false);
  const [deleting, setDeleting] = useState<VaultEntry | null>(null);

  // Navigation State
  const [sidebarTab, setSidebarTab] = useState<'vault' | 'shared' | 'trash' | 'health' | 'import_export'>('vault');
  const [selectedFolder, setSelectedFolder] = useState<'all' | 'none' | string>('all');
  const [createFolderDialogOpen, setCreateFolderDialogOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [folderToRename, setFolderToRename] = useState<VaultFolder | null>(null);
  const [renameFolderName, setRenameFolderName] = useState('');
  const [folderToDelete, setFolderToDelete] = useState<VaultFolder | null>(null);
  const [deleteFolderWithEntries, setDeleteFolderWithEntries] = useState(false);
  const [moveFolderDialogOpen, setMoveFolderDialogOpen] = useState(false);
  const [moveEntryIds, setMoveEntryIds] = useState<string[]>([]);
  const [targetMoveFolderId, setTargetMoveFolderId] = useState<string | null>(null);
  const [inlineMoveFolderName, setInlineMoveFolderName] = useState('');
  
  // Sorting State
  const [sortField, setSortField] = useState<'title' | 'updatedAt' | 'username'>('updatedAt');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  // Premium Tools State
  const [sidebarGeneratorOpen, setSidebarGeneratorOpen] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);

  // Bug Reporting State
  const [bugReportOpen, setBugReportOpen] = useState(false);

  // Helper: animate-out then null the entry
  const closeSelectedEntry = React.useCallback(() => {
    setIsClosingEntry(true);
    setTimeout(() => {
      setSelectedEntry(null);
      setIsClosingEntry(false);
    }, 230);
  }, []);

  // Sincronización reactiva: si una entrada seleccionada es eliminada, movida a papelera o restaurada, cerrar el panel
  React.useEffect(() => {
    if (!selectedEntry) return;
    const current = entries.find((e) => e.id === selectedEntry.id);
    if (!current) {
      // Borrada permanentemente
      setSelectedEntry(null);
      setIsClosingEntry(false);
      return;
    }
    const isDeleted = !!current.deletedAt;
    const isTrash = sidebarTab === "trash";
    if (isDeleted !== isTrash) {
      // Cambió de estado (a papelera o restaurada)
      setSelectedEntry(null);
      setIsClosingEntry(false);
      return;
    }
    // Mantener todos los campos actualizados si cambió por edición, sincronización remota o restauración
    if (current !== selectedEntry) {
      setSelectedEntry(current);
    }
  }, [entries, sidebarTab, selectedEntry]);

  // Cierre en tecla Escape
  React.useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedEntry) {
        closeSelectedEntry();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedEntry, closeSelectedEntry]);

  // Clic en fondo exterior para cerrar la previsualización
  const handleBackgroundClick = React.useCallback(
    (e: React.MouseEvent) => {
      if (!selectedEntry) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // No cerrar si el clic ocurre dentro del panel de detalle
      if (target.closest('.entry-detail-panel')) return;
      // No cerrar si el clic ocurre en una fila de entrada (la fila gestiona su propio click/toggle)
      if (target.closest('.entry')) return;
      // No cerrar si se hace clic en checkboxes o controles interactivos/diálogos
      if (
        target.closest('input') ||
        target.closest('button') ||
        target.closest('dialog') ||
        target.closest('[role="dialog"]') ||
        target.closest('[role="menu"]') ||
        target.closest('[data-radix-popper-content-wrapper]') ||
        target.closest('.actions')
      ) {
        return;
      }
      closeSelectedEntry();
    },
    [selectedEntry, closeSelectedEntry]
  );

  React.useEffect(() => {
    if (initialEditEntryId && entries.length > 0) {
      const entry = entries.find((e) => e.id === initialEditEntryId);
      if (entry) {
        setEditing(entry);
        setDialogOpen(true);
        try {
          const url = new URL(window.location.href);
          url.searchParams.delete('edit');
          window.history.replaceState({}, '', url.pathname + url.search);
        } catch (e) {
          console.error(e);
        }
      }
    }
  }, [initialEditEntryId, entries]);




  const handleSortTitle = () => {
    if (sortField === "title") {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField("title");
      setSortOrder("asc");
    }
  };

  const handleSortUpdated = () => {
    if (sortField === "updatedAt") {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField("updatedAt");
      setSortOrder("desc");
    }
  };

  const handleSortUsername = () => {
    if (sortField === "username") {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc");
    } else {
      setSortField("username");
      setSortOrder("asc");
    }
  };

  // Selection State
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Menu Overlay State
  const [menuAnchor, setMenuAnchor] = useState<{ entry: VaultEntry; x: number; y: number } | null>(null);

  const sidebarCounts = useMemo(() => {
    let active = 0;
    let trash = 0;
    let withoutFolder = 0;
    const byFolder = new Map<string, number>();
    const activeList: VaultEntry[] = [];
    for (const e of entries) {
      if (e.deletedAt) {
        trash++;
      } else {
        active++;
        activeList.push(e);
        if (!e.folderId) withoutFolder++;
        else byFolder.set(e.folderId, (byFolder.get(e.folderId) || 0) + 1);
      }
    }
    return { active, trash, withoutFolder, byFolder, activeList };
  }, [entries]);

  const handleOpenMenu = (e: React.MouseEvent<HTMLButtonElement>, entry: VaultEntry) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 208;
    const menuHeight = 260;
    const x = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const y = rect.bottom + 5 + menuHeight > window.innerHeight
      ? Math.max(8, rect.top - menuHeight - 5)
      : Math.max(8, rect.bottom + 5);
    setMenuAnchor({
      entry,
      x,
      y,
    });
  };

  // History Dialog State
  const [historyDialogEntry, setHistoryDialogEntry] = useState<VaultEntry | null>(null);
  const [showHistoryDialog, setShowHistoryDialog] = useState(false);
  const [versionHistoryEntry, setVersionHistoryEntry] = useState<VaultEntry | null>(null);

  // Search History State (last 5 searches - in memory only)
  const [searchHistory, setSearchHistory] = useState<string[]>([]);

  const saveSearchToHistory = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setSearchHistory((prev) => {
      const filtered = prev.filter((item) => item !== trimmed);
      return [trimmed, ...filtered].slice(0, 5);
    });
  };

  const [searchFocused, setSearchFocused] = useState(false);

  const handleRemoveFromHistory = (e: React.MouseEvent, item: string) => {
    e.stopPropagation();
    setSearchHistory((prev) => prev.filter((h) => h !== item));
  };

  const deferredQuery = React.useDeferredValue(query);

  const searchTokens = useMemo(() => {
    if (!deferredQuery) return [];
    return deferredQuery
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
  }, [deferredQuery]);

  const searchIndex = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of entries) {
      map.set(
        e.id,
        `${e.title || ""} ${e.username || ""} ${e.url || ""} ${e.category || ""} ${e.notes || ""} ${e.cardholderName || ""} ${e.cardNumber || ""} ${e.fullName || ""} ${e.idDocumentNumber || ""} ${e.address || ""} ${e.nationality || ""} ${e.phone || ""} ${e.city || ""}`
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase(),
      );
    }
    return map;
  }, [entries]);

  const matchingDropdownEntries = useMemo(() => {
    if (searchTokens.length === 0) return [];
    const matches: VaultEntry[] = [];
    for (const e of entries) {
      if (e.deletedAt) continue;
      const text = searchIndex.get(e.id) || "";
      if (searchTokens.every((t) => text.includes(t))) {
        matches.push(e);
        if (matches.length >= 12) break;
      }
    }
    return matches;
  }, [entries, searchIndex, searchTokens]);

  const csvInputRef = React.useRef<HTMLInputElement>(null);

  // Smart Tokenized & Normalized Search + Tab Filter + Type Filter + Sorting
  const filtered = useMemo(() => {
    const targetDeleted = sidebarTab === "trash";
    const result = entries.filter((e) => {
      // 1. Filtrar por papelera o activos
      const isDeleted = !!e.deletedAt;
      if (isDeleted !== targetDeleted) return false;

      // 2. Filtrar por tipo de entrada
      const typeOk =
        entryTypeFilter === "all" || (e.entryType ?? "login") === entryTypeFilter;
      if (!typeOk) return false;

      // 2b. Filtrar por carpeta (solo en elementos activos)
      if (!targetDeleted) {
        if (selectedFolder === 'none') {
          if (e.folderId) return false;
        } else if (selectedFolder !== 'all') {
          if (e.folderId !== selectedFolder) return false;
        }
      }

      // 3. Buscar (Deep Tokenized & Accent-insensitive matching using precomputed index)
      if (searchTokens.length === 0) return true;
      const text = searchIndex.get(e.id) || "";
      return searchTokens.every((token) => text.includes(token));
    });

    // 4. Ordenar
    result.sort((a, b) => {
      if (sortField === "title") {
        const titleA = a.title || "";
        const titleB = b.title || "";
        return sortOrder === "asc"
          ? titleA.localeCompare(titleB)
          : titleB.localeCompare(titleA);
      } else if (sortField === "username") {
        const userA = a.username || username || "";
        const userB = b.username || username || "";
        return sortOrder === "asc"
          ? userA.localeCompare(userB)
          : userB.localeCompare(userA);
      } else {
        const strA = a.updatedAt || a.createdAt || "";
        const strB = b.updatedAt || b.createdAt || "";
        if (strA === strB) return 0;
        const cmp = strA < strB ? -1 : 1;
        return sortOrder === "asc" ? cmp : -cmp;
      }
    });

    return result;
  }, [entries, searchIndex, searchTokens, entryTypeFilter, sidebarTab, sortField, sortOrder, username, selectedFolder]);

  // Reset selection on tab/filter/query change
  React.useEffect(() => {
    setSelectedIds([]);
  }, [sidebarTab, entryTypeFilter, query, selectedFolder]);

  const onToggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const onToggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((e) => e.id));
    }
  };

  const handleBatchDelete = async () => {
    const isTrash = sidebarTab === 'trash';
    if (selectedEntry && selectedIds.includes(selectedEntry.id)) {
      closeSelectedEntry();
    }
    onDeleteBatch(selectedIds, isTrash);
    setSelectedIds([]);
    // toast notification is handled in onDeleteBatch inside App.tsx
  };

  const renderMenuItems = (entry: VaultEntry) => {
    const type = entry.entryType ?? 'login';

    const handleMenuDelete = () => {
      onDelete(entry.id, false);
      if (selectedEntry && selectedEntry.id === entry.id) {
        closeSelectedEntry();
      }
    };
    
    const MenuBtn = ({ label, onClick, icon: Icon, danger = false }: { label: string; onClick: () => void; icon?: React.ComponentType<any>; danger?: boolean }) => (
      <button
        type="button"
        onClick={() => {
          onClick();
          setMenuAnchor(null);
        }}
        className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs transition-colors hover:bg-zinc-800/80 ${
          danger ? "text-destructive hover:bg-destructive/10" : "text-foreground/95"
        }`}
      >
        {Icon && <Icon className="h-3.5 w-3.5 opacity-60" />}
        <span>{label}</span>
      </button>
    );

    const openMoveSingle = () => {
      setMoveEntryIds([entry.id]);
      setTargetMoveFolderId(entry.folderId ?? null);
      setInlineMoveFolderName('');
      setMoveFolderDialogOpen(true);
    };

    if (type === 'login') {
      return (
        <>
          <MenuBtn label="Copiar usuario" icon={User} onClick={() => handleCopy("usuario", entry.username)} />
          <MenuBtn label="Copiar contraseña" icon={Copy} onClick={() => handleCopy("contraseña", entry.password)} />
          <MenuBtn label="Ver historial contraseñas" icon={History} onClick={() => {
            setHistoryDialogEntry(entry);
            setShowHistoryDialog(true);
          }} />
          <MenuBtn label="Mover a carpeta..." icon={FolderInput} onClick={openMoveSingle} />
          <MenuBtn label="Adjuntar archivo" icon={Upload} onClick={() => openEdit(entry, true)} />
          <div className="h-px bg-zinc-800/80 my-1" />
          <MenuBtn label="Modificar" icon={Pencil} onClick={() => openEdit(entry)} />
          <MenuBtn label="Eliminar" icon={Trash2} danger onClick={handleMenuDelete} />
        </>
      );
    } else if (type === 'note') {
      return (
        <>
          <MenuBtn label="Copiar nota entera" icon={Copy} onClick={() => handleCopy("nota", entry.notes || "")} />
          <MenuBtn label="Mover a carpeta..." icon={FolderInput} onClick={openMoveSingle} />
          <MenuBtn label="Adjuntar archivo" icon={Upload} onClick={() => openEdit(entry, true)} />
          <div className="h-px bg-zinc-800/80 my-1" />
          <MenuBtn label="Modificar" icon={Pencil} onClick={() => openEdit(entry)} />
          <MenuBtn label="Eliminar" icon={Trash2} danger onClick={handleMenuDelete} />
        </>
      );
    } else if (type === 'card') {
      const cardExpiryDisplay = entry.cardExpiry || (entry.cardExpiryMonth && entry.cardExpiryYear ? `${entry.cardExpiryMonth}/${entry.cardExpiryYear}` : "");
      return (
        <>
          <MenuBtn label="Copiar número tarjeta" icon={CreditCard} onClick={() => handleCopy("número de tarjeta", entry.cardNumber || "")} />
          <MenuBtn label="Copiar CVV" icon={Copy} onClick={() => handleCopy("CVV", entry.cardCvv || "")} />
          {cardExpiryDisplay && (
            <MenuBtn label="Copiar fecha caducidad" icon={History} onClick={() => handleCopy("fecha de caducidad", cardExpiryDisplay)} />
          )}
          <MenuBtn label="Copiar titular" icon={User} onClick={() => handleCopy("titular de tarjeta", entry.cardholderName || "")} />
          {entry.cardPin && (
            <MenuBtn label="Copiar PIN" icon={KeyRound} onClick={() => handleCopy("PIN de tarjeta", entry.cardPin || "")} />
          )}
          <MenuBtn label="Mover a carpeta..." icon={FolderInput} onClick={openMoveSingle} />
          <div className="h-px bg-zinc-800/80 my-1" />
          <MenuBtn label="Modificar" icon={Pencil} onClick={() => openEdit(entry)} />
          <MenuBtn label="Eliminar" icon={Trash2} danger onClick={handleMenuDelete} />
        </>
      );
    } else if (type === 'identity') {
      return (
        <>
          <MenuBtn label="Copiar nombre completo" icon={User} onClick={() => handleCopy("nombre completo", entry.fullName || "")} />
          <MenuBtn label="Copiar número documento" icon={Copy} onClick={() => handleCopy("número de documento", entry.idDocumentNumber || "")} />
          {entry.phone && (
            <MenuBtn label="Copiar teléfono" icon={Copy} onClick={() => handleCopy("teléfono", entry.phone || "")} />
          )}
          {entry.address && (
            <MenuBtn label="Copiar dirección" icon={Globe} onClick={() => handleCopy("dirección", entry.address || "")} />
          )}
          <MenuBtn label="Mover a carpeta..." icon={FolderInput} onClick={openMoveSingle} />
          <div className="h-px bg-zinc-800/80 my-1" />
          <MenuBtn label="Modificar" icon={Pencil} onClick={() => openEdit(entry)} />
          <MenuBtn label="Eliminar" icon={Trash2} danger onClick={handleMenuDelete} />
        </>
      );
    } else if (type === 'contact') {
      const fullAddress = [entry.address1, entry.address2, entry.city, entry.stateProvince, entry.zipCode, entry.countryRegion].filter(Boolean).join(", ");
      return (
        <>
          <MenuBtn label="Copiar teléfono" icon={Copy} onClick={() => handleCopy("teléfono", entry.phone || "")} />
          <MenuBtn label="Copiar correo electrónico" icon={User} onClick={() => handleCopy("correo electrónico", entry.username || "")} />
          {fullAddress && (
            <MenuBtn label="Copiar dirección" icon={Globe} onClick={() => handleCopy("dirección", fullAddress)} />
          )}
          <MenuBtn label="Mover a carpeta..." icon={FolderInput} onClick={openMoveSingle} />
          <div className="h-px bg-zinc-800/80 my-1" />
          <MenuBtn label="Modificar" icon={Pencil} onClick={() => openEdit(entry)} />
          <MenuBtn label="Eliminar" icon={Trash2} danger onClick={handleMenuDelete} />
        </>
      );
    } else if (type === 'wifi') {
      return (
        <>
          <MenuBtn label="Copiar contraseña Wifi" icon={Copy} onClick={() => handleCopy("contraseña de wifi", entry.password || "")} />
          <MenuBtn label="Copiar SSID (Nombre)" icon={User} onClick={() => handleCopy("SSID", entry.title || "")} />
          <MenuBtn label="Mover a carpeta..." icon={FolderInput} onClick={openMoveSingle} />
          <div className="h-px bg-zinc-800/80 my-1" />
          <MenuBtn label="Modificar" icon={Pencil} onClick={() => openEdit(entry)} />
          <MenuBtn label="Eliminar" icon={Trash2} danger onClick={handleMenuDelete} />
        </>
      );
    }
    return null;
  };



  const getAddButtonText = () => {
    switch (entryTypeFilter) {
      case 'login': return 'Añadir un login';
      case 'note': return 'Añadir una nota';
      case 'card': return 'Añadir una tarjeta';
      case 'identity': return 'Añadir una identidad';
      case 'contact': return 'Añadir manualmente';
      case 'wifi': return 'Añadir una red Wifi';
      default: return 'Añadir';
    }
  };

  const openNew = () => {
    const activeFolderId =
      selectedFolder !== 'all' && selectedFolder !== 'none' ? selectedFolder : null;
    if (entryTypeFilter !== 'all' || activeFolderId) {
      setEditing({
        id: "",
        entryType: entryTypeFilter !== 'all' ? entryTypeFilter : 'login',
        title: "",
        username: "",
        password: "",
        url: "",
        notes: "",
        category: "General",
        folderId: activeFolderId,
        cardholderName: "",
        cardNumber: "",
        cardExpiryMonth: "01",
        cardExpiryYear: new Date().getFullYear().toString(),
        cardCvv: "",
        cardBrand: "",
        fullName: "",
        idDocumentType: "DNI",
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
      } as any);
    } else {
      setEditing(null);
    }
    setDialogAutoOpenAttachment(false);
    setDialogOpen(true);
  };
  const openEdit = (entry: VaultEntry, autoOpenAttach = false) => {
    setEditing(entry);
    setDialogAutoOpenAttachment(autoOpenAttach);
    setDialogOpen(true);
  };

  const handleCopy = async (field: string, value: string) => {
    if (!value) {
      toast.error(`Sin ${field}.`);
      return;
    }
    const result = await copySecret(value);
    if (result.ok) {
      toast.success(`${field.charAt(0).toUpperCase() + field.slice(1)} copiado`, {
        description: "Se borrará del portapapeles en 30 segundos",
        duration: 3000,
      });
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4 pt-6 select-none">
      <div className="space-y-6">
        {/* Navigation Tabs - NordPass Style */}
        <div id="tour-sidebar-sections" className="space-y-1">
          {/* Todas las entradas */}
          <button
            onClick={() => {
              setSidebarTab("vault");
              setSelectedFolder("all");
              setEntryTypeFilter("all");
              setMobileSidebarOpen(false);
            }}
            className={`flex w-full items-center justify-between px-3 py-2 text-sm font-semibold rounded-lg transition-all cursor-pointer ${
              sidebarTab === "vault" && selectedFolder === "all"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-accent/40 hover:text-foreground"
            }`}
          >
            <div className="flex items-center gap-3">
              <Shield className="h-4 w-4 shrink-0" />
              <span>Todas las entradas</span>
            </div>
            <span className="text-xs opacity-60 font-mono">
              {sidebarCounts.active}
            </span>
          </button>

          {/* Sin carpeta */}
          <button
            onClick={() => {
              setSidebarTab("vault");
              setSelectedFolder("none");
              setMobileSidebarOpen(false);
            }}
            className={`flex w-full items-center justify-between px-3 py-2 text-sm font-semibold rounded-lg transition-all cursor-pointer ${
              sidebarTab === "vault" && selectedFolder === "none"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-accent/40 hover:text-foreground"
            }`}
          >
            <div className="flex items-center gap-3">
              <FolderMinus className="h-4 w-4 shrink-0" />
              <span>Sin carpeta</span>
            </div>
            <span className="text-xs opacity-60 font-mono">
              {sidebarCounts.withoutFolder}
            </span>
          </button>

          {/* Carpetas Header & List */}
          <div className="pt-2 pb-1">
            <div className="flex items-center justify-between px-3 mb-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground/60">
                Carpetas
              </span>
              <button
                type="button"
                onClick={() => {
                  setNewFolderName('');
                  setCreateFolderDialogOpen(true);
                }}
                title="Nueva carpeta"
                className="p-1 rounded text-muted-foreground hover:text-foreground hover:bg-accent/40 transition-colors cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="space-y-0.5 max-h-64 overflow-y-auto custom-scrollbar">
              {folders.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setNewFolderName('');
                    setCreateFolderDialogOpen(true);
                  }}
                  className="flex w-full items-center gap-2 px-3 py-1.5 text-xs text-muted-foreground/70 hover:text-foreground hover:bg-accent/40 rounded-lg transition-colors cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5 text-primary/80" />
                  <span>Crear primera carpeta</span>
                </button>
              ) : (
                folders.map((folder) => {
                  const count = sidebarCounts.byFolder.get(folder.id) || 0;
                  const isSelected = sidebarTab === 'vault' && selectedFolder === folder.id;
                  return (
                    <div
                      key={folder.id}
                      className={`group flex w-full items-center justify-between px-3 py-1.5 text-sm font-medium rounded-lg transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-primary text-primary-foreground font-semibold shadow-sm'
                          : 'text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                      }`}
                      onClick={() => {
                        setSidebarTab('vault');
                        setSelectedFolder(folder.id);
                        setMobileSidebarOpen(false);
                      }}
                    >
                      <div className="flex items-center gap-2.5 truncate min-w-0">
                        <Folder className="h-4 w-4 shrink-0" />
                        <span className="truncate text-xs">{folder.name}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-xs opacity-60 font-mono">{count}</span>
                        <div className="flex md:hidden md:group-hover:flex items-center gap-0.5 ml-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFolderToRename(folder);
                              setRenameFolderName(folder.name);
                            }}
                            title="Renombrar carpeta"
                            className="no-min-h p-1 rounded hover:bg-background/30 transition-colors"
                          >
                            <Pencil className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteFolderWithEntries(false);
                              setFolderToDelete(folder);
                            }}
                            title="Eliminar carpeta"
                            className="no-min-h p-1 rounded hover:bg-destructive/30 hover:text-destructive transition-colors"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Papelera */}
          <button
            id="tour-trash"
            onClick={() => {
              setSidebarTab("trash");
              setMobileSidebarOpen(false);
            }}
            className={`flex w-full items-center justify-between px-3 py-2 text-sm font-semibold rounded-lg transition-all cursor-pointer ${
              sidebarTab === "trash"
                ? "bg-destructive text-destructive-foreground shadow-sm"
                : "text-muted-foreground hover:bg-accent/40 hover:text-foreground"
            }`}
          >
            <div className="flex items-center gap-3">
              <Trash2 className="h-4 w-4 shrink-0" />
              <span>Papelera</span>
            </div>
            {sidebarCounts.trash > 0 && (
              <Badge className="h-5 px-1.5 min-w-5 justify-center rounded-full text-[10px] bg-red-950/80 text-red-200 border border-red-500/40 hover:bg-red-950">
                {sidebarCounts.trash}
              </Badge>
            )}
          </button>

          <button
            id="tour-manual"
            onClick={() => {
              setManualOpen(true);
              setMobileSidebarOpen(false);
            }}
            className="flex w-full items-center gap-3 px-3 py-2 text-sm font-semibold rounded-lg text-muted-foreground hover:bg-accent/40 hover:text-foreground transition-all"
          >
            <BookOpen className="h-4 w-4 shrink-0 text-primary" />
            <span className="text-primary font-bold">MANUAL DE USO</span>
          </button>

          <button
            id="tour-report-bug"
            type="button"
            onClick={() => {
              setBugReportOpen(true);
              setMobileSidebarOpen(false);
            }}
            className="flex w-full items-center gap-3 px-3 py-2 text-sm font-semibold rounded-lg text-muted-foreground hover:bg-accent/40 hover:text-foreground transition-all"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-500" />
            <span className="font-bold">Reportar error</span>
          </button>

        </div>


        {/* Tools/Utilities Group */}
        <div className="space-y-1 pt-2 border-t border-border/20">
          <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50 px-3 mb-2">
            Herramientas
          </div>
          
          <button
            id="tour-generator"
            onClick={() => {
              setSidebarGeneratorOpen(true);
              setMobileSidebarOpen(false);
            }}
            className="flex w-full items-center gap-3 px-3 py-2 text-sm font-semibold rounded-lg text-muted-foreground hover:bg-accent/40 hover:text-foreground"
          >
            <RefreshCw className="h-4 w-4 shrink-0" />
            <span>Generador de claves</span>
          </button>

          <button
            id="tour-health"
            onClick={() => {
              setSidebarTab("health");
              setMobileSidebarOpen(false);
            }}
            className={`flex w-full items-center gap-3 px-3 py-2 text-sm font-semibold rounded-lg transition-all ${
              sidebarTab === "health"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-accent/40 hover:text-foreground"
            }`}
          >
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>Salud de contraseñas</span>
          </button>

          <button
            id="tour-import-export"
            onClick={() => {
              setSidebarTab("import_export");
              setMobileSidebarOpen(false);
            }}
            className={`flex w-full items-center gap-3 px-3 py-2 text-sm font-semibold rounded-lg transition-all ${
              sidebarTab === "import_export"
                ? "bg-primary text-primary-foreground shadow-sm"
                : "text-muted-foreground hover:bg-accent/40 hover:text-foreground"
            }`}
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>Importar / Exportar CSV</span>
          </button>
        </div>
      </div>

      <div className="space-y-4 border-t border-border/20 pt-4 text-[10px] text-muted-foreground/50">
        <div>E2EE local-first vault</div>
        <div>Total contraseñas: {sidebarCounts.active}</div>
      </div>
    </div>
  );

  return (
    <div className={`flex bg-background relative ${isMobile ? 'min-h-[100dvh] overflow-visible pb-safe' : 'h-screen overflow-hidden'}`}>
      {/* Background gradients + Floating Particles ONLY in main content area */}
      <div
        className="auth-bg pointer-events-none fixed inset-0 z-0 overflow-hidden"
        aria-hidden="true"
        style={{
          background:
            "radial-gradient(ellipse 70% 40% at 50% -10%, oklch(0.72 0.22 308 / 0.12), transparent 60%)," +
            "radial-gradient(ellipse 40% 30% at 100% 80%, oklch(0.65 0.25 330 / 0.08), transparent 60%)",
        }}
      >
        {!isMobile && MAIN_BACKGROUND_PARTICLES.map((p) => (
          <div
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

      {/* Desktop Sidebar — Solid Dark-Gray Opaque Background (NO Transparency, NO Particles Behind) */}
      <aside className="hidden w-64 shrink-0 border-r border-border/50 bg-[#1E1E1C] opacity-100 md:block relative z-30 shadow-xl">
        <div className="sticky top-0 h-screen flex flex-col">
          {/* Sidebar Brand Header */}
          <div className="min-h-[4rem] sm:min-h-[5rem] flex items-center gap-3 px-5 border-b border-border/50 shrink-0">
            <div className="flex items-center justify-center shrink-0">
              <img
                src={logoImg}
                alt="Private Vault"
                className="h-10 w-10 sm:h-11 sm:w-11 object-contain drop-shadow-[0_0_12px_rgba(203,121,158,0.45)] transition-transform hover:scale-105"
                draggable={false}
              />
            </div>
            <div className="leading-tight select-none">
              <div className="gradient-text text-sm sm:text-base font-extrabold tracking-tight">
                PRIVATE VAULT
              </div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                E2EE · local-first
              </div>
            </div>
          </div>
          {sidebarContent}
        </div>
      </aside>

      {/* Mobile Drawer Sidebar Overlay */}
      {mobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-background/80 backdrop-blur-sm transition-opacity"
            onClick={() => setMobileSidebarOpen(false)}
          />
          {/* Drawer Content */}
          <div className="relative flex w-4/5 max-w-xs flex-col bg-[#1E1E1C] border-r border-border p-4 pt-safe shadow-xl">
            <div className="flex items-center justify-between pb-4 border-b border-border/40 mb-4">
              <div className="flex items-center gap-3 select-none">
                <img
                  src={logoImg}
                  alt="Private Vault"
                  className="h-9 w-9 object-contain drop-shadow-[0_0_8px_rgba(203,121,158,0.45)]"
                  draggable={false}
                />
                <div className="leading-tight">
                  <div className="gradient-text text-sm font-extrabold tracking-tight">
                    PRIVATE VAULT
                  </div>
                  <div className="text-[9px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                    Menú Principal
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(false)}
                className="p-1 rounded-md text-muted-foreground hover:text-foreground"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0 h-full relative z-10">
        {/* Top Header — Solid Dark-Gray Opaque Background (NO Transparency, Safe Area Compliant) */}
        <header className="vault-header sticky top-0 z-30 min-h-[4rem] sm:min-h-[5rem] flex items-center justify-between border-b border-border/50 bg-[#1E1E1C] px-4 sm:px-6 shrink-0 shadow-md">
          <div className="flex items-center gap-2 sm:gap-4">
            {/* Mobile menu toggle */}
            <button
              type="button"
              onClick={() => setMobileSidebarOpen(true)}
              className="md:hidden p-2 rounded-lg border border-border/40 text-muted-foreground hover:text-foreground hover:bg-white/5"
            >
              <Menu className="h-5 w-5" />
            </button>
            {/* Mobile brand (shown on mobile when sidebar is hidden) */}
            <div className="flex items-center gap-2 sm:gap-3 md:hidden">
              <div className="flex items-center justify-center shrink-0">
                <img
                  src={logoImg}
                  alt="Private Vault"
                  className="h-8 w-8 sm:h-9 sm:w-9 object-contain drop-shadow-[0_0_10px_rgba(203,121,158,0.45)]"
                  draggable={false}
                />
              </div>
              <div className="hidden sm:block leading-tight select-none">
                <div className="gradient-text text-sm font-extrabold tracking-tight">
                  PRIVATE VAULT
                </div>
                <div className="text-[9px] font-semibold uppercase tracking-widest text-muted-foreground/60">
                  E2EE · local-first
                </div>
              </div>
            </div>

            {/* Desktop Section Header (shown on desktop where sidebar already displays the brand logo) */}
            <div className="hidden md:flex items-center gap-3 select-none">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl border bg-primary/10 border-primary/25 text-primary shadow-inner">
                {sidebarTab === 'trash' ? (
                  <Trash2 className="h-5 w-5 text-red-400" />
                ) : sidebarTab === 'health' ? (
                  <ShieldAlert className="h-5 w-5 text-primary" />
                ) : sidebarTab === 'import_export' ? (
                  <Upload className="h-5 w-5 text-primary" />
                ) : (
                  <Shield className="h-5 w-5 text-primary" />
                )}
              </div>
              <div className="leading-tight">
                <h1 className="text-sm sm:text-base font-bold text-foreground/95 tracking-tight flex items-center gap-2">
                  <span>
                    {sidebarTab === 'trash'
                      ? 'Papelera de reciclaje'
                      : sidebarTab === 'health'
                      ? 'Auditoría de contraseñas'
                      : sidebarTab === 'import_export'
                      ? 'Importar y exportar datos'
                      : 'Caja Fuerte'}
                  </span>
                </h1>
                <div className="text-[11px] font-medium text-muted-foreground/70">
                  {sidebarTab === 'trash'
                    ? `${sidebarCounts.trash} elemento(s) en papelera`
                    : sidebarTab === 'vault'
                    ? `${sidebarCounts.active} contraseñas y secretos activos`
                    : 'Herramientas de seguridad'}
                </div>
              </div>
            </div>
          </div>

          {/* Right Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2.5">
            {/* User status pill */}
            <div className="flex h-8 items-center gap-1.5 sm:gap-2 rounded-md border border-border/30 bg-card/60 px-2.5 sm:px-3 text-[11px] sm:text-xs text-muted-foreground select-none">
              <span className="status-dot shrink-0" />
              <span className="font-semibold text-foreground/90 font-mono truncate max-w-[90px] sm:max-w-[140px]" title={username}>
                {username}
              </span>
            </div>

            <button
              type="button"
              onClick={onLock}
              className="p-2 rounded-md border border-border/40 bg-card/60 text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors"
              title="Bloquear vault"
            >
              <LockKeyhole className="h-4 w-4" />
            </button>
            <button
              id="tour-settings"
              type="button"
              onClick={onOpenSettings}
              className="p-2 rounded-md border border-border/40 bg-card/60 text-muted-foreground hover:text-foreground hover:bg-white/5 transition-colors"
              title="Ajustes"
            >
              <Settings className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 p-2 sm:px-3 rounded-md border border-border/40 bg-card/60 text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors text-xs font-semibold"
              title="Cerrar sesión"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </header>

        {/* Dynamic Inner views */}
        <main
          onClick={handleBackgroundClick}
          className={`flex-1 mx-auto w-full max-w-[1250px] px-4 py-3 sm:px-6 flex flex-col w-full min-h-0 ${isMobile ? 'overflow-visible' : 'h-[calc(100vh-80px)] overflow-hidden'}`}
        >
          
          {/* VAULT TAB & TRASH TAB VIEW */}
          {(sidebarTab === "vault" || sidebarTab === "trash") && (
            <div
              onClick={handleBackgroundClick}
              className={`flex gap-5 items-start flex-1 w-full min-h-0 ${isMobile ? 'overflow-visible' : 'h-full overflow-hidden'}`}
            >
              {/* Left: list column */}
              <div className={`space-y-3 flex-1 min-w-0 transition-all duration-300 ${isMobile ? 'h-auto overflow-visible' : 'h-full flex flex-col min-h-0 overflow-hidden'} ${selectedEntry ? 'hidden lg:block' : ''}`}>
              
              {/* Search and Action Toolbar */}
              <div className="flex flex-row items-center gap-2 w-full py-1.5 overflow-visible">

                {/* Search input */}
                <div id="tour-search" className="relative flex-1 flex items-center">
                  <Search className="pointer-events-none absolute left-2.5 sm:left-3.5 top-1/2 h-3.5 sm:h-4 w-3.5 sm:w-4 -translate-y-1/2 text-muted-foreground/60" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onFocus={() => setSearchFocused(true)}
                    onBlur={() => setTimeout(() => setSearchFocused(false), 200)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        saveSearchToHistory(query);
                      }
                    }}
                    placeholder={
                      sidebarTab === "trash"
                        ? "Buscar..."
                        : "Buscar por título, usuario..."
                    }
                    className="search-bar h-9 sm:h-11 pl-8 sm:pl-10 pr-10 sm:pr-12 rounded-lg w-full text-xs sm:text-sm"
                  />
                  <div className="absolute right-2.5 sm:right-3.5 top-1/2 -translate-y-1/2 z-10 flex items-center gap-1">
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery("")}
                        className="no-min-h icon-btn flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground hover:bg-zinc-800 hover:text-foreground transition-colors active:scale-95"
                        title="Limpiar búsqueda"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <HelpButton
                      title="Búsqueda de contraseñas"
                      description="🔍 Busca elementos en tu almacén.\n\nEscribe el título, el nombre de usuario o la URL para filtrar la lista al instante.\n\n💡 Historial: Al hacer clic en el buscador vacío, aparecerá una lista con tus búsquedas y accesos recientes."
                    />
                  </div>
                  {searchFocused && (
                    <div className="absolute top-full left-0 right-0 mt-1.5 z-50 rounded-xl border border-border/50 bg-card/95 backdrop-blur-md p-2 shadow-2xl max-h-[320px] overflow-y-auto animate-scale-in">
                      {query.trim() === "" ? (
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 px-2 py-1.5 flex items-center gap-1.5">
                            <History className="h-3 w-3" />
                            <span>Búsquedas recientes</span>
                          </div>
                          {searchHistory.length === 0 ? (
                            <div className="text-xs text-muted-foreground/50 px-3 py-2 italic text-center">
                              No hay búsquedas recientes
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              {searchHistory.map((item, index) => (
                                <div
                                  key={index}
                                  className="flex items-center justify-between rounded-lg px-2 py-1.5 hover:bg-accent/40 group/hist cursor-pointer transition-colors"
                                  onClick={() => {
                                    setQuery(item);
                                  }}
                                >
                                  <span className="text-xs text-foreground/80 font-medium truncate">{item}</span>
                                  <button
                                    type="button"
                                    onClick={(e) => handleRemoveFromHistory(e, item)}
                                    className="no-min-h p-1 rounded-md text-muted-foreground/60 hover:text-destructive hover:bg-destructive/10 opacity-100 md:opacity-0 md:group-hover/hist:opacity-100 transition-all"
                                  >
                                    <X className="h-3 w-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ) : (
                        <div>
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/60 px-2 py-1.5">
                            Resultados coincidentes
                          </div>
                          {matchingDropdownEntries.length === 0 ? (
                            <div className="text-xs text-muted-foreground/50 px-3 py-2 italic text-center">
                              Sin resultados para "{query}"
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              {matchingDropdownEntries.map((entry) => {
                                const renderDropSubtitle = () => {
                                  const type = entry.entryType ?? 'login';
                                  if (type === 'login') return entry.username || entry.url;
                                  if (type === 'note') return entry.notes ? (entry.notes.substring(0, 30) + '...') : '';
                                  if (type === 'card') return entry.cardNumber ? `•••• ${entry.cardNumber.replace(/\s/g, '').slice(-4)}` : '';
                                  if (type === 'identity') return entry.fullName || entry.idDocumentNumber;
                                  if (type === 'contact') return entry.phone || entry.username;
                                  return '';
                                };
                                return (
                                  <div
                                    key={entry.id}
                                    onClick={() => {
                                      setSelectedEntry(entry);
                                      saveSearchToHistory(query);
                                    }}
                                    className="flex items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-accent/40 cursor-pointer transition-colors"
                                  >
                                    <EntryIcon entry={entry} />
                                    <div className="min-w-0 flex-1 leading-tight">
                                      <div className="text-xs font-semibold text-foreground truncate">{entry.title}</div>
                                      <div className="text-[10px] text-muted-foreground/75 truncate mt-0.5 font-mono">
                                        {renderDropSubtitle()}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Add / Empty Trash Actions */}
                <div className="flex items-center gap-1 shrink-0">
                  {sidebarTab === "trash" ? (
                    <div className="flex items-center gap-1">
                      <HelpButton
                        title="Vaciar Papelera"
                        description="🔥 Elimina de forma permanente todos los elementos de la papelera.\n\n⚠️ Importante: Esta acción no se puede deshacer y los datos se borrarán definitivamente."
                      />
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            disabled={sidebarCounts.trash === 0}
                            variant="destructive"
                            className="h-9 sm:h-11 rounded-lg px-2 sm:px-4 text-[10px] sm:text-sm shrink-0"
                          >
                            <Trash2 className="h-4 w-4 mr-1 sm:mr-2" />
                            <span className="hidden sm:inline">Vaciar Papelera</span>
                            <span className="inline sm:hidden">Vaciar</span>
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>¿Vaciar la papelera?</AlertDialogTitle>
                            <AlertDialogDescription>
                              Esta acción eliminará de forma permanente todas las contraseñas que están en la papelera.
                              No se podrán recuperar.
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>Cancelar</AlertDialogCancel>
                            <AlertDialogAction onClick={onEmptyTrash} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                              Eliminar todo permanentemente
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  ) : (
                    <div id="tour-add-btn" className="flex items-center gap-1 shrink-0">
                      <HelpButton
                        title="Añadir Elemento"
                        description="🆕 Añade un elemento a tu caja fuerte.\n\n💡 Consejo: Puedes filtrar por tipo abajo (como Tarjetas, Notas, Logins o Wifi) para que el formulario de creación se abra adaptado a esa categoría."
                      />
                      {entryTypeFilter === "contact" ? (
                        <>
                          <Button
                            type="button"
                            onClick={() => setImportContactOpen(true)}
                            className="h-9 sm:h-11 rounded-lg px-2 sm:px-4 border border-border bg-card hover:bg-accent font-semibold text-[10px] sm:text-xs flex items-center gap-1 sm:gap-1.5 shrink-0"
                          >
                            <Smartphone className="h-4 w-4 text-primary" />
                            <span>Importar contacto</span>
                          </Button>
                          <button
                            onClick={openNew}
                            className="btn-primary-gradient flex h-9 sm:h-11 items-center justify-center gap-1 sm:gap-1.5 rounded-lg px-2 sm:px-5 text-xs sm:text-sm shrink-0"
                          >
                            <Plus className="h-4 w-4" />
                            <span className="font-semibold hidden sm:inline">Añadir manualmente</span>
                            <span className="font-semibold inline sm:hidden">Añadir</span>
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={openNew}
                          className="btn-primary-gradient flex h-9 sm:h-11 items-center justify-center gap-1 sm:gap-1.5 rounded-lg px-2 sm:px-5 text-xs sm:text-sm shrink-0"
                        >
                          <Plus className="h-4 w-4" />
                          <span className="font-semibold hidden sm:inline">{getAddButtonText()}</span>
                          <span className="font-semibold inline sm:hidden">Añadir</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>


              {/* Sorting and Category Filters Toolbar */}
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between border-t border-border/30 pt-2 pb-0 overflow-visible mt-1">
                {/* Category filters — GlassIcons 3D Bar */}
                <div id="tour-categories" className="flex flex-row flex-nowrap overflow-x-auto scrollbar-none gap-2 items-center w-full max-w-full sm:max-w-none pt-2 pb-3 overflow-y-visible">
                  <HelpButton
                    title="Filtro de Categorías"
                    description="📂 Filtra por tipo de elemento.\n\nHaz clic en las categorías (como Tarjetas, Notas, Logins o Wifi) para mostrar únicamente esos elementos y simplificar la navegación."
                    className="mr-1 shrink-0"
                  />
                  <GlassIcons
                    items={[
                      { id: "all", label: "Todos", icon: <Shield className="h-4 w-4" />, color: "shield" },
                      { id: "login", label: "Logins", icon: <CustomPasswordIcon className="h-4 w-4" />, color: "cyan" },
                      { id: "note", label: "Notas", icon: <CustomNoteIcon className="h-4 w-4" />, color: "lime" },
                      { id: "card", label: "Tarjetas", icon: <CustomCardIcon className="h-4 w-4" />, color: "orange" },
                      { id: "identity", label: "Identidades", icon: <CustomIdentityIcon className="h-4 w-4" />, color: "purple" },
                      { id: "contact", label: "Contactos", icon: <CustomContactIcon className="h-4 w-4" />, color: "emerald" },
                      { id: "wifi", label: "Wifi", icon: <Wifi className="h-4 w-4" />, color: "blue" },
                    ]}
                    activeId={entryTypeFilter}
                    onSelect={(id) => setEntryTypeFilter(id as any)}
                  />
                </div>
              </div>



              {/* Entries Area: In Trash mode, enclosed in red semi-transparent container; in normal mode, standard view */}
              {sidebarTab === "trash" ? (
                <div className="rounded-2xl border-2 border-red-500/40 bg-red-950/25 backdrop-blur-md p-3 sm:p-4 shadow-[0_0_35px_rgba(239,68,68,0.15)] flex-1 flex flex-col min-h-0 mt-2 animate-detail-slide-in">
                  <div className="flex items-center justify-between pb-2 mb-2 border-b border-red-500/25 text-red-300 text-xs font-semibold select-none">
                    <span className="flex items-center gap-2">
                      <Trash2 className="h-4 w-4 text-red-400" />
                      Elementos en papelera (eliminación definitiva tras 30 días)
                    </span>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-red-500/20 text-red-300 border border-red-500/30">
                      {filtered.length} {filtered.length === 1 ? 'elemento' : 'elementos'}
                    </span>
                  </div>

                  {filtered.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-red-500/40 bg-red-950/30 p-12 text-center animate-detail-slide-in flex flex-col items-center justify-center my-auto">
                      <Trash2 className="mb-3 h-10 w-10 text-red-400/70" />
                      <p className="text-sm font-bold text-red-200 mb-1">
                        {query ? `Sin coincidencias para "${query}".` : "La papelera está vacía."}
                      </p>
                      <p className="text-xs text-red-300/70 max-w-sm">
                        Las contraseñas o elementos que elimines se guardarán aquí protegidos durante 30 días antes de ser eliminados permanentemente.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Column Headers for Trash */}
                      <div className="flex items-center gap-1 sm:gap-2 py-2 text-[10px] font-bold uppercase tracking-wider text-red-300/70 border-b border-red-500/20 select-none">
                        <div className="w-8 flex items-center justify-center shrink-0">
                          <CustomCheckbox
                            checked={filtered.length > 0 && selectedIds.length === filtered.length}
                            onChange={onToggleSelectAll}
                          />
                        </div>
                        <div className="flex-1 flex items-center gap-2 sm:gap-4 px-2 sm:px-4 border border-transparent">
                          <div className="flex flex-1 items-center gap-2 sm:gap-4 min-w-0">
                            <div className="w-8 shrink-0" />
                            <button
                              type="button"
                              onClick={handleSortTitle}
                              className="flex items-center gap-1 hover:text-red-200 transition-colors uppercase font-bold text-left text-[9px] sm:text-[10px]"
                            >
                              <span>Título</span>
                              {sortField === "title" ? (
                                sortOrder === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronsUpDown className="h-3 w-3 opacity-40" />
                              )}
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={handleSortUpdated}
                            className="w-20 sm:w-40 text-left pl-2 flex items-center gap-1 hover:text-red-200 transition-colors uppercase font-bold text-[9px] sm:text-[10px] shrink-0"
                          >
                            <span className="truncate">{isMobile ? "Act." : "Última utilización"}</span>
                            {sortField === "updatedAt" ? (
                              sortOrder === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronsUpDown className="h-3 w-3 opacity-40 shrink-0" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={handleSortUsername}
                            className="w-16 sm:w-32 text-left pl-2 flex items-center gap-1 hover:text-red-200 transition-colors uppercase font-bold text-[9px] sm:text-[10px] shrink-0"
                          >
                            <span>Usuario</span>
                            {sortField === "username" ? (
                              sortOrder === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronsUpDown className="h-3 w-3 opacity-40 shrink-0" />
                            )}
                          </button>
                          <div className="w-8 shrink-0" />
                        </div>
                      </div>

                      {/* Virtualized list inside red container */}
                      <EntryList
                        entries={filtered}
                        username={username}
                        inTrash={true}
                        selectedIds={selectedIds}
                        selectedEntry={selectedEntry}
                        isMobile={isMobile}
                        onToggleSelect={onToggleSelect}
                        onSelectEntry={(entry) => {
                          if (selectedEntry && selectedEntry.id === entry.id) {
                            closeSelectedEntry();
                          } else {
                            setSelectedEntry(entry);
                          }
                        }}
                        onDelete={(entry) => {
                          setDeleting(entry);
                        }}
                        onRestore={(id) => {
                          onRestore(id);
                          if (selectedEntry && selectedEntry.id === id) {
                            closeSelectedEntry();
                          }
                        }}
                        onCopyPassword={(val, label) => void handleCopy(label, val)}
                        onCopyUsername={(val, label) => void handleCopy(label, val)}
                        onOpenMenu={(e, ent) => handleOpenMenu(e, ent)}
                        onBackgroundClick={handleBackgroundClick}
                        footer={
                          <div className="flex items-center justify-between text-xs text-red-300/70 py-4 mt-6 border-t border-red-500/20 shrink-0 select-none">
                            <span>
                              Mostrando <strong className="text-red-200">{filtered.length}</strong>{" "}
                              {filtered.length === 1 ? "elemento eliminado" : "elementos eliminados"}
                            </span>
                            <span className="flex items-center gap-1">
                              <HelpButton
                                title="Papelera"
                                description="🗑️ Historial de elementos eliminados.\n\n- Restaurar: Abre el editor de un elemento en la papelera para restablecerlo.\n- Borrado automático: Los elementos se eliminan definitivamente tras 30 días."
                              />
                              <span>Papelera de reciclaje</span>
                            </span>
                          </div>
                        }
                      />
                    </>
                  )}
                </div>
              ) : (
                <>
                  {/* Column Headers */}
                  {filtered.length > 0 && (
                    <div className="flex items-center gap-1 sm:gap-2 py-2 text-[10px] font-bold uppercase tracking-wider text-muted-foreground/50 border-b border-border/20 mt-2 select-none">
                      <div className="w-8 flex items-center justify-center shrink-0">
                        <CustomCheckbox
                          checked={filtered.length > 0 && selectedIds.length === filtered.length}
                          onChange={onToggleSelectAll}
                        />
                      </div>
                      
                      <div className="flex-1 flex items-center gap-2 sm:gap-4 px-2 sm:px-4 border border-transparent">
                        <div className="flex flex-1 items-center gap-2 sm:gap-4 min-w-0">
                          <div className="w-8 shrink-0" />
                          <button
                            type="button"
                            onClick={handleSortTitle}
                            className="flex items-center gap-1 hover:text-foreground transition-colors uppercase font-bold text-left text-[9px] sm:text-[10px]"
                          >
                            <span>Título</span>
                            {sortField === "title" ? (
                              sortOrder === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                            ) : (
                              <ChevronsUpDown className="h-3 w-3 opacity-40" />
                            )}
                          </button>
                        </div>
                        
                        <button
                          type="button"
                          onClick={handleSortUpdated}
                          className="w-20 sm:w-40 text-left pl-2 flex items-center gap-1 hover:text-foreground transition-colors uppercase font-bold text-[9px] sm:text-[10px] shrink-0"
                        >
                          <span className="truncate">{isMobile ? "Act." : "Última utilización"}</span>
                          {sortField === "updatedAt" ? (
                            sortOrder === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronsUpDown className="h-3 w-3 opacity-40 shrink-0" />
                          )}
                        </button>
                        
                        <button
                          type="button"
                          onClick={handleSortUsername}
                          className="w-16 sm:w-32 text-left pl-2 flex items-center gap-1 hover:text-foreground transition-colors uppercase font-bold text-[9px] sm:text-[10px] shrink-0"
                        >
                          <span>Usuario</span>
                          {sortField === "username" ? (
                            sortOrder === "asc" ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronsUpDown className="h-3 w-3 opacity-40 shrink-0" />
                          )}
                        </button>
                        
                        <div className="w-8 shrink-0" />
                      </div>
                    </div>
                  )}

                  {/* Virtualized list of entries */}
                  {filtered.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border/50 bg-card/10 p-16 text-center animate-detail-slide-in flex flex-col items-center justify-center">
                      <Search className="mb-3 h-8 w-8 text-muted-foreground/30" />
                      <p className="text-sm text-muted-foreground mb-4">
                        {query
                          ? `Sin coincidencias para "${query}".`
                          : `No hay ${entryTypeFilter === "all" ? "elementos" : entryTypeFilter === "login" ? "logins" : entryTypeFilter === "note" ? "notas" : entryTypeFilter === "card" ? "tarjetas" : entryTypeFilter === "identity" ? "identidades" : entryTypeFilter === "contact" ? "contactos" : entryTypeFilter === "wifi" ? "redes wifi" : "elementos"} en esta sección.`}
                      </p>
                      {!query && entryTypeFilter !== "all" && (
                        <div className="flex flex-col sm:flex-row items-center gap-2">
                          <Button
                            onClick={openNew}
                            className="btn-primary-gradient h-10 px-5 rounded-lg text-sm font-semibold flex items-center gap-2"
                          >
                            <Plus className="h-4 w-4" />
                            <span>{getAddButtonText()}</span>
                          </Button>
                          {entryTypeFilter === "contact" && (
                            <Button
                              onClick={() => setImportContactOpen(true)}
                              variant="outline"
                              className="h-10 px-5 rounded-lg text-sm border-zinc-800 hover:bg-zinc-900/60 font-semibold flex items-center gap-2"
                            >
                              <Upload className="h-4 w-4" />
                              Importar contacto
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <EntryList
                      entries={filtered}
                      username={username}
                      inTrash={false}
                      selectedIds={selectedIds}
                      selectedEntry={selectedEntry}
                      isMobile={isMobile}
                      onToggleSelect={onToggleSelect}
                      onSelectEntry={(entry) => {
                        if (selectedEntry && selectedEntry.id === entry.id) {
                          closeSelectedEntry();
                        } else {
                          setSelectedEntry(entry);
                        }
                      }}
                      onDelete={(entry) => {
                        onDelete(entry.id, false);
                        if (selectedEntry && selectedEntry.id === entry.id) {
                          closeSelectedEntry();
                        }
                      }}
                      onRestore={(id) => {
                        onRestore(id);
                        if (selectedEntry && selectedEntry.id === id) {
                          closeSelectedEntry();
                        }
                      }}
                      onCopyPassword={(val, label) => void handleCopy(label, val)}
                      onCopyUsername={(val, label) => void handleCopy(label, val)}
                      onOpenMenu={(e, ent) => handleOpenMenu(e, ent)}
                      onBackgroundClick={handleBackgroundClick}
                      footer={
                        <div className="flex items-center justify-between text-xs text-muted-foreground/60 py-4 mt-6 border-t border-border/20 shrink-0 select-none">
                          <span>
                            Mostrando <strong className="text-foreground">{filtered.length}</strong>{" "}
                            {filtered.length === 1 ? "entrada" : "entradas"}
                          </span>
                          <span className="flex items-center gap-1">
                            <HelpButton
                              title="Caja Fuerte"
                              description="🛡️ Tu almacén cifrado localmente con AES-GCM-256.\n\n- Detalles: Haz clic en cualquier fila para ver los campos, revelar contraseñas o editarlos.\n- Seguridad local: Todo el cifrado ocurre en tu ordenador antes de enviar datos al servidor."
                            />
                            <span>Caja Fuerte Cifrada</span>
                          </span>
                        </div>
                      }
                    />
                  )}
                </>
              )}
              </div>{/* end left list column */}

              {/* Right: Entry Detail Panel */}
              {selectedEntry && (
                <EntryDetailPanel
                  entry={selectedEntry}
                  folders={folders}
                  vaultKey={vaultKey}
                  isClosing={isClosingEntry}
                  onClose={closeSelectedEntry}
                  onEdit={() => { setEditing(selectedEntry); setDialogOpen(true); }}
                  onDelete={() => {
                    if (sidebarTab === "trash" || !!selectedEntry.deletedAt) {
                      setDeleting(selectedEntry);
                    } else {
                      onDelete(selectedEntry.id, false);
                      closeSelectedEntry();
                    }
                  }}
                  onRestore={() => {
                    onRestore(selectedEntry.id);
                    closeSelectedEntry();
                  }}
                  onCopy={handleCopy}
                  onOpenAttachment={() => { setEditing(selectedEntry); setDialogAutoOpenAttachment(true); setDialogOpen(true); }}
                  onVersionHistory={() => setVersionHistoryEntry(selectedEntry)}
                  isMobile={isMobile}
                  inTrash={sidebarTab === "trash" || !!selectedEntry.deletedAt}
                />
              )}
            </div>
          )}


          {/* INLINE PASSWORD HEALTH VIEW */}
          {sidebarTab === "health" && (
            <div className="flex gap-5 items-start flex-1 w-full min-h-0 overflow-hidden animate-detail-slide-in">
              {/* Left: Health panel content (scrollable) */}
              <div className="flex-1 overflow-y-auto min-h-0 pr-1 h-full">
                <React.Suspense fallback={null}>
                  <PasswordHealthPanel
                    inline
                    entries={sidebarCounts.activeList}
                    onEditEntry={setSelectedEntry}
                  />
                </React.Suspense>
              </div>

              {/* Right: Entry Detail Panel */}
              {selectedEntry && (
                <EntryDetailPanel
                  entry={selectedEntry}
                  folders={folders}
                  vaultKey={vaultKey}
                  isClosing={isClosingEntry}
                  onClose={closeSelectedEntry}
                  onEdit={() => { setEditing(selectedEntry); setDialogOpen(true); }}
                  onDelete={() => {
                    onDelete(selectedEntry.id, false);
                    closeSelectedEntry();
                  }}
                  onCopy={handleCopy}
                  onOpenAttachment={() => { setEditing(selectedEntry); setDialogAutoOpenAttachment(true); setDialogOpen(true); }}
                  onVersionHistory={() => setVersionHistoryEntry(selectedEntry)}
                  isMobile={isMobile}
                />
              )}
            </div>
          )}

          {/* INLINE IMPORT / EXPORT VIEW */}
          {sidebarTab === "import_export" && (
            <div className="flex-1 overflow-y-auto min-h-0 pr-1 w-full flex justify-center animate-detail-slide-in">
              <div className="w-full max-w-2xl bg-card border border-border/60 rounded-xl p-6 shadow-xl space-y-6">
                <div>
                  <h2 className="text-lg font-bold text-foreground flex items-center gap-2">
                    <Upload className="h-5 w-5 text-primary" />
                    <span>Importar / Exportar Datos</span>
                    <HelpButton
                      title="Importación y Exportación"
                      description="📦 Importación y exportación de datos.\n\n- Importar: Selecciona tu origen de datos para importar de manera ágil desde otras aplicaciones o texto plano.\n- Exportar: Descarga tus credenciales. Tienes dos formatos disponibles: texto plano legible o formato compatible para otros gestores."
                    />
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Gestiona la migración y copia de tus credenciales.
                  </p>
                </div>

                <div className="space-y-4">
                  {/* Import card */}
                  <div className="border border-border/60 bg-background/40 p-5 rounded-lg space-y-3 relative">
                    <div className="flex items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-foreground">Importar Credenciales</h3>
                      <HelpButton
                        title="Importar Credenciales"
                        description="📥 Migra tus contraseñas desde otras fuentes.\n\n- Desde CSV: Carga un archivo .csv exportado de Bitwarden, NordPass, Chrome, Safari u otros gestores.\n- Texto libre (Heurístico): Pega notas o texto plano sin formato y nuestro analizador inteligente extraerá usuarios, claves y servicios."
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Elige el origen desde el cual te gustaría importar tus credenciales (CSV de otros gestores o texto desestructurado).
                    </p>
                    <div className="relative">
                      <input
                        ref={csvInputRef}
                        type="file"
                        accept=".csv,.json,text/csv,text/plain,application/json,application/vnd.ms-excel"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void onImportCsv(f);
                          e.currentTarget.value = "";
                        }}
                      />
                      <Button
                        disabled={importing}
                        onClick={() => setImportDropdownOpen(!importDropdownOpen)}
                        className="h-10 px-5 rounded-lg flex items-center gap-2"
                      >
                        {importing ? "Importando..." : "Importar..."}
                        <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${importDropdownOpen ? "rotate-180" : ""}`} />
                      </Button>

                      {importDropdownOpen && (
                        <>
                          <div className="fixed inset-0 z-40" onClick={() => setImportDropdownOpen(false)} />
                          <div className="absolute left-0 mt-2 w-72 rounded-xl border border-border bg-card/95 backdrop-blur-md p-2 shadow-2xl z-50 animate-scale-in">
                            <button
                              onClick={() => {
                                setImportDropdownOpen(false);
                                if (csvInputRef.current) csvInputRef.current.click();
                              }}
                              className="w-full text-left px-3 py-2 rounded-lg hover:bg-accent/60 transition-colors flex flex-col border-b border-border/40"
                            >
                              <span className="text-xs font-semibold text-foreground">Desde un archivo gestor (.csv)</span>
                              <span className="text-[10px] text-muted-foreground">Bitwarden, NordPass, Chrome, Safari, etc.</span>
                            </button>
                            <button
                              onClick={() => {
                                setImportDropdownOpen(false);
                                setTextImportOpen(true);
                              }}
                              className="w-full text-left px-3 py-2 rounded-lg hover:bg-accent/60 transition-colors flex flex-col"
                            >
                              <span className="text-xs font-semibold text-primary">Texto libre (Heurístico)</span>
                              <span className="text-[10px] text-muted-foreground">Pega notas o textos desestructurados</span>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Smart Deduplication card */}
                  <div className="border border-primary/30 bg-primary/[0.04] p-5 rounded-lg space-y-3 relative">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-primary shrink-0" />
                      <h3 className="text-sm font-semibold text-foreground">Fusión Inteligente de Duplicados</h3>
                      <HelpButton
                        title="Fusión Inteligente de Duplicados"
                        description="✨ Analiza todo tu almacén en busca de contraseñas, notas, tarjetas e identidades repetidas.\n\n- Conserva la opción más actual automáticamente.\n- Preserva el historial: Si una contraseña cambió, la clave anterior se guarda en el historial de la entrada.\n- Unifica campos: Si un duplicado tiene notas, url o datos adicionales, se combinan sin perder nada."
                      />
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Si has importado datos desde NordPass o varios archivos y tienes registros duplicados en tu almacén, Private Vault analiza y unifica cada grupo seleccionando la versión más reciente, fusionando campos complementarios y guardando las claves anteriores en el historial de contraseñas.
                    </p>
                    {onDeduplicate && (
                      <Button
                        type="button"
                        onClick={() => void onDeduplicate()}
                        className="btn-primary-gradient h-10 px-5 rounded-lg text-xs font-semibold flex items-center gap-2"
                      >
                        <RefreshCw className="h-4 w-4" />
                        <span>Analizar y fusionar duplicados ahora</span>
                      </Button>
                    )}
                  </div>

                  {/* Export card */}
                  <div className="border border-border/60 bg-background/40 p-5 rounded-lg space-y-4">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <h3 className="text-sm font-semibold text-foreground text-destructive">Exportar Caja Fuerte</h3>
                        <HelpButton
                          title="Exportar Caja Fuerte"
                          description="📤 Guarda una copia de tus contraseñas en tu equipo.\n\n- Texto Plano: Descarga todas tus entradas en un documento desprotegido. ¡Elimínalo tras su uso!\n- Formato Compatible: Genera un archivo estandarizado listo para importar en otros gestores de contraseñas."
                        />
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Elige el formato de exportación. Recuerda borrar el archivo descargado tras su uso por seguridad.
                      </p>
                    </div>
                    
                    <div className="flex flex-col sm:flex-row gap-3">
                      <Button
                        disabled={entries.length === 0}
                        onClick={() => onExportCsv('compatible')}
                        className="h-10 px-5 rounded-lg flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
                      >
                        Exportar Credenciales (Bitwarden, NordPass, Apple...)
                      </Button>
                    </div>

                    <AlertDialog open={exportFormat !== null} onOpenChange={(open) => { if (!open) setExportFormat(null); }}>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>¿Confirmar exportación?</AlertDialogTitle>
                          <AlertDialogDescription>
                            {exportFormat === 'plain' ? (
                              <span>Se exportarán <strong>todos los campos</strong> (incluyendo contraseñas, notas, identidades, contactos y tarjetas) en texto plano legible sin ningún tipo de cifrado.</span>
                            ) : (
                              <span>Se exportará un CSV estructurado con columnas estándar (name, url, username, password, note, folder) compatible con NordPass y Bitwarden.</span>
                            )}
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel onClick={() => setExportFormat(null)}>Cancelar</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => {
                              if (exportFormat) {
                                onExportCsv(exportFormat);
                                setExportFormat(null);
                              }
                            }}
                            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                          >
                            Sí, exportar
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </div>
              </div>
            </div>
          )}

        </main>
      </div>

      {/* Entry Dialog overlay */}
      {dialogOpen && (
        <React.Suspense fallback={null}>
          <EntryDialog
            open={dialogOpen}
            onOpenChange={(open) => {
              setDialogOpen(open);
              if (!open) setDialogAutoOpenAttachment(false);
            }}
            entry={editing}
            folders={folders}
            onCreateFolder={onCreateFolder}
            onSave={async (savedEntry) => {
              await onSave(savedEntry);
              if (selectedEntry && selectedEntry.id === savedEntry.id) {
                setSelectedEntry(savedEntry);
              }
            }}
            onDelete={(id) => {
              onDelete(id, false);
              if (selectedEntry && selectedEntry.id === id) {
                closeSelectedEntry();
              }
            }}
            vaultKey={vaultKey}
            autoOpenAttachment={dialogAutoOpenAttachment}
          />
        </React.Suspense>
      )}

      {textImportOpen && (
        <React.Suspense fallback={null}>
          <TextImportDialog
            open={textImportOpen}
            onOpenChange={setTextImportOpen}
            onImport={(parsed) => {
              if (onImportParsedEntries) {
                void onImportParsedEntries(parsed, "Importación Texto");
              }
            }}
          />
        </React.Suspense>
      )}

      {/* Password Generator Panel */}
      {sidebarGeneratorOpen && (
        <React.Suspense fallback={null}>
          <PasswordGeneratorPanel
            open={sidebarGeneratorOpen}
            onOpenChange={setSidebarGeneratorOpen}
          />
        </React.Suspense>
      )}

      {/* Manual Dialog */}
      {manualOpen && (
        <React.Suspense fallback={null}>
          <ManualDialog
            open={manualOpen}
            onOpenChange={setManualOpen}
            username={username}
            onStartTour={onStartTour}
          />
        </React.Suspense>
      )}

      {/* Item Delete confirmation (for Trash permanent deletes) */}
      <AlertDialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar permanentemente "{deleting?.title}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción no se puede deshacer. La entrada se borrará definitivamente de tu base de datos segura.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleting) {
                  onDelete(deleting.id, true);
                  if (selectedEntry && selectedEntry.id === deleting.id) {
                    closeSelectedEntry();
                  }
                }
                setDeleting(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar Permanentemente
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Floating selection bar */}
      {selectedIds.length > 0 && (
        <div className="fixed bottom-[calc(1.5rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 bg-zinc-900/90 border border-zinc-800 text-zinc-100 px-4 py-2.5 rounded-full shadow-2xl backdrop-blur-md animate-detail-slide-in">
          <span className="text-xs font-semibold font-mono text-zinc-400 bg-zinc-800/80 px-2 py-0.5 rounded-full">
            {selectedIds.length} seleccionados
          </span>
          {sidebarTab === "trash" ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <button title="Eliminar seleccionados" className="p-2 rounded-full text-zinc-400 hover:text-destructive hover:bg-destructive/10 transition-colors">
                  <Trash2 className="h-4 w-4" />
                </button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>¿Eliminar {selectedIds.length} elementos permanentemente?</AlertDialogTitle>
                  <AlertDialogDescription>Esta acción no se puede deshacer.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                  <AlertDialogAction onClick={handleBatchDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                    Eliminar permanentemente
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  setMoveEntryIds(selectedIds);
                  setTargetMoveFolderId(null);
                  setInlineMoveFolderName('');
                  setMoveFolderDialogOpen(true);
                }}
                title="Mover a carpeta"
                className="flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <FolderInput className="h-3.5 w-3.5 text-primary" />
                <span>Mover a carpeta</span>
              </button>
              <button onClick={handleBatchDelete} title="Mover a papelera" className="p-2 rounded-full text-zinc-400 hover:text-destructive hover:bg-destructive/10 transition-colors cursor-pointer">
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}
          <span className="text-zinc-700">|</span>
          <button
            onClick={() => setSelectedIds([])}
            title="Cancelar selección"
            className="p-2 rounded-full text-zinc-400 hover:text-zinc-200 hover:bg-zinc-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Context Menu Overlay */}
      {menuAnchor && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setMenuAnchor(null)} />
          <div
            className="fixed z-50 w-52 rounded-xl border border-zinc-800 bg-zinc-950/95 backdrop-blur-md p-1.5 shadow-2xl text-foreground animate-scale-in"
            style={{ top: `${menuAnchor.y}px`, left: `${menuAnchor.x}px` }}
          >
            {renderMenuItems(menuAnchor.entry)}
          </div>
        </>
      )}

      {/* Create Folder Dialog */}
      <Dialog open={createFolderDialogOpen} onOpenChange={setCreateFolderDialogOpen}>
        <DialogContent className="max-w-md bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <FolderPlus className="h-5 w-5 text-primary" />
              <span>Nueva carpeta</span>
            </DialogTitle>
            <DialogDescription className="text-zinc-400 text-xs">
              Introduce el nombre de la carpeta organizativa (1-100 caracteres).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const trimmed = newFolderName.trim();
              if (!trimmed || trimmed.length > 100) {
                toast.error('El nombre debe tener entre 1 y 100 caracteres');
                return;
              }
              if (folders.some(f => f.name.toLowerCase() === trimmed.toLowerCase())) {
                toast.error(`Ya existe una carpeta con el nombre "${trimmed}"`);
                return;
              }
              try {
                if (onCreateFolder) {
                  await onCreateFolder(trimmed);
                }
                setCreateFolderDialogOpen(false);
                setNewFolderName('');
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Error al crear carpeta');
              }
            }}
            className="space-y-4 pt-2"
          >
            <Input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Ej. Personal, Trabajo, Finanzas..."
              maxLength={100}
              autoFocus
              className="bg-zinc-900 border-zinc-700 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setCreateFolderDialogOpen(false)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-primary text-primary-foreground font-semibold">
                Crear carpeta
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Rename Folder Dialog */}
      <Dialog open={!!folderToRename} onOpenChange={(open) => !open && setFolderToRename(null)}>
        <DialogContent className="max-w-md bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <Pencil className="h-5 w-5 text-primary" />
              <span>Renombrar carpeta</span>
            </DialogTitle>
            <DialogDescription className="text-zinc-400 text-xs">
              Modifica el nombre de la carpeta. No afectará a ninguna de sus entradas.
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!folderToRename) return;
              const trimmed = renameFolderName.trim();
              if (!trimmed || trimmed.length > 100) {
                toast.error('El nombre debe tener entre 1 y 100 caracteres');
                return;
              }
              if (folders.some(f => f.id !== folderToRename.id && f.name.toLowerCase() === trimmed.toLowerCase())) {
                toast.error(`Ya existe una carpeta con el nombre "${trimmed}"`);
                return;
              }
              try {
                if (onRenameFolder) {
                  await onRenameFolder(folderToRename.id, trimmed);
                }
                setFolderToRename(null);
              } catch (err) {
                toast.error(err instanceof Error ? err.message : 'Error al renombrar carpeta');
              }
            }}
            className="space-y-4 pt-2"
          >
            <Input
              value={renameFolderName}
              onChange={(e) => setRenameFolderName(e.target.value)}
              maxLength={100}
              autoFocus
              className="bg-zinc-900 border-zinc-700 text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setFolderToRename(null)}>
                Cancelar
              </Button>
              <Button type="submit" className="bg-primary text-primary-foreground font-semibold">
                Guardar nombre
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Folder Dialog (Default: keep entries in 'Sin carpeta'; optional: also move entries to Trash) */}
      <AlertDialog
        open={!!folderToDelete}
        onOpenChange={(open) => {
          if (!open) {
            setFolderToDelete(null);
            setDeleteFolderWithEntries(false);
          }
        }}
      >
        <AlertDialogContent className="bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-xl">
          {(() => {
            const folderCount = folderToDelete ? (sidebarCounts.byFolder.get(folderToDelete.id) || 0) : 0;
            return (
              <>
                <AlertDialogHeader>
                  <AlertDialogTitle className="text-red-400 font-bold flex items-center gap-2">
                    <Trash2 className="h-5 w-5" />
                    <span>¿Eliminar carpeta "{folderToDelete?.name}"?</span>
                  </AlertDialogTitle>
                  <AlertDialogDescription className="text-zinc-400 text-xs leading-relaxed">
                    {folderCount === 0
                      ? 'Esta carpeta está vacía y se eliminará inmediatamente.'
                      : `Esta carpeta contiene ${folderCount} ${folderCount === 1 ? 'entrada' : 'entradas'}. Elige qué hacer con ellas:`}
                  </AlertDialogDescription>
                </AlertDialogHeader>

                {folderCount > 0 && (
                  <div className="space-y-2 py-2">
                    <button
                      type="button"
                      onClick={() => setDeleteFolderWithEntries(false)}
                      className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                        !deleteFolderWithEntries
                          ? 'border-emerald-500/70 bg-emerald-500/10 text-zinc-100'
                          : 'border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>Conservar las {folderCount} {folderCount === 1 ? 'entrada' : 'entradas'} en "Sin carpeta"</span>
                        {!deleteFolderWithEntries && <Check className="h-4 w-4 text-emerald-400 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1">
                        Opción por defecto (recomendada). Solo se borra la carpeta; tus contraseñas y notas siguen intactas.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteFolderWithEntries(true)}
                      className={`w-full text-left p-3 rounded-lg border transition-all cursor-pointer ${
                        deleteFolderWithEntries
                          ? 'border-red-500/70 bg-red-500/10 text-red-100'
                          : 'border-zinc-800 bg-zinc-900/50 text-zinc-400 hover:bg-zinc-900'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>Eliminar también las {folderCount} {folderCount === 1 ? 'entrada' : 'entradas'} (mover a la Papelera)</span>
                        {deleteFolderWithEntries && <Check className="h-4 w-4 text-red-400 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-zinc-400 mt-1">
                        Las entradas pasarán a la Papelera (recuperables durante 30 días antes del borrado definitivo).
                      </p>
                    </button>
                  </div>
                )}

                <AlertDialogFooter>
                  <AlertDialogCancel
                    onClick={() => {
                      setFolderToDelete(null);
                      setDeleteFolderWithEntries(false);
                    }}
                  >
                    Cancelar
                  </AlertDialogCancel>
                  <AlertDialogAction
                    onClick={async () => {
                      if (!folderToDelete) return;
                      try {
                        if (onDeleteFolder) {
                          await onDeleteFolder(folderToDelete.id, { deleteEntries: deleteFolderWithEntries });
                        }
                        if (selectedFolder === folderToDelete.id) {
                          setSelectedFolder('all');
                        }
                        if (deleteFolderWithEntries && selectedEntry?.folderId === folderToDelete.id) {
                          closeSelectedEntry();
                        }
                        setFolderToDelete(null);
                        setDeleteFolderWithEntries(false);
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : 'Error al eliminar carpeta');
                      }
                    }}
                    className="bg-destructive hover:bg-destructive/90 text-destructive-foreground font-semibold"
                  >
                    {deleteFolderWithEntries && folderCount > 0 ? 'Eliminar carpeta y entradas' : 'Eliminar solo carpeta'}
                  </AlertDialogAction>
                </AlertDialogFooter>
              </>
            );
          })()}
        </AlertDialogContent>
      </AlertDialog>

      {/* Move Entries to Folder Dialog */}
      <Dialog open={moveFolderDialogOpen} onOpenChange={setMoveFolderDialogOpen}>
        <DialogContent className="max-w-md bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <FolderInput className="h-5 w-5 text-primary" />
              <span>Mover {moveEntryIds.length} {moveEntryIds.length === 1 ? 'entrada' : 'entradas'}</span>
            </DialogTitle>
            <DialogDescription className="text-zinc-400 text-xs">
              Selecciona la carpeta de destino o crea una nueva al instante.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 py-3 max-h-60 overflow-y-auto custom-scrollbar">
            {/* Sin carpeta option */}
            <button
              type="button"
              onClick={() => setTargetMoveFolderId(null)}
              className={`w-full flex items-center justify-between p-2.5 rounded-lg border text-xs font-medium transition-all ${
                targetMoveFolderId === null
                  ? 'border-primary bg-primary/10 text-primary'
                  : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:bg-zinc-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <FolderMinus className="h-4 w-4" />
                Sin carpeta
              </span>
              {targetMoveFolderId === null && <Check className="h-4 w-4 text-primary" />}
            </button>

            {/* List existing folders */}
            {folders.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setTargetMoveFolderId(f.id)}
                className={`w-full flex items-center justify-between p-2.5 rounded-lg border text-xs font-medium transition-all ${
                  targetMoveFolderId === f.id
                    ? 'border-primary bg-primary/10 text-primary'
                    : 'border-zinc-800 bg-zinc-900/50 text-zinc-300 hover:bg-zinc-800'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Folder className="h-4 w-4" />
                  {f.name}
                </span>
                {targetMoveFolderId === f.id && <Check className="h-4 w-4 text-primary" />}
              </button>
            ))}
          </div>

          {onCreateFolder && (
            <div className="flex items-center gap-2 pt-1">
              <Input
                value={inlineMoveFolderName}
                onChange={(e) => setInlineMoveFolderName(e.target.value)}
                placeholder="Nueva carpeta rápida..."
                maxLength={100}
                className="h-8 text-xs bg-zinc-900 border-zinc-800"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!inlineMoveFolderName.trim()}
                onClick={async () => {
                  const trimmed = inlineMoveFolderName.trim();
                  if (!trimmed) return;
                  try {
                    const created = await onCreateFolder(trimmed);
                    setTargetMoveFolderId(created.id);
                    setInlineMoveFolderName('');
                  } catch {
                    // toast handled by onCreateFolder
                  }
                }}
                className="h-8 px-2.5 text-xs shrink-0"
              >
                <FolderPlus className="h-3.5 w-3.5 mr-1" />
                Crear
              </Button>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-800">
            <Button type="button" variant="outline" onClick={() => setMoveFolderDialogOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={async () => {
                try {
                  if (onMoveToFolder && moveEntryIds.length > 0) {
                    await onMoveToFolder(moveEntryIds, targetMoveFolderId);
                  }
                  setSelectedIds([]);
                  setMoveEntryIds([]);
                  setMoveFolderDialogOpen(false);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Error al mover entradas');
                }
              }}
              className="bg-primary text-primary-foreground font-semibold"
            >
              Confirmar mover
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Password History Dialog */}
      <Dialog open={showHistoryDialog} onOpenChange={setShowHistoryDialog}>
        <DialogContent className="max-w-md bg-zinc-950 border border-zinc-800 text-zinc-100 rounded-xl">
          <DialogHeader>
            <DialogTitle className="text-base font-bold flex items-center gap-2">
              <History className="h-5 w-5 text-primary" />
              <span>Historial de contraseñas</span>
            </DialogTitle>
            <DialogDescription className="text-zinc-400 text-xs">
              Historial de las últimas contraseñas guardadas para <span className="font-semibold text-zinc-200">{historyDialogEntry?.title}</span>.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-3 max-h-[300px] overflow-y-auto pr-1">
            {!historyDialogEntry?.passwordHistory || historyDialogEntry.passwordHistory.length === 0 ? (
              <div className="text-xs text-muted-foreground/60 italic text-center py-6">
                No hay contraseñas anteriores registradas para esta entrada.
              </div>
            ) : (
              <div className="divide-y divide-zinc-900/60">
                {historyDialogEntry.passwordHistory.map((h, i) => (
                  <HistoryItemRow key={i} historyItem={h} />
                ))}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {versionHistoryEntry && (
        <React.Suspense fallback={null}>
          <EntryVersionHistoryDialog
            open={!!versionHistoryEntry}
            onOpenChange={(o) => !o && setVersionHistoryEntry(null)}
            entry={versionHistoryEntry}
            vaultKey={vaultKey}
            onRestored={(restored) => {
              onEntryRestored?.(restored);
              if (selectedEntry?.id === restored.id) {
                setSelectedEntry(restored);
              }
            }}
          />
        </React.Suspense>
      )}

      {/* Import Contact Dialog */}
      <Dialog open={importContactOpen} onOpenChange={setImportContactOpen}>
        <DialogContent className="dialog-glass border border-border/40 text-foreground max-w-md rounded-lg p-6">
          <DialogHeader>
            <DialogTitle className="text-lg font-bold gradient-text">Importar Contactos</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground leading-relaxed">
              Puedes importar contactos directamente desde la agenda de tu dispositivo móvil o subiendo un archivo de tarjeta de contacto (.vcf).
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-3 my-4">
            <Button
              onClick={handleNativeImport}
              variant="outline"
              className="h-12 justify-start px-4 gap-3 border-zinc-800 hover:bg-zinc-900/60 font-semibold w-full"
            >
              <Smartphone className="h-5 w-5 text-primary" />
              <div className="text-left leading-tight">
                <div className="text-sm">Importar desde agenda móvil</div>
                <div className="text-[10px] text-muted-foreground font-normal">Compatible con Android y navegadores móviles modernos</div>
              </div>
            </Button>

            <Button
              onClick={() => fileInputRef.current?.click()}
              variant="outline"
              className="h-12 justify-start px-4 gap-3 border-zinc-800 hover:bg-zinc-900/60 font-semibold w-full"
            >
              <Upload className="h-5 w-5 text-primary" />
              <div className="text-left leading-tight">
                <div className="text-sm">Subir archivo de contactos (.vcf)</div>
                <div className="text-[10px] text-muted-foreground font-normal">Exporta contactos desde la agenda de tu iOS o Android a .vcf y súbelo aquí</div>
              </div>
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".vcf,text/vcard,text/x-vcard,text/plain"
              className="hidden"
              onChange={handleVcfImport}
            />
          </div>

          <div className="flex justify-end mt-4">
            <Button size="sm" variant="ghost" onClick={() => setImportContactOpen(false)} className="rounded-lg">
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Bug Report Dialog */}
      {bugReportOpen && (
        <React.Suspense fallback={null}>
          <BugReportDialog open={bugReportOpen} onOpenChange={setBugReportOpen} />
        </React.Suspense>
      )}

    </div>
  );
}

// ── Helper parser for vCard (.vcf) ─────────────────────────────────────────
function parseVcfContacts(vcfText: string): Omit<VaultEntry, "id">[] {
  const contacts: Omit<VaultEntry, "id">[] = [];
  const cards = vcfText.split(/BEGIN:VCARD/i);
  for (const card of cards) {
    if (!card.trim()) continue;
    const lines = card.split(/\r?\n/);
    let fullName = "";
    let email = "";
    let phone = "";
    let address1 = "";
    let address2 = "";
    let city = "";
    let stateProvince = "";
    let zipCode = "";
    let countryRegion = "";
    for (let line of lines) {
      line = line.trim();
      if (!line) continue;
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;
      const keyPart = line.slice(0, colonIdx);
      const valuePart = line.slice(colonIdx + 1).trim();
      const cleanKey = keyPart.split(";")[0].toUpperCase();
      if (cleanKey === "FN") {
        fullName = valuePart;
      } else if (cleanKey === "N" && !fullName) {
        const parts = valuePart.split(";");
        const familyName = parts[0] || "";
        const givenName = parts[1] || "";
        fullName = `${givenName} ${familyName}`.trim();
      } else if (cleanKey === "EMAIL") {
        email = valuePart;
      } else if (cleanKey === "TEL") {
        phone = valuePart;
      } else if (cleanKey === "ADR") {
        const parts = valuePart.split(";");
        address1 = parts[2] || "";
        city = parts[3] || "";
        stateProvince = parts[4] || "";
        zipCode = parts[5] || "";
        countryRegion = parts[6] || "";
      }
    }
    if (fullName || email || phone) {
      contacts.push({
        title: fullName || email || phone || "Contacto Importado",
        fullName: fullName,
        username: email,
        password: "",
        url: "",
        notes: "Importado de archivo vCard (.vcf)",
        category: "General",
        phone: phone,
        address1: address1,
        address2: address2,
        city: city,
        stateProvince: stateProvince,
        zipCode: zipCode,
        countryRegion: countryRegion,
        attachmentIds: [],
        passwordHistory: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }
  }
  return contacts;
}

// ── Header button ──
function HeaderBtn({
  onClick,
  title,
  icon,
}: {
  onClick: () => void;
  title: string;
  icon: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      title={title}
      className="icon-btn no-min-h flex h-9 w-9 sm:h-9 sm:w-9 items-center justify-center rounded-md border border-border/30 bg-card/40 text-muted-foreground transition-all hover:border-primary/30 hover:bg-primary/5 hover:text-primary active:scale-95 focus-visible:outline-none"
    >
      {icon}
    </button>
  );
}

function HistoryItemRow({ historyItem }: { historyItem: { password: string; updatedAt: string } }) {
  const [show, setShow] = useState(false);
  const formattedDate = new Date(historyItem.updatedAt).toLocaleString();

  const handleCopy = async () => {
    const result = await copySecret(historyItem.password);
    if (result.ok) {
      toast.success("Contraseña anterior copiada", {
        description: "Se borrará del portapapeles en 30 segundos",
        duration: 3000,
      });
    }
  };

  return (
    <div className="flex items-center justify-between py-2 text-xs">
      <div className="min-w-0 flex-1">
        <div className="font-mono text-foreground font-semibold truncate select-all pr-2">
          {show ? historyItem.password : "••••••••••••••••"}
        </div>
        <div className="text-[10px] text-muted-foreground mt-0.5">{formattedDate}</div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={() => setShow(!show)}
          className="p-1.5 rounded hover:bg-zinc-800 text-muted-foreground hover:text-foreground transition-colors"
        >
          {show ? (
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-eye-off"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.52 13.52 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>
          ) : (
            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide lucide-eye"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
          )}
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="p-1.5 rounded hover:bg-zinc-800 text-muted-foreground hover:text-foreground transition-colors"
        >
          <Copy className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

const DetailFieldContext = React.createContext<{
  copiedField: string | null;
  onCopy: (label: string, value: string) => void;
}>({ copiedField: null, onCopy: () => {} });

const Field = React.memo(function DetailField({
  label,
  value,
  secret = false,
  showState,
  onToggleShow,
  mono = false,
}: {
  label: string;
  value: string;
  secret?: boolean;
  showState?: boolean;
  onToggleShow?: () => void;
  mono?: boolean;
}) {
  const { copiedField, onCopy } = React.useContext(DetailFieldContext);
  if (!value) return null;
  const isCopied = copiedField === label;
  const displayValue = secret && !showState ? "•".repeat(Math.min(value.length, 24)) : value;

  return (
    <div className="group px-5 py-3.5 hover:bg-zinc-800/40 transition-colors border-b border-border/20 last:border-0">
      <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50 mb-1">{label}</div>
      <div className="flex items-center justify-between gap-3">
        <div className={`flex-1 min-w-0 text-sm ${mono || secret ? "font-mono" : ""} text-foreground break-all leading-snug whitespace-pre-wrap`}>
          {displayValue}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {secret && onToggleShow && (
            <button
              type="button"
              onClick={onToggleShow}
              aria-label={showState ? `Ocultar ${label}` : `Mostrar ${label}`}
              title={showState ? "Ocultar" : "Mostrar"}
              className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-zinc-700/60 transition-all"
            >
              {showState ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => onCopy(label, value)}
            className={`p-1.5 rounded-lg transition-all ${isCopied ? "text-emerald-400 bg-emerald-400/10" : "text-muted-foreground hover:text-foreground hover:bg-zinc-700/60"}`}
            title={isCopied ? "¡Copiado!" : `Copiar ${label}`}
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
});

// ── Entry Detail Panel (NordPass-style right sidebar) ──────────────────────────
function EntryDetailPanel({
  entry,
  folders = [],
  vaultKey,
  onClose,
  onEdit,
  onDelete,
  onRestore,
  onCopy,
  onOpenAttachment,
  onVersionHistory,
  isMobile,
  isClosing,
  inTrash = false,
}: {
  entry: VaultEntry;
  folders?: VaultFolder[];
  vaultKey: Uint8Array | null;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRestore?: () => void;
  onCopy: (field: string, value: string) => void;
  onOpenAttachment: () => void;
  onVersionHistory?: () => void;
  isMobile: boolean;
  isClosing?: boolean;
  inTrash?: boolean;
}) {
  const [showPassword, setShowPassword] = React.useState(false);
  const [showCvv, setShowCvv] = React.useState(false);
  const [showPin, setShowPin] = React.useState(false);
  const [copiedField, setCopiedField] = React.useState<string | null>(null);
  const [isMaximized, setIsMaximized] = React.useState(false);
  const [attachments, setAttachments] = React.useState<{ id: string; filename: string; mimeType: string; dataB64: string; loading: boolean }[]>([]);
  const [lightboxImage, setLightboxImage] = React.useState<{ src: string; alt: string } | null>(null);
  const [revealedCustomFields, setRevealedCustomFields] = React.useState<Record<number, boolean>>({});
  const [totpState, setTotpState] = React.useState<{ data: TotpResult | null; error: string | null }>({ data: null, error: null });

  React.useEffect(() => {
    setShowPassword(false);
    setShowCvv(false);
    setShowPin(false);
    setRevealedCustomFields({});
  }, [entry.id]);

  React.useEffect(() => {
    const secret = entry.totpSecret?.trim();
    if (!secret) {
      setTotpState({ data: null, error: null });
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const res = await generateTotp(secret);
        if (active) setTotpState({ data: res, error: null });
      } catch (err) {
        if (active) {
          setTotpState({ data: null, error: err instanceof Error ? err.message : 'Secreto TOTP inválido' });
        }
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [entry.id, entry.totpSecret]);

  const type = entry.entryType ?? "login";
  const typeLabel =
    type === "login"
      ? "Contraseña"
      : type === "note"
      ? "Nota segura"
      : type === "card"
      ? "Tarjeta"
      : type === "identity"
      ? "Identidad"
      : type === "contact"
      ? "Contacto"
      : "Wifi";

  React.useEffect(() => {
    if (!entry || !entry.attachmentIds || entry.attachmentIds.length === 0 || !vaultKey) {
      setAttachments([]);
      return;
    }

    let active = true;

    const load = async () => {
      const initial = entry.attachmentIds!.map((id: string) => ({
        id,
        filename: "Descargando...",
        mimeType: "",
        dataB64: "",
        loading: true,
      }));
      setAttachments(initial);

      for (const id of entry.attachmentIds!) {
        try {
          const { bytes, nonceB64 } = await downloadAttachment(id);
          const payload = await decryptAttachment(vaultKey, bytes, nonceB64);
          if (!active) return;
          setAttachments((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    id,
                    filename: payload.filename,
                    mimeType: payload.mimeType,
                    dataB64: payload.data,
                    loading: false,
                  }
                : item
            )
          );
        } catch (err) {
          console.error(`Error loading attachment ${id}:`, err);
          if (!active) return;
          setAttachments((prev) =>
            prev.map((item) =>
              item.id === id
                ? {
                    id,
                    filename: "Error al descargar",
                    mimeType: "",
                    dataB64: "",
                    loading: false,
                  }
                : item
            )
          );
        }
      }
    };

    void load();

    return () => {
      active = false;
    };
  }, [entry.id, entry.attachmentIds, vaultKey]);

  const handleDownloadAttachment = async (att: { filename: string; mimeType: string; dataB64: string }) => {
    if (!att.dataB64) return;
    const raw = b64ToBytes(att.dataB64);
    await saveOrDownloadFile(att.filename, raw, att.mimeType);
  };

  const handleCopy = React.useCallback((field: string, value: string) => {
    onCopy(field, value);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  }, [onCopy]);

  const detailFieldCtx = React.useMemo(
    () => ({ copiedField, onCopy: handleCopy }),
    [copiedField, handleCopy],
  );

  // Avatar letter/icon for the header
  const initials = entry.title?.slice(0, 2).toUpperCase() || "??";

  return (
    <DetailFieldContext.Provider value={detailFieldCtx}>
    <div
      onClick={(e) => e.stopPropagation()}
      className={`entry-detail-panel w-full lg:w-80 xl:w-96 shrink-0 rounded-md border border-border/50 bg-card shadow-2xl flex flex-col overflow-hidden ${isClosing ? 'animate-detail-slide-out' : 'animate-detail-slide-in'} ${isMobile ? 'max-h-none h-auto' : ''}`}
      style={isMobile ? undefined : { maxHeight: "calc(100dvh - 200px)" }}
    >

      {/* Top Header Controls: Maximize on top-left & Close on top-right */}
      <div className="flex items-center justify-between px-3 pt-3 pb-0 shrink-0">
        <button
          type="button"
          onClick={() => setIsMaximized(true)}
          className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground/60 hover:text-foreground hover:bg-zinc-700/60 transition-all"
          title="Agrandar previsualización (Pantalla Completa)"
        >
          <Maximize2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          className="h-7 w-7 rounded-lg flex items-center justify-center text-muted-foreground/60 hover:text-foreground hover:bg-zinc-700/60 transition-all"
          title="Cerrar"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Expanded Modal Window */}
      {isMaximized && (
        <Dialog open={isMaximized} onOpenChange={setIsMaximized}>
          <DialogContent className="max-h-[92dvh] w-[calc(100vw-2rem)] sm:max-w-3xl md:max-w-4xl bg-card dialog-glass rounded-xl p-6 overflow-y-auto space-y-6 animate-scale-in border border-primary/30 shadow-2xl">
            <DialogHeader className="flex flex-row items-center justify-between border-b border-border/40 pb-4">
              <div className="flex items-center gap-3">
                <EntryIcon entry={entry} size="lg" />
                <div>
                  <div className="flex items-center gap-2">
                    <DialogTitle className="text-xl font-bold text-foreground">
                      {entry.title}
                    </DialogTitle>
                    {entry.folderId && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary border border-primary/20 font-medium">
                        <Folder className="h-3 w-3" />
                        {folders.find(f => f.id === entry.folderId)?.name || 'Carpeta'}
                      </span>
                    )}
                  </div>
                  <DialogDescription className="text-xs text-muted-foreground">
                    {type === "login" && entry.username ? entry.username : typeLabel}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-0 pt-2 bg-card rounded-xl border border-border/40 overflow-hidden divide-y divide-border/20">
              {type === "login" && (
                <>
                  <Field label="Usuario / Email" value={entry.username || ""} />
                  <Field
                    label="Contraseña"
                    value={entry.password || ""}
                    secret
                    showState={showPassword}
                    onToggleShow={() => setShowPassword(!showPassword)}
                    mono
                  />
                  {entry.urls && entry.urls.length > 0 ? (
                    entry.urls.map((u, idx) => (
                      <Field key={idx} label={entry.urls!.length > 1 ? `Sitio Web (${idx + 1})` : "Dirección Web (URL)"} value={u} />
                    ))
                  ) : (
                    entry.url && <Field label="Dirección Web (URL)" value={entry.url} />
                  )}
                  {entry.notes && <Field label="Notas Adicionales" value={entry.notes} />}
                </>
              )}

              {type === "note" && entry.notes && (
                <div className="px-5 py-4">
                  <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50 mb-2">Contenido</div>
                  <pre className="text-sm text-foreground whitespace-pre-wrap font-sans leading-relaxed break-words">{entry.notes}</pre>
                </div>
              )}

              {type === "card" && (
                <>
                  <Field label="Titular de tarjeta" value={entry.cardholderName || ""} />
                  <Field label="Número de tarjeta" value={entry.cardNumber || ""} mono />
                  <Field label="Expiración" value={entry.cardExpiry || (entry.cardExpiryMonth && entry.cardExpiryYear ? `${entry.cardExpiryMonth}/${entry.cardExpiryYear}` : "")} />
                  <Field
                    label="CVV / Código de seguridad"
                    value={entry.cardCvv || ""}
                    secret
                    showState={showCvv}
                    onToggleShow={() => setShowCvv(!showCvv)}
                    mono
                  />
                  {entry.cardPin && (
                    <Field label="PIN" value={entry.cardPin} secret showState={showPin} onToggleShow={() => setShowPin(!showPin)} mono />
                  )}
                  {entry.cardZipCode && <Field label="Código Postal" value={entry.cardZipCode} />}
                  {entry.cardBrand && <Field label="Marca" value={entry.cardBrand} />}
                  {entry.notes && <Field label="Notas Adicionales" value={entry.notes} />}
                </>
              )}

              {type === "identity" && (
                <>
                  <Field label="Nombre Completo" value={entry.fullName || ""} />
                  <Field label="Tipo de Documento" value={entry.idDocumentType || ""} />
                  <Field label="Número Documento (DNI/NIE)" value={entry.idDocumentNumber || ""} mono />
                  {entry.dateOfBirth && <Field label="Fecha de Nacimiento" value={entry.dateOfBirth} />}
                  {entry.nationality && <Field label="Nacionalidad" value={entry.nationality} />}
                  {entry.phone && <Field label="Teléfono" value={entry.phone} />}
                  {entry.address && <Field label="Dirección" value={entry.address} />}
                  {entry.notes && <Field label="Notas Adicionales" value={entry.notes} />}
                </>
              )}

              {type === "contact" && (
                <>
                  <Field label="Nombre" value={entry.fullName || ""} />
                  <Field label="Correo Electrónico" value={entry.username || ""} />
                  <Field label="Teléfono" value={entry.phone || ""} />
                  {Boolean(entry.address1 || entry.address2 || entry.city || entry.stateProvince || entry.zipCode || entry.countryRegion) && (
                    <Field
                      label="Dirección"
                      value={[entry.address1, entry.address2, entry.city, entry.stateProvince, entry.zipCode, entry.countryRegion].filter(Boolean).join(", ")}
                    />
                  )}
                  {entry.notes && <Field label="Notas Adicionales" value={entry.notes} />}
                </>
              )}

              {type === "wifi" && (
                <>
                  <Field label="Nombre de Red (SSID)" value={entry.title || ""} />
                  <Field
                    label="Contraseña Wifi"
                    value={entry.password || ""}
                    secret
                    showState={showPassword}
                    onToggleShow={() => setShowPassword(!showPassword)}
                    mono
                  />
                  {entry.notes && <Field label="Notas Adicionales" value={entry.notes} />}
                </>
              )}

              {entry.totpSecret && (
                <div className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50 mb-1 flex items-center gap-1.5">
                      <Shield className="h-3 w-3 text-primary" />
                      <span>Código 2FA (TOTP)</span>
                    </div>
                    {totpState.error ? (
                      <div className="text-xs text-destructive">{totpState.error}</div>
                    ) : totpState.data ? (
                      <div className="flex items-center gap-3">
                        <span className="font-mono text-lg font-bold tracking-widest text-primary">
                          {totpState.data.code.length === 6
                            ? `${totpState.data.code.slice(0, 3)} ${totpState.data.code.slice(3)}`
                            : totpState.data.code}
                        </span>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          ({totpState.data.remainingSeconds}s)
                        </span>
                      </div>
                    ) : null}
                  </div>
                  {totpState.data && (
                    <button
                      type="button"
                      onClick={() => handleCopy("código 2FA", totpState.data!.code)}
                      className="h-8 px-3 rounded-lg bg-primary/15 text-primary hover:bg-primary/25 text-xs font-semibold flex items-center gap-1.5 shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copiar
                    </button>
                  )}
                </div>
              )}

              {entry.customFields && entry.customFields.length > 0 && (
                <div className="divide-y divide-border/20">
                  {entry.customFields.map((cf, idx) => (
                    <Field
                      key={idx}
                      label={cf.name || `Campo ${idx + 1}`}
                      value={cf.value}
                      secret={cf.hidden}
                      showState={!!revealedCustomFields[idx]}
                      onToggleShow={() => setRevealedCustomFields((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                      mono={cf.hidden}
                    />
                  ))}
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Header: Big icon + title + type badge */}
      <div className="flex flex-col items-center text-center px-5 pt-3 pb-5 shrink-0">
        {/* Icon/Avatar */}
        <div className="relative mb-3">
          <EntryIcon entry={entry} size="lg" />
        </div>

        {/* Title */}
        <div className="text-base font-bold text-foreground leading-tight mb-1 px-2 truncate w-full">{entry.title}</div>

        {/* Subtitle: username or type label */}
        <div className="text-xs text-muted-foreground/60 truncate w-full">
          {type === "login" && entry.username ? entry.username : typeLabel}
        </div>

        {/* URL chip for login entries */}
        {type === "login" && entry.url && (
          <a
            href={entry.url.startsWith("http") ? entry.url : `https://${entry.url}`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary/10 text-primary text-[11px] font-semibold hover:bg-primary/20 transition-colors"
          >
            <Globe className="h-3 w-3" />
            <span className="truncate max-w-[180px]">{entry.url.replace(/^https?:\/\//, "").split("/")[0]}</span>
            <ExternalLink className="h-2.5 w-2.5 opacity-60" />
          </a>
        )}
      </div>

      {/* Divider */}
      <div className="h-px bg-border/30 mx-4 shrink-0" />

      {/* Fields list — scrollable */}
      <div className={`flex-1 min-h-0 ${isMobile ? 'overflow-visible h-auto' : 'overflow-y-auto'}`}>
        {type === "login" && (
          <>
            <Field label="Usuario / Email" value={entry.username || ""} />
            <Field label="Contraseña" value={entry.password || ""} secret showState={showPassword} onToggleShow={() => setShowPassword(!showPassword)} mono />
            {entry.urls && entry.urls.length > 0 ? (
              entry.urls.map((u, idx) => (
                <Field key={idx} label={entry.urls!.length > 1 ? `Sitio Web (${idx + 1})` : "Dirección del sitio web"} value={u} />
              ))
            ) : (
              entry.url && <Field label="Dirección del sitio web" value={entry.url} />
            )}
            {entry.notes && <Field label="Notas" value={entry.notes} />}
          </>
        )}
        {type === "note" && (
          <>
            {entry.notes && (
              <div className="px-5 py-4 border-b border-border/20 last:border-0">
                <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50 mb-2">Contenido</div>
                <pre className="text-sm text-foreground whitespace-pre-wrap font-sans leading-relaxed break-words pr-2 max-h-[400px] overflow-y-auto">{entry.notes}</pre>
                <button
                  type="button"
                  onClick={() => handleCopy("Nota", entry.notes || "")}
                  className={`mt-3 inline-flex items-center gap-1.5 text-[11px] font-semibold transition-colors ${copiedField === "Nota" ? "text-emerald-400" : "text-primary hover:text-primary/80"}`}
                >
                  <Copy className="h-3 w-3" />
                  {copiedField === "Nota" ? "¡Copiado!" : "Copiar nota"}
                </button>
              </div>
            )}
          </>
        )}
        {type === "card" && (
          <>
            <Field label="Titular" value={entry.cardholderName || ""} />
            <Field label="Número de Tarjeta" value={entry.cardNumber || ""} mono />
            <Field
              label="Caducidad"
              value={
                entry.cardExpiry ||
                (entry.cardExpiryMonth && entry.cardExpiryYear
                  ? `${entry.cardExpiryMonth}/${entry.cardExpiryYear}`
                  : "")
              }
            />
            <Field label="CVV" value={entry.cardCvv || ""} secret showState={showCvv} onToggleShow={() => setShowCvv(!showCvv)} mono />
            {entry.cardPin && (
              <Field label="PIN" value={entry.cardPin} secret showState={showPin} onToggleShow={() => setShowPin(!showPin)} mono />
            )}
            {entry.cardZipCode && <Field label="Código Postal" value={entry.cardZipCode} />}
            {entry.cardBrand && <Field label="Marca" value={entry.cardBrand} />}
            {entry.notes && <Field label="Notas" value={entry.notes} />}
          </>
        )}
        {type === "identity" && (
          <>
            <Field label="Nombre Completo" value={entry.fullName || ""} />
            <Field label="Tipo de Documento" value={entry.idDocumentType || ""} />
            <Field label="Número de Documento" value={entry.idDocumentNumber || ""} mono />
            <Field label="Fecha de Nacimiento" value={entry.dateOfBirth || ""} />
            <Field label="Nacionalidad" value={entry.nationality || ""} />
            {entry.phone && <Field label="Teléfono" value={entry.phone} />}
            {entry.address && <Field label="Dirección" value={entry.address} />}
            {entry.notes && <Field label="Notas" value={entry.notes} />}
          </>
        )}
        {type === "contact" && (
          <>
            <Field label="Nombre" value={entry.fullName || ""} />
            <Field label="Email" value={entry.username || ""} />
            <Field label="Teléfono" value={entry.phone || ""} />
            {Boolean(entry.address1 || entry.address2 || entry.city || entry.stateProvince || entry.zipCode || entry.countryRegion) && (
              <Field
                label="Dirección"
                value={[entry.address1, entry.address2, entry.city, entry.stateProvince, entry.zipCode, entry.countryRegion].filter(Boolean).join(", ")}
              />
            )}
            {entry.notes && <Field label="Notas" value={entry.notes} />}
          </>
        )}
        {type === "wifi" && (
          <>
            <Field label="Nombre de la Red (SSID)" value={entry.title || ""} />
            <Field label="Contraseña Wifi" value={entry.password || ""} secret showState={showPassword} onToggleShow={() => setShowPassword(!showPassword)} mono />
            {entry.notes && <Field label="Notas" value={entry.notes} />}
          </>
        )}

        {entry.totpSecret && (
          <div className="px-5 py-3 border-t border-border/20">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50 mb-1 flex items-center gap-1.5">
                  <Shield className="h-3 w-3 text-primary" />
                  <span>Código 2FA (TOTP)</span>
                </div>
                {totpState.error ? (
                  <div className="text-xs text-destructive">{totpState.error}</div>
                ) : totpState.data ? (
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-base font-bold tracking-widest text-primary">
                        {totpState.data.code.length === 6
                          ? `${totpState.data.code.slice(0, 3)} ${totpState.data.code.slice(3)}`
                          : totpState.data.code}
                      </span>
                      <span className="text-[10px] font-mono text-muted-foreground">
                        {totpState.data.remainingSeconds}s
                      </span>
                    </div>
                    <div className="w-28 h-1 rounded-full bg-border/40 overflow-hidden">
                      <div
                        className="h-full bg-primary transition-all duration-1000"
                        style={{ width: `${(totpState.data.remainingSeconds / totpState.data.period) * 100}%` }}
                      />
                    </div>
                  </div>
                ) : null}
              </div>
              {totpState.data && (
                <button
                  type="button"
                  onClick={() => handleCopy("código 2FA", totpState.data!.code)}
                  className="h-8 w-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors shrink-0"
                  title="Copiar código 2FA"
                >
                  {copiedField === "código 2FA" ? <Check className="h-3.5 w-3.5 text-primary" /> : <Copy className="h-3.5 w-3.5" />}
                </button>
              )}
            </div>
          </div>
        )}

        {entry.customFields && entry.customFields.length > 0 && (
          <div className="border-t border-border/20">
            {entry.customFields.map((cf, idx) => (
              <Field
                key={idx}
                label={cf.name || `Campo ${idx + 1}`}
                value={cf.value}
                secret={cf.hidden}
                showState={!!revealedCustomFields[idx]}
                onToggleShow={() => setRevealedCustomFields((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                mono={cf.hidden}
              />
            ))}
          </div>
        )}

        {/* Attachments Section in Detail Panel */}
        {entry.attachmentIds && entry.attachmentIds.length > 0 && (
          <div className="px-5 py-4 border-t border-border/20">
            <div className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/50 mb-3">
              Archivos adjuntos ({entry.attachmentIds.length})
            </div>
            <div className="grid grid-cols-2 gap-3">
              {attachments.map((att) => {
                const isImage = att.mimeType.startsWith("image/") && att.dataB64;
                return (
                  <div
                    key={att.id}
                    className="border border-border/40 rounded-xl bg-zinc-900/40 p-2 flex flex-col items-center justify-between group/att relative overflow-hidden h-28"
                  >
                    {att.loading ? (
                      <div className="flex flex-col items-center justify-center h-full w-full">
                        <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        <span className="text-[10px] text-muted-foreground mt-1">Cargando...</span>
                      </div>
                    ) : (
                      <>
                        {isImage ? (
                          <div
                            onClick={() => setLightboxImage({ src: `data:${att.mimeType};base64,${att.dataB64}`, alt: att.filename })}
                            className="w-full h-16 rounded-lg overflow-hidden bg-black/20 flex items-center justify-center cursor-pointer hover:opacity-90 transition-opacity border border-border/10 relative"
                          >
                            <img
                              src={`data:${att.mimeType};base64,${att.dataB64}`}
                              alt={att.filename}
                              className="w-full h-full object-cover"
                            />
                            <div className="absolute inset-0 bg-black/40 opacity-0 group-hover/att:opacity-100 flex items-center justify-center transition-opacity">
                              <Eye className="h-4 w-4 text-white" />
                            </div>
                          </div>
                        ) : (
                          <div className="w-full h-16 rounded-lg bg-zinc-800/60 flex flex-col items-center justify-center gap-1">
                            <FileText className="h-6 w-6 text-muted-foreground" />
                            <span className="text-[9px] text-muted-foreground truncate w-full text-center px-1">
                              {att.mimeType ? att.mimeType.split("/")[1]?.toUpperCase() : "DOC"}
                            </span>
                          </div>
                        )}
                        <div className="w-full flex items-center justify-between gap-1 mt-1 px-1">
                          <span
                            className="text-[10px] text-foreground/85 font-medium truncate flex-1 text-left"
                            title={att.filename}
                          >
                            {att.filename}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleDownloadAttachment(att)}
                            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-zinc-700/60 transition-all shrink-0"
                            title="Descargar archivo"
                          >
                            <Download className="h-3 w-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Divider */}
      <div className="h-px bg-border/30 mx-4 shrink-0" />

      {/* Footer actions */}
      <div className="px-4 py-4 flex items-center gap-2 shrink-0">
        {inTrash ? (
          <>
            {onRestore && (
              <button
                type="button"
                onClick={onRestore}
                className="flex-1 h-10 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 transition-all hover:brightness-110 hover:shadow-lg active:scale-[0.98] bg-emerald-600 hover:bg-emerald-500 shadow-[0_4px_16px_rgba(16,185,129,0.3)]"
              >
                <RefreshCw className="h-4 w-4" />
                Restaurar
              </button>
            )}
            <button
              type="button"
              onClick={onDelete}
              className="h-10 px-4 rounded-xl flex items-center justify-center text-xs font-semibold text-destructive hover:bg-destructive/15 transition-all border border-destructive/40"
              title="Eliminar permanentemente"
            >
              <Trash2 className="h-4 w-4 mr-1.5" />
              Eliminar definitivamente
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={onEdit}
              className="flex-1 h-10 rounded-xl text-sm font-bold text-white flex items-center justify-center gap-2 transition-all hover:brightness-110 hover:shadow-lg active:scale-[0.98]"
              style={{ background: "linear-gradient(135deg, #CB799E 0%, #DA5893 100%)", boxShadow: "0 4px 16px rgba(218,88,147,0.35)" }}
            >
              <Pencil className="h-4 w-4" />
              Modificar
            </button>
            <button
              type="button"
              onClick={onDelete}
              className="h-10 w-10 rounded-xl flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-all border border-border/40"
              title="Eliminar"
            >
              <Trash2 className="h-4 w-4" />
            </button>
            {(type === "login" || type === "note") && (
              <button
                type="button"
                onClick={onOpenAttachment}
                className="h-10 w-10 rounded-xl flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all border border-border/40"
                title="Adjuntar archivo"
              >
                <Upload className="h-4 w-4" />
              </button>
            )}
            {onVersionHistory && (
              <button
                type="button"
                onClick={onVersionHistory}
                className="h-10 w-10 rounded-xl flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all border border-border/40"
                title="Historial de versiones"
              >
                <History className="h-4 w-4" />
              </button>
            )}
          </>
        )}
      </div>

      {/* Fullscreen Lightbox Modal */}
      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md transition-opacity"
          onClick={() => setLightboxImage(null)}
        >
          <button
            onClick={() => setLightboxImage(null)}
            className="absolute top-6 right-6 p-2.5 rounded-full border border-white/20 bg-black/40 text-white/80 hover:text-white transition-all hover:bg-black/60"
            aria-label="Cerrar"
          >
            <X className="h-6 w-6" />
          </button>
          <img
            src={lightboxImage.src}
            alt={lightboxImage.alt}
            className="max-w-[90vw] max-h-[90vh] object-contain rounded-lg shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
    </DetailFieldContext.Provider>
  );
}
