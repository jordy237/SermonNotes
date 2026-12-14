import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";

/** Erreur applicative convertie en réponse JSON homogène { error: { code, message } }. */
export class HttpError extends Error {
  constructor(
    public readonly status: ContentfulStatusCode,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function errorResponse(c: Context, status: ContentfulStatusCode, code: string, message: string) {
  return c.json({ error: { code, message } }, status);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

export function intVar(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}
