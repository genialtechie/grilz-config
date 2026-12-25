import { createHash } from 'node:crypto';
import { createDb, type Db } from './db.js';
import { isTransient, sendEmail, type Attachment, type EmailEnv } from './email.js';
import { customerEmail, depositPaidEmail, leadChangeEmail, shopEmail, shopPhotoEmail, shopSubject, type LeadForEmail } from './emailTemplates.js';
import { signLeadToken, type TokenEnv } from './leadTokens.js';
import { getPublishedTenant, type PublishedTenant, type TenantEnv } from './tenants.js';

// Delivers a lead to the shop exactly once. Two paths race to send the shop's
// email (the render finishing, or the fallback timer in the lead request); the
// first to set leads.notified_at wins, atomically, so the shop never gets two
// first emails. If the photo lands after the email went out, it follows as a
// reply in the same thread. If the shop's email can't go out for a passing reason
// (our database or Resend is down), the claim is given back, and the next path or
// the daily resendLeads sends it.

export type NotifyEnv = TenantEnv & EmailEnv & TokenEnv & {
  /** Where demo and test-shop leads go, and leads for a shop with no lead email yet. */
  PLATFORM_LEADS_EMAIL?: string;
  /** Public origin for logo links in emails. */
  PUBLIC_ORIGIN?: string;
};

/** timeout: fallback timer fired. photo: the photo just landed. final: no photo is coming. */
export type NotifyReason = 'timeout' | 'photo' | 'final';

export type LeadRow = {
  id: string;
  tenant_id: string;
  created_at: string;
  name: string;
  contact: string;
  email: string | null;
  note: string | null;
  spec: { summary?: string[] };
  price: LeadForEmail['price'];
  total: number | string;
  deposit: number | string | null;
  config_version: number;
  preview_path: string | null;
  photo_path: string | null;
  render_status: string;
  notified_at: string | null;
  photo_notified_at: string | null;
  deposit_paid_at?: string | null;
};

const toEmailLead = (row: LeadRow): LeadForEmail => ({
  id: row.id,
  name: row.name,
  contact: row.contact,
  email: row.email,
  note: row.note,
  summary: row.spec.summary ?? [],
  price: row.price,
  total: Number(row.total),
  deposit: row.deposit === null ? null : Number(row.deposit),
  configVersion: row.config_version,
  createdAt: row.created_at,
});

/** Who receives a shop's leads. Demo and test shops never email made-up addresses. */
export function recipientsFor(tenant: PublishedTenant, env: NotifyEnv): { to: string[]; test: boolean } {
  const platform = env.PLATFORM_LEADS_EMAIL ? [env.PLATFORM_LEADS_EMAIL] : [];
  if (tenant.kind === 'demo') return { to: platform, test: false };
  if (tenant.kind === 'fixture') return { to: platform, test: true };
  const shop = tenant.config.leads.email;
  return { to: shop.length ? shop : platform, test: false };
}

/** "Icebox Jewelers via VVS Lab"; the demo's own leads just say VVS Lab Demo. */
const senderName = (tenant: PublishedTenant) => (tenant.kind === 'demo' ? 'VVS Lab Demo' : `${tenant.config.brand.name} via VVS Lab`);

const threadId = (leadId: string, env: NotifyEnv) => `<lead-${leadId}@${env.EMAIL_FROM_DOMAIN || 'vvslab.magpollo.com'}>`;

const event = (db: Db, row: Pick<LeadRow, 'id' | 'tenant_id'>, type: string, data: Record<string, unknown> = {}) =>
  db.insert('lead_events', { lead_id: row.id, tenant_id: row.tenant_id, type, data }).catch((error) => console.error('lead event not saved', type, row.id, error instanceof Error ? error.message : error));

const media = async (db: Db, path: string | null, name: 'photo' | 'preview'): Promise<Attachment | null> => {
  if (!path) return null;
  try {
    return { filename: `${name}.jpg`, content: await db.download('lead-media', path), contentId: name, contentType: 'image/jpeg' };
  } catch {
    return null;
  }
};

export async function tenantFor(db: Db, tenantId: string, env: NotifyEnv): Promise<PublishedTenant | null> {
  const [row] = await db.select<{ slug: string }>('tenants', { id: `eq.${tenantId}`, select: 'slug' });
  if (!row) return null;
  const lookup = await getPublishedTenant(row.slug, env);
  return lookup.ok ? lookup.tenant : null;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The lead's shop, read again once if the database doesn't answer. 'unavailable' is worth another try later; null is not. */
async function shopForLead(db: Db, leadId: string, env: NotifyEnv): Promise<PublishedTenant | null | 'unavailable'> {
  let lead: Pick<LeadRow, 'id' | 'tenant_id'> | undefined;
  let reason: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await sleep(2000);
    try {
      [lead] = await db.select<Pick<LeadRow, 'id' | 'tenant_id'>>('leads', { id: `eq.${leadId}`, select: 'id,tenant_id' });
      if (!lead) return null;
      const [row] = await db.select<{ slug: string }>('tenants', { id: `eq.${lead.tenant_id}`, select: 'slug' });
      if (!row) return null;
      const lookup = await getPublishedTenant(row.slug, env);
      if (lookup.ok) return lookup.tenant;
      if (lookup.reason !== 'unavailable') return null;
      reason = lookup.reason;
    } catch (error) {
      reason = error instanceof Error ? error.message : error;
    }
  }
  console.error('lead email waits, shop not readable', leadId, reason);
  if (lead) await event(db, lead, 'email_failed', { reason: 'tenant_unavailable' });
  return 'unavailable';
}

/** The first email's subject, with the total it was sent with: a fitting picked later can change the lead's. */
async function firstSubject(db: Db, lead: LeadForEmail, test: boolean): Promise<string> {
  const [first] = await db.select<{ data: { total?: number } }>('lead_events', { lead_id: `eq.${lead.id}`, type: 'eq.email_sent', select: 'data', order: 'created_at', limit: '1' }).catch(() => []);
  return shopSubject({ name: lead.name, total: first?.data?.total ?? lead.total }, test);
}

export async function notifyLead(leadId: string, reason: NotifyReason, env: NotifyEnv): Promise<'sent' | 'skipped' | 'already' | 'failed' | 'photo_sent'> {
  const db = createDb(env);
  const origin = env.PUBLIC_ORIGIN || 'https://vvslab.io';

  // Read before anything is claimed, so a failed read leaves the lead for the next try.
  const tenant = await shopForLead(db, leadId, env);
  if (tenant === 'unavailable') return 'failed';

  // Claim the first email. Only one caller gets the row back.
  const claimedAt = new Date().toISOString();
  const [claimed] = await db.update<LeadRow>('leads', { id: `eq.${leadId}`, notified_at: 'is.null' }, { notified_at: claimedAt });

  if (!claimed) {
    // The first email already went. If the photo just landed, send it as a follow-up.
    if (reason !== 'photo') return 'already';
    const [row] = await db.update<LeadRow>('leads', { id: `eq.${leadId}`, photo_notified_at: 'is.null', photo_path: 'not.is.null' }, { photo_notified_at: new Date().toISOString() });
    if (!row) return 'already';
    if (!tenant) return 'failed';
    const { to, test } = recipientsFor(tenant, env);
    const photo = await media(db, row.photo_path, 'photo');
    if (!photo) return 'failed';
    const lead = toEmailLead(row);
    const email = await shopPhotoEmail({ lead, config: tenant.config, origin, subject: await firstSubject(db, lead, test) });
    const sent = await sendEmail(
      {
        fromName: senderName(tenant),
        to,
        ...email,
        replyTo: lead.email ? [lead.email] : undefined,
        attachments: [photo],
        headers: { 'In-Reply-To': threadId(lead.id, env), References: threadId(lead.id, env) },
      },
      env,
    );
    await event(db, row, sent.ok ? 'photo_sent' : 'email_failed', sent.ok ? { id: sent.id } : { reason: sent.reason, detail: sent.detail, kind: 'photo' });
    return sent.ok ? 'photo_sent' : 'failed';
  }

  const row = claimed;
  if (!tenant) {
    await event(db, row, 'email_failed', { reason: 'tenant_missing' });
    return 'failed';
  }
  const lead = toEmailLead(row);
  const [photo, preview] = await Promise.all([media(db, row.photo_path, 'photo'), previewIfNoPhoto(db, row)]);
  const images = { photo: Boolean(photo), preview: Boolean(preview) };
  const attachments = [photo ?? preview].filter((item): item is Attachment => item !== null);
  const photoPending = !photo && row.render_status === 'rendering' && reason !== 'final';
  if (photo) await db.update('leads', { id: `eq.${row.id}` }, { photo_notified_at: new Date().toISOString() }).catch(() => {});

  const { to, test } = recipientsFor(tenant, env);
  const depositOffer = test ? null : await depositOfferFor(db, row, tenant, origin);
  const shop = await shopEmail({ lead, config: tenant.config, origin, images, photoPending, test, depositOffer });
  let result: 'sent' | 'skipped' | 'failed' = 'skipped';
  if (to.length === 0) {
    await event(db, row, 'email_skipped', { reason: 'no_recipients' });
  } else {
    const sent = await sendEmail(
      {
        fromName: senderName(tenant),
        to,
        ...shop,
        replyTo: lead.email ? [lead.email] : undefined,
        attachments,
        headers: { 'Message-ID': threadId(lead.id, env), 'X-Entity-Ref-ID': lead.id },
        // The same email tried again later is sent once, even if the first try got through and only its answer was lost.
        idempotencyKey: `lead-${lead.id}-${createHash('sha256').update(JSON.stringify([to, shop, attachments.map((item) => item.contentId)])).digest('hex').slice(0, 16)}`,
      },
      env,
    );
    if (sent.ok) result = 'sent';
    else result = sent.reason === 'not_configured' ? 'skipped' : 'failed';
    await event(db, row, sent.ok ? 'email_sent' : sent.reason === 'not_configured' ? 'email_skipped' : 'email_failed', sent.ok ? { id: sent.id, reason, total: lead.total } : { reason: sent.reason, detail: sent.detail });
    if (!sent.ok && sent.reason !== 'not_configured') console.error('lead email failed', lead.id, sent.reason, sent.detail);
    if (isTransient(sent)) {
      // Give the claim back for a later try. The customer's confirmation goes out with that one.
      await db.update('leads', { id: `eq.${row.id}`, notified_at: `eq.${claimedAt}` }, { notified_at: null, ...(photo ? { photo_notified_at: null } : {}) }).catch((error) => console.error('lead claim not released', lead.id, error instanceof Error ? error.message : error));
      return 'failed';
    }
  }

  await confirmToCustomer(db, row, tenant, env, photo);
  return result;
}

/** Leads this old at most are sent late; older ones stay in the dashboard only. */
const RESEND_WINDOW_MS = 48 * 60 * 60 * 1000;
const MAX_FAILED_SENDS = 5;

/** Sends the shop emails that never went out (the daily cron): our database or Resend was down when the lead came in. */
export async function resendLeads(env: NotifyEnv, now = Date.now()): Promise<{ sent: number; failed: number }> {
  const db = createDb(env);
  const at = (ago: number) => new Date(now - ago).toISOString();
  // Younger leads may still be waiting on their photo.
  const waiting = await db.select<{ id: string }>('leads', { notified_at: 'is.null', and: `(created_at.gte.${at(RESEND_WINDOW_MS)},created_at.lt.${at(5 * 60 * 1000)})`, select: 'id', order: 'created_at', limit: '50' });
  let sent = 0;
  let failed = 0;
  for (const { id } of waiting) {
    // Still down: leave the rest for the next run.
    if (failed >= 3) break;
    if ((await db.count('lead_events', { lead_id: `eq.${id}`, type: 'eq.email_failed' })) >= MAX_FAILED_SENDS) continue;
    const result = await notifyLead(id, 'final', env).catch((error) => {
      console.error('lead resend failed', id, error instanceof Error ? error.message : error);
      return 'failed' as const;
    });
    if (result === 'sent') sent += 1;
    if (result === 'failed') failed += 1;
  }
  return { sent, failed };
}

/**
 * The customer's confirmation, when they left an email. It only ever carries our own studio
 * photo, never the uploaded capture, so the form can't mail arbitrary images.
 */
export async function confirmToCustomer(db: Db, row: LeadRow, tenant: PublishedTenant, env: NotifyEnv, ready?: Attachment | null): Promise<void> {
  const lead = toEmailLead(row);
  if (!lead.email) return;
  const origin = env.PUBLIC_ORIGIN || 'https://vvslab.io';
  const photo = ready === undefined ? await media(db, row.photo_path, 'photo') : ready;
  const depositHref = await depositLink(db, row, tenant, origin, env);
  const confirmation = await customerEmail({ lead, config: tenant.config, origin, images: { photo: Boolean(photo), preview: false }, depositHref });
  const replyTo = tenant.kind === 'shop' && tenant.config.leads.email.length ? tenant.config.leads.email : recipientsFor(tenant, env).to;
  const sent = await sendEmail({ fromName: tenant.config.brand.name, to: [lead.email], ...confirmation, replyTo, attachments: photo ? [photo] : [] }, env);
  if (sent.ok || sent.reason !== 'not_configured') await event(db, row, sent.ok ? 'confirmation_sent' : 'confirmation_failed', sent.ok ? { id: sent.id } : { reason: sent.reason });
}

/**
 * The shopper picked their fitting or added their Instagram after the shop's first email went:
 * one short follow-up in the same thread. `seen` is the lead as that change left it; if they have
 * changed it again since, this one stays quiet and the later change sends its own.
 */
export async function notifyLeadChange(leadId: string, seen: LeadRow, env: NotifyEnv): Promise<'sent' | 'skipped' | 'failed'> {
  const db = createDb(env);
  const [row] = await db.select<LeadRow>('leads', { id: `eq.${leadId}` });
  const same = (a: LeadRow, b: LeadRow) => a.note === b.note && (a.spec.summary ?? []).join('|') === (b.spec.summary ?? []).join('|');
  if (!row || !same(row, seen)) return 'skipped';
  const tenant = await tenantFor(db, row.tenant_id, env);
  if (!tenant) return 'skipped';
  const { to, test } = recipientsFor(tenant, env);
  if (to.length === 0) return 'skipped';
  const origin = env.PUBLIC_ORIGIN || 'https://vvslab.io';
  const lead = toEmailLead(row);
  const email = await leadChangeEmail({ lead, config: tenant.config, origin, subject: await firstSubject(db, lead, test) });
  const sent = await sendEmail(
    { fromName: senderName(tenant), to, ...email, replyTo: lead.email ? [lead.email] : undefined, headers: { 'In-Reply-To': threadId(lead.id, env), References: threadId(lead.id, env) } },
    env,
  );
  if (sent.ok || sent.reason !== 'not_configured') await event(db, row, sent.ok ? 'email_sent' : 'email_failed', sent.ok ? { id: sent.id, reason: 'change' } : { reason: sent.reason, detail: sent.detail, kind: 'change' });
  return sent.ok ? 'sent' : sent.reason === 'not_configured' ? 'skipped' : 'failed';
}

/** Tells the shop a customer paid their deposit (from the Stripe webhook, once per lead). */
export async function notifyDepositPaid(leadId: string, amount: number, env: NotifyEnv): Promise<'sent' | 'skipped' | 'failed'> {
  const db = createDb(env);
  const origin = env.PUBLIC_ORIGIN || 'https://vvslab.io';
  const [row] = await db.select<LeadRow>('leads', { id: `eq.${leadId}` });
  if (!row) return 'skipped';
  const tenant = await tenantFor(db, row.tenant_id, env);
  if (!tenant) return 'skipped';
  const { to } = recipientsFor(tenant, env);
  if (to.length === 0) return 'skipped';
  const lead = toEmailLead(row);
  const email = await depositPaidEmail({ lead, config: tenant.config, origin, amount });
  const sent = await sendEmail({ fromName: senderName(tenant), to, ...email, replyTo: lead.email ? [lead.email] : undefined, headers: { 'X-Entity-Ref-ID': `${lead.id}-deposit` } }, env);
  if (sent.ok || sent.reason !== 'not_configured') await event(db, row, sent.ok ? 'deposit_email_sent' : 'deposit_email_failed', sent.ok ? { id: sent.id } : { reason: sent.reason });
  if (!sent.ok && sent.reason !== 'not_configured') console.error('deposit email failed', lead.id, sent.reason, sent.detail);
  return sent.ok ? 'sent' : sent.reason === 'not_configured' ? 'skipped' : 'failed';
}

/** Where the customer pays the deposit from their email: the shop's own payment link, or our Stripe Checkout link. */
/**
 * Deposits start off (MAG-91). A shop's first design request offers them, while
 * deposits are off and Stripe isn't connected: a link to the deposit settings.
 */
export async function depositOfferFor(db: Db, row: LeadRow, tenant: PublishedTenant, origin: string): Promise<string | null> {
  if (tenant.kind !== 'shop' || tenant.config.deposit.mode !== 'none') return null;
  const [shop] = await db.select<{ stripe_charges_enabled: boolean | null }>('tenants', { id: `eq.${row.tenant_id}`, select: 'stripe_charges_enabled' }).catch(() => []);
  if (!shop || shop.stripe_charges_enabled) return null;
  // This request is already counted (notified_at was just set).
  const sent = await db.count('leads', { tenant_id: `eq.${row.tenant_id}`, notified_at: 'not.is.null' }).catch(() => 0);
  return sent === 1 ? `${origin.replace(/\/$/, '')}/dashboard/${tenant.slug}/shop?advanced=1#deposit` : null;
}

async function depositLink(db: Db, row: LeadRow, tenant: PublishedTenant, origin: string, env: NotifyEnv): Promise<string | null> {
  const deposit = tenant.config.deposit;
  if (row.deposit === null || Number(row.deposit) <= 0 || row.deposit_paid_at) return null;
  if (deposit.mode === 'link') return deposit.link ?? null;
  if (deposit.mode !== 'stripe') return null;
  const [shop] = await db
    .select<{ stripe_account_id: string | null; stripe_charges_enabled: boolean | null; status: string }>('tenants', { id: `eq.${row.tenant_id}`, select: 'stripe_account_id,stripe_charges_enabled,status' })
    .catch(() => []);
  if (!shop?.stripe_account_id || !shop.stripe_charges_enabled || shop.status !== 'live') return null;
  return `${origin.replace(/\/$/, '')}/api/deposit?lead=${row.id}&t=${signLeadToken('deposit', row.id, row.tenant_id, env)}`;
}

// The 3D capture, only needed when there is no photo yet.
async function previewIfNoPhoto(db: Db, row: LeadRow) {
  if (row.photo_path || !row.preview_path) return null;
  // The capture of a lead sent seconds ago may still be on its way to storage.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const preview = await media(db, row.preview_path, 'preview');
    if (preview || Date.now() - Date.parse(row.created_at) > 60_000) return preview;
    await sleep(1000);
  }
  return media(db, row.preview_path, 'preview');
}
