// The shop's main address is its active custom domain (MAG-243). vvslab.io/b/<slug> redirects there while it's active.
// Cached for a minute, like the host lookup in tenants.ts, so a domain that goes live or stops is seen soon.
// The middleware waits for this in front of every /b/ page, cached ones included, so it never waits long: when the
// database is slow or down, the last known domain is used (up to 10 minutes old), and the page is served without one.

type Env = { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };
/** `at`: when the database last answered. `until`: when to ask again. */
const cache = new Map<string, { at: number; until: number; domain: string | null }>();
const STALE_MS = 10 * 60_000;

export async function primaryDomainFor(slug: string, env: Env): Promise<string | null> {
  const key = slug.toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(key) || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const hit = cache.get(key);
  if (hit && Date.now() < hit.until) return hit.domain;
  const failed = () => {
    const domain = hit && Date.now() - hit.at < STALE_MS ? hit.domain : null;
    cache.set(key, { at: domain && hit ? hit.at : 0, until: Date.now() + 10_000, domain });
    return domain;
  };
  try {
    const query = new URLSearchParams({ status: 'eq.active', select: 'domain,tenants!inner(slug)', 'tenants.slug': `eq.${key}` });
    const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/tenant_domains?${query}`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
      signal: AbortSignal.timeout(1000),
    });
    if (!response.ok) return failed();
    const rows = (await response.json()) as { domain: string }[];
    const domain = rows[0]?.domain ?? null;
    cache.set(key, { at: Date.now(), until: Date.now() + 60_000, domain });
    return domain;
  } catch {
    return failed();
  }
}
