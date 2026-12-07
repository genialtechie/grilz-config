// The shop's main address is its active custom domain (MAG-243). vvslab.io/b/<slug> redirects there while it's active.
// Cached for a minute, like the host lookup in tenants.ts, so a domain that goes live or stops is seen soon.

type Env = { SUPABASE_URL?: string; SUPABASE_SERVICE_ROLE_KEY?: string };
const cache = new Map<string, { at: number; domain: string | null }>();

export async function primaryDomainFor(slug: string, env: Env): Promise<string | null> {
  const key = slug.toLowerCase();
  if (!/^[a-z0-9-]{1,80}$/.test(key) || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 60_000) return hit.domain;
  try {
    const query = new URLSearchParams({ status: 'eq.active', select: 'domain,tenants!inner(slug)', 'tenants.slug': `eq.${key}` });
    const response = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/tenant_domains?${query}`, {
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` },
    });
    if (!response.ok) return null;
    const rows = (await response.json()) as { domain: string }[];
    const domain = rows[0]?.domain ?? null;
    cache.set(key, { at: Date.now(), domain });
    return domain;
  } catch {
    return null;
  }
}
