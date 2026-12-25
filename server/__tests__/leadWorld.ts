import sharp, { type OverlayOptions } from 'sharp';
import { vi } from 'vitest';
import { DESIGNS } from '../../src/lib/__tests__/designs';
import { priceBreakdown } from '../../src/lib/pricing';
import { summarizeDesign, type RenderSpec } from '../../src/lib/renderSpec';
import { labelColor } from '../../src/lib/photoLabels';
import { VVSLAB_CONFIG } from '../../src/lib/tenant/vvslab';

// One shop and one lead, with the database, storage, Resend and OpenAI stubbed
// at the network edge, for the lead → photo → email tests that need no Supabase.

export const LEAD = '0b9d7a44-1111-4222-8333-444455556666';
export const TENANT = 'eae3e55c-610b-47d4-b5cc-665289f37eb9';
export const env = {
  SUPABASE_URL: 'http://db.test',
  SUPABASE_SERVICE_ROLE_KEY: 'k',
  LEAD_TOKEN_SECRET: 's',
  RESEND_API_KEY: 'r',
  RESEND_BASE_URL: 'http://mail.test',
  OPENAI_API_KEY: 'o',
};

const CONFIG = { ...VVSLAB_CONFIG, leads: { email: ['shop@test.dev'], sms: [] }, brand: { ...VVSLAB_CONFIG.brand, name: 'Gold Lab' } };
export const spec: RenderSpec = DESIGNS.plain6x6;
const price = priceBreakdown(CONFIG.pricing, spec.teeth, spec);
type Row = Record<string, unknown>;
export const lead = (over: Row = {}): Row => ({
  id: LEAD, tenant_id: TENANT, created_at: new Date().toISOString(), name: 'Ava', contact: '+14045550199', email: null, note: null,
  spec: { ...spec, summary: summarizeDesign(spec) }, price, total: price.total, deposit: null, config_version: 3, preview_path: null, photo_path: null,
  render_status: 'rendering', notified_at: null, photo_notified_at: null, deposit_paid_at: null, ...over,
});

export type Mail = { to: string[]; subject: string; text: string; attachments?: { content_id: string }[]; key: string | null };

/** Only the filters the lead pipeline uses: eq, in, gte, is.null, not.is.null and a created_at range. */
const matches = (row: Row, query: URLSearchParams) =>
  [...query].every(([key, rule]) => {
    if (['select', 'order', 'limit'].includes(key)) return true;
    if (key === 'and') {
      const [, from, to] = rule.match(/^\(created_at\.gte\.(.+),created_at\.lt\.(.+)\)$/)!;
      return String(row.created_at) >= from && String(row.created_at) < to;
    }
    const value = row[key] ?? null;
    if (rule === 'is.null') return value === null;
    if (rule === 'not.is.null') return value !== null;
    if (rule.startsWith('gte.')) return String(value ?? new Date().toISOString()) >= rule.slice(4);
    if (rule.startsWith('in.(')) return rule.slice(4, -1).split(',').includes(String(value));
    if (rule.startsWith('eq.')) return String(value) === rule.slice(3);
    throw new Error(`filter not stubbed: ${key}=${rule}`);
  });

export function world(options: { lead?: Row | null; openai?: (call: number) => Promise<Response>; mail?: (call: number) => Response | Promise<Response>; tenants?: (call: number) => Response | null; events?: (row: Row) => Response | null; refused?: string; upload?: () => Promise<Response | null> } = {}) {
  const shop = { id: TENANT, slug: 'gold-lab', name: 'Gold Lab', status: 'live', kind: 'shop', published_version: 3, plan: null, trial_ends_at: null, billing_status: 'active', stripe_charges_enabled: true, tenant_configs: [{ version: 3, config: CONFIG }] };
  const state = {
    leads: options.lead === null ? [] : [options.lead ?? lead()],
    events: [] as Row[],
    usage: [] as Row[],
    files: new Map<string, Uint8Array>(),
    mail: [] as Mail[],
    calls: [] as string[],
    openai: 0,
    work: [] as Promise<unknown>[],
  };
  let tenantReads = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      const method = init?.method ?? 'GET';
      const json = () => JSON.parse(String(init?.body)) as Row;
      state.calls.push(`${method} ${url.pathname}`);
      if (url.host === 'api.openai.com') return options.openai!((state.openai += 1));
      if (url.host === 'mail.test') {
        state.mail.push({ ...(json() as unknown as Mail), key: new Headers(init?.headers).get('idempotency-key') });
        return options.mail?.(state.mail.length) ?? Response.json({ id: `m${state.mail.length}` });
      }
      if (url.pathname.startsWith('/storage/v1/object/lead-media/')) {
        const path = url.pathname.slice('/storage/v1/object/lead-media/'.length);
        if (method === 'POST') {
          const refused = await options.upload?.();
          if (refused) return refused;
          state.files.set(path, init!.body as Uint8Array);
          return Response.json({});
        }
        const file = state.files.get(path);
        return file ? new Response(Buffer.from(file)) : new Response('no', { status: 404 });
      }
      const table = url.pathname.replace('/rest/v1/', '');
      if (table === 'tenants') return options.tenants?.((tenantReads += 1)) ?? Response.json([shop]);
      if (table === 'rpc/reserve_generations') {
        if (options.refused) return Response.json([{ reservation: null, used_before: 0, refused: options.refused }]);
        const args = json();
        state.usage.push({ id: 1, generations: args.wanted, outcome: 'pending', lead_id: args.lead });
        return Response.json([{ reservation: 1, used_before: 0, refused: null }]);
      }
      if (table === 'rpc/create_lead') {
        const row = json().lead as Row;
        state.leads.push(lead({ preview_path: null, ...row }));
        return Response.json('ok');
      }
      if (table === 'render_usage') {
        if (method === 'GET') return Response.json(state.usage);
        state.usage[0] = { ...state.usage[0], ...json() };
        return Response.json([state.usage[0]]);
      }
      if (table === 'lead_events') {
        if (method === 'POST') {
          const refused = options.events?.(json());
          if (refused) return refused;
          state.events.push(json());
          return Response.json([{}]);
        }
        const hit = state.events.filter((row) => matches(row, url.searchParams));
        return method === 'HEAD' ? new Response(null, { status: 200, headers: { 'content-range': `*/${hit.length}` } }) : Response.json(hit);
      }
      if (table === 'leads') {
        const hit = state.leads.filter((row) => matches(row, url.searchParams));
        if (method === 'HEAD') return new Response(null, { status: 200, headers: { 'content-range': `*/${hit.length}` } });
        if (method === 'PATCH') hit.forEach((row) => Object.assign(row, json()));
        return Response.json(hit.map((row) => ({ ...row })));
      }
      return Response.json([]);
    }),
  );
  /** Waits for deferred work, including work it defers in turn. */
  const settle = async () => {
    for (let done = 0; done < state.work.length; ) {
      done = state.work.length;
      await Promise.all(state.work);
    }
  };
  return { state, defer: (work: Promise<unknown>) => void state.work.push(work), settle };
}

/** A charcoal frame with the design's front teeth in one colour, and its label map: what the photo stage sends. */
export async function stage(colour = '#d9a93c', offset = 0) {
  const box = (i: number, left = 0) => ({ left: 480 + i * 200 + left, top: 420 });
  const block = (background: string | { r: number; g: number; b: number }) => ({ create: { width: 180, height: 220, channels: 3 as const, background } });
  const frame = (background: string, parts: OverlayOptions[]) => sharp({ create: { width: 1536, height: 1024, channels: 3, background } }).composite(parts);
  const image = await frame('#2c2a27', [0, 1, 2].map((i) => ({ input: block(colour), ...box(i, offset) }))).jpeg().toBuffer();
  const labels = await frame('#000000', [22, 23, 24].map((index, i) => {
    const [r, g, b] = labelColor(index);
    return { input: block({ r, g, b }), ...box(i) };
  })).png().toBuffer();
  return { image: image.toString('base64'), labels: labels.toString('base64') };
}
