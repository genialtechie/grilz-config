import { trackServerEvent } from './analytics.js';
import type { BillingEnv } from './billing.js';
import type { Db } from './db.js';
import { stripe, StripeError } from './stripe.js';
import type { ApiResult } from './tenantApi.js';

// Cancelling a plan from the dashboard, with two offers to stay (Haleem, Dec 29 2026):
//   '49' : $49 a month for 3 months, from the next payment. Then the regular price.
//   '75' : one $75 payment on the next payment date covers 3 months. Then the regular price.
// A shop takes one offer, once, ever. A shop already on a discount goes straight to '75'.
//
// Nothing new in our database. Stripe holds the deal (the subscription's discount and
// metadata), and "this shop had its offer" is a row in stripe_events (`stay:<tenant>`),
// the same way a started subscription is recorded once.
//
// '75' is a 100% coupon for 3 months plus a $75 invoice item the coupon can't touch, so
// the next invoice is $75 and the two after it are $0. An invoice item left behind is
// still charged when a subscription ends, so every way of cancelling before that payment
// has to drop it: see dropUnpaidDeal, which the webhook runs too.

export type Offer = '49' | '75';
export const OFFER_MONTHS = 3;
const MONTHLY_CENTS = 4900;
const PREPAID_CENTS = 7500;

type Discount = { end?: number | null; coupon?: { amount_off?: number | null; percent_off?: number | null } | null };
export type Subscription = {
  id: string;
  status: string;
  customer: string;
  cancel_at?: number | null;
  cancel_at_period_end?: boolean;
  billing_cycle_anchor?: number;
  metadata?: Record<string, string>;
  discounts?: (Discount | string)[];
  items?: { data?: { current_period_end?: number; price?: { unit_amount?: number | null } }[] };
};
type Shop = { id: string; slug: string; stripe_subscription_id: string | null; billing_status: string };

const reply = (status: number, body: unknown): ApiResult => ({ status, body, headers: { 'Cache-Control': 'no-store' } });
const path = (id: string) => `/v1/subscriptions/${encodeURIComponent(id)}`;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const nowSeconds = () => Math.floor(Date.now() / 1000);
const claimId = (tenantId: string) => `stay:${tenantId}`;

/** The same day `months` later, on the billing day Stripe keeps (the 31st falls back to the 30th or 28th). */
export function addMonths(seconds: number, months: number, billingDay = new Date(seconds * 1000).getUTCDate()): number {
  const date = new Date(seconds * 1000);
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), month + 1, 0)).getUTCDate();
  return Math.floor(Date.UTC(date.getUTCFullYear(), month, Math.min(billingDay, lastDay), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds()) / 1000);
}

const periodEndOf = (sub: Subscription) => Number(sub.items?.data?.[0]?.current_period_end ?? 0);
const priceOf = (sub: Subscription) => Number(sub.items?.data?.[0]?.price?.unit_amount ?? 0);

/** What the next regular invoice comes to, after any discount still running then. */
function nextCents(sub: Subscription): number {
  const end = periodEndOf(sub);
  let cents = priceOf(sub);
  for (const discount of sub.discounts ?? []) {
    if (typeof discount === 'string' || !discount.coupon || (discount.end && discount.end <= end)) continue;
    cents -= discount.coupon.amount_off ?? Math.round((cents * (discount.coupon.percent_off ?? 0)) / 100);
  }
  return Math.max(0, cents);
}

/** The $75 deal on this subscription: waiting for its payment, paid and running, or none. */
function prepaid(sub: Subscription): { from: number; until: number; paid: boolean } | null {
  const from = Number(sub.metadata?.stay_from ?? 0);
  const until = Number(sub.metadata?.stay_until ?? 0);
  if (sub.metadata?.stay !== '75' || !from || until <= nowSeconds()) return null;
  return { from, until, paid: nowSeconds() >= from };
}

/** The offers to show, in order. None once the shop has had one, or where they wouldn't save it money. */
function offersFor(sub: Subscription, taken: boolean): Offer[] {
  const end = periodEndOf(sub);
  // The coupons run 3 months from today, so they only cover 3 payments when the next one is within a month.
  if (taken || !end || end > addMonths(nowSeconds(), 1) || sub.cancel_at) return [];
  const next = nextCents(sub);
  const offers: Offer[] = [];
  if (next === priceOf(sub) && next > MONTHLY_CENTS) offers.push('49');
  if (next * OFFER_MONTHS > PREPAID_CENTS) offers.push('75');
  return offers;
}

const untilOf = (sub: Subscription) => {
  const end = periodEndOf(sub);
  // A trial's first payment sets the billing day.
  const day = sub.status === 'trialing' || !sub.billing_cycle_anchor ? undefined : new Date(sub.billing_cycle_anchor * 1000).getUTCDate();
  return addMonths(end, OFFER_MONTHS, day);
};

function describe(sub: Subscription, taken: boolean) {
  const deal = prepaid(sub);
  const end = periodEndOf(sub);
  return {
    regular: priceOf(sub) / 100,
    trialing: sub.status === 'trialing',
    cancelsAt: sub.cancel_at ? iso(sub.cancel_at) : null,
    /** The next time money moves, and how much. */
    next: deal?.paid ? { date: iso(deal.until), amount: priceOf(sub) / 100 } : { date: iso(end), amount: (deal ? PREPAID_CENTS : nextCents(sub)) / 100 },
    /** The $75 deal: covered up to this day. */
    coveredUntil: deal ? iso(deal.until) : null,
    prepaid: Boolean(deal?.paid),
    /** When a cancel now would switch the builder off. */
    endsIfCancelled: iso(deal?.paid ? deal.until : end),
    offers: offersFor(sub, taken),
    offerUntil: end ? iso(untilOf(sub)) : null,
  };
}
export type PlanStatus = ReturnType<typeof describe>;

const read = (env: BillingEnv, id: string) => stripe<Subscription>(env, 'GET', path(id), { expand: ['discounts'] });
const hadOffer = async (db: Db, tenantId: string) => (await db.count('stripe_events', { id: `eq.${claimId(tenantId)}` })) > 0;

async function ensureCoupon(env: BillingEnv, id: string, params: Record<string, unknown>) {
  const coupon = () => stripe(env, 'GET', `/v1/coupons/${id}`);
  try {
    await coupon();
  } catch (error) {
    if (!(error instanceof StripeError) || error.status !== 404) throw error;
    // Two shops at once: the second create fails, and the coupon is there.
    await stripe(env, 'POST', '/v1/coupons', { id, duration: 'repeating', duration_in_months: OFFER_MONTHS, ...params }).catch(coupon);
  }
  return id;
}

const dropItem = (env: BillingEnv, id: string) =>
  stripe(env, 'DELETE', `/v1/invoiceitems/${encodeURIComponent(id)}`).catch((error) => {
    if (!(error instanceof StripeError) || error.status !== 404) throw error;
  });

/** Puts the $75 deal on a subscription. `also` goes in the same update, so a kept plan is never left half changed. */
async function applyPrepaid(env: BillingEnv, sub: Subscription, also: Record<string, unknown> = {}) {
  const coupon = await ensureCoupon(env, 'vvs-stay-prepaid', { percent_off: 100, name: '3 months prepaid' });
  const from = periodEndOf(sub);
  const until = untilOf(sub);
  const item = await stripe<{ id: string }>(env, 'POST', '/v1/invoiceitems', {
    customer: sub.customer,
    subscription: sub.id,
    currency: 'usd',
    amount: PREPAID_CENTS,
    discountable: false,
    description: 'VVS Lab, 3 months',
  });
  try {
    await stripe(env, 'POST', path(sub.id), { ...also, discounts: [{ coupon }], metadata: { stay: '75', stay_from: String(from), stay_until: String(until), stay_item: item.id } });
  } catch (error) {
    // Never leave a charge behind for a deal the shop didn't get.
    await dropItem(env, item.id).catch(() => console.error('stay: invoice item left behind', sub.id, item.id));
    throw error;
  }
}

/**
 * A plan set to end before its $75 payment owes nothing: take the charge off, and the
 * free months with it. Also run by the webhook, for a plan ended in Stripe or by offboarding.
 */
export async function dropUnpaidDeal(env: BillingEnv, sub: Subscription) {
  const item = sub.metadata?.stay_item;
  const ending = Boolean(sub.cancel_at) || sub.status === 'canceled';
  if (!item || !ending || nowSeconds() >= Number(sub.metadata?.stay_from ?? 0)) return;
  await dropItem(env, item);
  if (sub.status !== 'canceled') await stripe(env, 'POST', path(sub.id), { discounts: '', metadata: { stay_item: '' } });
}

/** plan_status · plan_stay { offer } · plan_cancel · plan_keep. Owner checks are done by the caller. */
export async function planAction(db: Db, env: BillingEnv, tenantId: string, action: string, offer: unknown): Promise<ApiResult> {
  const [shop] = await db.select<Shop>('tenants', { id: `eq.${tenantId}`, select: 'id,slug,stripe_subscription_id,billing_status' });
  if (!shop) return reply(404, { error: 'not_found' });
  // A failed payment is settled in Stripe's own billing page, cancelling included.
  if (!shop.stripe_subscription_id || !['active', 'trialing'].includes(shop.billing_status)) return reply(409, { error: 'no_plan', message: 'There’s no plan running on this shop.' });
  const id = shop.stripe_subscription_id;
  const track = (event: string, props: Record<string, unknown> = {}) => trackServerEvent(env, event, { tenant: shop.slug, ...props }, undefined, `tenant:${shop.id}`);
  try {
    const [sub, taken] = await Promise.all([read(env, id), hadOffer(db, shop.id)]);
    if (!['active', 'trialing'].includes(sub.status)) return reply(409, { error: 'no_plan', message: 'There’s no plan running on this shop.' });

    if (action === 'plan_stay') {
      if ((offer !== '49' && offer !== '75') || !offersFor(sub, taken).includes(offer)) return reply(409, { error: 'offer_gone', message: 'This offer isn’t available anymore.' });
      // Claimed first, so two taps can't give two deals.
      const claimed = await db.insert('stripe_events', { id: claimId(shop.id), type: `stay_offer_${offer}` }).then(() => true, () => false);
      if (!claimed) return reply(409, { error: 'offer_gone', message: 'This offer isn’t available anymore.' });
      try {
        if (offer === '75') await applyPrepaid(env, sub);
        else {
          const off = priceOf(sub) - MONTHLY_CENTS;
          const coupon = await ensureCoupon(env, `vvs-stay-49-off-${off}`, { amount_off: off, currency: 'usd', name: '$49 a month for 3 months' });
          await stripe(env, 'POST', path(id), { discounts: [{ coupon }], metadata: { stay: '49' } });
        }
      } catch (error) {
        await db.remove('stripe_events', { id: `eq.${claimId(shop.id)}` }).catch(() => undefined);
        throw error;
      }
      await track('cancel_offer_accepted', { offer });
      return reply(200, describe(await read(env, id), true));
    }

    if (action === 'plan_cancel') {
      if (!sub.cancel_at) {
        const deal = prepaid(sub);
        // Months already paid for are theirs, so the plan ends when those do.
        const lastMonth = deal?.paid && deal.until - periodEndOf(sub) < 86_400;
        const ending = await stripe<Subscription>(env, 'POST', path(id), deal?.paid && !lastMonth ? { cancel_at: deal.until, proration_behavior: 'none' } : { cancel_at_period_end: true });
        await dropUnpaidDeal(env, ending);
        await track('plan_cancelled', { had_offer: taken });
      }
      return reply(200, describe(await read(env, id), taken));
    }

    if (action === 'plan_keep') {
      if (sub.cancel_at) {
        const undo = sub.cancel_at_period_end ? { cancel_at_period_end: false } : { cancel_at: '' };
        const deal = prepaid(sub);
        // They cancelled before the $75 was due, which took it off: it goes back on with the plan.
        if (deal && !deal.paid && !sub.metadata?.stay_item) await applyPrepaid(env, sub, undo);
        else await stripe(env, 'POST', path(id), undo);
        await track('plan_kept');
      }
      return reply(200, describe(await read(env, id), taken));
    }

    return reply(200, describe(sub, taken));
  } catch (error) {
    console.error('plan', action, shop.id, error instanceof StripeError ? `${error.status} ${error.code}: ${error.message}` : error);
    return reply(502, { error: 'stripe', message: 'That didn’t go through, so nothing changed. Try again in a minute.' });
  }
}

/**
 * The Stripe billing page without its own Cancel button, so cancelling goes through the
 * dashboard. Undefined (Stripe's default page) if it can't be set up: the card and
 * invoices matter more than the offers.
 */
export async function portalWithoutCancel(env: BillingEnv): Promise<string | undefined> {
  try {
    const { data = [] } = await stripe<{ data?: { id: string; metadata?: Record<string, string> }[] }>(env, 'GET', '/v1/billing_portal/configurations', { active: true, limit: 100 });
    const found = data.find((item) => item.metadata?.vvs === 'no_cancel');
    if (found) return found.id;
    const made = await stripe<{ id: string }>(env, 'POST', '/v1/billing_portal/configurations', {
      metadata: { vvs: 'no_cancel' },
      features: {
        payment_method_update: { enabled: true },
        invoice_history: { enabled: true },
        customer_update: { enabled: true, allowed_updates: ['email', 'address', 'tax_id'] },
        subscription_cancel: { enabled: false },
      },
    });
    return made.id;
  } catch (error) {
    console.error('billing page setup', error instanceof StripeError ? `${error.status} ${error.code}: ${error.message}` : error);
    return undefined;
  }
}
