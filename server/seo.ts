// Route-aware SEO/AEO for the public VVS Lab pages.
//
// The app is a client-rendered SPA sharing one index.html shell. Shop pages
// already rewrite that shell server-side (server/shopPage.ts); this module
// does the same for VVS Lab's own public routes, so crawlers and AI answer
// engines that don't run JavaScript still get the right title, canonical,
// structured data and a truthful text summary per route. The summary lives
// in <noscript>: it matches what the rendered page says, and React replaces
// #root on mount, so JS visitors never see it.
//
// Facts here must stay true to the product: VVS Lab is design + instant
// quote only. It does not manufacture grillz and does not export STL or
// other production files. Grillz prices are set by each shop, so no price
// ranges are published here; the only price named is the shop plan, which
// matches the landing page copy ($149/mo after 14 days free, no card).

import { JEWELERS, PRICING, type Pair } from '../src/lib/sitePages.js';
import { OG_HEIGHT, OG_WIDTH, STATIC_OG_ALT, STATIC_OG_PATH } from './og.js';

export const SITE_ORIGIN = 'https://vvslab.io';

const escape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** JSON for an inline <script>: nothing in it can close the tag or start markup. */
const inlineJson = (value: unknown) =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, '0')}`);

const setTag = (html: string, pattern: RegExp, tag: string) =>
  pattern.test(html) ? html.replace(pattern, () => tag) : html.replace('</head>', () => `    ${tag}\n  </head>`);

export type SeoRoute = 'configurator' | 'jewelers' | 'pricing' | 'signup' | 'privacy' | 'terms';

type RouteSeo = {
  path: string;
  title: string;
  description: string;
  heading: string;
  summary: string[];
  /** Titled parts of the page, before its questions. */
  sections?: readonly { heading: string; lede?: string; items: readonly string[] }[];
  faq: readonly Pair[];
  /** The page shows these questions, so they may be marked up as an FAQ. */
  faqOnPage?: boolean;
};

const CONFIGURATOR_FAQ: [string, string][] = [
  [
    'How much do custom grillz cost?',
    'It depends on how many teeth, the metal, the stones, the style, and the pricing of the shop making them. Instead of a generic range, design yours in the builder and the quote updates as you build.',
  ],
  [
    'Do I need an account to design grillz on VVS Lab?',
    'No. Designing is free and needs no account. We only ask for your phone when you send a design or use AI, and we text you a code.',
  ],
  [
    'Does VVS Lab make my grillz?',
    'No. VVS Lab is the design and instant-quote tool. A jeweler makes your piece, and the mold, fit, production time and final order details are handled with that shop.',
  ],
  [
    'Can I download an STL or production file of my design?',
    "No. VVS Lab does not export STL or production files. The jeweler's making process stays theirs.",
  ],
  [
    'Is the price I see final?',
    "It's an estimate from the shop's real prices. The shop confirms the exact price after your fitting.",
  ],
];

export const ROUTE_SEO: Record<SeoRoute, RouteSeo> = {
  configurator: {
    path: '/configurator',
    title: 'Design Custom Grillz & See Your Price Instantly | VVS Lab',
    description:
      'Build your custom grillz online: pick your teeth, metal, style and stones and see the price update as you design. No account needed to start.',
    heading: 'How much do custom grillz cost? Build yours and see.',
    summary: [
      'Design custom grillz in 3D and see the price as you build. Pick your teeth, metal, style and stones, and the quote updates with every change.',
      'Prices are set by the shop making your grillz, so the builder prices your exact design instead of showing a generic range.',
    ],
    faq: CONFIGURATOR_FAQ,
  },
  // The words come from the pages themselves (src/lib/sitePages.ts).
  jewelers: {
    path: JEWELERS.path,
    title: JEWELERS.title,
    description: JEWELERS.description,
    heading: JEWELERS.heading,
    summary: [JEWELERS.lede, '14 days free, no card. Then $149 a month.'],
    sections: [
      { heading: JEWELERS.dms.heading, lede: JEWELERS.dms.lede, items: [] },
      { heading: JEWELERS.steps.heading, items: JEWELERS.steps.list.map(([title, note]) => `${title}. ${note}`) },
      { heading: JEWELERS.picks.heading, lede: JEWELERS.picks.lede, items: JEWELERS.picks.list.map(([, label]) => label) },
    ],
    faq: JEWELERS.faq,
    faqOnPage: true,
  },
  pricing: {
    path: PRICING.path,
    title: PRICING.title,
    description: PRICING.description,
    heading: PRICING.heading,
    summary: [PRICING.lede],
    sections: [
      { heading: `${PRICING.plan.name}: ${PRICING.plan.amount} ${PRICING.plan.per}`, lede: PRICING.plan.note, items: PRICING.plan.list },
      { heading: `${PRICING.shoppers.name}: ${PRICING.shoppers.amount.toLowerCase()}`, lede: PRICING.shoppers.note, items: [] },
      { heading: PRICING.how.heading, items: PRICING.how.list.map(([when, what]) => `${when}: ${what}`) },
    ],
    faq: PRICING.faq,
    faqOnPage: true,
  },
  signup: {
    path: '/signup',
    title: 'Sign Up for VVS Lab — Grillz Builder for Jewelers',
    description:
      'Create your VVS Lab shop so customers can design custom grillz and get instant quotes from your page. 14 days free, no card, then $149 a month.',
    heading: 'Put the grillz builder in your bio.',
    summary: [
      'VVS Lab gives your shop a builder link: customers design their set, see your price and send you the order with a studio photo.',
      'You set your metal, stone and per-tooth prices. 14 days free with no card, then $149 a month founding. Cancel any month.',
    ],
    faq: [
      ['Do I need a website?', 'No. The builder is its own link, so it works from your Instagram bio, a story or a DM. If you have a site, it can sit there too.'],
      ['Whose prices does it show?', 'Yours. You set your metal, stone and per-tooth prices, so the total a customer sees matches what you would quote.'],
      ['Is there a contract?', 'No. 14 days free with no card, then $149 a month founding. Cancel any month.'],
    ],
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy Policy | VVS Lab',
    description: 'How VVS Lab handles the information customers and jewelers share when designing grillz and running a shop.',
    heading: 'Privacy Policy',
    summary: ['How VVS Lab handles the information customers and jewelers share when designing grillz and running a shop.'],
    faq: [],
  },
  terms: {
    path: '/terms',
    title: 'Terms of Service | VVS Lab',
    description: 'The terms for jewelers using VVS Lab to offer custom grillz design and instant quotes to their customers.',
    heading: 'Terms of Service',
    summary: ['The terms for jewelers using VVS Lab to offer custom grillz design and instant quotes to their customers.'],
    faq: [],
  },
};

export const isSeoRoute = (value: string | null): value is SeoRoute => value !== null && Object.hasOwn(ROUTE_SEO, value);

function routeJsonLd(route: SeoRoute, seo: RouteSeo) {
  const graph: unknown[] = [
    {
      '@type': 'WebPage',
      '@id': `${SITE_ORIGIN}${seo.path}`,
      url: `${SITE_ORIGIN}${seo.path}`,
      name: seo.title,
      description: seo.description,
      isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
    },
  ];
  if (route === 'jewelers' || route === 'pricing') {
    graph.push({
      '@type': 'SoftwareApplication',
      name: 'VVS Lab',
      url: `${SITE_ORIGIN}/jewelers`,
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      description: JEWELERS.description,
      offers: { '@type': 'Offer', price: '149', priceCurrency: 'USD', url: `${SITE_ORIGIN}/pricing`, description: 'Per month for jewelers, after 14 days free with no card.' },
    });
  }
  // An FAQPage only where visitors can see the questions: search engines don't accept markup for hidden text, and the
  // configurator's and signup's answers are in the no-script summary alone.
  if (seo.faqOnPage) {
    graph.push({ '@type': 'FAQPage', mainEntity: seo.faq.map(([name, text]) => ({ '@type': 'Question', name, acceptedAnswer: { '@type': 'Answer', text } })) });
  }
  if (route === 'configurator') {
    graph.push({
      '@type': 'WebApplication',
      name: 'VVS Lab grillz builder',
      url: `${SITE_ORIGIN}/configurator`,
      applicationCategory: 'DesignApplication',
      operatingSystem: 'Web',
      description: seo.description,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD', description: 'Free to design; grillz prices are set by the shop making them.' },
    });
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}

const navLinks = [
  ['/', 'VVS Lab home'],
  ['/configurator', 'Design custom grillz and see your price'],
  ['/jewelers', 'Grillz builder software for jewelers'],
  ['/pricing', 'Pricing for jewelers'],
  ['/signup', 'Start a free trial'],
  ['/privacy', 'Privacy Policy'],
  ['/terms', 'Terms of Service'],
] as const;

function noscriptSummary(
  heading: string,
  summary: readonly string[],
  faq: readonly Pair[],
  links: readonly (readonly [string, string])[] = navLinks,
  sections: NonNullable<RouteSeo['sections']> = [],
): string {
  const paragraphs = summary.map((line) => `        <p>${escape(line)}</p>`).join('\n');
  const questions = faq
    .map(([question, answer]) => `        <h2>${escape(question)}</h2>\n        <p>${escape(answer)}</p>`)
    .join('\n');
  const parts = sections
    .map(({ heading: title, lede, items }) =>
      [
        `        <h2>${escape(title)}</h2>`,
        lede ? `        <p>${escape(lede)}</p>` : '',
        items.length ? `        <ul>${items.map((item) => `<li>${escape(item)}</li>`).join('')}</ul>` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n');
  const linkItems = links.map(([href, label]) => `          <li><a href="${href}">${escape(label)}</a></li>`).join('\n');
  return [
    '      <noscript>',
    '        <main>',
    `          <h1>${escape(heading)}</h1>`,
    paragraphs,
    parts,
    questions,
    '          <nav><ul>',
    linkItems,
    '          </ul></nav>',
    '        </main>',
    '      </noscript>',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Puts a page's own summary in #root, in place of the shell's (or an empty root). Matched on the root's own
 * contents, not on what follows it: Vite moves the app's script into <head>, so in the built page nothing does.
 */
export const fillRoot = (html: string, summary: string) =>
  html.replace(/<div id="root">(?:\s*<noscript>[\s\S]*?<\/noscript>\s*)?<\/div>/, () => `<div id="root">\n${summary}\n    </div>`);

/** Replaces the shell's head + noscript summary with one public route's own. */
export function seoHead(html: string, route: SeoRoute): string {
  const seo = ROUTE_SEO[route];
  const url = `${SITE_ORIGIN}${seo.path}`;
  let out = html;
  out = setTag(out, /<title>[^<]*<\/title>/, `<title>${escape(seo.title)}</title>`);
  out = setTag(out, /<meta\s+name="description"[^>]*>/, `<meta name="description" content="${escape(seo.description)}" />`);
  out = setTag(out, /<meta\s+property="og:title"[^>]*>/, `<meta property="og:title" content="${escape(seo.title)}" />`);
  out = setTag(out, /<meta\s+property="og:description"[^>]*>/, `<meta property="og:description" content="${escape(seo.description)}" />`);
  out = setTag(out, /<meta\s+property="og:url"[^>]*>/, `<meta property="og:url" content="${escape(url)}" />`);
  // Every public route, configurator included, shares the static card
  // exactly as it is. The full og:image set is written here so it never
  // depends on what the shell happened to carry.
  const image = { url: `${SITE_ORIGIN}${STATIC_OG_PATH}`, type: 'image/jpeg', alt: STATIC_OG_ALT };
  out = setTag(out, /<meta\s+property="og:image"[^>]*>/, `<meta property="og:image" content="${escape(image.url)}" />`);
  out = setTag(out, /<meta\s+property="og:image:type"[^>]*>/, `<meta property="og:image:type" content="${image.type}" />`);
  out = setTag(out, /<meta\s+property="og:image:width"[^>]*>/, `<meta property="og:image:width" content="${OG_WIDTH}" />`);
  out = setTag(out, /<meta\s+property="og:image:height"[^>]*>/, `<meta property="og:image:height" content="${OG_HEIGHT}" />`);
  out = setTag(out, /<meta\s+property="og:image:alt"[^>]*>/, `<meta property="og:image:alt" content="${escape(image.alt)}" />`);
  out = setTag(out, /<meta\s+name="twitter:image"[^>]*>/, `<meta name="twitter:image" content="${escape(image.url)}" />`);
  out = setTag(out, /<meta\s+name="twitter:image:alt"[^>]*>/, `<meta name="twitter:image:alt" content="${escape(image.alt)}" />`);
  out = setTag(out, /<meta\s+name="twitter:title"[^>]*>/, `<meta name="twitter:title" content="${escape(seo.title)}" />`);
  out = setTag(out, /<meta\s+name="twitter:description"[^>]*>/, `<meta name="twitter:description" content="${escape(seo.description)}" />`);
  out = setTag(out, /<link\s+rel="canonical"[^>]*>/, `<link rel="canonical" href="${escape(url)}" />`);
  const jsonLd = `    <script id="vvs-jsonld" type="application/ld+json">${inlineJson(routeJsonLd(route, seo))}</script>`;
  out = /<script id="vvs-jsonld"[^>]*>[\s\S]*?<\/script>/.test(out)
    ? out.replace(/<script id="vvs-jsonld"[^>]*>[\s\S]*?<\/script>/, () => jsonLd)
    : out.replace('</head>', `${jsonLd}\n  </head>`);
  const summary = noscriptSummary(seo.heading, seo.summary, seo.faq, navLinks, seo.sections);
  return fillRoot(out, summary);
}

/** A shop page's own crawlable summary, replacing the home shell's. */
export function shopSummary(html: string, shopName: string): string {
  const summary = noscriptSummary(
    `Design your custom grillz with ${shopName}`,
    [
      `Build your grillz in 3D with ${shopName}, see the price as you design, and send the shop your exact design.`,
      'The price depends on how many teeth, the metal, the stones and the style. The shop confirms the exact price after your fitting.',
    ],
    [],
    [
      [`${SITE_ORIGIN}/configurator`, 'Design custom grillz and see your price'],
      [`${SITE_ORIGIN}/privacy`, 'Privacy Policy'],
      [`${SITE_ORIGIN}/terms`, 'Terms of Service'],
    ],
  );
  return fillRoot(html, summary);
}

// --- Sitemap ---------------------------------------------------------------

export type SitemapEntry = { loc: string; lastmod?: string };

export const STATIC_SITEMAP: SitemapEntry[] = [
  { loc: `${SITE_ORIGIN}/` },
  { loc: `${SITE_ORIGIN}/configurator` },
  { loc: `${SITE_ORIGIN}/jewelers` },
  { loc: `${SITE_ORIGIN}/pricing` },
  { loc: `${SITE_ORIGIN}/signup` },
  { loc: `${SITE_ORIGIN}/privacy` },
  { loc: `${SITE_ORIGIN}/terms` },
];

const xmlEscape = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

export function sitemapXml(entries: SitemapEntry[]): string {
  const urls = entries
    .map((entry) => {
      const lastmod = entry.lastmod ? `\n    <lastmod>${xmlEscape(entry.lastmod)}</lastmod>` : '';
      return `  <url>\n    <loc>${xmlEscape(entry.loc)}</loc>${lastmod}\n  </url>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

export type SitemapShopRow = {
  slug: string;
  status: string;
  kind: string;
  plan?: string | null;
  trial_ends_at?: string | null;
  billing_status?: string | null;
  published_version?: number | null;
  tenant_configs?: { version: number; published_at: string | null }[];
};

/**
 * Which shops belong in the vvslab.io sitemap: live shops with a published
 * config whose canonical URL is vvslab.io/b/<slug>. Paused, offboarded,
 * trial-expired, demo and fixture shops stay out, and so do shops with an
 * active custom domain — /b/<slug> 308-redirects there, and sitemaps must
 * list only canonical 200 URLs.
 */
export function sitemapShops(
  rows: SitemapShopRow[],
  customDomainSlugs: Set<string>,
  trialExpired: (row: SitemapShopRow) => boolean,
): SitemapEntry[] {
  return rows
    .filter(
      (row) =>
        row.status === 'live' &&
        row.kind === 'shop' &&
        row.slug !== 'vvslab' &&
        !customDomainSlugs.has(row.slug) &&
        !trialExpired(row),
    )
    .map((row) => {
      const published = row.tenant_configs?.find((config) => config.version === row.published_version);
      const lastmod = published?.published_at ? published.published_at.slice(0, 10) : undefined;
      return { loc: `${SITE_ORIGIN}/b/${row.slug}`, ...(lastmod ? { lastmod } : {}) };
    });
}

// --- robots.txt / llms.txt -------------------------------------------------

/**
 * Private routes carry X-Robots-Tag: noindex (vercel.json) instead of a
 * robots Disallow: a disallowed URL is never fetched, so its noindex would
 * never be seen. AI search bots are allowed on purpose — they are how the
 * site gets cited in AI answers.
 */
export function robotsTxt(sitemapUrl: string): string {
  return [
    'User-agent: *',
    'Allow: /',
    '',
    'User-agent: OAI-SearchBot',
    'Allow: /',
    '',
    'User-agent: Claude-SearchBot',
    'Allow: /',
    '',
    'User-agent: PerplexityBot',
    'Allow: /',
    '',
    `Sitemap: ${sitemapUrl}`,
    '',
  ].join('\n');
}

export function llmsTxt(): string {
  return [
    '# VVS Lab',
    '',
    '> VVS Lab is an AI grillz design and instant-quote builder for consumers and jewelers. Customers design custom grillz online and see the price as they build; jewelers set their own prices and receive the design. VVS Lab does not manufacture grillz and does not export STL or production files.',
    '',
    '## Pages',
    '',
    `- [VVS Lab](${SITE_ORIGIN}/): what VVS Lab is, for jewelers and customers`,
    `- [Design custom grillz](${SITE_ORIGIN}/configurator): build a set and see the price instantly, no account needed`,
    `- [For jewelers](${SITE_ORIGIN}/jewelers): grillz builder software for jewelers, how it works and common questions`,
    `- [Pricing](${SITE_ORIGIN}/pricing): what it costs jewelers after the free trial; free for customers`,
    `- [Sign up](${SITE_ORIGIN}/signup): jewelers create a shop with its own builder link`,
    `- [Privacy Policy](${SITE_ORIGIN}/privacy)`,
    `- [Terms of Service](${SITE_ORIGIN}/terms)`,
    '',
  ].join('\n');
}
