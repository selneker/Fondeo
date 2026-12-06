import { Global, Inject, Injectable, Logger, Module } from '@nestjs/common';
import { APP_CONFIG } from '../config/app-config.module';
import type { AppConfig } from '../config/app-config';
import { MAIL_PORT, MailMessage, MailPort } from './mail.port';

/**
 * Development mail adapter: logs the message instead of sending it.
 * The body (which contains one-time links) is only logged outside production.
 */
@Injectable()
export class ConsoleMail implements MailPort {
  private readonly logger = new Logger(ConsoleMail.name);

  constructor(private readonly includeBody: boolean) {}

  async send(message: MailMessage): Promise<void> {
    this.logger.log(
      `[mail] to=${message.to} subject="${message.subject}"${this.includeBody ? `\n${message.text}` : ''}`,
    );
  }
}

/** Resend HTTP adapter (no SMTP dependency). Throws on a non-2xx response. */
@Injectable()
export class ResendMail implements MailPort {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
  ) {}

  async send(message: MailMessage): Promise<void> {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ from: this.from, to: [message.to], subject: message.subject, text: message.text }),
    });
    if (!response.ok) {
      throw new Error(`Resend rejected the email (${response.status}): ${(await response.text()).slice(0, 300)}`);
    }
  }
}

@Global()
@Module({
  providers: [
    {
      provide: MAIL_PORT,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): MailPort =>
        config.mailProvider === 'resend' && config.resendApiKey
          ? new ResendMail(config.resendApiKey, config.mailFrom)
          : new ConsoleMail(!config.isProduction),
    },
  ],
  exports: [MAIL_PORT],
})
export class MailModule {}

export const InjectMail = () => Inject(MAIL_PORT);
