import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseTenantConfig } from '../../src/lib/tenant/schema';
import { TRIAL_DAYS } from '../../src/lib/trial';
import { TEMPLATES } from '../../src/admin/templates';
import { handleClaim, hashToken } from '../claims';
import { handleDashboard } from '../dashboard';
import { handleSignup } from '../signup';
import { fakeEnv, fakeSupabase, type Call, type Row } from './fakeSupabase';

// Signups, claims and team invites when a step fails partway: nobody is left with
// half a shop, a spent link, or a promise of an email that never went out.

vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: vi.fn(async () => undefined) }));

const env = { ...fakeEnv, RESEND_API_KEY: 'test', RESEND_BASE_URL: 'https://resend.test', PUBLIC_ORIGIN: 'https://shop.test', LEAD_TOKEN_SECRET: 'x' };
const jwt = `h.${Buffer.from(JSON.stringify({ session_id: 's1' })).toString('base64url')}.s`;
type Mail = { to: string[]; text: string; html: string };
let sent: Mail[] = [];
let resend: () => Response | Promise<Response>;
let links = 0;

/** Supabase Auth and Resend; `fail` breaks one call. */
const services = (fail: (call: Call) => Response | undefined = () => undefined) => (call: Call) => {
  const failure = fail(call);
  if (failure) return failure;
  if (call.url.startsWith('https://resend.test/')) return Promise.resolve(resend()).then((response) => { if (response.ok) sent.push(call.body as unknown as Mail); return response; });
  if (call.path === '/auth/v1/settings') return Response.json({ disable_signup: true });
  if (call.path === '/auth/v1/user') return Response.json({ id: 'owner', email: 'owner@x.test' });
  if (call.path === '/auth/v1/admin/generate_link') return Response.json({ id: 'u1', invited_at: 'now', hashed_token: `token-${(links += 1)}`, email_otp: '123456', verification_type: call.body.type });
  if (call.path === '/auth/v1/verify') return Response.json({ access_token: jwt, refresh_token: 'r', user: { id: 'u1' } });
  if (call.path.startsWith('/auth/v1/admin/users/')) return Response.json({});
  if (call.path === '/rest/v1/rpc/spend_claim_link') return Response.json(true);
  if (call.path.startsWith('/rest/v1/rpc/')) return Response.json(1);
};
const down = () => new Response('down', { status: 503 });

beforeEach(() => {
  sent = [];
  links = 0;
  resend = () => Response.json({ id: 'mail' });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('signing up', () => {
  const form = { name: 'Gold Mouth', email: 'o@x.test', instagram: 'goldmouth', elapsedMs: 10_000 };

  it("takes the shop back when a later step fails, so it isn't live with no builder or owner", async () => {
    for (const fail of [(call: Call) => call.table === 'tenant_configs', (call: Call) => call.path.endsWith('/publish_config_service'), (call: Call) => call.table === 'member_invites']) {
      const tables: Record<string, Row[]> = { tenants: [] };
      fakeSupabase(tables, services((call) => (call.method === 'POST' && fail(call) ? down() : undefined)));
      expect(await handleSignup(form, '1.1.1.1', env)).toMatchObject({ status: 503, body: { message: 'Signups are down for a moment. Try again shortly.' } });
      expect(tables.tenants).toEqual([]);
      expect(sent).toHaveLength(0);
    }
  });

  it('leaves the shop off, with no trial running, until a card is added', async () => {
    const tables: Record<string, Row[]> = { tenants: [] };
    fakeSupabase(tables, services());
    expect((await handleSignup(form, '1.1.1.1', env)).status).toBe(200);
    expect(tables.tenants[0]).toMatchObject({ status: 'draft', plan: 'trial' });
    expect(tables.tenants[0].trial_ends_at).toBeUndefined();
    expect(sent[0].text).toContain('Put your prices in and add your card, and it goes live');
    expect(sent[0].text).not.toMatch(/live now/);
  });

  it('picks another link when someone took it a moment ago', async () => {
    const tables: Record<string, Row[]> = { tenants: [] };
    let raced = false;
    fakeSupabase(tables, services((call) => {
      if (call.table !== 'tenants' || call.method !== 'POST' || raced) return undefined;
      raced = true;
      tables.tenants.push({ id: 'other', slug: 'goldmouth' });
      return undefined;
    }), { tenants: 'slug' });
    expect(await handleSignup(form, '1.1.1.1', env)).toMatchObject({ status: 200, body: { slug: 'gold-mouth' } });
    expect(tables.tenants).toHaveLength(2);
  });

  it('says signups are down, on no field, when the shop cannot be saved', async () => {
    fakeSupabase({}, services((call) => (call.table === 'tenants' && call.method === 'POST' ? down() : undefined)));
    const result = await handleSignup(form, '1.1.1.1', env);
    expect(result).toMatchObject({ status: 503, body: { error: 'unavailable' } });
    expect(result.body).not.toHaveProperty('field');
  });

  it("refuses an email the shop's config can't hold, before creating anything", async () => {
    const tables: Record<string, Row[]> = {};
    fakeSupabase(tables, services());
    for (const email of ['j&m@goldshop.com', 'bob/shop@x.com', 'o@x.test']) {
      const config = TEMPLATES[0].build('Shop');
      config.leads.email = [email];
      const status = (await handleSignup({ ...form, email }, '1.1.1.1', env)).status;
      expect(status, email).toBe(parseTenantConfig(config).ok ? 200 : 400);
    }
    for (const row of tables.tenant_configs) expect(parseTenantConfig(row.config).ok).toBe(true);
  });

  it("never emails a sign-in link that's already spent", async () => {
    let asked = 0;
    fakeSupabase({}, services((call) => (call.path === '/auth/v1/admin/generate_link' && (asked += 1) > 1 ? down() : undefined)));
    expect((await handleSignup(form, '1.1.1.1', env)).status).toBe(200);
    expect(sent[0].text).toContain('https://shop.test/dashboard/goldmouth');
    expect(sent[0].text).not.toContain('token-1');
  });

  it('logs a welcome email that failed', async () => {
    fakeSupabase({}, services());
    resend = () => Response.json({ message: 'bad address' }, { status: 422 });
    expect((await handleSignup(form, '1.1.1.1', env)).status).toBe(200);
    expect(console.error).toHaveBeenCalledWith('welcome email failed', 'goldmouth', 'rejected', '422 bad address');
  });

  it('answers a new owner without waiting for the email or analytics', async () => {
    const tracking = { ...env, POSTHOG_PROJECT_TOKEN: 'ph', POSTHOG_HOST: 'https://ph.test' };
    const slow = () => new Promise<Response>((resolve) => setTimeout(() => resolve(Response.json({ id: 'mail' })), 400));
    resend = slow;
    const deferred: Promise<unknown>[] = [];
    const on = services();
    fakeSupabase({}, (call) => (call.url.startsWith('https://ph.test/') ? slow() : on(call)));
    const result = await handleSignup(form, '1.1.1.1', tracking, (work) => deferred.push(work));
    expect(result.body).toMatchObject({ ok: true, session: { access_token: jwt } });
    expect(sent).toHaveLength(0);
    expect(deferred).toHaveLength(2);
    await Promise.all(deferred);
    expect(sent).toHaveLength(1);
  });

  it('waits for the email when that is their only way in', async () => {
    const on = services((call) => (call.path === '/auth/v1/admin/generate_link' && call.body.type === 'invite' ? Response.json({ msg: 'already registered' }, { status: 422 }) : undefined));
    fakeSupabase({}, async (call) => {
      const answer = await on(call);
      if (call.path !== '/auth/v1/admin/generate_link' || !answer?.ok) return answer;
      return Response.json({ ...((await answer.json()) as Row), last_sign_in_at: 'x', email_confirmed_at: 'x' });
    });
    const result = await handleSignup(form, '1.1.1.1', env, () => undefined);
    expect(result.body).toMatchObject({ message: 'Check o@x.test for a link to your shop.' });
    expect(sent).toHaveLength(1);
  });
});

describe('claiming a shop', () => {
  const token = 'a'.repeat(32);
  const setup = () => {
    const config = TEMPLATES[0].build('Gold');
    return {
      claim_links: [{ id: 'l1', tenant_id: 't1', token_hash: hashToken(token), expires_at: new Date(Date.now() + 864e5).toISOString(), revoked_at: null, claimed_at: null }] as Row[],
      tenants: [{ id: 't1', slug: 'gold', name: 'Gold', kind: 'shop', status: 'draft', billing_status: 'none' }] as Row[],
      tenant_configs: [{ id: 'c1', tenant_id: 't1', version: 1, status: 'draft', config }] as Row[],
      members: [] as Row[],
    };
  };
  const spend = (tables: ReturnType<typeof setup>, fail: (call: Call) => Response | undefined) =>
    services((call) => {
      if (call.path !== '/rest/v1/rpc/spend_claim_link') return fail(call);
      Object.assign(tables.claim_links[0], { claimed_at: 'now', claimed_by: 'u1', claimed_email: 'o@x.test' });
      return Response.json(true);
    });
  const claim = () => handleClaim({ claim: token, email: 'o@x.test', elapsedMs: 10_000 }, '1.1.1.1', env);

  it('gives the link back when the hand-over fails before anyone owns the shop', async () => {
    const tables = setup();
    let failing = true;
    fakeSupabase(tables, spend(tables, (call) => (failing && call.table === 'members' && call.method === 'POST' ? down() : undefined)));
    expect(await claim()).toMatchObject({ status: 503, body: { message: 'Something went wrong. Try again in a moment.' } });
    expect(tables.tenants[0].status).toBe('draft'); // not live with no owner
    failing = false;
    expect(await claim()).toMatchObject({ status: 200, body: { ok: true, slug: 'gold' } });
    expect(tables.members).toMatchObject([{ role: 'owner', user_id: 'u1' }]);
    expect(tables.tenants[0].status).toBe('live');
  });

  it('keeps the link spent once the shop has its owner', async () => {
    const tables = setup();
    fakeSupabase(tables, spend(tables, (call) => (call.path.endsWith('/publish_config_service') ? down() : undefined)));
    expect((await claim()).status).toBe(503);
    expect(await claim()).toMatchObject({ status: 409, body: { error: 'claimed' } });
  });
});

describe('inviting someone to the team', () => {
  const TENANT = '11111111-1111-1111-1111-111111111111';
  const invite = (role: string) => handleDashboard('invite', { tenantId: TENANT, email: 'new@x.test', role }, 'tok', env);
  const setup = (): Record<string, Row[]> => ({ tenants: [{ id: TENANT, slug: 'gold', name: 'Gold', kind: 'shop', status: 'live' }], members: [{ tenant_id: TENANT, user_id: 'owner', role: 'owner' }], member_invites: [] });

  it("says so when the invite wasn't sent, and only counts it when the address was refused", async () => {
    const tables = setup();
    fakeSupabase(tables, services());
    const refused = { status: 502, body: { message: 'Couldn’t send the invite. Try again in a minute.' } };
    resend = down;
    expect(await invite('staff')).toMatchObject(refused); // sendEmail retries once, 2 seconds later
    expect(tables.member_invites).toEqual([]);
    resend = () => Response.json({ message: 'no' }, { status: 422 });
    expect(await invite('staff')).toMatchObject(refused);
    expect(tables.member_invites).toMatchObject([{ revoked_at: expect.any(String) }]); // kept for the daily limit, but can't be used
  });

  it('a second invite with another role replaces the first', async () => {
    const tables = setup();
    fakeSupabase(tables, services());
    await invite('staff');
    await invite('owner');
    expect(tables.member_invites.filter((row) => !row.revoked_at)).toMatchObject([{ role: 'owner' }]);
    expect(tables.member_invites).toHaveLength(2); // the log keeps both, for the daily limit
  });
});

describe('the owner-invite trial in the database', () => {
  it('is as long as every other trial', () => {
    const folder = new URL('../../supabase/migrations/', import.meta.url);
    const latest = readdirSync(folder).sort().map((file) => readFileSync(new URL(file, folder), 'utf8')).filter((sql) => /function public\.accept_member_invites\(\)/.test(sql)).at(-1)!;
    expect(latest.match(/trial_ends_at = now\(\) \+ interval '(\d+) days'/)?.[1]).toBe(String(TRIAL_DAYS));
  });
});
