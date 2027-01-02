import type { IncomingMessage, ServerResponse } from 'node:http'
import { defineConfig, loadEnv, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

type DevResult = { status: number; body: unknown; headers?: Record<string, string> }

/** The request's JSON; null when it isn't JSON, which each handler answers as an invalid request. */
async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return null
  }
}

function sendJson(res: ServerResponse, { status, body, headers = {} }: DevResult) {
  res.statusCode = status
  Object.entries(headers).forEach(([key, value]) => res.setHeader(key, value))
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

const bearer = (req: IncomingMessage) => req.headers.authorization?.replace(/^Bearer\s+/i, '') ?? null
const visitor = (req: IncomingMessage) => req.socket.remoteAddress ?? 'local'
const background = (work: Promise<unknown>) => void work

// Serves the API during `npm run dev` with the same handlers Vercel uses, so the AI
// render works locally when FLUX_API_KEY is set in .env.local.
const devRenderApi = (env: Record<string, string>): Plugin => ({
  name: 'dev-render-api',
  configureServer(server) {
    // `postOnly` routes answer 405 to anything else, as on Vercel.
    const route = (path: string, handle: (req: IncomingMessage) => Promise<DevResult>, postOnly = false) =>
      server.middlewares.use(path, async (req, res) => {
        if (postOnly && req.method !== 'POST') {
          res.statusCode = 405
          res.end()
          return
        }
        sendJson(res, await handle(req))
      })
    route('/api/tenant/', async (req) => {
      const [path, query = ''] = (req.url ?? '').replace(/^\//, '').split('?')
      const slug = decodeURIComponent(path).toLowerCase()
      const preview = new URLSearchParams(query).get('preview')
      const { handleTenant } = await server.ssrLoadModule('/server/tenantApi.ts')
      const { handlePreview } = await server.ssrLoadModule('/server/preview.ts')
      return preview ? handlePreview(slug, Number(preview), bearer(req), env) : handleTenant(slug, env)
    })
    route('/api/dashboard/', async (req) => {
      const action = (req.url ?? '').replace(/^\//, '').split('?')[0]
      const { handleDashboard } = await server.ssrLoadModule('/server/dashboard.ts')
      return handleDashboard(action, await readJson(req), bearer(req), env)
    }, true)
    route('/api/signup', async (req) => {
      const { handleSignup, slugAvailable } = await server.ssrLoadModule('/server/signup.ts')
      const { claimStatus, handleClaim } = await server.ssrLoadModule('/server/claims.ts')
      if (req.method === 'GET') {
        const params = new URLSearchParams((req.url ?? '').split('?')[1] ?? '')
        return params.has('claim') ? claimStatus(params.get('claim') ?? '', env) : slugAvailable(params.get('slug') ?? '', env)
      }
      const payload = await readJson(req)
      const claim = payload && typeof payload === 'object' && 'claim' in payload
      return claim ? handleClaim(payload, visitor(req), env) : handleSignup(payload, visitor(req), env)
    })
    route('/api/deposit', async (req) => {
      const { handleDeposit } = await server.ssrLoadModule('/server/billing.ts')
      return handleDeposit(await readJson(req), env)
    })
    route('/api/sale', async () => {
      const { handleSale } = await server.ssrLoadModule('/server/flashSale.ts')
      return handleSale(env)
    })
    route('/api/leads', async (req) => {
      const { handleLead } = await server.ssrLoadModule('/server/leads.ts')
      return handleLead(await readJson(req), visitor(req), env, background)
    }, true)
    route('/api/lead-extra', async (req) => {
      const { handleLeadExtra } = await server.ssrLoadModule('/server/leadExtra.ts')
      return handleLeadExtra(await readJson(req), env, background)
    }, true)
    route('/api/promo', async (req) => {
      const { handlePromo } = await server.ssrLoadModule('/server/promos.ts')
      return handlePromo(await readJson(req), visitor(req), env)
    })
    route('/api/human-check', async (req) => {
      const { handleHumanCheckOrigin } = await server.ssrLoadModule('/server/humanCheck.ts')
      const response: Response = await handleHumanCheckOrigin(new URLSearchParams((req.url ?? '').split('?')[1] ?? '').get('origin'), env)
      return { status: response.status, body: await response.json() }
    })
    route('/api/describe', async (req) => {
      const { handleDescribe } = await server.ssrLoadModule('/server/describe.ts')
      return handleDescribe(await readJson(req), visitor(req), env)
    })
    route('/api/render', async (req) => {
      const { handleRender } = await server.ssrLoadModule('/server/render.ts')
      return handleRender(await readJson(req), visitor(req), env)
    }, true)
  },
})

// The builder's code is lazy-loaded, so a shop page used to fetch things one
// after another: app code, then the shop's config, then the builder chunk. This
// puts a small script at the top of the page that, on builder routes only (the
// landing page stays light), starts all of them at once while the app code is
// still downloading:
//   - the code and styles of the builder this page opens (names known at build time). The
//     server's vvs-builder tag says which one; a page without it opens the new builder, and
//     a draft (?preview=) may open either;
//   - the shop's config request, picked up later by loadTenant().
// The 3D model is generated in code (src/components/three/redesign): there is no model file to fetch.
// Pages set in the serif (claim, dashboard) get that font early instead.
export type BuilderFiles = { js: string[]; css: string[] }
export const earlyLoadScript = (v1: BuilderFiles, v2: BuilderFiles) => {
  const shared = (kind: keyof BuilderFiles) => v2[kind].filter((file) => v1[kind].includes(file))
  const only = (kind: keyof BuilderFiles, own: BuilderFiles) => own[kind].filter((file) => !shared(kind).includes(file))
  const files = (kind: keyof BuilderFiles) => JSON.stringify([only(kind, v1), only(kind, v2), shared(kind)])
  // `n` is the list: 0 the old builder's own files, 1 the new one's, 2 what both use. `k` is the one this page opens.
  return `(function(){try{var d=document,p=location.pathname,m=p.match(/^\\/b\\/([^/]+)/),c=d.querySelector('meta[name="vvs-shop"]'),s=m?decodeURIComponent(m[1]).toLowerCase():(c&&p==='/'?c.content:null);
var a=function(r,h,t){var l=d.createElement('link');l.rel=r;if(t){l.as=t;l.crossOrigin=''}l.href=h;d.head.appendChild(l)};
if(!s&&p!=='/configurator'){if(/^\\/(claim|dashboard)(\\/|$)/.test(p))a('preload','/fonts/instrument-serif.woff2','font');return}
var v=!!s&&/[?&]preview=/.test(location.search),b=d.querySelector('meta[name="vvs-builder"]'),k=s&&b&&b.content==='v1'?0:1;
${files('js')}.forEach(function(f,n){if(n===2||v||n===k)f.forEach(function(h){a('modulepreload',h)})});
${files('css')}.forEach(function(f,n){if(n===2||v||n===k)f.forEach(function(h){a('preload',h,'style')})});
if(!v){s=s||'vvslab';window.__vvsTenant={slug:s,response:fetch('/api/tenant/'+encodeURIComponent(s),{headers:{accept:'application/json'}})}}}catch(e){}})();`
}

const builderPreload = (): Plugin => ({
  name: 'builder-preload',
  transformIndexHtml: {
    order: 'post',
    handler(_html, ctx) {
      const chunks = Object.values(ctx.bundle ?? {}).filter((item) => item.type === 'chunk')
      const collect = (fileName: string, into: Set<string>, skip?: Set<string>) => {
        if (into.has(fileName) || skip?.has(fileName)) return
        into.add(fileName)
        chunks.find((chunk) => chunk.fileName === fileName)?.imports.forEach((name) => collect(name, into, skip))
      }
      const css = (files: Set<string>) => chunks.filter((chunk) => files.has(chunk.fileName)).flatMap((chunk) => [...(chunk.viteMetadata?.importedCss ?? [])])
      // What the page's own script already loads; everything else the builder needs is fetched early.
      const loaded = new Set<string>()
      const entry = chunks.find((chunk) => chunk.isEntry)
      if (entry) collect(entry.fileName, loaded)
      const loadedCss = css(loaded)
      const filesFor = (modules: RegExp): BuilderFiles => {
        const wanted = new Set<string>()
        chunks.filter((chunk) => modules.test(chunk.facadeModuleId ?? '')).forEach((chunk) => collect(chunk.fileName, wanted, loaded))
        const path = (fileName: string) => `/${fileName}`
        return { js: [...wanted].map(path), css: [...new Set(css(wanted))].filter((file) => !loadedCss.includes(file)).map(path) }
      }
      const script = earlyLoadScript(
        filesFor(/\/src\/components\/(ShopPage|Configurator)\.tsx$/),
        // The last one makes the picture sent with a design.
        filesFor(/\/src\/(components\/(ShopPage|creator\/CreatorApp|creator\/CreatorStage)\.tsx|lib\/capturePreview\.ts)$/),
      )
      return [{ tag: 'script', children: script, injectTo: 'body-prepend' }]
    },
  },
})

// https://vite.dev/config/
export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    // /dashboard/sample-shop (src/lab/sampleShop.ts): previews and dev only, left out of the live build.
    define: { __SAMPLE_SHOP__: JSON.stringify(command === 'serve' || process.env.VERCEL_ENV === 'preview') },
    plugins: [react(), devRenderApi(env), builderPreload()],
    build: {
      // Small fonts stay files, fetched only when the page has their characters. Inlined, the Cyrillic and
      // Vietnamese ones were more than half of the stylesheet every visitor waits for.
      assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    },
  }
})
