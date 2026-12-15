// Menu d'actions d'un enseignement dans la bibliothèque (ouvrir, modifier, transcription, PDF,
// supprimer). Menu accessible : flèches haut/bas, Échap pour fermer, focus rendu au bouton.
import { useEffect, useId, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { BookOpenText, FileDown, MoreHorizontal, Pencil, ScrollText, Trash2 } from "lucide-react";
import type { LibraryItem } from "../../../shared/types";
import { t } from "../../i18n";

interface Props {
  item: LibraryItem;
  canEdit: boolean;
  onDelete: (item: LibraryItem) => void;
}

export function SermonActions({ item, canEdit, onDelete }: Props) {
  const [open, setOpen] = useState(false);
  const navigate0 = useNavigate();
  const location = useLocation();
  const navigate = (to: string) => navigate0(to, { state: { back: `/bibliotheque${location.search}` } });
  const menuId = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const L = t().library.actions;
  const base = `/enseignements/${encodeURIComponent(item.id)}`;
  const hasPdf = item.status === "structured" || item.status === "ready";

  const entries: Array<{ key: string; label: string; icon: React.ReactNode; run: () => void; danger?: boolean }> = [
    { key: "open", label: L.open, icon: <BookOpenText size={16} />, run: () => navigate(base) },
    ...(canEdit ? [{ key: "edit", label: L.edit, icon: <Pencil size={16} />, run: () => navigate(`${base}/editer`) }] : []),
    ...(item.hasTranscript
      ? [{ key: "transcript", label: L.transcript, icon: <ScrollText size={16} />, run: () => navigate(`${base}?vue=transcription`) }]
      : []),
    ...(hasPdf ? [{ key: "pdf", label: L.pdf, icon: <FileDown size={16} />, run: () => navigate(`${base}?pdf=1`) }] : []),
    ...(canEdit ? [{ key: "delete", label: L.delete, icon: <Trash2 size={16} />, run: () => onDelete(item), danger: true }] : []),
  ];

  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node) && !buttonRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  function onMenuKey(e: React.KeyboardEvent) {
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape" || e.key === "Tab") {
      if (e.key === "Escape") e.preventDefault();
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const next = (i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      items[next]?.focus();
    } else if (e.key === "Home" || e.key === "End") {
      e.preventDefault();
      items[e.key === "Home" ? 0 : items.length - 1]?.focus();
    }
  }

  return (
    <div className={`relative ${open ? "z-40" : "z-10"}`}>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={L.menu(item.title)}
        onClick={() => setOpen((o) => !o)}
        className="grid h-9 w-9 place-items-center rounded-full text-slate transition-colors hover:bg-paper-dim hover:text-night-900"
      >
        <MoreHorizontal size={18} aria-hidden="true" />
      </button>
      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label={L.menu(item.title)}
          onKeyDown={onMenuKey}
          className="absolute right-0 top-10 z-30 min-w-[220px] overflow-hidden rounded-[var(--radius-control)] bg-white py-1.5 shadow-[0_12px_32px_-12px_rgba(17,29,54,0.35)] ring-1 ring-mist"
        >
          {entries.map((e) => (
            <button
              key={e.key}
              type="button"
              role="menuitem"
              tabIndex={-1}
              onClick={() => {
                setOpen(false);
                e.run();
              }}
              className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm transition-colors focus:outline-none ${
                e.danger ? "text-danger hover:bg-danger-soft focus:bg-danger-soft" : "text-night-900 hover:bg-paper focus:bg-paper"
              } ${e.danger ? "mt-1 border-t border-mist pt-2.5" : ""}`}
            >
              <span aria-hidden="true" className={e.danger ? "" : "text-slate"}>{e.icon}</span>
              {e.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
