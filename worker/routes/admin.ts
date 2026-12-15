// Gestion des utilisateurs (administrateurs uniquement) : validation des inscriptions,
// changement de rôle, activation / désactivation.
import { Hono, type Context } from "hono";
import { approveSchema, updateUserSchema } from "../../shared/auth";
import type { AdminUser, UserRole } from "../../shared/types";
import type { AppContext } from "../env";
import { errorResponse, HttpError, nowIso } from "../lib/http";

export const adminRoutes = new Hono<AppContext>();

interface UserRow {
  id: string;
  email: string;
  display_name: string | null;
  role: UserRole;
  approval_status: "pending" | "approved";
  is_active: number;
  registration_message: string | null;
  created_at: string;
  last_login_at: string | null;
  sermon_count: number;
}

const toAdminUser = (r: UserRow): AdminUser => ({
  id: r.id,
  email: r.email,
  displayName: r.display_name,
  role: r.role,
  approvalStatus: r.approval_status,
  isActive: r.is_active === 1,
  registrationMessage: r.registration_message,
  createdAt: r.created_at,
  lastLoginAt: r.last_login_at,
  sermonCount: r.sermon_count,
});

const SELECT_USERS = `
  SELECT u.id, u.email, u.display_name, u.role, u.approval_status, u.is_active, u.registration_message,
         u.created_at, u.last_login_at,
         (SELECT COUNT(*) FROM sermons s WHERE s.owner_id = u.id) AS sermon_count
    FROM users u`;

async function loadUser(c: Context<AppContext>, id: string): Promise<UserRow> {
  const row = await c.env.DB.prepare(`${SELECT_USERS} WHERE u.id = ?`).bind(id).first<UserRow>();
  if (!row) throw new HttpError(404, "not_found", "Utilisateur introuvable.");
  return row;
}

/** Il doit toujours rester au moins un administrateur actif. */
async function otherActiveAdmins(c: Context<AppContext>, excludeId: string): Promise<number> {
  const r = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND is_active = 1 AND approval_status = 'approved' AND id <> ?",
  )
    .bind(excludeId)
    .first<{ n: number }>();
  return r?.n ?? 0;
}

adminRoutes.get("/pending-count", async (c) => {
  const r = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE approval_status = 'pending'").first<{ n: number }>();
  return c.json({ count: r?.n ?? 0 });
});

adminRoutes.get("/users", async (c) => {
  const { results } = await c.env.DB.prepare(
    `${SELECT_USERS} ORDER BY CASE u.approval_status WHEN 'pending' THEN 0 ELSE 1 END, u.created_at DESC`,
  ).all<UserRow>();
  return c.json({ users: results.map(toAdminUser) });
});

adminRoutes.post("/users/:id/approve", async (c) => {
  const parsed = approveSchema.safeParse(await c.req.json().catch(() => ({})));
  if (!parsed.success) return errorResponse(c, 400, "invalid_input", "Rôle invalide.");
  const u = await loadUser(c, c.req.param("id"));
  if (u.approval_status !== "pending") return errorResponse(c, 409, "already_approved", "Ce compte est déjà validé.");
  await c.env.DB.prepare(
    "UPDATE users SET approval_status = 'approved', role = ?, is_active = 1, approved_at = ?, approved_by = ?, updated_at = ? WHERE id = ?",
  )
    .bind(parsed.data.role, nowIso(), c.get("user").id, nowIso(), u.id)
    .run();
  return c.json({ user: toAdminUser(await loadUser(c, u.id)) });
});

/** Refuser une demande la supprime : la personne pourra refaire une demande plus tard. */
adminRoutes.post("/users/:id/reject", async (c) => {
  const u = await loadUser(c, c.req.param("id"));
  if (u.approval_status !== "pending") {
    return errorResponse(c, 409, "not_pending", "Seule une demande en attente peut être refusée. Désactivez plutôt le compte.");
  }
  await c.env.DB.prepare("DELETE FROM users WHERE id = ? AND approval_status = 'pending'").bind(u.id).run();
  return c.json({ ok: true });
});

adminRoutes.patch("/users/:id", async (c) => {
  const parsed = updateUserSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return errorResponse(c, 400, "invalid_input", parsed.error.issues[0]?.message ?? "Données invalides.");
  const u = await loadUser(c, c.req.param("id"));
  if (u.approval_status !== "approved") return errorResponse(c, 409, "not_approved", "Validez d'abord cette demande.");
  const { role, isActive } = parsed.data;

  const losesAdmin = u.role === "admin" && ((role && role !== "admin") || isActive === false);
  if (losesAdmin && (await otherActiveAdmins(c, u.id)) === 0) {
    return errorResponse(c, 409, "last_admin", "Il doit rester au moins un administrateur actif.");
  }

  const db = c.env.DB;
  const stmts = [
    db
      .prepare("UPDATE users SET role = COALESCE(?, role), is_active = COALESCE(?, is_active), updated_at = ? WHERE id = ?")
      .bind(role ?? null, isActive === undefined ? null : isActive ? 1 : 0, nowIso(), u.id),
  ];
  // Un compte désactivé est déconnecté immédiatement.
  if (isActive === false) stmts.push(db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id));
  await db.batch(stmts);
  return c.json({ user: toAdminUser(await loadUser(c, u.id)) });
});
