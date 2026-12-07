import { afterEach, describe, expect, it, vi } from 'vitest';
import { dnsRecords, normaliseDomain, servesShop, shopMarker } from '../domains';
import { customDomainHead } from '../shopPage';
import { slugForHost, TENANT_ZERO } from '../tenants';
import { handleDashboard } from '../dashboard';
import { GET as shopPage } from '../../api/shop-page';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('custom domains', () => {
  it('normalises what owners type and refuses domains that are not theirs to claim', () => {
    expect(normaliseDomain(' https://Build.GoldMouth.com/ ')).toEqual({ ok: true, domain: 'build.goldmouth.com' });
    expect(normaliseDomain('goldmouth.com')).toEqual({ ok: true, domain: 'goldmouth.com' });
    for (const bad of ['vvslab.magpollo.com', 'evil.vercel.app', 'shop.supabase.co', 'www.goldmouth.com', 'not a domain', 'localhost', 'a.b']) {
      expect(normaliseDomain(bad).ok, bad).toBe(false);
    }
  });

  it('refuses vvslab.io and every subdomain of it, so no shop can claim our domain', () => {
    for (const bad of ['vvslab.io', 'www.vvslab.io', 'build.vvslab.io', 'VVSLAB.IO']) {
      expect(normaliseDomain(bad).ok, bad).toBe(false);
    }
    // A different domain that only ends the same way is still a shop's to use.
    expect(normaliseDomain('notvvslab.io')).toEqual({ ok: true, domain: 'notvvslab.io' });
  });

  it('gives a CNAME for subdomains, an A record for apex domains, plus any ownership TXT', () => {
    expect(dnsRecords('build.goldmouth.com')).toEqual([{ type: 'CNAME', name: 'build', value: 'cname.vercel-dns.com', why: expect.any(String) }]);
    expect(dnsRecords('goldmouth.com')[0]).toMatchObject({ type: 'A', name: '@', value: '76.76.21.21' });
    const records = dnsRecords('build.goldmouth.com', [{ type: 'TXT', domain: '_vercel.goldmouth.com', value: 'vc-domain-verify=abc' }]);
    expect(records[1]).toMatchObject({ type: 'TXT', name: '_vercel', value: 'vc-domain-verify=abc' });
  });

  it('marks the page with the shop and uses the domain as the canonical URL', () => {
    const html = '<html><head><title>VVS Lab</title><link rel="canonical" href="https://vvslab.magpollo.com/" /></head><body></body></html>';
    const out = customDomainHead(html, { ...TENANT_ZERO, slug: 'gold-mouth' }, 'https://build.goldmouth.com');
    expect(out).toContain('<meta name="vvs-shop" content="gold-mouth" />');
    expect(out).toContain('<link rel="canonical" href="https://build.goldmouth.com/" />');
  });

  it('looks up the shop for an active domain only', async () => {
    const fetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      expect(url).toContain('status=eq.active');
      return Response.json(url.includes('build.goldmouth.com') ? [{ tenants: { slug: 'gold-mouth', status: 'live' } }] : []);
    });
    vi.stubGlobal('fetch', fetch);
    const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' };
    expect(await slugForHost('Build.GoldMouth.com:443', env)).toBe('gold-mouth');
    expect(await slugForHost('nobody.example.com', env)).toBeNull();
  });

  it('serves the shop at "/" on its domain, and the plain app on unknown hosts', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'k');
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.endsWith('/index.html')) return new Response('<html><head><title>VVS Lab</title></head><body></body></html>');
      if (url.includes('tenant_domains')) return Response.json(url.includes('build.shop-a.com') ? [{ tenants: { slug: 'vvslab', status: 'live' } }] : []);
      return new Response('unexpected', { status: 500 });
    }));
    const hit = await shopPage(new Request('https://build.shop-a.com/api/shop-page?domain=1', { headers: { host: 'build.shop-a.com' } }));
    expect(await hit.text()).toContain('name="vvs-shop" content="vvslab"');
    const miss = await shopPage(new Request('https://preview-123.vercel.app/api/shop-page?domain=1'));
    expect(await miss.text()).not.toContain('vvs-shop');
  });
});

describe('shop page on a preview deployment', () => {
  const visit = async (environment: string) => {
    vi.stubEnv('VERCEL_ENV', environment);
    const sent: (string | null)[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith('/index.html')) sent.push(new Headers(init?.headers).get('cookie'));
      return new Response('<html><head><title>VVS Lab</title></head><body></body></html>');
    }));
    await shopPage(new Request('https://preview-123.vercel.app/api/shop-page?slug=vvslab', { headers: { cookie: '_vercel_jwt=abc' } }));
    return sent;
  };

  it('fetches the app page with the visitor\'s session, since previews sit behind sign-in', async () => {
    expect(await visit('preview')).toEqual(['_vercel_jwt=abc']);
  });

  it('sends no cookies in production', async () => {
    expect(await visit('production')).toEqual([null]);
  });
});

describe('domain actions', () => {
  const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', VERCEL_DOMAINS_TOKEN: 't', VERCEL_PROJECT_ID: 'p' };
  const tenantId = '11111111-1111-1111-1111-111111111111';
  const stub = (role: 'owner' | 'staff' | null, vercel: (url: string, init?: RequestInit) => Response = () => new Response('no', { status: 500 })) => {
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      calls.push(`${init?.method ?? 'GET'} ${url}`);
      if (url.endsWith('/auth/v1/user')) return Response.json({ id: 'u1' });
      if (url.includes('/rest/v1/platform_admins')) return new Response(null, { status: 200, headers: { 'content-range': '*/0' } });
      if (url.includes('/rest/v1/members')) return Response.json(role ? [{ role }] : []);
            if (url.includes('/rest/v1/tenant_domains') && (init?.method ?? 'GET') === 'GET') return Response.json([]);
      if (url.includes('/rest/v1/tenant_domains') && init?.method === 'POST') return Response.json([{}]);
      if (url.startsWith('https://api.vercel.com')) return vercel(url, init);
      return new Response('unexpected', { status: 500 });
    }));
    return calls;
  };

  it('staff can read but not connect a domain; outsiders get 404', async () => {
    stub('staff');
    expect((await handleDashboard('domain_add', { tenantId, domain: 'build.shop.com' }, 'tok', env)).status).toBe(403);
    stub(null);
    expect((await handleDashboard('domain', { tenantId }, 'tok', env)).status).toBe(404);
  });

  it('an owner connects a domain: added to the Vercel project, saved as pending, DNS returned', async () => {
    const calls = stub('owner', () => Response.json({ name: 'build.shop.com', verified: true, verification: [] }));
    const result = await handleDashboard('domain_add', { tenantId, domain: 'Build.Shop.com' }, 'tok', env);
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({ domain: 'build.shop.com', status: 'pending', records: [{ type: 'CNAME', name: 'build' }] });
    expect(calls.some((call) => call.startsWith('POST https://api.vercel.com/v10/projects/p/domains'))).toBe(true);
  });

  it('says so when the domain belongs to another Vercel site', async () => {
    stub('owner', () => Response.json({ error: { code: 'domain_already_in_use' } }, { status: 409 }));
    const result = await handleDashboard('domain_add', { tenantId, domain: 'build.shop.com' }, 'tok', env);
    expect(result.status).toBe(409);
  });
});

describe('checking a custom domain shows the shop (MAG-198)', () => {
  const page = (html: string, init?: ResponseInit) => vi.fn(async () => new Response(html, init));

  it('says yes only when the page carries this shop\'s marker', async () => {
    const out = customDomainHead('<html><head></head><body></body></html>', { ...TENANT_ZERO, slug: 'video-demo-shop' }, 'https://build.genialtechie.site');
    expect(out).toContain(shopMarker('video-demo-shop'));
    const fetch = page(out);
    vi.stubGlobal('fetch', fetch);
    expect(await servesShop('build.genialtechie.site', 'video-demo-shop')).toBe(true);
    // Fresh from the domain itself, not a cached copy, and not following redirects.
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toMatch(/^https:\/\/build\.genialtechie\.site\/\?vvs_check=\d+$/);
    expect(init.redirect).toBe('manual');
    expect(await servesShop('build.genialtechie.site', 'another-shop')).toBe(false);
  });

  it('says no for the landing page, a redirect, an error or no answer', async () => {
    vi.stubGlobal('fetch', page('<html><head><title>VVS Lab</title></head></html>'));
    expect(await servesShop('build.genialtechie.site', 'video-demo-shop')).toBe(false);
    vi.stubGlobal('fetch', page('', { status: 301, headers: { location: 'https://vvslab.magpollo.com/b/video-demo-shop' } }));
    expect(await servesShop('build.genialtechie.site', 'video-demo-shop')).toBe(false);
    vi.stubGlobal('fetch', page('<meta name="vvs-shop" content="video-demo-shop" />', { status: 500 }));
    expect(await servesShop('build.genialtechie.site', 'video-demo-shop')).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('fetch failed'); }));
    expect(await servesShop('build.genialtechie.site', 'video-demo-shop')).toBe(false);
  });
});
