export interface Mail {
  to: string;
  subject: string;
  text: string;
}

/** Sends one plain-text email. Fails loudly: callers decide whether the person needs to know. */
export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export const MAILER = Symbol('Mailer');
