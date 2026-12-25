import type { Db } from './db.js';

// Custom domains (build.theirshop.com). The server adds the domain to the Vercel
// project, which issues the TLS certificate once DNS points at Vercel; we then
// map the host to the shop. Env: VERCEL_DOMAINS_TOKEN, VERCEL_PROJECT_ID and
// (for team projects) VERCEL_TEAM_ID.

export type DomainEnv = { VERCEL_DOMAINS_TOKEN?: string; VERCEL_PROJECT_ID?: string; VERCEL_TEAM_ID?: string };

export type DnsRecord = { type: 'CNAME' | 'A' | 'TXT'; name: string; value: string; why: string };
/**
 * `showing`: for an active domain, whether https://<domain>/ actually serves
 * the shop (MAG-198). DNS and Vercel can both be right while the page isn't.
 */
export type DomainState = { domain: string; status: 'pending' | 'active'; records: DnsRecord[]; problem?: string; showing?: boolean };
type DomainRow = { id: string; tenant_id: string; domain: string; status: 'pending' | 'active'; verification: { type: string; domain: string; value: string }[] };

const HOST = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** Our own and shared hosting domains can't be claimed by a shop. */
const BLOCKED = ['magpollo.com', 'vvslab.io', 'vercel.app', 'vercel.com', 'vercel.sh', 'now.sh', 'supabase.co', 'supabase.com', 'localhost', 'github.io', 'netlify.app', 'pages.dev', 'workers.dev'];

export const hasDomains = (env: DomainEnv) => Boolean(env.VERCEL_DOMAINS_TOKEN && env.VERCEL_PROJECT_ID);

/** Normalises what an owner types ("https://Build.Shop.com/") to a hostname, or explains why it can't be used. */
export function normaliseDomain(input: string): { ok: true; domain: string } | { ok: false; message: string } {
  const domain = input.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').replace(/\.$/, '');
  if (!HOST.test(domain) || domain.length > 253) return { ok: false, message: 'Enter a domain like build.yourshop.com.' };
  if (BLOCKED.some((blocked) => domain === blocked || domain.endsWith(`.${blocked}`))) return { ok: false, message: 'That domain can’t be used. Use one your shop owns.' };
  if (domain.startsWith('www.')) return { ok: false, message: 'Use a subdomain such as build.yourshop.com, so your main website keeps working.' };
  return { ok: true, domain };
}

/** Endings that are two parts long, so the shop's own domain is three (goldmouth.co.uk). */
const TWO_PART_ENDING = /\.(?:(?:co|org|me|ltd|plc)\.uk|(?:com|net|org|id)\.au|(?:co|net|org)\.(?:nz|za|il)|co\.(?:in|jp|kr|id|ke|th)|com\.(?:ar|bd|br|cn|co|cy|do|ec|eg|gh|gt|hk|jm|kw|lb|mt|mx|my|ng|pa|pe|ph|pk|pr|py|qa|sa|sg|tr|tt|tw|ua|uy|ve|vn))$/;

/** The part a shop registered: goldmouth.com for build.goldmouth.com. The bare domain is its own base. */
const baseDomain = (domain: string) => domain.split('.').slice(TWO_PART_ENDING.test(domain) ? -3 : -2).join('.');
const isBare = (domain: string) => baseDomain(domain) === domain;

/** The values Vercel recommends for this project (MAG-243). The defaults are used when Vercel doesn't say. */
export type DnsValues = { a: string; cname: string };
const DEFAULT_DNS: DnsValues = { a: '76.76.21.21', cname: 'cname.vercel-dns.com' };

/** From a domain's config on Vercel: its recommended A and CNAME values, when it gives them. */
export function dnsValuesFrom(config: { recommendedIPv4?: { value?: string[] }[]; recommendedCNAME?: { value?: string }[] } | undefined): DnsValues {
  const a = config?.recommendedIPv4?.[0]?.value?.[0];
  const cname = config?.recommendedCNAME?.[0]?.value;
  return { a: a ?? DEFAULT_DNS.a, cname: cname ?? DEFAULT_DNS.cname };
}

/**
 * A subdomain points a CNAME at Vercel; an apex domain uses an A record, plus a www CNAME that Vercel
 * redirects to the apex (MAG-243).
 */
export function dnsRecords(domain: string, verification: DomainRow['verification'] = [], values: DnsValues = DEFAULT_DNS): DnsRecord[] {
  const base = baseDomain(domain);
  const records: DnsRecord[] = isBare(domain)
    ? [
        { type: 'A', name: '@', value: values.a, why: 'Points your domain at VVS Lab' },
        { type: 'CNAME', name: 'www', value: values.cname, why: 'Sends www to your domain' },
      ]
    : [{ type: 'CNAME', name: domain.slice(0, -base.length - 1), value: values.cname, why: 'Points this address at VVS Lab' }];
  for (const item of verification) {
    if (item.type === 'TXT') records.push({ type: 'TXT', name: item.domain.replace(`.${base}`, ''), value: item.value, why: 'Proves you own the domain' });
  }
  return records;
}

async function vercel<T>(env: DomainEnv, method: string, path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: T & { error?: { code?: string; message?: string } } }> {
  const url = new URL(`https://api.vercel.com${path}`);
  if (env.VERCEL_TEAM_ID) url.searchParams.set('teamId', env.VERCEL_TEAM_ID);
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${env.VERCEL_DOMAINS_TOKEN}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: { code?: string; message?: string } };
  return { ok: response.ok, status: response.status, data };
}

/** Vercel failed to answer, as opposed to saying no (400: not verified yet, 404: no such domain). */
const noAnswer = (result: { ok: boolean; status: number }) => !result.ok && ([401, 403, 429].includes(result.status) || result.status >= 500);

type ProjectDomain = { name: string; verified: boolean; verification?: DomainRow['verification'] };
type RecommendedConfig = { misconfigured?: boolean; recommendedIPv4?: { value?: string[] }[]; recommendedCNAME?: { value?: string }[] };

const project = (env: DomainEnv) => encodeURIComponent(env.VERCEL_PROJECT_ID ?? '');

/** The marker shop-page puts in a custom domain's page (server/shopPage.ts customDomainHead). */
export const shopMarker = (slug: string) => `<meta name="vvs-shop" content="${slug}"`;

const NOT_SHOWING = 'Connected, but not showing your shop yet. Check again in a few minutes; if it stays like this, message VVS Lab.';

/**
 * Does https://<domain>/ serve this shop? Fetches the page the way a visitor
 * would (fresh, not from the cache) and looks for the shop's marker. A
 * redirect, an error or a timeout counts as no.
 */
export async function servesShop(domain: string, slug: string): Promise<boolean> {
  try {
    const response = await fetch(`https://${domain}/?vvs_check=${Date.now()}`, { headers: { accept: 'text/html' }, redirect: 'manual', signal: AbortSignal.timeout(8000) });
    if (!response.ok) return false;
    return (await response.text()).includes(shopMarker(slug));
  } catch {
    return false;
  }
}

/** An active domain's page, checked: whether it shows the shop, and what to say when it doesn't. */
async function showingState(db: Db, tenantId: string, domain: string): Promise<Pick<DomainState, 'showing' | 'problem'>> {
  const [tenant] = await db.select<{ slug: string }>('tenants', { id: `eq.${tenantId}`, select: 'slug' });
  const showing = Boolean(tenant) && (await servesShop(domain, tenant.slug));
  return showing ? { showing } : { showing, problem: NOT_SHOWING };
}

export async function domainState(db: Db, env: DomainEnv, tenantId: string): Promise<DomainState | null> {
  const [row] = await db.select<DomainRow>('tenant_domains', { tenant_id: `eq.${tenantId}`, select: 'id,tenant_id,domain,status,verification' });
  if (!row) return null;
  const values = hasDomains(env) ? dnsValuesFrom((await vercel<RecommendedConfig>(env, 'GET', `/v6/domains/${encodeURIComponent(row.domain)}/config`)).data) : DEFAULT_DNS;
  const state: DomainState = { domain: row.domain, status: row.status, records: dnsRecords(row.domain, row.verification, values) };
  return row.status === 'active' ? { ...state, ...(await showingState(db, tenantId, row.domain)) } : state;
}

export async function addDomain(db: Db, env: DomainEnv, tenantId: string, userId: string, input: string): Promise<{ status: number; body: unknown }> {
  if (!hasDomains(env)) return { status: 503, body: { error: 'not_configured', message: 'Custom domains aren’t switched on yet. Message VVS Lab.' } };
  const parsed = normaliseDomain(input);
  if (!parsed.ok) return { status: 400, body: { error: 'invalid', message: parsed.message } };
  const existing = await db.select<DomainRow>('tenant_domains', { tenant_id: `eq.${tenantId}`, select: 'id,domain' });
  if (existing.length) return { status: 409, body: { error: 'has_domain', message: `Remove ${existing[0].domain} first. A shop has one custom domain.` } };
  // A claim that never got its DNS set up lapses after 48 hours, so nobody can
  // block a domain they don't control by claiming it first.
  const [taken] = await db.select<{ id: string; status: string; created_at: string }>('tenant_domains', { domain: `eq.${parsed.domain}`, select: 'id,status,created_at' });
  if (taken) {
    const stale = taken.status === 'pending' && Date.now() - new Date(taken.created_at).getTime() > 48 * 3600_000;
    if (!stale) return { status: 409, body: { error: 'taken', message: 'That domain is already connected to another shop.' } };
    await db.remove('tenant_domains', { id: `eq.${taken.id}` });
  }

  const added = await vercel<ProjectDomain>(env, 'POST', `/v10/projects/${project(env)}/domains`, { name: parsed.domain });
  if (!added.ok && added.data.error?.code !== 'domain_already_in_use_by_project') {
    const code = added.data.error?.code ?? '';
    const message = /in_use|already/.test(code) ? 'That domain is used by another website on Vercel. Remove it there first, or use a different subdomain.' : 'Couldn’t add the domain. Check it and try again.';
    console.error('vercel add domain', added.status, code);
    return { status: 409, body: { error: 'vercel', message } };
  }
  const verification = added.data.verification ?? [];
  // A bare domain also gets www, which Vercel redirects to the bare domain (MAG-243). A subdomain doesn't.
  if (isBare(parsed.domain)) {
    const www = await vercel(env, 'POST', `/v10/projects/${project(env)}/domains`, { name: `www.${parsed.domain}`, redirect: parsed.domain, redirectStatusCode: 308 });
    if (!www.ok && www.data.error?.code !== 'domain_already_in_use_by_project') console.error('vercel add www', www.status, www.data.error?.code ?? '');
  }
  const config = await vercel<RecommendedConfig>(env, 'GET', `/v6/domains/${encodeURIComponent(parsed.domain)}/config`);
  const values = dnsValuesFrom(config.data);
  await db.insert('tenant_domains', { tenant_id: tenantId, domain: parsed.domain, status: 'pending', verification, created_by: userId });
  return { status: 200, body: { domain: parsed.domain, status: 'pending', records: dnsRecords(parsed.domain, verification, values) } };
}

/**
 * Asks Vercel whether the domain is verified and DNS points at it; marks it
 * active when both are true (that is what maps the host to the shop). Then
 * loads the domain's page to confirm it shows the shop before it reads "Live".
 */
export async function checkDomain(db: Db, env: DomainEnv, tenantId: string): Promise<{ status: number; body: unknown }> {
  if (!hasDomains(env)) return { status: 503, body: { error: 'not_configured', message: 'Custom domains aren’t switched on yet.' } };
  const [row] = await db.select<DomainRow>('tenant_domains', { tenant_id: `eq.${tenantId}`, select: 'id,tenant_id,domain,status,verification' });
  if (!row) return { status: 404, body: { error: 'not_found' } };
  let info = await vercel<ProjectDomain>(env, 'GET', `/v9/projects/${project(env)}/domains/${encodeURIComponent(row.domain)}`);
  if (info.ok && !info.data.verified) info = await vercel<ProjectDomain>(env, 'POST', `/v9/projects/${project(env)}/domains/${encodeURIComponent(row.domain)}/verify`);
  const config = await vercel<RecommendedConfig>(env, 'GET', `/v6/domains/${encodeURIComponent(row.domain)}/config`);
  // A rate limit, an expired token or an outage at Vercel says nothing about the domain: a live one stays live.
  if (noAnswer(info) || noAnswer(config)) {
    console.error('vercel check domain', info.status, config.status);
    return { status: 502, body: { error: 'vercel', message: 'Something went wrong. Try again.' } };
  }
  const verified = Boolean(info.ok && info.data.verified);
  const pointed = Boolean(config.ok && config.data.misconfigured === false);
  const verification = info.data.verification ?? row.verification;
  const status = verified && pointed ? 'active' : 'pending';
  const now = new Date().toISOString();
  await db.update('tenant_domains', { id: `eq.${row.id}` }, { status, verification, checked_at: now, ...(status === 'active' && row.status !== 'active' ? { verified_at: now } : {}) });
  const records = dnsRecords(row.domain, verification, dnsValuesFrom(config.data));
  if (status === 'active') return { status: 200, body: { domain: row.domain, status, records, ...(await showingState(db, tenantId, row.domain)) } };
  const problem = !pointed ? 'DNS isn’t pointing at VVS Lab yet. Changes can take up to an hour.' : 'Waiting for Vercel to confirm you own the domain (the TXT record).';
  return { status: 200, body: { domain: row.domain, status, records, problem } };
}

export async function removeDomain(db: Db, env: DomainEnv, tenantId: string): Promise<{ status: number; body: unknown }> {
  const [row] = await db.select<DomainRow>('tenant_domains', { tenant_id: `eq.${tenantId}`, select: 'id,domain' });
  if (!row) return { status: 200, body: { removed: false } };
  if (hasDomains(env)) {
    const removed = await vercel(env, 'DELETE', `/v9/projects/${project(env)}/domains/${encodeURIComponent(row.domain)}`);
    if (!removed.ok && removed.status !== 404) return { status: 502, body: { error: 'vercel', message: 'Couldn’t remove the domain. Try again.' } };
    if (isBare(row.domain)) await vercel(env, 'DELETE', `/v9/projects/${project(env)}/domains/${encodeURIComponent(`www.${row.domain}`)}`);
  }
  await db.remove('tenant_domains', { id: `eq.${row.id}` });
  return { status: 200, body: { removed: true } };
}
