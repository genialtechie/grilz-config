import type { ReadPrices } from '../lib/readPrices';
import type { Spot } from '../lib/metalMarket';
import { parseTenantConfig, type TenantConfig } from '../lib/tenant/schema';
import { supabase } from './supabase';
import type { ToDoClaim, ToDoInvite, ToDoLead, ToDoRows } from './toDo';

// Admin queries. Everything goes through row-level security as the signed-in
// user; the policies let platform admins read and write every shop.

export type TenantRow = {
  id: string;
  slug: string;
  name: string;
  kind: 'demo' | 'shop' | 'fixture';
  status: 'draft' | 'live' | 'paused' | 'offboarded';
  published_version: number | null;
  created_at: string;
  plan?: string | null;
  trial_ends_at?: string | null;
  trial_started_at?: string | null;
  billing_status?: string | null;
  current_period_end?: string | null;
};

const TENANT_COLUMNS = 'id,slug,name,kind,status,published_version,created_at,plan,trial_ends_at,trial_started_at,billing_status,current_period_end';

export const STATUS_LABEL: Record<TenantRow['status'], string> = { draft: 'Draft', live: 'Live', paused: 'Paused', offboarded: 'Offboarded' };

export type ConfigRow = { id: string; version: number; status: 'draft' | 'published' | 'archived'; config: unknown; created_at: string; published_at: string | null };

const CONFIG_COLUMNS = 'id,version,status,config,created_at,published_at';

export type LeadRow = {
  id: string;
  created_at: string;
  name: string;
  contact: string;
  email: string | null;
  note: string | null;
  status: string;
  total: number;
  deposit: number | null;
  render_status: string;
  notified_at: string | null;
  preview_path: string | null;
  photo_path: string | null;
  spec: { summary?: string[] };
  source: Record<string, string>;
  /** The promo code the customer used, and what it took off. */
  promo: { code: string; amount: number } | null;
  /** The contact is a phone the customer proved with a texted code (migration 20261117000001). */
  phone_verified: boolean;
};

const must = <T,>(result: { data: T | null; error: { message: string } | null }): T => {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
};

/**
 * Every row of a query, however many there are: the API caps a reply (at 1,000
 * rows by default) without an error. `page` must ask for an exact count and a
 * stable order.
 */
async function allRows<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null; count: number | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const result = await page(rows.length, rows.length + 999);
    const next = must(result) as T[];
    rows.push(...next);
    if (!next.length || rows.length >= (result.count ?? 0)) return rows;
  }
}

export const monthStart = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
};

export async function isAdmin(): Promise<boolean> {
  const db = supabase();
  const { data: user, error } = await db.auth.getUser();
  // A check that failed is not a "no": a dropped connection comes back as an error with no user.
  if (error) throw new Error(error.message);
  if (!user.user) return false;
  // Admins are granted by hand in the database (see supabase/README.md).
  const rows = must(await db.from('platform_admins').select('user_id').eq('user_id', user.user.id));
  return rows.length > 0;
}

export async function listTenants() {
  const db = supabase();
  const since = monthStart();
  // This month's rows for every shop at once, counted here: three requests however many shops there are.
  const [tenants, leads, usage] = await Promise.all([
    db.from('tenants').select(TENANT_COLUMNS).order('created_at').then((result) => must(result) as TenantRow[]),
    allRows<{ tenant_id: string }>((from, to) => db.from('leads').select('tenant_id', { count: 'exact' }).gte('created_at', since).order('created_at').order('id').range(from, to)),
    allRows<{ tenant_id: string; generations: number }>((from, to) => db.from('render_usage').select('tenant_id,generations', { count: 'exact' }).gte('created_at', since).order('created_at').order('id').range(from, to)),
  ]);
  return tenants.map((tenant) => ({
    ...tenant,
    leads: leads.filter((row) => row.tenant_id === tenant.id).length,
    generations: usage.reduce((sum, row) => (row.tenant_id === tenant.id ? sum + row.generations : sum), 0),
  }));
}

/** What the To do page is worked out from (toDo.ts): every shop, the leads still marked new, and who hasn't joined yet. */
export async function toDoRows(): Promise<ToDoRows> {
  const db = supabase();
  const [tenants, leads, invites, claims, members] = await Promise.all([
    db.from('tenants').select(TENANT_COLUMNS).order('created_at').then((result) => must(result) as TenantRow[]),
    allRows<ToDoLead>((from, to) => db.from('leads').select('id,tenant_id,created_at,name,contact,total,phone_verified,spec', { count: 'exact' }).eq('status', 'new').order('created_at').order('id').range(from, to)),
    allRows<ToDoInvite>((from, to) => db.from('member_invites').select('tenant_id,email,role,created_at', { count: 'exact' }).is('accepted_at', null).is('revoked_at', null).order('created_at').order('id').range(from, to)),
    allRows<ToDoClaim>((from, to) => db.from('claim_links').select('tenant_id,expires_at', { count: 'exact' }).is('claimed_at', null).is('revoked_at', null).order('created_at').order('id').range(from, to)),
    allRows<{ tenant_id: string }>((from, to) => db.from('members').select('tenant_id', { count: 'exact' }).order('tenant_id').order('user_id').range(from, to)),
  ]);
  return { tenants, leads, invites, claims, members };
}

/** When anyone on the shop's team last signed in; null if nobody has. */
export async function lastSignIn(tenantId: string): Promise<string | null> {
  const times = (await shopTeam(tenantId)).map((member) => member.last_sign_in_at).filter((at): at is string => Boolean(at));
  return times.sort().at(-1) ?? null;
}

export async function getTenant(slug: string) {
  const db = supabase();
  const [tenant] = must(await db.from('tenants').select(TENANT_COLUMNS).eq('slug', slug)) as TenantRow[];
  if (!tenant) return null;
  return { tenant, configs: await tenantConfigs(tenant.id) };
}

/** The shop's open draft and its published config, newest first. Older versions stay in the database (and in the export). */
export async function tenantConfigs(tenantId: string) {
  return must(await supabase().from('tenant_configs').select(CONFIG_COLUMNS).eq('tenant_id', tenantId).neq('status', 'archived').order('version', { ascending: false })) as ConfigRow[];
}

/** The config being worked on: the open draft, or the published one. */
export const currentRow = (configs: ConfigRow[]) => configs.find((row) => row.status === 'draft') ?? configs.find((row) => row.status === 'published') ?? configs[0];

export async function createTenant(input: { slug: string; name: string; kind: 'shop' | 'fixture'; config: TenantConfig }) {
  const db = supabase();
  const { data: user } = await db.auth.getUser();
  const [tenant] = must(await db.from('tenants').insert({ slug: input.slug, name: input.name, kind: input.kind, status: 'draft' }).select('id,slug')) as { id: string; slug: string }[];
  must(await db.from('tenant_configs').insert({ tenant_id: tenant.id, version: 1, config: input.config, status: 'draft', created_by: user.user?.id }).select('id'));
  return tenant;
}

/**
 * Saves the editor's config as the shop's draft: updates the open draft, or starts a new version.
 * `rename` is for admins: a member can't write the shop's name, publishing sets it.
 */
export async function saveDraft(tenant: Pick<TenantRow, 'id' | 'name'>, configs: ConfigRow[], config: TenantConfig, rename = true): Promise<ConfigRow> {
  const parsed = parseTenantConfig(config);
  if (!parsed.ok) throw new Error(parsed.issues[0]?.message ?? 'The config has errors.');
  const db = supabase();
  if (rename && tenant.name !== parsed.config.brand.name) await db.from('tenants').update({ name: parsed.config.brand.name }).eq('id', tenant.id);
  const draft = configs.find((row) => row.status === 'draft');
  if (!draft) return insertDraft(tenant.id, parsed.config);
  const [row] = must(await db.from('tenant_configs').update({ config: parsed.config }).eq('id', draft.id).select(CONFIG_COLUMNS)) as ConfigRow[];
  return row;
}

/** Starts a new version as a draft, after the newest one there is. */
export async function insertDraft(tenantId: string, config: TenantConfig): Promise<ConfigRow> {
  const db = supabase();
  const [{ data: user }, newest] = await Promise.all([
    db.auth.getUser(),
    db.from('tenant_configs').select('version').eq('tenant_id', tenantId).order('version', { ascending: false }).limit(1),
  ]);
  const version = ((must(newest) as { version: number }[])[0]?.version ?? 0) + 1;
  const [row] = must(await db.from('tenant_configs').insert({ tenant_id: tenantId, version, config, status: 'draft', created_by: user.user?.id }).select(CONFIG_COLUMNS)) as ConfigRow[];
  return row;
}

export async function setStatus(tenantId: string, status: TenantRow['status']) {
  return must(await supabase().rpc('set_tenant_status', { target: tenantId, next_status: status })) as string;
}

// ---------- Trials (MAG-220) ----------

/** Extends a shop's trial (+days, or to a set date). Admins only, on the server: it also logs the extension and brings a trial-paused shop back live. */
export const extendTrial = (tenantId: string, option: { days: number } | { date: string }) =>
  api<{ ok: boolean; endsAt: string; restored: boolean }>('trial_extend', { tenantId, ...option });

export type TrialExtension = { at: string; by: string | null; data: { from: string | null; to: string; days?: number; date?: string; restored?: boolean } };

/** A builder-version flip, as the publish functions log it (MAG-212). */
export type BuilderFlip = { at: string; by: string | null; data: { from: string; to: string; config_version: number } };

export async function latestBuilderFlip(tenantId: string): Promise<BuilderFlip | null> {
  const [row] = must(
    await supabase().from('tenant_events').select('created_at,actor,data').eq('tenant_id', tenantId).eq('type', 'builder_flipped').order('created_at', { ascending: false }).limit(1),
  ) as { created_at: string; actor: string | null; data: BuilderFlip['data'] }[];
  return row ? { at: row.created_at, by: row.actor, data: row.data } : null;
}

/** The latest trial extension for a shop, if the trial was ever extended. */
export async function latestTrialExtension(tenantId: string): Promise<TrialExtension | null> {
  const [row] = must(
    await supabase().from('tenant_events').select('created_at,actor,data').eq('tenant_id', tenantId).eq('type', 'trial_extended').order('created_at', { ascending: false }).limit(1),
  ) as { created_at: string; actor: string | null; data: TrialExtension['data'] }[];
  return row ? { at: row.created_at, by: row.actor, data: row.data } : null;
}

export async function uploadLogo(tenantId: string, file: File): Promise<string> {
  const db = supabase();
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('Logos must be PNG, JPEG or WebP.');
  const ext = file.type === 'image/webp' ? 'webp' : file.type === 'image/jpeg' ? 'jpg' : 'png';
  const path = `${tenantId}/logo-${Date.now()}.${ext}`;
  const { error } = await db.storage.from('tenant-assets').upload(path, file, { contentType: file.type, cacheControl: '31536000', upsert: false });
  if (error) throw new Error(error.message);
  return db.storage.from('tenant-assets').getPublicUrl(path).data.publicUrl;
}

export const LEADS_PAGE = 200;

/** A page of the shop's leads, newest first, with their photo, how the email went, and the team's notes and status changes (oldest first). */
export async function listLeads(tenantId: string, from = 0) {
  const db = supabase();
  const leads = must(
    await db
      .from('leads')
      .select('id,created_at,name,contact,email,note,status,total,deposit,render_status,notified_at,preview_path,photo_path,spec,source,phone_verified,promo:price->promo')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + LEADS_PAGE - 1),
  ) as LeadRow[];
  if (!leads.length) return [];
  const ids = leads.map((lead) => lead.id);
  const paths = leads.map((lead) => lead.photo_path ?? lead.preview_path).filter((path): path is string => Boolean(path));
  const [signed, events] = await Promise.all([
    paths.length ? db.storage.from('lead-media').createSignedUrls(paths, 3600).then((result) => result.data ?? []) : [],
    allRows<LeadEvent>((start, end) =>
      db.from('lead_events').select('lead_id,type,created_at,data', { count: 'exact' }).in('lead_id', ids).in('type', ['note', 'status', 'email_sent', 'email_failed', 'email_skipped']).order('created_at').order('id').range(start, end),
    ),
  ]);
  const urls = new Map(signed.map((item) => [item.path, item.signedUrl]));
  return leads.map((lead) => {
    const own = events.filter((item) => item.lead_id === lead.id);
    return {
      ...lead,
      image: urls.get(lead.photo_path ?? lead.preview_path ?? '') ?? null,
      delivery: own.filter((item) => item.type.startsWith('email')).at(-1)?.type ?? null,
      history: own.filter((item) => item.type === 'note' || item.type === 'status'),
    };
  });
}

/** What the customer was quoted, line by line, and how it was paid for. */
export async function leadPrice(leadId: string) {
  const [row] = must(await supabase().from('leads').select('price').eq('id', leadId)) as { price: { lines?: { label: string; amount: number }[]; quoted?: string[] } | null }[];
  return row?.price ?? null;
}

export async function setLeadStatus(leadId: string, status: string) {
  must(await supabase().from('leads').update({ status }).eq('id', leadId).select('id'));
}

// ---------- Shop dashboard (/dashboard) ----------
// The same queries serve shop members: row-level security limits them to their
// own shops. Publishing and inviting go through /api/dashboard so the server can
// validate the config and keep plan-controlled fields.

export type MemberRole = 'owner' | 'staff';
export type MyShop = TenantRow & { role: MemberRole | 'admin'; plan?: string | null; trial_ends_at?: string | null; billing_status?: string | null; current_period_end?: string | null };

export async function myShops(): Promise<MyShop[]> {
  const db = supabase();
  const { data: user } = await db.auth.getUser();
  if (!user.user) return [];
  const rows = must(await db.from('members').select('role,tenants(id,slug,name,kind,status,published_version,created_at,plan,trial_ends_at,trial_started_at,billing_status,current_period_end)').eq('user_id', user.user.id)) as unknown as { role: MemberRole; tenants: (TenantRow & { plan: string; trial_ends_at: string | null; billing_status: string; current_period_end: string | null }) | null }[];
  return rows.filter((row) => row.tenants).map((row) => ({ ...(row.tenants as TenantRow), role: row.role })).sort((a, b) => a.name.localeCompare(b.name));
}

async function api<T>(action: string, body: Record<string, unknown>): Promise<T> {
  const { data } = await supabase().auth.getSession();
  const response = await fetch(`/api/dashboard/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as T & { message?: string; error?: string; issues?: { path: string; message: string }[] };
  if (!response.ok) throw new Error(json.message ?? json.issues?.[0]?.message ?? (response.status === 401 ? 'Your session ended. Sign in again.' : 'Something went wrong. Try again.'));
  return json;
}

export const publishAsMember = (configId: string) => api<{ version: number; reset: string[]; live: boolean; slug: string }>('publish', { configId });
/** Platform admins: closes the page, ends the plan at period end, removes the custom domain. Safe to run again. */
export const offboardShop = (tenantId: string) => api<{ ok: boolean; message: string }>('offboard', { tenantId });
export const inviteMember = (tenantId: string, email: string, role: MemberRole) => api<{ invited: boolean; message: string }>('invite', { tenantId, email, role });
/** Reads a shop's own price list (photos, PDF, text) into prices for them to check. Saves nothing. */
export const readPriceList = (tenantId: string, list: { text: string; files: string[] }) => api<ReadPrices>('prices_read', { tenantId, ...list });
/** Whether the signed-in email is confirmed (MAG-91: signup signs in before the email is proved). */
export const emailStatus = () => api<{ confirmed: boolean }>('email_status', {});
/** Emails a fresh confirm link and code. */
export const resendConfirmEmail = (shop: string) => api<{ sent: boolean; confirmed: boolean }>('email_resend', { shop });

/** Joins any shops this (confirmed) email was invited to. Returns how many. */
export async function acceptInvites() {
  return must(await supabase().rpc('accept_member_invites')) as number;
}

export type PendingInvite = { id: string; email: string; role: MemberRole; created_at: string };

export async function pendingInvites(tenantId: string) {
  const since = new Date(Date.now() - 7 * 864e5).toISOString();
  return must(await supabase().from('member_invites').select('id,email,role,created_at').eq('tenant_id', tenantId).is('accepted_at', null).is('revoked_at', null).gte('created_at', since).order('created_at', { ascending: false })) as PendingInvite[];
}

export async function revokeInvite(id: string) {
  must(await supabase().from('member_invites').update({ revoked_at: new Date().toISOString() }).eq('id', id).select('id'));
}
/** People who opened the shop's builder, stopped halfway, and finished a set (from PostHog; absent when it can't be reached). */
export type ViewStats = { available: boolean; views?: number; halfway?: number; finished?: number };
export const viewStats = (tenantId: string, days: number) => api<ViewStats>('stats', { tenantId, days });

export type TeamMember = { user_id: string; email: string; role: MemberRole; created_at: string; last_sign_in_at: string | null };

export async function shopTeam(tenantId: string) {
  return must(await supabase().rpc('shop_team', { target: tenantId })) as TeamMember[];
}

export async function setMemberRole(tenantId: string, userId: string, role: MemberRole) {
  must(await supabase().from('members').update({ role }).eq('tenant_id', tenantId).eq('user_id', userId).select('user_id'));
}

export async function removeMember(tenantId: string, userId: string) {
  must(await supabase().from('members').delete().eq('tenant_id', tenantId).eq('user_id', userId).select('user_id'));
}

export type ShopStats = { leads: number; contacted: number; deposits: number; won: number; value: number; wonValue: number; popular: { label: string; count: number }[] };

export async function shopStats(tenantId: string, since: Date) {
  return must(await supabase().rpc('shop_stats', { target: tenantId, since: since.toISOString() })) as ShopStats;
}

export type LeadEvent = { lead_id: string; type: string; created_at: string; data: Record<string, unknown> };

export async function addLeadNote(lead: { id: string }, tenantId: string, text: string) {
  const db = supabase();
  const { data: user } = await db.auth.getUser();
  must(await db.from('lead_events').insert({ lead_id: lead.id, tenant_id: tenantId, type: 'note', actor: user.user?.id, data: { text: text.slice(0, 1000) } }).select('lead_id'));
}

export type DnsRecord = { type: 'CNAME' | 'A' | 'TXT'; name: string; value: string; why: string };
/** `showing`: an active domain's page was loaded and shows the shop (false: connected, but not showing it yet). */
export type DomainInfo = { domain: string; status: 'pending' | 'active'; records: DnsRecord[]; problem?: string; showing?: boolean };

export const getDomain = (tenantId: string) => api<{ domain: DomainInfo | null }>('domain', { tenantId }).then((result) => result.domain);
export const connectDomain = (tenantId: string, domain: string) => api<DomainInfo>('domain_add', { tenantId, domain });
export const checkDomain = (tenantId: string) => api<DomainInfo>('domain_check', { tenantId });
export const disconnectDomain = (tenantId: string) => api<{ removed: boolean }>('domain_remove', { tenantId });

export const deleteLeadData = (leadId: string) => api<{ deleted: boolean }>('lead_delete', { leadId });

/** Everything the shop has with us, as one JSON file: config history, leads with their history, team. */
export async function exportShopData(tenant: { id: string; slug: string; name: string }) {
  const db = supabase();
  const [configs, leads, leadEvents, team] = await Promise.all([
    allRows((from, to) => db.from('tenant_configs').select('version,status,config,created_at,published_at', { count: 'exact' }).eq('tenant_id', tenant.id).order('version').range(from, to)),
    allRows((from, to) => db.from('leads').select('id,created_at,status,name,contact,email,phone_verified,note,spec,price,total,deposit,config_version,source', { count: 'exact' }).eq('tenant_id', tenant.id).order('created_at').order('id').range(from, to)),
    allRows((from, to) => db.from('lead_events').select('lead_id,type,created_at,data', { count: 'exact' }).eq('tenant_id', tenant.id).order('created_at').order('id').range(from, to)),
    db.rpc('shop_team', { target: tenant.id }).then(must),
  ]);
  return { exportedAt: new Date().toISOString(), shop: { slug: tenant.slug, name: tenant.name }, configs, leads, leadEvents, team };
}

export const goLive = (tenantId: string) => api<{ status: string }>('go_live', { tenantId });
export const pauseShop = (tenantId: string) => api<{ status: string }>('pause', { tenantId });

export const startPlan = (tenantId: string) => api<{ url: string }>('billing_checkout', { tenantId });
export const billingPortal = (tenantId: string) => api<{ url: string }>('billing_portal', { tenantId });
export type StayOffer = '49' | '75';
export type PlanStatus = {
  regular: number;
  trialing: boolean;
  cancelsAt: string | null;
  next: { date: string; amount: number };
  coveredUntil: string | null;
  prepaid: boolean;
  endsIfCancelled: string;
  offers: StayOffer[];
  offerUntil: string | null;
};
/** The plan as Stripe has it, and the offers to stay (server/cancelPlan.ts). */
export const planStatus = (tenantId: string) => api<PlanStatus>('plan_status', { tenantId });
export const stayOnPlan = (tenantId: string, offer: StayOffer) => api<PlanStatus>('plan_stay', { tenantId, offer });
export const cancelPlan = (tenantId: string) => api<PlanStatus>('plan_cancel', { tenantId });
export const keepPlan = (tenantId: string) => api<PlanStatus>('plan_keep', { tenantId });
export const connectStripe = (tenantId: string) => api<{ url: string }>('connect_onboard', { tenantId });
export type ConnectStatus = { connected: boolean; chargesEnabled: boolean; detailsSubmitted?: boolean; due?: number };
export const stripeStatus = (tenantId: string) => api<ConnectStatus>('connect_status', { tenantId });

/** The latest stored metal prices (public market data, written by the daily crons), or null. */
export async function latestMetalPrices(): Promise<Spot | null> {
  const rows = must(await supabase().from('metal_prices').select('gold,silver,platinum,source,fetched_at').order('fetched_at', { ascending: false }).limit(1)) as { gold: number; silver: number; platinum: number; source: string; fetched_at: string }[];
  const row = rows[0];
  return row ? { gold: Number(row.gold), silver: Number(row.silver), platinum: Number(row.platinum), source: row.source, asOf: row.fetched_at } : null;
}

// ---------- Promo codes ----------
// Read by the shop's team, managed by owners (row-level security). Use counts are the server's.

export type PromoCodeRow = { id: string; code: string; kind: 'percent' | 'amount'; value: number; min_order: number; expires_at: string | null; max_uses: number | null; uses: number; active: boolean; created_at: string };
export type NewPromoCode = Pick<PromoCodeRow, 'code' | 'kind' | 'value' | 'min_order' | 'expires_at' | 'max_uses'>;

const PROMO_COLUMNS = 'id,code,kind,value,min_order,expires_at,max_uses,uses,active,created_at';

export async function listPromoCodes(tenantId: string) {
  const rows = must(await supabase().from('promo_codes').select(PROMO_COLUMNS).eq('tenant_id', tenantId).order('created_at', { ascending: false })) as PromoCodeRow[];
  return rows.map((row) => ({ ...row, value: Number(row.value), min_order: Number(row.min_order) }));
}

export async function createPromoCode(tenantId: string, input: NewPromoCode) {
  const { error } = await supabase().from('promo_codes').insert({ tenant_id: tenantId, ...input });
  if (error?.code === '23505') throw new Error(`You already have a code called ${input.code}.`);
  if (error) throw new Error(error.message);
}

export async function updatePromoCode(id: string, patch: Partial<Pick<PromoCodeRow, 'active' | 'expires_at' | 'max_uses'>>) {
  must(await supabase().from('promo_codes').update(patch).eq('id', id).select('id'));
}

export async function deletePromoCode(id: string) {
  must(await supabase().from('promo_codes').delete().eq('id', id).select('id'));
}

// ---------- Claim links (MAG-89) ----------
// VVS Lab builds a shop ahead of time; the jeweler claims it at /claim/<token>.

export type ClaimLinkRow = { id: string; created_at: string; expires_at: string; revoked_at: string | null; claimed_at: string | null; claimed_email: string | null };

/** The shop's newest link and whether it has an owner (admins only, by row-level security). */
export async function claimInfo(tenantId: string) {
  const db = supabase();
  const [links, owners] = await Promise.all([
    db.from('claim_links').select('id,created_at,expires_at,revoked_at,claimed_at,claimed_email').eq('tenant_id', tenantId).order('created_at', { ascending: false }).limit(1),
    db.from('members').select('user_id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('role', 'owner'),
  ]);
  if (links.error) throw new Error(links.error.message);
  return { link: (links.data?.[0] as ClaimLinkRow | undefined) ?? null, owned: (owners.count ?? 0) > 0 };
}

/** A new link (any open one is cancelled). The URL is shown once: only its hash is stored. */
export const createClaimLink = (tenantId: string) => api<{ id: string; url: string; expiresAt: string }>('claim_create', { tenantId });
export const revokeClaimLink = (tenantId: string, linkId: string) => api<{ ok: boolean }>('claim_revoke', { tenantId, linkId });
