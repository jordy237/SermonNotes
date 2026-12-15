// Tarifs Workers AI en neurones par million de jetons (entrée / sortie).
// Relevés le 15/12/2026 sur developers.cloudflare.com/workers-ai/platform/pricing — à revérifier.
export const NEURONS_PER_MILLION: Record<string, { input: number; output: number }> = {
  "@cf/mistralai/mistral-small-3.1-24b-instruct": { input: 31876, output: 50488 },
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast": { input: 26668, output: 204805 },
  "@cf/meta/llama-4-scout-17b-16e-instruct": { input: 24545, output: 77273 },
  "@cf/openai/gpt-oss-120b": { input: 31818, output: 68182 },
  "@cf/openai/gpt-oss-20b": { input: 18182, output: 27273 },
  "@cf/qwen/qwen3-30b-a3b-fp8": { input: 4625, output: 30475 },
  "@cf/google/gemma-3-12b-it": { input: 31371, output: 50560 },
  "@cf/google/gemma-4-26b-a4b-it": { input: 9091, output: 27273 },
};

/** Modèles pour lesquels Workers AI documente le mode JSON (response_format json_schema). */
export const JSON_MODE_MODELS = new Set([
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/meta/llama-3.1-8b-instruct",
  "@cf/meta/llama-3-8b-instruct",
]);

export const DEFAULT_WORKERS_AI_MODEL = "@cf/mistralai/mistral-small-3.1-24b-instruct";

/** Le français compte en moyenne ~3,2 caractères par jeton. */
export const CHARS_PER_TOKEN = 3.2;

export function neuronsFor(model: string, inputTokens: number, outputTokens: number): number {
  const p = NEURONS_PER_MILLION[model] ?? NEURONS_PER_MILLION[DEFAULT_WORKERS_AI_MODEL]!;
  return (inputTokens * p.input + outputTokens * p.output) / 1_000_000;
}
