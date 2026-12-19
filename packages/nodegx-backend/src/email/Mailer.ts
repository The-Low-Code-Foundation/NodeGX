/**
 * Mailer (BAK-002) — the one place this package sends mail: over SMTP via
 * nodemailer (the "boring, maintained" dependency the task calls for), or over
 * an HTTP mail API (Brevo's first), which is a `fetch` and so runs on a
 * Cloudflare Worker, where nodemailer cannot open its socket (HST-004 §6.4).
 * `email.json`'s `transport` chooses; every flow (sign-in codes, magic links,
 * reset, verification, the Send an email step, the test send) calls `send()`
 * and never knows which.
 *
 * Loud-failure doctrine (RUN-004, extended to email by this task): with no
 * SMTP configured, `send()` never queues, never drops silently, and never
 * pretends success — it resolves `{ success: false, error }` with an
 * ACTIONABLE message, which is what the flows, the Send Email node, and the
 * panel's test-send button all surface verbatim. Sends that ARE configured
 * are synchronous from the caller's point of view (`await`ed) with exactly
 * ONE documented retry on failure — no background queue pretending
 * otherwise (out of scope per the spec).
 *
 * @module nodegx-backend/email/Mailer
 */

import type { EmailConfigState } from './EmailConfigState';
import { recordEmailSend } from '../ops/metrics';

/**
 * nodemailer is loaded by the first SMTP send, not by this module: a backend that sends over an HTTP API (a Worker)
 * never loads it. Plain `require` for the reason the rest of the codebase uses it for CJS dependencies.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function nodemailer(): any {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('nodemailer');
}

/** The `fetch` an HTTP transport posts with (the platform's, unless a test hands in its own). */
export type MailFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{
  ok: boolean;
  status: number;
  text(): Promise<string>;
}>;

export interface SendEmailRequest {
  /** One address, or several (P132 BWF-007: a workflow's Send an email step sends one email to a list). */
  to: string | string[];
  subject: string;
  text: string;
  html?: string;
  /** Where an answer goes, when it is not the "from" address (P132 BWF-007). */
  replyTo?: string;
}

export interface SendEmailResult {
  success: boolean;
  error?: string;
  /** True when the first attempt failed and the documented retry ran (whether or not it then succeeded). */
  retried?: boolean;
  /** The SMTP server's id for the message, when it gave one (P132 BWF-007: a workflow step hands it on). */
  messageId?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Transport = { sendMail(opts: Record<string, unknown>): Promise<any> };

export class Mailer {
  private readonly config: EmailConfigState;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private transportOverride: Transport | null = null;
  private fetchOverride: MailFetch | null = null;

  constructor(config: EmailConfigState) {
    this.config = config;
  }

  /** Test-only seam: the `fetch` an HTTP transport uses, instead of the platform's. */
  setFetchForTesting(fetcher: MailFetch | null): void {
    this.fetchOverride = fetcher;
  }

  /** Test-only seam: inject a fake transport instead of a real nodemailer one. */
  setTransportForTesting(transport: Transport | null): void {
    this.transportOverride = transport;
  }

  private buildTransport(): Transport {
    if (this.transportOverride) return this.transportOverride;
    const { smtp } = this.config.config;
    return nodemailer().createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.username ? { user: smtp.username, pass: this.config.getSmtpPassword() } : undefined
    });
  }

  /**
   * Send one email. Resolves — never rejects — with a `SendEmailResult`, so
   * every caller (HTTP routes, the Send Email node, the test-send admin
   * route) gets the same loud-but-safe shape instead of having to catch.
   */
  async send(req: SendEmailRequest): Promise<SendEmailResult> {
    if (!this.config.isConfigured()) {
      // Counted as a failure: from an operator's chart, "SMTP was never
      // configured" and "SMTP is refusing" both mean mail is not going out.
      recordEmailSend(false);
      return { success: false, error: this.config.notConfiguredReason() };
    }

    const { fromAddress, fromName } = this.config.config;
    const from = fromName ? `"${fromName}" <${fromAddress}>` : fromAddress;
    const mailOptions: Record<string, unknown> = { from, to: req.to, subject: req.subject, text: req.text, html: req.html };
    if (req.replyTo) mailOptions.replyTo = req.replyTo;

    const first = await this.attempt(mailOptions);
    if (first.success) {
      recordEmailSend(true);
      return first;
    }
    // An HTTP API that ANSWERED with a refusal (a 4xx: wrong key, unverified sender) has decided; asking again sends
    // nothing and doubles the wait. Only a failure to reach it, or its own 5xx/429, is worth the one retry.
    if (first.definite) {
      recordEmailSend(false);
      return { success: false, error: first.error };
    }

    // Exactly one documented retry — the flows must tolerate slow/flaky SMTP
    // without wedging the request, but this is not a queue: two tries, then
    // an honest failure.
    const { definite: _definite, ...second } = await this.attempt(mailOptions);
    recordEmailSend(second.success);
    return { ...second, retried: true };
  }

  private async attempt(mailOptions: Record<string, unknown>): Promise<SendEmailResult & { definite?: boolean }> {
    if (this.config.config.transport === 'brevo') return this.attemptBrevo(mailOptions);
    try {
      const transport = this.buildTransport();
      const info = await transport.sendMail(mailOptions);
      return info && typeof info.messageId === 'string' ? { success: true, messageId: info.messageId } : { success: true };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { success: false, error: `Failed to send email via SMTP: ${message}` };
    }
  }

  /**
   * One POST to Brevo's transactional API (`POST /v3/smtp/email`, the `api-key` header). 201 carries `messageId`.
   * The key never appears in a result or a log line; Brevo's own message (`{ code, message }`) does, because it is
   * what says which setting is wrong ("Key not found", "sender not valid").
   */
  private async attemptBrevo(mailOptions: Record<string, unknown>): Promise<SendEmailResult & { definite?: boolean }> {
    const { fromAddress, fromName } = this.config.config;
    const recipients = (Array.isArray(mailOptions.to) ? mailOptions.to : [mailOptions.to]).map((email) => ({ email: String(email) }));
    const body: Record<string, unknown> = {
      sender: fromName ? { email: fromAddress, name: fromName } : { email: fromAddress },
      to: recipients,
      subject: mailOptions.subject,
      textContent: mailOptions.text
    };
    if (mailOptions.html) body.htmlContent = mailOptions.html;
    if (mailOptions.replyTo) body.replyTo = { email: String(mailOptions.replyTo) };
    const send: MailFetch = this.fetchOverride ?? ((url, init) => fetch(url, init));
    try {
      const res = await send(this.config.apiEndpoint(), {
        method: 'POST',
        headers: { 'api-key': this.config.getApiKey(), 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify(body)
      });
      const text = await res.text();
      let json: Record<string, unknown> = {};
      try {
        json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        /* not JSON: the status speaks */
      }
      if (res.ok) {
        return typeof json.messageId === 'string' ? { success: true, messageId: json.messageId } : { success: true };
      }
      const said = typeof json.message === 'string' ? json.message : text.slice(0, 200);
      return {
        success: false,
        error: `Failed to send email via Brevo's API (${res.status}): ${said || 'no reason given'}`,
        definite: res.status < 500 && res.status !== 429
      };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      return { success: false, error: `Failed to send email via Brevo's API: ${message}` };
    }
  }
}
