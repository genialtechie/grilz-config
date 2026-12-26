import { randomUUID } from 'node:crypto';

// Email through Resend. Without RESEND_API_KEY nothing is sent and callers
// record the lead as "email skipped", so leads are never lost. Marketing mail
// goes out from its own subdomain (EMAIL_MARKETING_FROM_DOMAIN), so a
// complaint about a newsletter can't hurt the reputation lead mail relies on.

export type EmailEnv = {
  RESEND_API_KEY?: string;
  EMAIL_FROM_DOMAIN?: string;
  /** Marketing sender domain; marketing mail isn't sent without it. */
  EMAIL_MARKETING_FROM_DOMAIN?: string;
  /** Tests point this at a local mock. */
  RESEND_BASE_URL?: string;
};

export type Attachment = { filename: string; content: Uint8Array; contentId: string; contentType: string };

export type Email = {
  fromName: string;
  /** Sender mailbox on the email domain: leads@ (default) for lead mail, hello@ for account mail. */
  fromLocal?: 'leads' | 'hello';
  /** marketing: sent from the marketing subdomain. */
  stream?: 'transactional' | 'marketing';
  to: string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string[];
  attachments?: Attachment[];
  headers?: Record<string, string>;
  /** Resend sends one email per key (kept 24 hours), so a caller that may send again passes its own. */
  idempotencyKey?: string;
};

export type SendResult = { ok: true; id: string } | { ok: false; reason: 'not_configured' | 'rejected' | 'unreachable'; detail?: string };

export const fromDomain = (env: EmailEnv, stream: Email['stream'] = 'transactional') =>
  stream === 'marketing' ? env.EMAIL_MARKETING_FROM_DOMAIN ?? '' : env.EMAIL_FROM_DOMAIN || 'vvslab.magpollo.com';

/** Display names can't carry quotes or angle brackets into the From header. */
const safeName = (name: string) => name.replace(/["<>\r\n]/g, '').slice(0, 60);

/** Per attempt. Two of these plus the pause must fit after the 40 second photo wait in api/leads.ts (60 seconds in all), or the claim is never given back. */
const TIMEOUT_MS = 7_000;

/** Resend was unreachable or busy: the same email may well go through later. */
export const isTransient = (result: SendResult) => !result.ok && (result.reason === 'unreachable' || (result.reason === 'rejected' && /^(429|5\d\d)/.test(result.detail ?? '')));

/** Sends once, and retries once after a short pause if Resend is unreachable or busy. */
export async function sendEmail(email: Email, env: EmailEnv): Promise<SendResult> {
  // One key for both attempts: if the first got through and only its answer was lost, the second sends nothing.
  const key = email.idempotencyKey ?? randomUUID();
  const first = await sendOnce(email, env, key);
  if (!isTransient(first)) return first;
  await new Promise((resolve) => setTimeout(resolve, 2000));
  return sendOnce(email, env, key);
}

async function sendOnce(email: Email, env: EmailEnv, key: string): Promise<SendResult> {
  if (!env.RESEND_API_KEY || !fromDomain(env, email.stream)) return { ok: false, reason: 'not_configured' };
  if (email.to.length === 0) return { ok: false, reason: 'rejected', detail: 'no recipients' };
  try {
    const response = await fetch(`${env.RESEND_BASE_URL || 'https://api.resend.com'}/emails`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': key },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        from: `${safeName(email.fromName)} <${email.fromLocal ?? 'leads'}@${fromDomain(env, email.stream)}>`,
        to: email.to,
        subject: email.subject.replace(/[\r\n]+/g, ' ').slice(0, 200),
        html: email.html,
        text: email.text,
        reply_to: email.replyTo?.length ? email.replyTo : undefined,
        headers: email.headers,
        attachments: email.attachments?.map((item) => ({
          filename: item.filename,
          content: Buffer.from(item.content).toString('base64'),
          content_id: item.contentId,
          content_type: item.contentType,
        })),
      }),
    });
    const body = (await response.json().catch(() => ({}))) as { id?: string; message?: string };
    // Resend already has an email with this key (sent, or still sending): not a failure.
    if (response.status === 409) return { ok: true, id: body.id ?? '' };
    if (!response.ok || !body.id) return { ok: false, reason: 'rejected', detail: `${response.status} ${body.message ?? ''}`.trim() };
    return { ok: true, id: body.id };
  } catch (error) {
    return { ok: false, reason: 'unreachable', detail: error instanceof Error ? error.message : String(error) };
  }
}
