import { useCallback, useEffect, useState } from "react";
import { Check, UserRoundX } from "lucide-react";
import { ROLES } from "../../shared/auth";
import type { AdminUser, UserRole } from "../../shared/types";
import { Button } from "../components/ui/Button";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import { Spinner } from "../components/ui/Spinner";
import { api, ApiRequestError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { notifyPendingChanged } from "../lib/pending";
import { t } from "../i18n";

const ROLE_HELP: Record<UserRole, string> = {
  admin: "Tout, y compris la gestion des utilisateurs",
  editor: "Crée, transcrit et modifie ses enseignements",
  reader: "Consulte uniquement",
};

const fmtDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("fr-FR", { day: "numeric", month: "short", year: "numeric" }) : "Jamais";

function RoleSelect({ value, onChange, disabled, label }: { value: UserRole; onChange: (r: UserRole) => void; disabled?: boolean; label: string }) {
  return (
    <select
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as UserRole)}
      className="h-9 rounded-[var(--radius-control)] border border-mist bg-white px-2.5 text-sm text-night-900 focus:border-gold focus:outline-none focus:ring-2 focus:ring-gold/40 disabled:opacity-60"
    >
      {ROLES.map((r) => (
        <option key={r} value={r}>
          {t().settings.roles[r]}
        </option>
      ))}
    </select>
  );
}

export function UsersPage() {
  const { user: me } = useAuth();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [approveRole, setApproveRole] = useState<Record<string, UserRole>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<AdminUser | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ users: AdminUser[] }>("/admin/users");
      setUsers(r.users);
      notifyPendingChanged(r.users.filter((u) => u.approvalStatus === "pending").length);
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "Impossible de charger les utilisateurs.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(id: string, fn: () => Promise<unknown>, success: string) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
      await load();
    } catch (e) {
      setError(e instanceof ApiRequestError ? e.message : "L'action a échoué.");
    } finally {
      setBusyId(null);
    }
  }

  if (!users) {
    return error ? <p className="text-danger">{error}</p> : <Spinner />;
  }

  const pending = users.filter((u) => u.approvalStatus === "pending");
  const accounts = users.filter((u) => u.approvalStatus === "approved");

  return (
    <div className="max-w-5xl">
      <header className="mb-10">
        <h1 className="font-serif text-[32px] font-medium tracking-[-0.015em] text-night-900">Utilisateurs</h1>
        <p className="mt-2 text-slate">Validez les demandes d'accès et choisissez ce que chacun peut faire.</p>
      </header>

      <div aria-live="polite">
        {notice && <p className="mb-6 rounded-[var(--radius-control)] bg-success-soft px-4 py-2.5 text-sm text-success">{notice}</p>}
        {error && (
          <p role="alert" className="mb-6 rounded-[var(--radius-control)] bg-danger-soft px-4 py-2.5 text-sm text-danger">
            {error}
          </p>
        )}
      </div>

      {/* ── Demandes en attente ── */}
      <section aria-labelledby="pending-title">
        <h2 id="pending-title" className="font-serif text-xl font-medium text-night-900">
          Demandes en attente {pending.length > 0 && <span className="text-slate">({pending.length})</span>}
        </h2>
        {pending.length === 0 ? (
          <p className="mt-3 text-slate">Aucune demande en attente. Les nouvelles inscriptions apparaîtront ici.</p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {pending.map((u) => (
              <li key={u.id} className="signet rounded-[var(--radius-card)] bg-white py-4 pl-6 pr-5 ring-1 ring-mist">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0">
                    <p className="font-medium text-night-900">{u.displayName ?? u.email}</p>
                    <p className="text-sm text-slate">
                      {u.email}, demande du {fmtDate(u.createdAt)}
                    </p>
                    {u.registrationMessage && (
                      <p className="mt-2 max-w-xl border-l-2 border-mist pl-3 text-sm leading-relaxed text-night-800">{u.registrationMessage}</p>
                    )}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <RoleSelect
                      label={`Rôle à attribuer à ${u.displayName ?? u.email}`}
                      value={approveRole[u.id] ?? "editor"}
                      onChange={(r) => setApproveRole((m) => ({ ...m, [u.id]: r }))}
                      disabled={busyId === u.id}
                    />
                    <Button
                      size="sm"
                      disabled={busyId === u.id}
                      icon={<Check size={15} aria-hidden="true" />}
                      onClick={() =>
                        void act(
                          u.id,
                          () => api(`/admin/users/${u.id}/approve`, { method: "POST", json: { role: approveRole[u.id] ?? "editor" } }),
                          `${u.displayName ?? u.email} peut maintenant se connecter.`,
                        )
                      }
                    >
                      Approuver
                    </Button>
                    <Button size="sm" variant="ghost" className="text-danger! hover:bg-danger-soft!" disabled={busyId === u.id} onClick={() => setRejecting(u)}>
                      Refuser
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* ── Comptes ── */}
      <section aria-labelledby="accounts-title" className="mt-14">
        <h2 id="accounts-title" className="font-serif text-xl font-medium text-night-900">
          Comptes
        </h2>
        <div className="mt-4 overflow-x-auto rounded-[var(--radius-card)] border border-mist bg-white">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="bg-paper text-[13px] text-slate">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium">Personne</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Rôle</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Enseignements</th>
                <th scope="col" className="px-4 py-2.5 font-medium">Dernière connexion</th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-mist">
              {accounts.map((u) => {
                const isMe = u.id === me?.id;
                const name = u.displayName ?? u.email;
                return (
                  <tr key={u.id} className={u.isActive ? "" : "bg-paper/60"}>
                    <td className="px-4 py-3">
                      <p className={`font-medium ${u.isActive ? "text-night-900" : "text-slate"}`}>
                        {name}
                        {isMe && <span className="ml-2 text-xs font-normal text-slate">(vous)</span>}
                        {!u.isActive && <span className="ml-2 rounded-full bg-paper-dim px-2 py-0.5 text-xs font-normal text-slate">Désactivé</span>}
                      </p>
                      <p className="text-[13px] text-slate">{u.email}</p>
                    </td>
                    <td className="px-4 py-3">
                      <RoleSelect
                        label={`Rôle de ${name}`}
                        value={u.role}
                        disabled={isMe || busyId === u.id || !u.isActive}
                        onChange={(r) =>
                          void act(u.id, () => api(`/admin/users/${u.id}`, { method: "PATCH", json: { role: r } }), `Nouveau rôle de ${name} : ${t().settings.roles[r]}.`)
                        }
                      />
                      <p className="mt-1 text-xs text-slate">{ROLE_HELP[u.role]}</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums">{u.sermonCount}</td>
                    <td className="px-4 py-3 text-slate">{fmtDate(u.lastLoginAt)}</td>
                    <td className="px-4 py-3 text-right">
                      {!isMe &&
                        (u.isActive ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busyId === u.id}
                            icon={<UserRoundX size={15} aria-hidden="true" />}
                            onClick={() =>
                              void act(u.id, () => api(`/admin/users/${u.id}`, { method: "PATCH", json: { isActive: false } }), `Le compte de ${name} est désactivé ; ses sessions ont été fermées.`)
                            }
                          >
                            Désactiver
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={busyId === u.id}
                            onClick={() =>
                              void act(u.id, () => api(`/admin/users/${u.id}`, { method: "PATCH", json: { isActive: true } }), `Le compte de ${name} est réactivé.`)
                            }
                          >
                            Réactiver
                          </Button>
                        ))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-sm text-slate">
          Un compte désactivé ne peut plus se connecter ; ses enseignements sont conservés. Il doit toujours rester au moins un
          administrateur actif.
        </p>
      </section>

      <ConfirmDialog
        open={rejecting !== null}
        title="Refuser cette demande ?"
        confirmLabel="Refuser"
        busyLabel="Refus…"
        busy={busyId === rejecting?.id}
        onCancel={() => setRejecting(null)}
        onConfirm={() => {
          const u = rejecting!;
          void act(u.id, () => api(`/admin/users/${u.id}/reject`, { method: "POST", json: {} }), "Demande refusée.").then(() => setRejecting(null));
        }}
      >
        La demande de {rejecting?.displayName ?? rejecting?.email} sera supprimée. Cette personne pourra en refaire une plus tard.
      </ConfirmDialog>
    </div>
  );
}
