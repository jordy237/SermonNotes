import type { Env } from "../../env";
import { CHARS_PER_TOKEN, DEFAULT_WORKERS_AI_MODEL, JSON_MODE_MODELS, neuronsFor } from "./pricing";
import { mockChat } from "./mock";
import { LlmError, type ChatRequest, type ChatResult, type LlmProvider } from "./types";

const approxTokens = (chars: number) => Math.ceil(chars / CHARS_PER_TOKEN);
const inputChars = (req: ChatRequest) => req.messages.reduce((n, m) => n + m.content.length, 0);

// ── Workers AI (par défaut, inclus dans l'offre gratuite Cloudflare) ────────────────────
class WorkersAiProvider implements LlmProvider {
  readonly id = "workers-ai" as const;
  constructor(
    private readonly ai: Ai,
    readonly model: string,
  ) {}

  estimateNeurons(chars: number, maxOutputTokens: number) {
    // On compte la moitié de la sortie maximale : les réponses n'utilisent presque jamais tout.
    return neuronsFor(this.model, approxTokens(chars), Math.round(maxOutputTokens / 2));
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    const body: Record<string, unknown> = {
      messages: req.messages,
      max_tokens: req.maxTokens, // indispensable : la valeur par défaut de Workers AI est très basse
      temperature: req.temperature ?? 0.2,
    };
    if (req.jsonSchema && JSON_MODE_MODELS.has(this.model)) {
      body.response_format = { type: "json_schema", json_schema: req.jsonSchema };
    }
    let out: { response?: unknown; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    try {
      out = (await this.ai.run(this.model as Parameters<Ai["run"]>[0], body as never)) as typeof out;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      // « JSON Mode couldn't be met », surcharge, délai : on peut réessayer.
      throw new LlmError(`Workers AI : ${msg}`, true);
    }
    const text = typeof out.response === "string" ? out.response : JSON.stringify(out.response ?? "");
    const inputTokens = out.usage?.prompt_tokens ?? approxTokens(inputChars(req));
    const outputTokens = out.usage?.completion_tokens ?? approxTokens(text.length);
    return { text, usage: { inputTokens, outputTokens }, neurons: neuronsFor(this.model, inputTokens, outputTokens) };
  }
}

// ── Tout service compatible OpenAI (Ollama auto-hébergé, Mistral, Groq, OpenRouter…) ────
class OpenAiCompatibleProvider implements LlmProvider {
  readonly id = "openai-compatible" as const;
  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string | undefined,
    readonly model: string,
    private readonly jsonMode: boolean,
  ) {}

  estimateNeurons() {
    return 0; // hors quota Cloudflare
  }

  async chat(req: ChatRequest): Promise<ChatResult> {
    const res = await fetch(`${this.baseUrl.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
      },
      body: JSON.stringify({
        model: this.model,
        messages: req.messages,
        max_tokens: req.maxTokens,
        temperature: req.temperature ?? 0.2,
        ...(this.jsonMode ? { response_format: { type: "json_object" } } : {}),
      }),
    }).catch((e: unknown) => {
      throw new LlmError(`Fournisseur LLM injoignable : ${e instanceof Error ? e.message : String(e)}`, true);
    });
    if (!res.ok) {
      const detail = (await res.text().catch(() => "")).slice(0, 300);
      throw new LlmError(`Fournisseur LLM : HTTP ${res.status} ${detail}`, res.status === 429 || res.status >= 500);
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    return {
      text,
      usage: { inputTokens: data.usage?.prompt_tokens ?? 0, outputTokens: data.usage?.completion_tokens ?? 0 },
      neurons: 0,
    };
  }
}

// ── Simulation (développement hors ligne, tests) ────────────────────────────────────────
class MockProvider implements LlmProvider {
  readonly id = "mock" as const;
  readonly model = "simulation";
  estimateNeurons() {
    return 0;
  }
  async chat(req: ChatRequest): Promise<ChatResult> {
    const text = mockChat(req);
    return { text, usage: { inputTokens: 0, outputTokens: 0 }, neurons: 0 };
  }
}

/**
 * Choix du fournisseur (variables d'environnement) :
 *   LLM_PROVIDER = workers-ai (défaut) | openai-compatible | mock
 *   LLM_MODEL    = modèle (défaut : Mistral Small 3.1 sur Workers AI)
 *   LLM_BASE_URL, LLM_API_KEY (secret), LLM_JSON_MODE = "true" pour openai-compatible
 */
export function getLlmProvider(env: Env): LlmProvider {
  const provider = env.LLM_PROVIDER || (env.TRANSCRIPTION_MOCK === "true" ? "mock" : "workers-ai");
  if (provider === "mock") return new MockProvider();
  if (provider === "openai-compatible") {
    if (!env.LLM_BASE_URL || !env.LLM_MODEL) {
      throw new LlmError("LLM_BASE_URL et LLM_MODEL sont requis pour un fournisseur compatible OpenAI.", false);
    }
    return new OpenAiCompatibleProvider(env.LLM_BASE_URL, env.LLM_API_KEY, env.LLM_MODEL, env.LLM_JSON_MODE === "true");
  }
  if (!env.AI) throw new LlmError("Workers AI n'est pas configuré (binding « AI » dans wrangler.jsonc).", false);
  return new WorkersAiProvider(env.AI, env.LLM_MODEL || DEFAULT_WORKERS_AI_MODEL);
}
