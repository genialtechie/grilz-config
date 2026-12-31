import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as dailyMarketing } from '../../api/cron/marketing';
import { ownerEmail, sendMarketingEmail, type MarketingSend } from '../marketing';
import { createDb } from '../db';
import { runTrialSequence } from '../trialSequence';
import { runWinback } from '../winback';
import { fakeEnv, fakeSupabase, type Call, type Row } from './fakeSupabase';

// The daily marketing runs when something goes wrong: a failed send, a failed read, an owner nobody reached.

const DAY = 864e5;
const start = Date.UTC(2026, 11, 1, 13);
const env = { ...fakeEnv, RESEND_API_KEY: 'test', RESEND_BASE_URL: 'https://resend.test', EMAIL_MARKETING_FROM_DOMAIN: 'news.vvslab.test', LEAD_TOKEN_SECRET: 'x', ALERT_EMAIL: 'haleem@vvslab.test' };
const iso = (days: number) => new Date(start + days * DAY).toISOString();
const shop = (id: string, extra: Row = {}): Row => ({ id, slug: id, name: `Shop ${id}`, kind: 'shop', status: 'live', plan: 'trial', billing_status: 'none', trial_started_at: iso(0), trial_ends_at: iso(14), created_at: iso(0), created_via: 'signup', stripe_charges_enabled: false, ...extra });
const owned = (...ids: string[]) => ids.map((id) => ({ tenant_id: id, role: 'owner', email: `${id}@x.test`, revoked_at: null, created_at: iso(0) }));

type Mail = { to: string[]; subject: string; text: string; html: string };
let sent: Mail[] = [];
let resend: () => Response;
const run = (tables: Record<string, Row[]>, fail: (call: Call) => boolean = () => false) =>
  fakeSupabase(tables, (call) => {
    if (call.url.startsWith('https://resend.test/')) {
      const response = resend();
      if (response.ok) sent.push(call.body as unknown as Mail);
      return response;
    }
    if (fail(call)) return new Response('down', { status: 503 });
  }, { email_sends: 'dedupe_key' });
const to = (address: string) => sent.filter((mail) => mail.to.includes(address));

beforeEach(() => {
  sent = [];
  resend = () => Response.json({ id: 'mail' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // sendEmail's pause before its own retry.
  vi.useFakeTimers({ toFake: ['setTimeout'], shouldAdvanceTime: true, advanceTimeDelta: 500 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('sendMarketingEmail', () => {
  const send: MarketingSend = { to: 'a@x.test', topic: 'tips', kind: 'k', dedupeKey: 'k:1', fromName: 'Karat', render: async () => ({ subject: 's', html: 'h', text: 't' }) };

  it('tries again on a later run when Resend was down, and then never again', async () => {
    run({});
    resend = () => Response.json({ message: 'down' }, { status: 500 });
    expect(await sendMarketingEmail(send, env)).toBe('failed');
    resend = () => Response.json({ id: 'mail' });
    expect(await sendMarketingEmail(send, env)).toBe('sent');
    expect(await sendMarketingEmail(send, env)).toBe('duplicate');
    expect(sent).toHaveLength(1);
  });

  it('never re-sends one that bounced, was refused for good, or may have arrived', async () => {
    for (const detail of ['bounce', 'complaint', 'rejected 422 invalid address', 'unreachable timeout']) {
      run({ email_sends: [{ id: 'e', dedupe_key: 'k:1', status: 'failed', detail }] });
      expect(await sendMarketingEmail(send, env), detail).toBe('duplicate');
    }
  });

  it("an email that can't be built leaves its one send unused", async () => {
    run({});
    await expect(sendMarketingEmail({ ...send, render: async () => { throw new Error('render'); } }, env)).rejects.toThrow('render');
    expect(await sendMarketingEmail(send, env)).toBe('sent');
  });
});

describe('ownerEmail', () => {
  const auth = (call: Call) => (call.path.startsWith('/auth/v1/admin/users/') ? Response.json({ id: 'u1', email: 'Real@x.test' }) : undefined);
  const partner = { tenant_id: 't', role: 'owner', email: 'partner@x.test', revoked_at: null, created_at: iso(3) };

  it("is the shop's owner, not a partner they invited", async () => {
    fakeSupabase({ members: [{ tenant_id: 't', user_id: 'u1', role: 'owner', created_at: iso(0) }], member_invites: [partner] }, auth);
    expect(await ownerEmail(createDb(env), 't')).toBe('real@x.test');
  });

  it('is the invited address until they sign in, unless that invite was withdrawn', async () => {
    fakeSupabase({ member_invites: [{ ...partner, email: 'gone@x.test', created_at: iso(1), revoked_at: iso(2) }, partner] }, auth);
    expect(await ownerEmail(createDb(env), 't')).toBe('partner@x.test');
  });
});

describe('the trial sequence', () => {
  it("one shop's failed read doesn't cost the others their last-day warning, and the run says so", async () => {
    run({ tenants: [shop('a'), shop('b')], member_invites: owned('a', 'b') }, (call) => call.table === 'tenant_configs' && call.query.get('tenant_id') === 'eq.a');
    const result = await runTrialSequence(env, { now: start + 13.2 * DAY });
    expect(result.results).toEqual({ error: 1, sent: 1, haleem_sent: 1 });
    expect(to('b@x.test')).toHaveLength(1);
  });

  it('answers 500 from the cron when a shop had to be skipped', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    for (const [key, value] of Object.entries({ ...env, CRON_SECRET: 'cron' })) vi.stubEnv(key, value);
    const ending = { trial_started_at: new Date(Date.now() - 13.2 * DAY).toISOString(), trial_ends_at: new Date(Date.now() + 0.8 * DAY).toISOString() };
    run({ tenants: [shop('a', ending)] }, (call) => call.table === 'tenant_configs');
    const response = await dailyMarketing(new Request('https://x.test/', { headers: { authorization: 'Bearer cron' } }));
    expect(response.status).toBe(500);
  });

  it("extending a trial doesn't send the day-1 tip twice", async () => {
    const tables = { tenants: [shop('a')], member_invites: owned('a') };
    run(tables);
    await runTrialSequence(env, { now: start + 1.05 * DAY });
    tables.tenants[0].trial_ends_at = iso(28);
    await runTrialSequence(env, { now: start + 2.05 * DAY });
    expect(to('a@x.test')).toHaveLength(1);
  });

  it('a shop that added its card gets the tips, not the card warnings; one that is paying or has no card yet gets nothing', async () => {
    const card = { plan: 'paid', billing_status: 'trialing' };
    run({ tenants: [shop('a', card), shop('b', { ...card, billing_status: 'active' }), shop('c', { status: 'draft', trial_started_at: null, trial_ends_at: null })], member_invites: owned('a', 'b', 'c') });
    for (const day of [1, 7, 13]) await runTrialSequence(env, { now: start + (day + 0.2) * DAY });
    expect(to('a@x.test').map((mail) => mail.subject)).toEqual(['Your builder is live. Are those your prices?']);
    expect(to('b@x.test')).toHaveLength(0);
    expect(to('c@x.test')).toHaveLength(0);
  });

  it('a tip already sent under the old key is not sent again', async () => {
    run({ tenants: [shop('a')], member_invites: owned('a'), email_sends: [{ id: 'e', dedupe_key: `trial-day-1:a:${iso(14)}`, status: 'sent' }] });
    expect((await runTrialSequence(env, { now: start + 2.05 * DAY })).results).toEqual({ duplicate: 1 });
    expect(sent).toHaveLength(0);
  });

  it('reads nothing about a shop on a day no email can fall on', async () => {
    const calls = run({ tenants: [shop('a'), shop('b')], member_invites: owned('a', 'b') });
    for (const day of [0, 5, 6, 9, 10, 11, 12]) await runTrialSequence(env, { now: start + (day + 0.2) * DAY });
    expect(calls).toHaveLength(7); // the list of trial shops, once a day
  });
});

describe('the alert about a trial ending', () => {
  const lastDay = async (tables: Record<string, Row[]>, extra: Row = {}) => {
    run({ tenants: [shop('a', extra)], ...tables });
    await runTrialSequence(env, { now: start + 13.2 * DAY });
    return to('haleem@vvslab.test')[0];
  };

  it('says the owner was warned only when they were', async () => {
    const warned = await lastDay({ member_invites: owned('a') });
    expect(warned.text).toContain('Owner: a@x.test. They got the warning email today. Extend');
    expect(warned.html).toContain('They got the warning email today.');
    const unwarned: Record<string, Row[]>[] = [{}, { member_invites: owned('a'), email_unsubscribes: [{ email: 'a@x.test', topic: 'tips' }] }];
    for (const tables of unwarned) {
      sent = [];
      const alert = await lastDay(tables);
      expect(alert.text).not.toContain('They got');
      expect(alert.html).not.toContain('They got');
    }
  });

  it('escapes a shop name', async () => {
    const alert = await lastDay({ member_invites: owned('a') }, { name: '<a href="https://evil.example">Click</a>' });
    expect(alert.html).not.toContain('<a href="https://evil.example">');
  });
});

describe('win-back', () => {
  it("one shop's failed read doesn't cost the others their email", async () => {
    const ended = { status: 'paused', trial_ends_at: iso(0) };
    run({ tenants: [shop('a', ended), shop('b', ended)], member_invites: owned('a', 'b') }, (call) => call.table === 'member_invites' && call.query.get('tenant_id') === 'eq.a');
    expect((await runWinback(env, { now: start + 7.2 * DAY })).results).toEqual({ error: 1, sent: 1 });
  });
});
