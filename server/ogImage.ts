import sharp, { type OverlayOptions } from 'sharp';
import { posterFor } from '../src/lib/poster.js';
import { defaultSet, defaultTooth } from '../src/lib/tenant/catalog.js';
import {
  buildOgSvg,
  configuratorOgImageUrl,
  isFetchableAssetUrl,
  isFetchableLogoUrl,
  isOgSlug,
  LOGO_BOX,
  OG_HEIGHT,
  OG_VERSION,
  OG_WIDTH,
  safeLogoUrl,
  shopOgImageUrl,
  STATIC_OG_PATH,
  type OgCard,
} from './og.js';
import type { PublishedTenant, TenantLookup } from './tenants.js';

// Rendering for the dynamic OG cards (server/og.ts has the pure parts).
// api/shop-page.ts imports this module dynamically on /og/* routes only, so
// sharp stays out of the page-serving path.
//
// Failure policy: a logo that cannot be fetched safely just leaves the card
// logo-less. Anything else going wrong (poster unreachable, sharp error,
// unknown shop) serves the static card instead — a link preview must never
// be a broken image. The static fallback is transcoded to PNG so its type
// matches the .png URL and the og:image:type the page declared.
//
// Tenant states: live shops get their card; paused shops get their card
// with X-Robots-Tag: noindex (their page is noindex too); fixture and
// offboarded shops get the static fallback, noindex — a test shop or a
// closed shop must not keep minting branded cards. The demo's card is the
// configurator card it canonicalises to.

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const LOGO_MAX_BYTES = 2 * 1024 * 1024; // the upload cap in the shop editor
const POSTER_MAX_BYTES = 3 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 2500;
/** Poster + logo together, redirects included, must land inside this. */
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

/**
 * Decodes and re-encodes an untrusted image at card size; rejects bombs.
 * EXIF orientation is applied (a phone-photo logo must not render sideways)
 * and small images are never enlarged into blur.
 */
async function prepareImage(bytes: Buffer, width: number, height?: number): Promise<Buffer> {
  try {
    const image = sharp(bytes, { limitInputPixels: 4096 * 4096 });
    const meta = await image.metadata();
    if (!meta.format || !['png', 'jpeg', 'webp'].includes(meta.format))
      throw new ImageError('unsupported image format', true);
    if (!meta.width || !meta.height || meta.width > 8192 || meta.height > 8192)
      throw new ImageError('image dimensions', true);
    return await image
      .rotate()
      .resize(
        height
          ? { width, height, fit: 'inside', withoutEnlargement: true }
          : { width, withoutEnlargement: true },
      )
      .png()
      .toBuffer();
  } catch (error) {
    if (error instanceof ImageError) throw error;
    // Undecodable bytes are deterministic for this logo/poster URL.
    throw new ImageError(error instanceof Error ? error.message : 'image decode failed', true);
  }
}

export type OgRenderDeps = {
  origin: string;
  fetchImpl?: FetchImpl;
  /** Forwarded only to same-origin hops (preview deployments sit behind sign-in). */
  cookie?: string;
  /** Overall poster+logo fetch deadline; tests shrink it. */
  fetchDeadlineMs?: number;
};

type RenderedCard = { png: Buffer; retryCache: boolean };

async function renderCard(
  card: OgCard,
  posterPath: string,
  logo: string | undefined,
  deps: OgRenderDeps,
): Promise<RenderedCard> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const deadlineAt = Date.now() + (deps.fetchDeadlineMs ?? FETCH_DEADLINE_MS);
  const shared = { fetchImpl, origin: deps.origin, cookie: deps.cookie, deadlineAt };

  // The grillz visual: the poster still of the set the builder opens on.
  const posterPromise = fetchImage(new URL(posterPath, deps.origin), {
    ...shared,
    maxBytes: POSTER_MAX_BYTES,
    validate: (url) => isFetchableAssetUrl(url, deps.origin),
  }).then((bytes) => prepareImage(bytes, 660));
  // The logo is decoration: any trouble with it leaves a logo-less card. An
  // unsafe logo URL is deterministic for this config version, so the
  // logo-less card caches normally; only a transient fetch failure earns
  // the retry TTL. Poster and logo fetch in parallel under one deadline,
  // so a slow logo cannot stack its timeout behind the poster's.
  const logoUrl = safeLogoUrl(logo, deps.origin);
  const logoPromise: Promise<{ png: Buffer | null; retryCache: boolean }> = logoUrl
    ? fetchImage(logoUrl, {
        ...shared,
        maxBytes: LOGO_MAX_BYTES,
        // Every hop must pass the same allowlist the first URL did.
        validate: (url) => isFetchableLogoUrl(url, deps.origin),
      })
        .then(async (bytes) => ({
          png: await prepareImage(bytes, LOGO_BOX.innerWidth, LOGO_BOX.innerHeight),
          retryCache: false,
        }))
        .catch((error: unknown) => ({ png: null, retryCache: !isDeterministic(error) }))
    : Promise.resolve({ png: null, retryCache: false });

  const [poster, logoResult] = await Promise.all([posterPromise, logoPromise]);
  const logoPng = logoResult.png;
  const posterMeta = await sharp(poster).metadata();

  const composites: OverlayOptions[] = [
    {
      input: poster,
      left: OG_WIDTH - (posterMeta.width ?? 660) + 40,
      top: Math.round((OG_HEIGHT - (posterMeta.height ?? 330)) / 2) + 30,
    },
  ];
  if (logoPng) {
    const meta = await sharp(logoPng).metadata();
    composites.push({
      input: logoPng,
      left: LOGO_BOX.x + Math.round((LOGO_BOX.width - (meta.width ?? LOGO_BOX.innerWidth)) / 2),
      top: LOGO_BOX.y + Math.round((LOGO_BOX.height - (meta.height ?? LOGO_BOX.innerHeight)) / 2),
    });
  }
  const png = await sharp(Buffer.from(buildOgSvg({ ...card, logoChip: Boolean(logoPng) })))
    .composite(composites)
    .png({ compressionLevel: 9 })
    .toBuffer();
  return { png, retryCache: logoResult.retryCache };
}

export async function renderShopOg(tenant: PublishedTenant, deps: OgRenderDeps): Promise<RenderedCard> {
  const brand = tenant.config.brand;
  const poster =
    posterFor(defaultTooth(tenant.config.catalog), defaultSet(tenant.config.catalog, tenant.config.pricing)) ??
    '/assets/posters/set-yellow.webp';
  return renderCard(
    {
      eyebrow: 'Custom grillz',
      title: brand.name,
      subtitle: ['Design your custom grillz in 3D', 'and see the price as you build.'],
      pill: 'Instant quote as you build',
      accent: brand.accent,
      logoChip: false,
      footer: brand.poweredBy ? 'Powered by VVS Lab' : undefined,
    },
    poster,
    brand.logo,
    deps,
  );
}

export async function renderConfiguratorOg(deps: OgRenderDeps): Promise<RenderedCard> {
  return renderCard(
    {
      eyebrow: 'VVS Lab',
      title: 'Design your custom grillz',
      subtitle: ['Pick your teeth, metal, style', 'and stones in 3D.'],
      pill: 'See your price instantly',
      accent: '#CE4257',
      logoChip: false,
      footer: 'vvslab.io/configurator',
    },
    '/assets/posters/set-yellow.webp',
    '/assets/vvs/logo-mark.png',
    deps,
  );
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
};

const imageResponse = (png: Buffer, cache: string, noindex: boolean) =>
  new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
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
 * The static card, transcoded to PNG so the served type matches the .png
 * URL and the declared og:image:type; a redirect to the JPEG only if even
 * that fails.
 */
async function staticFallback(deps: OgRenderDeps, noindex: boolean): Promise<Response> {
  try {
    const bytes = await fetchImage(new URL(STATIC_OG_PATH, deps.origin), {
      maxBytes: POSTER_MAX_BYTES,
      validate: (url) => isFetchableAssetUrl(url, deps.origin),
      fetchImpl: deps.fetchImpl ?? fetch,
      origin: deps.origin,
      cookie: deps.cookie,
      deadlineAt: Date.now() + (deps.fetchDeadlineMs ?? FETCH_DEADLINE_MS),
    });
    const png = await sharp(bytes, { limitInputPixels: 4096 * 4096 })
      .rotate()
      .resize(OG_WIDTH, OG_HEIGHT, { fit: 'cover' })
      .png({ compressionLevel: 9 })
      .toBuffer();
    return imageResponse(png, RETRY_CACHE, noindex);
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

/**
 * Serves /og/shop/<slug>.png and /og/configurator.png. The slug is the only
 * input; card text comes from the published config, so no query parameter
 * can put words on a branded card. ?v= is only ever compared against the
 * canonical version and answered with a redirect to the URL we build.
 */
export async function handleOgImage(
  route: 'og-shop' | 'og-configurator',
  slug: string | null,
  deps: OgHandlerDeps,
): Promise<Response> {
  const versionOk = (expected: string) =>
    deps.versionParams === undefined ||
    (deps.versionParams.length === 1 && deps.versionParams[0] === expected);
  try {
    if (route === 'og-configurator') {
      if (!versionOk(String(OG_VERSION)))
        return canonicalRedirect(configuratorOgImageUrl(deps.origin), false);
      const rendered = await renderConfiguratorOg(deps);
      return imageResponse(rendered.png, rendered.retryCache ? RETRY_CACHE : CARD_CACHE, false);
    }

    if (!slug || !isOgSlug(slug)) return staticFallback(deps, true);
    const lookup = await deps.getTenant(slug);
    if (!lookup.ok) {
      // A missing shop is deterministic (noindex the generic card); a
      // database outage is not — the next scrape should retry, indexable.
      return staticFallback(deps, lookup.reason !== 'unavailable');
    }
    const tenant = lookup.tenant;
    // The demo canonicalises to /configurator, so its card does too.
    if (tenant.kind === 'demo')
      return canonicalRedirect(configuratorOgImageUrl(deps.origin), false);
    // Fixture (internal test) and offboarded (closed) shops serve the
    // generic card, never a branded one, and stay out of image indexes.
    if (tenant.kind === 'fixture' || tenant.status === 'offboarded')
      return staticFallback(deps, true);
    // Paused shops still preview as themselves (their page does), but the
    // card is noindex like the page; live shops are indexable.
    const noindex = tenant.status !== 'live';
    if (!versionOk(`${OG_VERSION}.${tenant.version}`))
      return canonicalRedirect(shopOgImageUrl(deps.origin, tenant.slug, tenant.version), noindex);
    const rendered = await renderShopOg(tenant, deps);
    return imageResponse(rendered.png, rendered.retryCache ? RETRY_CACHE : CARD_CACHE, noindex);
  } catch (error) {
    console.error('og card render failed', route, slug, error instanceof Error ? error.message : error);
    return staticFallback(deps, false);
  }
}
