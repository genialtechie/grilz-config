import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET as shopPage } from '../../api/shop-page';
import { HOLDER_POSTER } from '../../src/lib/poster';
import { forgetTenant, TENANT_ZERO } from '../tenants';

const SHELL = '<html><head><title>VVS Lab</title></head><body><div id="root"></div></body></html>';
let order: string[];

beforeEach(async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubEnv('SUPABASE_URL', 'https://db.test');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'k');
  await forgetTenant('vvslab');
  order = [];
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const serve = (tenants: () => Response, shell = () => new Response(SHELL)) =>
  vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    const [name, answer] = url.endsWith('/index.html') ? ['page', shell] : url.includes('/tenants?') ? ['shop', tenants] : ['other', () => Response.json([])];
    order.push(`${name} asked`);
    await new Promise((done) => setTimeout(done, 5));
    order.push(`${name} answered`);
    return (answer as () => Response)();
  }));
const row = (slug: string, version: number) => Response.json([{ id: 't0', slug, name: 'VVS Lab', status: 'live', kind: 'demo', published_version: version, plan: 'internal', trial_ends_at: null, billing_status: null, tenant_configs: [{ version, config: TENANT_ZERO.config }] }]);
const visit = (query: string) => shopPage(new Request(`https://vvslab.io/api/shop-page?${query}`));

describe('the shop page on a cache miss', () => {
  it('asks for the page and the shop at the same time', async () => {
    serve(() => row('gold-parallel', 1));
    expect((await visit('slug=gold-parallel')).status).toBe(200);
    expect(order.slice(0, 2)).toEqual(['page asked', 'shop asked']);
  });

  it('still answers 502 when the page itself is missing', async () => {
    serve(() => row('gold-no-page', 1), () => new Response('no', { status: 500 }));
    expect((await visit('slug=gold-no-page')).status).toBe(502);
  });
});

describe('/configurator arrives ready to open', () => {
  it('has the holder on screen, the published config in the page and its own summary', async () => {
    serve(() => row('vvslab', 7));
    const html = await (await visit('route=configurator')).text();
    expect(html).toContain(`<img src="${HOLDER_POSTER}"`);
    expect(html).toContain(`<link rel="preload" as="image" href="${HOLDER_POSTER}"`);
    expect(html).toContain('How much do custom grillz cost? Build yours and see.');
    const tag = /<script id="vvs-tenant" type="application\/json">(.*?)<\/script>/.exec(html);
    expect(JSON.parse(tag![1])).toMatchObject({ slug: 'vvslab', version: 7 });
  });

  it('leaves the config out when the database cannot answer, and still opens', async () => {
    serve(() => new Response('down', { status: 503 }));
    const response = await visit('route=configurator');
    expect(response.status).toBe(200);
    const html = await response.text();
    expect(html).toContain(HOLDER_POSTER);
    expect(html).not.toContain('vvs-tenant');
  });

  it('is the only one of our pages with either, and the only one that asks the database', async () => {
    serve(() => row('vvslab', 7));
    const html = await (await visit('route=pricing')).text();
    expect(html).not.toContain(HOLDER_POSTER);
    expect(html).not.toContain('vvs-tenant');
    expect(order).toEqual(['page asked', 'page answered']);
  });
});
