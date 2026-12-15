import type { PublicUser } from "../shared/types";

/** Bindings et variables exposés au Worker (voir wrangler.jsonc). */
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /** Workers AI (Whisper, LLM). Aucun stockage de fichiers : pas de R2. */
  AI?: Ai;

  APP_NAME: string;
  SESSION_TTL_HOURS: string;
  PBKDF2_ITERATIONS: string;
  LOGIN_MAX_ATTEMPTS: string;
  LOGIN_WINDOW_MINUTES: string;
  LOGIN_ACCOUNT_MAX_ATTEMPTS?: string;
  MAX_FILE_MB: string;
  DAILY_NEURON_BUDGET: string;
  DEFAULT_LANGUAGE: string;

  /** Secret côté serveur uniquement (wrangler secret put SESSION_PEPPER). */
  SESSION_PEPPER?: string;
  /** "development" en local (défini dans .dev.vars) : autorise les cookies non Secure sur http://localhost. */
  ENVIRONMENT?: string;
  /** "true" : transcription simulée, sans appel à Workers AI (tests locaux, aucun quota consommé). */
  TRANSCRIPTION_MOCK?: string;
  /** Fournisseur de modèle de langage : workers-ai (défaut) | openai-compatible | mock. */
  LLM_PROVIDER?: string;
  /** Modèle (défaut : @cf/mistralai/mistral-small-3.1-24b-instruct sur Workers AI). */
  LLM_MODEL?: string;
  /** Fournisseur compatible OpenAI : URL de base (ex. http://mon-serveur:11434/v1 pour Ollama). */
  LLM_BASE_URL?: string;
  /** Secret : clé d'API du fournisseur compatible OpenAI (wrangler secret put LLM_API_KEY). */
  LLM_API_KEY?: string;
  /** "true" pour demander une réponse JSON au fournisseur compatible OpenAI. */
  LLM_JSON_MODE?: string;
}

export interface AppVariables {
  user: PublicUser;
  sessionId: string;
}

export type AppContext = { Bindings: Env; Variables: AppVariables };
