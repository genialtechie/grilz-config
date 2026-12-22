import { usableAccent } from '../src/lib/tenant/theme.js';

// Dynamic Open Graph cards (1200x630) for shop pages and /configurator.
//
// This module is pure: URL shapes, text layout, the SVG the card is drawn
// from, and which logo URLs may be fetched server-side. Rendering lives in
// server/ogImage.ts (sharp), dynamically imported by api/shop-page.ts only
// on the /og/* routes so ordinary page loads never pay for it.
//
// The endpoint is slug-lookup only: the card's text comes from the shop's
// published config, never from a query parameter, so the URL cannot be used
// to mint a branded card carrying arbitrary text.

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
/** Bump when the card design changes; it is part of every card URL. */
export const OG_VERSION = 1;
export const STATIC_OG_PATH = '/assets/vvs/og-vvslab.jpg';

/** Same shape tenants.ts accepts; duplicated so this module stays pure. */
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const isOgSlug = (slug: string) => SLUG.test(slug);

/**
 * A shop's card URL. The published-config version rides along, so publishing
 * a new name/logo/accent mints a fresh URL and link previews pick it up
 * instead of serving the CDN's copy of the old card.
 */
export const shopOgImageUrl = (origin: string, slug: string, version: number) =>
  `${origin}/og/shop/${encodeURIComponent(slug)}.png?v=${OG_VERSION}.${version}`;

export const configuratorOgImageUrl = (origin: string) => `${origin}/og/configurator.png?v=${OG_VERSION}`;

// Bidi overrides/isolates, directional marks and zero-width controls can
// reorder or hide parts of a shop name on the card (and in its alt text),
// so they never reach the SVG. This also drops ZWJ/ZWNJ: an emoji sequence
// renders as its separate emoji and is measured that way, rather than
// trusting a joiner to keep it one glyph wide.
const BIDI_OR_ZERO_WIDTH =
  /[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

/** Shop names are capped at 60 chars by the config schema; still, strip controls. */
export const cleanCardText = (value: string) =>
  value
    .replace(BIDI_OR_ZERO_WIDTH, '')
    // eslint-disable-next-line no-control-regex -- stripping C0/C1 controls is the point
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const shopOgAlt = (name: string) =>
  `${cleanCardText(name)}: custom grillz in 3D. Design yours and see an instant quote as you build.`;

export const CONFIGURATOR_OG_ALT =
  'VVS Lab: custom grillz in 3D. Design yours and see your price instantly.';

export const STATIC_OG_ALT = 'VVS Lab: two-tone gold grillz in 3D. Design your grillz in 3D.';

/** Text going into the card SVG: nothing in it can start markup. */
export const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

// --- Title layout ------------------------------------------------------------
// The text column is ~520px wide (x=72, so text ends by x=592, before the
// grillz visual). Names wrap onto up to three lines and the type shrinks
// until they fit both the column width and the vertical region between the
// header (logo chip or eyebrow) and the pill; a name that still doesn't fit
// is ellipsised rather than spilling over the visual, the subtitle or the pill.

const TITLE_MAX_WIDTH = 520;
const TITLE_SIZES = [84, 76, 68, 60, 52, 44, 38] as const;
const TITLE_MAX_LINES = 3;
/** The pill sits at y=516; the subtitle's descenders must clear it. */
const REGION_BOTTOM = 504;
/** Title block (line boxes) + gap + two subtitle baselines + descender. */
const SUBTITLE_ALLOWANCE = 102;

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Grapheme clusters: a flag, a keycap or an accented letter is one unit. */
export const graphemes = (text: string): string[] =>
  [...segmenter.segment(text)].map((part) => part.segment);

/**
 * Conservative advance width of one grapheme cluster, as a share of the font
 * size. The card renders in Arial/Helvetica where available and a wider
 * fallback (DejaVu Sans bold measures ~0.52em per lowercase letter, ~1.17em
 * per emoji, ~0.98em per CJK glyph) where it is not, so every factor sits
 * above the measured advance: underestimating is what spills text.
 */
const graphemeFactor = (cluster: string) => {
  if (cluster === ' ') return 0.32;
  const first = cluster.codePointAt(0) ?? 0;
  // Emoji presentation: pictographs, flags (regional-indicator pairs) and
  // keycaps. A text-presentation symbol (©, ™) without U+FE0F stays narrow.
  if (
    first >= 0x1f000 ||
    (first >= 0x1f1e6 && first <= 0x1f1ff) ||
    cluster.includes('\u20e3') ||
    (cluster.includes('\ufe0f') && /\p{Extended_Pictographic}/u.test(cluster)) ||
    (first >= 0x2600 && first <= 0x27bf)
  )
    return 1.35;
  // Full-width scripts: CJK, kana, fullwidth forms, Hangul.
  if (
    /[\u1100-\u11ff\u2e80-\u9fff\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(cluster)
  )
    return 1.08;
  // RTL scripts: Arabic letters join and average ~0.65em; Hebrew ~0.6em.
  if (/\p{Script=Arabic}|\p{Script=Hebrew}/u.test(cluster)) return 0.8;
  // Complex scripts whose clusters carry vowel signs / conjuncts.
  if (
    /\p{Script=Devanagari}|\p{Script=Bengali}|\p{Script=Tamil}|\p{Script=Telugu}|\p{Script=Kannada}|\p{Script=Malayalam}|\p{Script=Thai}|\p{Script=Lao}|\p{Script=Khmer}|\p{Script=Myanmar}/u.test(
      cluster,
    )
  )
    return 0.88;
  const character = cluster[0];
  if ("iljI.,'’|!;:()[]".includes(character)) return 0.34;
  if ('mwMW'.includes(character)) return 0.98;
  if (/\p{Lu}/u.test(character)) return 0.76;
  if (character >= '0' && character <= '9') return 0.62;
  if (/\p{Ll}/u.test(character)) return 0.6;
  // A lone combining mark or anything unrecognised: assume it takes room.
  return 0.7;
};

export const estimateTextWidth = (text: string, fontSize: number) =>
  graphemes(text).reduce((width, cluster) => width + graphemeFactor(cluster) * fontSize, 0);

/** Longest grapheme prefix of `word` that fits the column, at least one cluster. */
function splitWord(word: string, fontSize: number): [string, string] {
  const clusters = graphemes(word);
  let width = 0;
  let cut = 0;
  while (cut < clusters.length) {
    const next = graphemeFactor(clusters[cut]) * fontSize;
    if (cut > 0 && width + next > TITLE_MAX_WIDTH) break;
    width += next;
    cut += 1;
  }
  return [clusters.slice(0, cut).join(''), clusters.slice(cut).join('')];
}

function wrapTitle(text: string, fontSize: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    // A single word wider than the column is hard-split, cluster by cluster,
    // so a flag or an accented letter is never torn in half.
    let rest = word;
    while (estimateTextWidth(rest, fontSize) > TITLE_MAX_WIDTH) {
      const [head, tail] = splitWord(rest, fontSize);
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(head);
      rest = tail;
    }
    if (!rest) continue;
    const candidate = line ? `${line} ${rest}` : rest;
    if (estimateTextWidth(candidate, fontSize) <= TITLE_MAX_WIDTH) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export type TitleLayout = {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  /** Top of the first title line box. */
  titleTop: number;
  /** Baseline of the first subtitle line. */
  subtitleY: number;
  regionTop: number;
  regionBottom: number;
};

/**
 * Region-aware title layout: the size is the largest at which the wrapped
 * name fits the column in at most three lines AND the title+subtitle block
 * fits between the header and the pill. A three-line ordinary name under a
 * logo chip therefore renders smaller instead of pushing the subtitle into
 * the pill (the old width-only layout overlapped at 84px).
 */
export function layoutTitle(raw: string, logoChip = false): TitleLayout {
  const text = cleanCardText(raw) || 'Custom grillz';
  // The logo chip (y=56, height 104) ends lower than the eyebrow text.
  const regionTop = logoChip ? 188 : 164;
  const regionHeight = REGION_BOTTOM - regionTop;
  const fits = (lines: string[], fontSize: number) =>
    lines.length <= TITLE_MAX_LINES &&
    lines.length * Math.round(fontSize * 1.04) + SUBTITLE_ALLOWANCE <= regionHeight;

  let lines: string[] = [];
  let fontSize: number = TITLE_SIZES[TITLE_SIZES.length - 1];
  for (const size of TITLE_SIZES) {
    fontSize = size;
    lines = wrapTitle(text, size);
    if (fits(lines, size)) break;
    if (size === TITLE_SIZES[TITLE_SIZES.length - 1]) {
      // Still too much at the smallest size: keep three lines, ellipsise.
      lines = lines.slice(0, TITLE_MAX_LINES);
      let last = graphemes(lines[TITLE_MAX_LINES - 1]);
      while (last.length > 1 && estimateTextWidth(`${last.join('')}…`, size) > TITLE_MAX_WIDTH)
        last = last.slice(0, -1);
      lines[TITLE_MAX_LINES - 1] = `${last.join('').trimEnd()}…`;
    }
  }
  const lineHeight = Math.round(fontSize * 1.04);
  const blockHeight = lines.length * lineHeight + SUBTITLE_ALLOWANCE;
  // Title + subtitle are centred as one block in the region.
  const titleTop = Math.floor(regionTop + Math.max(0, (regionHeight - blockHeight) / 2));
  const subtitleY = titleTop + lines.length * lineHeight + 48;
  return { lines, fontSize, lineHeight, titleTop, subtitleY, regionTop, regionBottom: REGION_BOTTOM };
}

// --- Card SVG ----------------------------------------------------------------

export type OgCard = {
  /** Small caps line above the title; omitted when a logo chip is drawn. */
  eyebrow?: string;
  title: string;
  subtitle: [string, string];
  pill: string;
  accent: string;
  /** Draw the empty logo chip; the renderer composites the logo into it. */
  logoChip: boolean;
  footer?: string;
};

/** Where the logo sits inside its chip (the renderer centres it here). */
export const LOGO_BOX = { x: 72, y: 56, width: 300, height: 104, innerWidth: 260, innerHeight: 72 };

const FALLBACK_ACCENT = '#ce4257';

export function buildOgSvg(card: OgCard): string {
  const accent = /^#[0-9a-f]{6}$/i.test(card.accent) ? usableAccent(card.accent) : FALLBACK_ACCENT;
  const { lines, fontSize, lineHeight, titleTop, subtitleY } = layoutTitle(card.title, card.logoChip);
  const titleLines = lines
    .map(
      (line, index) =>
        `<text x="72" y="${titleTop + fontSize + index * lineHeight}" font-size="${fontSize}" font-weight="700" letter-spacing="-1.5" fill="#171512">${escapeXml(line)}</text>`,
    )
    .join('');
  const pill = cleanCardText(card.pill);
  const pillWidth = Math.round(estimateTextWidth(pill, 28) + 64);
  const header = card.logoChip
    ? `<rect x="${LOGO_BOX.x}" y="${LOGO_BOX.y}" width="${LOGO_BOX.width}" height="${LOGO_BOX.height}" rx="24" fill="#ffffff" stroke="#e6e0d5" stroke-width="2"/>`
    : `<rect x="72" y="72" width="56" height="8" rx="4" fill="${accent}"/><text x="72" y="132" font-size="27" font-weight="700" letter-spacing="5" fill="${accent}">${escapeXml(cleanCardText(card.eyebrow ?? '').toUpperCase())}</text>`;
  const footer = card.footer
    ? `<text x="72" y="600" font-size="22" fill="#8a8378">${escapeXml(cleanCardText(card.footer))}</text>`
    : '';
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}" font-family="Arial, Helvetica, sans-serif">`,
    '<rect width="1200" height="630" fill="#f8f7f4"/>',
    `<circle cx="945" cy="320" r="305" fill="${accent}" opacity="0.1"/>`,
    header,
    titleLines,
    `<text x="72" y="${subtitleY}" font-size="34" fill="#57534b">${escapeXml(cleanCardText(card.subtitle[0]))}</text>`,
    `<text x="72" y="${subtitleY + 44}" font-size="34" fill="#57534b">${escapeXml(cleanCardText(card.subtitle[1]))}</text>`,
    `<rect x="72" y="516" width="${pillWidth}" height="58" rx="29" fill="${accent}"/>`,
    `<text x="${72 + pillWidth / 2}" y="554" font-size="28" font-weight="700" fill="#ffffff" text-anchor="middle">${escapeXml(pill)}</text>`,
    footer,
    '</svg>',
  ].join('');
}

// --- Logo fetching safety ------------------------------------------------------
// A shop's logo field is free text in the config, and the card renderer
// fetches it server-side, so it is an SSRF surface — including against
// ourselves: a logo pointing at /og/shop/<slug>.png would make the renderer
// fetch its own card endpoint, and /api/* is never an image we should pull.
// Host alone is therefore not enough; the PATH is allowlisted per host kind:
//   * platform hosts (vvslab.io / magpollo.com and subdomains) and
//     same-origin relative paths: /assets/* and /shops/* only;
//   * Supabase storage hosts: /storage/v1/object/public/tenant-assets/* only
//     (the bucket shop logos upload to, see src/admin/data.ts).
// /og and /api are denied explicitly on every hop, redirects included
// (ogImage.ts re-checks each hop against these same rules). Anything else
// renders the card without a logo.

const PLATFORM_HOSTS = ['vvslab.io', 'magpollo.com'];
const isPlatformLogoHost = (host: string) =>
  PLATFORM_HOSTS.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
const isSupabaseLogoHost = (host: string) => host.endsWith('.supabase.co');

/** Encoded separators/dots could be re-decoded downstream into a new path. */
const hasEncodedPathTrick = (pathname: string) => /%(?:2e|2f|5c)/i.test(pathname);

/** A real file path under the prefix: no empty, dot or dot-dot segments. */
function isFileUnder(pathname: string, prefix: string): boolean {
  if (hasEncodedPathTrick(pathname) || !pathname.startsWith(prefix)) return false;
  const rest = pathname.slice(prefix.length);
  if (!rest) return false;
  return rest.split('/').every((segment) => segment !== '' && segment !== '.' && segment !== '..');
}

/** /assets/* and /shops/* — the static trees a platform logo can live in. */
export const isPlatformAssetPath = (pathname: string) =>
  isFileUnder(pathname, '/assets/') || isFileUnder(pathname, '/shops/');

/** The public tenant-assets bucket — the only Supabase path a logo may use. */
export const isTenantAssetPath = (pathname: string) =>
  isFileUnder(pathname, '/storage/v1/object/public/tenant-assets/');

/** Our own dynamic routes are never image sources, on any host or hop. */
export const isDeniedImagePath = (pathname: string) =>
  pathname === '/og' ||
  pathname.startsWith('/og/') ||
  pathname === '/api' ||
  pathname.startsWith('/api/') ||
  hasEncodedPathTrick(pathname);

export function safeLogoUrl(logo: string | undefined, origin: string): URL | null {
  if (!logo) return null;
  const value = logo.trim();
  if (!value || value.length > 500 || /[\s\\]/.test(value)) return null;
  if (value.startsWith('/')) {
    // Same-origin static files only — never /og/*, /api/* or protocol-relative.
    if (value.startsWith('//')) return null;
    let url: URL;
    try {
      url = new URL(value, origin);
    } catch {
      return null;
    }
    if (isDeniedImagePath(url.pathname) || !isPlatformAssetPath(url.pathname)) return null;
    url.hash = '';
    return url;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.username || url.password) return null;
  if (url.port && url.port !== '443') return null;
  const host = url.hostname.toLowerCase();
  // IP literals, localhost and internal suffixes are never logo hosts; the
  // allowlist below already excludes them, this keeps the intent explicit.
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':') || host === 'localhost') return null;
  if (host.endsWith('.local') || host.endsWith('.internal')) return null;
  if (isDeniedImagePath(url.pathname)) return null;
  // Path allowlist per host kind: a platform URL may only name a static
  // asset, a Supabase URL only an uploaded tenant asset.
  if (isPlatformLogoHost(host)) {
    if (!isPlatformAssetPath(url.pathname)) return null;
  } else if (isSupabaseLogoHost(host)) {
    if (!isTenantAssetPath(url.pathname)) return null;
  } else {
    return null;
  }
  url.hash = '';
  return url;
}

/**
 * Whether one logo fetch hop (first request or any redirect) may proceed:
 * a static asset path on this origin — including a shop's custom domain,
 * which the absolute-URL allowlist cannot know about — or an allowlisted
 * absolute URL. /og and /api are denied on every hop, so a logo can never
 * make the renderer fetch a card or an API route, its own included.
 */
export function isFetchableLogoUrl(url: URL, origin: string): boolean {
  if (isDeniedImagePath(url.pathname)) return false;
  if (url.origin === new URL(origin).origin) return isPlatformAssetPath(url.pathname);
  return safeLogoUrl(url.toString(), origin) !== null;
}

/** Poster / static-card fetches: same-origin /assets/* only, every hop. */
export function isFetchableAssetUrl(url: URL, origin: string): boolean {
  if (isDeniedImagePath(url.pathname)) return false;
  return url.origin === new URL(origin).origin && isFileUnder(url.pathname, '/assets/');
}
