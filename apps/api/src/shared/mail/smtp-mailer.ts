import { createTransport, type Transporter } from 'nodemailer';
import type { Mail, Mailer } from '../kernel/mailer.js';

export interface SmtpSettings {
  user: string;
  password: string;
  from: string;
  /** Unset = Gmail, which is what the first deployment uses; any SMTP provider works by setting a host. */
  host?: string | undefined;
}

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(private readonly settings: SmtpSettings) {
    this.transport = createTransport(
      settings.host
        ? { host: settings.host, port: 465, secure: true, auth: { user: settings.user, pass: settings.password } }
        : { service: 'gmail', auth: { user: settings.user, pass: settings.password } },
    );
  }

  async send(mail: Mail): Promise<void> {
    await this.transport.sendMail({
      from: `"Finorbit" <${this.settings.from}>`,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
    });
  }
}
