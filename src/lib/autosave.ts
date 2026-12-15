// Sauvegarde automatique : chaque modification est envoyée après une courte pause de frappe,
// et immédiatement quand on quitte la section. L'état est affiché à l'utilisateur.
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiRequestError } from "./api";

export type SaveStatus = { state: "idle" | "pending" | "saving" | "saved" } | { state: "error"; message: string };

/**
 * `save(patch)` reçoit l'objet des champs modifiés depuis le dernier envoi (fusionnés).
 * `queue(patch)` ajoute des modifications ; `flush()` envoie tout de suite.
 */
export function useAutosave<P extends object>(save: (patch: P) => Promise<unknown>, delay = 900) {
  const [status, setStatus] = useState<SaveStatus>({ state: "idle" });
  const pending = useRef<Partial<P> | null>(null);
  const timer = useRef<number | null>(null);
  const saving = useRef<Promise<void> | null>(null);
  const saveRef = useRef(save);
  saveRef.current = save;

  const flush = useCallback(async (): Promise<void> => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    if (saving.current) await saving.current;
    const patch = pending.current;
    if (!patch) return;
    pending.current = null;
    setStatus({ state: "saving" });
    const p = saveRef
      .current(patch as P)
      .then(() => setStatus(pending.current ? { state: "pending" } : { state: "saved" }))
      .catch((e: unknown) => {
        // On remet les modifications en attente pour une nouvelle tentative.
        pending.current = { ...patch, ...(pending.current ?? {}) };
        setStatus({ state: "error", message: e instanceof ApiRequestError ? e.message : "Enregistrement impossible. Vérifiez votre connexion." });
      })
      .finally(() => {
        saving.current = null;
      });
    saving.current = p;
    await p;
  }, []);

  const queue = useCallback(
    (patch: Partial<P>) => {
      pending.current = { ...(pending.current ?? {}), ...patch };
      setStatus({ state: "pending" });
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), delay);
    },
    [delay, flush],
  );

  // Envoi immédiat en quittant la section ; avertissement si l'onglet se ferme avec des modifications.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pending.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      void flush();
    };
  }, [flush]);

  return { status, queue, flush };
}
