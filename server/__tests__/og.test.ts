import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as shopPage } from '../../api/shop-page';
import { VVSLAB_CONFIG } from '../../src/lib/tenant/vvslab';
import {
  buildShopNameMarkup,
  cardRenderableText,
  cleanCardText,
  estimateTextWidth,
  graphemes,
  layoutShopName,
  OG_VERSION,
  safeLogoUrl,
  shopOgImageUrl,
} from '../og';
import { INTER_TIGHT_TTF_BASE64 } from '../ogFont';
import { handleOgImage, renderNameLine, renderShopName } from '../ogImage';
import { seoHead } from '../seo';
import { shopHead } from '../shopPage';
import { TENANT_ZERO, type PublishedTenant } from '../tenants';

const SHELL = readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
const TEMPLATE = readFileSync(new URL('../../public/assets/vvs/og-vvslab.jpg', import.meta.url));
const LOGO_MARK = readFileSync(new URL('../../public/assets/vvs/logo-mark.png', import.meta.url));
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

/** A transparent logo: a coloured shape with clear margin on every side. */
const transparentLogo = (width: number, height: number, colour = '#171512') =>
  sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="${width * 0.1}" y="${height * 0.2}" width="${width * 0.8}" height="${height * 0.6}" fill="${colour}"/></svg>`,
        ),
      },
    ])
    .png()
    .toBuffer();

/** An opaque baked-background logo: coloured shape on a white rectangle. */
const bakedLogo = (width: number, height: number, colour = '#d92626') =>
  sharp({ create: { width, height, channels: 4, background: '#ffffff' } })
    .composite([
      {
        input: Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="${width * 0.25}" y="${height * 0.25}" width="${width * 0.5}" height="${height * 0.5}" fill="${colour}"/></svg>`,
        ),
      },
    ])
    .png()
    .toBuffer();

/** Serves the real static template and a transparent logo from memory. */
async function assetFetch(overrides: Record<string, () => Promise<Response>> = {}) {
  const logo = await transparentLogo(400, 160);
  const calls: string[] = [];
  const cookies: (string | null)[] = [];
  const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url.toString());
    cookies.push(new Headers(init?.headers).get('cookie'));
    const override = overrides[url.pathname] ?? overrides[url.host];
    if (override) return override();
    if (url.pathname === '/assets/vvs/og-vvslab.jpg')
      return new Response(new Uint8Array(TEMPLATE), { headers: { 'content-type': 'image/jpeg' } });
    return new Response(new Uint8Array(logo), { headers: { 'content-type': 'image/png' } });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls, cookies };
}

type Region = { x0: number; x1: number; y0: number; y1: number };

/** Bounding box + count of pixels matching `match` in a region. */
async function pixelBox(
  image: Buffer,
  match: (r: number, g: number, b: number) => boolean,
  region: Region = { x0: 0, x1: 1200, y0: 0, y1: 630 },
) {
  const { data, info } = await sharp(image).raw().toBuffer({ resolveWithObject: true });
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let count = 0;
  for (let y = region.y0; y < region.y1; y += 1)
    for (let x = region.x0; x < region.x1; x += 1) {
      const i = (y * info.width + x) * info.channels;
      if (match(data[i], data[i + 1], data[i + 2])) {
        count += 1;
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  return { count, minX, maxX, minY, maxY };
}

const inkBox = (image: Buffer, region?: Region) =>
  pixelBox(image, (r, g, b) => r < 90 && g < 90 && b < 90, region);
const redBox = (image: Buffer, region?: Region) =>
  pixelBox(image, (r, g, b) => r > 180 && g < 90 && b < 90, region);

/**
 * Mean / p99 absolute channel difference against the template, outside the
 * brand zone (top-left, above the headline and left of the model) where the
 * shop logo/name legitimately draw.
 */
async function templateDiff(card: Buffer) {
  const [a, b] = await Promise.all([
    sharp(card).raw().toBuffer({ resolveWithObject: true }),
    sharp(TEMPLATE).raw().toBuffer({ resolveWithObject: true }),
  ]);
  const diffs: number[] = [];
  for (let y = 0; y < 630; y += 1)
    for (let x = 0; x < 1200; x += 1) {
      if (x < 560 && y < 200) continue;
      const i = (y * 1200 + x) * a.info.channels;
      const j = (y * 1200 + x) * b.info.channels;
      diffs.push(Math.abs(a.data[i] - b.data[j]), Math.abs(a.data[i + 1] - b.data[j + 1]), Math.abs(a.data[i + 2] - b.data[j + 2]));
    }
  diffs.sort((p, q) => p - q);
  return {
    mean: diffs.reduce((sum, d) => sum + d, 0) / diffs.length,
    p99: diffs[Math.floor(diffs.length * 0.99)],
  };
}

const renderShop = async (
  brand: Partial<PublishedTenant['config']['brand']> = {},
  overrides: Record<string, () => Promise<Response>> = {},
) => {
  const { fetchImpl, calls } = await assetFetch(overrides);
  const response = await handleOgImage('og-shop', 'icebox', {
    origin: ORIGIN,
    fetchImpl,
    getTenant: async () => ({ ok: true, tenant: shopTenant(brand) }),
  });
  return { response, calls, bytes: Buffer.from(await response.arrayBuffer()) };
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('og card URLs', () => {
  it('are pretty JPEGs, versioned by design and published config', () => {
    expect(OG_VERSION).toBe(3);
    expect(shopOgImageUrl(ORIGIN, 'icebox', 7)).toBe('https://vvslab.io/og/shop/icebox.jpg?v=3.7');
    expect(shopOgImageUrl(ORIGIN, 'icebox', 8)).not.toBe(shopOgImageUrl(ORIGIN, 'icebox', 7));
  });

  it('route through the existing shop-page function with plumbing-only params', () => {
    const vercel = JSON.parse(readFileSync(new URL('../../vercel.json', import.meta.url), 'utf8'));
    const rewrites = Object.fromEntries(
      vercel.rewrites.map((r: { source: string; destination: string }) => [r.source, r.destination]),
    );
    expect(rewrites['/og/shop/:slug.jpg']).toBe('/api/shop-page?__og=shop&__slug=:slug');
    // Legacy routes stay for links already shared.
    expect(rewrites['/og/shop/:slug.png']).toBe('/api/shop-page?__og=shop-png&__slug=:slug');
    expect(rewrites['/og/configurator.png']).toBe('/api/shop-page?__og=configurator');
    // Every page rewrite pins __og empty, so a visitor-added __og duplicates
    // the plumbing value and is never honoured as a card request.
    for (const source of ['/b/:slug', '/b/:slug/:path*', '/configurator', '/signup', '/privacy', '/terms', '/sitemap.xml', '/robots.txt', '/llms.txt'])
      expect(rewrites[source], source).toContain('__og=');
  });
});

describe('og heads', () => {
  it('shop head carries the dynamic JPEG card with type, size, alt and twitter image', () => {
    const out = shopHead(SHELL, shopTenant({ name: 'Gold & "Co" <Grillz>' }), ORIGIN);
    expect(out).toContain('<meta property="og:image" content="https://vvslab.io/og/shop/icebox.jpg?v=3.7" />');
    expect(out).toContain('<meta property="og:image:type" content="image/jpeg" />');
    expect(out).toContain('<meta property="og:image:width" content="1200" />');
    expect(out).toContain('<meta property="og:image:height" content="630" />');
    expect(out).toContain('property="og:image:alt" content="Gold &amp; &quot;Co&quot; &lt;Grillz&gt;: custom grillz in 3D.');
    expect(out).toContain('<meta name="twitter:image" content="https://vvslab.io/og/shop/icebox.jpg?v=3.7" />');
    expect(out).toContain('name="twitter:image:alt"');
    expect(out.match(/property="og:image"/g)).toHaveLength(1);
  });

  it('the demo and configurator point at the static card exactly, never a dynamic one', () => {
    const demo = shopHead(SHELL, TENANT_ZERO, ORIGIN, `${ORIGIN}/configurator`);
    expect(demo).toContain('<meta property="og:image" content="https://vvslab.io/assets/vvs/og-vvslab.jpg" />');
    expect(demo).toContain('<meta property="og:image:type" content="image/jpeg" />');
    expect(demo).toContain('<meta name="twitter:image" content="https://vvslab.io/assets/vvs/og-vvslab.jpg" />');
    expect(demo).not.toContain('/og/');
    for (const route of ['configurator', 'signup', 'privacy', 'terms'] as const) {
      const html = seoHead(SHELL, route);
      expect(html, route).toContain('<meta property="og:image" content="https://vvslab.io/assets/vvs/og-vvslab.jpg" />');
      expect(html, route).toContain('<meta property="og:image:type" content="image/jpeg" />');
      expect(html, route).toContain('<meta property="og:image:width" content="1200" />');
      expect(html, route).toContain('<meta property="og:image:height" content="630" />');
      expect(html, route).toContain('property="og:image:alt"');
      expect(html, route).toContain('<meta name="twitter:image" content="https://vvslab.io/assets/vvs/og-vvslab.jpg" />');
      expect(html, route).not.toContain('/og/');
    }
  });

  it('fixture and offboarded heads point at the static card the handler serves', () => {
    for (const tenant of [
      shopTenant({}, { kind: 'fixture', status: 'live' }),
      shopTenant({}, { kind: 'shop', status: 'offboarded' }),
    ]) {
      const out = shopHead(SHELL, tenant, ORIGIN);
      expect(out, tenant.kind + tenant.status).toContain(
        '<meta property="og:image" content="https://vvslab.io/assets/vvs/og-vvslab.jpg" />',
      );
      expect(out).toContain('property="og:image:alt" content="VVS Lab: two-tone gold grillz in 3D.');
      expect(out).not.toContain('/og/shop/');
    }
    // Paused shops still preview as themselves.
    const paused = shopHead(SHELL, shopTenant({}, { status: 'paused' }), ORIGIN);
    expect(paused).toContain('/og/shop/icebox.jpg?v=3.7');
  });
});

describe('shop name layout and escaping', () => {
  it('one line at brand scale, two lines smaller for long names, ellipsised at the limit', () => {
    expect(layoutShopName('Vault Nine')).toEqual({ lines: ['Vault Nine'], fontSize: 40, lineHeight: 47 });
    const long = layoutShopName('Gold Grillz Kings of Atlanta Georgia');
    expect(long.lines).toEqual(['Gold Grillz Kings of', 'Atlanta Georgia']);
    expect(long.fontSize).toBe(36);
    const huge = layoutShopName('The Absolutely Incredible Diamond Grillz Emporium of Atlanta Georgia International');
    expect(huge.lines.length).toBeLessThanOrEqual(2);
    expect(huge.fontSize).toBeLessThan(36);
    for (const line of huge.lines) expect(estimateTextWidth(line, huge.fontSize)).toBeLessThanOrEqual(430);
    const oneWord = layoutShopName('Supercalifragilisticexpialidociousgrillzemporiuminternational');
    expect(oneWord.lines.length).toBeLessThanOrEqual(2);
    for (const line of oneWord.lines) expect(estimateTextWidth(line, oneWord.fontSize)).toBeLessThanOrEqual(430);
    // Beside a logo the column narrows and the name shrinks/wraps to fit it.
    const besideLogo = layoutShopName('Vault Nine Grillz', 278);
    expect(besideLogo.lines.length).toBeLessThanOrEqual(2);
    for (const line of besideLogo.lines)
      expect(estimateTextWidth(line, besideLogo.fontSize)).toBeLessThanOrEqual(278);
  });

  it('measures symbols at their real advances and splits by grapheme', () => {
    // Inter Tight SemiBold advances: @ 0.96em, % 0.81em, & 0.63em, — 1.0em,
    // © 0.88em, digits up to 0.63em. Factors must sit above all of them.
    expect(estimateTextWidth('@', 100)).toBeGreaterThanOrEqual(100);
    expect(estimateTextWidth('%', 100)).toBeGreaterThanOrEqual(85);
    expect(estimateTextWidth('&', 100)).toBeGreaterThanOrEqual(68);
    expect(estimateTextWidth('—', 100)).toBeGreaterThanOrEqual(104);
    expect(estimateTextWidth('©', 100)).toBeGreaterThanOrEqual(92);
    expect(estimateTextWidth('0123456789', 100)).toBeGreaterThanOrEqual(640);
    expect(graphemes('🇺🇸é👑')).toEqual(['🇺🇸', 'é', '👑']);
    const names = [
      'CaféCrèmeBrûléeGrillzEmporiumInternational',
      '🇺🇸🇺🇸🇺🇸 Grillz 👑👑👑 Kings ✨✨✨ Atlanta',
      '@@@@ %%%% &&&& $$$$ ####',
    ];
    for (const name of names) {
      const layout = layoutShopName(name);
      expect(layout.lines.length, name).toBeLessThanOrEqual(2);
      for (const line of layout.lines) {
        expect(estimateTextWidth(line, layout.fontSize), `${name} / ${line}`).toBeLessThanOrEqual(430);
        expect(line, name).not.toMatch(/[\u0300-\u036f]$/u);
        expect(line, name).not.toMatch(/[\ud800-\udbff]$/u);
      }
    }
  });

  it('keeps only glyphs the embedded font has: emoji and non-Latin omitted, accents folded', () => {
    // The explicit safe behaviour: never tofu, never a system-font fallback.
    expect(cardRenderableText('Vault ✨💎 Nine 👑')).toBe('Vault Nine');
    expect(cardRenderableText('🇺🇸 Grillz 🇺🇸')).toBe('Grillz');
    expect(cardRenderableText('東京 Grillz 大阪')).toBe('Grillz');
    expect(cardRenderableText('مجوهرات الذهب والفضة')).toBe('');
    expect(cardRenderableText('한국그릴즈')).toBe('');
    expect(cardRenderableText('Золото Grillz')).toBe('Grillz');
    // Latin-1 accents stay; Latin Extended folds to the base letter.
    expect(cardRenderableText('Café Crème Œuvre')).toBe('Café Crème Œuvre');
    expect(cardRenderableText('Čelik Ğrillz İce Łódź')).toBe('Celik Grillz Ice Lódz');
    // Nothing renderable left: the generic line, beside the logo if any.
    expect(layoutShopName('مجوهرات الذهب').lines).toEqual(['Custom grillz']);
    expect(layoutShopName('✨💎👑').lines).toEqual(['Custom grillz']);
    // The alt text still carries the shop's real name.
    const out = shopHead(SHELL, shopTenant({ name: 'مجوهرات الذهب' }), ORIGIN);
    expect(out).toContain('og:image:alt" content="مجوهرات الذهب: custom grillz in 3D.');
  });

  it('strips bidi and zero-width controls, escapes markup, draws nothing but the name', () => {
    expect(cleanCardText('Gold\u202eevil\u2066 Grillz\u200b\u200d\ufeff Kings\u061c')).toBe('Goldevil Grillz Kings');
    const markup = buildShopNameMarkup('</span><script>alert(1)</script> & "Co"');
    expect(markup).not.toContain('<script>');
    expect(markup).toContain('&lt;/span&gt;');
    expect(markup).toContain('&amp; &quot;Co&quot;');
    // No pill, accent, footer or invented price/review on the card.
    expect(markup).not.toContain('<rect');
    expect(markup).not.toMatch(/★|stars|reviews|powered by|instant quote/i);
  });
});

describe('embedded Inter Tight actually renders (font proof)', () => {
  it('embeds a static SemiBold TTF, not the variable woff2', () => {
    const ttf = Buffer.from(INTER_TIGHT_TTF_BASE64, 'base64');
    // TrueType magic; an SVG @font-face woff2 was the previous, ignored path.
    expect([...ttf.subarray(0, 4)]).toEqual([0x00, 0x01, 0x00, 0x00]);
    expect(ttf.length).toBeGreaterThan(30_000);
    expect(ttf.length).toBeLessThan(60_000);
    // Name table carries the family (UTF-16BE) Pango matches on.
    expect(ttf.includes(Buffer.from('Inter Tight', 'utf16le').swap16())).toBe(true);
  });

  it('draws Vault Nine at Inter Tight metrics, not a system sans', async () => {
    // Known Inter Tight SemiBold at 40px: 183px ink wide, ~2,600 ink px.
    // Liberation Sans (the old silent fallback) measures 190px / ~1,990px;
    // tofu on a fontless box measures ~98px / ~360px. Either failure mode
    // trips these bounds.
    const line = await renderNameLine('Vault Nine', 40);
    expect(line.width).toBeGreaterThanOrEqual(180);
    expect(line.width).toBeLessThanOrEqual(186);
    const { data, info } = await sharp(line.png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let ink = 0;
    for (let i = 3; i < data.length; i += info.channels) if (data[i] > 10) ink += 1;
    expect(ink).toBeGreaterThan(2400);
    // A symbol-heavy name is measured after drawing and shrunk to fit.
    const symbols = await renderShopName('@ Gold % Co & Sons — ©', 430);
    for (const rendered of symbols.lines) expect(rendered.width).toBeLessThanOrEqual(430);
  }, 30_000);

  it('renders with an empty fontconfig, and only because of the font file', () => {
    // A fresh process with no system fonts at all (the Vercel shape):
    // with the embedded font file the name draws at Inter Tight metrics;
    // without it, it collapses to tofu. This is the test that would have
    // caught the ignored @font-face.
    const dir = mkdtempSync(join(tmpdir(), 'og-font-proof-'));
    const fontPath = join(dir, 'inter-tight-600.ttf');
    writeFileSync(fontPath, Buffer.from(INTER_TIGHT_TTF_BASE64, 'base64'));
    writeFileSync(join(dir, 'fonts.conf'), '<?xml version="1.0"?><fontconfig></fontconfig>');
    const sharpUrl = new URL('../../node_modules/sharp/dist/index.mjs', import.meta.url).href;
    const script = `
      import sharp from ${JSON.stringify(sharpUrl)};
      const [markup, fontfile] = process.argv.slice(1);
      const text = { text: markup, font: 'Inter Tight 40', rgba: true, dpi: 72 };
      if (fontfile) text.fontfile = fontfile;
      const png = await sharp({ text }).png().toBuffer();
      const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      let ink = 0;
      for (let i = 3; i < data.length; i += info.channels) if (data[i] > 10) ink += 1;
      console.log(JSON.stringify({ width: info.width, height: info.height, ink }));
    `;
    const run = (fontfile: string) =>
      JSON.parse(
        execFileSync(process.execPath, ['--input-type=module', '-e', script, buildShopNameMarkup('Vault Nine'), fontfile], {
          encoding: 'utf8',
          env: {
            ...process.env,
            FONTCONFIG_FILE: join(dir, 'fonts.conf'),
            FONTCONFIG_PATH: dir,
            XDG_CACHE_HOME: dir,
            HOME: dir,
          },
        }),
      ) as { width: number; height: number; ink: number };
    const withFont = run(fontPath);
    expect(withFont.height).toBe(48); // anchor-pinned line box at 40px
    expect(withFont.width).toBeGreaterThanOrEqual(228);
    expect(withFont.width).toBeLessThanOrEqual(234);
    expect(withFont.ink).toBeGreaterThan(2400);
    const withoutFont = run('');
    expect(withoutFont.ink).toBeLessThan(1000);
    expect(withoutFont.width).toBeLessThan(withFont.width - 60);
  }, 30_000);
});

describe('template preservation (pixels)', () => {
  it('name-only card: template untouched outside the brand zone, name in its place', async () => {
    const { response, bytes } = await renderShop({ name: 'Vault Nine' });
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    const meta = await sharp(bytes).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'jpeg']);
    // JPEG-sized, not PNG-sized: scrapers keep it.
    expect(bytes.length).toBeLessThan(300 * 1024);
    const diff = await templateDiff(bytes);
    expect(diff.mean).toBeLessThan(2);
    expect(diff.p99).toBeLessThan(12);
    // The shop name sits where "VVS Lab" was; the old brand is gone (ink
    // starts at the name, well inside the old brand's span).
    const name = await inkBox(bytes, { x0: 0, x1: 560, y0: 40, y1: 200 });
    expect(name.count).toBeGreaterThan(500);
    // Ink at the template brand's margin and cap line, Inter Tight width.
    expect(name.minX).toBeGreaterThanOrEqual(70);
    expect(name.minX).toBeLessThanOrEqual(75);
    expect(name.maxX).toBeGreaterThanOrEqual(248);
    expect(name.maxX).toBeLessThanOrEqual(262);
    expect(name.minY).toBeGreaterThanOrEqual(69);
    expect(name.minY).toBeLessThanOrEqual(76);
    expect(name.maxY).toBeLessThan(110);
  }, 30_000);

  it('transparent logo sits unboxed at the mark size, name after it', async () => {
    const { bytes } = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(LOGO_MARK), { headers: { 'content-type': 'image/png' } }),
      },
    );
    const diff = await templateDiff(bytes);
    expect(diff.mean).toBeLessThan(2);
    // Name ink starts right of the ~86px logo, not at the margin.
    const name = await inkBox(bytes, { x0: 150, x1: 560, y0: 40, y1: 200 });
    expect(name.minX).toBeGreaterThanOrEqual(160);
    expect(name.minX).toBeLessThanOrEqual(185);
    // No white box around the logo: the dotted background shows through.
    const white = await pixelBox(bytes, (r, g, b) => r > 252 && g > 252 && b > 252, {
      x0: 60,
      x1: 170,
      y0: 52,
      y1: 116,
    });
    expect(white.count).toBeLessThan(200);
  }, 30_000);

  it('opaque baked-background logos are skipped; transparent ones are drawn', async () => {
    const baked = await bakedLogo(400, 160);
    const skipped = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(baked), { headers: { 'content-type': 'image/png' } }),
      },
    );
    expect(skipped.response.headers.get('cache-control')).toContain('s-maxage=86400');
    expect((await redBox(skipped.bytes, { x0: 0, x1: 560, y0: 40, y1: 200 })).count).toBe(0);
    const name = await inkBox(skipped.bytes, { x0: 0, x1: 560, y0: 40, y1: 200 });
    expect(name.minX).toBeLessThanOrEqual(78);

    const transparent = await transparentLogo(400, 160, '#d92626');
    const drawn = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(transparent), { headers: { 'content-type': 'image/png' } }),
      },
    );
    const red = await redBox(drawn.bytes, { x0: 0, x1: 560, y0: 40, y1: 200 });
    expect(red.count).toBeGreaterThan(100);
    expect(red.minX).toBeGreaterThanOrEqual(68);
    expect(red.maxY - red.minY).toBeLessThanOrEqual(40);
  }, 30_000);

  it('long, emoji, CJK and RTL names stay in the brand zone (pixels)', async () => {
    for (const name of [
      'Gold Grillz Kings of Atlanta Georgia',
      '東京グリルズ ✨💎👑 大阪',
      'مجوهرات الذهب والفضة',
      'The Absolutely Incredible Diamond Grillz Emporium of Atlanta',
    ]) {
      const { bytes } = await renderShop({ name });
      const ink = await inkBox(bytes, { x0: 0, x1: 700, y0: 40, y1: 260 });
      expect(ink.count, name).toBeGreaterThan(0);
      expect(ink.minX, name).toBeGreaterThanOrEqual(60);
      // Clear of the model (x~560) and the headline (y~308).
      expect(ink.maxX, name).toBeLessThan(560);
      expect(ink.maxY, name).toBeLessThan(200);
      const diff = await templateDiff(bytes);
      expect(diff.mean, name).toBeLessThan(2);
    }
  }, 30_000);

  it('never enlarges a small transparent logo', async () => {
    const small = await transparentLogo(20, 10, '#d92626');
    const { bytes } = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(small), { headers: { 'content-type': 'image/png' } }),
      },
    );
    const red = await redBox(bytes, { x0: 0, x1: 300, y0: 40, y1: 200 });
    expect(red.count).toBeGreaterThan(0);
    expect(red.maxX - red.minX + 1).toBeLessThanOrEqual(22);
    expect(red.maxY - red.minY + 1).toBeLessThanOrEqual(12);
  }, 30_000);
  it('padded transparent logo places at full brand size (trim before fit)', async () => {
    // 800x200 artwork centred on a 2000x2000 transparent canvas: placed
    // ~140x35, not shrunk with its padding to ~61x15.
    const padded = await sharp({
      create: { width: 2000, height: 2000, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="2000"><rect x="600" y="900" width="800" height="200" fill="#d92626"/></svg>',
          ),
        },
      ])
      .png()
      .toBuffer();
    const { bytes } = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(padded), { headers: { 'content-type': 'image/png' } }),
      },
    );
    const red = await redBox(bytes, { x0: 0, x1: 560, y0: 40, y1: 200 });
    expect(red.maxX - red.minX + 1).toBeGreaterThanOrEqual(135);
    expect(red.maxX - red.minX + 1).toBeLessThanOrEqual(142);
    expect(red.maxY - red.minY + 1).toBeGreaterThanOrEqual(32);
    expect(red.maxY - red.minY + 1).toBeLessThanOrEqual(38);
  }, 30_000);

  it('semi-transparent and inset baked backgrounds are skipped, not boxed', async () => {
    const fixtures: [string, Buffer][] = [
      // White background at alpha ~200 over the whole canvas.
      [
        'semi-transparent background',
        await sharp({
          create: { width: 400, height: 160, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0.78 } },
        })
          .composite([
            {
              input: Buffer.from(
                '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="160"><rect x="150" y="55" width="100" height="50" fill="#d92626"/></svg>',
              ),
            },
          ])
          .png()
          .toBuffer(),
      ],
      // Opaque white rectangle inset in transparent margin, artwork inside.
      [
        'inset white rectangle',
        await sharp({
          create: { width: 400, height: 160, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
        })
          .composite([
            {
              input: Buffer.from(
                '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="160"><rect x="40" y="20" width="320" height="120" fill="#ffffff"/><rect x="150" y="55" width="100" height="50" fill="#d92626"/></svg>',
              ),
            },
          ])
          .png()
          .toBuffer(),
      ],
    ];
    for (const [label, logo] of fixtures) {
      const { response, bytes } = await renderShop(
        { name: 'Vault Nine', logo: SUPABASE_LOGO },
        {
          'abc123.supabase.co': async () =>
            new Response(new Uint8Array(logo), { headers: { 'content-type': 'image/png' } }),
        },
      );
      expect(response.headers.get('cache-control'), label).toContain('s-maxage=86400');
      expect((await redBox(bytes, { x0: 0, x1: 560, y0: 40, y1: 200 })).count, label).toBe(0);
      const name = await inkBox(bytes, { x0: 0, x1: 560, y0: 40, y1: 200 });
      expect(name.minX, label).toBeLessThanOrEqual(78);
    }
  }, 30_000);

  it('white and fully transparent logos are skipped; a white logo with a dark outline is drawn', async () => {
    const white = await transparentLogo(400, 160, '#ffffff');
    const skipped = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(white), { headers: { 'content-type': 'image/png' } }),
      },
    );
    // Name at the margin: the invisible logo did not push it right.
    expect((await inkBox(skipped.bytes, { x0: 0, x1: 560, y0: 40, y1: 200 })).minX).toBeLessThanOrEqual(78);

    const empty = await sharp({
      create: { width: 400, height: 160, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .png()
      .toBuffer();
    const emptyCard = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(empty), { headers: { 'content-type': 'image/png' } }),
      },
    );
    expect((await inkBox(emptyCard.bytes, { x0: 0, x1: 560, y0: 40, y1: 200 })).minX).toBeLessThanOrEqual(78);

    const outlined = await sharp({
      create: { width: 400, height: 160, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([
        {
          input: Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="160"><rect x="40" y="32" width="320" height="96" fill="#ffffff" stroke="#171512" stroke-width="14"/></svg>',
          ),
        },
      ])
      .png()
      .toBuffer();
    const drawn = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(outlined), { headers: { 'content-type': 'image/png' } }),
      },
    );
    // Name sits right of the ~127px logo.
    expect((await inkBox(drawn.bytes, { x0: 190, x1: 560, y0: 40, y1: 200 })).minX).toBeGreaterThanOrEqual(195);
  }, 30_000);

  it('non-Latin and emoji names render the safe fallback, pixel-identical to it', async () => {
    const arabic = await renderShop({ name: 'مجوهرات الذهب والفضة' });
    const generic = await renderShop({ name: 'Custom grillz' });
    expect(arabic.bytes.equals(generic.bytes)).toBe(true);
    const emoji = await renderShop({ name: 'Vault ✨💎 Nine 👑' });
    const plain = await renderShop({ name: 'Vault Nine' });
    expect(emoji.bytes.equals(plain.bytes)).toBe(true);
    const cjk = await renderShop({ name: '東京 Grillz 大阪' });
    const latin = await renderShop({ name: 'Grillz' });
    expect(cjk.bytes.equals(latin.bytes)).toBe(true);
  }, 30_000);

  it('a wrong-size template fails to the static card instead of patching blind', async () => {
    const wrong = await sharp({
      create: { width: 800, height: 800, channels: 3, background: '#f8f7f3' },
    })
      .jpeg()
      .toBuffer();
    const { response, bytes } = await renderShop(
      { name: 'Vault Nine' },
      {
        '/assets/vvs/og-vvslab.jpg': async () =>
          new Response(new Uint8Array(wrong), { headers: { 'content-type': 'image/jpeg' } }),
      },
    );
    // Static fallback on the retry cache, transcoded to card size, with no
    // shop name patched onto a template whose geometry does not match.
    expect(response.headers.get('cache-control')).toContain('s-maxage=300');
    const meta = await sharp(bytes).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'jpeg']);
    expect((await inkBox(bytes, { x0: 0, x1: 560, y0: 40, y1: 200 })).count).toBe(0);
  }, 30_000);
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
      'https://vvslab.io/og/shop/icebox.jpg',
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
  it('renders a 1200x630 JPEG for a shop, logo included, with card caching', async () => {
    const { fetchImpl, calls } = await assetFetch();
    const tenant = shopTenant({ logo: SUPABASE_LOGO });
    const response = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/jpeg');
    expect(response.headers.get('cache-control')).toContain('s-maxage=86400');
    expect(response.headers.get('x-robots-tag')).toBeNull();
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'jpeg']);
    expect(calls.some((call) => call.includes('abc123.supabase.co'))).toBe(true);
    expect(calls.some((call) => call.endsWith('/assets/vvs/og-vvslab.jpg'))).toBe(true);
    expect(calls.some((call) => call.includes('/assets/posters/'))).toBe(false);
  }, 30_000);

  it('serves the legacy .png shop route transcoded to PNG', async () => {
    const { fetchImpl } = await assetFetch();
    const response = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      format: 'png',
      versionParams: ['3.7'],
      getTenant: async () => ({ ok: true, tenant: shopTenant() }),
    });
    expect(response.headers.get('content-type')).toBe('image/png');
    const meta = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'png']);
  }, 30_000);

  it('/og/configurator.png serves the static card as PNG, whatever version it carries', async () => {
    for (const versionParams of [undefined, [], ['1'], ['2'], ['garbage']]) {
      const { fetchImpl } = await assetFetch();
      const getTenant = vi.fn(async () => ({ ok: false, reason: 'not_found' }) as const);
      const response = await handleOgImage('og-configurator', null, {
        origin: ORIGIN,
        fetchImpl,
        versionParams,
        getTenant,
      });
      expect(response.status, JSON.stringify(versionParams)).toBe(200);
      expect(response.headers.get('content-type')).toBe('image/png');
      // No version in the URL, so a shorter cache than versioned shop cards.
      expect(response.headers.get('cache-control')).toContain('s-maxage=3600,');
      expect(getTenant).not.toHaveBeenCalled();
      const bytes = Buffer.from(await response.arrayBuffer());
      const meta = await sharp(bytes).metadata();
      expect([meta.width, meta.height, meta.format]).toEqual([1200, 630, 'png']);
      // The static card itself, brand and all.
      expect((await templateDiff(bytes)).mean).toBeLessThan(1);
    }
  }, 30_000);

  it('never fetches an unsafe logo; the card renders name-only', async () => {
    const { fetchImpl, calls } = await assetFetch();
    for (const logo of ['https://169.254.169.254/latest/meta-data/', 'https://vvslab.io/og/shop/icebox.jpg', '/api/tenant']) {
      const tenant = shopTenant({ logo });
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant }),
      });
      expect(response.headers.get('content-type'), logo).toBe('image/jpeg');
      expect(response.headers.get('cache-control'), logo).toContain('s-maxage=86400');
    }
    expect(calls.join(' ')).not.toContain('169.254');
    expect(calls.some((call) => new URL(call).pathname.startsWith('/og/'))).toBe(false);
    expect(calls.some((call) => new URL(call).pathname.startsWith('/api/'))).toBe(false);
  }, 30_000);

  it('does not follow a logo redirect off the allowlist, including to /og or /api', async () => {
    for (const location of [
      'https://169.254.169.254/logo.png',
      'https://vvslab.io/og/shop/icebox.jpg',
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
      expect(response.headers.get('content-type'), location).toBe('image/jpeg');
      // A refused redirect is deterministic: normal card caching.
      expect(response.headers.get('cache-control'), location).toContain('s-maxage=86400');
      const fetched = calls.map((call) => new URL(call).pathname);
      expect(fetched.some((path) => path.startsWith('/og/') || path.startsWith('/api/')), location).toBe(false);
      expect(calls.join(' '), location).not.toContain('169.254');
    }
  }, 30_000);

  it('does not follow a template redirect to /api or /og; the static path is the last resort', async () => {
    for (const location of ['/api/tenant?slug=icebox', '/og/shop/icebox.jpg', 'https://evil.example/template.jpg']) {
      const { fetchImpl, calls } = await assetFetch({
        '/assets/vvs/og-vvslab.jpg': async () =>
          new Response(null, { status: 302, headers: { location } }),
      });
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        getTenant: async () => ({ ok: true, tenant: shopTenant() }),
      });
      expect(response.status, location).toBe(302);
      expect(response.headers.get('location'), location).toBe('/assets/vvs/og-vvslab.jpg');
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
    expect(stale.headers.get('location')).toBe('https://build.shop.example/og/shop/icebox.jpg?v=3.7');
    const card = await handleOgImage('og-shop', 'icebox', {
      origin,
      fetchImpl,
      versionParams: ['3.7'],
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: '/assets/logo.png' }) }),
    });
    expect(card.headers.get('content-type')).toBe('image/jpeg');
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
    expect(response.headers.get('content-type')).toBe('image/jpeg');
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
      expect(response.headers.get('content-type'), label).toBe('image/jpeg');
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

  it('fetches template and logo in parallel under one overall deadline', async () => {
    const logo = await transparentLogo(400, 160);
    const started: string[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchImpl = (async (input: string | URL | Request) => {
      const url = new URL(String(input));
      started.push(url.pathname);
      await gate;
      const body = url.pathname === '/assets/vvs/og-vvslab.jpg' ? TEMPLATE : logo;
      return new Response(new Uint8Array(body), {
        headers: { 'content-type': url.pathname.endsWith('.jpg') ? 'image/jpeg' : 'image/png' },
      });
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
    expect(response.headers.get('content-type')).toBe('image/jpeg');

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
    expect(timedOut.headers.get('content-type')).toBe('image/jpeg');
    expect(timedOut.headers.get('cache-control')).toContain('s-maxage=300');
  }, 30_000);

  it('skips an opaque EXIF-rotated JPEG logo instead of boxing it', async () => {
    // Landscape pixels, EXIF orientation 6 (display portrait), no alpha:
    // a baked-background logo, so the card is name-only either way.
    const rotated = await sharp({ create: { width: 200, height: 100, channels: 3, background: '#d92626' } })
      .jpeg()
      .toBuffer()
      .then((jpeg) => sharp(jpeg).withMetadata({ orientation: 6 }).jpeg().toBuffer());
    const { bytes } = await renderShop(
      { name: 'Vault Nine', logo: SUPABASE_LOGO },
      {
        'abc123.supabase.co': async () =>
          new Response(new Uint8Array(rotated), { headers: { 'content-type': 'image/jpeg' } }),
      },
    );
    expect((await redBox(bytes, { x0: 0, x1: 560, y0: 40, y1: 200 })).count).toBe(0);
  }, 30_000);

  it('serves fixture and offboarded shops the exact static card, paused shops their card, all noindex', async () => {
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
      expect(response.headers.get('content-type'), tenant.kind + tenant.status).toBe('image/jpeg');
      expect(response.headers.get('x-robots-tag')).toBe('noindex');
      // Only the static card was fetched: no logo, no branded card.
      expect(calls).toEqual([`${ORIGIN}/assets/vvs/og-vvslab.jpg`]);
      // Exact static bytes.
      expect(Buffer.from(await response.arrayBuffer()).equals(TEMPLATE)).toBe(true);
    }
    const { fetchImpl, calls } = await assetFetch();
    const paused = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant: shopTenant({ logo: SUPABASE_LOGO }, { status: 'paused' }) }),
    });
    expect(paused.headers.get('content-type')).toBe('image/jpeg');
    expect(paused.headers.get('x-robots-tag')).toBe('noindex');
    expect(paused.headers.get('cache-control')).toContain('s-maxage=86400');
    expect(calls.some((call) => call.includes('supabase.co'))).toBe(true);
  }, 30_000);

  it('redirects the demo card to the static card', async () => {
    const { fetchImpl, calls } = await assetFetch();
    const response = await handleOgImage('og-shop', 'vvslab', {
      origin: ORIGIN,
      fetchImpl,
      versionParams: ['1.0'],
      getTenant: async () => ({ ok: true, tenant: TENANT_ZERO }),
    });
    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('https://vvslab.io/assets/vvs/og-vvslab.jpg');
    expect(calls).toEqual([]);
  });

  it('validates ?v= and redirects to the canonical card URL', async () => {
    const tenant = shopTenant();
    for (const versionParams of [[], ['2.7'], ['3.6'], ['3.7', '3.7'], ['https://evil.example/x']]) {
      const { fetchImpl, calls } = await assetFetch();
      const response = await handleOgImage('og-shop', 'icebox', {
        origin: ORIGIN,
        fetchImpl,
        versionParams,
        getTenant: async () => ({ ok: true, tenant }),
      });
      expect(response.status, JSON.stringify(versionParams)).toBe(308);
      expect(response.headers.get('location')).toBe('https://vvslab.io/og/shop/icebox.jpg?v=3.7');
      expect(calls).toEqual([]);
    }
    const { fetchImpl } = await assetFetch();
    const ok = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      versionParams: ['3.7'],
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
  }, 30_000);

  it('falls back to the exact static card for unknown or invalid slugs', async () => {
    const { fetchImpl } = await assetFetch();
    const getTenant = vi.fn(async () => ({ ok: false, reason: 'not_found' }) as const);
    const unknown = await handleOgImage('og-shop', 'no-such-shop', { origin: ORIGIN, fetchImpl, getTenant });
    expect(unknown.headers.get('content-type')).toBe('image/jpeg');
    expect(unknown.headers.get('cache-control')).toContain('s-maxage=300');
    expect(unknown.headers.get('x-robots-tag')).toBe('noindex');
    expect(Buffer.from(await unknown.arrayBuffer()).equals(TEMPLATE)).toBe(true);

    getTenant.mockClear();
    const invalid = await handleOgImage('og-shop', '../etc', { origin: ORIGIN, fetchImpl, getTenant });
    expect(invalid.headers.get('content-type')).toBe('image/jpeg');
    expect(invalid.headers.get('x-robots-tag')).toBe('noindex');
    expect(getTenant).not.toHaveBeenCalled();

    // A database outage is transient: generic card, retry cache, indexable.
    const unavailable = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: false, reason: 'unavailable' }),
    });
    expect(unavailable.headers.get('content-type')).toBe('image/jpeg');
    expect(unavailable.headers.get('x-robots-tag')).toBeNull();
  }, 30_000);

  it('falls back to the static card when rendering fails, and redirects if even that fails', async () => {
    const tenant = shopTenant();
    let templateCalls = 0;
    const { fetchImpl } = await assetFetch({
      '/assets/vvs/og-vvslab.jpg': async () => {
        templateCalls += 1;
        // The render's template fetch fails; the fallback's succeeds.
        return templateCalls === 1
          ? new Response('down', { status: 500 })
          : new Response(new Uint8Array(TEMPLATE), { headers: { 'content-type': 'image/jpeg' } });
      },
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const fallback = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl,
      getTenant: async () => ({ ok: true, tenant }),
    });
    expect(fallback.headers.get('content-type')).toBe('image/jpeg');
    expect(fallback.headers.get('cache-control')).toContain('s-maxage=300');
    expect(fallback.headers.get('x-robots-tag')).toBeNull();
    expect(Buffer.from(await fallback.arrayBuffer()).equals(TEMPLATE)).toBe(true);

    // A paused shop's render failure keeps its noindex on the fallback.
    let pausedCalls = 0;
    const { fetchImpl: pausedFetch } = await assetFetch({
      '/assets/vvs/og-vvslab.jpg': async () => {
        pausedCalls += 1;
        return pausedCalls === 1
          ? new Response('down', { status: 500 })
          : new Response(new Uint8Array(TEMPLATE), { headers: { 'content-type': 'image/jpeg' } });
      },
    });
    const pausedFallback = await handleOgImage('og-shop', 'icebox', {
      origin: ORIGIN,
      fetchImpl: pausedFetch,
      getTenant: async () => ({ ok: true, tenant: shopTenant({}, { status: 'paused' }) }),
    });
    expect(pausedFallback.headers.get('x-robots-tag')).toBe('noindex');
    expect(pausedFallback.headers.get('cache-control')).toContain('s-maxage=300');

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

  it('the plumbing-shaped card requests still serve and canonicalise', async () => {
    await stubSite();
    // Backward-compatible configurator card: the static card as PNG.
    const card = await shopPage(new Request('https://vvslab.io/api/shop-page?__og=configurator&v=1'));
    expect(card.status).toBe(200);
    expect(card.headers.get('content-type')).toBe('image/png');
    // The demo shop card canonicalises to the static card, .jpg and legacy .png alike.
    for (const plumbing of ['__og=shop', '__og=shop-png']) {
      const demo = await shopPage(
        new Request(`https://vvslab.io/api/shop-page?${plumbing}&__slug=vvslab&v=1.0`),
      );
      expect(demo.status, plumbing).toBe(308);
      expect(demo.headers.get('location'), plumbing).toBe('https://vvslab.io/assets/vvs/og-vvslab.jpg');
    }
  }, 30_000);
});
