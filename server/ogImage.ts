import { randomUUID } from 'node:crypto';
import { existsSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import {
  BRAND_PATCH,
  buildShopNameMarkup,
  isFetchableAssetUrl,
  isFetchableLogoUrl,
  isOgSlug,
  layoutShopName,
  LOGO_MAX,
  NAME_CAP_TOP,
  NAME_MAX_WIDTH,
  NAME_X,
  PITCH_PATCH,
  OG_HEIGHT,
  OG_VERSION,
  OG_WIDTH,
  safeLogoUrl,
  shopOgImageUrl,
  STATIC_OG_PATH,
} from './og.js';
import { INTER_TIGHT_TTF_BASE64 } from './ogFont.js';
import type { PublishedTenant, TenantLookup } from './tenants.js';

// Rendering for the shop OG card (server/og.ts has the pure parts).
// api/shop-page.ts imports this module dynamically on /og/* routes only, so
// sharp stays out of the page-serving path.
//
// The card is the static template with only its top-left brand swapped for
// the shop's: a patch cloned from the template's own dotted background
// covers "VVS Lab", then the shop's transparent logo (unboxed) and name go
// in the same spot. Headline, subcopy and model are the template's pixels,
// re-encoded once as JPEG (the .jpg card URL; the legacy .png route gets
// the same pixels as PNG). The name is drawn by sharp's text input (Pango)
// with the embedded Inter Tight SemiBold handed over as a real font file —
// an SVG @font-face data URI is ignored by sharp's librsvg, and a Vercel
// function has no system fonts to fall back to, so that path rendered in
// whatever sans happened to be installed (or tofu). Glyphs the font lacks
// (emoji, non-Latin scripts) are stripped before rendering, never tofu:
// see cardRenderableText in server/og.ts.
//
// Failure policy: a logo that cannot be fetched safely, or that has no real
// transparency (a baked background would show as a box on the dotted card),
// or that is near-white on the off-white card, just leaves the card
// name-only. Anything else going wrong (template unreachable or not
// exactly 1200x630, sharp error, unknown shop) serves the static card
// instead — a link preview must never be a broken image.
//
// Tenant states: live shops get their card; paused shops get their card
// with X-Robots-Tag: noindex (their page is noindex too); fixture and
// offboarded shops get the static fallback, noindex — a test shop or a
// closed shop must not keep minting branded cards. The demo's card is the
// static card its page points at. /og/configurator.png is backward
// compatibility only: it serves the static card as PNG, whatever ?v= says,
// and no page points at it any more.

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_BYTES = 2 * 1024 * 1024; // the upload cap in the shop editor
const TEMPLATE_MAX_BYTES = 3 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 2500;
/** Template + logo together, redirects included, must land inside this. */
const FETCH_DEADLINE_MS = 4000;
const MAX_REDIRECTS = 3;

type FetchImpl = typeof fetch;

/**
 * An image failure that will repeat identically for this card URL (a 404
 * logo, a wrong content type, an oversized or undecodable file, a redirect
 * off the allowlist) versus a transient one (network, timeout, 5xx). Only
 * transient logo failures earn the short retry cache; a deterministic one
 * caches like a normal card, because rescraping cannot fix it — publishing
 * a new config (a new card URL) can.
 */
class ImageError extends Error {
  constructor(
    message: string,
    readonly deterministic: boolean,
  ) {
    super(message);
  }
}

const isDeterministic = (error: unknown) => error instanceof ImageError && error.deterministic;

/** Rejects at the deadline even if the underlying fetch ignores its signal. */
async function beforeDeadline<T>(promise: Promise<T>, deadlineAt: number, label: string): Promise<T> {
  const remaining = deadlineAt - Date.now();
  if (remaining <= 0) throw new ImageError(`${label} deadline`, false);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ImageError(`${label} deadline`, false)), remaining);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function readBounded(response: Response, maxBytes: number, deadlineAt: number): Promise<Buffer> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new ImageError('image too large', true);
  if (!response.body) throw new ImageError('empty image response', false);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await beforeDeadline(reader.read(), deadlineAt, 'image read');
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      throw new ImageError('image too large', true);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * Fetches an image inside an overall deadline, with a size cap and a
 * content-type allowlist. Redirects are followed manually so every hop
 * passes `validate` — a logo URL that redirects somewhere private (or to
 * our own /og or /api routes) is refused, not followed. The preview cookie
 * is attached per hop, only when that hop is same-origin: a redirect off
 * this origin never carries the visitor's session with it.
 */
async function fetchImage(
  start: URL,
  options: {
    maxBytes: number;
    validate: (url: URL) => boolean;
    fetchImpl: FetchImpl;
    origin: string;
    cookie?: string;
    deadlineAt: number;
  },
): Promise<Buffer> {
  let url = start;
  const origin = new URL(options.origin).origin;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!options.validate(url)) throw new ImageError('image url not allowed', true);
    const remaining = options.deadlineAt - Date.now();
    if (remaining <= 0) throw new ImageError('image fetch deadline', false);
    const headers: Record<string, string> = { accept: IMAGE_TYPES.join(',') };
    if (options.cookie && url.origin === origin) headers.cookie = options.cookie;
    let response: Response;
    try {
      response = await beforeDeadline(
        options.fetchImpl(url, {
          redirect: 'manual',
          signal: AbortSignal.timeout(Math.min(FETCH_TIMEOUT_MS, remaining)),
          headers,
        }),
        options.deadlineAt,
        'image fetch',
      );
    } catch (error) {
      if (error instanceof ImageError) throw error;
      // Network failure / abort / timeout: transient, a rescrape may succeed.
      throw new ImageError(error instanceof Error ? error.message : 'image fetch failed', false);
    }
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location || hop === MAX_REDIRECTS) throw new ImageError('image redirect not followed', true);
      try {
        url = new URL(location, url);
      } catch {
        throw new ImageError('image redirect invalid', true);
      }
      continue;
    }
    if (!response.ok) {
      // 4xx (except timeout / rate-limit) will not fix itself by rescraping.
      const deterministic =
        response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429;
      throw new ImageError(`image fetch ${response.status}`, deterministic);
    }
    const type = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (!IMAGE_TYPES.includes(type)) throw new ImageError(`image type ${type || 'missing'}`, true);
    return readBounded(response, options.maxBytes, options.deadlineAt);
  }
  throw new ImageError('image redirect not followed', true);
}

export type OgRenderDeps = {
  origin: string;
  fetchImpl?: FetchImpl;
  /** Forwarded only to same-origin hops (preview deployments sit behind sign-in). */
  cookie?: string;
  /** Overall template+logo fetch deadline; tests shrink it. */
  fetchDeadlineMs?: number;
};

export type OgFormat = 'jpeg' | 'png';

type RenderedCard = { bytes: Buffer; retryCache: boolean };

// --- Shop name text ------------------------------------------------------------
// The embedded Inter Tight SemiBold, written to /tmp once per function
// instance and handed to Pango via sharp's text `fontfile`. Embedded base64
// is the inclusion mechanism: the font travels inside the JS bundle, so
// there is no loose .ttf for Vercel file tracing/includeFiles to drop, and
// /tmp is the one writable path a Vercel function always has. The write is
// atomic (unique temp + rename) so a concurrent render never reads a
// half-written font; an existing file of the right size is reused.

let fontFilePath: string | null = null;

function ensureFontFile(): string {
  if (fontFilePath) return fontFilePath;
  const bytes = Buffer.from(INTER_TIGHT_TTF_BASE64, 'base64');
  const path = join(tmpdir(), `vvslab-og-inter-tight-600-${bytes.length}.ttf`);
  try {
    if (!existsSync(path) || statSync(path).size !== bytes.length) {
      const temp = `${path}.${randomUUID()}.tmp`;
      writeFileSync(temp, bytes);
      renameSync(temp, path);
    }
  } catch {
    // A read-only /tmp would make every card fall back to the static one;
    // surface it as a render failure rather than drawing in a wrong font.
    throw new ImageError('og font file unavailable', false);
  }
  fontFilePath = path;
  return path;
}

export type RenderedNameLine = {
  png: Buffer;
  /** Ink width in px, anchor cropped off. */
  width: number;
  height: number;
  /** Px from the image top to the cap top (the anchor pins this). */
  capOffset: number;
};

/**
 * One name line in Inter Tight SemiBold at `fontSize`, cropped horizontally
 * to its ink. The invisible anchor in the markup (buildShopNameMarkup)
 * keeps the image height and baseline offset constant per size; the ink
 * scan finds where the name itself starts so the anchor columns can be
 * cropped and the ink placed exactly at the brand margin.
 */
export async function renderNameLine(line: string, fontSize: number): Promise<RenderedNameLine> {
  const rendered = await sharp({
    text: {
      text: buildShopNameMarkup(line),
      font: `Inter Tight ${fontSize}`,
      fontfile: ensureFontFile(),
      rgba: true,
      dpi: 72,
    },
  })
    .png()
    .toBuffer();
  const { data, info } = await sharp(rendered).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width;
  let maxX = -1;
  for (let y = 0; y < info.height; y += 1)
    for (let x = 0; x < info.width; x += 1)
      if (data[(y * info.width + x) * info.channels + 3] > 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
      }
  if (maxX < 0) throw new ImageError('og name rendered empty', true);
  const png = await sharp(rendered)
    .extract({ left: minX, top: 0, width: maxX - minX + 1, height: info.height })
    .png()
    .toBuffer();
  // Calibrated against the anchor: cap ink starts ~0.2em below the image
  // top (8px at 40px, 8px at 36px, 6px at 24px).
  return { png, width: maxX - minX + 1, height: info.height, capOffset: Math.round(fontSize / 5) };
}

/**
 * The shop name as one or two rendered lines fitting `maxWidth`. Layout
 * estimates choose the size; the drawn ink is then measured, and if a line
 * still overflows the column (a symbol-heavy name, say) both lines are
 * re-rendered smaller until they fit — measured, not estimated.
 */
export async function renderShopName(
  name: string,
  maxWidth: number,
): Promise<{ lines: RenderedNameLine[]; fontSize: number; lineHeight: number }> {
  const layout = layoutShopName(name, maxWidth);
  let fontSize = layout.fontSize;
  for (;;) {
    const lines = await Promise.all(layout.lines.map((line) => renderNameLine(line, fontSize)));
    const widest = Math.max(...lines.map((line) => line.width));
    if (widest <= maxWidth || fontSize <= 16)
      return { lines, fontSize, lineHeight: Math.round(fontSize * 1.17) };
    fontSize = Math.max(16, Math.floor(fontSize * (maxWidth / widest)) - 1);
  }
}

// --- Logo preparation ----------------------------------------------------------

type RawImage = { data: Buffer; width: number; height: number; channels: number };

const pixelAt = (image: RawImage, x: number, y: number) => {
  const index = (y * image.width + x) * image.channels;
  return { r: image.data[index], g: image.data[index + 1], b: image.data[index + 2], a: image.data[index + 3] };
};

/** Alpha at or above this reads as a solid surface, not a soft edge/shadow. */
const SOLID_ALPHA = 128;

/**
 * Whether the logo carries a baked background that would show as a box on
 * the dotted card. Two shapes: a solid surface touching every edge of the
 * canvas (including a semi-transparent one, alpha ~200 — still a visible
 * tinted rectangle), and a near-uniform opaque region inset in transparent
 * margin (a white rectangle with the artwork inside it). The inset check
 * looks at the solid pixels' bounding box: it must be mostly filled, its
 * perimeter mostly one colour, and that colour must surround other
 * content. A solid badge/wordmark block has no "other content" and is
 * drawn; a transparent wordmark's box is mostly empty and is drawn.
 */
function hasBakedBackground(image: RawImage): boolean {
  let border = 0;
  let solidBorder = 0;
  for (let x = 0; x < image.width; x += 1)
    for (const y of [0, image.height - 1]) {
      border += 1;
      if (pixelAt(image, x, y).a >= SOLID_ALPHA) solidBorder += 1;
    }
  for (let y = 1; y < image.height - 1; y += 1)
    for (const x of [0, image.width - 1]) {
      border += 1;
      if (pixelAt(image, x, y).a >= SOLID_ALPHA) solidBorder += 1;
    }
  // 95% leaves room for rounded-corner baked backgrounds. A tight-cropped
  // transparent wordmark still leaves most of the border clear.
  if (border > 0 && solidBorder / border >= 0.95) return true;

  let minX = image.width;
  let maxX = -1;
  let minY = image.height;
  let maxY = -1;
  let solid = 0;
  for (let y = 0; y < image.height; y += 1)
    for (let x = 0; x < image.width; x += 1)
      if (pixelAt(image, x, y).a >= SOLID_ALPHA) {
        solid += 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
  if (maxX < 0) return false;
  const boxWidth = maxX - minX + 1;
  const boxHeight = maxY - minY + 1;
  const boxArea = boxWidth * boxHeight;
  if (solid / boxArea < 0.85) return false;

  // Perimeter of the solid box: mostly solid, mostly one colour?
  const bins = new Map<string, { count: number; r: number; g: number; b: number }>();
  let perimeter = 0;
  let solidPerimeter = 0;
  const visitPerimeter = (x: number, y: number) => {
    perimeter += 1;
    const pixel = pixelAt(image, x, y);
    if (pixel.a < SOLID_ALPHA) return;
    solidPerimeter += 1;
    const key = `${pixel.r >> 4},${pixel.g >> 4},${pixel.b >> 4}`;
    const bin = bins.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    bin.count += 1;
    bin.r += pixel.r;
    bin.g += pixel.g;
    bin.b += pixel.b;
    bins.set(key, bin);
  };
  for (let x = minX; x <= maxX; x += 1) {
    visitPerimeter(x, minY);
    if (maxY > minY) visitPerimeter(x, maxY);
  }
  for (let y = minY + 1; y < maxY; y += 1) {
    visitPerimeter(minX, y);
    if (maxX > minX) visitPerimeter(maxX, y);
  }
  if (perimeter === 0 || solidPerimeter / perimeter < 0.9) return false;
  const dominant = [...bins.values()].sort((a, b) => b.count - a.count)[0];
  if (!dominant || dominant.count / solidPerimeter < 0.8) return false;
  const background = {
    r: dominant.r / dominant.count,
    g: dominant.g / dominant.count,
    b: dominant.b / dominant.count,
  };
  // Other content inside the uniform region: the artwork the background
  // was baked behind. None (a solid block) or most of the box (a photo)
  // is not a baked background we can call.
  let other = 0;
  for (let y = minY; y <= maxY; y += 1)
    for (let x = minX; x <= maxX; x += 1) {
      const pixel = pixelAt(image, x, y);
      if (
        pixel.a >= SOLID_ALPHA &&
        (Math.abs(pixel.r - background.r) > 40 ||
          Math.abs(pixel.g - background.g) > 40 ||
          Math.abs(pixel.b - background.b) > 40)
      )
        other += 1;
    }
  return other / boxArea >= 0.01 && other / boxArea <= 0.6;
}

/**
 * Whether the placed logo would be invisible on the off-white card
 * (~#f8f7f3): a white/near-white mark with no contrasting outline. Pixels
 * are judged as composited over the card, so a faint white wash counts as
 * white. A logo with even a small share of contrasting pixels (an outline,
 * a coloured element) is drawn.
 */
function isInvisibleOnCard(image: RawImage): boolean {
  let visible = 0;
  let contrasting = 0;
  for (let y = 0; y < image.height; y += 1)
    for (let x = 0; x < image.width; x += 1) {
      const pixel = pixelAt(image, x, y);
      if (pixel.a <= 32) continue;
      visible += 1;
      const alpha = pixel.a / 255;
      const r = pixel.r * alpha + 248 * (1 - alpha);
      const g = pixel.g * alpha + 247 * (1 - alpha);
      const b = pixel.b * alpha + 243 * (1 - alpha);
      const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const saturation = Math.max(r, g, b) - Math.min(r, g, b);
      if (luminance < 232 || (saturation > 24 && luminance < 245)) contrasting += 1;
    }
  return visible === 0 || contrasting / visible < 0.02;
}

/**
 * Decodes an untrusted logo for the brand zone, or returns null when it
 * must not be drawn: no alpha channel, a baked background (see
 * hasBakedBackground), fully transparent, or near-white on the off-white
 * card — those shops get their name only. Transparent logos are trimmed of
 * their transparent margin BEFORE fitting inside the brand zone, so a
 * small artwork centred on a huge transparent canvas still places at full
 * brand size; small logos are never enlarged into blur. EXIF orientation
 * is applied so a phone-photo logo does not render sideways.
 */
async function prepareLogo(
  bytes: Buffer,
): Promise<{ png: Buffer; width: number; height: number } | null> {
  try {
    const meta = await sharp(bytes, { limitInputPixels: 4096 * 4096 }).metadata();
    if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format))
      throw new ImageError('unsupported image format', true);
    if (!meta.width || !meta.height || meta.width > 8192 || meta.height > 8192)
      throw new ImageError('image dimensions', true);
    if (!meta.hasAlpha) return null;
    // Analysis copy for the baked-background verdict: bounded square, so a
    // padded canvas keeps its artwork at a readable size and a huge logo
    // never becomes a huge raw buffer. The verdict is scale-invariant.
    const analysis = await sharp(bytes, { limitInputPixels: 4096 * 4096 })
      .rotate()
      .resize({ width: 560, height: 560, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const { data, info } = await sharp(analysis).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (hasBakedBackground({ data, width: info.width, height: info.height, channels: info.channels }))
      return null;
    // Trim first, then fit inside the brand zone, in one pipeline from the
    // original bytes (sharp applies trim before resize): downscaling the
    // padded canvas first would shrink the artwork with the padding.
    const png = await sharp(bytes, { limitInputPixels: 4096 * 4096 })
      .rotate()
      .trim({ threshold: 10 })
      .resize({ width: LOGO_MAX.width, height: LOGO_MAX.height, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const placed = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    if (
      isInvisibleOnCard({
        data: placed.data,
        width: placed.info.width,
        height: placed.info.height,
        channels: placed.info.channels,
      })
    )
      return null;
    return { png, width: placed.info.width, height: placed.info.height };
  } catch (error) {
    if (error instanceof ImageError) throw error;
    // Undecodable bytes are deterministic for this logo URL.
    throw new ImageError(error instanceof Error ? error.message : 'image decode failed', true);
  }
}

/**
 * The static template decoded losslessly for compositing. For the shop
 * card the template must be exactly 1200x630: the brand patch geometry is
 * measured on that card, and cover-cropping a different-sized template
 * would patch and draw in the wrong places — fail to the static card
 * instead. The static-card transcode (configurator PNG, legacy routes)
 * may resize, since nothing is patched onto it.
 */
async function templateBase(bytes: Buffer, requireExactSize = false): Promise<Buffer> {
  try {
    const image = sharp(bytes, { limitInputPixels: 4096 * 4096 });
    if (requireExactSize) {
      const meta = await image.metadata();
      const swapped = meta.orientation !== undefined && meta.orientation >= 5 && meta.orientation <= 8;
      const width = swapped ? meta.height : meta.width;
      const height = swapped ? meta.width : meta.height;
      if (width !== OG_WIDTH || height !== OG_HEIGHT)
        throw new ImageError(`template is ${width}x${height}, not ${OG_WIDTH}x${OG_HEIGHT}`, true);
    }
    return await image
      .rotate()
      .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover' })
      .png()
      .toBuffer();
  } catch (error) {
    if (error instanceof ImageError) throw error;
    throw new ImageError(error instanceof Error ? error.message : 'template decode failed', true);
  }
}

const encodeCard = (image: Sharp, format: OgFormat) =>
  format === 'jpeg'
    ? // q90 with 4:4:4 chroma: the template's model and the black name
      // stay sharp at roughly the static card's own file size.
      image.jpeg({ quality: 90, mozjpeg: true, chromaSubsampling: '4:4:4' }).toBuffer()
    : image.png({ compressionLevel: 9 }).toBuffer();

export async function renderShopOg(
  tenant: PublishedTenant,
  deps: OgRenderDeps,
  format: OgFormat = 'jpeg',
): Promise<RenderedCard> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const deadlineAt = Date.now() + (deps.fetchDeadlineMs ?? FETCH_DEADLINE_MS);
  const shared = { fetchImpl, origin: deps.origin, cookie: deps.cookie, deadlineAt };
  const brand = tenant.config.brand;

  // Template and logo fetch in parallel under one deadline, so a slow logo
  // cannot stack its timeout behind the template's. The logo is decoration:
  // any trouble with it (unsafe URL, fetch failure, baked background) leaves
  // a name-only card. An unsafe or opaque logo is deterministic for this
  // config version, so that card caches normally; only a transient fetch
  // failure earns the retry TTL.
  const templatePromise = fetchImage(new URL(STATIC_OG_PATH, deps.origin), {
    ...shared,
    maxBytes: TEMPLATE_MAX_BYTES,
    validate: (url) => isFetchableAssetUrl(url, deps.origin),
  }).then((bytes) => templateBase(bytes, true));
  const logoUrl = safeLogoUrl(brand.logo, deps.origin);
  const logoPromise: Promise<{
    logo: { png: Buffer; width: number; height: number } | null;
    retryCache: boolean;
  }> = logoUrl
    ? fetchImage(logoUrl, {
        ...shared,
        maxBytes: LOGO_MAX_BYTES,
        // Every hop must pass the same allowlist the first URL did.
        validate: (url) => isFetchableLogoUrl(url, deps.origin),
      })
        .then(async (bytes) => ({ logo: await prepareLogo(bytes), retryCache: false }))
        .catch((error: unknown) => ({ logo: null, retryCache: !isDeterministic(error) }))
    : Promise.resolve({ logo: null, retryCache: false });

  const [base, logoResult] = await Promise.all([templatePromise, logoPromise]);
  const logo = logoResult.logo;

  // Cover the template brand with its own dotted background, cloned 240px
  // right (a multiple of the 4px dot period, so the phase matches).
  const patch = await sharp(base)
    .extract({
      left: BRAND_PATCH.x + BRAND_PATCH.cloneOffsetX,
      top: BRAND_PATCH.y,
      width: BRAND_PATCH.width,
      height: BRAND_PATCH.height,
    })
    .png()
    .toBuffer();

  const pitchPatch = await sharp(base)
    .extract({ left: PITCH_PATCH.x, top: PITCH_PATCH.y + PITCH_PATCH.cloneOffsetY, width: PITCH_PATCH.width, height: PITCH_PATCH.height })
    .png()
    .toBuffer();

  const composites: OverlayOptions[] = [
    { input: patch, left: BRAND_PATCH.x, top: BRAND_PATCH.y },
    { input: pitchPatch, left: PITCH_PATCH.x, top: PITCH_PATCH.y },
  ];
  let nameX = NAME_X;
  if (logo) {
    composites.push({
      input: logo.png,
      left: NAME_X,
      top: Math.round(LOGO_MAX.centerY - logo.height / 2),
    });
    nameX = NAME_X + logo.width + LOGO_MAX.gap;
  }
  const nameMaxWidth = NAME_X + NAME_MAX_WIDTH - nameX;
  const name = await renderShopName(brand.name, nameMaxWidth);
  name.lines.forEach((line, index) => {
    composites.push({
      input: line.png,
      left: nameX,
      // Cap top on the template brand's line, second line one line-height
      // below; the anchor in each line image pins the baseline.
      top: NAME_CAP_TOP - line.capOffset + index * name.lineHeight,
    });
  });
  const bytes = await encodeCard(sharp(base).composite(composites), format);
  return { bytes, retryCache: logoResult.retryCache };
}

// --- Route handler -------------------------------------------------------------

const CARD_CACHE = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';
// A card rendered without its logo (transient fetch trouble) or the static
// fallback must not stick in caches: the next scrape should retry.
const RETRY_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600';
// Canonical-version redirects are short-lived: a publish moves the target.
const REDIRECT_CACHE = 'public, max-age=60, s-maxage=300, stale-while-revalidate=3600';
// /og/configurator.png carries no version in its URL and no cache tag, so
// it must not cache like a versioned shop card: if the static template is
// replaced, this route picks it up within the hour, not the day.
const CONFIGURATOR_CACHE = 'public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400';

export type OgHandlerDeps = OgRenderDeps & {
  getTenant: (slug: string) => Promise<TenantLookup>;
  /**
   * The visitor's ?v= values, when the route layer supplies them. A missing
   * or stale version redirects to the canonical card URL (built from the
   * slug and published version only, so it cannot be an open redirect).
   * Undefined skips the check (internal callers).
   */
  versionParams?: string[];
  /** 'png' only for the legacy /og/shop/<slug>.png route; cards are JPEG. */
  format?: OgFormat;
};

const imageResponse = (bytes: Buffer, format: OgFormat, cache: string, noindex: boolean) =>
  new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': format === 'jpeg' ? 'image/jpeg' : 'image/png',
      'Cache-Control': cache,
      'X-Content-Type-Options': 'nosniff',
      ...(noindex ? { 'X-Robots-Tag': 'noindex' } : {}),
    },
  });

const canonicalRedirect = (location: string, noindex: boolean) =>
  new Response(null, {
    status: 308,
    headers: {
      Location: location,
      'Cache-Control': REDIRECT_CACHE,
      ...(noindex ? { 'X-Robots-Tag': 'noindex' } : {}),
    },
  });

/**
 * The static card in the requested format: exact bytes when the template
 * already is a 1200x630 JPEG, transcoded otherwise, and a redirect to the
 * JPEG only if even that fails.
 */
async function staticCard(
  deps: OgRenderDeps,
  format: OgFormat,
  cache: string,
  noindex: boolean,
): Promise<Response> {
  try {
    const bytes = await fetchImage(new URL(STATIC_OG_PATH, deps.origin), {
      maxBytes: TEMPLATE_MAX_BYTES,
      validate: (url) => isFetchableAssetUrl(url, deps.origin),
      fetchImpl: deps.fetchImpl ?? fetch,
      origin: deps.origin,
      cookie: deps.cookie,
      deadlineAt: Date.now() + (deps.fetchDeadlineMs ?? FETCH_DEADLINE_MS),
    });
    const meta = await sharp(bytes, { limitInputPixels: 4096 * 4096 }).metadata();
    if (format === 'jpeg' && meta.format === 'jpeg' && meta.width === OG_WIDTH && meta.height === OG_HEIGHT)
      return imageResponse(bytes, 'jpeg', cache, noindex);
    const base = await templateBase(bytes);
    return imageResponse(await encodeCard(sharp(base), format), format, cache, noindex);
  } catch {
    return new Response(null, {
      status: 302,
      headers: {
        Location: STATIC_OG_PATH,
        'Cache-Control': 'no-store',
        ...(noindex ? { 'X-Robots-Tag': 'noindex' } : {}),
      },
    });
  }
}

const staticFallback = (deps: OgRenderDeps, format: OgFormat, noindex: boolean) =>
  staticCard(deps, format, RETRY_CACHE, noindex);

/**
 * Serves /og/shop/<slug>.jpg (and the legacy .png) and /og/configurator.png.
 * The slug is the only input; card text comes from the published config, so
 * no query parameter can put words on a branded card. ?v= is only ever
 * compared against the canonical version and answered with a redirect to
 * the URL we build.
 */
export async function handleOgImage(
  route: 'og-shop' | 'og-configurator',
  slug: string | null,
  deps: OgHandlerDeps,
): Promise<Response> {
  const format = deps.format ?? 'jpeg';
  const versionOk = (expected: string) =>
    deps.versionParams === undefined ||
    (deps.versionParams.length === 1 && deps.versionParams[0] === expected);
  // Set once the tenant is known, so a render failure's static fallback
  // keeps the paused/fixture/offboarded noindex instead of dropping it.
  let fallbackNoindex = false;
  try {
    if (route === 'og-configurator') {
      // Backward compatibility: links already shared keep getting the
      // static card (as PNG, matching the URL), whatever version they carry.
      return staticCard(deps, 'png', CONFIGURATOR_CACHE, false);
    }

    if (!slug || !isOgSlug(slug)) return staticFallback(deps, format, true);
    const lookup = await deps.getTenant(slug);
    if (!lookup.ok) {
      // A missing shop is deterministic (noindex the generic card); a
      // database outage is not — the next scrape should retry, indexable.
      return staticFallback(deps, format, lookup.reason !== 'unavailable');
    }
    const tenant = lookup.tenant;
    fallbackNoindex = tenant.kind === 'fixture' || tenant.status !== 'live';
    // The demo canonicalises to /configurator, whose card is the static one.
    if (tenant.kind === 'demo')
      return canonicalRedirect(`${deps.origin}${STATIC_OG_PATH}`, false);
    // Fixture (internal test) and offboarded (closed) shops serve the
    // generic card, never a branded one, and stay out of image indexes.
    if (tenant.kind === 'fixture' || tenant.status === 'offboarded')
      return staticFallback(deps, format, true);
    // Paused shops still preview as themselves (their page does), but the
    // card is noindex like the page; live shops are indexable.
    const noindex = tenant.status !== 'live';
    if (!versionOk(`${OG_VERSION}.${tenant.version}`))
      return canonicalRedirect(shopOgImageUrl(deps.origin, tenant.slug, tenant.version), noindex);
    const rendered = await renderShopOg(tenant, deps, format);
    return imageResponse(rendered.bytes, format, rendered.retryCache ? RETRY_CACHE : CARD_CACHE, noindex);
  } catch (error) {
    console.error('og card render failed', route, slug, error instanceof Error ? error.message : error);
    return staticFallback(deps, route === 'og-configurator' ? 'png' : format, fallbackNoindex);
  }
}
