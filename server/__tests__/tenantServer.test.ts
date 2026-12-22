import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shopHead } from '../shopPage';
import { handleTenant } from '../tenantApi';
import { TENANT_ZERO, forgetTenant, getPublishedTenant, isValidSlug, publicTenant, tenantCacheTag, type PublishedTenant } from '../tenants';
import { VVSLAB_CONFIG } from '../../src/lib/tenant/vvslab';
import { contrast, usableAccent } from '../../src/lib/tenant/theme';

const purge = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('@vercel/functions', () => ({ dangerouslyDeleteByTag: purge }));

const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service' };

const shopConfig = () => {
  const config = structuredClone(VVSLAB_CONFIG);
  config.brand = { name: 'Ice "Box" & Co', accent: '#1E5AA8', fontPair: 'serif-classic', poweredBy: true, logo: '/shops/icebox.png' };
  config.leads = { email: ['owner@icebox.test'], sms: ['+15555550100'] };
  return config;
};

const row = (slug: string, config: unknown, extra: Record<string, unknown> = {}) => ({
  id: `id-${slug}`, slug, name: slug, status: 'live', kind: 'shop', published_version: 2,
  tenant_configs: [{ version: 2, config }], ...extra,
});

const mockFetch = (impl: () => Promise<Response>) => vi.stubGlobal('fetch', vi.fn(impl));
/** Shop lookups only (each also asks whether the shop has a promo code). */
const lookups = (fetch: ReturnType<typeof vi.fn>) => fetch.mock.calls.filter(([url]) => String(url).includes('/rest/v1/tenants?')).length;
afterEach(() => vi.unstubAllGlobals());

describe('tenant lookup', () => {
  it('serves the bundled demo when no database is configured', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await getPublishedTenant('vvslab', {})).toEqual({ ok: true, tenant: TENANT_ZERO });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('serves the demo published config from the database, not the bundle', async () => {
    const demoConfig = { ...structuredClone(VVSLAB_CONFIG), catalog: { ...VVSLAB_CONFIG.catalog, pvd: true } };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => (String(input).includes('/rest/v1/tenants?') ? Response.json([row('vvslab', demoConfig, { kind: 'demo' })]) : Response.json([]))));
    const lookup = await getPublishedTenant('vvslab', env);
    expect(lookup.ok && lookup.tenant.version).toBe(2);
    expect(lookup.ok && lookup.tenant.kind).toBe('demo');
    expect(lookup.ok && lookup.tenant.id).toBe('id-vvslab');
    expect(lookup.ok && lookup.tenant.config.catalog.pvd).toBe(true);
    expect(lookup).not.toEqual({ ok: true, tenant: TENANT_ZERO });
    await forgetTenant('vvslab');
  });

  it('forces kind demo for the demo slug whatever the row says', async () => {
    const demoConfig = { ...structuredClone(VVSLAB_CONFIG), catalog: { ...VVSLAB_CONFIG.catalog, pvd: true } };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => (String(input).includes('/rest/v1/tenants?') ? Response.json([row('vvslab', demoConfig, { kind: 'shop' })]) : Response.json([]))));
    const lookup = await getPublishedTenant('vvslab', env);
    expect(lookup.ok && lookup.tenant.kind).toBe('demo');
    expect(lookup.ok && lookup.tenant.version).toBe(2);
    expect(lookup.ok && lookup.tenant.config.catalog.pvd).toBe(true);
    await forgetTenant('vvslab');
  });

  it('falls back to the bundled demo when the database lookup fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch(async () => new Response('down', { status: 500 }));
    expect(await getPublishedTenant('vvslab', env)).toEqual({ ok: true, tenant: TENANT_ZERO });
    await forgetTenant('vvslab');
  });

  it('falls back to the bundled demo when the database throws', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch(async () => { throw new Error('network down'); });
    expect(await getPublishedTenant('vvslab', env)).toEqual({ ok: true, tenant: TENANT_ZERO });
    await forgetTenant('vvslab');
  });

  it('falls back to the bundled demo when the database has no published config', async () => {
    mockFetch(async () => Response.json([]));
    expect(await getPublishedTenant('vvslab', env)).toEqual({ ok: true, tenant: TENANT_ZERO });
    await forgetTenant('vvslab');
  });

  it('falls back to the bundled demo when the published version has no config', async () => {
    const demoConfig = { ...structuredClone(VVSLAB_CONFIG), catalog: { ...VVSLAB_CONFIG.catalog, pvd: true } };
    mockFetch(async () => Response.json([row('vvslab', demoConfig, { kind: 'demo', published_version: 3 })]));
    expect(await getPublishedTenant('vvslab', env)).toEqual({ ok: true, tenant: TENANT_ZERO });
    await forgetTenant('vvslab');
  });

  it('falls back to the bundled demo when the published config is invalid', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    // A catalog item with no price fails validation (parseTenantConfig rejects it).
    const demoConfig = structuredClone(VVSLAB_CONFIG);
    delete (demoConfig.pricing.stylePerTooth as Record<string, unknown>).solid;
    mockFetch(async () => Response.json([row('vvslab', demoConfig, { kind: 'demo' })]));
    expect(await getPublishedTenant('vvslab', env)).toEqual({ ok: true, tenant: TENANT_ZERO });
    await forgetTenant('vvslab');
  });

  it('defaults a demo row without builderVersion to the v2 builder', async () => {
    // A demo row written before MAG-212 has no builderVersion; the schema
    // would default it to v1, silently downgrading the demo to the old builder.
    const demoConfig = structuredClone(VVSLAB_CONFIG);
    delete (demoConfig as { builderVersion?: unknown }).builderVersion;
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => (String(input).includes('/rest/v1/tenants?') ? Response.json([row('vvslab', demoConfig, { kind: 'demo' })]) : Response.json([]))));
    const lookup = await getPublishedTenant('vvslab', env);
    expect(lookup.ok && lookup.tenant.version).toBe(2);
    expect(lookup.ok && lookup.tenant.config.builderVersion).toBe('v2');
    await forgetTenant('vvslab');
  });

  it('respects an explicit v1 builderVersion on the demo row', async () => {
    const demoConfig = { ...structuredClone(VVSLAB_CONFIG), builderVersion: 'v1' as const };
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => (String(input).includes('/rest/v1/tenants?') ? Response.json([row('vvslab', demoConfig, { kind: 'demo' })]) : Response.json([]))));
    const lookup = await getPublishedTenant('vvslab', env);
    expect(lookup.ok && lookup.tenant.version).toBe(2);
    expect(lookup.ok && lookup.tenant.config.builderVersion).toBe('v1');
    await forgetTenant('vvslab');
  });

  it('never pauses the demo on a trial end', async () => {
    const demoConfig = { ...structuredClone(VVSLAB_CONFIG), catalog: { ...VVSLAB_CONFIG.catalog, pvd: true } };
    const expired = new Date(Date.now() - 864e5).toISOString();
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => (String(input).includes('/rest/v1/tenants?') ? Response.json([row('vvslab', demoConfig, { kind: 'demo', plan: 'trial', trial_ends_at: expired })]) : Response.json([]))));
    const lookup = await getPublishedTenant('vvslab', env);
    expect(lookup.ok && lookup.tenant.status).toBe('live');
    await forgetTenant('vvslab');
  });

  it('publishing the demo purges its cache so the new config shows up', async () => {
    const demoConfig = { ...structuredClone(VVSLAB_CONFIG), catalog: { ...VVSLAB_CONFIG.catalog, pvd: true } };
    const fetch = vi.fn(async (input: string | URL | Request) => (String(input).includes('/rest/v1/tenants?') ? Response.json([row('vvslab', demoConfig, { kind: 'demo' })]) : Response.json([])));
    vi.stubGlobal('fetch', fetch);
    await getPublishedTenant('vvslab', env);
    purge.mockClear();
    await forgetTenant('vvslab');
    expect(purge).toHaveBeenCalledTimes(1);
    expect(purge).toHaveBeenCalledWith(tenantCacheTag('vvslab'));
    await getPublishedTenant('vvslab', env);
    expect(lookups(fetch)).toBe(2);
    await forgetTenant('vvslab');
  });

  it('rejects malformed slugs before querying', async () => {
    for (const slug of ['', '-x', 'x-', 'UPPER', 'a/b', 'a'.repeat(41), "x';drop"]) expect(isValidSlug(slug)).toBe(false);
    expect((await getPublishedTenant('../etc', env))).toEqual({ ok: false, reason: 'invalid_slug' });
  });

  it('is unavailable without database credentials', async () => {
    expect(await getPublishedTenant('no-creds-shop', {})).toEqual({ ok: false, reason: 'unavailable' });
  });

  it('loads and validates a published config', async () => {
    mockFetch(async () => Response.json([row('lookup-ok', shopConfig())]));
    const lookup = await getPublishedTenant('lookup-ok', env);
    expect(lookup.ok && lookup.tenant.config.brand.name).toBe('Ice "Box" & Co');
    expect(lookup.ok && lookup.tenant.version).toBe(2);
  });

  it('treats an invalid stored config as not found', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch(async () => Response.json([row('lookup-bad', { brand: {} })]));
    expect(await getPublishedTenant('lookup-bad', env)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('ignores configs other than the published version', async () => {
    mockFetch(async () => Response.json([row('lookup-draft', shopConfig(), { published_version: 3 })]));
    expect(await getPublishedTenant('lookup-draft', env)).toEqual({ ok: false, reason: 'not_found' });
  });

  it('reports database errors as unavailable and does not cache them', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mockFetch(async () => new Response('down', { status: 500 }));
    expect(await getPublishedTenant('lookup-flaky', env)).toEqual({ ok: false, reason: 'unavailable' });
    mockFetch(async () => Response.json([row('lookup-flaky', shopConfig())]));
    expect((await getPublishedTenant('lookup-flaky', env)).ok).toBe(true);
  });

  it('caches live shops only, so a paused shop that pays shows up on the next request', async () => {
    const paused = vi.fn(async () => Response.json([row('lookup-paused', shopConfig(), { status: 'paused' })]));
    vi.stubGlobal('fetch', paused);
    expect(await getPublishedTenant('lookup-paused', env)).toMatchObject({ ok: true, tenant: { status: 'paused' } });
    const live = vi.fn(async () => Response.json([row('lookup-paused', shopConfig())]));
    vi.stubGlobal('fetch', live);
    expect(await getPublishedTenant('lookup-paused', env)).toMatchObject({ ok: true, tenant: { status: 'live' } });
    await getPublishedTenant('lookup-paused', env);
    expect(lookups(live)).toBe(1); // live is cached
  });

  it('forgets a shop in memory and purges its edge cache tag', async () => {
    const first = vi.fn(async () => Response.json([row('lookup-forget', shopConfig())]));
    vi.stubGlobal('fetch', first);
    await getPublishedTenant('lookup-forget', env);
    await forgetTenant('lookup-forget');
    expect(purge).toHaveBeenCalledWith(tenantCacheTag('lookup-forget'));
    await getPublishedTenant('lookup-forget', env);
    expect(lookups(first)).toBe(2);
  });

  it('says whether the shop has a promo code customers can use, never which', async () => {
    const withCode = (answer: () => Response) => vi.fn(async (url: string | URL | Request) => (String(url).includes('/rest/v1/promo_codes?') ? answer() : Response.json([row('lookup-promo', shopConfig())])));
    vi.stubGlobal('fetch', withCode(() => Response.json([{ id: 'p1' }])));
    const lookup = await getPublishedTenant('lookup-promo', env);
    expect(lookup.ok && lookup.tenant.promos).toBe(true);
    expect(lookup.ok && JSON.stringify(publicTenant(lookup.tenant))).not.toContain('p1');
    await forgetTenant('lookup-promo');
    // A failed check hides the code field; the builder still loads.
    vi.stubGlobal('fetch', withCode(() => new Response('nope', { status: 500 })));
    const failed = await getPublishedTenant('lookup-promo', env);
    expect(failed.ok && failed.tenant.promos).toBe(false);
    await forgetTenant('lookup-promo');
  });
});

describe('GET /api/tenant/:slug', () => {
  it('returns the public config with lead routes removed', async () => {
    mockFetch(async () => Response.json([row('api-ok', shopConfig())]));
    const result = await handleTenant('API-OK', env);
    expect(result.status).toBe(200);
    expect(result.headers['Cache-Control']).toContain('s-maxage=30');
    // embed.js reads it from shops' own websites.
    expect(result.headers['Access-Control-Allow-Origin']).toBe('*');
    const body = JSON.stringify(result.body);
    expect(body).not.toContain('owner@icebox.test');
    expect(body).not.toContain('+15555550100');
    expect(body).not.toContain('id-api-ok');
  });

  it('maps lookups to 404 and 503', async () => {
    mockFetch(async () => Response.json([]));
    expect((await handleTenant('api-missing', env)).status).toBe(404);
    expect((await handleTenant('api-down', {})).status).toBe(503);
    expect((await handleTenant('api-down', {})).headers['Cache-Control']).toBe('no-store');
  });

  it('publicTenant never exposes internal ids', () => {
    const view = publicTenant({ ...TENANT_ZERO, id: 'secret-id' });
    expect(JSON.stringify(view)).not.toContain('secret-id');
  });
});

describe('shop link previews', () => {
  const html = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const tenant: PublishedTenant = { ...TENANT_ZERO, id: 'x', slug: 'icebox', kind: 'shop', config: shopConfig() };
  const out = shopHead(html, tenant, 'https://vvslab.magpollo.com');

  it('uses the shop name and url, with its dynamic OG card as the share image', () => {
    expect(out).toContain('<title>Design your custom grillz · Ice &quot;Box&quot; &amp; Co</title>');
    expect(out).toContain('<meta property="og:url" content="https://vvslab.magpollo.com/b/icebox" />');
    expect(out).toContain('<meta property="og:image" content="https://vvslab.magpollo.com/og/shop/icebox.jpg?v=3.0" />');
    expect(out).toContain('<meta property="og:image:type" content="image/jpeg" />');
    expect(out).toContain('<meta property="og:image:width" content="1200" />');
    expect(out).toContain('<meta property="og:image:height" content="630" />');
    expect(out).toContain('<meta name="twitter:image" content="https://vvslab.magpollo.com/og/shop/icebox.jpg?v=3.0" />');
    expect(out).toContain('<link rel="canonical" href="https://vvslab.magpollo.com/b/icebox" />');
    // The logo itself is still preloaded for the page header.
    expect(out).toContain('<link rel="preload" as="image" href="https://vvslab.magpollo.com/shops/icebox.png" fetchpriority="high" />');
  });

  it('replaces tags rather than duplicating them', () => {
    for (const tag of ['<title>', 'property="og:title"', 'property="og:image"', 'name="description"', 'name="twitter:title"']) {
      expect(out.split(tag).length - 1, tag).toBe(1);
    }
    expect(out).not.toContain('VVS Lab');
  });

  it('carries the public config for the builder, without lead routes', () => {
    const withLeads = { ...tenant, config: { ...tenant.config, leads: { email: ['owner@icebox.test'], sms: [] } } };
    const page = shopHead(html, withLeads, 'https://vvslab.magpollo.com');
    const inline = page.match(/<script id="vvs-tenant" type="application\/json">(.*)<\/script>/)?.[1];
    expect(inline).toBeTruthy();
    const body = JSON.parse(inline!);
    expect(body).toMatchObject({ slug: 'icebox', kind: 'shop', status: 'live', version: tenant.version });
    expect(body.config.brand.name).toBe(tenant.config.brand.name);
    expect(page).not.toContain('owner@icebox.test');
    expect(page).not.toContain('"id":"x"');
  });

  it('preloads the still the builder opens on: the empty holder for the new builder, the default set for the old', () => {
    const v1Zero = { ...TENANT_ZERO, config: { ...TENANT_ZERO.config, builderVersion: 'v1' as const } };
    const v2Zero = { ...TENANT_ZERO, config: { ...TENANT_ZERO.config, builderVersion: 'v2' as const } };
    expect(shopHead(html, v1Zero, 'https://o.test')).toContain('<link rel="preload" as="image" href="/assets/posters/set-yellow.webp" fetchpriority="high" />');
    const v2Page = shopHead(html, v2Zero, 'https://o.test');
    expect(v2Page).toContain('<link rel="preload" as="image" href="/assets/posters/holder.webp" fetchpriority="high" />');
    expect(v2Page).not.toContain('/assets/posters/set-');
    const silverOnly = { ...v1Zero, config: { ...v1Zero.config, catalog: { ...v1Zero.config.catalog, metals: ['silver' as const] } } };
    expect(shopHead(html, silverOnly, 'https://o.test')).toContain('href="/assets/posters/set-silver.webp"');
    // An old-builder shop that opens on iced teeth has no still: the model loads as before.
    const icedOnly = { ...v1Zero, config: { ...v1Zero.config, catalog: { ...v1Zero.config.catalog, types: ['iced' as const] } } };
    expect(shopHead(html, icedOnly, 'https://o.test')).not.toContain('/assets/posters/');
    // The page says which builder it opens, even where there is no still to preload (the loading frame reads it).
    expect(shopHead(html, icedOnly, 'https://o.test')).toContain('<meta name="vvs-builder" content="v1" />');
    expect(v2Page).toContain('<meta name="vvs-builder" content="v2" />');
    // The new builder's holder is in the page's HTML, inside the root; the old builder's is not.
    expect(v2Page).toMatch(/<div id="root"><main[^>]*><img src="\/assets\/posters\/holder\.webp" alt="" aria-hidden="true" fetchpriority="high"/);
    const v1Html = shopHead(html, v1Zero, 'https://o.test');
    expect(v1Html).not.toContain('Loading the builder');
    // Both carry the shop's own text for crawlers, beside the holder and never instead of it.
    for (const page of [v2Page, v1Html]) expect(page.match(/<h1>Design your custom grillz with /g)).toHaveLength(1);
    expect(shopHead(html, v1Zero, 'https://o.test')).not.toContain('<img');
  });

  it('keeps shop text inside the inline config from closing its script tag', () => {
    const evil = { ...tenant, config: { ...tenant.config, brand: { ...tenant.config.brand, name: '</script><script>alert(1)</script> $& $1' } } };
    const page = shopHead(html, evil, 'https://o.test');
    expect(page).not.toContain('<script>alert(1)');
    // Shop head drops the home JSON-LD and adds the tenant config: same count.
    expect(page.split('</script>').length).toBe(html.split('</script>').length);
    const inline = page.match(/<script id="vvs-tenant" type="application\/json">(.*)<\/script>/)?.[1];
    expect(JSON.parse(inline!).config.brand.name).toBe('</script><script>alert(1)</script> $& $1');
  });

  it('escapes brand text so it cannot break out of the tag', () => {
    const evil = { ...tenant, config: { ...tenant.config, brand: { ...tenant.config.brand, name: '"><script>x</script>' } } };
    expect(shopHead(html, evil, 'https://o.test')).not.toContain('<script>x');
  });
});

describe('brand accent', () => {
  it('darkens pale accents until they read on the page', () => {
    for (const accent of ['#FFE066', '#F5F5F5', '#00FFAA', '#1E5AA8', '#CE4257']) {
      expect(contrast(usableAccent(accent), '#faf8f5')).toBeGreaterThanOrEqual(3);
    }
    expect(usableAccent('#1E5AA8').toLowerCase()).toBe('#1e5aa8');
  });
});
