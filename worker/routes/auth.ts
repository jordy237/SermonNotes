import { Hono } from "hono";
import type { PublicUser, UserRole } from "../../shared/types";
import type { AppContext } from "../env";
import { registerSchema } from "../../shared/auth";
import { dummyPasswordHash, effectiveIterations, hashIterations, hashPassword, sha256Hex, verifyPassword } from "../lib/crypto";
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
  approval_status: "pending" | "approved";
}

const INVALID_CREDENTIALS = "Adresse e-mail ou mot de passe incorrect.";

authRoutes.post("/login", async (c) => {
  const env = c.env;
  const body = await c.req.json().catch(() => null);
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return errorResponse(c, 400, "invalid_input", INVALID_CREDENTIALS);
  const { email, password } = parsed.data;

  // Limitation des tentatives : par couple (e-mail, IP), et par compte toutes IP confondues
  // (contre un essai de mots de passe réparti sur de nombreuses adresses IP).
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const keyHash = await sha256Hex(`${email}|${ip}`);
  const accountKey = await sha256Hex(`account|${email}`);
  const windowMinutes = intVar(env.LOGIN_WINDOW_MINUTES, 15);
  const maxAttempts = intVar(env.LOGIN_MAX_ATTEMPTS, 5);
  const maxAccountAttempts = intVar(env.LOGIN_ACCOUNT_MAX_ATTEMPTS, 20);
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString();
  const [perIp, perAccount] = await env.DB.batch<{ n: number }>([
    env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE key_hash = ? AND success = 0 AND created_at > ?").bind(keyHash, since),
    env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE key_hash = ? AND success = 0 AND created_at > ?").bind(accountKey, since),
    // Ménage : l'historique des tentatives n'est utile que quelques heures.
    env.DB.prepare("DELETE FROM login_attempts WHERE created_at < ?").bind(new Date(Date.now() - 2 * 86_400_000).toISOString()),
  ]);
  if ((perIp?.results[0]?.n ?? 0) >= maxAttempts || (perAccount?.results[0]?.n ?? 0) >= maxAccountAttempts) {
    c.header("Retry-After", String(windowMinutes * 60));
    return errorResponse(
      c,
      429,
      "too_many_attempts",
      `Trop de tentatives. Réessayez dans ${windowMinutes} minutes.`,
    );
  }

  const user = await env.DB.prepare(
    "SELECT id, email, display_name, password_hash, role, is_active, approval_status FROM users WHERE email = ? AND auth_provider = 'password'",
  )
    .bind(email)
    .first<UserRow>();

  // Toujours calculer un hachage, même si le compte n'existe pas (pas d'énumération par le temps de réponse).
  const iterations = effectiveIterations(intVar(env.PBKDF2_ITERATIONS, 100_000));
  const ok = await verifyPassword(password, user?.password_hash ?? dummyPasswordHash(iterations));
  const credentialsOk = Boolean(user && user.password_hash && ok);

  await env.DB.batch([
    env.DB.prepare("INSERT INTO login_attempts (key_hash, success) VALUES (?, ?)").bind(keyHash, credentialsOk ? 1 : 0),
    env.DB.prepare("INSERT INTO login_attempts (key_hash, success) VALUES (?, ?)").bind(accountKey, credentialsOk ? 1 : 0),
  ]);

  if (!credentialsOk || !user) return errorResponse(c, 401, "invalid_credentials", INVALID_CREDENTIALS);
  // Ces messages ne sont donnés qu'après un mot de passe correct : ils ne révèlent rien à un tiers.
  if (user.approval_status !== "approved") {
    return errorResponse(c, 403, "pending_approval", "Votre demande d'accès est en attente de validation par un administrateur.");
  }
  if (user.is_active !== 1) {
    return errorResponse(c, 403, "account_disabled", "Ce compte a été désactivé. Contactez un administrateur.");
  }

  await createSession(c, user.id);
  // Coût du hachage modifié (PBKDF2_ITERATIONS) : le mot de passe est réenregistré au nouveau
  // coût, maintenant qu'il est connu. Permet d'ajuster la sécurité ou le temps de calcul.
  if (user.password_hash && hashIterations(user.password_hash) !== iterations) {
    const rehashed = await hashPassword(password, iterations);
    await env.DB.prepare("UPDATE users SET password_hash = ? WHERE id = ?").bind(rehashed, user.id).run();
  }
  const publicUser: PublicUser = {
    id: user.id,
    email: user.email,
    displayName: user.display_name,
    role: user.role,
  };
  return c.json({ user: publicUser });
});

// ── Inscription (ouverte, validée ensuite par un administrateur) ─────────────────────────
const REGISTER_MAX_PER_HOUR = 5;
const REGISTERED = {
  ok: true,
  message: "Demande envoyée. Un administrateur doit valider votre compte avant que vous puissiez vous connecter.",
};

authRoutes.post("/register", async (c) => {
  const env = c.env;
  const parsed = registerSchema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return errorResponse(c, 400, "invalid_input", parsed.error.issues[0]?.message ?? "Données invalides.");
  }
  const { displayName, email, password, message, website } = parsed.data;

  // Robot : réponse identique à un succès, sans rien enregistrer.
  if (website) return c.json(REGISTERED, 202);

  // Limite : 5 demandes par heure et par adresse IP.
  const ip = c.req.header("cf-connecting-ip") ?? "local";
  const keyHash = await sha256Hex(`register|${ip}`);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const recent = await env.DB.prepare("SELECT COUNT(*) AS n FROM login_attempts WHERE key_hash = ? AND created_at > ?")
    .bind(keyHash, since)
    .first<{ n: number }>();
  if ((recent?.n ?? 0) >= REGISTER_MAX_PER_HOUR) {
    c.header("Retry-After", "3600");
    return errorResponse(c, 429, "too_many_attempts", "Trop de demandes depuis cette connexion. Réessayez dans une heure.");
  }
  await env.DB.prepare("INSERT INTO login_attempts (key_hash, success) VALUES (?, 1)").bind(keyHash).run();

  // Adresse déjà connue : même réponse qu'un succès (on ne révèle pas quels e-mails ont un compte).
  const existing = await env.DB.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first();
  if (existing) return c.json(REGISTERED, 202);

  const hash = await hashPassword(password, intVar(env.PBKDF2_ITERATIONS, 100_000));
  await env.DB.prepare(
    `INSERT INTO users (id, email, display_name, password_hash, auth_provider, role, approval_status, registration_message)
     VALUES (?, ?, ?, ?, 'password', 'reader', 'pending', ?)`,
  )
    .bind(crypto.randomUUID(), email, displayName, hash, message)
    .run();
  return c.json(REGISTERED, 202);
});

authRoutes.post("/logout", async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get("/me", requireAuth, (c) => c.json({ user: c.get("user") }));
