/**
 * P143 NCB-001 on Node: mail over Brevo's HTTP API (the cases are `helpers/ncb-cases-mail.ts`; `ncb-workerd.test.ts`
 * runs the same cases on a Worker). Plus what only a unit can see: the request the mailer builds.
 */
import { EmailConfigState } from '../src/email/EmailConfigState';
import { Mailer } from '../src/email/Mailer';
import { mailCases } from './helpers/ncb-cases-mail';
import { nodeTarget, type Target } from './helpers/ncb';

jest.setTimeout(60000);

describe('on Node', () => {
  let node: Awaited<ReturnType<typeof nodeTarget>>;
  let target: Target;
  beforeAll(async () => {
    node = await nodeTarget('ncb001');
    target = node.target;
  });
  afterAll(async () => node && node.stop());
  mailCases('Node', () => target);
});

describe('the mailer, as a unit', () => {
  function brevoMailer() {
    const fs = require('fs') as typeof import('fs');
    const os = require('os') as typeof import('os');
    const path = require('path') as typeof import('path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncb001-unit-'));
    const config = new EmailConfigState(dir);
    Object.assign(config.config, { enabled: true, transport: 'brevo', fromAddress: 'a@studio.test', fromName: '' });
    config.setApiKey('k');
    const mailer = new Mailer(config);
    const sent: Array<{ url: string; body: unknown }> = [];
    let answers: Array<{ status: number; body: string } | Error> = [];
    mailer.setFetchForTesting(async (url, init) => {
      sent.push({ url, body: JSON.parse(init.body) });
      const a = answers.shift() ?? { status: 201, body: '{"messageId":"<m1>"}' };
      if (a instanceof Error) throw a;
      return { ok: a.status >= 200 && a.status < 300, status: a.status, text: async () => a.body };
    });
    return { mailer, sent, answer: (...a: typeof answers) => (answers = a), cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
  }

  it('sends one mail to a list as one request, with the reply-to, and hands on the messageId', async () => {
    const m = brevoMailer();
    const r = await m.mailer.send({ to: ['a@x.test', 'b@x.test'], subject: 's', text: 't', html: '<p>t</p>', replyTo: 'r@x.test' });
    expect(r).toEqual({ success: true, messageId: '<m1>' });
    expect(m.sent).toHaveLength(1);
    expect(m.sent[0].url).toBe('https://api.brevo.com/v3/smtp/email');
    expect(m.sent[0].body).toEqual({
      sender: { email: 'a@studio.test' },
      to: [{ email: 'a@x.test' }, { email: 'b@x.test' }],
      subject: 's',
      textContent: 't',
      htmlContent: '<p>t</p>',
      replyTo: { email: 'r@x.test' }
    });
    m.cleanup();
  });

  it('a network failure is retried once, as SMTP is, and then says so', async () => {
    const m = brevoMailer();
    m.answer(new Error('connect ECONNREFUSED'), new Error('connect ECONNREFUSED'));
    const r = await m.mailer.send({ to: 'a@x.test', subject: 's', text: 't' });
    expect(r.success).toBe(false);
    expect(r.retried).toBe(true);
    expect(r.error).toMatch(/Brevo's API: connect ECONNREFUSED/);
    expect(m.sent).toHaveLength(2);
    m.cleanup();
  });

  it('nodemailer is not loaded by a backend that sends through an API', () => {
    jest.isolateModules(() => {
      const before = Object.keys(require.cache).filter((k) => k.includes(`${require('path').sep}nodemailer${require('path').sep}`)).length;
      require('../src/email/Mailer');
      const after = Object.keys(require.cache).filter((k) => k.includes(`${require('path').sep}nodemailer${require('path').sep}`)).length;
      expect(after).toBe(before);
    });
  });
});

describe('the mailer, as a unit: what is retried', () => {
  it('a 4xx answer is not retried; a 5xx is, once', async () => {
    const fs = require('fs') as typeof import('fs');
    const os = require('os') as typeof import('os');
    const path = require('path') as typeof import('path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ncb001-retry-'));
    const config = new EmailConfigState(dir);
    Object.assign(config.config, { enabled: true, transport: 'brevo', fromAddress: 'a@studio.test' });
    config.setApiKey('k');
    const mailer = new Mailer(config);
    let calls = 0;
    const statuses = [400, 503, 201];
    mailer.setFetchForTesting(async () => {
      const status = statuses[calls++];
      return { ok: status < 300, status, text: async () => (status < 300 ? '{"messageId":"<x>"}' : '{"message":"no"}') };
    });
    const refused = await mailer.send({ to: 'a@x.test', subject: 's', text: 't' });
    expect(refused).toEqual({ success: false, error: "Failed to send email via Brevo's API (400): no" });
    expect(calls).toBe(1);
    const recovered = await mailer.send({ to: 'a@x.test', subject: 's', text: 't' });
    expect(recovered).toEqual({ success: true, messageId: '<x>', retried: true });
    expect(calls).toBe(3);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
