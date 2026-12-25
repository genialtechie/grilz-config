import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as shopPage } from '../../api/shop-page';
import type { Db } from '../db';
import { checkDomain } from '../domains';
import { primaryDomainFor } from '../primaryDomain';
import { hostMatchesShop, shopOnHost } from '../shopHost';
import { getPublishedTenant, slugForHost, TENANT_ZERO } from '../tenants';

// A database or Vercel error is not an answer: it must not take a shop offline, and what it shows must not be cached.

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const SHELL = '<html><head><title>VVS Lab</title></head><body><div id="root"></div></body></html>';
const shopRow = (slug: string) => ({ id: 't1', slug, name: 'Gold', status: 'live', kind: 'shop', published_version: 1, plan: 'internal', trial_ends_at: null, billing_status: null, tenant_configs: [{ version: 1, config: TENANT_ZERO.config }] });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const down = () => new Response('down', { status: 503 });
/** The database: domains and shops answer until `up` is false. */
const database = (slug: string) => {
  const state = { hosts: true, shops: true };
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith('/index.html')) return new Response(SHELL);
    if (url.includes('tenant_domains')) return state.hosts ? Response.json([{ tenants: { slug, status: 'live' } }]) : down();
    if (url.includes('/tenants?')) return state.shops ? Response.json([shopRow(slug)]) : down();
    return Response.json([]);
  }));
  return state;
};

describe('a failed host lookup', () => {
  it('reuses the last answer for ten minutes, so the shop keeps its domain and its leads', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const state = database('gold-stale');
    expect(await slugForHost('build.gold-stale.com', env)).toBe('gold-stale');
    state.hosts = false;
    vi.setSystemTime(Date.now() + 2 * 60_000);
    expect(await slugForHost('build.gold-stale.com', env)).toBe('gold-stale');
    expect(await hostMatchesShop('build.gold-stale.com', 'gold-stale', env)).toBe(true);
    vi.setSystemTime(Date.now() + 9 * 60_000);
    expect(await slugForHost('build.gold-stale.com', env)).toBeNull();
  });

  it('with nothing remembered is "unavailable", which is not "another shop"', async () => {
    const state = database('gold-cold');
    state.hosts = false;
    expect(await shopOnHost('build.gold-cold.com', 'gold-cold', env)).toBe('unavailable');
    expect(await hostMatchesShop('build.gold-cold.com', 'gold-cold', env)).toBe(false);
    state.hosts = true;
    expect(await shopOnHost('build.gold-cold.com', 'gold-cold', env)).toBe('yes');
    expect(await shopOnHost('build.gold-cold.com', 'another-shop', env)).toBe('no');
    expect(await shopOnHost('vvslab.io', 'another-shop', env)).toBe('yes');
    expect(await shopOnHost(null, 'gold-cold', env)).toBe('no');
  });
});

describe('a failed shop lookup', () => {
  it('reuses the last published copy for ten minutes', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const state = database('shop-stale');
    expect((await getPublishedTenant('shop-stale', env)).ok).toBe(true);
    state.shops = false;
    vi.setSystemTime(Date.now() + 60_000);
    expect(await getPublishedTenant('shop-stale', env)).toMatchObject({ ok: true, tenant: { slug: 'shop-stale' } });
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect(await getPublishedTenant('shop-stale', env)).toEqual({ ok: false, reason: 'unavailable' });
  });
});

describe('the shop page while the database is down', () => {
  const visit = (url: string) => {
    vi.stubEnv('SUPABASE_URL', env.SUPABASE_URL);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', env.SUPABASE_SERVICE_ROLE_KEY);
    return shopPage(new Request(url));
  };

  it('answers 503 on a shop’s own domain, never VVS Lab’s landing page, and is not cached', async () => {
    const state = database('gold-down');
    state.hosts = false;
    const noHost = await visit('https://build.gold-down.com/api/shop-page?domain=1');
    expect(noHost.status).toBe(503);
    expect(noHost.headers.get('cache-control')).toBe('no-store');
    expect(await noHost.text()).not.toContain('id="root"');
    state.hosts = true;
    state.shops = false;
    const noShop = await visit('https://build.gold-down.com/api/shop-page?domain=1');
    expect(noShop.status).toBe(503);
    expect(noShop.headers.get('cache-control')).toBe('no-store');
  });

  it('keeps the /b/ page, which says to try again, but does not cache it', async () => {
    const state = database('gold-b-down');
    state.shops = false;
    const page = await visit('https://vvslab.io/api/shop-page?slug=gold-b-down');
    expect(page.status).toBe(200);
    expect(page.headers.get('cache-control')).toBe('no-store');
    expect(await page.text()).toContain('id="root"');
  });
});

describe('primaryDomainFor when the lookup fails', () => {
  it('keeps the last known domain, remembers the failure briefly, and never waits for long', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    let answer: () => Promise<Response> = async () => Response.json([{ domain: 'gold-primary-stale.com' }]);
    const fetch = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => answer());
    vi.stubGlobal('fetch', fetch);
    expect(await primaryDomainFor('gold-primary-stale', env)).toBe('gold-primary-stale.com');
    expect(fetch.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal);
    answer = async () => { throw new DOMException('timed out', 'TimeoutError'); };
    vi.setSystemTime(Date.now() + 61_000);
    expect(await primaryDomainFor('gold-primary-stale', env)).toBe('gold-primary-stale.com');
    expect(await primaryDomainFor('gold-primary-stale', env)).toBe('gold-primary-stale.com');
    expect(fetch).toHaveBeenCalledTimes(2);
    vi.setSystemTime(Date.now() + 10 * 60_000);
    expect(await primaryDomainFor('gold-primary-stale', env)).toBeNull();
  });
});

describe('checkDomain when Vercel does not answer', () => {
  const domainEnv = { VERCEL_DOMAINS_TOKEN: 't', VERCEL_PROJECT_ID: 'p' };
  const check = async (project: () => Response, config: () => Response) => {
    const updates: Record<string, unknown>[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => (String(input).includes('/config') ? config() : project())));
    const db = {
      select: async () => [{ id: 'd1', tenant_id: 't1', domain: 'build.gold.com', status: 'active', verification: [] }],
      update: async (_table: string, _where: unknown, row: Record<string, unknown>) => void updates.push(row),
    } as unknown as Db;
    return { result: await checkDomain(db, domainEnv, 't1'), updates };
  };
  const verified = () => Response.json({ name: 'build.gold.com', verified: true });
  const error = (status: number) => () => Response.json({ error: { code: 'x' } }, { status });

  it('leaves a live domain live', async () => {
    for (const [project, config] of [[verified, error(500)], [error(429), () => Response.json({ misconfigured: false })]] as const) {
      const { result, updates } = await check(project, config);
      expect(result.status).toBe(502);
      expect(updates).toEqual([]);
    }
  });

  it('still takes it down on a definite answer', async () => {
    const wrongDns = await check(verified, () => Response.json({ misconfigured: true }));
    expect(wrongDns.updates[0]).toMatchObject({ status: 'pending' });
    const noTxt = await check(error(400), () => Response.json({ misconfigured: false }));
    expect(noTxt.updates[0]).toMatchObject({ status: 'pending' });
    const gone = await check(error(404), () => Response.json({ misconfigured: false }));
    expect(gone.updates[0]).toMatchObject({ status: 'pending' });
  });
});
