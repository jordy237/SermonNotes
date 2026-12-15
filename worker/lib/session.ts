import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { PublicUser, UserRole } from "../../shared/types";
import type { AppContext, Env } from "../env";
import { randomToken, sha256Hex } from "./crypto";
import { HttpError, intVar, nowIso } from "./http";

/** Préfixe __Host- : cookie lié à l'origine exacte, Secure, Path=/ et sans Domain (plus strict). */
export const SESSION_COOKIE_SECURE = "__Host-sn_session";
export const SESSION_COOKIE_DEV = "sn_session";

export function isDev(env: Env): boolean {
  return env.ENVIRONMENT === "development";
}

export function sessionCookieName(env: Env): string {
  return isDev(env) ? SESSION_COOKIE_DEV : SESSION_COOKIE_SECURE;
}

/** L'identifiant stocké en base est l'empreinte du jeton (+ poivre serveur facultatif). */
export async function sessionIdFromToken(token: string, env: Env): Promise<string> {
  return sha256Hex(`${env.SESSION_PEPPER ?? ""}:${token}`);
}

export function sessionExpiry(env: Env, from = Date.now()): Date {
  return new Date(from + intVar(env.SESSION_TTL_HOURS, 168) * 3600_000);
}

/** En production, le poivre des sessions est obligatoire (secret `SESSION_PEPPER`). */
export function assertSessionConfig(env: Env): void {
  if (!isDev(env) && (env.SESSION_PEPPER ?? "").length < 32) {
    throw new HttpError(
      503,
      "server_misconfigured",
      "Configuration du serveur incomplète : le secret SESSION_PEPPER (32 caractères minimum) n'est pas défini.",
    );
  }
}

export async function createSession(c: Context<AppContext>, userId: string): Promise<void> {
  const env = c.env;
  assertSessionConfig(env);
  const token = randomToken(32);
  const id = await sessionIdFromToken(token, env);
  const expires = sessionExpiry(env);
  const ua = (c.req.header("user-agent") ?? "").slice(0, 300);
  const ip = c.req.header("cf-connecting-ip") ?? "";
  const ipHash = ip ? (await sha256Hex(`${env.SESSION_PEPPER ?? ""}:${ip}`)).slice(0, 16) : null;

  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO sessions (id, user_id, expires_at, last_seen_at, user_agent, ip_hash) VALUES (?, ?, ?, ?, ?, ?)",
    ).bind(id, userId, expires.toISOString(), nowIso(), ua, ipHash),
    env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(nowIso(), userId),
    // Ménage opportuniste des sessions expirées (pas de cron nécessaire).
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(nowIso()),
  ]);

  setCookie(c, sessionCookieName(env), token, {
    httpOnly: true,
    secure: !isDev(env),
    sameSite: "Lax",
    path: "/",
    expires,
  });
}

interface SessionRow {
  session_id: string;
  expires_at: string;
  id: string;
  email: string;
  display_name: string | null;
  role: UserRole;
  is_active: number;
  approval_status: string;
}

export async function loadSession(
  c: Context<AppContext>,
): Promise<{ user: PublicUser; sessionId: string } | null> {
  const env = c.env;
  const token = getCookie(c, sessionCookieName(env));
  if (!token || token.length > 200) return null;
  const id = await sessionIdFromToken(token, env);

  const row = await env.DB.prepare(
    `SELECT s.id AS session_id, s.expires_at, u.id, u.email, u.display_name, u.role, u.is_active, u.approval_status
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ?`,
  )
    .bind(id)
    .first<SessionRow>();

  if (!row) return null;
  if (row.expires_at < nowIso() || row.is_active !== 1 || row.approval_status !== "approved") {
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
    return null;
  }
  return {
    sessionId: row.session_id,
    user: { id: row.id, email: row.email, displayName: row.display_name, role: row.role },
  };
}

export async function destroySession(c: Context<AppContext>): Promise<void> {
  const env = c.env;
  const token = getCookie(c, sessionCookieName(env));
  if (token) {
    const id = await sessionIdFromToken(token, env);
    await env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(id).run();
  }
  deleteCookie(c, sessionCookieName(env), { path: "/", secure: !isDev(env) });
}
