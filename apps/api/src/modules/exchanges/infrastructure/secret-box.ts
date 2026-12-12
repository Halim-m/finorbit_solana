import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ENV, type Env } from '../../../shared/config/env.js';
import { DomainError } from '../../../shared/kernel/domain-error.js';
import type { SecretBox } from '../ports/exchange-ports.js';

/** AES-256-GCM with a key derived from EXCHANGE_KEY_SECRET: iv.tag.ciphertext, base64url. A wrong key or edited value fails to open. */
@Injectable()
export class AesSecretBox implements SecretBox {
  private readonly key: Buffer | null;

  constructor(@Inject(ENV) env: Env) {
    this.key = env.EXCHANGE_KEY_SECRET ? createHash('sha256').update(env.EXCHANGE_KEY_SECRET).digest() : null;
  }

  configured() {
    return this.key !== null;
  }

  seal(plain: string) {
    if (!this.key) throw new DomainError('unavailable', 'exchanges_unavailable');
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return [iv, cipher.getAuthTag(), body].map((b) => b.toString('base64url')).join('.');
  }

  fingerprint(exchange: string, apiKey: string) {
    if (!this.key) throw new DomainError('unavailable', 'exchanges_unavailable');
    return createHmac('sha256', this.key).update(`${exchange}|${apiKey.trim()}`).digest('base64url');
  }

  open(sealed: string) {
    if (!this.key) throw new DomainError('unavailable', 'exchanges_unavailable');
    const [iv, tag, body] = sealed.split('.').map((p) => Buffer.from(p ?? '', 'base64url'));
    if (!iv || !tag || !body) throw new DomainError('unavailable', 'key_unreadable');
    try {
      const decipher = createDecipheriv('aes-256-gcm', this.key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
    } catch {
      throw new DomainError('unavailable', 'key_unreadable');
    }
  }
}
