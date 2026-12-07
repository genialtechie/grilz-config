// Our own hosts (MAG-242): the Turnstile check and the middleware both need the same list, so it lives here,
// free of server code, and both import it.

/**
 * Our own hosts keep the VVS Lab landing page: magpollo.com and its
 * subdomains (vvslab., commerce., grillz.; shops can't claim them, see
 * server/domains.ts), Vercel deployment and preview URLs, and local dev.
 * A host missing from this list is still safe: shop-page finds no shop for it
 * and serves the plain app.
 */
export const isPlatformHost = (host: string) => {
  const name = host.toLowerCase().replace(/:\d+$/, '');
  return (
    name === 'magpollo.com' ||
    name.endsWith('.magpollo.com') ||
    name === 'vvslab.io' ||
    name.endsWith('.vvslab.io') ||
    name.endsWith('.vercel.app') ||
    name === 'localhost' ||
    name === '127.0.0.1'
  );
};
