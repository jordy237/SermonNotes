import type { ApiError } from "../../shared/types";

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    /** Champs supplémentaires renvoyés par l'API (ex. existingSermonId). */
    public readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

/** Appelé quand l'API répond 401 (session expirée) : l'AuthProvider redirige vers la connexion. */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null) {
  onUnauthorized = fn;
}

/**
 * Client HTTP minimal. Le cookie de session (HttpOnly) est envoyé automatiquement ;
 * aucun jeton n'est jamais stocké ni lisible en JavaScript.
 */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    credentials: "same-origin",
    ...rest,
    headers: {
      Accept: "application/json",
      ...(json !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });

  if (res.ok) return (await res.json()) as T;

  const payload = (await res.json().catch(() => null)) as ApiError | null;
  const err = new ApiRequestError(
    res.status,
    payload?.error.code ?? "http_error",
    payload?.error.message ?? `Erreur ${res.status}`,
    (payload?.error as Record<string, unknown> | undefined) ?? {},
  );
  if (res.status === 401 && !path.startsWith("/auth/login")) onUnauthorized?.();
  throw err;
}
