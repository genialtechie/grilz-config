import { onFreeTrial, trialDaysLeft } from '../lib/trial';
import type { TenantRow } from './data';

// What needs someone at VVS Lab today (/admin): worked out from the rows the
// admin can already read, so nothing is stored and nothing can go stale.

const DAY = 864e5;
/** A trial shows once it has this many days left. */
export const TRIAL_SOON_DAYS = 3;
/** A shop gets this long to answer a customer before we look at it. */
export const SHOP_WAIT_MS = 12 * 3600_000;
/** Our own builder: its customers are ours to text. */
export const OUR_SLUG = 'vvslab';

export type ToDoLead = { id: string; tenant_id: string; created_at: string; name: string; contact: string; total: number; phone_verified: boolean; spec: { summary?: string[] } | null };
export type ToDoInvite = { tenant_id: string; email: string; role: string; created_at: string };
export type ToDoClaim = { tenant_id: string; expires_at: string };
export type ToDoRows = { tenants: TenantRow[]; leads: ToDoLead[]; invites: ToDoInvite[]; claims: ToDoClaim[]; members: { tenant_id: string }[] };

export type Customer = { key: string; ids: string[]; newest: ToDoLead };
export type ToDo = {
  trials: { shop: TenantRow; requests: number }[];
  customers: Customer[];
  waiting: { shop: TenantRow; people: Customer[] }[];
  unopened: { shop: TenantRow; invite: ToDoInvite | null; claimUntil: string | null }[];
};

/** One line per person, newest first: someone who sent three designs is still one person to text. */
function people(leads: ToDoLead[]): Customer[] {
  const found = new Map<string, Customer>();
  for (const lead of [...leads].sort((a, b) => b.created_at.localeCompare(a.created_at))) {
    const known = found.get(lead.contact);
    if (known) known.ids.push(lead.id);
    else found.set(lead.contact, { key: lead.contact, ids: [lead.id], newest: lead });
  }
  return [...found.values()];
}

/** `leads` are the ones still marked new. Only confirmed phones count: the rest are mostly made-up numbers. */
export function toDo({ tenants, leads, invites, claims, members }: ToDoRows, now = Date.now()): ToDo {
  const confirmed = leads.filter((lead) => lead.phone_verified);
  const of = (id: string) => confirmed.filter((lead) => lead.tenant_id === id);
  const shops = tenants.filter((tenant) => tenant.kind === 'shop' && tenant.status === 'live');
  const ours = tenants.find((tenant) => tenant.slug === OUR_SLUG);
  const joined = new Set(members.map((member) => member.tenant_id));
  const newest = <T extends { tenant_id: string }>(rows: T[], id: string, when: (row: T) => string) => rows.filter((row) => row.tenant_id === id).sort((a, b) => when(b).localeCompare(when(a)))[0] ?? null;
  return {
    trials: shops
      .filter((shop) => onFreeTrial(shop, now) && trialDaysLeft(shop, now) <= TRIAL_SOON_DAYS)
      .sort((a, b) => (a.trial_ends_at as string).localeCompare(b.trial_ends_at as string))
      .map((shop) => ({ shop, requests: people(of(shop.id)).length })),
    customers: ours ? people(of(ours.id)) : [],
    waiting: shops
      .map((shop) => ({ shop, people: people(of(shop.id).filter((lead) => now - Date.parse(lead.created_at) >= SHOP_WAIT_MS)) }))
      .filter((item) => item.people.length)
      .sort((a, b) => b.people[0].newest.created_at.localeCompare(a.people[0].newest.created_at)),
    unopened: shops
      .filter((shop) => !joined.has(shop.id))
      .map((shop) => ({
        shop,
        invite: newest(invites.filter((row) => row.role === 'owner'), shop.id, (row) => row.created_at),
        claimUntil: newest(claims.filter((row) => Date.parse(row.expires_at) > now), shop.id, (row) => row.expires_at)?.expires_at ?? null,
      })),
  };
}

export const toDoCount = (list: ToDo) => list.trials.length + list.customers.length + list.waiting.length + list.unopened.length;

// ---------- Words ----------

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** Calendar days from `from` to `to`, on this device's clock. */
const daysBetween = (from: number, to: number) => Math.round((midnight(to) - midnight(from)) / DAY);

/** "today", "tomorrow", "Monday". */
export function endsWord(iso: string, now = Date.now()) {
  const days = daysBetween(now, Date.parse(iso));
  return days <= 0 ? 'today' : days === 1 ? 'tomorrow' : new Date(iso).toLocaleDateString('en-US', { weekday: 'long' });
}

/** "today", "yesterday", "4 days ago". */
export function agoWord(iso: string, now = Date.now()) {
  const days = daysBetween(Date.parse(iso), now);
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
}

/** "10 on 10 in 10k yellow gold", "6 top, iced, in sterling silver": a design the way you'd say it in a text. */
export function orderWords(summary: string[] = []) {
  const [, top, bottom] = (summary[0] ?? '').match(/^(\d+) top \+ (\d+) bottom$/) ?? [];
  const teeth = !top ? 'grill' : bottom === '0' ? `${top} top` : top === '0' ? `${bottom} bottom` : `${top} on ${bottom}`;
  const [metal = '', finish = ''] = (summary[1] ?? '').replace(/^\d+× /, '').split(' · ');
  const [, colour, karat] = metal.match(/^(.+) (\d+K)$/) ?? [];
  const named = colour ? `${karat.toLowerCase()} ${colour.toLowerCase()}` : metal.toLowerCase();
  return `${teeth}${/^iced/i.test(finish) ? ' iced' : ''}${named ? ` in ${named}` : ''}`;
}

/** Who the text is from: "haleem@…" signs as Haleem; an address that isn't a name (co@…) as the company. */
export const senderName = (email = '') => {
  const name = email.split('@')[0];
  return /^[a-z]{3,}$/i.test(name) ? `${name[0].toUpperCase()}${name.slice(1).toLowerCase()} from VVS Lab` : 'VVS Lab';
};

export const firstText = (lead: ToDoLead, sender: string) => {
  const order = orderWords(lead.spec?.summary);
  return `yo it's ${sender}. you designed ${/^(8|11|18)\b/.test(order) ? 'an' : 'a'} ${order} on our site\n\nyou still trying to get it made? what city are you in, and do you need it by a certain date?`;
};

export const textLink = (contact: string, body: string) => `sms:${contact}?&body=${encodeURIComponent(body)}`;
