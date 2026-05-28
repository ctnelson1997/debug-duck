import { Resend } from 'resend';

export interface Mailer {
  sendMagicLink(to: string, magicLinkUrl: string): Promise<void>;
}

export class ConsoleMailer implements Mailer {
  async sendMagicLink(to: string, magicLinkUrl: string): Promise<void> {
    console.log('\n────────────────────────────────────────');
    console.log('Debug Duck magic link (no RESEND_API_KEY set — logging instead of sending):');
    console.log(`  to:   ${to}`);
    console.log(`  link: ${magicLinkUrl}`);
    console.log('────────────────────────────────────────\n');
  }
}

export class ResendMailer implements Mailer {
  private readonly resend: Resend;
  constructor(
    apiKey: string,
    private readonly from: string,
  ) {
    this.resend = new Resend(apiKey);
  }

  async sendMagicLink(to: string, magicLinkUrl: string): Promise<void> {
    const result = await this.resend.emails.send({
      from: this.from,
      to,
      subject: 'Your Debug Duck sign-in link',
      text: `Click to sign in to Debug Duck:\n\n${magicLinkUrl}\n\nThis link expires in 15 minutes. If you didn't request it, you can ignore this email.`,
      html: `<p>Click to sign in to Debug Duck:</p><p><a href="${escapeHtml(magicLinkUrl)}">${escapeHtml(magicLinkUrl)}</a></p><p>This link expires in 15 minutes. If you didn't request it, you can ignore this email.</p>`,
    });
    if (result.error) {
      throw new Error(`Resend error: ${result.error.message}`);
    }
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '"' ? '&quot;' : '&#39;',
  );
}

export function createMailer(env: { RESEND_API_KEY?: string; RESEND_FROM?: string }): Mailer {
  if (env.RESEND_API_KEY) {
    return new ResendMailer(env.RESEND_API_KEY, env.RESEND_FROM ?? 'Debug Duck <no-reply@debugduck.local>');
  }
  return new ConsoleMailer();
}
