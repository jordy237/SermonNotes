import type { MiddlewareHandler } from "hono";
import type { UserRole } from "../../shared/types";
import type { AppContext } from "../env";
import { errorResponse } from "../lib/http";
import { loadSession } from "../lib/session";

/** Exige une session valide ; expose `user` et `sessionId` dans le contexte. */
export const requireAuth: MiddlewareHandler<AppContext> = async (c, next) => {
  const session = await loadSession(c);
  if (!session) return errorResponse(c, 401, "unauthenticated", "Veuillez vous connecter.");
  c.set("user", session.user);
  c.set("sessionId", session.sessionId);
  return next();
};

const ROLE_RANK: Record<UserRole, number> = { reader: 1, editor: 2, admin: 3 };

/** Exige un rôle minimal (reader < editor < admin). À utiliser après requireAuth. */
export function requireRole(minimum: UserRole): MiddlewareHandler<AppContext> {
  return async (c, next) => {
    const user = c.get("user");
    if (!user || ROLE_RANK[user.role] < ROLE_RANK[minimum]) {
      return errorResponse(c, 403, "forbidden", "Droits insuffisants pour cette action.");
    }
    return next();
  };
}

export function hasRole(role: UserRole, minimum: UserRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum];
}
