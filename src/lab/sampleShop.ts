import { applyTable } from '../lib/priceTable';
import { TEMPLATES } from '../admin/templates';
import { setStandIn } from '../admin/supabase';

// /dashboard/sample-shop on a preview: the whole dashboard with made-up requests, to press
// every button without a real shop, a real customer or a real charge. It lives in this
// browser only. main.tsx loads it on previews and `npm run dev`; the live site has no such page.

type Row = Record<string, unknown>;
type World = { tenants: Row[]; tenant_configs: Row[]; leads: Row[]; lead_events: Row[]; promo_codes: Row[]; team: Row[]; member_invites: Row[]; metal_prices: Row[]; domain: Row | null; cancelsAt: string | null };

export const SAMPLE_SLUG = 'sample-shop';
const KEY = 'vvs-sample-shop:1';
const ME = 'you@sample-shop.test';
const ago = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();
const ahead = (days: number) => new Date(Date.now() + days * 864e5).toISOString();

const config = () => {
  const made = applyTable(TEMPLATES[0].build('Sample Shop'), {
    cells: { '10k': { solid: 150, moissanite: 230, lab: 320 }, '14k': { solid: 210, moissanite: 295, lab: 390 }, silver: { solid: 80, moissanite: 155 } },
    colors: ['yellow', 'white', 'rose'],
    extras: { fangs: 50, 'open-face': 0, 'diamond-cut': 30, heart: 40 },
    sets: [{ id: 1, size: 12, metal: '10k', price: 1600 }],
  });
  return { ...made, builderVersion: 'v2' as const, leads: { ...made.leads, email: [ME] } };
};

const lead = (id: string, hours: number, name: string, contact: string, total: number, status: string, picture: string, summary: string[], more: Row = {}): Row => ({
  id, tenant_id: 't1', created_at: ago(hours), name, contact, email: null, note: null, status, total, deposit: null, render_status: 'ready', notified_at: ago(hours), preview_path: null, photo_path: picture, spec: { summary }, source: {}, phone_verified: contact.startsWith('+'), promo: null,
  price: { lines: [{ label: 'Metal and stones', amount: total }] }, ...more,
});

const fresh = (): World => ({
  tenants: [{ id: 't1', slug: SAMPLE_SLUG, name: 'Sample Shop', kind: 'shop', status: 'live', published_version: 1, created_at: ago(900), plan: 'paid', trial_ends_at: null, trial_started_at: null, billing_status: 'active', current_period_end: ahead(19) }],
  tenant_configs: [{ id: 'c1', tenant_id: 't1', version: 1, status: 'published', config: config(), created_at: ago(900), published_at: ago(900) }],
  leads: [
    lead('r1', 2, 'Dre W.', '+14045550101', 1380, 'new', 'iced', ['6 top, 10K yellow gold', 'Iced, moissanite', 'Fit: In-store fitting'], { note: 'Need them before my birthday on the 20th. Can you do that?', email: 'dre@example.com' }),
    lead('r2', 5, 'Samantha O.', '@sam.sample', 1680, 'new', 'gold', ['8 bottom, 14K rose gold'], { source: { utm_source: 'instagram' } }),
    lead('r3', 26, 'Lou', '+14045550102', 400, 'new', 'fangs', ['2 fangs, 10K white gold']),
    lead('r4', 31, 'Kay B.', '+14045550103', 1600, 'contacted', 'gold', ['6 top and 6 bottom, 10K yellow gold'], { promo: { code: 'SUMMER15', amount: 240 } }),
    lead('r5', 75, 'Marcus', '+14045550104', 1140, 'deposit_paid', 'heart', ['6 top, 10K, heart cut-outs'], { deposit: 250 }),
    lead('r6', 120, 'Tia', '@tia.sample', 320, 'won', 'open', ['4 top, silver, open face']),
    lead('r7', 400, 'Jay', '+14045550105', 210, 'lost', 'nugget', ['1 tooth, 14K yellow gold']),
  ],
  lead_events: [
    { id: 'e1', tenant_id: 't1', lead_id: 'r4', type: 'status', created_at: ago(28), data: { from: 'new', to: 'contacted' } },
    { id: 'e2', tenant_id: 't1', lead_id: 'r4', type: 'note', created_at: ago(27), data: { text: 'Coming in Saturday for the mold.' } },
  ],
  promo_codes: [{ id: 'p1', tenant_id: 't1', code: 'SUMMER15', kind: 'percent', value: 15, min_order: 500, expires_at: null, max_uses: null, uses: 3, active: true, created_at: ago(300) }],
  team: [
    { user_id: 'me', email: ME, role: 'owner', created_at: ago(900), last_sign_in_at: ago(1) },
    { user_id: 'bench', email: 'bench@sample-shop.test', role: 'staff', created_at: ago(500), last_sign_in_at: null },
  ],
  member_invites: [],
  metal_prices: [],
  domain: null,
  cancelsAt: null,
});

export function installSampleShop() {
  if (new URLSearchParams(window.location.search).has('fresh')) localStorage.removeItem(KEY);
  const read = (): World => {
    try {
      return (JSON.parse(localStorage.getItem(KEY) ?? 'null') as World | null) ?? fresh();
    } catch {
      return fresh();
    }
  };
  const save = (world: World) => {
    try {
      localStorage.setItem(KEY, JSON.stringify(world));
    } catch {
      // A big logo can fill the browser's storage: it just isn't kept.
    }
  };
  const change = <T>(work: (world: World) => T): T => {
    const world = read();
    const result = work(world);
    save(world);
    return result;
  };

  const from = (table: string) => {
    const tests: ((row: Row) => boolean)[] = [];
    const orders: [string, boolean][] = [];
    let range: [number, number] = [0, Infinity];
    let write: { insert?: Row; update?: Row; drop?: boolean } = {};
    const where = (test: (row: Row) => boolean) => (tests.push(test), query);
    const run = () => change((world) => {
      if (table === 'members') {
        const user = (test: Row) => tests.every((check) => check(test));
        if (write.update) world.team.filter((row) => user({ ...row, tenant_id: 't1' })).forEach((row) => Object.assign(row, write.update));
        if (write.drop) world.team = world.team.filter((row) => !user({ ...row, tenant_id: 't1' }));
        return { data: [{ user_id: 'me', role: 'owner', tenants: world.tenants[0] }], error: null, count: 1 };
      }
      const all = ((world as unknown as Record<string, Row[]>)[table] ??= []);
      if (write.insert) {
        const row = { id: `s${Date.now()}`, created_at: new Date().toISOString(), published_at: null, uses: 0, active: true, ...write.insert };
        all.push(row);
        return { data: [row], error: null, count: 1 };
      }
      let hits = all.filter((row) => tests.every((test) => test(row)));
      if (write.update) hits.forEach((row) => Object.assign(row, write.update));
      if (write.drop) (world as unknown as Record<string, Row[]>)[table] = all.filter((row) => !hits.includes(row));
      hits = [...hits].sort((a, b) => {
        for (const [column, up] of orders) if (a[column] !== b[column]) return (a[column] as string) < (b[column] as string) === up ? -1 : 1;
        return 0;
      });
      return { data: hits.slice(range[0], range[1] + 1), error: null, count: hits.length };
    });
    const query = {
      select: () => query,
      insert: (row: Row) => ((write = { insert: row }), query),
      update: (row: Row) => ((write = { update: row }), query),
      delete: () => ((write = { drop: true }), query),
      eq: (column: string, value: unknown) => where((row) => row[column] === value),
      is: (column: string, value: unknown) => where((row) => (row[column] ?? null) === value),
      neq: (column: string, value: unknown) => where((row) => row[column] !== value),
      in: (column: string, values: unknown[]) => where((row) => values.includes(row[column])),
      gte: (column: string, value: string) => where((row) => (row[column] as string) >= value),
      order: (column: string, options?: { ascending?: boolean }) => (orders.push([column, options?.ascending !== false]), query),
      limit: (count: number) => ((range = [0, count - 1]), query),
      range: (start: number, end: number) => ((range = [start, end]), query),
      then: <T, E>(done: (reply: unknown) => T, failed?: (reason: unknown) => E) => Promise.resolve().then(run).then(done, failed),
    };
    return query;
  };

  const since = (iso: string) => {
    const rows = read().leads.filter((row) => (row.created_at as string) >= iso);
    const sum = (list: Row[]) => list.reduce((total, row) => total + (row.total as number), 0);
    const won = rows.filter((row) => row.status === 'won');
    return { leads: rows.length, contacted: rows.filter((row) => row.status !== 'new').length, deposits: rows.filter((row) => row.deposit).length, won: won.length, value: sum(rows), wonValue: sum(won), popular: [{ label: '10K yellow gold', count: 4 }, { label: 'Moissanite', count: 2 }, { label: 'Fangs', count: 1 }] };
  };
  const user = { id: 'me', email: ME };
  const session = { access_token: 'sample', user };
  const uploads = new Map<string, string>();
  setStandIn({
    from,
    rpc: async (name: string, args: { since?: string }) => ({ data: name === 'shop_stats' ? since(args.since!) : name === 'shop_team' ? read().team : name === 'accept_member_invites' ? 0 : [], error: null }),
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      getSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      signOut: async () => window.location.assign('/dashboard'),
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => ({ data: paths.map((path) => ({ path, signedUrl: `/assets/vvs/jewelers/${path}.webp` })), error: null }),
        upload: async (path: string, file: File) => {
          // A logo's address holds 500 characters, so the picture stays in this tab and is gone after a reload.
          uploads.set(path, URL.createObjectURL(file));
          return { error: null };
        },
        getPublicUrl: (path: string) => ({ data: { publicUrl: uploads.get(path) ?? '' } }),
      }),
    },
  });

  const plan = (world: World) => ({ regular: 149, trialing: false, cancelsAt: world.cancelsAt, next: { date: ahead(19), amount: 149 }, coveredUntil: null, prepaid: false, endsIfCancelled: ahead(19), offers: ['49', '75'], offerUntil: ahead(110) });
  const notHere = 'This is the sample shop, so that isn’t connected.';
  const actions: Record<string, (world: World, body: Row) => Row | string> = {
    publish: (world, { configId }) => {
      for (const row of world.tenant_configs) if (row.status === 'published') row.status = 'archived';
      const row = world.tenant_configs.find((item) => item.id === configId)!;
      row.status = 'published';
      world.tenants[0].name = (row.config as { brand: { name: string } }).brand.name;
      return { version: row.version, reset: [], live: true, slug: SAMPLE_SLUG };
    },
    stats: (_world, { days }) => ({ available: true, views: 17 * Number(days), halfway: 5 * Number(days), finished: 4 * Number(days) }),
    email_status: () => ({ confirmed: true }),
    plan_status: plan,
    plan_stay: (world, { offer }) => ({ ...plan(world), next: { date: ahead(19), amount: Number(offer) } }),
    plan_cancel: (world) => ((world.cancelsAt = ahead(19)), plan(world)),
    plan_keep: (world) => ((world.cancelsAt = null), plan(world)),
    connect_status: () => ({ connected: false, chargesEnabled: false }),
    domain: (world) => ({ domain: world.domain }),
    lead_delete: (world, { leadId }) => ((world.leads = world.leads.filter((row) => row.id !== leadId)), { deleted: true }),
    invite: (world, { email, role }) => (world.member_invites.push({ id: `i${Date.now()}`, tenant_id: 't1', email, role, created_at: new Date().toISOString() }), { invited: true, message: `Invited ${email}.` }),
    prices_read: () => ({ cells: { '10k': { solid: 160, moissanite: 240 }, '14k': { solid: 220 } }, extras: { fangs: 60 }, sets: [], colors: ['yellow'], check: ['14k:solid'], leftOut: ['Cleaning $40 (made up: the sample shop doesn’t read your list)'] }),
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  const realFetch = window.fetch.bind(window);
  window.__vvsTenant = null;
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
    if (url.origin === window.location.origin && url.pathname.startsWith('/api/dashboard/')) {
      const action = actions[url.pathname.split('/').at(-1)!];
      const result = action ? change((world) => action(world, JSON.parse(String(init?.body ?? '{}')) as Row)) : notHere;
      return typeof result === 'string' ? json({ message: result }, 400) : json(result);
    }
    if (url.pathname === `/api/tenant/${SAMPLE_SLUG}`) {
      const rows = read().tenant_configs;
      const row = rows.find((item) => item.version === Number(url.searchParams.get('preview'))) ?? rows.find((item) => item.status === 'published')!;
      return json({ slug: SAMPLE_SLUG, kind: 'shop', status: 'live', version: row.version, config: row.config, preview: url.searchParams.has('preview'), promos: false });
    }
    // Nobody is texted, charged or sent anything from here.
    if (url.pathname.startsWith('/api/') && (init?.method ?? 'GET') !== 'GET') return json({ message: notHere, error: 'sample' }, 400);
    return realFetch(input, init);
  };
}
