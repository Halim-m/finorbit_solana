import { Logger } from '@nestjs/common';
import type { Mail, Mailer } from '../kernel/mailer.js';

/** For development and tests: the mail goes to the log. Never used in production. */
export class ConsoleMailer implements Mailer {
  readonly sent: Mail[] = [];
  private readonly log = new Logger('ConsoleMailer');

  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
    this.log.log(`to=${mail.to} subject="${mail.subject}"\n${mail.text}`);
  }
}
