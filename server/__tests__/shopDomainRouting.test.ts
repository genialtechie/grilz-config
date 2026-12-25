import { afterEach, describe, expect, it, vi } from 'vitest';
import { addDomain, dnsRecords, dnsValuesFrom } from '../domains';
import { hostMatchesShop } from '../shopHost';
import { primaryDomainFor } from '../primaryDomain';
import type { Db } from '../db';

// MAG-243: the domain decides the shop, a bare domain gets www too, DNS values come from Vercel, and a shop's
// forms can only name that shop from its own domain.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const tenantRow = (slug: string) => ({ tenants: { slug, status: 'live' } });

describe('hostMatchesShop: a shop’s forms name only that shop', () => {
  const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'key' };

  it('lets any shop be named on our own hosts', async () => {
    const fetch = vi.fn(async () => Response.json([]));
    vi.stubGlobal('fetch', fetch);
    expect(await hostMatchesShop('vvslab.io', 'luckey-the-jeweler', env)).toBe(true);
    expect(await hostMatchesShop('vvslab.magpollo.com', 'icebox', env)).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('lets a shop’s own domain name only that shop', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([tenantRow('gold-mouth-m243')])));
    expect(await hostMatchesShop('goldmouth-m243.com', 'gold-mouth-m243', env)).toBe(true);
    expect(await hostMatchesShop('goldmouth-m243.com', 'luckey-the-jeweler', env)).toBe(false);
  });

  it('fails closed without a host, or for a domain no shop owns', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
    expect(await hostMatchesShop(null, 'icebox', env)).toBe(false);
    expect(await hostMatchesShop('nobody-m243.com', 'icebox', env)).toBe(false);
  });
});

describe('primaryDomainFor: a shop’s main address', () => {
  it('is its active custom domain, or null', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ domain: 'primary-m243.com' }])));
    expect(await primaryDomainFor('primary-shop-m243', process.env)).toBe('primary-m243.com');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
    expect(await primaryDomainFor('no-domain-m243', process.env)).toBeNull();
    expect(await primaryDomainFor('bad slug!', process.env)).toBeNull();
  });
});

describe('dnsRecords: Vercel’s values and www on a bare domain', () => {
  it('a bare domain gets its A record and a www CNAME', () => {
    expect(dnsRecords('goldmouth.com').map((r) => [r.type, r.name])).toEqual([
      ['A', '@'],
      ['CNAME', 'www'],
    ]);
  });

  it('a subdomain gets only its CNAME', () => {
    expect(dnsRecords('build.goldmouth.com').map((r) => [r.type, r.name])).toEqual([['CNAME', 'build']]);
  });

  it('knows a bare domain under a two-part ending such as .co.uk', () => {
    expect(dnsRecords('goldmouth.co.uk').map((r) => [r.type, r.name])).toEqual([
      ['A', '@'],
      ['CNAME', 'www'],
    ]);
    const txt = [{ type: 'TXT', domain: '_vercel.goldmouth.co.uk', value: 'v' }];
    expect(dnsRecords('build.goldmouth.co.uk', txt).map((r) => [r.type, r.name])).toEqual([
      ['CNAME', 'build'],
      ['TXT', '_vercel'],
    ]);
    // A shop on a short .com name is not one of those endings.
    for (const domain of ['build.co.com', 'build.id.me', 'build.web.de']) expect(dnsRecords(domain).map((r) => r.name), domain).toEqual(['build']);
  });

  it('uses the values Vercel recommends for the project', () => {
    const values = dnsValuesFrom({ recommendedIPv4: [{ value: ['198.51.100.7'] }], recommendedCNAME: [{ value: 'edge.vercel-dns.test' }] });
    expect(dnsRecords('goldmouth.com', [], values)[0].value).toBe('198.51.100.7');
    expect(dnsRecords('build.goldmouth.com', [], values)[0].value).toBe('edge.vercel-dns.test');
  });

  it('falls back to the default values when Vercel gives none', () => {
    expect(dnsValuesFrom(undefined)).toEqual({ a: '76.76.21.21', cname: 'cname.vercel-dns.com' });
  });
});

describe('addDomain on a bare domain: www is added too, redirecting to the bare domain', () => {
  it('asks Vercel for www → bare with a 308', async () => {
    const calls: { url: string; method: string; body?: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (url.includes('/config')) return Response.json({ recommendedIPv4: [{ value: ['198.51.100.7'] }] });
        return Response.json({ name: 'x', verified: false, verification: [] });
      }),
    );
    const inserted: Record<string, unknown>[] = [];
    const db = {
      select: async () => [],
      insert: async (_table: string, row: Record<string, unknown>) => {
        inserted.push(row);
        return row;
      },
    } as unknown as Db;
    const env = { VERCEL_DOMAINS_TOKEN: 'token', VERCEL_PROJECT_ID: 'prj' };
    const result = await addDomain(db, env, 'tenant-1', 'user-1', 'goldmouth-m243.com');
    expect(result.status).toBe(200);
    const www = calls.find((c) => c.method === 'POST' && (c.body as { name?: string })?.name === 'www.goldmouth-m243.com');
    expect(www?.body).toEqual({ name: 'www.goldmouth-m243.com', redirect: 'goldmouth-m243.com', redirectStatusCode: 308 });
    expect((result.body as { records: { value: string }[] }).records[0].value).toBe('198.51.100.7');
  });
});
