import { DomainError } from '../kernel/domain-error.js';
import type { Mailer } from '../kernel/mailer.js';
import type { Env } from '../config/env.js';
import { ConsoleMailer } from './console-mailer.js';
import { SmtpMailer } from './smtp-mailer.js';

export function createMailer(env: Env): Mailer {
  if (env.MAIL_USER && env.MAIL_PASSWORD) {
    return new SmtpMailer({ user: env.MAIL_USER, password: env.MAIL_PASSWORD, from: env.MAIL_FROM ?? env.MAIL_USER, host: env.SMTP_HOST });
  }
  if (env.APP_ENV === 'production') {
    return {
      send: async () => {
        throw new DomainError('unavailable', 'email_not_configured');
      },
    };
  }
  return new ConsoleMailer();
}
