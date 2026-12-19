/**
 * EmailConfigState (BAK-002) — the email subsystem's config, wired to disk
 * exactly like SecurityState (BAK-003) is: policy in a diffable, deployable,
 * MCP-editable JSON file; the one secret (the SMTP password) in the shared
 * `secrets.json` via the one `SecretsStore` convention (see `../config/SecretsStore`).
 *
 *   `<dataDir>/email.json`   — SMTP host/port/security, from-address/name,
 *                              the base-URL setting, the verification policy,
 *                              and template overrides. Diffable, deploys with
 *                              the backend, MCP-editable.
 *   `<dataDir>/secrets.json` — `email.smtpPassword`, in the `email` namespace of
 *                              the shared `SecretsStore` (whole-file read-modify-
 *                              write) so this never clobbers `adminToken` or
 *                              WF-005's `webhooks` secrets in the same file.
 *
 * `baseUrl` is the ONE canonical "deployed origin" setting for this backend —
 * defined here because email links need it first, but it is NOT an email-only
 * concept: BAK-004's OAuth redirects are specified to reuse this exact field.
 * Do not add a second base-URL setting; read `EmailConfigState.config.baseUrl`.
 *
 * @module nodegx-backend/email/EmailConfigState
 */

import * as fs from 'fs';
import * as path from 'path';

import { SecretsStore } from '../config/SecretsStore';
import { DEFAULT_TEMPLATES, EmailTemplate, TemplateId, isTemplateId } from './templates';
import { writeDataJSON } from '../config/dataDirStore';

/** The secrets.json namespace this subsystem owns (see config/SecretsStore). */
const EMAIL_SECRETS_NAMESPACE = 'email';
const SMTP_PASSWORD_KEY = 'smtpPassword';
/** The HTTP mail API's key (Brevo's `api-key`), beside the SMTP password in the same namespace. */
const API_KEY_KEY = 'apiKey';

/**
 * How mail leaves this backend. `smtp` is nodemailer over a socket, which a Node process can open and a Cloudflare
 * Worker cannot (HST-004 §6.4: "`nodemailer` cannot run on a Worker"). `brevo` is Brevo's transactional HTTP API, a
 * `fetch`, which runs on both. Another provider is another value here and another branch in `Mailer`.
 */
export const EMAIL_TRANSPORTS = ['smtp', 'brevo'] as const;
export type EmailTransport = (typeof EMAIL_TRANSPORTS)[number];

/** Where each HTTP transport sends, unless `api.endpoint` says otherwise. */
export const API_ENDPOINTS: Record<Exclude<EmailTransport, 'smtp'>, string> = {
  brevo: 'https://api.brevo.com/v3/smtp/email'
};

/**
 * An `api.endpoint` override is HTTPS, or plain HTTP on this machine only (a test's stand-in for the provider). The API
 * key travels in a header to whatever this names, so a typo'd or plaintext remote address is refused, not used.
 */
export function endpointProblem(endpoint: string): string | null {
  if (!endpoint) return null;
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return `api.endpoint "${endpoint}" is not an address`;
  }
  if (url.protocol === 'https:') return null;
  if (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) return null;
  return `api.endpoint must be https:// (or http:// on 127.0.0.1 for a test), not "${endpoint}"`;
}

const EMAIL_FILE = 'email.json';

export interface EmailConfig {
  version: 1;
  /** Master switch — off by default; loud-failure applies whether this is off or the SMTP fields are incomplete. */
  enabled: boolean;
  /** How mail leaves: `smtp` (the default) or an HTTP mail API (`brevo`). See {@link EMAIL_TRANSPORTS}. */
  transport: EmailTransport;
  /** For an HTTP transport: `endpoint` overrides the provider's own address (blank = the provider's). */
  api: { endpoint: string };
  smtp: {
    host: string;
    port: number;
    /** true = implicit TLS (typically port 465); false = plaintext/STARTTLS (typically 587/25). */
    secure: boolean;
    username: string;
  };
  fromAddress: string;
  fromName: string;
  /**
   * The backend's deployed origin, e.g. "https://api.example.com". Used to
   * build the links in reset/verify emails. Blank = falls back to
   * `http://<host>:<port>` at send time (correct for local dev only — a
   * loud warning surfaces in the test-send response when blank).
   */
  baseUrl: string;
  verification: {
    /** Send a verification email on signup. */
    sendOnSignup: boolean;
    /** Login policy toggle: block sign-in until `emailVerified` is true. */
    requireForLogin: boolean;
  };
  /** Per-backend overrides, keyed by template id. Blank fields fall back to the shipped default. */
  templates: Partial<Record<TemplateId, Partial<EmailTemplate>>>;
}

export function defaultEmailConfig(): EmailConfig {
  return {
    version: 1,
    enabled: false,
    transport: 'smtp',
    api: { endpoint: '' },
    smtp: { host: '', port: 587, secure: false, username: '' },
    fromAddress: '',
    fromName: '',
    baseUrl: '',
    verification: { sendOnSignup: false, requireForLogin: false },
    templates: {}
  };
}

/** Structural validation — refuses to start/save with a config that would silently misbehave. */
export function validateEmailConfig(candidate: unknown): string[] {
  const errors: string[] = [];
  if (!candidate || typeof candidate !== 'object') {
    return ['email config must be an object'];
  }
  const c = candidate as Partial<EmailConfig>;
  if (c.smtp !== undefined) {
    if (typeof c.smtp !== 'object' || c.smtp === null) errors.push('smtp must be an object');
    else {
      if (c.smtp.host !== undefined && typeof c.smtp.host !== 'string') errors.push('smtp.host must be a string');
      if (c.smtp.port !== undefined && (typeof c.smtp.port !== 'number' || !Number.isFinite(c.smtp.port))) {
        errors.push('smtp.port must be a number');
      }
      if (c.smtp.secure !== undefined && typeof c.smtp.secure !== 'boolean') errors.push('smtp.secure must be a boolean');
      if (c.smtp.username !== undefined && typeof c.smtp.username !== 'string') errors.push('smtp.username must be a string');
    }
  }
  if (c.enabled !== undefined && typeof c.enabled !== 'boolean') errors.push('enabled must be a boolean');
  if (c.transport !== undefined && !(EMAIL_TRANSPORTS as readonly string[]).includes(c.transport as string)) {
    errors.push(`transport must be one of ${EMAIL_TRANSPORTS.join(', ')}`);
  }
  if (c.api !== undefined) {
    if (typeof c.api !== 'object' || c.api === null) errors.push('api must be an object');
    else {
      for (const key of Object.keys(c.api)) if (key !== 'endpoint') errors.push(`unknown key "${key}" in api`);
      if (c.api.endpoint !== undefined && typeof c.api.endpoint !== 'string') errors.push('api.endpoint must be a string');
      else {
        const problem = endpointProblem(c.api.endpoint || '');
        if (problem) errors.push(problem);
      }
    }
  }
  if (c.fromAddress !== undefined && typeof c.fromAddress !== 'string') errors.push('fromAddress must be a string');
  if (c.fromName !== undefined && typeof c.fromName !== 'string') errors.push('fromName must be a string');
  if (c.baseUrl !== undefined && typeof c.baseUrl !== 'string') errors.push('baseUrl must be a string');
  if (c.verification !== undefined) {
    if (typeof c.verification !== 'object' || c.verification === null) errors.push('verification must be an object');
    else {
      if (c.verification.sendOnSignup !== undefined && typeof c.verification.sendOnSignup !== 'boolean') {
        errors.push('verification.sendOnSignup must be a boolean');
      }
      if (c.verification.requireForLogin !== undefined && typeof c.verification.requireForLogin !== 'boolean') {
        errors.push('verification.requireForLogin must be a boolean');
      }
    }
  }
  if (c.templates !== undefined) {
    if (typeof c.templates !== 'object' || c.templates === null) {
      errors.push('templates must be an object');
    } else {
      for (const [id, override] of Object.entries(c.templates)) {
        if (!isTemplateId(id)) {
          errors.push(`templates: unknown template id "${id}"`);
          continue;
        }
        if (override && typeof override !== 'object') errors.push(`templates.${id} must be an object`);
      }
    }
  }
  return errors;
}

/** P115 HST-011: the data dir's files are written through one seam (a host may keep them in a store). */
const atomicWriteJSON = writeDataJSON;

export class EmailConfigStartupError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'EmailConfigStartupError';
    this.code = code;
  }
}

export class EmailConfigState {
  readonly config: EmailConfig;
  private readonly dataDir: string;
  private smtpPassword: string;
  private apiKey: string;

  constructor(dataDir: string) {
    this.dataDir = dataDir;
    const configPath = path.join(dataDir, EMAIL_FILE);
    if (fs.existsSync(configPath)) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
      } catch (e) {
        throw new EmailConfigStartupError(
          'EMAIL_CONFIG_INVALID',
          `${configPath} is not valid JSON: ${e instanceof Error ? e.message : e}`
        );
      }
      const errors = validateEmailConfig(parsed);
      if (errors.length > 0) {
        throw new EmailConfigStartupError(
          'EMAIL_CONFIG_INVALID',
          `${configPath} is invalid:\n${errors.map((e) => `  - ${e}`).join('\n')}`
        );
      }
      // Merge over the default so a config written by an older version (fewer
      // fields) still has every key the current code expects.
      const base = defaultEmailConfig();
      const p = parsed as Partial<EmailConfig>;
      this.config = {
        ...base,
        ...p,
        smtp: { ...base.smtp, ...(p.smtp || {}) },
        api: { ...base.api, ...(p.api || {}) },
        verification: { ...base.verification, ...(p.verification || {}) },
        templates: { ...(p.templates || {}) }
      };
    } else {
      this.config = defaultEmailConfig();
    }

    const secrets = new SecretsStore(dataDir);
    this.smtpPassword = secrets.get(EMAIL_SECRETS_NAMESPACE, SMTP_PASSWORD_KEY) || '';
    this.apiKey = secrets.get(EMAIL_SECRETS_NAMESPACE, API_KEY_KEY) || '';
  }

  save(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    atomicWriteJSON(path.join(this.dataDir, EMAIL_FILE), this.config);
  }

  /**
   * BMG-011 §7: re-read email.json (and the SMTP password) after a restore.
   * A fresh instance does the reading, so the rules are the constructor's; the
   * live config is replaced in place. An invalid file is refused: the live
   * config is written back over it, and the refusal thrown.
   */
  reload(): void {
    let fresh: EmailConfigState;
    try {
      fresh = new EmailConfigState(this.dataDir);
    } catch (e) {
      this.save();
      throw e;
    }
    const live = this.config as unknown as Record<string, unknown>;
    for (const key of Object.keys(live)) delete live[key];
    Object.assign(live, fresh.config);
    this.smtpPassword = fresh.smtpPassword;
    this.apiKey = fresh.apiKey;
  }

  /** The plaintext SMTP password. Never serialized as part of `config` / never sent to the panel/MCP verbatim. */
  getSmtpPassword(): string {
    return this.smtpPassword;
  }

  /** Read-modify-write into `secrets.json` under the `email` namespace — never touches `adminToken` or `webhooks`. */
  setSmtpPassword(password: string): void {
    this.smtpPassword = password;
    new SecretsStore(this.dataDir).set(EMAIL_SECRETS_NAMESPACE, SMTP_PASSWORD_KEY, password);
  }

  /** The HTTP mail API's key. Never serialized as part of `config`, never sent to the panel or MCP. */
  getApiKey(): string {
    return this.apiKey;
  }

  /** Read-modify-write into `secrets.json` under the `email` namespace, as the SMTP password is. */
  setApiKey(key: string): void {
    this.apiKey = key;
    new SecretsStore(this.dataDir).set(EMAIL_SECRETS_NAMESPACE, API_KEY_KEY, key);
  }

  /** The address an HTTP transport posts to: the override, else the provider's own. */
  apiEndpoint(): string {
    const transport = this.config.transport;
    if (transport === 'smtp') return '';
    return (this.config.api.endpoint || '').trim() || API_ENDPOINTS[transport];
  }

  /**
   * Loud-failure gate: is there enough configuration to even attempt a send?
   * `enabled` is a deliberate second switch — an operator can have host/port
   * filled in while testing without every flow firing for real.
   */
  isConfigured(): boolean {
    if (!this.config.enabled || !this.config.fromAddress) return false;
    if (this.config.transport === 'smtp') return Boolean(this.config.smtp.host && this.config.smtp.port);
    return Boolean(this.apiKey);
  }

  /** Why sending isn't possible right now — the message that must reach flows, the node, and the panel. */
  notConfiguredReason(): string {
    if (this.config.transport !== 'smtp' && !this.apiKey) {
      return `Email is not configured for this backend: it sends through ${this.config.transport}'s API, and no API key is set. Set "apiKey" on the Email page of the backend manager (/_admin) or with the backend admin API before this can send mail.`;
    }
    if (this.config.transport === 'smtp' && (!this.config.smtp.host || !this.config.smtp.port)) {
      return 'Email is not configured for this backend: no SMTP host/port set. Set it up on the Email page of the backend manager (/_admin) or via the backend admin API before this can send mail.';
    }
    if (!this.config.fromAddress) {
      return 'Email is not configured for this backend: no "from" address set. Set one on the Email page of the backend manager (/_admin).';
    }
    if (!this.config.enabled) {
      return 'Email is configured but disabled for this backend. Turn it on at the top of the Email page of the backend manager (/_admin).';
    }
    return 'Email is not configured for this backend.';
  }

  /** The effective link origin for building email URLs — the configured baseUrl, or a documented local fallback. */
  effectiveBaseUrl(fallbackLocalUrl: string): { url: string; usedFallback: boolean } {
    if (this.config.baseUrl && this.config.baseUrl.trim()) {
      return { url: this.config.baseUrl.replace(/\/+$/, ''), usedFallback: false };
    }
    return { url: fallbackLocalUrl.replace(/\/+$/, ''), usedFallback: true };
  }

  /** The default template merged with any per-backend override — what actually gets sent/shown. */
  effectiveTemplate(id: TemplateId): EmailTemplate {
    const base = DEFAULT_TEMPLATES[id];
    const override = this.config.templates[id];
    if (!override) return base;
    return {
      subject: override.subject && override.subject.trim() ? override.subject : base.subject,
      text: override.text && override.text.trim() ? override.text : base.text,
      html: override.html && override.html.trim() ? override.html : base.html
    };
  }
}
