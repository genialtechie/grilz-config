import { createHash } from 'node:crypto';
import { FLASH_SALE } from '../src/lib/flashSale.js';
import { checkoutTrialEnd, hasCard, needsCard, TRIAL_DAYS, type TrialFields } from '../src/lib/trial.js';
import { analyticsContextFrom, trackServerEvent } from './analytics.js';
import { dropUnpaidDeal, portalWithoutCancel, type Subscription } from './cancelPlan.js';
import { createDb, hasDb, type Db } from './db.js';
import { checkLeadToken } from './leadTokens.js';
import { verifyLeadToken, type LeadEnv } from './leads.js';
import { notifyDepositPaid } from './notify.js';
import { stripe, stripeV2, StripeError, verifyStripeSignature, type StripeEnv } from './stripe.js';
import type { ApiResult } from './tenantApi.js';
import { forgetTenant, type TenantEnv } from './tenants.js';

// Stage 5: money.
//   Billing — a shop's $199/mo subscription through Stripe Checkout (trial days
//   carried over), managed in the Stripe customer portal, kept in sync by webhooks.
//   Deposits — shops connect their own Stripe account (standard Connect account,
//   Stripe-hosted onboarding); customers pay the exact deposit there and the
//   webhook marks the lead "deposit paid". Money never passes through Magpollo.

export type BillingEnv = TenantEnv &
  StripeEnv &
  LeadEnv & {
    STRIPE_PRICE_ID?: string;
    STRIPE_WEBHOOK_SECRET?: string;
    STRIPE_CONNECT_WEBHOOK_SECRET?: string;
    PUBLIC_ORIGIN?: string;
    /** Set by Vercel. */
    VERCEL_ENV?: string;
    VERCEL_BRANCH_URL?: string;
  };

type Tenant = {
  id: string;
  slug: string;
  name: string;
  status: string;
  plan: string;
  trial_ends_at: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  stripe_account_id: string | null;
  stripe_charges_enabled: boolean;
  billing_status: string;
};
const TENANT = 'id,slug,name,status,plan,trial_ends_at,stripe_customer_id,stripe_subscription_id,stripe_account_id,stripe_charges_enabled,billing_status';

const reply = (status: number, body: unknown): ApiResult => ({ status, body, headers: { 'Cache-Control': 'no-store' } });
const origin = (env: BillingEnv) => (env.PUBLIC_ORIGIN || 'https://vvslab.io').replace(/\/$/, '');
/** Where Stripe sends someone back to: a preview's checkout returns to that preview, whose pages the live site may not have yet. */
const returnOrigin = (env: BillingEnv) => (env.VERCEL_ENV === 'preview' && env.VERCEL_BRANCH_URL ? `https://${env.VERCEL_BRANCH_URL}` : origin(env));

/** Days past a failed payment before a shop's page is paused. */
export const GRACE_DAYS = 7;

/**
 * Why a shop can't switch its own page back on without paying, once its trial is
 * out of the picture (trialExpired covers that): the plan was cancelled, or a
 * failed payment is past the grace period. Null when it can.
 */
export function unpaidReason(shop: TrialFields & { past_due_since?: string | null }, now = Date.now()): 'canceled' | 'past_due' | null {
  if (shop.plan === 'canceled' && !hasCard(shop)) return 'canceled';
  if (shop.billing_status === 'past_due' && shop.past_due_since && now - Date.parse(shop.past_due_since) > GRACE_DAYS * 864e5) return 'past_due';
  return null;
}

/** Checkout idempotency keys last this long, so a double tap opens one session. */
const TAP_SECONDS = 600;

async function tenantById(db: Db, id: string) {
  const [tenant] = await db.select<Tenant>('tenants', { id: `eq.${id}`, select: TENANT });
  return tenant ?? null;
}

const stripeFail = (error: unknown) => {
  console.error('stripe', error instanceof StripeError ? `${error.status} ${error.code}: ${error.message}` : error);
  return reply(error instanceof StripeError && error.code === 'not_configured' ? 503 : 502, { error: 'stripe', message: 'Payments aren’t available right now. Try again in a minute.' });
};

/** A code's id at Stripe while it works; undefined once it has ended. */
async function promotionFor(env: BillingEnv, code: string): Promise<string | undefined> {
  const found = await stripe<{ data?: { id: string }[] }>(env, 'GET', '/v1/promotion_codes', { code, active: true, limit: 1 });
  return found.data?.[0]?.id;
}

/** Still on the example prices every new shop starts with: none of them are the jeweler's. */
export async function onExamplePrices(db: Db, tenantId: string): Promise<boolean> {
  const [row] = await db.select<{ config: { pricing?: { source?: string } } | null }>('tenant_configs', { tenant_id: `eq.${tenantId}`, status: 'eq.published', select: 'config' });
  return row?.config?.pricing?.source === 'default';
}

// ---------- Billing (owner actions from the dashboard) ----------

/** Checkout for the plan. Any trial days left carry over; the card is charged when the trial ends. */
export async function billingCheckout(db: Db, env: BillingEnv, tenantId: string, email: string | undefined): Promise<ApiResult> {
  if (!env.STRIPE_PRICE_ID) return reply(503, { error: 'not_configured', message: 'Billing isn’t switched on yet. Message VVS Lab.' });
  const tenant = await tenantById(db, tenantId);
  if (!tenant) return reply(404, { error: 'not_found' });
  if (['active', 'trialing', 'past_due'].includes(tenant.billing_status) && tenant.stripe_subscription_id) return billingPortal(db, env, tenantId);
  try {
    let customer = tenant.stripe_customer_id;
    if (!customer) {
      const created = await stripe<{ id: string }>(
        env,
        'POST',
        '/v1/customers',
        { email, name: tenant.name, metadata: { tenant_id: tenant.id, slug: tenant.slug } },
        { idempotencyKey: `customer-${tenant.id}` },
      );
      customer = created.id;
      await db.update('tenants', { id: `eq.${tenant.id}` }, { stripe_customer_id: customer });
    }
    // Trial days left carry over (the same whole days the dashboard shows), so
    // starting the plan early never costs a day. Within 48 hours, billing starts now.
    // Rounded down to the tap window: Stripe refuses a key that comes back with a
    // different trial_end, and the hour checkoutTrialEnd adds covers the minutes lost.
    const exactEnd = checkoutTrialEnd(tenant);
    const trialEnd = exactEnd === null ? null : Math.floor(exactEnd / TAP_SECONDS) * TAP_SECONDS;
    // A new sign-up is in the middle of setting up, where the card comes last (/signup/<shop>).
    const joining = needsCard(tenant);
    const back = `${returnOrigin(env)}/${joining ? 'signup' : 'dashboard'}/${tenant.slug}`;
    // The sale's price is on for them, as the page before this one says: no code to copy.
    const promotion = joining ? await promotionFor(env, FLASH_SALE.code) : undefined;
    const session = await stripe<{ url: string }>(
      env,
      'POST',
      '/v1/checkout/sessions',
      {
        mode: 'subscription',
        customer,
        client_reference_id: tenant.id,
        line_items: [{ price: env.STRIPE_PRICE_ID, quantity: 1 }],
        subscription_data: { metadata: { tenant_id: tenant.id }, trial_end: trialEnd ?? undefined },
        metadata: { tenant_id: tenant.id, purpose: 'plan' },
        ...(promotion ? { discounts: [{ promotion_code: promotion }] } : { allow_promotion_codes: true }),
        success_url: `${back}?billing=done`,
        cancel_url: joining ? `${back}?card=back` : back,
      },
      { idempotencyKey: `plan-${tenant.id}-${promotion ?? 'full'}-${trialEnd ?? 'now'}-${Math.floor(Date.now() / (TAP_SECONDS * 1000))}` },
    );
    return reply(200, { url: session.url });
  } catch (error) {
    return stripeFail(error);
  }
}

/**
 * /pay/<shop>?code=… : straight to Checkout for the plan, without signing in, for
 * an owner who can't get into the dashboard. The code comes already applied.
 * Anyone with the link can open it, so it says nothing about the shop: no owner
 * email on the checkout page, and a shop that has a plan just goes to its dashboard.
 * The subscription carries the shop's id, so the webhook switches the shop on.
 */
export async function payLink(slug: string | null, code: string | null, env: BillingEnv): Promise<ApiResult> {
  const missing = reply(404, { error: 'not_found', message: 'This link isn’t right. Message VVS Lab and we’ll send you a new one.' });
  if (!slug || !/^[a-z0-9-]{1,60}$/.test(slug)) return missing;
  if (code && !/^[A-Za-z0-9]{3,30}$/.test(code)) return missing;
  if (!env.STRIPE_PRICE_ID || !hasDb(env)) return reply(503, { error: 'not_configured', message: 'Payments aren’t available right now. Try again in a minute.' });
  try {
    const db = createDb(env);
    const [tenant] = await db.select<Tenant>('tenants', { slug: `eq.${slug}`, kind: 'eq.shop', status: 'neq.offboarded', select: TENANT, limit: '1' });
    if (!tenant) return missing;
    if (hasCard(tenant)) return reply(200, { url: `${origin(env)}/dashboard/${tenant.slug}` });
    let promotion: string | undefined;
    if (code) {
      promotion = await promotionFor(env, code);
      // Never quietly charge the full price to someone who was sent a discount.
      if (!promotion) return reply(410, { error: 'code_ended', message: 'This offer has ended. You can still start your plan at the regular price.', next: `/pay/${tenant.slug}` });
    }
    const exactEnd = checkoutTrialEnd(tenant);
    const trialEnd = exactEnd === null ? null : Math.floor(exactEnd / TAP_SECONDS) * TAP_SECONDS;
    const session = await stripe<{ url: string }>(
      env,
      'POST',
      '/v1/checkout/sessions',
      {
        mode: 'subscription',
        client_reference_id: tenant.id,
        line_items: [{ price: env.STRIPE_PRICE_ID, quantity: 1 }],
        subscription_data: { metadata: { tenant_id: tenant.id }, trial_end: trialEnd ?? undefined },
        metadata: { tenant_id: tenant.id, purpose: 'plan' },
        // Stripe takes one or the other: a code already applied, or a box to type one in.
        ...(promotion ? { discounts: [{ promotion_code: promotion }] } : { allow_promotion_codes: true }),
        // A new sign-up's builder is off until Stripe tells us about the card; the set-up page waits for that, then
        // finishes what's left (this link can skip their prices).
        success_url: needsCard(tenant) ? `${origin(env)}/signup/${tenant.slug}?billing=done` : `${origin(env)}/b/${tenant.slug}`,
        cancel_url: `${origin(env)}/pricing`,
      },
      { idempotencyKey: `pay-${tenant.id}-${promotion ?? 'full'}-${trialEnd ?? 'now'}-${Math.floor(Date.now() / (TAP_SECONDS * 1000))}` },
    );
    return reply(200, { url: session.url });
  } catch (error) {
    return stripeFail(error);
  }
}

/** The Stripe customer portal: change card, see invoices. Cancelling is in the dashboard (cancelPlan.ts), except after a failed payment. */
export async function billingPortal(db: Db, env: BillingEnv, tenantId: string): Promise<ApiResult> {
  const tenant = await tenantById(db, tenantId);
  if (!tenant) return reply(404, { error: 'not_found' });
  if (!tenant.stripe_customer_id) return reply(409, { error: 'no_plan', message: 'Start your plan first.' });
  try {
    const configuration = ['active', 'trialing'].includes(tenant.billing_status) ? await portalWithoutCancel(env) : undefined;
    const session = await stripe<{ url: string }>(env, 'POST', '/v1/billing_portal/sessions', { customer: tenant.stripe_customer_id, configuration, return_url: `${origin(env)}/dashboard/${tenant.slug}` });
    return reply(200, { url: session.url });
  } catch (error) {
    return stripeFail(error);
  }
}

// ---------- Connect (a shop's own Stripe account, for deposits) ----------

/** Creates the shop's Stripe account if needed and returns a Stripe-hosted onboarding link. */
export async function connectOnboard(db: Db, env: BillingEnv, tenantId: string, email: string | undefined): Promise<ApiResult> {
  const tenant = await tenantById(db, tenantId);
  if (!tenant) return reply(404, { error: 'not_found' });
  try {
    let account = tenant.stripe_account_id;
    if (!account) {
      // Standard-style account: full Stripe Dashboard, the shop pays its own
      // Stripe fees, Stripe holds loss liability and collects KYC.
      const created = await stripeV2<{ id: string }>(
        env,
        'POST',
        '/v2/core/accounts',
        {
          contact_email: email,
          display_name: tenant.name,
          dashboard: 'full',
          identity: { country: 'us' },
          defaults: { responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' } },
          configuration: { merchant: { mcc: '5944', capabilities: { card_payments: { requested: true } } } },
          metadata: { tenant_id: tenant.id, slug: tenant.slug },
        },
        { idempotencyKey: `account-v2-${tenant.id}` },
      );
      account = created.id;
      await db.update('tenants', { id: `eq.${tenant.id}` }, { stripe_account_id: account });
    }
    const link = await stripeV2<{ url: string }>(env, 'POST', '/v2/core/account_links', {
      account,
      use_case: {
        type: 'account_onboarding',
        account_onboarding: {
          refresh_url: `${origin(env)}/dashboard/${tenant.slug}/shop?stripe=retry`,
          return_url: `${origin(env)}/dashboard/${tenant.slug}/shop?stripe=done`,
        },
      },
    });
    return reply(200, { url: link.url });
  } catch (error) {
    return stripeFail(error);
  }
}

/** Refreshes whether the shop's account can take card payments yet. */
export async function connectStatus(db: Db, env: BillingEnv, tenantId: string): Promise<ApiResult> {
  const tenant = await tenantById(db, tenantId);
  if (!tenant) return reply(404, { error: 'not_found' });
  if (!tenant.stripe_account_id) return reply(200, { connected: false, chargesEnabled: false });
  try {
    const account = await stripe<{ charges_enabled: boolean; details_submitted: boolean; requirements?: { currently_due?: string[] } }>(env, 'GET', `/v1/accounts/${tenant.stripe_account_id}`);
    if (account.charges_enabled !== tenant.stripe_charges_enabled) await db.update('tenants', { id: `eq.${tenant.id}` }, { stripe_charges_enabled: account.charges_enabled });
    return reply(200, { connected: true, chargesEnabled: account.charges_enabled, detailsSubmitted: account.details_submitted, due: account.requirements?.currently_due?.length ?? 0 });
  } catch (error) {
    return stripeFail(error);
  }
}

// ---------- Deposit checkout (customer, right after sending a design) ----------

/**
 * POST /api/deposit { leadId, token }: a Checkout page on the shop's account for
 * the lead's exact deposit. The token is the browser's 30-minute lead token, or
 * the 30-day deposit token from the customer's confirmation email (GET link).
 */
export async function handleDeposit(payload: unknown, env: BillingEnv): Promise<ApiResult> {
  const body = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  if (!hasDb(env)) return reply(503, { error: 'unavailable' });
  const db = createDb(env);
  const leadId = typeof body.leadId === 'string' ? body.leadId : '';
  const [lead] = leadId ? await db.select<{ id: string; tenant_id: string; deposit: number | null; deposit_paid_at: string | null; spec: { summary?: string[] } }>('leads', { id: `eq.${leadId}`, select: 'id,tenant_id,deposit,deposit_paid_at,spec' }) : [];
  const allowed = lead && (verifyLeadToken(leadId, lead.tenant_id, body.token, env) || checkLeadToken('deposit', leadId, lead.tenant_id, body.token, env));
  if (!lead || !allowed) return reply(403, { error: 'expired', message: 'This link expired. The shop will reach out about your deposit.' });
  if (lead.deposit_paid_at) return reply(409, { error: 'paid', message: 'Your deposit is already paid.' });
  if (!lead.deposit || lead.deposit <= 0) return reply(409, { error: 'no_deposit' });
  const tenant = await tenantById(db, lead.tenant_id);
  if (!tenant?.stripe_account_id || !tenant.stripe_charges_enabled || tenant.status !== 'live') return reply(409, { error: 'not_available', message: 'Card deposits aren’t available for this shop. They’ll reach out to you.' });
  try {
    const summary = (lead.spec.summary ?? []).join(' · ').slice(0, 480) || 'Custom grillz';
    const back = `${origin(env)}/b/${tenant.slug}`;
    // The design can change between two taps, so its summary is part of the key too.
    const design = createHash('sha256').update(summary).digest('hex').slice(0, 12);
    const session = await stripe<{ id: string; url: string }>(
      env,
      'POST',
      '/v1/checkout/sessions',
      {
        mode: 'payment',
        line_items: [{ quantity: 1, price_data: { currency: 'usd', unit_amount: Math.round(Number(lead.deposit) * 100), product_data: { name: `Deposit · ${tenant.name}`, description: summary } } }],
        payment_intent_data: { description: `Deposit for custom grillz: ${summary}`.slice(0, 1000), metadata: { lead_id: lead.id, tenant_id: tenant.id } },
        metadata: { lead_id: lead.id, tenant_id: tenant.id, purpose: 'deposit' },
        success_url: `${back}?deposit=paid`,
        cancel_url: back,
      },
      { account: tenant.stripe_account_id, idempotencyKey: `deposit-${lead.id}-${lead.deposit}-${design}-${Math.floor(Date.now() / (TAP_SECONDS * 1000))}` },
    );
    await db.update('leads', { id: `eq.${lead.id}` }, { deposit_checkout_id: session.id });
    return reply(200, { url: session.url });
  } catch (error) {
    return stripeFail(error);
  }
}

// ---------- Webhooks ----------

type StripeEvent = { id: string; type: string; account?: string; data: { object: Record<string, unknown> } };
const statusFrom = (status: string): string => (['trialing', 'active', 'past_due', 'canceled'].includes(status) ? status : status === 'unpaid' ? 'past_due' : status === 'incomplete_expired' ? 'canceled' : 'none');

async function applySubscription(db: Db, event: Record<string, unknown>, env: BillingEnv) {
  // Stripe doesn't promise events in order, so apply what the subscription is now,
  // not the snapshot in the event. If Stripe can't say, this throws and it retries.
  const subscription = await stripe(env, 'GET', `/v1/subscriptions/${encodeURIComponent(String(event.id ?? ''))}`);
  // Ended in Stripe or by offboarding before a $75 deal was paid: it must not be charged.
  await dropUnpaidDeal(env, subscription as unknown as Subscription);
  const customer = String(subscription.customer ?? '');
  const tenantId = (subscription.metadata as Record<string, string> | undefined)?.tenant_id;
  const filter: Record<string, string> = tenantId ? { id: `eq.${tenantId}` } : { stripe_customer_id: `eq.${customer}` };
  const status = statusFrom(String(subscription.status ?? ''));
  const items = (subscription.items as { data?: { current_period_end?: number; price?: { id?: string } }[] } | undefined)?.data ?? [];
  const periodEnd = Number(items[0]?.current_period_end ?? subscription.current_period_end ?? 0);
  const [tenant] = await db.select<Tenant & { past_due_since: string | null }>('tenants', { ...filter, select: `${TENANT},past_due_since` });
  if (!tenant) return;
  // An older subscription ending (a cancelled duplicate) says nothing about the one the shop pays on.
  if ((status === 'canceled' || status === 'none') && tenant.stripe_subscription_id && tenant.stripe_subscription_id !== subscription.id && hasCard(tenant)) return;
  // The card a new sign-up was asked for: its trial starts now and its builder goes on.
  // Not with our example prices on it, though: then they finish setting up and switch it on themselves.
  const cardIn = needsCard(tenant) && (status === 'trialing' || status === 'active');
  const ready = cardIn && tenant.status === 'draft' && !(await onExamplePrices(db, tenant.id));
  await db.update('tenants', { id: `eq.${tenant.id}` }, {
    stripe_subscription_id: String(subscription.id ?? ''),
    stripe_customer_id: customer || tenant.stripe_customer_id,
    billing_status: status,
    plan: status === 'active' || status === 'trialing' || status === 'past_due' ? 'paid' : tenant.plan === 'paid' ? 'canceled' : tenant.plan,
    current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
    past_due_since: status === 'past_due' ? tenant.past_due_since ?? new Date().toISOString() : null,
    ...(cardIn ? { trial_started_at: new Date().toISOString(), trial_ends_at: new Date(Date.now() + TRIAL_DAYS * 864e5).toISOString() } : {}),
    // In the same write: a retry wouldn't see it was waiting for a card.
    ...(ready ? { status: 'live' } : {}),
  });
  // A paying shop that had been paused for billing comes back on.
  if ((status === 'active' || status === 'trialing') && tenant.status === 'paused' && (tenant.billing_status === 'past_due' || tenant.billing_status === 'canceled' || tenant.plan === 'trial')) {
    await db.update('tenants', { id: `eq.${tenant.id}`, status: 'eq.paused' }, { status: 'live' });
  }
  if (status === 'canceled') await db.update('tenants', { id: `eq.${tenant.id}`, status: 'eq.live' }, { status: 'paused' });
  // A shop starts paying (not a renewal): the subscription event, server side (MAG-244).
  // Once per subscription, recorded next to the handled events: a failed payment that recovers isn't a new customer.
  if (status === 'active' && tenant.billing_status !== 'active' && (await db.insert('stripe_events', { id: `started:${subscription.id}`, type: 'subscription_started' }).then(() => true, () => false))) {
    await trackServerEvent(env, 'subscription_started', { tenant: tenant.slug, plan: items[0]?.price?.id ?? null }, undefined, `tenant:${tenant.id}`);
  }
  // Billing decides whether the public page is on (status, and the trial gate), so
  // the page must not wait for its cache to expire.
  await forgetTenant(tenant.slug);
}

async function applyDeposit(db: Db, session: Record<string, unknown>, account: string | undefined, env: BillingEnv) {
  const metadata = (session.metadata as Record<string, string> | undefined) ?? {};
  if (metadata.purpose !== 'deposit' || session.payment_status !== 'paid' || !metadata.lead_id) return;
  const [lead] = await db.select<{ id: string; tenant_id: string; status: string; deposit_paid_at: string | null }>('leads', { id: `eq.${metadata.lead_id}`, select: 'id,tenant_id,status,deposit_paid_at' });
  if (!lead || lead.deposit_paid_at) return;
  // The event must come from the account that belongs to the lead's shop.
  const [tenant] = await db.select<{ stripe_account_id: string | null; slug: string }>('tenants', { id: `eq.${lead.tenant_id}`, select: 'stripe_account_id,slug' });
  if (!tenant?.stripe_account_id || tenant.stripe_account_id !== account) return;
  const now = new Date().toISOString();
  // Claimed atomically, so two events for one payment record (and email) it once.
  const [claimed] = await db.update<{ id: string }>('leads', { id: `eq.${lead.id}`, deposit_paid_at: 'is.null' }, { deposit_paid_at: now, ...(lead.status === 'new' || lead.status === 'contacted' ? { status: 'deposit_paid' } : {}) });
  if (!claimed) return;
  const amount = Number(session.amount_total ?? 0) / 100;
  // From here a retry stops at deposit_paid_at, so nothing below may throw.
  await db.insert('lead_events', { lead_id: lead.id, tenant_id: lead.tenant_id, type: 'deposit_paid', data: { amount, checkout: session.id } }).catch((error) => console.error('deposit timeline entry failed', lead.id, error));
  // The shop hears about it right away. A failed email never fails the webhook
  // (Stripe would retry and the deposit is already recorded).
  await notifyDepositPaid(lead.id, amount, env).catch((error) => console.error('deposit email failed', lead.id, error));
  // The deposit, server side (MAG-244), joined to the visitor who built the design:
  // create_lead keeps their id on the lead's 'created' event.
  const [created] = await db.select<{ data: { distinct_id?: string } | null }>('lead_events', { lead_id: `eq.${lead.id}`, type: 'eq.created', select: 'data', limit: '1' }).catch(() => []);
  await trackServerEvent(env, 'deposit_paid', { tenant: tenant.slug, amount, lead_id: lead.id }, analyticsContextFrom({ distinct_id: created?.data?.distinct_id }), `lead:${lead.id}`);
}

/** POST /api/stripe/webhook (platform events) and ?connect=1 (events from shops' accounts). */
export async function handleStripeWebhook(rawBody: string, signature: string | null, connect: boolean, env: BillingEnv): Promise<ApiResult> {
  const secret = connect ? env.STRIPE_CONNECT_WEBHOOK_SECRET : env.STRIPE_WEBHOOK_SECRET;
  if (!verifyStripeSignature(rawBody, signature, secret)) return reply(400, { error: 'signature' });
  if (!hasDb(env)) return reply(503, { error: 'unavailable' });
  const event = JSON.parse(rawBody) as StripeEvent;
  const db = createDb(env);
  // Each event applies once; a retry of a handled event is acknowledged.
  const seen = await db.count('stripe_events', { id: `eq.${event.id}` });
  if (seen) return reply(200, { received: true, duplicate: true });
  const object = event.data.object;
  switch (event.type) {
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
      if (!connect) await applySubscription(db, object, env);
      break;
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
      if (connect) await applyDeposit(db, object, event.account, env);
      break;
    case 'account.updated':
      if (connect && event.account) await db.update('tenants', { stripe_account_id: `eq.${event.account}` }, { stripe_charges_enabled: Boolean(object.charges_enabled) });
      break;
    default:
      break;
  }
  await db.insert('stripe_events', { id: event.id, type: event.type }).catch(() => undefined);
  return reply(200, { received: true });
}

// ---------- Daily: trials and grace periods ----------

/** Pauses live shops whose trial ended without a plan, or whose payment failed more than GRACE_DAYS ago. */
export async function enforceBilling(env: TenantEnv) {
  if (!hasDb(env)) return { paused: 0 };
  const db = createDb(env);
  const now = new Date().toISOString();
  const grace = new Date(Date.now() - GRACE_DAYS * 864e5).toISOString();
  const trialOver = await db.update<{ id: string }>('tenants', { status: 'eq.live', kind: 'eq.shop', plan: 'eq.trial', billing_status: 'in.(none,canceled)', trial_ends_at: `lt.${now}` }, { status: 'paused' });
  const unpaid = await db.update<{ id: string }>('tenants', { status: 'eq.live', billing_status: 'eq.past_due', past_due_since: `lt.${grace}` }, { status: 'paused' });
  return { paused: trialOver.length + unpaid.length, trialOver: trialOver.length, unpaid: unpaid.length };
}

