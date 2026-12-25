import { createHmac } from 'node:crypto';
import { vi } from 'vitest';

// A tiny in-memory Supabase (PostgREST filters eq, neq, is.null, in, lt, gt, gte,
// match) for tests that follow rows through several calls, without a database.
// `on` answers anything first: other services, Auth, database functions, or a failure.

export type Row = Record<string, unknown>;
export type Call = { method: string; url: string; path: string; table: string; query: URLSearchParams; body: Record<string, unknown>; raw: string; headers: Record<string, string> };
export const fakeEnv = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service' };

const passes = (value: unknown, filter: string) => {
  const [op, ...rest] = filter.split('.');
  const want = rest.join('.');
  const text = value === null || value === undefined ? null : String(value);
  if (op === 'is') return text === null;
  if (op === 'not') return text !== null;
  if (text === null) return false;
  if (op === 'eq') return text === want;
  if (op === 'neq') return text !== want;
  if (op === 'in') return want.slice(1, -1).split(',').includes(text);
  if (op === 'lt') return text < want;
  if (op === 'gt') return text > want;
  if (op === 'gte') return text >= want;
  if (op === 'match') return new RegExp(want).test(text);
  throw new Error(`fake database: filter ${filter}`);
};

export function fakeSupabase(tables: Record<string, Row[]>, on: (call: Call) => Response | undefined | Promise<Response | undefined> = () => undefined, unique: Record<string, string> = {}) {
  const calls: Call[] = [];
  let ids = 0;
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    const raw = String(init?.body ?? '');
    let body: Record<string, unknown> = {};
    try { body = JSON.parse(raw || '{}'); } catch { /* form-encoded */ }
    const table = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1] ?? '';
    const call: Call = { method: init?.method ?? 'GET', url: url.href, path: url.pathname, table, query: url.searchParams, body, raw, headers: (init?.headers ?? {}) as Record<string, string> };
    calls.push(call);
    const answer = await on(call);
    if (answer) return answer;
    if (!table) return new Response(`unexpected ${call.method} ${url.href}`, { status: 500 });
    const rows = (tables[table] ??= []);
    const matching = rows.filter((row) => [...url.searchParams].every(([key, filter]) => ['select', 'order', 'limit'].includes(key) || passes(row[key], filter)));
    if (call.method === 'HEAD') return new Response(null, { headers: { 'content-range': `*/${matching.length}` } });
    if (call.method === 'POST') {
      const key = unique[table];
      if (key && rows.some((row) => row[key] === body[key])) return Response.json({ code: '23505', message: 'duplicate key' }, { status: 409 });
      const row = { id: `${table}-${(ids += 1)}`, ...body };
      rows.push(row);
      return Response.json([row]);
    }
    if (call.method === 'PATCH') {
      matching.forEach((row) => Object.assign(row, body));
      return Response.json(matching);
    }
    if (call.method === 'DELETE') {
      tables[table] = rows.filter((row) => !matching.includes(row));
      return new Response(null, { status: 204 });
    }
    const [orderBy, direction] = (url.searchParams.get('order') ?? '').split('.');
    if (orderBy) matching.sort((a, b) => String(a[orderBy]).localeCompare(String(b[orderBy])) * (direction === 'desc' ? -1 : 1));
    return Response.json(matching.slice(0, Number(url.searchParams.get('limit') ?? 1000)));
  }));
  return calls;
}

/** A Stripe-Signature header for this body. */
export const stripeSign = (body: string, secret: string) => {
  const t = Math.floor(Date.now() / 1000);
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.${body}`).digest('hex')}`;
};
