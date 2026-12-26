import { next, rewrite } from '@vercel/functions';
import { isPlatformHost } from './src/lib/platformHost.js';
import { primaryDomainFor } from './server/primaryDomain.js';

// Custom domains (MAG-198, MAG-243). Vercel serves a static file before it applies the rewrites in vercel.json,
// and "/" is always index.html, so routing has to happen here, before that file check.
//
// On a shop's own domain the domain decides the shop on every path:
//   * "/" and any other page the shop has serve that shop (through /api/shop-page).
//   * /b/<any slug> goes to "/" (308): another shop's page never renders on this domain.
//   * VVS Lab's own pages (/signup, /admin, /dashboard, /claim/*, /login, legal, the builder) go to the same
//     path on vvslab.io (308).
//   * /api/* is left alone: the shop's forms post there, and the endpoints check the shop matches the host.
//
// On vvslab.io, /b/<slug> goes to the shop's active custom domain (308), so a shop has one main address.
// An embed (`?embed`) keeps the vvslab.io page: embed.js frames it from our origin. So does a draft
// (`?preview=`): only the vvslab.io page has the shop member's sign-in.

/** VVS Lab's own pages. A shop's domain sends these to vvslab.io. */
export const VVS_PAGES = ['/signup', '/jewelers', '/pricing', '/claim', '/admin', '/dashboard', '/login', '/privacy', '/terms', '/configurator', '/lab', '/human-check'];
const isVvsPage = (path: string) => VVS_PAGES.some((page) => path === page || path.startsWith(`${page}/`));
const isShopPagePath = (path: string) => path === '/b' || path.startsWith('/b/');

export { isPlatformHost };

// Not the API, built assets or files (anything with a dot), and the static pages that are served as they are.
export const config = { matcher: ['/((?!api/|assets/|shops/|embed\\.js|watch\\.html|.*\\..*).*)'] };

const redirect = (location: string) => new Response(null, { status: 308, headers: { location } });

/** A shop's own domain: every path is the shop, except VVS Lab's pages and /b/. */
export function customDomainRoute(url: URL, host: string): Response {
  const search = url.search;
  if (isShopPagePath(url.pathname)) return redirect(`/${search}`);
  if (isVvsPage(url.pathname)) return redirect(`https://vvslab.io${url.pathname}${search}`);
  // Keep the visitor's query (?design=, ?preview=, UTMs). The host goes in the URL too, so the page is cached per
  // domain even if the edge cache key ever left the host out.
  const destination = new URL('/api/shop-page', url);
  url.searchParams.forEach((value, key) => {
    // __og/__slug are the OG card rewrites' plumbing (api/shop-page.ts);
    // a visitor copy on a page URL must not turn the page into a card.
    if (key !== 'domain' && key !== 'host' && key !== '__og' && key !== '__slug')
      destination.searchParams.append(key, value);
  });
  destination.searchParams.set('domain', '1');
  destination.searchParams.set('host', host);
  return rewrite(destination);
}

/** On our own hosts: /b/<slug> goes to the shop's active custom domain, when it has one. */
async function primaryRedirect(url: URL): Promise<Response | null> {
  const match = /^\/b\/([^/]+)\/?$/.exec(url.pathname);
  if (!match || url.searchParams.has('embed') || url.searchParams.has('preview')) return null;
  const domain = await primaryDomainFor(decodeURIComponent(match[1]), process.env);
  if (!domain) return null;
  return redirect(`https://${domain}/${url.search}`);
}

export default async function middleware(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const host = (request.headers.get('host') ?? url.host).toLowerCase();
  if (isPlatformHost(host)) return (await primaryRedirect(url)) ?? next();
  return customDomainRoute(url, host);
}
