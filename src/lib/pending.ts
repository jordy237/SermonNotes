// Nombre de demandes d'inscription en attente, partagé entre la page Utilisateurs et le menu.
import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { api } from "./api";
import { useAuth } from "./auth";

const EVENT = "sermonnotes:pending";

export function notifyPendingChanged(count: number) {
  window.dispatchEvent(new CustomEvent<number>(EVENT, { detail: count }));
}

/** Pour les administrateurs : se met à jour à chaque changement de page et après chaque action. */
export function usePendingRegistrations(): number {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [count, setCount] = useState(0);
  const isAdmin = user?.role === "admin";

  useEffect(() => {
    if (!isAdmin) return;
    api<{ count: number }>("/admin/pending-count")
      .then((r) => setCount(r.count))
      .catch(() => undefined);
  }, [isAdmin, pathname]);

  useEffect(() => {
    const on = (e: Event) => setCount((e as CustomEvent<number>).detail);
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  return isAdmin ? count : 0;
}
