import { HOLDER_POSTER, posterFor } from '../src/lib/poster.js';
import { builderVersionOf } from '../src/lib/tenant/builderVersion.js';
import { defaultSet, defaultTooth } from '../src/lib/tenant/catalog.js';
import { OG_HEIGHT, OG_WIDTH, shopOgAlt, shopOgImageUrl, STATIC_OG_ALT, STATIC_OG_PATH } from './og.js';
import { escape, seoHead, shopSummary } from './seo.js';
import { publicTenant, TENANT_ZERO, type PublishedTenant } from './tenants.js';

// Shop pages are client-rendered, so link previews (iMessage, IG, WhatsApp)
// would all show VVS Lab. This rewrites the head of index.html for /b/<slug>
// with the shop's own title, description and image.

/** JSON for an inline <script>: nothing in it can close the tag or start markup. */
const inlineJson = (value: unknown) =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);

const setTag = (html: string, pattern: RegExp, tag: string) => (pattern.test(html) ? html.replace(pattern, () => tag) : html.replace('</head>', () => `    ${tag}\n  </head>`));

// The new builder's loading frame as HTML, so the holder is on screen with the page and not after the app's
// code: the same markup and placement as CreatorShell (which React then replaces in place, nothing moves).
// Constant text only: nothing from the shop goes in.
const SHELL_STYLE =
  "position:relative;overflow:hidden;min-height:100svh;display:grid;place-items:center;background-color:#f8f7f4;background-image:radial-gradient(rgba(0,0,0,.03) 1px,transparent 1px);background-size:4px 4px";
const HOLDER_STYLE =
  'position:absolute;left:50%;transform:translateX(-50%);top:60px;width:min(102.4vw,1100px);height:min(52svh,560px);object-fit:contain;user-select:none;pointer-events:none';
/** The holder goes in front of whatever the root holds (the crawlers' summary): React clears both when it starts. */
const holderShell = (src: string) =>
  `<div id="root"><main aria-busy="true" aria-label="Loading the builder" style="${SHELL_STYLE}"><img src="${src}" alt="" aria-hidden="true" fetchpriority="high" decoding="async" style="${HOLDER_STYLE}" /></main>`;

/** The opening still, fetched with the page. */
const preloadStill = (html: string, src: string) => html.replace('</head>', `    <link rel="preload" as="image" href="${src}" fetchpriority="high" />\n  </head>`);

/**
 * The shop's public config, so the builder starts without waiting on /api/tenant.
 * This page is cached for minutes; the app still asks /api/tenant and takes its answer if it differs.
 */
const inlineConfig = (html: string, tenant: PublishedTenant) =>
  html.replace('</head>', () => `    <script id="vvs-tenant" type="application/json">${inlineJson(publicTenant(tenant))}</script>\n  </head>`);

/**
 * /configurator: VVS Lab's own page, opening like a shop's: the holder on screen and the published prices in the
 * page. The bundled demo is what the app starts from anyway, so it isn't repeated here.
 */
export function configuratorPage(html: string, tenant: PublishedTenant | null): string {
  const out = preloadStill(seoHead(html, 'configurator').replace('<div id="root">', () => holderShell(HOLDER_POSTER)), HOLDER_POSTER);
  return tenant && tenant !== TENANT_ZERO ? inlineConfig(out, tenant) : out;
}

export function shopHead(html: string, tenant: PublishedTenant, origin: string, pageUrl?: string): string {
  const name = tenant.config.brand.name;
  const title = `Design your custom grillz · ${name}`;
  const description = `Build your grillz in 3D, see the price and try your exact set on with your camera, from ${name}.`;
  const logo = tenant.config.brand.logo;
  const logoUrl = logo ? (logo.startsWith('http') ? logo : `${origin}${logo.startsWith('/') ? '' : '/'}${logo}`) : null;
  // The share image is the shop's dynamic card (server/og.ts): the static
  // template with the shop's logo/name in place of the VVS Lab brand,
  // versioned by the published config. The demo canonicalises to
  // /configurator, so it shares that page's static card exactly. Fixture
  // and offboarded shops are served the static card by the card handler,
  // so their head points at it directly with its alt — not at a dynamic
  // URL whose pixels and alt would disagree.
  const staticCard = tenant.kind === 'demo' || tenant.kind === 'fixture' || tenant.status === 'offboarded';
  const image = staticCard ? `${origin}${STATIC_OG_PATH}` : shopOgImageUrl(origin, tenant.slug, tenant.version);
  const imageAlt = staticCard ? STATIC_OG_ALT : shopOgAlt(name);
  const url = pageUrl ?? `${origin}/b/${tenant.slug}`;
  let out = html;
  // The home shell's structured data describes VVS Lab, not this shop.
  out = out.replace(/\s*<script id="vvs-jsonld"[^>]*>[\s\S]*?<\/script>/, '');
  out = shopSummary(out, name);
  out = setTag(out, /<title>[^<]*<\/title>/, `<title>${escape(title)}</title>`);
  out = setTag(out, /<meta\s+name="description"[^>]*>/, `<meta name="description" content="${escape(description)}" />`);
  out = setTag(out, /<meta\s+property="og:title"[^>]*>/, `<meta property="og:title" content="${escape(title)}" />`);
  out = setTag(out, /<meta\s+property="og:description"[^>]*>/, `<meta property="og:description" content="${escape(description)}" />`);
  out = setTag(out, /<meta\s+property="og:image"[^>]*>/, `<meta property="og:image" content="${escape(image)}" />`);
  out = setTag(out, /<meta\s+property="og:image:type"[^>]*>/, '<meta property="og:image:type" content="image/jpeg" />');
  out = setTag(out, /<meta\s+property="og:image:width"[^>]*>/, `<meta property="og:image:width" content="${OG_WIDTH}" />`);
  out = setTag(out, /<meta\s+property="og:image:height"[^>]*>/, `<meta property="og:image:height" content="${OG_HEIGHT}" />`);
  out = setTag(out, /<meta\s+property="og:image:alt"[^>]*>/, `<meta property="og:image:alt" content="${escape(imageAlt)}" />`);
  out = setTag(out, /<meta\s+property="og:url"[^>]*>/, `<meta property="og:url" content="${escape(url)}" />`);
  out = setTag(out, /<meta\s+property="og:site_name"[^>]*>/, `<meta property="og:site_name" content="${escape(name)}" />`);
  out = setTag(out, /<meta\s+name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${escape(title)}" />`);
  out = setTag(out, /<meta\s+name="twitter:image"[^>]*>/, `<meta name="twitter:image" content="${escape(image)}" />`);
  out = setTag(out, /<meta\s+name="twitter:image:alt"[^>]*>/, `<meta name="twitter:image:alt" content="${escape(imageAlt)}" />`);
  out = setTag(out, /<meta\s+name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${escape(description)}" />`);
  out = setTag(out, /<link\s+rel="canonical"[^>]*>/, `<link rel="canonical" href="${escape(url)}" />`);
  // The logo is the largest thing in the header; fetch it alongside the JS instead of after it.
  if (logoUrl) out = out.replace('</head>', `    <link rel="preload" as="image" href="${escape(logoUrl)}" fetchpriority="high" />\n  </head>`);
  // The still the builder opens on (src/lib/poster.ts): on screen before the 3D model is. The new builder
  // opens on the empty holder; the old one on a still of the shop's default set, which the app's loading
  // frame reads from this tag to show straight away.
  const builder = builderVersionOf(tenant.config);
  // Which builder the page will open (the loading frame reads it before any code runs: CreatorShell).
  out = out.replace('</head>', `    <meta name="vvs-builder" content="${builder}" />\n  </head>`);
  const poster = builder === 'v2' ? HOLDER_POSTER : posterFor(defaultTooth(tenant.config.catalog), defaultSet(tenant.config.catalog, tenant.config.pricing));
  if (builder === 'v2') out = out.replace('<div id="root">', () => holderShell(HOLDER_POSTER));
  // The old builder's classic serif headings: the font with the page, so they don't change shape once it lands.
  if (builder === 'v1' && tenant.config.brand.fontPair === 'serif-classic')
    out = out.replace('</head>', '    <link rel="preload" href="/fonts/instrument-serif.woff2" as="font" type="font/woff2" crossorigin />\n  </head>');
  if (poster) out = preloadStill(out, poster);
  return inlineConfig(out, tenant);
}

/**
 * A shop on its own domain: the same head, the domain's root as the canonical
 * URL, and a marker telling the app which shop to render at "/".
 */
export function customDomainHead(html: string, tenant: PublishedTenant, origin: string): string {
  const out = shopHead(html, tenant, origin, `${origin}/`);
  return out.replace('</head>', `    <meta name="vvs-shop" content="${escape(tenant.slug)}" />\n  </head>`);
}
