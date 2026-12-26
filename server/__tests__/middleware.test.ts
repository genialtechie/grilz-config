import { afterEach, describe, expect, it, vi } from 'vitest';
import middleware, { config, customDomainRoute, isPlatformHost } from '../../middleware';

// Custom domains (MAG-198, MAG-243): on a shop's domain the domain decides the shop on every path; our own hosts
// keep the landing page, and /b/<slug> there goes to the shop's domain when it has one.

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const call = (url: string) => middleware(new Request(url, { headers: { host: new URL(url).host } }));
// The rewrite target, a redirect's location, or 'next'.
const outcome = async (url: string) => {
  const response = await call(url);
  const rewrite = response.headers.get('x-middleware-rewrite');
  if (rewrite) return { rewrite: new URL(rewrite) };
  const location = response.headers.get('location');
  if (location) return { status: response.status, location };
  return 'next';
};

describe('routing: the matcher', () => {
  const matches = (path: string) => new RegExp(`^${config.matcher[0]}$`).test(path);
  it('runs on pages, shop pages and VVS Lab pages, and skips the API, built assets and files', () => {
    for (const path of ['/', '/design', '/b/gold-mouth', '/signup', '/dashboard/x']) expect(matches(path), path).toBe(true);
    for (const path of ['/api/leads', '/assets/vvs/a.webp', '/shops/icebox.png', '/embed.js', '/logo.png', '/assets/index.js']) expect(matches(path), path).toBe(false);
  });
});

describe('routing: a shop’s own domain', () => {
  it('serves the shop at "/", keeping the query', async () => {
    const to = await outcome('https://build.genialtechie.site/?design=abc&utm_source=ig');
    if (typeof to === 'string' || 'status' in to) throw new Error('not rewritten');
    expect(to.rewrite.pathname).toBe('/api/shop-page');
    expect(Object.fromEntries(to.rewrite.searchParams)).toEqual({ design: 'abc', utm_source: 'ig', domain: '1', host: 'build.genialtechie.site' });
  });

  it('strips OG plumbing params from visitor queries so a page cannot become a card', async () => {
    const to = await outcome('https://build.genialtechie.site/?__og=shop&__slug=vault-nine&domain=0&host=evil.example&utm_source=ig');
    if (typeof to === 'string' || 'status' in to) throw new Error('not rewritten');
    expect(Object.fromEntries(to.rewrite.searchParams)).toEqual({
      utm_source: 'ig',
      domain: '1',
      host: 'build.genialtechie.site',
    });
  });

  it('serves the shop at any other page, not the VVS Lab app', async () => {
    const to = await outcome('https://goldmouth.com/design');
    if (typeof to === 'string' || 'status' in to) throw new Error('not rewritten');
    expect(to.rewrite.pathname).toBe('/api/shop-page');
    expect(to.rewrite.searchParams.get('host')).toBe('goldmouth.com');
  });

  it('never renders another shop’s page: /b/<slug> goes to the domain’s root', async () => {
    expect(await outcome('https://goldmouth.com/b/vault-nine?x=1')).toEqual({ status: 308, location: '/?x=1' });
    expect(await outcome('https://goldmouth.com/b/goldmouth')).toEqual({ status: 308, location: '/' });
  });

  it('sends VVS Lab’s own pages to the same path on vvslab.io', async () => {
    for (const path of ['/signup', '/admin', '/admin/shops', '/dashboard/welcome', '/claim/abc', '/login', '/privacy', '/terms', '/configurator']) {
      expect(await outcome(`https://goldmouth.com${path}?x=1`), path).toEqual({ status: 308, location: `https://vvslab.io${path}?x=1` });
    }
  });

  it('leaves the API alone, so the shop’s forms still post', () => {
    // The matcher skips /api/*; the handler itself also never rewrites it.
    const response = customDomainRoute(new URL('https://goldmouth.com/api/leads'), 'goldmouth.com');
    expect(response.headers.get('x-middleware-rewrite')).toContain('/api/shop-page');
  });
});

describe('routing: our own hosts', () => {
  it('keeps the landing page on our own hosts and previews', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
    for (const host of ['vvslab.magpollo.com', 'vvslab.io', 'www.vvslab.io', 'commerce.magpollo.com', 'magpollo.com', 'grilz-config.vercel.app', 'localhost:5173', '127.0.0.1:4173']) {
      expect(isPlatformHost(host), host).toBe(true);
      expect(await outcome(`http://${host}/`), host).toBe('next');
    }
    for (const host of ['build.genialtechie.site', 'magpollo.com.evil.site', 'notmagpollo.com', 'vercel.app.shop.com', 'vvslab.io.evil.site', 'notvvslab.io']) expect(isPlatformHost(host), host).toBe(false);
  });

  it('sends /b/<slug> on vvslab.io to the shop’s active domain, keeping the query', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ domain: 'goldmouth.com' }])));
    expect(await outcome('https://vvslab.io/b/gold-primary?utm_source=ig')).toEqual({ status: 308, location: 'https://goldmouth.com/?utm_source=ig' });
  });

  it('keeps /b/<slug> on vvslab.io when the shop has no active domain, and for embeds', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([])));
    expect(await outcome('https://vvslab.io/b/no-domain-shop')).toBe('next');
    expect(await outcome('https://vvslab.io/b/gold-embed?embed=1')).toBe('next');
  });

  it('keeps a draft preview on vvslab.io, where the shop member is signed in, even with an active domain', async () => {
    vi.stubEnv('SUPABASE_URL', 'https://db.test');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'key');
    vi.stubGlobal('fetch', vi.fn(async () => Response.json([{ domain: 'goldmouth.com' }])));
    expect(await outcome('https://vvslab.io/b/gold-draft?preview=4')).toBe('next');
    expect(await outcome('https://vvslab.io/b/gold-draft')).toEqual({ status: 308, location: 'https://goldmouth.com/' });
  });
});
