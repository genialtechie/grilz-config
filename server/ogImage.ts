import sharp, { type OverlayOptions, type Sharp } from 'sharp';
import {
  BRAND_PATCH,
  buildShopNameSvg,
  isFetchableAssetUrl,
  isFetchableLogoUrl,
  isOgSlug,
  LOGO_MAX,
  NAME_MAX_WIDTH,
  NAME_X,
  OG_HEIGHT,
  OG_VERSION,
  OG_WIDTH,
  safeLogoUrl,
  shopOgImageUrl,
  STATIC_OG_PATH,
} from './og.js';
import { INTER_TIGHT_WOFF2_BASE64 } from './ogFont.js';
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
// the same pixels as PNG).
//
// Failure policy: a logo that cannot be fetched safely, or that has no real
// transparency (a baked background would show as a box on the dotted card),
// just leaves the card name-only. Anything else going wrong (template
// unreachable, sharp error, unknown shop) serves the static card instead —
// a link preview must never be a broken image.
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

const FONT_CSS = `@font-face{font-family:'Inter Tight';src:url(data:font/woff2;base64,${INTER_TIGHT_WOFF2_BASE64}) format('woff2');font-weight:100 900;}`;

/**
 * Decodes an untrusted logo for the brand zone, or returns null when it
 * must not be drawn: no alpha channel, fully opaque, or a baked background
 * (an opaque border all the way round) would sit on the dotted card as a
 * visible box, so those shops get their name only. Transparent logos are
 * trimmed of their transparent margin and fitted unboxed at the template
 * mark's height; small logos are never enlarged into blur. EXIF orientation
 * is applied so a phone-photo logo does not render sideways.
 */
async function prepareLogo(
  bytes: Buffer,
): Promise<{ png: Buffer; width: number; height: number } | null> {
  try {
    const image = sharp(bytes, { limitInputPixels: 4096 * 4096 });
    const meta = await image.metadata();
    if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format))
      throw new ImageError('unsupported image format', true);
    if (!meta.width || !meta.height || meta.width > 8192 || meta.height > 8192)
      throw new ImageError('image dimensions', true);
    if (!meta.hasAlpha) return null;
    // Downscale before reading raw pixels: the alpha verdict is the same at
    // 4x card size, and a huge logo never becomes a huge raw buffer.
    const scaled = await image
      .rotate()
      .resize({ width: LOGO_MAX.width * 4, height: LOGO_MAX.height * 4, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const { data, info } = await sharp(scaled).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const alphaAt = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
    let border = 0;
    let opaqueBorder = 0;
    for (let x = 0; x < info.width; x += 1)
      for (const y of [0, info.height - 1]) {
        border += 1;
        if (alphaAt(x, y) > 250) opaqueBorder += 1;
      }
    for (let y = 1; y < info.height - 1; y += 1)
      for (const x of [0, info.width - 1]) {
        border += 1;
        if (alphaAt(x, y) > 250) opaqueBorder += 1;
      }
    // A baked background touches every edge; a transparent logo's artwork
    // does not (a tight-cropped wordmark still leaves most of the border
    // clear). 95% leaves room for rounded-corner baked backgrounds.
    if (border > 0 && opaqueBorder / border >= 0.95) return null;
    const png = await sharp(scaled)
      .trim({ threshold: 10 })
      .resize({ width: LOGO_MAX.width, height: LOGO_MAX.height, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    const placed = await sharp(png).metadata();
    if (!placed.width || !placed.height) return null;
    return { png, width: placed.width, height: placed.height };
  } catch (error) {
    if (error instanceof ImageError) throw error;
    // Undecodable bytes are deterministic for this logo URL.
    throw new ImageError(error instanceof Error ? error.message : 'image decode failed', true);
  }
}

/** The static template at card size, decoded losslessly for compositing. */
async function templateBase(bytes: Buffer): Promise<Buffer> {
  try {
    return await sharp(bytes, { limitInputPixels: 4096 * 4096 })
      .rotate()
      .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover' })
      .png()
      .toBuffer();
  } catch (error) {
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
  }).then(templateBase);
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

  const composites: OverlayOptions[] = [{ input: patch, left: BRAND_PATCH.x, top: BRAND_PATCH.y }];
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
  composites.push({
    input: Buffer.from(buildShopNameSvg(brand.name, nameX, nameMaxWidth, FONT_CSS)),
    left: 0,
    top: 0,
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
  try {
    if (route === 'og-configurator') {
      // Backward compatibility: links already shared keep getting the
      // static card (as PNG, matching the URL), whatever version they carry.
      return staticCard(deps, 'png', CARD_CACHE, false);
    }

    if (!slug || !isOgSlug(slug)) return staticFallback(deps, format, true);
    const lookup = await deps.getTenant(slug);
    if (!lookup.ok) {
      // A missing shop is deterministic (noindex the generic card); a
      // database outage is not — the next scrape should retry, indexable.
      return staticFallback(deps, format, lookup.reason !== 'unavailable');
    }
    const tenant = lookup.tenant;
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
    return staticFallback(deps, route === 'og-configurator' ? 'png' : format, false);
  }
}
