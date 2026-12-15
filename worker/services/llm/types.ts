// Abstraction des fournisseurs de modèles de langage : SermonNotes ne dépend d'aucune API payante
// en particulier. Un fournisseur prend des messages et renvoie un texte (JSON attendu).

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface ChatRequest {
  messages: ChatMessage[];
  maxTokens: number;
  temperature?: number;
  /** Schéma JSON souhaité (utilisé si le fournisseur sait l'imposer). */
  jsonSchema?: Record<string, unknown>;
}

export interface ChatResult {
  text: string;
  usage: { inputTokens: number; outputTokens: number };
  /** Coût en neurones Workers AI (0 pour un fournisseur externe ou la simulation). */
  neurons: number;
}

export interface LlmProvider {
  readonly id: "workers-ai" | "openai-compatible" | "mock";
  readonly model: string;
  /** Estimation du coût (neurones) avant l'appel, pour le budget quotidien. */
  estimateNeurons(inputChars: number, maxOutputTokens: number): number;
  chat(req: ChatRequest): Promise<ChatResult>;
}

export class LlmError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
  }
}
