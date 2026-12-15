import type { MiddlewareHandler } from "hono";
import type { AppContext } from "../env";
import { errorResponse } from "../lib/http";

/** En-têtes de sécurité ajoutés à toutes les réponses de l'API. */
export const securityHeaders: MiddlewareHandler<AppContext> = async (c, next) => {
  await next();
  c.header("X-Content-Type-Options", "nosniff");
  c.header("X-Frame-Options", "DENY");
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("Cache-Control", "no-store");
  c.header("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  // L'API ne renvoie que du JSON : rien ne doit y être exécuté ni affiché dans un cadre.
  c.header("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  c.header("Cross-Origin-Resource-Policy", "same-origin");
};

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Protection CSRF : toute requête qui modifie des données doit provenir de la même origine.
 * Combinée au cookie SameSite=Lax et à l'exigence d'un corps JSON, cela bloque les formulaires
 * malveillants hébergés sur un autre site.
 */
export const sameOriginGuard: MiddlewareHandler<AppContext> = async (c, next) => {
  if (SAFE_METHODS.has(c.req.method)) return next();

  const requestOrigin = new URL(c.req.url).origin;
  const origin = c.req.header("origin");
  const fetchSite = c.req.header("sec-fetch-site");

  if (origin && origin !== requestOrigin) {
    return errorResponse(c, 403, "forbidden_origin", "Origine de la requête non autorisée.");
  }
  if (!origin && fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") {
    return errorResponse(c, 403, "forbidden_origin", "Origine de la requête non autorisée.");
  }
  return next();
};
