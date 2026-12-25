import { dangerouslyDeleteByTag } from '@vercel/functions';
import { withMarketQuote } from '../src/lib/metalMarket.js';
import { parseTenantConfig, type TenantConfig } from '../src/lib/tenant/schema.js';
import { OWN_SITE_CONFIG } from '../src/lib/tenant/vvslab.js';
import { trialExpired } from '../src/lib/trial.js';
import { latestSpot } from './metalPrices.js';

// Loads a tenant's published config from Supabase (PostgREST, service role).
// Shared by /api/tenant, /api/render and the link-preview page. Tenant zero
// (vvslab) is bundled with the app as a fallback so the public demo never
// depends on the database being reachable: the demo reads its published
// config from the database like any other shop (MAG-223) and falls back to
// the bundle when the database cannot serve it.

export type TenantEnv = { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };

export type TenantStatus = 'live' | 'paused' | 'offboarded';

export type PublishedTenant = {
  id: string | null;
  slug: string;
  name: string;
  status: TenantStatus;
  kind: 'demo' | 'shop' | 'fixture';
  version: number;
  config: TenantConfig;
  /** The shop has an active promo code: the builder shows the code field (never the codes). */
  promos?: boolean;
};

export type TenantLookup =
  | { ok: true; tenant: PublishedTenant }
  | { ok: false; reason: 'invalid_slug' | 'not_found' | 'unavailable' };

const SLUG = /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/;
const CACHE_MS = 20_000;
/** When the database fails, a copy up to this old is still used. Longer, and a closed shop could stay open. */
export const STALE_MS = 10 * 60_000;
const cache = new Map<string, { at: number; value: TenantLookup }>();

export const TENANT_ZERO: PublishedTenant = {
  id: null,
  slug: 'vvslab',
  name: 'VVS Lab',
  status: 'live',
  kind: 'demo',
  version: 0,
  config: OWN_SITE_CONFIG,
};

export const isValidSlug = (slug: string) => SLUG.test(slug);

type Row = {
  id: string;
  slug: string;
  name: string;
  status: string;
  kind: string;
  published_version: number | null;
  plan: string | null;
  trial_ends_at: string | null;
  billing_status: string | null;
  tenant_configs: { version: number; config: unknown }[];
};

/**
 * The demo (VVS Lab's own site) reads what admin published for "vvslab", like
 * any shop (Dec 2). It is always a demo and never paused or closed: without a
 * database, or when the lookup fails or isn't live, the bundled copy serves.
 */
export async function getPublishedTenant(slug: string, env: TenantEnv): Promise<TenantLookup> {
  if (!isValidSlug(slug)) return { ok: false, reason: 'invalid_slug' };
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;

  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  // The demo is bundled so it loads without a database; with one configured
  // it reads its published config like any other shop and only falls back
  // to the bundle when the database cannot serve it (MAG-223).
  if (!url || !key) {
    return slug === TENANT_ZERO.slug ? { ok: true, tenant: TENANT_ZERO } : { ok: false, reason: 'unavailable' };
  }

  // The database can't answer: the last good copy, then the bundled demo.
  const fallback = (): TenantLookup => {
    if (hit && Date.now() - hit.at < STALE_MS) return hit.value;
    return slug === TENANT_ZERO.slug ? { ok: true, tenant: TENANT_ZERO } : { ok: false, reason: 'unavailable' };
  };

  let value: TenantLookup;
  try {
    const query = new URLSearchParams({
      slug: `eq.${slug}`,
      status: 'in.(live,paused,offboarded)',
      select: 'id,slug,name,status,kind,published_version,plan,trial_ends_at,billing_status,tenant_configs!tenant_configs_tenant_id_fkey!inner(version,config)',
      'tenant_configs.status': 'eq.published',
    });
    const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/tenants?${query}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}`, Accept: 'application/json' },
    });
    if (!response.ok) {
      console.error('tenant lookup failed', slug, response.status);
      return fallback();
    }
    const rows = (await response.json()) as Row[];
    const row = rows[0];
    const published = row?.tenant_configs.find((config) => config.version === row.published_version);
    if (!row || !published) {
      value = { ok: false, reason: 'not_found' };
    } else {
      // MAG-223 (Opus review): a demo row written before MAG-212 has no
      // builderVersion, and the schema defaults a missing flag to v1 — so
      // the demo would silently downgrade to the old builder. Inject v2
      // for the demo slug only, and only when the key is omitted: an
      // explicit v1 is respected. Pre-parse — after parsing, the omission
      // signal is gone. Real shops are never touched.
      const storedConfig =
        slug === TENANT_ZERO.slug && typeof published.config === 'object' && published.config !== null && !('builderVersion' in published.config)
          ? { ...(published.config as Record<string, unknown>), builderVersion: 'v2' }
          : published.config;
      const parsed = parseTenantConfig(storedConfig);
      if (!parsed.ok) {
        console.error('tenant config invalid', slug, parsed.issues.slice(0, 3));
        value = { ok: false, reason: 'not_found' };
      } else {
        // A shop on market pricing gets today's per-tooth quote (or its fixed prices without one).
        const [pricing, promos] = await Promise.all([quotedPricing(parsed.config.pricing, env), hasActivePromo(row.id, env)]);
        value = {
          ok: true,
          tenant: {
            id: row.id,
            slug: row.slug,
            name: row.name,
            // The trial gate takes effect the moment it ends, not at the nightly cron.
            // Demo pages are showcase pages, not trial shops: the demo never
            // goes paused on a trial end, whatever its stored trial fields say.
            status: row.status === 'live' && slug !== TENANT_ZERO.slug && trialExpired(row) ? 'paused' : (row.status as TenantStatus),
            // The demo is a demo whatever the row says: kind drives lead routing
            // and the builder's demo treatment, so it comes from the slug, not the row.
            kind: slug === TENANT_ZERO.slug ? 'demo' : (row.kind as PublishedTenant['kind']),
            version: published.version,
            config: { ...parsed.config, pricing },
            promos,
          },
        };
      }
    }
  } catch (error) {
    console.error('tenant lookup error', slug, error instanceof Error ? error.message : error);
    return fallback();
  }
  // The demo falls back to the bundled config when the database has no
  // published config for it (or the stored config is invalid) — it never
  // 404s or 503s on a missing database row.
  if (!value.ok && slug === TENANT_ZERO.slug) return { ok: true, tenant: TENANT_ZERO };
  // Only live shops are kept in memory. Instances don't share memory, so a paused
  // shop that pays (or is switched back on) must show up on the next request.
  if (value.ok && value.tenant.status === 'live') cache.set(slug, { at: Date.now(), value });
  else cache.delete(slug);
  return value;
}

/** The pricing customers see now: metal linked to the market gets today's quote. */
export const quotedPricing = async (pricing: TenantConfig['pricing'], env: TenantEnv) => (pricing.market ? withMarketQuote(pricing, await latestSpot(env)) : pricing);

/** Whether a shop has a code customers can use now. A failed check hides the field rather than the builder. */
export async function hasActivePromo(tenantId: string, env: TenantEnv) {
  try {
    const query = new URLSearchParams({ tenant_id: `eq.${tenantId}`, active: 'is.true', or: `(expires_at.is.null,expires_at.gt.${new Date().toISOString()})`, select: 'id', limit: '1' });
    const response = await fetch(`${env.SUPABASE_URL!.replace(/\/$/, '')}/rest/v1/promo_codes?${query}`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY!, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`, Accept: 'application/json' },
    });
    return response.ok && ((await response.json()) as unknown[]).length > 0;
  } catch {
    return false;
  }
}

/** The CDN cache tag on a shop's /api/tenant response. */
export const tenantCacheTag = (slug: string) => `tenant:${slug}`;

/** Drops a shop's cached config here and at the edge, after its status or billing changed. */
export async function forgetTenant(slug: string) {
  cache.delete(slug);
  try {
    await dangerouslyDeleteByTag(tenantCacheTag(slug));
  } catch (error) {
    console.error('tenant cache purge failed', slug, error instanceof Error ? error.message : error);
  }
}

/**
 * Pricing without what the shop's metal costs it (grams, labour, markup): the builder reads only the quote made
 * from them. The empty values are there because the config's schema asks for them.
 */
const publicPricing = ({ market, ...pricing }: TenantConfig['pricing']): TenantConfig['pricing'] =>
  market?.enabled ? { ...pricing, market: { enabled: true, quote: market.quote, gramsPerTooth: {}, labourPerTooth: {}, markupPercent: 0 } } : pricing;

/** The public view of a tenant: never includes lead routes, metal costs or internal ids. */
export const publicTenant = (tenant: PublishedTenant) => ({
  slug: tenant.slug,
  kind: tenant.kind,
  status: tenant.status,
  version: tenant.version,
  promos: Boolean(tenant.promos),
  config: { ...tenant.config, pricing: publicPricing(tenant.config.pricing), leads: { email: [], sms: [] } },
});

const idCache = new Map<string, string>();

/** The database id for a tenant. Tenant zero is bundled without one, so it is looked up by slug. */
export async function tenantIdFor(tenant: PublishedTenant, env: TenantEnv): Promise<string | null> {
  if (tenant.id) return tenant.id;
  const cached = idCache.get(tenant.slug);
  if (cached) return cached;
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  try {
    const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/tenants?${new URLSearchParams({ slug: `eq.${tenant.slug}`, select: 'id' })}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!response.ok) return null;
    const [row] = (await response.json()) as { id: string }[];
    if (row) idCache.set(tenant.slug, row.id);
    return row?.id ?? null;
  } catch {
    return null;
  }
}

/** How long the previous price list stays valid for sessions that started before a change. */
const GRACE_MS = 6 * 60 * 60 * 1000;

/**
 * The config a customer's session was priced with. A customer who started before
 * a new price list went live keeps the previous one for a few hours; any other
 * version (older lists, drafts) prices with the current config.
 */
export async function configForSession(tenant: PublishedTenant, version: unknown, env: TenantEnv): Promise<{ version: number; config: TenantConfig }> {
  const current = { version: tenant.version, config: tenant.config };
  if (typeof version !== 'number' || !Number.isInteger(version) || version === tenant.version || !tenant.id) return current;
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return current;
  try {
    const query = new URLSearchParams({
      tenant_id: `eq.${tenant.id}`,
      status: 'in.(published,archived)',
      published_at: 'not.is.null',
      select: 'version,config,published_at',
      order: 'published_at.desc',
      limit: '2',
    });
    const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/tenant_configs?${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
    if (!response.ok) return current;
    const [latest, previous] = (await response.json()) as { version: number; config: unknown; published_at: string }[];
    if (!latest || !previous || previous.version !== version || Date.now() - Date.parse(latest.published_at) > GRACE_MS) return current;
    const parsed = parseTenantConfig(previous.config);
    return parsed.ok ? { version: previous.version, config: parsed.config } : current;
  } catch {
    return current;
  }
}

const hostCache = new Map<string, { at: number; slug: string | null }>();

/**
 * The shop slug behind an active custom domain, or null when no shop has it. Cached for 60s (10s when not found, so
 * a newly verified domain goes live quickly). A failed lookup is `ok: false`, unless a recent answer is still known.
 */
export async function lookupHost(host: string, env: TenantEnv): Promise<{ ok: true; slug: string | null } | { ok: false }> {
  const domain = host.toLowerCase().replace(/:\d+$/, '');
  if (!/^[a-z0-9.-]{4,253}$/.test(domain)) return { ok: true, slug: null };
  const hit = hostCache.get(domain);
  if (hit && Date.now() - hit.at < (hit.slug ? 60_000 : 10_000)) return { ok: true, slug: hit.slug };
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return { ok: true, slug: null };
  const failed = () => (hit?.slug && Date.now() - hit.at < STALE_MS ? { ok: true as const, slug: hit.slug } : { ok: false as const });
  try {
    const query = new URLSearchParams({ domain: `eq.${domain}`, status: 'eq.active', select: 'tenants(slug,status)' });
    const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/tenant_domains?${query}`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
    });
    if (!response.ok) return failed();
    const rows = (await response.json()) as { tenants: { slug: string; status: string } | null }[];
    const slug = rows[0]?.tenants?.slug ?? null;
    hostCache.set(domain, { at: Date.now(), slug });
    return { ok: true, slug };
  } catch {
    return failed();
  }
}

/** The shop slug behind an active custom domain, or null when there is none or it can't be looked up. */
export async function slugForHost(host: string, env: TenantEnv): Promise<string | null> {
  const lookup = await lookupHost(host, env);
  return lookup.ok ? lookup.slug : null;
}
