import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import { BookOpen, LayoutDashboard, LogOut, Menu, Plus, Settings, Users, X } from "lucide-react";
import { usePendingRegistrations } from "../../lib/pending";
import { useAuth } from "../../lib/auth";
import { t } from "../../i18n";
import { Logo } from "../brand/Logo";

const NAV = [
  { to: "/", label: () => t().nav.dashboard, icon: LayoutDashboard, end: true },
  { to: "/bibliotheque", label: () => t().nav.library, icon: BookOpen, end: false },
  { to: "/utilisateurs", label: () => t().nav.users, icon: Users, end: false, adminOnly: true },
  { to: "/parametres", label: () => t().nav.settings, icon: Settings, end: false },
];

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user, logout } = useAuth();
  const pending = usePendingRegistrations();
  const canCreate = user?.role === "admin" || user?.role === "editor";
  const initials = (user?.displayName ?? user?.email ?? "?")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

  return (
    <div className="flex h-full flex-col bg-night-900 text-paper">
      <div className="px-6 pb-8 pt-7">
        <Logo tone="light" size="md" />
      </div>

      <div className={`px-4 ${canCreate ? "" : "hidden"}`}>
        <NavLink
          to="/enseignements/nouveau"
          onClick={onNavigate}
          className="flex h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] border border-gold-light/45 text-[14px] font-medium text-gold-light transition-colors hover:border-gold-light hover:bg-gold-light/10"
        >
          <Plus size={17} strokeWidth={2} aria-hidden="true" />
          {t().nav.newSermon}
        </NavLink>
      </div>

      <nav aria-label="Navigation principale" className="mt-7 flex-1 px-3">
        <ul className="flex flex-col gap-0.5">
          {NAV.filter((n) => !n.adminOnly || user?.role === "admin").map(({ to, label, icon: Icon, end }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={end}
                onClick={onNavigate}
                className={({ isActive }) =>
                  `flex h-10 items-center gap-3 rounded-md pl-4 pr-3 text-[14px] transition-colors ${
                    isActive
                      ? "signet bg-white/[0.07] font-medium text-paper"
                      : "text-paper/65 hover:bg-white/[0.04] hover:text-paper"
                  }`
                }
              >
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                <span className="flex-1">{label()}</span>
                {to === "/utilisateurs" && pending > 0 && (
                  <span className="rounded-full bg-gold-light px-1.5 text-[11px] font-semibold tabular-nums leading-5 text-night-900">
                    {pending}
                    <span className="sr-only"> demande(s) en attente</span>
                  </span>
                )}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <div className="border-t border-white/10 px-4 py-4">
        <div className="flex items-center gap-3 px-2">
          <span
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-night-700 font-serif text-[13px] text-gold-light"
          >
            {initials}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-medium">{user?.displayName ?? user?.email}</p>
            <p className="truncate text-xs text-paper/50">{user ? t().settings.roles[user.role] : ""}</p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="rounded-md p-2 text-paper/55 transition-colors hover:bg-white/5 hover:text-paper"
            title={t().nav.logout}
            aria-label={t().nav.logout}
          >
            <LogOut size={17} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppLayout() {
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="min-h-dvh lg:pl-[264px]">
      {/* Barre latérale fixe (ordinateur) */}
      <aside className="fixed inset-y-0 left-0 hidden w-[264px] lg:block">
        <Sidebar />
      </aside>

      {/* En-tête compact (tablette, mobile) */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-night-900 px-4 lg:hidden">
        <Logo tone="light" size="sm" />
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="rounded-md p-2 text-paper"
          aria-label={t().nav.openMenu}
          aria-expanded={open}
          aria-controls="mobile-nav"
        >
          <Menu size={22} />
        </button>
      </header>

      {/* Tiroir de navigation (mobile) */}
      {open && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" id="mobile-nav">
          <button
            type="button"
            className="absolute inset-0 bg-night-950/50"
            aria-label={t().nav.closeMenu}
            onClick={() => setOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-[280px] max-w-[85vw] shadow-2xl">
            <Sidebar onNavigate={() => setOpen(false)} />
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute right-3 top-6 rounded-md p-1.5 text-paper/70 hover:text-paper"
              aria-label={t().nav.closeMenu}
            >
              <X size={20} />
            </button>
          </div>
        </div>
      )}

      <main id="contenu" className="mx-auto w-full max-w-[1180px] px-5 pb-16 pt-8 sm:px-8 lg:px-12 lg:pt-12">
        <Outlet />
      </main>
    </div>
  );
}
