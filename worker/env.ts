import type { PublicUser } from "../shared/types";

/** Bindings et variables exposés au Worker (voir wrangler.jsonc). */
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  // Phases suivantes :
  // BUCKET: R2Bucket;
  // AI: Ai;
  // JOBS: Queue<JobMessage>;

  APP_NAME: string;
  SESSION_TTL_HOURS: string;
  PBKDF2_ITERATIONS: string;
  LOGIN_MAX_ATTEMPTS: string;
  LOGIN_WINDOW_MINUTES: string;
  MAX_UPLOAD_MB: string;
  DAILY_NEURON_BUDGET: string;
  DEFAULT_LANGUAGE: string;

  /** Secret côté serveur uniquement (wrangler secret put SESSION_PEPPER). */
  SESSION_PEPPER?: string;
  /** "development" en local (défini dans .dev.vars) : autorise les cookies non Secure sur http://localhost. */
  ENVIRONMENT?: string;
}

export interface AppVariables {
  user: PublicUser;
  sessionId: string;
}

export type AppContext = { Bindings: Env; Variables: AppVariables };
