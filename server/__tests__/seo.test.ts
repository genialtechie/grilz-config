import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { JEWELERS, PRICING } from '../../src/lib/sitePages';
import { isSeoRoute, llmsTxt, robotsTxt, ROUTE_SEO, seoHead, shopSummary, sitemapShops, sitemapXml, STATIC_SITEMAP } from '../seo';

const SHELL = `<!DOCTYPE html><html lang="en"><head>
<meta name="description" content="home description" />
<meta property="og:title" content="Home" />
<meta property="og:description" content="home og" />
<meta property="og:url" content="https://vvslab.io/" />
<meta name="twitter:title" content="Home" />
<meta name="twitter:description" content="home twitter" />
<link rel="canonical" href="https://vvslab.io/" />
<title>VVS Lab · Design your grillz in 3D</title>
<script id="vvs-jsonld" type="application/ld+json">{"@type":"Organization"}</script>
</head><body>
<div id="root">
      <noscript><main><h1>Design your grillz in 3D.</h1></main></noscript>
    </div>
    <script type="module" src="/src/main.tsx"></script>
</body></html>`;

describe('seoHead', () => {
  it('gives the configurator its own title, canonical and price-intent summary', () => {
    const html = seoHead(SHELL, 'configurator');
    expect(html).toContain('<title>Design Custom Grillz &amp; See Your Price Instantly | VVS Lab</title>');
    expect(html).toContain('<link rel="canonical" href="https://vvslab.io/configurator" />');
    expect(html).toContain('<meta property="og:url" content="https://vvslab.io/configurator" />');
    expect(html).toContain('How much do custom grillz cost? Build yours and see.');
    expect(html).toContain('does not export STL');
    expect(html).not.toContain('home description');
    // Exactly one canonical and one JSON-LD block.
    expect(html.match(/rel="canonical"/g)).toHaveLength(1);
    expect(html.match(/id="vvs-jsonld"/g)).toHaveLength(1);
    const jsonLd = JSON.parse(html.match(/<script id="vvs-jsonld"[^>]*>(.*?)<\/script>/)![1]);
    const types = jsonLd['@graph'].map((node: { '@type': string }) => node['@type']);
    // Those answers aren't on the page for visitors, so they aren't marked up as an FAQ (only the home page's are).
    expect(types).not.toContain('FAQPage');
    expect(types).toContain('WebApplication');
    expect(JSON.stringify(jsonLd)).not.toContain('aggregateRating');
  });

  it('keeps signup, privacy and terms on their own canonicals', () => {
    for (const route of ['signup', 'privacy', 'terms'] as const) {
      const html = seoHead(SHELL, route);
      expect(html).toContain(`<link rel="canonical" href="https://vvslab.io/${route}" />`);
      expect(html).not.toContain('<link rel="canonical" href="https://vvslab.io/" />');
    }
    expect(seoHead(SHELL, 'signup')).toContain('$149 a month');
  });

  it('works against the real index.html shell', () => {
    const shell = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
    for (const route of ['configurator', 'signup', 'privacy', 'terms'] as const) {
      const html = seoHead(shell, route);
      expect(html.match(/rel="canonical"/g), route).toHaveLength(1);
      expect(html).toContain(`<link rel="canonical" href="https://vvslab.io/${route}" />`);
      expect(html).not.toContain('<h1>Design your grillz in 3D.</h1>');
    }
  });

  it('gives /jewelers and /pricing the words visitors see, with only visible questions marked up', () => {
    for (const [route, words] of [['jewelers', JEWELERS], ['pricing', PRICING]] as const) {
      const html = seoHead(SHELL, route);
      expect(html).toContain(`<link rel="canonical" href="https://vvslab.io/${route}" />`);
      expect(html).toContain(`<h1>${words.heading}</h1>`);
      const graph = JSON.parse(html.match(/<script id="vvs-jsonld"[^>]*>(.*?)<\/script>/)![1])['@graph'] as { '@type': string; mainEntity?: { name: string }[] }[];
      expect(graph.find((node) => node['@type'] === 'FAQPage')?.mainEntity?.map((item) => item.name)).toEqual(words.faq.map(([question]) => question));
      expect(html).not.toContain('home description');
    }
    expect(seoHead(SHELL, 'jewelers')).toContain('Nugget cut');
    const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8')) as { rewrites: { source: string; destination: string }[] };
    for (const route of Object.keys(ROUTE_SEO)) {
      expect(vercel.rewrites.find((rewrite) => rewrite.source === `/${route}`)?.destination, route).toBe(`/api/shop-page?route=${route}&__og=`);
      expect(STATIC_SITEMAP.map((entry) => entry.loc)).toContain(`https://vvslab.io/${route}`);
    }
    expect(isSeoRoute('toString')).toBe(false);
  });

  it('only accepts the public routes', () => {
    expect(isSeoRoute('configurator')).toBe(true);
    expect(isSeoRoute('dashboard')).toBe(false);
    expect(isSeoRoute(null)).toBe(false);
  });
});

describe('shopSummary', () => {
  it('replaces the home summary with the shop name, escaped', () => {
    const html = shopSummary(SHELL, 'Gold & "Co" <Grillz>');
    expect(html).toContain('Design your custom grillz with Gold &amp; &quot;Co&quot; &lt;Grillz&gt;');
    expect(html).not.toContain('<h1>Design your grillz in 3D.</h1>');
  });
});

describe('sitemap', () => {
  const rows = [
    { slug: 'live-shop', status: 'live', kind: 'shop', published_version: 2, tenant_configs: [{ version: 2, published_at: '2026-12-01T00:00:00Z' }] },
    { slug: 'paused-shop', status: 'paused', kind: 'shop', published_version: 1, tenant_configs: [{ version: 1, published_at: null }] },
    { slug: 'offboarded-shop', status: 'offboarded', kind: 'shop', published_version: 1, tenant_configs: [] },
    { slug: 'vvslab', status: 'live', kind: 'demo', published_version: 1, tenant_configs: [] },
    { slug: 'fixture-shop', status: 'live', kind: 'fixture', published_version: 1, tenant_configs: [] },
    { slug: 'domain-shop', status: 'live', kind: 'shop', published_version: 1, tenant_configs: [] },
    { slug: 'expired-shop', status: 'live', kind: 'shop', published_version: 1, tenant_configs: [] },
  ];

  it('lists only live canonical shops', () => {
    const entries = sitemapShops(rows, new Set(['domain-shop']), (row) => row.slug === 'expired-shop');
    expect(entries).toEqual([{ loc: 'https://vvslab.io/b/live-shop', lastmod: '2026-12-01' }]);
  });

  it('renders static routes and escapes XML', () => {
    const xml = sitemapXml([...STATIC_SITEMAP, { loc: 'https://vvslab.io/b/a&b' }]);
    expect(xml).toContain('<loc>https://vvslab.io/configurator</loc>');
    expect(xml).toContain('<loc>https://vvslab.io/b/a&amp;b</loc>');
    expect(xml).not.toContain('priority');
  });
});

describe('robots and llms', () => {
  it('points at the sitemap and allows AI search bots without hiding noindex', () => {
    const robots = robotsTxt('https://vvslab.io/sitemap.xml');
    expect(robots).toContain('Sitemap: https://vvslab.io/sitemap.xml');
    expect(robots).toContain('User-agent: OAI-SearchBot');
    expect(robots).not.toContain('Disallow');
  });

  it('llms.txt is factual and carries no prices or shop list', () => {
    const llms = llmsTxt();
    expect(llms).toContain('does not manufacture grillz');
    expect(llms).toContain('https://vvslab.io/configurator');
    expect(llms).not.toContain('$');
  });
});

// The page the server really rewrites is the built one: Vite moves the app's script into <head>, so nothing
// follows #root. (The first version of this looked for the script there, and every page kept the home text.)
describe('on the built page', () => {
  const source = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const script = /\s*<script\s+type="module"[\s\S]*?<\/script>/;
  const built = source.replace(script, '').replace('</head>', '    <script type="module" crossorigin src="/assets/index-abc.js"></script>\n  </head>');
  const h1 = (html: string) => [...html.matchAll(/<h1>([^<]*)<\/h1>/g)].map((match) => match[1]);

  it('gives every route its own text, once', () => {
    expect(h1(built)).toEqual(['Design your grillz in 3D.']);
    expect(h1(seoHead(built, 'configurator'))).toEqual(['How much do custom grillz cost? Build yours and see.']);
    expect(h1(seoHead(built, 'signup'))).toEqual(['Put the grillz builder in your bio.']);
    expect(h1(seoHead(built, 'privacy'))).toEqual(['Privacy Policy']);
    expect(h1(shopSummary(built, 'Vault Nine'))).toEqual(['Design your custom grillz with Vault Nine']);
    expect(h1(seoHead(source, 'terms'))).toEqual(['Terms of Service']);
  });

  it('keeps the page whole', () => {
    const html = shopSummary(built, '$& Gold <Co>');
    expect(html).toContain('Design your custom grillz with $&amp; Gold &lt;Co&gt;');
    expect(html.match(/<div id="root">/g)).toHaveLength(1);
    expect(html).toMatch(/<\/noscript>\s*<\/div>\s*<\/body>/);
  });
});
