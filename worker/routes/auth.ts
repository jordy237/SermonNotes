import { Hono } from "hono";
import type { PublicUser, UserRole } from "../../shared/types";
import type { AppContext } from "../env";
import { DUMMY_PASSWORD_HASH, sha256Hex, verifyPassword } from "../lib/crypto";
import { errorResponse, intVar } from "../lib/http";
import { createSession, destroySession } from "../lib/session";
import { loginSchema } from "../lib/validation";
import { requireAuth } from "../middleware/auth";

export const authRoutes = new Hono<AppContext>();

interface UserRow {
  id: string;
  email: string;
  display_name: string | null;
  password_hash: string | null;
  role: UserRole;
  is_active: number;
}

const INVALID_CREDENTIALS = "Adresse e-mail ou mot de passe incorrect.";

authRoutes.post("/login", async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return errorResponse(c, 400, "invalid_input", INVALID_CREDENTIALS);
  const { email, password } = parsed.data;

  // Limitation des tentatives par couple (e-mail, IP).
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const keyHash = await sha256Hex(`${email}|${ip}`);
  const windowMinutes = intVar(env.LOGIN_WINDOW_MINUTES, 15);
  const maxAttempts = intVar(env.LOGIN_MAX_ATTEMPTS, 5);
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM login_attempts WHERE key_hash = ? AND success = 0 AND created_at > ?",
  )
    .bind(keyHash, since)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= maxAttempts) {
    c.header("Retry-After", String(windowMinutes * 60));
    return errorResponse(
      c,
      429,
      "too_many_attempts",
      `Trop de tentatives. Réessayez dans ${windowMinutes} minutes.`,
    );
  }

  const user = await env.DB.prepare(
    "SELECT id, email, display_name, password_hash, role, is_active FROM users WHERE email = ? AND auth_provider = 'password'",
  )
    .bind(email)
    .first<UserRow>();

  // Toujours calculer un hachage, même si le compte n'existe pas (pas d'énumération par le temps de réponse).
  const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_PASSWORD_HASH);
  const success = Boolean(user && user.is_active === 1 && user.password_hash && ok);

  await env.DB.prepare("INSERT INTO login_attempts (key_hash, success) VALUES (?, ?)")
    .bind(keyHash, success ? 1 : 0)
    .run();

  if (!success || !user) return errorResponse(c, 401, "invalid_credentials", INVALID_CREDENTIALS);

  await createSession(c, user.id);
  const publicUser: PublicUser = {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
  };
  return c.json({ user: publicUser });
});

authRoutes.post("/logout", async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get("/me", requireAuth, (c) => c.json({ user: c.get("user") }));
