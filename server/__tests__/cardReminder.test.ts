import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { payLink } from '../billing';
import { cardReminderEmail, runCardReminders } from '../cardReminder';
import { fakeEnv, fakeSupabase, type Row } from './fakeSupabase';

// The one email to a shop that signed up and stopped at the card step.

const HOUR = 3600_000;
const now = Date.parse('2027-01-02T15:07:00Z');
const env = { ...fakeEnv, RESEND_API_KEY: 'test', RESEND_BASE_URL: 'https://resend.test', EMAIL_MARKETING_FROM_DOMAIN: 'news.vvslab.test', LEAD_TOKEN_SECRET: 'x', STRIPE_SECRET_KEY: 'sk', STRIPE_BASE_URL: 'https://stripe.test', STRIPE_PRICE_ID: 'price', PUBLIC_ORIGIN: 'https://vvslab.io' };
const shop = (id: string, hoursAgo: number, extra: Row = {}): Row => ({ id, slug: id, name: `Shop ${id}`, kind: 'shop', status: 'draft', plan: 'trial', billing_status: 'none', trial_started_at: null, trial_ends_at: null, created_at: new Date(now - hoursAgo * HOUR).toISOString(), created_via: 'signup', stripe_customer_id: null, stripe_subscription_id: null, ...extra });
const owned = (tenants: Row[]) => tenants.map((row) => ({ tenant_id: row.id, role: 'owner', email: `${row.id}@x.test`, revoked_at: null, created_at: row.created_at }));

type Mail = { to: string[]; subject: string; text: string };
let sent: Mail[] = [];
let code: { active: boolean; id: string }[] = [];
const world = (tenants: Row[], extra: Record<string, Row[]> = {}) =>
  fakeSupabase({ tenants, member_invites: owned(tenants), ...extra }, (call) => {
    if (call.url.startsWith('https://resend.test/')) {
      sent.push(call.body as unknown as Mail);
      return Response.json({ id: 'mail' });
    }
    if (call.path.startsWith('/v1/promotion_codes')) return Response.json({ data: code });
    if (call.path.startsWith('/v1/checkout/sessions')) return Response.json({ url: 'https://checkout.test' });
  }, { email_sends: 'dedupe_key' });
const mailed = () => sent.flatMap((mail) => mail.to);

beforeEach(() => {
  sent = [];
  code = [{ active: true, id: 'promo' }];
  vi.useFakeTimers({ now, toFake: ['Date'] });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the card reminder', () => {
  it('goes out once, the day after sign-up', async () => {
    const tenants = [shop('a', 5)];
    world(tenants);
    expect((await runCardReminders(env, { now })).due).toBe(0);
    await runCardReminders(env, { now: now + 24 * HOUR });
    await runCardReminders(env, { now: now + 48 * HOUR });
    await runCardReminders(env, { now: now + 72 * HOUR });
    expect(mailed()).toEqual(['a@x.test']);
  });

  it('only goes to sign-ups still waiting for a card', async () => {
    const ends = new Date(now + 5 * 24 * HOUR).toISOString();
    world([
      shop('waiting', 20),
      shop('carded', 20, { status: 'live', plan: 'paid', billing_status: 'trialing', trial_ends_at: ends }),
      shop('oldtrial', 20, { status: 'live', trial_ends_at: ends }),
      shop('ours', 20, { plan: 'founding', created_via: 'admin' }),
      shop('closed', 20, { status: 'offboarded' }),
      shop('longago', 200),
    ]);
    await runCardReminders(env, { now });
    expect(mailed()).toEqual(['waiting@x.test']);
  });

  it('respects an opt-out, and a dry run sends nothing', async () => {
    world([shop('a', 20)], { email_unsubscribes: [{ email: 'a@x.test', topic: 'tips' }] });
    expect(await runCardReminders(env, { now, dryRun: true })).toEqual({ due: 1, results: {} });
    await runCardReminders(env, { now });
    expect(sent).toHaveLength(0);
  });

  it('sends a shop with no prices yet back to finish setting up', async () => {
    const config = (id: string, source: string): Row => ({ id: `c-${id}`, tenant_id: id, status: 'published', config: { pricing: { source } } });
    world([shop('a', 20), shop('b', 20)], { tenant_configs: [config('a', 'default'), config('b', 'custom')] });
    await runCardReminders(env, { now });
    expect(sent[0].text).toContain('https://vvslab.io/signup/a?utm_source');
    expect(sent[0].text).toContain('Put your prices in, add your card, and it goes live at');
    expect(sent[0].text).not.toMatch(/right away|\/pay\//);
    expect(sent[1].text).toContain('/pay/b?code=FLASH49&');
  });

  it('puts the sale code on the link only while the code works', async () => {
    world([shop('a', 20)]);
    await runCardReminders(env, { now });
    expect(sent[0].text).toContain('/pay/a?code=FLASH49&');
    expect(sent[0].text).toContain('$49 a month');
    code = [];
    world([shop('b', 20)]);
    await runCardReminders(env, { now });
    expect(sent[1].text).toContain('/pay/b?utm_source');
    expect(sent[1].text).toContain('$149 a month');
    expect(sent[1].text).not.toMatch(/FLASH49|\$49/);
  });

  it('has a link that opens Checkout with 14 days free and comes back to the shop', async () => {
    const calls = world([shop('a', 20)]);
    expect((await payLink('a', 'FLASH49', env)).status).toBe(200);
    const form = new URLSearchParams(calls.find((call) => call.path === '/v1/checkout/sessions')!.raw);
    expect(Math.floor((Number(form.get('subscription_data[trial_end]')) * 1000 - now) / (24 * HOUR))).toBe(14);
    expect(form.get('discounts[0][promotion_code]')).toBe('promo');
    expect(form.get('success_url')).toBe('https://vvslab.io/signup/a?billing=done');
  });

  it('escapes the shop name', async () => {
    expect((await cardReminderEmail({ slug: 'a', name: '<b>x</b>' }, true, 'https://vvslab.io', 'u')).html).not.toContain('<b>x</b>');
  });
});
