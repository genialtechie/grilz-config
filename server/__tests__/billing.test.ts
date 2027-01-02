import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { billingCheckout, enforceBilling, handleDeposit, handleStripeWebhook, payLink } from '../billing';
import { handleDashboard } from '../dashboard';
import { createDb } from '../db';
import { leadToken } from '../leads';
import { fakeEnv, fakeSupabase, stripeSign, type Call, type Row } from './fakeSupabase';

// Money paths without a database or Stripe: what the webhook records, and what it must not undo.

vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: vi.fn(async () => undefined) }));
const notifyDepositPaid = vi.hoisted(() => vi.fn(async () => 'sent'));
vi.mock('../notify', async (original) => ({ ...(await original<object>()), notifyDepositPaid }));

const TENANT = '11111111-1111-1111-1111-111111111111';
const LEAD = '22222222-2222-2222-2222-222222222222';
const DAY = 864e5;
const env = { ...fakeEnv, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_x', STRIPE_WEBHOOK_SECRET: 'platform', STRIPE_CONNECT_WEBHOOK_SECRET: 'connect', LEAD_TOKEN_SECRET: 'lead', POSTHOG_PROJECT_TOKEN: 'ph', POSTHOG_HOST: 'https://ph.test' };
const shop = (extra: Row = {}): Row => ({ id: TENANT, slug: 'gold', name: 'Gold', kind: 'shop', status: 'live', plan: 'paid', billing_status: 'active', published_version: 1, trial_ends_at: null, stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_new', stripe_account_id: 'acct_1', stripe_charges_enabled: true, past_due_since: null, ...extra });
const lead = (extra: Row = {}): Row => ({ id: LEAD, tenant_id: TENANT, status: 'new', deposit: 250, deposit_paid_at: null, spec: { summary: ['8 top', 'Fit: snug'] }, ...extra });

beforeEach(() => {
  notifyDepositPaid.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The real `leads` table: asking for a column it doesn't have is a 400. */
const LEAD_COLUMNS = ['id', 'tenant_id', 'status', 'deposit', 'deposit_paid_at', 'deposit_checkout_id', 'spec'];
const services = (stripe: (call: Call) => unknown = () => ({ id: 'cs_1', url: 'https://stripe.test/pay' })) => (call: Call) => {
  if (call.table === 'leads' && call.method === 'GET' && call.query.get('select')?.split(',').some((column) => !LEAD_COLUMNS.includes(column))) return Response.json({ message: 'column does not exist' }, { status: 400 });
  if (call.url.startsWith('https://api.stripe.com/')) return Response.json(stripe(call));
  if (call.url.startsWith('https://ph.test/')) return Response.json({});
};

let events = 0;
const webhook = (type: string, object: Row, connect = false, id = `evt_${(events += 1)}`) => {
  const body = JSON.stringify({ id, type, account: connect ? 'acct_1' : undefined, data: { object } });
  return handleStripeWebhook(body, stripeSign(body, connect ? 'connect' : 'platform'), connect, env);
};

describe('a paid deposit', () => {
  const session = { id: 'cs_1', payment_status: 'paid', amount_total: 25_000, metadata: { purpose: 'deposit', lead_id: LEAD } };

  it('is recorded, emailed, and joined to the visitor who built the design', async () => {
    const tables = { tenants: [shop()], leads: [lead()], lead_events: [{ id: 'e1', lead_id: LEAD, type: 'created', data: { distinct_id: 'visitor-9' } }] as Row[] };
    const calls = fakeSupabase(tables, services());
    expect((await webhook('checkout.session.completed', session, true)).status).toBe(200);
    expect(tables.leads[0]).toMatchObject({ status: 'deposit_paid', deposit_paid_at: expect.any(String) });
    expect(tables.lead_events.at(-1)).toMatchObject({ type: 'deposit_paid', data: { amount: 250, checkout: 'cs_1' } });
    expect(notifyDepositPaid).toHaveBeenCalledTimes(1);
    expect(calls.find((call) => call.url.startsWith('https://ph.test/'))?.body).toMatchObject({ event: 'deposit_paid', distinct_id: 'visitor-9' });
    // Paid is paid: the customer can't be sent to pay again.
    expect((await handleDeposit({ leadId: LEAD, token: leadToken(LEAD, TENANT, env) }, env)).status).toBe(409);
  });

  it('still emails the shop when the timeline write fails', async () => {
    const tables = { tenants: [shop()], leads: [lead()] };
    const ok = services();
    fakeSupabase(tables, (call) => (call.table === 'lead_events' ? new Response('down', { status: 503 }) : ok(call)));
    expect((await webhook('checkout.session.completed', session, true)).status).toBe(200);
    expect(tables.leads[0].deposit_paid_at).toBeTruthy();
    expect(notifyDepositPaid).toHaveBeenCalledTimes(1);
  });
});

describe('Stripe Checkout keys', () => {
  const checkouts = (calls: Call[]) => calls.filter((call) => call.path === '/v1/checkout/sessions').map((call) => ({ key: call.headers['Idempotency-Key'], body: call.raw }));

  it('a second tap on Start your plan sends the same request under the same key', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:05Z') });
    const calls = fakeSupabase({ tenants: [shop({ plan: 'trial', billing_status: 'none', stripe_subscription_id: null, trial_ends_at: new Date(Date.now() + 10.5 * DAY).toISOString() })] }, services());
    await billingCheckout(createDb(env), env, TENANT, 'o@x.test');
    vi.setSystemTime(Date.now() + 90_000);
    await billingCheckout(createDb(env), env, TENANT, 'o@x.test');
    const [first, second] = checkouts(calls);
    expect(second).toEqual(first);
    // Stripe still shows the dashboard's whole days (11), at the end of the 10 minutes too.
    const end = Number(new URLSearchParams(first.body).get('subscription_data[trial_end]')) * 1000;
    expect(Math.floor((end - Date.parse('2026-12-24T12:00:00Z')) / DAY)).toBe(11);
    expect(Math.floor((end - Date.parse('2026-12-24T12:09:59Z')) / DAY)).toBe(11);
  });

  it('never reuses a key for different values: a trial that was extended, a design that changed', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-24T12:00:05Z') });
    const tables = { tenants: [shop({ plan: 'trial', billing_status: 'none', stripe_subscription_id: null, trial_ends_at: new Date(Date.now() + 10.5 * DAY).toISOString() })], leads: [lead()] };
    const calls = fakeSupabase(tables, services());
    const pay = () => handleDeposit({ leadId: LEAD, token: leadToken(LEAD, TENANT, env) }, env);
    await billingCheckout(createDb(env), env, TENANT, 'o@x.test');
    tables.tenants[0].trial_ends_at = new Date(Date.now() + 24.5 * DAY).toISOString();
    await billingCheckout(createDb(env), env, TENANT, 'o@x.test');
    await pay();
    await pay();
    tables.leads[0].spec = { summary: ['8 top', 'Fit: loose'] };
    await pay();
    const sent = checkouts(calls);
    expect(sent[1].key).not.toBe(sent[0].key);
    expect(sent[3]).toEqual(sent[2]);
    expect(sent[4].key).not.toBe(sent[3].key);
  });
});

describe('the straight-to-checkout link', () => {
  const lapsed = (extra: Row = {}) => shop({ status: 'paused', plan: 'trial', billing_status: 'none', stripe_subscription_id: null, trial_ends_at: new Date(Date.now() - 3 * DAY).toISOString(), ...extra });
  const promo = (ids: string[]) => services((call) => (call.path === '/v1/promotion_codes' ? { data: ids.map((id) => ({ id })) } : { id: 'cs_1', url: 'https://stripe.test/pay' }));
  const sent = (calls: Call[]) => calls.filter((call) => call.path === '/v1/checkout/sessions').map((call) => new URLSearchParams(call.raw));

  it('opens Checkout for that shop with the discount applied, and nothing about the owner', async () => {
    const calls = fakeSupabase({ tenants: [lapsed()] }, promo(['promo_1']));
    expect(await payLink('gold', 'FLASH49', env)).toMatchObject({ status: 200, body: { url: 'https://stripe.test/pay' } });
    const [form] = sent(calls);
    expect(form.get('discounts[0][promotion_code]')).toBe('promo_1');
    expect(form.has('allow_promotion_codes')).toBe(false);
    expect(form.get('subscription_data[metadata][tenant_id]')).toBe(TENANT);
    expect(form.has('customer') || form.has('customer_email')).toBe(false);
  });

  it('paying through it switches the paused shop on, with its new Stripe customer', async () => {
    const tables = { tenants: [lapsed()] };
    const paid = { id: 'sub_9', status: 'active', customer: 'cus_new', metadata: { tenant_id: TENANT }, items: { data: [{ current_period_end: 1_900_000_000 }] } };
    fakeSupabase(tables, services(() => paid));
    await webhook('customer.subscription.created', paid);
    expect(tables.tenants[0]).toMatchObject({ status: 'live', plan: 'paid', billing_status: 'active', stripe_customer_id: 'cus_new' });
  });

  it('says so when the offer has ended, instead of charging the full price', async () => {
    const calls = fakeSupabase({ tenants: [lapsed()] }, promo([]));
    expect(await payLink('gold', 'FLASH49', env)).toMatchObject({ status: 410, body: { next: '/pay/gold' } });
    expect(sent(calls)).toHaveLength(0);
    await payLink('gold', null, env);
    expect(sent(calls)[0].get('allow_promotion_codes')).toBe('true');
  });

  it('never sells a second plan, and refuses shops that are not there', async () => {
    const calls = fakeSupabase({ tenants: [shop(), shop({ id: LEAD, slug: 'gone', status: 'offboarded' })] }, promo(['promo_1']));
    expect(await payLink('gold', 'FLASH49', env)).toMatchObject({ status: 200, body: { url: 'https://vvslab.io/dashboard/gold' } });
    for (const slug of ['gone', 'nobody', '../x', null]) expect((await payLink(slug, null, env)).status).toBe(404);
    expect(sent(calls)).toHaveLength(0);
  });
});

describe('subscription webhooks', () => {
  const sub = (id: string, status: string): Row => ({ id, status, customer: 'cus_1', metadata: { tenant_id: TENANT }, items: { data: [{ current_period_end: 1_900_000_000 }] } });
  const current = (subs: Row[]) => services((call) => subs.find((item) => call.path === `/v1/subscriptions/${item.id}`) ?? {});

  it('a late event applies what the subscription is now, not what it was', async () => {
    const tables = { tenants: [shop({ plan: 'trial', billing_status: 'none', stripe_subscription_id: null })] };
    fakeSupabase(tables, current([sub('sub_1', 'active')]));
    await webhook('customer.subscription.updated', sub('sub_1', 'active'));
    await webhook('customer.subscription.created', sub('sub_1', 'incomplete'));
    expect(tables.tenants[0]).toMatchObject({ plan: 'paid', billing_status: 'active', status: 'live' });
  });

  it("the end of an old subscription doesn't switch off a shop paying on a new one", async () => {
    const tables = { tenants: [shop()] };
    fakeSupabase(tables, current([sub('sub_old', 'canceled')]));
    expect((await webhook('customer.subscription.deleted', sub('sub_old', 'canceled'))).status).toBe(200);
    expect(tables.tenants[0]).toMatchObject({ plan: 'paid', billing_status: 'active', status: 'live', stripe_subscription_id: 'sub_new' });
  });

  it('cancelling the current subscription still pauses the shop', async () => {
    const tables = { tenants: [shop()] };
    fakeSupabase(tables, current([sub('sub_new', 'canceled')]));
    await webhook('customer.subscription.deleted', sub('sub_new', 'canceled'));
    expect(tables.tenants[0]).toMatchObject({ plan: 'canceled', billing_status: 'canceled', status: 'paused' });
  });

  it('counts a shop starting to pay once, not again after a failed payment is fixed', async () => {
    const tables = { tenants: [shop({ billing_status: 'trialing' })] };
    const subs = [sub('sub_new', 'past_due')];
    const calls = fakeSupabase(tables, current(subs), { stripe_events: 'id' });
    // The trial's first charge fails, then goes through: a real start. Later one fails and recovers: not.
    for (const status of ['past_due', 'active', 'past_due', 'active']) {
      subs[0] = sub('sub_new', status);
      await webhook('customer.subscription.updated', subs[0]);
    }
    expect(calls.filter((call) => call.body.event === 'subscription_started')).toHaveLength(1);
  });
});

describe('a new sign-up that needs a card', () => {
  const waiting = (extra: Row = {}) => shop({ status: 'draft', plan: 'trial', billing_status: 'none', trial_ends_at: null, trial_started_at: null, stripe_customer_id: null, stripe_subscription_id: null, ...extra });
  const card = (status: string): Row => ({ id: 'sub_1', status, customer: 'cus_1', metadata: { tenant_id: TENANT }, items: { data: [{ current_period_end: 1_900_000_000 }] } });

  it('gets 14 days free at Checkout, from today', async () => {
    vi.useFakeTimers({ now: Date.parse('2026-12-31T12:09:00Z') });
    const calls = fakeSupabase({ tenants: [waiting()] }, services());
    expect((await billingCheckout(createDb(env), env, TENANT, 'o@x.test')).status).toBe(200);
    const form = new URLSearchParams(calls.find((call) => call.path === '/v1/checkout/sessions')!.raw);
    const left = Number(form.get('subscription_data[trial_end]')) * 1000 - Date.now();
    expect(Math.floor(left / DAY)).toBe(14);
  });

  it('goes live and starts its 14 days when the card is in, and only then', async () => {
    const tables = { tenants: [waiting()] };
    let now = card('incomplete');
    fakeSupabase(tables, services(() => now));
    await webhook('customer.subscription.created', now);
    expect(tables.tenants[0]).toMatchObject({ status: 'draft', plan: 'trial', trial_ends_at: null });
    now = card('trialing');
    await webhook('customer.subscription.updated', now);
    expect(tables.tenants[0]).toMatchObject({ status: 'live', plan: 'paid', billing_status: 'trialing' });
    const ends = tables.tenants[0].trial_ends_at;
    expect((Date.parse(String(ends)) - Date.now()) / DAY).toBeCloseTo(14, 2);
    // Later events don't restart the trial, and cancelling leaves no second one.
    await webhook('customer.subscription.updated', now);
    expect(tables.tenants[0].trial_ends_at).toBe(ends);
    now = card('canceled');
    await webhook('customer.subscription.deleted', now);
    expect(tables.tenants[0]).toMatchObject({ status: 'paused', plan: 'canceled', trial_ends_at: ends });
  });

  it('has the sale price on at Checkout, and comes back to setting up', async () => {
    const open = async (ids: string[], extra: Row = {}) => {
      const calls = fakeSupabase({ tenants: [waiting(extra)] }, services((call) => (call.path === '/v1/promotion_codes' ? { data: ids.map((id) => ({ id })) } : { id: 'cs_1', url: 'https://stripe.test/pay' })));
      await billingCheckout(createDb(env), env, TENANT, 'o@x.test');
      return new URLSearchParams(calls.find((call) => call.path === '/v1/checkout/sessions')!.raw);
    };
    const sale = await open(['promo_1']);
    expect(sale.get('discounts[0][promotion_code]')).toBe('promo_1');
    expect(sale.has('allow_promotion_codes')).toBe(false);
    expect(sale.get('success_url')).toBe('https://vvslab.io/signup/gold?billing=done');
    expect(sale.get('cancel_url')).toBe('https://vvslab.io/signup/gold?card=back');
    const over = await open([]);
    expect(over.has('discounts[0][promotion_code]')).toBe(false);
    expect(over.get('allow_promotion_codes')).toBe('true');
    // A shop past sign-up still types its own code, and goes back to its dashboard.
    const running = await open(['promo_1'], { trial_ends_at: new Date(Date.now() + 5 * DAY).toISOString() });
    expect(running.has('discounts[0][promotion_code]')).toBe(false);
    expect(running.get('cancel_url')).toBe('https://vvslab.io/dashboard/gold');
  });

  it('comes back to the preview it was opened from, and to the live site everywhere else', async () => {
    const back = async (extra: object) => {
      const calls = fakeSupabase({ tenants: [waiting()] }, services((call) => (call.path === '/v1/promotion_codes' ? { data: [] } : { id: 'cs_1', url: 'https://stripe.test/pay' })));
      await billingCheckout(createDb(env), { ...env, VERCEL_BRANCH_URL: 'shop-git-x.vercel.app', ...extra }, TENANT, 'o@x.test');
      return new URLSearchParams(calls.find((call) => call.path === '/v1/checkout/sessions')!.raw).get('success_url');
    };
    expect(await back({ VERCEL_ENV: 'preview' })).toBe('https://shop-git-x.vercel.app/signup/gold?billing=done');
    expect(await back({ VERCEL_ENV: 'production' })).toBe('https://vvslab.io/signup/gold?billing=done');
  });

  it('never goes live on our example prices, even with the card in', async () => {
    const paid = async (source: string) => {
      const tables = { tenants: [waiting()], tenant_configs: [{ id: 'c1', tenant_id: TENANT, version: 1, status: 'published', config: { pricing: { source } } }] };
      fakeSupabase(tables, services(() => card('trialing')));
      await webhook('customer.subscription.created', card('trialing'));
      return tables.tenants[0];
    };
    expect(await paid('default')).toMatchObject({ status: 'draft', plan: 'paid', billing_status: 'trialing', trial_ends_at: expect.any(String) });
    expect(await paid('custom')).toMatchObject({ status: 'live', plan: 'paid' });
  });

  it('leaves a draft shop we are still building off when its plan starts', async () => {
    const tables = { tenants: [shop({ status: 'draft', plan: 'founding', billing_status: 'none' })] };
    fakeSupabase(tables, services(() => card('trialing')));
    await webhook('customer.subscription.created', card('trialing'));
    expect(tables.tenants[0].status).toBe('draft');
  });
});

describe('switching the builder on without paying', () => {
  const goLive = async (extra: Row, admin = false) => {
    const tables = { tenants: [shop(extra)], members: [{ tenant_id: TENANT, user_id: 'u1', role: 'owner' }], platform_admins: admin ? [{ user_id: 'u1' }] : [] };
    fakeSupabase(tables, (call) => (call.path === '/auth/v1/user' ? Response.json({ id: 'u1', email: 'o@x.test' }) : undefined));
    return { status: (await handleDashboard('go_live', { tenantId: TENANT }, 'tok', env)).status, shop: tables.tenants[0].status };
  };
  const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

  it('is refused for a cancelled plan and for a payment that failed over a week ago', async () => {
    expect(await goLive({ status: 'paused', plan: 'canceled', billing_status: 'canceled' })).toEqual({ status: 402, shop: 'paused' });
    expect(await goLive({ status: 'paused', billing_status: 'past_due', past_due_since: ago(8) })).toEqual({ status: 402, shop: 'paused' });
  });

  it('is refused for a new sign-up with no card, and not for a no-card trial from before', async () => {
    const draft = { status: 'draft', plan: 'trial', billing_status: 'none' };
    expect(await goLive({ ...draft, trial_ends_at: null })).toEqual({ status: 402, shop: 'draft' });
    expect(await goLive({ ...draft, trial_ends_at: ago(-5) })).toEqual({ status: 200, shop: 'live' });
  });

  it('still works for a VVS Lab admin, who may have agreed something with the shop', async () => {
    expect(await goLive({ status: 'paused', plan: 'canceled', billing_status: 'canceled' }, true)).toEqual({ status: 200, shop: 'live' });
  });

  it('still works for paying shops, shops in the grace week, founding shops and running trials', async () => {
    for (const extra of [{}, { billing_status: 'past_due', past_due_since: ago(3) }, { plan: 'founding', billing_status: 'none' }, { plan: 'trial', billing_status: 'canceled', trial_ends_at: ago(-3) }]) {
      expect(await goLive({ status: 'paused', ...extra })).toEqual({ status: 200, shop: 'live' });
    }
  });
});

describe('the nightly billing run', () => {
  it('pauses shops whose trial ended, and leaves demo shops alone', async () => {
    const over = { plan: 'trial', billing_status: 'none', trial_ends_at: new Date(Date.now() - DAY).toISOString() };
    const tables = { tenants: [shop(over), shop({ ...over, id: 'demo', kind: 'demo' })] };
    fakeSupabase(tables);
    expect(await enforceBilling(env)).toMatchObject({ trialOver: 1 });
    expect(tables.tenants.map((row) => row.status)).toEqual(['paused', 'live']);
  });
});
