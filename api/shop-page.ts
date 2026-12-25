import { addCacheTag } from '@vercel/functions';
import {
  isSeoRoute,
  llmsTxt,
  robotsTxt,
  seoHead,
  SITE_ORIGIN,
  sitemapShops,
  sitemapXml,
  STATIC_SITEMAP,
  type SitemapShopRow,
} from '../server/seo.js';
import { configuratorPage, customDomainHead, shopHead } from '../server/shopPage.js';
import { getPublishedTenant, lookupHost, slugForHost, tenantCacheTag } from '../server/tenants.js';
import { isPlatformHost } from '../src/lib/platformHost.js';
import { trialExpired } from '../src/lib/trial.js';

// One function serves every server-rewritten page (the plan's function limit
// is why these share): /b/<slug> shop pages, "/" on a shop's custom domain
// (middleware sends it here with ?domain=1), VVS Lab's own public routes
// (?route=configurator|signup|privacy|terms, rewritten in vercel.json), and
// /sitemap.xml, /robots.txt, /llms.txt (?route=sitemap|robots|llms), and the
// dynamic OG cards /og/shop/<slug>.jpg (legacy .png too) and the
// backward-compatible /og/configurator.png static card
// (?__og=shop|shop-png|configurator, server/ogImage.ts).
// It serves the app's index.html with the right head and crawlable summary;
// the client then renders the page. An unknown shop answers a real 404.

const text = (body: string, contentType: string, cache = 'public, s-maxage=3600, stale-while-revalidate=86400') =>
  new Response(body, { headers: { 'Content-Type': contentType, 'Cache-Control': cache } });

/** Live shops for the sitemap; any database trouble means static routes only. */
async function sitemapEntries(): Promise<{ xml: string; degraded: boolean }> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return { xml: sitemapXml(STATIC_SITEMAP), degraded: true };
  const base = url.replace(/\/$/, '');
  const headers = { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' };
  try {
    const shopsQuery = new URLSearchParams({
      status: 'eq.live',
      kind: 'eq.shop',
      select:
        'slug,status,kind,plan,trial_ends_at,billing_status,published_version,tenant_configs!tenant_configs_tenant_id_fkey(version,published_at,status)',
      'tenant_configs.status': 'eq.published',
    });
    const domainsQuery = new URLSearchParams({ status: 'eq.active', select: 'tenants!inner(slug)' });
    const [shopsResponse, domainsResponse] = await Promise.all([
      fetch(`${base}/rest/v1/tenants?${shopsQuery}`, { headers }),
      fetch(`${base}/rest/v1/tenant_domains?${domainsQuery}`, { headers }),
    ]);
    // Either query failing degrades to static-only: without the domain list we
    // could list /b/<slug> URLs that 308 to a shop's custom domain.
    if (!shopsResponse.ok || !domainsResponse.ok) return { xml: sitemapXml(STATIC_SITEMAP), degraded: true };
    const rows = (await shopsResponse.json()) as SitemapShopRow[];
    const customDomainSlugs = new Set<string>();
    for (const row of (await domainsResponse.json()) as { tenants: { slug: string } | null }[]) {
      if (row.tenants?.slug) customDomainSlugs.add(row.tenants.slug);
    }
    // Only shops with a published config matching their published version are
    // real pages; getPublishedTenant 404s the rest.
    const published = rows.filter((row) => row.tenant_configs?.some((config) => config.version === row.published_version));
    return { xml: sitemapXml([...STATIC_SITEMAP, ...sitemapShops(published, customDomainSlugs, (row) => trialExpired(row))]), degraded: false };
  } catch {
    return { xml: sitemapXml(STATIC_SITEMAP), degraded: true };
  }
}

/** The page is purged with the shop's other cached answers when it publishes or its billing changes. */
async function tagPage(slug: string) {
  try {
    await addCacheTag(tenantCacheTag(slug));
  } catch {
    // Outside Vercel (tests, local): no edge cache to tag.
  }
}

/** A shop's own domain while the database is down: the app's page would open as VVS Lab's landing page there. */
const unavailable = () => new Response('Unavailable', { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '30' } });

export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const host = request.headers.get('x-forwarded-host') ?? url.host;
  const origin = `${url.protocol}//${host}`;
  // ?route= is our rewrite plumbing, never a visitor parameter: a shop URL
  // carrying it (?route=configurator shared by accident) stays a shop page.
  const route =
    url.searchParams.has('slug') || url.searchParams.has('domain') ? null : url.searchParams.get('route');
  // The OG cards use their own plumbing names (?__og=, ?__slug=) so visitor
  // parameters cannot collide with them, and every page rewrite pins
  // __og= (empty): a visitor adding ?__og=shop to a shop or configurator
  // URL produces a duplicate __og, which is not honoured — the page serves
  // as itself instead of being hijacked into a card. The custom-domain
  // middleware strips __og/__slug from visitor queries, and a domain=1
  // page request is never a card. Only the /og/*.png rewrites (or a direct
  // plumbing-shaped call for the same public card) reach the renderer.
  const ogValues = url.searchParams.getAll('__og');
  const ogSlugValues = url.searchParams.getAll('__slug');
  const ogRoute =
    ogValues.length === 1 && !url.searchParams.has('domain')
      ? (ogValues[0] === 'shop' || ogValues[0] === 'shop-png') && ogSlugValues.length === 1
        ? ('og-shop' as const)
        : ogValues[0] === 'configurator' && ogSlugValues.length === 0
          ? ('og-configurator' as const)
          : null
      : null;
  // The legacy .png shop route serves the same card transcoded to PNG.
  const ogFormat = ogValues[0] === 'shop-png' ? ('png' as const) : ('jpeg' as const);

  if (route === 'robots') {
    // A shop's own domain points at its own sitemap, not vvslab.io's.
    const sitemapUrl = isPlatformHost(host) ? `${SITE_ORIGIN}/sitemap.xml` : `${origin}/sitemap.xml`;
    return text(robotsTxt(sitemapUrl), 'text/plain; charset=utf-8');
  }
  if (route === 'llms') {
    if (!isPlatformHost(host)) {
      const slug = await slugForHost(host, process.env);
      const lookup = slug ? await getPublishedTenant(slug, process.env) : null;
      if (lookup?.ok && lookup.tenant.status === 'live')
        return text(`# ${host}\n\n> Custom grillz builder. Design your set and see the price: ${origin}/\n`, 'text/plain; charset=utf-8');
      return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
    }
    return text(llmsTxt(), 'text/plain; charset=utf-8');
  }
  if (route === 'sitemap') {
    if (!isPlatformHost(host)) {
      // A shop domain's sitemap is its one canonical page, when the shop is live.
      const slug = await slugForHost(host, process.env);
      const lookup = slug ? await getPublishedTenant(slug, process.env) : null;
      const entries = lookup?.ok && lookup.tenant.status === 'live' ? [{ loc: `${origin}/` }] : [];
      return text(sitemapXml(entries), 'application/xml; charset=utf-8', 'public, s-maxage=3600, stale-while-revalidate=86400');
    }
    const sitemap = await sitemapEntries();
    // A degraded sitemap (database trouble) must not be cached at full TTL.
    return text(sitemap.xml, 'application/xml; charset=utf-8', sitemap.degraded ? 'public, s-maxage=60' : 'public, s-maxage=3600, stale-while-revalidate=86400');
  }

  if (ogRoute) {
    // Imported here so sharp loads only for card renders, not page loads.
    const { handleOgImage } = await import('../server/ogImage.js');
    const slug = ogRoute === 'og-shop' ? ogSlugValues[0].toLowerCase() || null : null;
    const response = await handleOgImage(ogRoute, slug, {
      origin,
      // Preview deployments sit behind sign-in; same-origin asset fetches
      // (template, static fallback) carry the visitor's session, as below.
      // ogImage attaches it per hop, same-origin only.
      cookie: process.env.VERCEL_ENV === 'preview' ? (request.headers.get('cookie') ?? undefined) : undefined,
      // ?v= is validated against the canonical card version in ogImage.
      versionParams: url.searchParams.getAll('v'),
      format: ogFormat,
      getTenant: (shopSlug) => getPublishedTenant(shopSlug, process.env),
    });
    // Publishing purges the shop's cached card along with its page.
    if (ogRoute === 'og-shop' && slug) await tagPage(slug);
    return response;
  }

  // A preview deployment sits behind Vercel's sign-in, so this function's own request for
  // index.html has to carry the visitor's session, or it is answered with the sign-in page.
  // Production is public and sends nothing extra.
  const headers: Record<string, string> = { accept: 'text/html' };
  const cookie = request.headers.get('cookie');
  if (process.env.VERCEL_ENV === 'preview' && cookie) headers.cookie = cookie;
  const fetchShell = async () => {
    const page = await fetch(`${origin}/index.html`, { headers });
    return page.ok ? page.text() : null;
  };
  const noShell = () => new Response('Unavailable', { status: 502, headers: { 'Cache-Control': 'no-store' } });

  if (isSeoRoute(route)) {
    const [shell, own] = await Promise.all([fetchShell(), route === 'configurator' ? getPublishedTenant('vvslab', process.env) : null]);
    if (shell === null) return noShell();
    // Publishing the demo purges its page, like a shop's.
    if (own) await tagPage('vvslab');
    return new Response(own ? configuratorPage(shell, own.ok ? own.tenant : null) : seoHead(shell, route), {
      headers: {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
      },
    });
  }

  const byDomain = url.searchParams.get('domain') === '1';
  const findShop = async () => {
    const onHost = byDomain ? await lookupHost(host, process.env) : { ok: true as const, slug: (url.searchParams.get('slug') ?? '').toLowerCase() };
    if (!onHost.ok) return null;
    return { lookup: onHost.slug ? await getPublishedTenant(onHost.slug, process.env) : null };
  };
  // Neither waits for the other: the visitor sees nothing until both are here.
  const [shell, shop] = await Promise.all([fetchShell(), findShop()]);
  if (shell === null) return noShell();
  if (!shop) return unavailable();
  const { lookup } = shop;
  let html = shell;
  // A /b/<slug> that doesn't exist answers 404 (the app still shows its
  // "this builder doesn't exist" card), so dead links don't look like pages.
  let status = 200;
  let noindex = false;
  let failed = false;
  if (lookup) {
    if (lookup.ok) {
      // The demo builder duplicates /configurator; that page is the canonical one.
      const canonical = !byDomain && lookup.tenant.kind === 'demo' ? `${SITE_ORIGIN}/configurator` : undefined;
      html = byDomain ? customDomainHead(html, lookup.tenant, origin) : shopHead(html, lookup.tenant, origin, canonical);
      // Paused/offboarded shops, draft previews and embed frames are not pages
      // search engines should list.
      noindex =
        lookup.tenant.status !== 'live' || lookup.tenant.kind === 'fixture' || url.searchParams.has('preview') || url.searchParams.has('embed');
      // The page carries the shop's config, so it is purged with /api/tenant when the shop publishes or its billing changes.
      await tagPage(lookup.tenant.slug);
    } else if (lookup.reason === 'unavailable') {
      if (byDomain) return unavailable();
      failed = true;
    } else if (!byDomain) status = 404;
  } else if (!byDomain) status = 404;
  if (status === 404 || noindex) html = html.replace('</head>', '    <meta name="robots" content="noindex" />\n  </head>');
  return new Response(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': failed ? 'no-store' : status === 404 ? 'public, s-maxage=30' : byDomain ? 'public, s-maxage=60, stale-while-revalidate=300' : 'public, s-maxage=300, stale-while-revalidate=600',
      ...(noindex ? { 'X-Robots-Tag': 'noindex' } : {}),
    },
  });
}
