import { Inject, Injectable, Logger } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { ChatModel } from '../ports/chat-model.js';

/** DeepSeek's OpenAI-compatible chat API in JSON mode. The key never leaves this process. */
@Injectable()
export class DeepSeekChatModel implements ChatModel {
  private readonly logger = new Logger('DeepSeek');

  constructor(@Inject(ENV) private readonly env: Env) {}

  async json(system: string, user: string, options: { timeoutMs?: number; retries?: number; temperature?: number } = {}): Promise<unknown> {
    const key = this.env.DEEPSEEK_API_KEY;
    if (!key) throw new DomainError('unavailable', 'ai_unavailable');
    const tries = 1 + (options.retries ?? 1);
    for (let attempt = 1; attempt <= tries; attempt++) {
      try {
        const res = await fetch('https://api.deepseek.com/chat/completions', {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
          body: JSON.stringify({
            model: this.env.DEEPSEEK_MODEL,
            temperature: options.temperature ?? 0,
            response_format: { type: 'json_object' },
            messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          }),
          signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
        });
        if (!res.ok) throw new Error(`status ${res.status}`);
        const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
        const content = body.choices?.[0]?.message?.content;
        if (!content) throw new Error('empty answer');
        return JSON.parse(content) as unknown;
      } catch (e) {
        this.logger.warn(`attempt ${attempt}/${tries} failed: ${(e as Error).message}`);
      }
    }
    throw new DomainError('unavailable', 'ai_unavailable');
  }
}
