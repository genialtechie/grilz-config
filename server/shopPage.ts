import { posterFor } from '../src/lib/poster.js';
import { defaultSet, defaultTooth } from '../src/lib/tenant/catalog.js';
import { OG_HEIGHT, OG_WIDTH, shopOgAlt, shopOgImageUrl, STATIC_OG_ALT, STATIC_OG_PATH } from './og.js';
import { shopSummary } from './seo.js';
import { publicTenant, type PublishedTenant } from './tenants.js';

// Shop pages are client-rendered, so link previews (iMessage, IG, WhatsApp)
// would all show VVS Lab. This rewrites the head of index.html for /b/<slug>
// with the shop's own title, description and image.

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** JSON for an inline <script>: nothing in it can close the tag or start markup. */
const inlineJson = (value: unknown) =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);

const setTag = (html: string, pattern: RegExp, tag: string) => (pattern.test(html) ? html.replace(pattern, () => tag) : html.replace('</head>', () => `    ${tag}\n  </head>`));

export function shopHead(html: string, tenant: PublishedTenant, origin: string, pageUrl?: string): string {
  const name = tenant.config.brand.name;
  const title = `Design your custom grillz · ${name}`;
  const description = `Build your grillz in 3D, see the price and get a studio photo of your exact set from ${name}.`;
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
  // The still of the set the builder opens on (src/lib/poster.ts): on screen before the 3D model is.
  // The app's loading frame reads this tag to show it straight away (BuilderShell).
  const poster = posterFor(defaultTooth(tenant.config.catalog), defaultSet(tenant.config.catalog, tenant.config.pricing));
  if (poster) out = out.replace('</head>', `    <link rel="preload" as="image" href="${poster}" fetchpriority="high" />\n  </head>`);
  // The shop's public config, so the builder starts without waiting on /api/tenant.
  // This page is cached for minutes; the app still asks /api/tenant and takes its answer if it differs.
  out = out.replace('</head>', () => `    <script id="vvs-tenant" type="application/json">${inlineJson(publicTenant(tenant))}</script>\n  </head>`);
  return out;
}

/**
 * A shop on its own domain: the same head, the domain's root as the canonical
 * URL, and a marker telling the app which shop to render at "/".
 */
export function customDomainHead(html: string, tenant: PublishedTenant, origin: string): string {
  const out = shopHead(html, tenant, origin, `${origin}/`);
  return out.replace('</head>', `    <meta name="vvs-shop" content="${escape(tenant.slug)}" />\n  </head>`);
}
