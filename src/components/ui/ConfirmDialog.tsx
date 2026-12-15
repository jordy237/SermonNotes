import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./Button";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Fenêtre de confirmation accessible (élément <dialog> natif : focus et Échap gérés). */
export function ConfirmDialog({ open, title, children, confirmLabel, busyLabel = "Suppression…", busy, onConfirm, onCancel }: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onCancel();
      }}
      aria-labelledby="confirm-title"
      className="m-auto w-[min(92vw,440px)] rounded-[var(--radius-card)] bg-white p-0 text-night-900 shadow-2xl backdrop:bg-night-950/45"
    >
      <div className="px-6 pb-5 pt-6">
        <h2 id="confirm-title" className="font-serif text-xl font-medium">
          {title}
        </h2>
        <div className="mt-3 text-[15px] leading-relaxed text-slate">{children}</div>
      </div>
      <div className="flex justify-end gap-3 border-t border-mist bg-paper px-6 py-4">
        <Button variant="secondary" onClick={onCancel} disabled={busy} autoFocus>
          Annuler
        </Button>
        <Button variant="danger" onClick={onConfirm} disabled={busy}>
          {busy ? busyLabel : confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
