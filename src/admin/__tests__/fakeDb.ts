// A small in-memory stand-in for the Supabase browser client: enough of the
// query builder for the admin and dashboard queries, with the API's row cap.

type Row = Record<string, unknown>;
type Reply = { data: unknown; error: { message: string } | null; count: number | null };

export type FakeDb = ReturnType<typeof fakeDb>;

export function fakeDb(tables: Record<string, Row[]>, maxRows = 1000) {
  const requests: string[] = [];
  const state = { user: { id: 'user-1' } as { id: string } | null, authError: null as { message: string } | null, fail: null as string | null, ids: 0 };

  const from = (table: string) => {
    const rows = (tables[table] ??= []);
    const tests: ((row: Row) => boolean)[] = [];
    const orders: { column: string; up: boolean }[] = [];
    let range: [number, number] = [0, Infinity];
    let change: { insert?: Row; update?: Row } = {};
    const where = (test: (row: Row) => boolean) => {
      tests.push(test);
      return query;
    };
    const run = (): Reply => {
      requests.push(`${change.insert ? 'insert' : change.update ? 'update' : 'select'} ${table}`);
      if (state.fail === table) return { data: null, error: { message: 'Failed to fetch' }, count: null };
      if (change.insert) {
        const row = { id: `new-${++state.ids}`, created_at: '2026-12-24T00:00:00Z', published_at: null, ...change.insert };
        rows.push(row);
        return { data: [structuredClone(row)], error: null, count: null };
      }
      let hits = rows.filter((row) => tests.every((test) => test(row)));
      if (change.update) hits.forEach((row) => Object.assign(row, structuredClone(change.update)));
      hits = [...hits].sort((a, b) => {
        for (const { column, up } of orders) {
          const [x, y] = [a[column] as string, b[column] as string];
          if (x !== y) return x < y === up ? -1 : 1;
        }
        return 0;
      });
      return { data: structuredClone(hits.slice(range[0], Math.min(range[1] + 1, range[0] + maxRows))), error: null, count: hits.length };
    };
    const query = {
      select: () => query,
      insert: (row: Row) => { change = { insert: structuredClone(row) }; return query; },
      update: (row: Row) => { change = { update: row }; return query; },
      eq: (column: string, value: unknown) => where((row) => row[column] === value),
      is: (column: string, value: unknown) => where((row) => (row[column] ?? null) === value),
      neq: (column: string, value: unknown) => where((row) => row[column] !== value),
      in: (column: string, values: unknown[]) => where((row) => values.includes(row[column])),
      gte: (column: string, value: string) => where((row) => (row[column] as string) >= value),
      order: (column: string, options?: { ascending?: boolean }) => { orders.push({ column, up: options?.ascending !== false }); return query; },
      limit: (count: number) => { range = [0, count - 1]; return query; },
      range: (start: number, end: number) => { range = [start, end]; return query; },
      then: <T>(done: (reply: Reply) => T, failed?: (reason: unknown) => T) => Promise.resolve().then(run).then(done, failed),
    };
    return query;
  };

  const client = {
    from,
    rpc: (name: string) => {
      requests.push(`rpc ${name}`);
      return Promise.resolve({ data: [], error: null });
    },
    auth: {
      getUser: async () => ({ data: { user: state.authError ? null : state.user }, error: state.authError }),
      getSession: async () => ({ data: { session: { access_token: 'token' } } }),
    },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          requests.push('sign');
          return { data: paths.map((path) => ({ path, signedUrl: `signed:${path}` })) };
        },
        upload: async () => ({ error: null }),
        getPublicUrl: (path: string) => ({ data: { publicUrl: `https://files.test/${path}` } }),
      }),
    },
  };

  /** POST /api/dashboard/publish, as the server does it. */
  const publish = (configId: string) => {
    const target = tables.tenant_configs.find((row) => row.id === configId)!;
    for (const row of tables.tenant_configs) if (row.status === 'published') row.status = 'archived';
    target.status = 'published';
    return { version: target.version, reset: [], live: true, slug: 'shop' };
  };

  return { client, tables, requests, state, publish };
}
