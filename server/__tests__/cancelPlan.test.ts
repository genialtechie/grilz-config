import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleStripeWebhook } from '../billing';
import { addMonths } from '../cancelPlan';
import { handleDashboard } from '../dashboard';
import { offboardTenant } from '../offboard';
import { createDb } from '../db';
import { fakeEnv, fakeSupabase, stripeSign, type Call, type Row } from './fakeSupabase';

// Cancelling a plan and the two offers to stay, against a small Stripe that keeps
// what it's told: discounts, metadata, invoice items and the end date.

vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: vi.fn(async () => undefined) }));

const TENANT = '11111111-1111-1111-1111-111111111111';
const env = { ...fakeEnv, STRIPE_SECRET_KEY: 'sk_test_x', STRIPE_PRICE_ID: 'price_x', STRIPE_WEBHOOK_SECRET: 'platform' };
const at = (iso: string) => Date.parse(iso) / 1000;
const NOW = '2026-12-29T12:00:00Z';
const RENEWS = '2027-01-28T19:59:02Z';

type Sub = Row & { discounts: Row[]; metadata: Record<string, string>; cancel_at: number | null; cancel_at_period_end: boolean; status: string };
let sub: Sub;
let items: Record<string, Row>;
let coupons: Record<string, Row>;
let portals: Row[];
let tables: Record<string, Row[]>;
let calls: Call[];
let fail: (call: Call) => boolean;
let role: 'owner' | 'staff';

const missing = () => Response.json({ error: { code: 'resource_missing', message: 'no such thing' } }, { status: 404 });

function stripeApi(call: Call): Response | undefined {
  if (!call.url.startsWith('https://api.stripe.com/')) return undefined;
  if (fail(call)) return Response.json({ error: { code: 'api_error', message: 'down' } }, { status: 500 });
  const form = new URLSearchParams(call.raw);
  const [, , kind, id] = call.path.split('/');
  if (kind === 'coupons') {
    if (call.method === 'POST') return Response.json((coupons[form.get('id')!] = Object.fromEntries([...form].map(([key, value]) => [key, /^\d+$/.test(value) ? Number(value) : value]))));
    return coupons[id] ? Response.json(coupons[id]) : missing();
  }
  if (kind === 'invoiceitems') {
    if (call.method === 'POST') {
      const made = { id: `ii_${Object.keys(items).length + 1}_${calls.length}`, ...Object.fromEntries(form) };
      items[made.id] = made;
      return Response.json(made);
    }
    if (!items[id]) return missing();
    delete items[id];
    return Response.json({ deleted: true });
  }
  if (kind === 'billing_portal') {
    if (call.path.endsWith('/sessions')) return Response.json({ url: 'https://stripe.test/portal' });
    if (call.method === 'GET') return Response.json({ data: portals });
    portals.push({ id: 'bpc_1', metadata: { vvs: form.get('metadata[vvs]') } });
    return Response.json(portals.at(-1));
  }
  if (kind === 'subscriptions') {
    if (call.method === 'POST') {
      for (const [key, value] of form) {
        const meta = key.match(/^metadata\[(\w+)\]$/)?.[1];
        if (meta) {
          if (value) sub.metadata[meta] = value;
          else delete sub.metadata[meta];
        } else if (key === 'discounts') sub.discounts = [];
        else if (key === 'discounts[0][coupon]') sub.discounts = [{ coupon: coupons[value], end: addMonths(Date.now() / 1000, 3) }];
        else if (key === 'cancel_at_period_end') Object.assign(sub, { cancel_at_period_end: value === 'true', cancel_at: value === 'true' ? at(RENEWS) : null });
        else if (key === 'cancel_at') sub.cancel_at = value ? Number(value) : null;
      }
    }
    return Response.json(sub);
  }
  return undefined;
}

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse(NOW), toFake: ['Date'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  sub = { id: 'sub_1', status: 'active', customer: 'cus_1', cancel_at: null, cancel_at_period_end: false, billing_cycle_anchor: at('2026-12-28T19:59:02Z'), metadata: { tenant_id: TENANT }, discounts: [], items: { data: [{ current_period_end: at(RENEWS), price: { unit_amount: 14900 } }] } };
  items = {};
  coupons = {};
  portals = [];
  role = 'owner';
  fail = () => false;
  tables = {
    tenants: [{ id: TENANT, slug: 'gold', name: 'Gold', kind: 'shop', status: 'live', plan: 'paid', billing_status: 'active', stripe_customer_id: 'cus_1', stripe_subscription_id: 'sub_1', past_due_since: null, trial_ends_at: null }],
    stripe_events: [],
  };
  calls = fakeSupabase(
    tables,
    (call) => {
      if (call.path === '/auth/v1/user') return Response.json({ id: 'u1', email: 'o@x.test' });
      if (call.table === 'members') return Response.json([{ role }]);
      return stripeApi(call);
    },
    { stripe_events: 'id' },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const act = async (action: string, extra: Row = {}) => {
  const result = await handleDashboard(action, { tenantId: TENANT, ...extra }, 'tok', env);
  return { status: result.status, body: result.body as Record<string, unknown> };
};
const later = (iso: string, periodEnd: string) => {
  vi.setSystemTime(Date.parse(iso));
  (sub.items as { data: { current_period_end: number }[] }).data[0].current_period_end = at(periodEnd);
};

describe('the offers', () => {
  it('shows $49 first, then $75, to a shop on the regular price', async () => {
    expect((await act('plan_status')).body).toMatchObject({ regular: 149, offers: ['49', '75'], next: { amount: 149 }, offerUntil: '2027-04-28T19:59:02.000Z', endsIfCancelled: '2027-01-28T19:59:02.000Z' });
  });

  it('goes straight to $75 for a shop already on a discount', async () => {
    sub.discounts = [{ end: at('2027-03-28T19:59:02Z'), coupon: { amount_off: 10000 } }];
    expect((await act('plan_status')).body).toMatchObject({ offers: ['75'], next: { amount: 49 } });
    expect((await act('plan_stay', { offer: '49' })).status).toBe(409);
  });

  it('a discount that ends before the next payment doesn’t count', async () => {
    sub.discounts = [{ end: at('2027-01-10T00:00:00Z'), coupon: { amount_off: 10000 } }];
    expect((await act('plan_status')).body).toMatchObject({ offers: ['49', '75'], next: { amount: 149 } });
  });

  it('offers nothing dearer than what the shop pays now, or when the first payment is over a month away', async () => {
    sub.discounts = [{ end: null, coupon: { percent_off: 100 } }];
    expect((await act('plan_status')).body.offers).toEqual([]);
    sub.discounts = [];
    later(NOW, '2027-02-15T00:00:00Z');
    expect((await act('plan_status')).body.offers).toEqual([]);
  });

  it('$49: takes the difference off the next 3 payments, once ever', async () => {
    const taken = await act('plan_stay', { offer: '49' });
    expect(taken).toMatchObject({ status: 200, body: { offers: [], next: { amount: 49 }, cancelsAt: null } });
    expect(Object.values(coupons)).toMatchObject([{ amount_off: 10000, duration: 'repeating', duration_in_months: 3 }]);
    expect((await act('plan_stay', { offer: '75' })).status).toBe(409);
    // Once the discount is over it isn't offered again.
    sub.discounts = [];
    expect((await act('plan_status')).body.offers).toEqual([]);
  });

  it('$75: one charge the coupon can’t touch, and 3 months free of the regular price', async () => {
    const taken = await act('plan_stay', { offer: '75' });
    expect(taken).toMatchObject({ status: 200, body: { next: { amount: 75, date: '2027-01-28T19:59:02.000Z' }, coveredUntil: '2027-04-28T19:59:02.000Z', prepaid: false } });
    expect(Object.values(items)).toMatchObject([{ amount: '7500', currency: 'usd', discountable: 'false', subscription: 'sub_1', customer: 'cus_1' }]);
    expect(sub.discounts).toMatchObject([{ coupon: { percent_off: 100 } }]);
  });

  it('two taps give one deal', async () => {
    const both = await Promise.all([act('plan_stay', { offer: '75' }), act('plan_stay', { offer: '75' })]);
    expect(both.map((result) => result.status).sort()).toEqual([200, 409]);
    expect(Object.keys(items)).toHaveLength(1);
  });

  it('Stripe failing halfway leaves no charge and keeps the offer', async () => {
    fail = (call) => call.method === 'POST' && call.path.startsWith('/v1/subscriptions/');
    expect((await act('plan_stay', { offer: '75' })).status).toBe(502);
    expect(items).toEqual({});
    fail = () => false;
    expect((await act('plan_status')).body.offers).toEqual(['49', '75']);
  });
});

describe('cancelling', () => {
  it('ends the plan at the end of the paid month, and can be undone', async () => {
    expect((await act('plan_cancel')).body).toMatchObject({ cancelsAt: '2027-01-28T19:59:02.000Z', offers: [] });
    expect((await act('plan_stay', { offer: '49' })).status).toBe(409);
    expect((await act('plan_keep')).body.cancelsAt).toBeNull();
  });

  it('works when Stripe has trouble with the offers', async () => {
    fail = (call) => call.path.startsWith('/v1/coupons');
    expect((await act('plan_stay', { offer: '49' })).status).toBe(502);
    expect((await act('plan_cancel')).body.cancelsAt).toBeTruthy();
  });

  it('before the $75 is due: it is never charged, and keeping the plan brings the deal back', async () => {
    await act('plan_stay', { offer: '75' });
    await act('plan_cancel');
    expect(items).toEqual({});
    expect(sub.discounts).toEqual([]);
    expect((await act('plan_keep')).body).toMatchObject({ cancelsAt: null, next: { amount: 75 } });
    expect(Object.keys(items)).toHaveLength(1);
  });

  it('after the $75 is paid: the builder stays on for all 3 months', async () => {
    await act('plan_stay', { offer: '75' });
    later('2027-02-10T00:00:00Z', '2027-02-28T19:59:02Z');
    expect((await act('plan_status')).body).toMatchObject({ prepaid: true, next: { date: '2027-04-28T19:59:02.000Z', amount: 149 } });
    expect((await act('plan_cancel')).body.cancelsAt).toBe('2027-04-28T19:59:02.000Z');
    expect(sub.cancel_at_period_end).toBe(false);
    expect((await act('plan_keep')).body.cancelsAt).toBeNull();
  });

  it('ended in Stripe or by offboarding before the $75 is due: the webhook takes the charge off', async () => {
    await act('plan_stay', { offer: '75' });
    await offboardTenant(createDb(env), env, TENANT);
    expect(Object.keys(items)).toHaveLength(1);
    const body = JSON.stringify({ id: 'evt_1', type: 'customer.subscription.updated', data: { object: { id: 'sub_1' } } });
    expect((await handleStripeWebhook(body, stripeSign(body, 'platform'), false, env)).status).toBe(200);
    expect(items).toEqual({});
  });

  it('is for owners, and only on a running plan', async () => {
    role = 'staff';
    expect((await act('plan_cancel')).status).toBe(403);
    role = 'owner';
    tables.tenants[0].billing_status = 'past_due';
    expect((await act('plan_cancel')).status).toBe(409);
    expect(sub.cancel_at).toBeNull();
  });
});

describe('the billing page', () => {
  const session = () => new URLSearchParams(calls.filter((call) => call.path.endsWith('/portal/sessions') || call.path.endsWith('billing_portal/sessions')).at(-1)!.raw);

  it('has no Cancel button of its own, set up once', async () => {
    await act('billing_portal');
    await act('billing_portal');
    expect(portals).toHaveLength(1);
    expect(session().get('configuration')).toBe('bpc_1');
  });

  it('still opens when that can’t be set up, and as usual after a failed payment', async () => {
    fail = (call) => call.path.endsWith('/configurations');
    expect((await act('billing_portal')).status).toBe(200);
    expect(session().has('configuration')).toBe(false);
    fail = () => false;
    tables.tenants[0].billing_status = 'past_due';
    await act('billing_portal');
    expect(session().has('configuration')).toBe(false);
  });
});

it('months land on the billing day', () => {
  expect(addMonths(at('2027-01-31T10:00:00Z'), 1)).toBe(at('2027-02-28T10:00:00Z'));
  expect(addMonths(at('2027-02-28T10:00:00Z'), 3, 31)).toBe(at('2027-05-31T10:00:00Z'));
  expect(addMonths(at('2026-12-28T10:00:00Z'), 3)).toBe(at('2027-03-28T10:00:00Z'));
});
