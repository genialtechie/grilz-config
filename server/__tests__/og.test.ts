import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as shopPage } from '../../api/shop-page';
import { VVSLAB_CONFIG } from '../../src/lib/tenant/vvslab';
import {
  buildOgSvg,
  cleanCardText,
  configuratorOgImageUrl,
  estimateTextWidth,
  graphemes,
  layoutTitle,
  safeLogoUrl,
  shopOgImageUrl,
} from '../og';
import { handleOgImage } from '../ogImage';
import { seoHead } from '../seo';
import { shopHead } from '../shopPage';
import { TENANT_ZERO, type PublishedTenant } from '../tenants';

const SHELL = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const ORIGIN = 'https://vvslab.io';
const SUPABASE_LOGO = 'https://abc123.supabase.co/storage/v1/object/public/tenant-assets/x/logo.png';

const shopTenant = (
  brand: Partial<PublishedTenant['config']['brand']> = {},
  tenant: Partial<PublishedTenant> = {},
): PublishedTenant => {
  const config = structuredClone(VVSLAB_CONFIG);
  config.brand = { name: 'Ice Box Jewelers', accent: '#1E5AA8', fontPair: 'serif-classic', poweredBy: true, ...brand };
  return { ...TENANT_ZERO, id: 'x', slug: 'icebox', kind: 'shop', version: 7, config, ...tenant };
};

const pngBytes = (width: number, height: number, background = '#c9a45c') =>
  sharp({ create: { width, height, channels: 4, background } }).png().toBuffer();
const jpegBytes = () =>
  sharp({ create: { width: 1200, height: 630, channels: 3, background: '#f8f7f4' } }).jpeg().toBuffer();

/** Serves the poster, the VVS logo mark and the static fallback from memory. */
async function assetFetch(overrides: Record<string, () => Promise<Response>> = {}) {
  const poster = await pngBytes(968, 481);
  const logo = await pngBytes(400, 160, '#171512');
  const fallback = await jpegBytes();
  const calls: string[] = [];
  const cookies: (string | null)[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    cookies.push(new Headers(init?.headers).get('cookie'));
    const override = overrides[url.pathname] ?? overrides[url.host];
    if (override) return override();
    if (url.pathname.startsWith('/assets/posters/'))
      return new Response(new Uint8Array(poster), { headers: { 'content-type': 'image/webp' } });
    if (url.pathname === '/assets/vvs/og-vvslab.jpg')
      return new Response(new Uint8Array(fallback), { headers: { 'content-type': 'image/jpeg' } });
    return new Response(new Uint8Array(logo), { headers: { 'content-type': 'image/png' } });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls, cookies };
}

/** Bounding box of dark ink in a region of a rendered PNG. */
async function inkBox(png: Buffer, region = { x0: 0, x1: 1200, y0: 0, y1: 630 }) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;
  for (let y = region.y0; y < region.y1; y += 1)
    for (let x = region.x0; x < region.x1; x += 1) {
      const i = (y * info.width + x) * info.channels;
      if (data[i] < 90 && data[i + 1] < 90 && data[i + 2] < 90) {
        count += 1;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  return { count, minX, maxX, minY, maxY };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('og card URLs', () => {
  it('are pretty, versioned by design and published config', () => {
    expect(shopOgImageUrl(ORIGIN, 'icebox', 7)).toBe('https://vvslab.io/og/shop/icebox.png?v=1.7');
    expect(shopOgImageUrl(ORIGIN, 'icebox', 8)).not.toBe(shopOgImageUrl(ORIGIN, 'icebox', 7));
    expect(configuratorOgImageUrl(ORIGIN)).toBe('https://vvslab.io/og/configurator.png?v=1');
  });

  it('route through the existing shop-page function with plumbing-only params', () => {
    const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
    const rewrites = Object.fromEntries(
      vercel.rewrites.map((r: { source: string; destination: string }) => [r.source, r.destination]),
    );
    expect(rewrites['/og/shop/:slug.png']).toBe('/api/shop-page?__og=shop&__slug=:slug');
    expect(rewrites['/og/configurator.png']).toBe('/api/shop-page?__og=configurator');
    // Every page rewrite pins __og empty, so a visitor-added __og duplicates
    // the plumbing value and is never honoured as a card request.
    for (const source of ['/b/:slug', '/b/:slug/:path*', '/configurator', '/signup', '/privacy', '/terms', '/sitemap.xml', '/robots.txt', '/llms.txt'])
      expect(rewrites[source], source).toContain('__og=');
  });
});

describe('og heads', () => {
  it('shop head carries the dynamic card with type, size, alt and twitter image', () => {
    const out = shopHead(SHELL, shopTenant({ name: 'Gold & "Co" <Grillz>' }), ORIGIN);
    expect(out).toContain('<meta property="og:image" content="https://vvslab.io/og/shop/icebox.png?v=1.7" />');
    expect(out).toContain('<meta property="og:image:type" content="image/png" />');
    expect(out).toContain('<meta property="og:image:width" content="1200" />');
    expect(out).toContain('<meta property="og:image:height" content="630" />');
    expect(out).toContain('property="og:image:alt" content="Gold &amp; &quot;Co&quot; &lt;Grillz&gt;: custom grillz in 3D.');
    expect(out).toContain('<meta name="twitter:image" content="https://vvslab.io/og/shop/icebox.png?v=1.7" />');
    expect(out).toContain('name="twitter:image:alt"');
    expect(out.match(/property="og:image"/g)).toHaveLength(1);
  });

  it('the demo shares the configurator card it canonicalises to', () => {
    const out = shopHead(SHELL, TENANT_ZERO, ORIGIN, `${ORIGIN}/configurator`);
    expect(out).toContain('<meta property="og:image" content="https://vvslab.io/og/configurator.png?v=1" />');
  });

  it('configurator head is dynamic; other public routes keep the static card', () => {
    const configurator = seoHead(SHELL, 'configurator');
    expect(configurator).toContain('<meta property="og:image" content="https://vvslab.io/og/configurator.png?v=1" />');
    expect(configurator).toContain('<meta property="og:image:type" content="image/png" />');
    expect(configurator).toContain('<meta name="twitter:image" content="https://vvslab.io/og/configurator.png?v=1" />');
    for (const route of ['signup', 'privacy', 'terms'] as const) {
      const html = seoHead(SHELL, route);
      expect(html, route).toContain('<meta property="og:image" content="https://vvslab.io/assets/vvs/og-vvslab.jpg" />');
      expect(html, route).toContain('<meta property="og:image:type" content="image/jpeg" />');
      expect(html, route).toContain('<meta property="og:image:width" content="1200" />');
      expect(html, route).toContain('property="og:image:alt"');
      expect(html, route).toContain('<meta name="twitter:image" content="https://vvslab.io/assets/vvs/og-vvslab.jpg" />');
    }
  });
});

describe('card text layout and escaping', () => {
  it('wraps and shrinks long names instead of overflowing', () => {
    const short = layoutTitle('Ice Box');
    expect(short.lines).toEqual(['Ice Box']);
    expect(short.fontSize).toBe(84);
    const long = layoutTitle('The Absolutely Incredible Diamond Grillz Emporium of Atlanta Georgia');
    expect(long.lines.length).toBeLessThanOrEqual(3);
    expect(long.fontSize).toBeLessThan(84);
    const oneWord = layoutTitle('Supercalifragilisticexpialidociousgrillzemporiuminternational');
    expect(oneWord.lines.length).toBeLessThanOrEqual(3);
    for (const line of [...long.lines, ...oneWord.lines]) expect(line.length).toBeGreaterThan(0);
  });

  it('is region-aware: a three-line ordinary name never overlaps header, subtitle or pill', () => {
    for (const logoChip of [true, false]) {
      const layout = layoutTitle('Gold Grillz Kings of Atlanta Georgia', logoChip);
      expect(layout.lines, `logoChip=${logoChip}`).toHaveLength(3);
      // 84px three-line titles used to push the subtitle into the pill.
      expect(layout.fontSize).toBeLessThanOrEqual(logoChip ? 68 : 76);
      expect(layout.titleTop).toBeGreaterThanOrEqual(layout.regionTop);
      const lastTitleBaseline = layout.titleTop + layout.fontSize + 2 * layout.lineHeight;
      expect(lastTitleBaseline).toBeLessThan(layout.subtitleY);
      // Second subtitle baseline + descender clears the pill at y=516.
      expect(layout.subtitleY + 44 + 10).toBeLessThanOrEqual(504);
      for (const line of layout.lines) expect(estimateTextWidth(line, layout.fontSize)).toBeLessThanOrEqual(520);
    }
  });

  it('measures emoji, CJK and RTL glyphs conservatively and splits by grapheme', () => {
    expect(estimateTextWidth('✨💎👑', 100)).toBeGreaterThanOrEqual(390);
    expect(estimateTextWidth('東京グ', 100)).toBeGreaterThanOrEqual(300);
    expect(estimateTextWidth('مجوهرات', 100)).toBeGreaterThanOrEqual(500);
    expect(graphemes('🇺🇸é👑')).toEqual(['🇺🇸', 'é', '👑']);
    const names = [
      '東京グリルズ ✨💎👑 大阪グリルズ 🔥🔥🔥',
      'مجوهرات الذهب والفضة للمجوهرات الفاخرة',
      'CaféCrèmeBrûléeGrillzEmporiumInternational',
      '🇺🇸🇺🇸🇺🇸 Grillz 👑👑👑 Kings ✨✨✨ Atlanta',
      '한국그릴즈서울그릴즈부산그릴즈대구그릴즈',
    ];
    for (const name of names) {
      for (const logoChip of [true, false]) {
        const layout = layoutTitle(name, logoChip);
        expect(layout.lines.length, name).toBeLessThanOrEqual(3);
        expect(layout.subtitleY + 54, name).toBeLessThanOrEqual(504);
        for (const line of layout.lines) {
          expect(estimateTextWidth(line, layout.fontSize), `${name} / ${line}`).toBeLessThanOrEqual(520);
          // No torn clusters: a line never ends on a combining mark or a
          // lone regional indicator / surrogate.
          expect(line, name).not.toMatch(/[\u0300-\u036f]$/u);
          expect(line, name).not.toMatch(/[\ud800-\udbff]$/u);
        }
      }
    }
  });

  it('strips bidi and zero-width controls from card text', () => {
    expect(cleanCardText('Gold\u202eevil\u2066 Grillz\u200b\u200d\ufeff Kings\u061c')).toBe('Goldevil Grillz Kings');
    const svg = buildOgSvg({
      eyebrow: 'Custom grillz',
      title: 'Gold\u202eGrillz\u2069 Kings',
      subtitle: ['Design your custom grillz in 3D', 'and see the price as you build.'],
      pill: 'Instant quote as you build',
      accent: '#1E5AA8',
      logoChip: false,
    });
    expect(svg).not.toMatch(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/u);
    expect(svg).toContain('GoldGrillz');
    expect(svg).toContain('Kings');
  });

  it('renders three-line and emoji/CJK/RTL cards inside the text column (pixels)', async () => {
    const render = (title: string, logoChip: boolean) =>
      sharp(
        Buffer.from(
          buildOgSvg({
            eyebrow: 'Custom grillz',
            title,
            subtitle: ['Design your custom grillz in 3D', 'and see the price as you build.'],
            pill: 'Instant quote as you build',
            accent: '#1E5AA8',
            logoChip,
          }),
        ),
      )
        .png()
        .toBuffer();
    // Three-line ordinary name under a logo chip: no ink in the gap band
    // between subtitle and pill, and title ink stays in the column.
    const threeLine = await render('Gold Grillz Kings of Atlanta Georgia', true);
    expect((await inkBox(threeLine, { x0: 60, x1: 620, y0: 505, y1: 516 })).count).toBe(0);
    const titleInk = await inkBox(threeLine, { x0: 0, x1: 700, y0: 165, y1: 505 });
    expect(titleInk.minX).toBeGreaterThanOrEqual(60);
    expect(titleInk.maxX).toBeLessThanOrEqual(605);
    // Emoji / CJK / RTL mix: nothing clipped at the left edge or spilling
    // into the grillz visual.
    const mixed = await render('東京グリルズ ✨💎 مجوهرات الذهب', false);
    const mixedInk = await inkBox(mixed, { x0: 0, x1: 720, y0: 140, y1: 505 });
    expect(mixedInk.count).toBeGreaterThan(0);
    expect(mixedInk.minX).toBeGreaterThanOrEqual(60);
    expect(mixedInk.maxX).toBeLessThanOrEqual(605);
  }, 30_000);

  it('escapes shop text in the SVG and carries no invented price or review', () => {
    const svg = buildOgSvg({
      eyebrow: 'Custom grillz',
      title: '</text><script>alert(1)</script> & "Co"',
      subtitle: ['Design your custom grillz in 3D', 'and see the price as you build.'],
      pill: 'Instant quote as you build',
      accent: 'not-a-colour',
      logoChip: false,
    });
    expect(svg).not.toContain('<script>');
    expect(svg).toContain('&lt;/text&gt;');
    expect(svg).toContain('alert(1)');
    expect(svg).toContain('&amp; &quot;Co&quot;');
    expect(svg).toContain('Instant quote as you build');
    expect(svg).not.toContain('$');
    expect(svg).not.toMatch(/★|stars|reviews/i);
  });
});

describe('logo URL safety', () => {
  it('allows platform static paths and the tenant-assets bucket only', () => {
    expect(safeLogoUrl('/assets/vvs/logo-mark.png', ORIGIN)?.toString()).toBe(`${ORIGIN}/assets/vvs/logo-mark.png`);
    expect(safeLogoUrl('/shops/icebox.png', ORIGIN)?.pathname).toBe('/shops/icebox.png');
    expect(safeLogoUrl(SUPABASE_LOGO, ORIGIN)?.host).toBe('abc123.supabase.co');
    expect(safeLogoUrl('https://vvslab.io/assets/vvs/logo-mark.png', ORIGIN)).not.toBeNull();
    expect(safeLogoUrl('https://shops.magpollo.com/shops/icebox.png', ORIGIN)).not.toBeNull();
    expect(safeLogoUrl('https://abc123.supabase.co/storage/v1/object/public/tenant-assets/a/b/c.webp', ORIGIN)).not.toBeNull();
  });

  it('refuses everything else, including our own /og and /api routes', () => {
    for (const logo of [
      // Own dynamic routes, absolute and relative, on every host kind.
      'https://vvslab.io/og/shop/icebox.png',
      'https://vvslab.io/og/configurator.png',
      'https://vvslab.io/api/tenant?slug=icebox',
      'https://magpollo.com/api/shop-page?__og=shop&__slug=icebox',
      'https://abc123.supabase.co/og/shop/icebox.png',
      '/og/shop/icebox.png',
      '/og/configurator.png',
      '/api/tenant?slug=icebox',
      // Right host, wrong path.
      'https://vvslab.io/b/icebox',
      'https://vvslab.io/index.html',
      'https://vvslab.io/assets',
      'https://vvslab.io/assets/',
      'https://vvslab.io/shops/',
      'https://abc123.supabase.co/logo.png',
      'https://abc123.supabase.co/storage/v1/object/public/other-bucket/logo.png',
      'https://abc123.supabase.co/storage/v1/object/sign/tenant-assets/x/logo.png',
      'https://abc123.supabase.co/storage/v1/object/public/tenant-assets',
      'https://abc123.supabase.co/storage/v1/object/public/tenant-assets/',
      // Traversal, plain and encoded.
      '/assets/../api/tenant',
      '/assets/%2e%2e/api/tenant',
      '/assets/%2fapi/tenant',
      'https://vvslab.io/assets/%2e%2e%2fapi/tenant',
      'https://abc123.supabase.co/storage/v1/object/public/tenant-assets/%2e%2e/other/logo.png',
      // SSRF shapes.
      'http://abc123.supabase.co/storage/v1/object/public/tenant-assets/x/logo.png',
      'https://evil.example/logo.png',
      'https://build.shop.example/assets/logo.png',
      'https://169.254.169.254/latest/meta-data/',
      'https://127.0.0.1/logo.png',
      'https://[::1]/logo.png',
      'https://localhost/logo.png',
      'https://metadata.google.internal/logo.png',
      'https://abc123.supabase.co:8080/storage/v1/object/public/tenant-assets/x/logo.png',
      'https://user:pass@abc123.supabase.co/storage/v1/object/public/tenant-assets/x/logo.png',
      'https://abc123.supabase.co.evil.example/storage/v1/object/public/tenant-assets/x/logo.png',
      '//evil.example/logo.png',
      'data:image/png;base64,AAAA',
      'javascript:alert(1)',
      'logo.png',
      '',
      undefined,
    ]) {
      expect(safeLogoUrl(logo, ORIGIN), String(logo)).toBeNull();
    }
  });
});

describe('og card handler', () => {
  it('renders a 1200x630 PNG for a shop, logo included, with card caching', async () => {
    const { fetchImpl, calls } = await assetFetch();
    const tenant = shopTenant({ logo: SUPABASE_LOGO });
    const response = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toContain('s-maxage=86400');
    expect(response.headers.get('x-robots-tag')).toBeNull();
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'png']);
    expect(calls.some((call) => call.includes('abc123.supabase.co'))).toBe(true);
    expect(calls.some((call) => call.includes('/assets/posters/'))).toBe(true);
  }, 30_000);

  it('renders the configurator card without any tenant lookup', async () => {
    const { fetchImpl } = await assetFetch();
    const getTenant = vi.fn(async () => ({ ok: false, reason: 'not_found' }) as const);
    const response = await handleOgImage('og-configurator', null, { origin: ORIGIN, fetchImpl, getTenant });
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(getTenant).not.toHaveBeenCalled();
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect([meta.width, meta.height]).toEqual([1200, 630]);
  }, 30_000);

  it('never fetches an unsafe logo; the card renders logo-less', async () => {
    const { fetchImpl, calls } = await assetFetch();
    for (const logo of ['https://169.254.169.254/latest/meta-data/', 'https://vvslab.io/og/shop/icebox.png', '/api/tenant']) {
      const tenant = shopTenant({ logo });
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant }),
      });
      expect(response.headers.get('content-type'), logo).toBe('image/png');
      expect(response.headers.get('cache-control'), logo).toContain('s-maxage=86400');
    }
    expect(calls.join(' ')).not.toContain('169.254');
    expect(calls.some((call) => new URL(call).pathname.startsWith('/og/'))).toBe(false);
    expect(calls.some((call) => new URL(call).pathname.startsWith('/api/'))).toBe(false);
  }, 30_000);

  it('does not follow a logo redirect off the allowlist, including to /og or /api', async () => {
    for (const location of [
      'https://169.254.169.254/logo.png',
      'https://vvslab.io/og/shop/icebox.png',
      'https://vvslab.io/api/tenant?slug=icebox',
      '/og/configurator.png',
      '/api/shop-page?__og=shop&__slug=icebox',
      'https://abc123.supabase.co/storage/v1/object/public/other/logo.png',
    ]) {
      const { fetchImpl, calls } = await assetFetch({
        'abc123.supabase.co': async () => new Response(null, { status: 302, headers: { location } }),
      });
      const tenant = shopTenant({ logo: SUPABASE_LOGO });
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant }),
      });
      expect(response.headers.get('content-type'), location).toBe('image/png');
      // A refused redirect is deterministic: normal card caching.
      expect(response.headers.get('cache-control'), location).toContain('s-maxage=86400');
      const fetched = calls.map((call) => new URL(call).pathname);
      expect(fetched.some((path) => path.startsWith('/og/') || path.startsWith('/api/')), location).toBe(false);
      expect(calls.join(' '), location).not.toContain('169.254');
    }
  }, 30_000);

  it('does not follow a poster redirect to /api or /og; the static fallback serves instead', async () => {
    for (const location of ['/api/tenant?slug=icebox', '/og/shop/icebox.png', 'https://evil.example/poster.png']) {
      const { fetchImpl, calls } = await assetFetch({
        '/assets/posters/set-yellow.webp': async () =>
          new Response(null, { status: 302, headers: { location } }),
      });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant: shopTenant() }),
      });
      expect(response.headers.get('content-type'), location).toBe('image/png');
      const fetched = calls.map((call) => new URL(call).pathname);
      expect(fetched.some((path) => path.startsWith('/og/') || path.startsWith('/api/')), location).toBe(false);
      expect(calls.join(' '), location).not.toContain('evil.example');
      vi.restoreAllMocks();
    }
  }, 30_000);

  it('keeps a custom-domain origin for same-origin assets and the canonical redirect', async () => {
    const { fetchImpl, calls } = await assetFetch();
    const origin = 'https://build.shop.example';
    const stale = await handleOgImage('og-shop', 'icebox', {
      origin,
      fetchImpl,
      versionParams: [],
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: '/assets/logo.png' }) }),
    });
    expect(stale.headers.get('location')).toBe('https://build.shop.example/og/shop/icebox.png?v=1.7');
    const card = await handleOgImage('og-shop', 'icebox', {
      origin,
      fetchImpl,
      versionParams: ['1.7'],
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: '/assets/logo.png' }) }),
    });
    expect(card.headers.get('content-type')).toBe('image/png');
    expect(calls.every((call) => new URL(call).origin === origin)).toBe(true);
  }, 30_000);

  it('sends the preview cookie only on same-origin hops', async () => {
    const { fetchImpl, calls, cookies } = await assetFetch({
      '/assets/logo.png': async () => new Response(null, { status: 302, headers: { location: SUPABASE_LOGO } }),
    });
    const tenant = shopTenant({ logo: '/assets/logo.png' });
    const response = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      cookie: 'session=secret',
      getTenant: async () => ({ ok: true, tenant }),
    });
    expect(response.headers.get('content-type')).toBe('image/png');
    calls.forEach((call, index) => {
      const sameOrigin = new URL(call).origin === ORIGIN;
      expect(cookies[index], call).toBe(sameOrigin ? 'session=secret' : null);
    });
    expect(calls.some((call) => call.includes('supabase.co'))).toBe(true);
  }, 30_000);

  it('caches deterministic logo failures normally and transient ones on the retry TTL', async () => {
    const cases: [string, () => Promise<Response>, string][] = [
      ['404', async () => new Response('gone', { status: 404 }), 's-maxage=86400'],
      [
        'oversized',
        async () =>
          new Response(new Uint8Array(8), {
            headers: { 'content-type': 'image/png', 'content-length': String(3 * 1024 * 1024) },
          }),
        's-maxage=86400',
      ],
      ['wrong type', async () => new Response('<html>nope</html>', { headers: { 'content-type': 'text/html' } }), 's-maxage=86400'],
      ['500', async () => new Response('down', { status: 500 }), 's-maxage=300'],
      ['429', async () => new Response('slow down', { status: 429 }), 's-maxage=300'],
    ];
    for (const [label, bad, cache] of cases) {
      const { fetchImpl } = await assetFetch({ 'abc123.supabase.co': bad });
      const tenant = shopTenant({ logo: SUPABASE_LOGO });
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant }),
      });
      expect(response.headers.get('content-type'), label).toBe('image/png');
      expect(response.headers.get('cache-control'), label).toContain(cache);
    }
    // Network failure: transient.
    const { fetchImpl } = await assetFetch({
      'abc123.supabase.co': async () => {
        throw new TypeError('fetch failed');
      },
    });
    const response = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: SUPABASE_LOGO }) }),
    });
    expect(response.headers.get('cache-control')).toContain('s-maxage=300');
  }, 30_000);

  it('fetches poster and logo in parallel under one overall deadline', async () => {
    const poster = await pngBytes(968, 481);
    const logo = await pngBytes(400, 160, '#171512');
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      started.push(url.pathname);
      await gate;
      const body = url.pathname.startsWith('/assets/posters/') ? poster : logo;
      return new Response(new Uint8Array(body), { headers: { 'content-type': 'image/png' } });
    }) as typeof fetch;
    const pending = handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: SUPABASE_LOGO }) }),
    });
    // Both fetches are in flight before either is allowed to finish.
    await vi.waitFor(() => expect(started).toHaveLength(2));
    release();
    const response = await pending;
    expect(response.headers.get('content-type')).toBe('image/png');

    // A logo fetch that hangs past the deadline (ignoring its abort signal)
    // drops the logo on the retry TTL instead of hanging the card.
    const { fetchImpl: hanging } = await assetFetch({
      'abc123.supabase.co': () => new Promise<Response>(() => undefined),
    });
    const startedAt = Date.now();
    const timedOut = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl: hanging,
      fetchDeadlineMs: 60,
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: SUPABASE_LOGO }) }),
    });
    expect(Date.now() - startedAt).toBeLessThan(2000);
    expect(timedOut.headers.get('content-type')).toBe('image/png');
    expect(timedOut.headers.get('cache-control')).toContain('s-maxage=300');
  }, 30_000);

  it('applies EXIF rotation to logos and never enlarges a small one', async () => {
    const redBox = async (png: Buffer) => {
      const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let y = 40; y < 180; y += 1)
        for (let x = 50; x < 400; x += 1) {
          const i = (y * info.width + x) * info.channels;
          if (data[i] > 180 && data[i + 1] < 90 && data[i + 2] < 90) {
            minX = Math.min(minX, x);
            maxX = Math.max(maxX, x);
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
        }
      return { width: maxX - minX + 1, height: maxY - minY + 1 };
    };
    // Landscape pixels, EXIF orientation 6 (display portrait).
    const rotated = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#d92626' } })
      .jpeg()
      .toBuffer()
      .then((jpeg) => sharp(jpeg).withMetadata({ orientation: 6 }).jpeg().toBuffer());
    const small = await pngBytes(20, 10, '#d92626');
    for (const [label, bytes, type, check] of [
      ['exif', rotated, 'image/jpeg', (box: { width: number; height: number }) => box.height > 60 && box.width < 60],
      ['small', small, 'image/png', (box: { width: number; height: number }) => box.width <= 22 && box.height <= 12],
    ] as const) {
      const { fetchImpl } = await assetFetch({
        'abc123.supabase.co': async () => new Response(new Uint8Array(bytes), { headers: { 'content-type': type } }),
      });
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: SUPABASE_LOGO }) }),
      });
      const box = await redBox(Buffer.from(await response.arrayBuffer()));
      expect(check(box), `${label}: ${JSON.stringify(box)}`).toBe(true);
    }
  }, 30_000);

  it('serves fixture and offboarded shops the static fallback, paused shops their card, all noindex', async () => {
    for (const tenant of [
      shopTenant({}, { kind: 'fixture', status: 'live' }),
      shopTenant({}, { kind: 'shop', status: 'offboarded' }),
    ]) {
      const { fetchImpl, calls } = await assetFetch();
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant }),
      });
      expect(response.headers.get('content-type'), tenant.kind + tenant.status).toBe('image/png');
      expect(response.headers.get('x-robots-tag')).toBe('noindex');
      // Only the static card was fetched: no poster, no logo, no branded card.
      expect(calls).toEqual([`${ORIGIN}/assets/vvs/og-vvslab.jpg`]);
      const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
      expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'png']);
    }
    const { fetchImpl, calls } = await assetFetch();
    const paused = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: SUPABASE_LOGO }, { status: 'paused' }) }),
    });
    expect(paused.headers.get('content-type')).toBe('image/png');
    expect(paused.headers.get('x-robots-tag')).toBe('noindex');
    expect(paused.headers.get('cache-control')).toContain('s-maxage=86400');
    expect(calls.some((call) => call.includes('/assets/posters/'))).toBe(true);
  }, 30_000);

  it('redirects the demo card to the configurator card', async () => {
    const { fetchImpl, calls } = await assetFetch();
    const response = await handleOgImage('og-shop', 'vvslab', {
      origin: ORIGIN,
      fetchImpl,
      versionParams: ['1.0'],
      getTenant: async () => ({ ok: true, tenant: TENANT_ZERO }),
    });
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('https://vvslab.io/og/configurator.png?v=1');
    expect(calls).toEqual([]);
  });

  it('validates ?v= and redirects to the canonical card URL', async () => {
    const tenant = shopTenant();
    for (const versionParams of [[], ['1.6'], ['2.7'], ['1.7', '1.7'], ['https://evil.example/x']]) {
      const { fetchImpl, calls } = await assetFetch();
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        versionParams,
        getTenant: async () => ({ ok: true, tenant }),
      });
      expect(response.status, JSON.stringify(versionParams)).toBe(308);
      expect(response.headers.get('location')).toBe('https://vvslab.io/og/shop/icebox.png?v=1.7');
      expect(calls).toEqual([]);
    }
    const { fetchImpl } = await assetFetch();
    const ok = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      versionParams: ['1.7'],
      getTenant: async () => ({ ok: true, tenant }),
    });
    expect(ok.status).toBe(200);
    // Paused: the canonical redirect is noindex too.
    const paused = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      versionParams: [],
      getTenant: async () => ({ ok: true, tenant: shopTenant({}, { status: 'paused' }) }),
    });
    expect(paused.status).toBe(308);
    expect(paused.headers.get('x-robots-tag')).toBe('noindex');
    // Configurator version.
    const stale = await handleOgImage('og-configurator', null, {
      origin: ORIGIN,
      fetchImpl,
      versionParams: ['0'],
      getTenant: async () => ({ ok: false, reason: 'not_found' }),
    });
    expect(stale.status).toBe(308);
    expect(stale.headers.get('location')).toBe('https://vvslab.io/og/configurator.png?v=1');
  }, 30_000);

  it('falls back to the static card as PNG for unknown or invalid slugs', async () => {
    const { fetchImpl } = await assetFetch();
    const getTenant = vi.fn(async () => ({ ok: false, reason: 'not_found' }) as const);
    const unknown = await handleOgImage('og-shop', 'no-such-shop', { origin: ORIGIN, fetchImpl, getTenant });
    expect(unknown.headers.get('content-type')).toBe('image/png');
    expect(unknown.headers.get('cache-control')).toContain('s-maxage=300');
    expect(unknown.headers.get('x-robots-tag')).toBe('noindex');
    const meta = await sharp(Buffer.from(await unknown.arrayBuffer())).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'png']);

    getTenant.mockClear();
    const invalid = await handleOgImage('og-shop', '../etc', { origin: ORIGIN, fetchImpl, getTenant });
    expect(invalid.headers.get('content-type')).toBe('image/png');
    expect(invalid.headers.get('x-robots-tag')).toBe('noindex');
    expect(getTenant).not.toHaveBeenCalled();

    // A database outage is transient: generic card, retry cache, indexable.
    const unavailable = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: false, reason: 'unavailable' }),
    });
    expect(unavailable.headers.get('content-type')).toBe('image/png');
    expect(unavailable.headers.get('x-robots-tag')).toBeNull();
  }, 30_000);

  it('falls back to the static card when rendering fails, and redirects if even that fails', async () => {
    const tenant = shopTenant();
    const { fetchImpl } = await assetFetch({
      '/assets/posters/set-yellow.webp': async () => new Response('down', { status: 500 }),
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fallback = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant }),
    });
    expect(fallback.headers.get('content-type')).toBe('image/png');
    expect(fallback.headers.get('x-robots-tag')).toBeNull();

    const dead = await handleOgImage('og-configurator', null, {
      origin: ORIGIN,
      fetchImpl: (async () => {
        throw new Error('network down');
      }) as typeof fetch,
      getTenant: async () => ({ ok: false, reason: 'unavailable' }),
    });
    expect(dead.status).toBe(302);
    expect(dead.headers.get('location')).toBe('/assets/vvs/og-vvslab.jpg');
  }, 30_000);
});

describe('og route plumbing vs visitor params (api/shop-page)', () => {
  const stubSite = async () => {
    vi.stubEnv('SUPABASE_URL', '');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
    const { fetchImpl } = await assetFetch();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(String(input));
        if (url.pathname === '/index.html')
          return new Response(SHELL, { headers: { 'content-type': 'text/html' } });
        return fetchImpl(input, init);
      }),
    );
  };

  it('a visitor __og on a page URL does not hijack the page into a card', async () => {
    await stubSite();
    // What Vercel hands the function for /b/vvslab?__og=shop&__slug=vvslab:
    // the rewrite pins __og empty, the visitor copy duplicates it.
    const shop = await shopPage(
      new Request('https://vvslab.io/api/shop-page?slug=vvslab&__og=&__og=shop&__slug=vvslab'),
    );
    expect(shop.headers.get('content-type')).toContain('text/html');
    // /configurator?__og=shop&__slug=vvslab likewise stays the page.
    const configurator = await shopPage(
      new Request('https://vvslab.io/api/shop-page?route=configurator&__og=&__og=shop&__slug=vvslab'),
    );
    expect(configurator.headers.get('content-type')).toContain('text/html');
    // The old visitor params are inert too.
    const legacy = await shopPage(new Request('https://vvslab.io/api/shop-page?slug=vvslab&route=og-shop'));
    expect(legacy.headers.get('content-type')).toContain('text/html');
    // A custom-domain page request is never a card.
    const domain = await shopPage(
      new Request('https://build.shop.example/api/shop-page?domain=1&host=build.shop.example&__og=shop&__slug=vvslab', {
        headers: { host: 'build.shop.example' },
      }),
    );
    expect(domain.headers.get('content-type')).toContain('text/html');
  }, 30_000);

  it('the plumbing-shaped card requests still render and canonicalise', async () => {
    await stubSite();
    const card = await shopPage(new Request('https://vvslab.io/api/shop-page?__og=configurator&v=1'));
    expect(card.headers.get('content-type')).toBe('image/png');
    const stale = await shopPage(new Request('https://vvslab.io/api/shop-page?__og=configurator'));
    expect(stale.status).toBe(308);
    expect(stale.headers.get('location')).toBe('https://vvslab.io/og/configurator.png?v=1');
    // The demo shop card canonicalises to the configurator card.
    const demo = await shopPage(new Request('https://vvslab.io/api/shop-page?__og=shop&__slug=vvslab&v=1.0'));
    expect(demo.status).toBe(308);
    expect(demo.headers.get('location')).toBe('https://vvslab.io/og/configurator.png?v=1');
  }, 30_000);
});
