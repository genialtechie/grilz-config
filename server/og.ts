// Dynamic Open Graph cards (1200x630) for shop pages.
//
// The shop card IS the static VVS Lab card (public/assets/vvs/og-vvslab.jpg:
// off-white dotted background, black "Design your grillz in 3D." headline,
// grey subcopy, cropped two-tone grillz model on the right) with exactly one
// change: the small "VVS Lab" brand at the top-left is covered by a cloned
// patch of the card's own dotted background and replaced by the shop's logo
// (unboxed, only when it has real transparency) and/or name in the same
// spot, at the same scale. Nothing else is drawn — no accent colour, pill,
// button, footer or poster. The configurator and demo pages point at the
// static card itself; /og/configurator.png stays as a backward-compatible
// route serving that same static card.
//
// This module is pure: URL shapes, name layout, the Pango markup the name
// is drawn from, and which logo URLs may be fetched server-side. Rendering
// lives in server/ogImage.ts (sharp), dynamically imported by api/shop-page.ts only
// on the /og/* routes so ordinary page loads never pay for it.
//
// The endpoint is slug-lookup only: the card's text comes from the shop's
// published config, never from a query parameter, so the URL cannot be used
// to mint a branded card carrying arbitrary text.

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;
/** Bump when the card design changes; it is part of every card URL. */
export const OG_VERSION = 3;
export const STATIC_OG_PATH = '/assets/vvs/og-vvslab.jpg';

/** Same shape tenants.ts accepts; duplicated so this module stays pure. */
const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
export const isOgSlug = (slug: string) => SLUG.test(slug);

/**
 * A shop's card URL. The published-config version rides along, so publishing
 * a new name or logo mints a fresh URL and link previews pick it up instead
 * of serving the CDN's copy of the old card. JPEG, like the static template
 * it is rendered from: the card is mostly the template's photograph, and a
 * PNG of it is several times larger for no visible gain (scrapers such as
 * WhatsApp drop oversized previews). The legacy .png route still serves,
 * transcoded, for links already shared.
 */
export const shopOgImageUrl = (origin: string, slug: string, version: number) =>
  `${origin}/og/shop/${encodeURIComponent(slug)}.jpg?v=${OG_VERSION}.${version}`;

// Bidi overrides/isolates, directional marks and zero-width controls can
// reorder or hide parts of a shop name on the card (and in its alt text),
// so they never reach the renderer. This also drops ZWJ/ZWNJ, so an emoji
// sequence is stripped cluster by cluster below, never half-joined.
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

const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });

/** Grapheme clusters: a flag, a keycap or an accented letter is one unit. */
export const graphemes = (text: string): string[] =>
  [...segmenter.segment(text)].map((part) => part.segment);

// The embedded Inter Tight's cmap (scripts/og-font.py; keep in step): ASCII,
// Latin-1, Œœ, ı, a few combining marks, curly quotes, dashes, €, ™, ↑↓.
// A Vercel function has no fallback fonts worth trusting, so anything
// outside this set must never reach Pango — it would render as tofu boxes
// (or, locally, in whatever system font happens to exist, which is how the
// previous card silently rendered in Liberation Sans instead of Inter).
const RENDERABLE_RANGES: [number, number][] = [
  [0x20, 0x7e], // ASCII
  [0xa0, 0xff], // Latin-1
  [0x102, 0x102], [0x131, 0x131], [0x152, 0x153], // Ă ı Œ œ
  [0x2bb, 0x2bc], [0x2c6, 0x2c6], [0x2da, 0x2da], [0x2dc, 0x2dc],
  [0x300, 0x301], [0x303, 0x304], [0x308, 0x308], [0x323, 0x323], [0x329, 0x329],
  [0x2013, 0x2014], [0x2018, 0x201a], [0x201c, 0x201e], [0x2022, 0x2022],
  [0x2026, 0x2026], [0x2032, 0x2033], [0x2039, 0x203a], [0x2044, 0x2044],
  [0x20ac, 0x20ac], [0x2122, 0x2122], [0x2191, 0x2191], [0x2193, 0x2193],
  [0x2212, 0x2212],
];
const isRenderable = (character: string) => {
  const codePoint = character.codePointAt(0) ?? -1;
  return RENDERABLE_RANGES.some(([low, high]) => codePoint >= low && codePoint <= high);
};

/** Latin letters the font lacks, folded to the closest letter it has. */
const FOLD: Record<string, string> = {
  'İ': 'I', 'Ł': 'L', 'ł': 'l', 'Đ': 'D', 'đ': 'd', 'Ħ': 'H', 'ħ': 'h',
  'Ŋ': 'N', 'ŋ': 'n', 'ƒ': 'f', 'Ə': 'E', 'ə': 'e', 'Ŧ': 'T', 'ŧ': 't',
};

/**
 * The part of a shop name the card can actually draw, in the embedded font.
 * Explicit safe behaviour for everything else (emoji, Arabic, CJK, Cyrillic,
 * Hebrew, …): the cluster is omitted, never tofu. Accented Latin beyond the
 * font's coverage folds to its base letter (č→c, ğ→g, İ→I) instead of
 * vanishing. The alt text keeps the full name; only the pixels are limited.
 * A name with nothing renderable left falls back to "Custom grillz" in
 * layoutShopName, beside its logo if it has one.
 */
export function cardRenderableText(value: string): string {
  const kept: string[] = [];
  for (const cluster of graphemes(cleanCardText(value).normalize('NFC'))) {
    if ([...cluster].every((character) => isRenderable(character))) {
      kept.push(cluster);
      continue;
    }
    const folded = [...cluster]
      .map((character) => FOLD[character] ?? character)
      .join('')
      .normalize('NFD')
      // Drop combining marks the font cannot draw, keep the base letter.
      .replace(/[\u0300-\u036f]/g, '');
    if (folded && [...folded].every((character) => isRenderable(character))) kept.push(folded);
    // Anything else (emoji, non-Latin scripts) is omitted whole-cluster, so
    // a flag or keycap never leaves a stray half behind.
  }
  return kept.join('').replace(/\s+/g, ' ').trim();
}

export const shopOgAlt = (name: string) =>
  `${cleanCardText(name)}: custom grillz in 3D. Design yours and see an instant quote as you build.`;

export const STATIC_OG_ALT = 'VVS Lab: two-tone gold grillz in 3D. Design your grillz in 3D.';

/** Text going into Pango markup: nothing in it can start markup. */
export const escapeXml = (value: string) =>
  value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

// --- Brand-zone geometry -------------------------------------------------------
// Measured on the static template (1200x630): the "VVS Lab" brand's ink is
// x72-231, y64-102. The patch that covers it is cloned from the template
// itself, 240px to the right — a multiple of the 4px dot-grid period, so
// the dots line up in phase and no rectangle shows. The headline starts at
// y~308 and the model at x~560; the shop brand must clear both.

export const BRAND_PATCH = { x: 56, y: 48, width: 196, height: 72, cloneOffsetX: 240 };
/**
 * The template's last line ("Jewelers get orders with a deposit.") sells VVS Lab to jewelers. A shop's card is
 * shown to that shop's own customers, so it is covered with the background from the empty space above the
 * headline (a multiple of the dot grid away, so the dots line up).
 */
export const PITCH_PATCH = { x: 56, y: 520, width: 476, height: 48, cloneOffsetY: -340 };
/** Left margin shared by the template brand, the shop name and the headline. */
export const NAME_X = 72;
/** Cap top of the template brand's text; the shop name sits on the same line. */
export const NAME_CAP_TOP = 72;
/** Name column: x72 to x502, inside the headline column, clear of the model. */
export const NAME_MAX_WIDTH = 430;
/** A transparent logo sits unboxed at the template mark's size, name after it. */
export const LOGO_MAX = { width: 140, height: 38, centerY: 83, gap: 12 };

// --- Name layout ---------------------------------------------------------------
// One line at 40px Inter Tight SemiBold (the template brand's scale) when it
// fits the column; otherwise up to two lines starting at 36px, shrinking
// until they fit, and ellipsised rather than spilling toward the model or
// down into the headline. With a logo, the column is what is left after it.

const NAME_ONE_LINE_SIZE = 40;
const NAME_TWO_LINE_SIZES = [36, 34, 32, 30, 28, 26, 24] as const;
const NAME_MAX_LINES = 2;

/**
 * Conservative advance width of one grapheme cluster, as a share of the font
 * size. The name renders only in the embedded Inter Tight SemiBold (no
 * fallback stack), so each factor sits above that font's measured advance
 * for the cluster — @ is 0.96em, % 0.81em, W 0.97em, digits up to 0.63em —
 * because underestimating is what spills text toward the model. The
 * renderer also measures the drawn line and shrinks it if it still overflows
 * the column, so these factors choose the size, they do not guarantee it.
 * Non-Latin factors remain for estimateTextWidth callers measuring raw
 * names; layout itself only ever sees cardRenderableText output.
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
  // Symbols first, at their real Inter Tight advances plus headroom:
  // @ 0.96em, % 0.81em, & 0.63em, $ 0.61em, # 0.61em, +/=/< >/~ 0.64em.
  if (character === '@' || character === '—') return 1.08;
  if (character === '©') return 0.96;
  if (character === '%') return 0.9;
  if (character === '…') return 0.86;
  if ('&$#+=<>~€£¥®±×÷™«»§¶'.includes(character)) return 0.72;
  if ('"°¢'.includes(character)) return 0.62;
  if ("iljI.,'’|!;:()[]ftr-_/\\".includes(character)) return 0.42;
  if ('mwMWŒœÆæ'.includes(character)) return 1.04;
  if (/\p{Lu}/u.test(character)) return 0.82;
  if (character >= '0' && character <= '9') return 0.7;
  if (/\p{Ll}/u.test(character)) return 0.66;
  // A lone combining mark or anything unrecognised: assume it takes room.
  return 0.78;
};

export const estimateTextWidth = (text: string, fontSize: number) =>
  graphemes(text).reduce((width, cluster) => width + graphemeFactor(cluster) * fontSize, 0);

/** Longest grapheme prefix of `word` that fits the column, at least one cluster. */
function splitWord(word: string, fontSize: number, maxWidth: number): [string, string] {
  const clusters = graphemes(word);
  let width = 0;
  let cut = 0;
  while (cut < clusters.length) {
    const next = graphemeFactor(clusters[cut]) * fontSize;
    if (cut > 0 && width + next > maxWidth) break;
    width += next;
    cut += 1;
  }
  return [clusters.slice(0, cut).join(''), clusters.slice(cut).join('')];
}

function wrapName(text: string, fontSize: number, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    // A single word wider than the column is hard-split, cluster by cluster,
    // so a flag or an accented letter is never torn in half.
    let rest = word;
    while (estimateTextWidth(rest, fontSize) > maxWidth) {
      const [head, tail] = splitWord(rest, fontSize, maxWidth);
      if (line) {
        lines.push(line);
        line = '';
      }
      lines.push(head);
      rest = tail;
    }
    if (!rest) continue;
    const candidate = line ? `${line} ${rest}` : rest;
    if (estimateTextWidth(candidate, fontSize) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = rest;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export type NameLayout = {
  lines: string[];
  fontSize: number;
  lineHeight: number;
};

/**
 * Layout for the shop name in the brand zone. `maxWidth` is the column left
 * for the name (430px alone, less beside a logo). Two lines at the smallest
 * size still clear the headline by a wide margin (second baseline ~140).
 */
export function layoutShopName(raw: string, maxWidth = NAME_MAX_WIDTH): NameLayout {
  // Only glyphs the embedded font has; see cardRenderableText.
  const text = cardRenderableText(raw) || 'Custom grillz';
  const width = Math.max(80, maxWidth);
  if (estimateTextWidth(text, NAME_ONE_LINE_SIZE) <= width)
    return { lines: [text], fontSize: NAME_ONE_LINE_SIZE, lineHeight: Math.round(NAME_ONE_LINE_SIZE * 1.17) };
  let lines: string[] = [];
  let fontSize: number = NAME_TWO_LINE_SIZES[NAME_TWO_LINE_SIZES.length - 1];
  for (const size of NAME_TWO_LINE_SIZES) {
    fontSize = size;
    lines = wrapName(text, size, width);
    if (lines.length <= NAME_MAX_LINES) break;
    if (size === NAME_TWO_LINE_SIZES[NAME_TWO_LINE_SIZES.length - 1]) {
      // Still too much at the smallest size: keep two lines, ellipsise.
      lines = lines.slice(0, NAME_MAX_LINES);
      let last = graphemes(lines[NAME_MAX_LINES - 1]);
      while (last.length > 1 && estimateTextWidth(`${last.join('')}…`, size) > width)
        last = last.slice(0, -1);
      lines[NAME_MAX_LINES - 1] = `${last.join('').trimEnd()}…`;
    }
  }
  return { lines, fontSize, lineHeight: Math.round(fontSize * 1.17) };
}

/** The template brand's near-black; the shop name is drawn in it. */
export const NAME_INK = '#11100e';

/**
 * Pango markup for one name line, for sharp's text input (server/ogImage.ts
 * supplies the embedded Inter Tight as `fontfile`). The invisible "Å| "
 * anchor (fgalpha 1/65535, i.e. alpha 0 once rasterised) pins the rendered
 * image's box to a constant height at a given size — Å is the font's
 * tallest common glyph, | its deepest — so every line shares one baseline
 * offset whether it is "Vault", "gypsy" or "Éclair". Without it sharp trims
 * to each line's own ink and baselines wander by up to a cap height. The
 * renderer crops the anchor's columns off by ink scan before compositing.
 */
export function buildShopNameMarkup(line: string): string {
  return `<span fgalpha="1">Å| </span><span foreground="${NAME_INK}">${escapeXml(line)}</span>`;
}


// --- Logo fetching safety ------------------------------------------------------
// A shop's logo field is free text in the config, and the card renderer
// fetches it server-side, so it is an SSRF surface — including against
// ourselves: a logo pointing at /og/shop/<slug>.jpg would make the renderer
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

/** Template / static-card fetches: same-origin /assets/* only, every hop. */
export function isFetchableAssetUrl(url: URL, origin: string): boolean {
  if (isDeniedImagePath(url.pathname)) return false;
  return url.origin === new URL(origin).origin && isFileUnder(url.pathname, '/assets/');
}
