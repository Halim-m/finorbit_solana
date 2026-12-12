/**
 * A chat model that answers with JSON (DeepSeek, OpenAI-compatible API). Used for plain-English segment rules and
 * for labelling tokens CoinGecko leaves uncategorised. Prompts and answers are English. Without DEEPSEEK_API_KEY
 * every call throws DomainError('unavailable', 'ai_unavailable').
 */
export interface ChatModel {
  /** `system` sets the task, `user` is the input; the answer must be one JSON object, parsed and returned. */
  json(system: string, user: string, options?: { timeoutMs?: number; retries?: number; temperature?: number }): Promise<unknown>;
}

export const CHAT_MODEL = Symbol('ChatModel');
